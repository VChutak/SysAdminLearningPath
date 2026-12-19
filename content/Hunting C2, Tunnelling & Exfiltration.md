---
title: "Hunting C2, Tunnelling & Exfiltration"
parent: "[[S04 - Network Security Monitoring]]"
order: 5
status: sub-node
difficulty: hard
aliases:
  - "Beaconing"
  - "Command and control"
  - "C2 detection"
  - "DNS tunnelling"
  - "Data exfiltration"
  - "Network threat hunting"
  - "RITA"
tags: [security, network, nsm, threat-hunting, c2]
category: Security Roadmap
verified: 2026-12-19
---

# Hunting C2, Tunnelling & Exfiltration

**Parent:** [[S04 - Network Security Monitoring]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Rules catch what someone already described. Hunting finds what nobody has: you start from a hypothesis ("an implant on our network would check in on a schedule") and look for the behaviour in the logs, whatever the domain, port or malware family. This note hunts the three network behaviours every intrusion needs: command and control, hidden channels such as DNS tunnelling, and data leaving.

> [!abstract] What you will be able to do after this note
> - Explain why command-and-control traffic beacons, and measure beaconing from Zeek's `conn.log`
> - Detect DNS tunnelling from query counts, unique names and label lengths, and rebuild the data from the queries
> - Find exfiltration by direction and volume, and tell it apart from normal uploads
> - Run a network hunt from hypothesis to finding, and name the tools that automate it (RITA and others)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA CySA+ (CS0-003)** | 1.4 Threat hunting, 2.x Indicators of potentially malicious network activity (beaconing, irregular peer-to-peer, unexpected outbound traffic) |
> | **CompTIA Security+ (SY0-701)** | 2.4 Indicators of malicious activity |
> | **Blue Team Level 1** | Network analysis and threat hunting |

---

## 1. Command and Control: Beaconing

> [!model] Mental model: a machine keeps appointments, a person does not
> An implant cannot wait for the attacker to connect in (firewalls block that), so it calls home on a schedule: "any tasks for me?". Even with random jitter added, the rhythm stays regular, the requests look alike, and it goes on day and night. People browse in bursts and irregular gaps. Measuring regularity separates the two without knowing anything about the malware.

Signals of a beacon, per pair of source, destination and port:

| Signal | Beacon | Person browsing |
| :--- | :--- | :--- |
| Number of connections | Many, all day | Bursts |
| Gaps between connections | Regular (the interval, plus or minus jitter) | Irregular |
| Request sizes | Nearly identical | Varied |
| Time of day | Also at night and weekends | Working hours |
| Destination | One rare domain, often new | Popular sites shared with colleagues |

The lab's beacon, from `conn.log` (gaps in seconds between check-ins):

```bash
cd lab/nsm
jq -r 'select(.["id.resp_h"]=="172.28.0.66" and .["id.resp_p"]==443) | .ts' out/zeek/conn.log \
  | awk 'NR>1 {printf "%.1f ", $1-p} {p=$1} END {print ""}'
```

To hunt without knowing the destination, score every pair. `lab/nsm/beacons.py` is a small version of what RITA does: for each source, destination and port with at least 6 connections, it measures the spread of the gaps (standard deviation divided by the mean; 0 is a perfect clock) and how many different request sizes there are:

```bash
python3 beacons.py          # reads out/zeek/conn.log
```

Real implants make this harder: long intervals (hours), large jitter (50 percent or more), sleeping outside working hours, and using legitimate services (cloud storage, collaboration APIs, CDNs) as the channel. Longer observation windows (24 hours or more) and combining signals still work.

**False positives** you will meet: update checks, antivirus and EDR agents, NTP, monitoring, mail and chat clients polling. All of them beacon. Build an allowlist of known services, and focus on rare destinations: something only one or two machines talk to.

**Practice:**
- [ ] Run `beacons.py` and explain the score of the top row
- [ ] Lower the minimum from 6 connections to 4 in the script: the shop now appears with 5 connections per port but a score near 0. Explain why the score is low, and which of those 5 connections is not browsing at all (hint: section 2 of [[Zeek Network Logs]])

---

## 2. DNS Tunnelling

> [!model] Mental model: the questions carry the data
> Almost every network lets DNS out, because everything needs it. An attacker who owns a domain also runs its authoritative server, so any query for a name under that domain reaches them, through your own resolvers. Encode data into the name (`<data>.t.attacker.example`) and every query delivers a few dozen bytes; the answers can carry commands back.

Signals:

| Signal | Why |
| :--- | :--- |
| Many queries for one registered domain from one host | Each query carries only a small chunk |
| Many unique names under that domain | Each chunk is different, so nothing is cached |
| Long labels and names | Data fills labels up to the 63-character limit per label |
| Random-looking labels (high entropy, base32/base64/hex alphabet) | Encoded data |
| Unusual record types (`TXT`, `NULL`, `CNAME` answers with data) | Bigger answers for the return channel |
| `NXDOMAIN` floods | Some tools do not need real answers |

Profile every registered domain in `dns.log`: queries, unique names, average name length and the longest first label:

```bash
jq -r '.query' out/zeek/dns.log | awk -F. '
  { d = $(NF-1) "." $NF; n[d]++; if (!seen[$0]++) u[d]++; len[d] += length($0); if (length($1) > max[d]) max[d] = length($1) }
  END { printf "%-20s %8s %7s %8s %10s\n", "domain", "queries", "unique", "avg len", "max label"
        for (d in n) printf "%-20s %8d %7d %8.1f %10d\n", d, n[d], u[d], len[d] / n[d], max[d] }'
```

(Taking the last two labels as the registered domain is a simplification: it fails for names like `example.co.uk`. Real tools use the Public Suffix List.)

Because the data is in the queries, a defender with DNS logs can often **rebuild what left**. The lab's tunnel uses base32, 30 characters per query, with a sequence number as the second label:

```bash
jq -r 'select(.query | endswith(".t.cdn-check.example")) | .query' out/zeek/dns.log | sort -u \
  | awk -F. '{print $2, $1}' | sort -n | awk '{printf "%s", $2}' | tr a-z A-Z \
  | python3 -c 'import sys, base64; s = sys.stdin.read().strip(); s += "=" * (-len(s) % 8); d = base64.b32decode(s).decode(); print(len(d), "bytes"); print("\n".join(d.splitlines()[:3]))'
```

Real tools (dnscat2, iodine, Cobalt Strike's DNS beacon, DNSExfiltrator) use their own encodings and sometimes encryption, so rebuilding is not always possible, but the volume tells you how much left.

**Defences**: force all DNS through your resolvers (block outbound UDP and TCP 53 and known DoH servers from clients), log resolver queries, use protective DNS (resolvers that block known-bad and newly registered domains), and alert on the signals above.

**Practice:**
- [ ] Run the profile and the rebuild, and say what was stolen and how big it was
- [ ] Explain why blocking the attacker's IP address does not stop DNS tunnelling, while blocking the domain at your resolver does

---

## 3. Exfiltration

> [!model] Mental model: direction and volume
> Normal client machines download much more than they upload. Theft reverses that: large amounts going out, to a destination the machine rarely or never used before, often compressed or encrypted so content inspection sees noise. You do not need to read the data to see its shape.

Signals:

| Signal | Example |
| :--- | :--- |
| Upload ratio | `orig_bytes` far above `resp_bytes` on one connection or one destination per day |
| Rare destination | A domain or IP no other machine uses, or first seen this week |
| Unusual channel | HTTP POST to a non-standard port, FTP, SSH/SCP from a user PC, raw TCP |
| Unidentifiable content | `files.log` with no `mime_type`, or high-entropy data |
| Timing | Night, weekend, just before an employee leaves, or right after a ransomware group's first access |
| Cloud storage | Large uploads to file sharing services (MEGA, personal cloud drives) or tools like `rclone` |

```bash
# total bytes sent per destination, largest first
jq -r 'select(.orig_bytes != null) | "\(.["id.resp_h"]) \(.orig_bytes) \(.resp_bytes // 0)"' out/zeek/conn.log \
  | awk '{o[$1]+=$2; r[$1]+=$3} END {for (h in o) printf "%-15s out %10d  in %10d\n", h, o[h], r[h]}' | sort -k3 -nr
```

Modern ransomware groups exfiltrate before encrypting (double extortion), so exfiltration detection is often the last chance to stop an attack before the ransom note. Typical tools are `rclone` to cloud storage, `WinSCP`, `MEGAsync` and custom uploaders.

**Data loss prevention (DLP)** tools inspect content for sensitive data (card numbers, personal data) at proxies and endpoints; network metadata catches the cases DLP cannot see into, such as encrypted archives.

**Practice:**
- [ ] Run the bytes-per-destination query and name the destination that received the upload
- [ ] List three legitimate reasons for a large upload from a workstation, and one question that separates each from theft

---

## 4. Running a Network Hunt

> [!model] Mental model: hypothesis, data, analysis, finding, improvement
> A hunt starts with a testable idea, not with "look around". You choose the data that would show it, analyse it, and either find something (an incident) or confirm it is not there (and record what you looked at). Either way, a good hunt ends with a new detection, so the next time the machine finds it for you.

```flow
dir: right
title: The hunting loop
Hypothesis | "an implant beacons out"
-> choose data
Data | conn.log, 7 days
-> analyse
Analysis | score regularity, rare destinations
-> result
Finding | incident, or documented absence
-> improve
Detection | a rule or scheduled query
```

Good starting hypotheses, mapped to MITRE ATT&CK (see [[Attack Lifecycle & MITRE ATT&CK]]):

| Hypothesis | Technique | Data |
| :--- | :--- | :--- |
| Something beacons to a rare destination | T1071 Application Layer Protocol | `conn.log`, `ssl.log` |
| Data leaves through DNS | T1071.004 DNS, T1048 Exfiltration over alternative protocol | `dns.log` |
| Long-lived connections to the internet | T1572 Protocol Tunneling | `conn.log` durations |
| Internal scanning | T1046 Network Service Discovery | `conn.log` states |
| Large uploads to new destinations | T1041 Exfiltration over C2 channel, T1567 Exfiltration over web service | `conn.log`, `http.log`, proxy logs |

**Tools that automate parts of this:**

| Tool | What it does |
| :--- | :--- |
| **RITA** (Active Countermeasures, open source) | Imports Zeek logs and scores beacons, long connections, DNS tunnelling and threat-intel matches |
| **Security Onion** | Zeek, Suricata, full capture and hunting dashboards in one free platform |
| **Arkime** | Full packet capture with search and session views |
| **Zui / Brim** | Desktop app to load a capture or Zeek logs and query them |
| **Commercial NDR** (Corelight, Vectra, ExtraHop, Darktrace) | The same analytics at scale, plus machine-learning detections |

Write up every hunt, including those that find nothing: the hypothesis, the data and time range, the queries, the result, and the detection you added. That record shows coverage and stops the next person from repeating it.

**Practice:**
- [ ] Write a one-page hunt report for the lab capture using the template above
- [ ] Turn one of your hunts into a Suricata rule or a scheduled query

---

## 5. What You Will Stumble Upon at Work

- **Beacons that are software updates, EDR agents or telemetry**: keep an allowlist and look at rarity across machines.
- **C2 over legitimate services** (Microsoft Graph, Google, Telegram, Slack, GitHub), where the domain is trusted and only behaviour stands out.
- **DNS tunnelling alerts that are antivirus or CDN lookups**: some security products send hashes in DNS names on purpose; check the domain owner.
- **Exfiltration found after the fact**, during ransomware response, by looking back through flow logs or firewall byte counts.
- **No DNS logging at all** because the resolver is a cloud service; enabling query logs is often the first improvement a new analyst can make.
- **Hunting time competing with the alert queue**; small, scheduled hunts with written results are easier to defend than big projects.

---

## Read the Output

Real output from the lab capture. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `beacons.py` on the lab's conn.log:
> ```text
> source        destination       port  conns  mean gap  spread  sizes  score
> 172.28.0.10   172.28.0.66        443     16     15.7s    0.10      1   0.94
> ```
> One pair stands out: **16 connections**, an average gap of **15.7 seconds** with a spread of only 0.10 (the gaps vary by about 10 percent around the mean), and **every request the same size**. A person does not browse like this; a program with a 15-second interval and a little jitter does. The real gaps were 12.1 to 17.5 seconds, matching the implant's `15 +/- 3`. The shop does not appear because it had too few connections to judge, which is also how a slow beacon can stay under a hunting threshold.

> [!output] Gaps between check-ins, and the size of each connection:
> ```text
> 16.4 14.1 17.5 14.3 15.6 17.3 12.1 17.0 17.1 14.7 16.5 14.6 17.4 14.7 16.6
> 11:29:35 8ms out 1774 in 3164
> 11:29:52 4ms out 1774 in 3164
> 11:30:06 4ms out 1774 in 3164
> 11:30:23 4ms out 1774 in 3164
> ```
> The gaps stay between 12 and 18 seconds: jitter makes them uneven, but they never cluster or pause the way human activity does. Every connection sends **exactly 1774 bytes and receives exactly 3164**, in a few milliseconds. Identical sizes mean the same request and the same "no tasks" answer each time. When the attacker sends a task, the reply size will change, so a different-sized check-in in a beacon is worth looking at closely.

> [!output] DNS profile by registered domain:
> ```text
> domain                queries  unique  avg len  max label
> cdn-check.example         135     103     45.7         30
> shop.example                8       1     16.0          3
> ```
> `shop.example` behaves like normal DNS: few queries, one name, short. `cdn-check.example` got **135 queries for 103 different names**, averaging 46 characters, with first labels of **30 characters**. Nothing caches unique names, so each query really goes to the domain's server. That is the shape of DNS tunnelling. (The other 33 queries are the implant resolving `update.cdn-check.example`, A and AAAA, before connecting.)

> [!output] The tunnel's queries, sorted by their sequence number and decoded:
> ```text
> 1899 bytes
> 0,customer0@shop.example,6305
> 1,customer1@shop.example,3471
> 2,customer2@shop.example,7468
> ```
> The DNS log alone was enough to rebuild what left: a **1,899-byte customer list** with email addresses and four-digit numbers, sent in 102 queries. In a real incident this is the evidence for breach notification (under GDPR, a personal data breach must be reported within 72 hours when it is a risk to people), and it tells you exactly which records were exposed.

---

## Self-Check Questions

> [!question]- 1. Why does command-and-control traffic beacon?
> Inbound connections to an implant are blocked by firewalls, so the implant connects out on a schedule to ask for tasks.

> [!question]- 2. Which two measurements separate a beacon from a person browsing?
> The regularity of the gaps between connections (low spread) and the similarity of request sizes; also activity around the clock.

> [!question]- 3. What is jitter, and does it defeat beacon detection?
> Random variation added to the interval. It raises the spread but rarely hides the pattern over many connections and long time windows.

> [!question]- 4. Name three common false positives for beaconing.
> Software update checks, antivirus or EDR agents, NTP, monitoring agents, mail and chat clients polling.

> [!question]- 5. Why does DNS tunnelling work through firewalls that block the attacker's server?
> Clients send queries to your own resolvers, which forward them to the domain's authoritative server, run by the attacker.

> [!question]- 6. Name four signals of DNS tunnelling.
> Many queries for one domain, many unique names, long labels, random-looking (encoded) labels, unusual record types, NXDOMAIN floods.

> [!question]- 7. What is the single most useful field for spotting exfiltration in conn.log?
> `orig_bytes` compared with `resp_bytes`: far more sent than received.

> [!question]- 8. Why do ransomware groups exfiltrate before encrypting?
> Double extortion: they threaten to publish the data as well as keeping it encrypted.

> [!question]- 9. What does RITA do?
> Analyses Zeek logs to score beaconing, long connections, DNS tunnelling and threat-intelligence matches.

> [!question]- 10. What should every hunt end with, even when it finds nothing?
> A written record of the hypothesis, data and result, and a new or improved detection.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Gaps for one pair | `jq -r 'select(...) \| .ts' conn.log \| awk 'NR>1{printf "%.1f ", $1-p} {p=$1}'` |
| Score beacons | `python3 beacons.py` (lab), RITA in production |
| DNS per domain | queries, unique names, average length, longest label |
| Biggest uploads | sum `orig_bytes` per destination, sort |
| Beacon signs | regular gaps, same sizes, all day, rare destination |
| Tunnel signs | many unique long encoded names under one domain |
| Exfil signs | out much greater than in, new destination, odd channel, no MIME type |
| ATT&CK | T1071 C2 protocols, T1071.004 DNS, T1048 / T1041 / T1567 exfiltration, T1572 tunnelling |

---

## Connections

- **Parent:** [[S04 - Network Security Monitoring]]
- **Related:** [[Zeek Network Logs]], [[Suricata IDS & Rules]], [[Encrypted Traffic Analysis]], [[Attack Lifecycle & MITRE ATT&CK]], [[DNS & Name Resolution]]
