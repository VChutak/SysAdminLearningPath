---
title: "Suricata IDS & Rules"
parent: "[[S04 - Network Security Monitoring]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "Suricata"
  - "IDS"
  - "IPS"
  - "ET Open"
  - "eve.json"
  - "IDS rules"
  - "Snort rules"
tags: [security, network, nsm, suricata, detection]
category: Security Roadmap
verified: 2026-12-19
---

# Suricata IDS & Rules

**Parent:** [[S04 - Network Security Monitoring]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Suricata reads traffic and compares it with thousands of rules describing known attacks, malware traffic and policy violations. When a rule matches, it raises an alert with the packet's details. It is the open-source IDS most SOCs meet, inside Security Onion, pfSense and OPNsense, and many commercial sensors. This note covers how it works, how to read and write rules, and how to stop it burying you in alerts.

> [!abstract] What you will be able to do after this note
> - Explain IDS vs IPS, signature vs anomaly detection, and where Suricata sits next to Zeek
> - Read a Suricata rule: action, header, sticky buffers, content matches, thresholds, `sid` and `rev`
> - Write rules for a domain, a DNS pattern, an HTTP behaviour, a scan and a TLS fingerprint, and test them on a capture
> - Read alerts in `eve.json` and `fast.log`, and tune noisy rules with thresholds and suppressions

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.5 Enterprise capabilities (IDS/IPS, signatures, trends) |
> | **CompTIA CySA+ (CS0-003)** | 1.3 Tools, 2.x Detection and analysis |
> | **Blue Team Level 1** | Network analysis domain (Snort/Suricata rules) |

---

## 1. IDS, IPS and Where Suricata Fits

> [!model] Mental model: a guard with a list of wanted posters
> Suricata compares every flow with its rules, the wanted posters. A match raises an alert (IDS) or, when Suricata sits inline, drops the traffic (IPS). It is only as good as its list: it catches what someone has described, and misses what nobody has. Zeek's logs cover the gap: they record everything, so you can hunt for what no rule describes.

| | IDS | IPS |
| :--- | :--- | :--- |
| Position | Copy of traffic (SPAN, tap) | Inline, traffic passes through it |
| On a match | Alert | Alert and drop (`drop` rules) |
| Risk | Missed attacks | Blocking legitimate traffic, adding latency, a single point of failure |

**Signature** detection matches known patterns (precise, misses new things). **Anomaly** detection flags unusual behaviour (finds new things, more false positives). Suricata is mostly signature-based, with protocol anomaly events (`decoder-events`, `app-layer-events`) built in.

Suricata parses protocols (HTTP, TLS, DNS, SMB, SSH, Kerberos and more), so rules can match on fields such as the HTTP URI or the TLS server name instead of raw bytes. It also writes protocol logs and flow records into **EVE JSON**, overlapping with Zeek; many sensors run both.

**Rule sources**:

| Ruleset | Notes |
| :--- | :--- |
| **ET Open** (Proofpoint Emerging Threats) | Free, updated daily; the default with `suricata-update`. In December 2026: 69,721 rules, 53,736 enabled by default |
| **ET Pro** | Commercial, more and faster malware coverage |
| **Abuse.ch** (SSL blacklist, URLhaus), **Stamus**, **Positive Technologies** and others | Free or partly free, enable with `suricata-update enable-source` |
| **Your own** (`local.rules`) | Detections for your environment, `sid` 1000000 to 1999999 |

ET rules are written for attacks from outside: most use `$EXTERNAL_NET -> $HOME_NET`, and `EXTERNAL_NET` defaults to `!$HOME_NET`. Traffic between two internal machines, such as an attacker scanning from a compromised PC, matches few of them unless you change the variables. That is one reason to monitor east-west traffic with your own rules.

```bash
sudo suricata-update                      # download ET Open and build /var/lib/suricata/rules/suricata.rules
sudo suricata-update list-sources         # other rulesets
sudo suricata -T -c /etc/suricata/suricata.yaml   # test the configuration and rules
```

**Practice:**
- [ ] Explain why an IPS in the wrong place can cause an outage, and why many companies start Suricata as an IDS
- [ ] List three protocols Suricata parses that a firewall rule on ports alone cannot inspect

---

## 2. Anatomy of a Rule

> [!model] Mental model: who, then what, then how often
> The header says which traffic to look at (protocol, addresses, ports, direction). The options say what to look for, usually in a named buffer such as the TLS server name or the HTTP method. The rest is bookkeeping: a message, a unique id, a revision, and how often to alert.

```text
alert tls $HOME_NET any -> any any (msg:"LAB TLS connection to cdn-check.example"; tls.sni; content:"cdn-check.example"; endswith; nocase; sid:1000001; rev:1;)
```

| Part | Meaning |
| :--- | :--- |
| `alert` | Action: `alert`, `drop` (IPS), `reject`, `pass` |
| `tls` | Protocol: `tcp`, `udp`, `ip`, or an application protocol (`http`, `tls`, `dns`, `smb`, ...) |
| `$HOME_NET any -> any any` | Source address and port, direction, destination address and port |
| `msg` | The alert's title |
| `tls.sni` | A **sticky buffer**: the following `content` applies to the TLS server name |
| `content:"..."` | Bytes or text to match; `nocase`, `startswith`, `endswith` modify it |
| `pcre:"/.../"` | A regular expression, slower; use with a `content` to pre-filter when possible |
| `flow:established,to_server` | Only in established flows, client to server |
| `threshold` | How often to alert (see section 4) |
| `sid`, `rev` | Unique rule id and its revision; bump `rev` when you change the rule |
| `classtype`, `reference`, `metadata` | Category, links, and fields like `created_at` and `signature_severity` in ET rules |

Useful buffers: `http.method`, `http.uri`, `http.host`, `http.user_agent`, `http.request_body`, `dns.query`, `tls.sni`, `tls.cert_subject`, `ja3.hash`, `ja4.hash` (recent 7.0 releases and 8.x), `file.data`, `ssh.software`.

**Writing good rules**: match the most specific, rarest thing first (a `content` before a `pcre`); limit with the protocol and direction; test on known-good traffic for false positives and on a capture of the attack for true positives; and write a clear `msg`, because analysts triage by it.

**Practice:**
- [ ] Label each part of the five rules in `lab/nsm/local.rules`
- [ ] Rewrite rule 1 so it alerts on HTTP requests with that host instead of TLS

---

## 3. Testing Rules on a Capture

> [!model] Mental model: a capture is a test case
> Rules are code: run them against traffic where you know the answer. A capture of the attack should alert; a capture of normal traffic should not. Offline mode (`-r`) replays a file through the same engine that watches live traffic.

The lab's `local.rules` has one rule for each attacker activity in the scenario:

```text
# 1. The attacker's domain in TLS (the SNI is sent in clear text)
alert tls $HOME_NET any -> any any (msg:"LAB TLS connection to cdn-check.example"; tls.sni; content:"cdn-check.example"; endswith; nocase; sid:1000001; rev:1;)

# 2. DNS tunnelling: a long base32-looking label in a query
alert dns $HOME_NET any -> any any (msg:"LAB DNS query with long base32 label, possible tunnel"; dns.query; pcre:"/^[a-z2-7]{25,}\./"; threshold:type limit, track by_src, count 1, seconds 300; sid:1000002; rev:1;)

# 3. A large upload over plain HTTP to a non-standard port
alert http $HOME_NET any -> any !80 (msg:"LAB HTTP POST to non-standard port"; flow:established,to_server; http.method; content:"POST"; sid:1000003; rev:1;)

# 4. A port scan: many SYNs from one source in a few seconds
alert tcp $HOME_NET any -> any any (msg:"LAB possible port scan, many SYNs"; flags:S,12; threshold:type threshold, track by_src, count 50, seconds 10; sid:1000004; rev:1;)

# 5. The implant's TLS client fingerprint (JA4). Fingerprints change with the
#    client's TLS library version: put the value from your own capture here
alert tls $HOME_NET any -> any any (msg:"LAB TLS client fingerprint of the Python implant"; ja4.hash; content:"t13d171100_ab0a1bf427ad_8e6e362c5eac"; sid:1000005; rev:1;)
```

Run them (the script uses the `jasonish/suricata:7.0` container, so nothing is installed on your machine):

```bash
cd lab/nsm
./suricata.sh       # suricata -r out/lab.pcap -S local.rules -l out/suricata -k none
```

`-S` loads only this rule file, `-k none` ignores checksum errors, and `HOME_NET` is set to the lab subnet. To compare with a real ruleset, `./suricata.sh et` downloads ET Open with `suricata-update` and runs it together with your rules; add `EXTERNAL_NET=any` in front to let ET's "inbound" rules match the lab's internal traffic. Alerts go to `out/suricata/eve.json` (JSON, one event per line) and `out/suricata/fast.log` (one line per alert).

```bash
jq -c 'select(.event_type=="alert") | {timestamp, src_ip, dest_ip, dest_port, sig: .alert.signature, http: .http.url}' out/suricata/eve.json | head
```

Your JA4 fingerprint in rule 5 may differ if your `netshoot` image has a different Python or OpenSSL version; get yours with the `tshark` command in [[Encrypted Traffic Analysis]] and edit the rule.

**Practice:**
- [ ] Run `./suricata.sh` and match each alert to a step in `victim.sh`
- [ ] Break rule 2 on purpose (make the length 40) and confirm the alert disappears; explain why

---

## 4. Tuning: Fewer, Better Alerts

> [!model] Mental model: every alert costs an analyst's minute
> An IDS that raises 10,000 alerts a day is ignored, and then it misses the one that mattered. Tuning keeps the rules that find real problems in your environment and quiets the rest, without going blind: limit repeats, suppress known-good sources, disable rules that cannot apply, and write down why.

| Tool | Where | Effect |
| :--- | :--- | :--- |
| `threshold: type limit` | In the rule | At most N alerts per period per source or destination |
| `threshold: type threshold` | In the rule | Alert only after N matches in a period (scans, brute force) |
| `threshold: type both` | In the rule | Alert once after N matches, then stay quiet for the period |
| `suppress` | `threshold.config` | Never alert for this rule from or to these addresses |
| `threshold` / `rate_filter` | `threshold.config` | Change a rule's rate without editing it (survives rule updates) |
| `disable.conf`, `modify.conf` | `suricata-update` | Turn off or rewrite rules from a ruleset at every update |

A real tuning run on the lab: add a deliberately noisy rule that alerts on every DNS query, then a `threshold.config`:

```text
suppress gen_id 1, sig_id 1000099, track by_src, ip 172.28.0.10
threshold gen_id 1, sig_id 1000001, type limit, track by_src, count 1, seconds 3600
```

and point Suricata at it with `--set threshold-file=/path/threshold.config` (or `threshold-file:` in `suricata.yaml`). The results are in the Read the Output cards below.

**Tuning checklist**: start with the noisiest rules (count alerts by `signature_id`); check whether each is a true positive, a benign true positive (real behaviour, allowed, such as a vulnerability scanner) or a false positive; suppress by the narrowest scope possible (one rule, one host); and record every change with a reason and a review date. Never suppress a whole subnet or category to make a dashboard green.

**Practice:**
- [ ] Count alerts by `signature_id` in `eve.json` and decide which you would tune first
- [ ] Write a suppression for rule 1000003 that only applies to one server address

---

## 5. What You Will Stumble Upon at Work

- **Security Onion, pfSense or OPNsense** running Suricata with ET Open, and an alert queue nobody has tuned.
- **`ET POLICY` and `ET INFO` rules** firing all day on normal software (update checks, cloud storage, remote tools): useful context, rarely incidents.
- **Vulnerability scanners and penetration tests** producing floods of alerts: suppress their source addresses during agreed windows.
- **Encrypted traffic** limiting what rules can see to SNI, certificates and fingerprints, unless TLS is decrypted at a proxy.
- **Rules referencing CVEs**: a match means the exploit attempt was seen, not that it worked; check the target's version and the response.
- **Suricata 8** releases adding features (more JA4, Lua and new keywords); check the version before copying a rule.

---

## Read the Output

Real output from Suricata on the lab capture. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Alerts from `./suricata.sh`, counted by rule:
> ```text
>      16 1000005 LAB TLS client fingerprint of the Python implant
>      16 1000001 LAB TLS connection to cdn-check.example
>       3 1000004 LAB possible port scan, many SYNs
>       1 1000003 LAB HTTP POST to non-standard port
>       1 1000002 LAB DNS query with long base32 label, possible tunnel
> ```
> Every attacker activity in the scenario fired its rule. The two TLS rules fired 16 times each, once per beacon check-in, which is useful once and noise afterwards. The tunnel rule fired once because its `threshold: type limit` allows one alert per source per 5 minutes, although all 102 tunnel queries matched. The scan rule fired 3 times: about 200 SYNs, one alert per 50 within 10 seconds. Expect the scan count to vary slightly between runs, because Suricata processes packets on several threads.

> [!output] `EXTERNAL_NET=any ./suricata.sh et`: all 53,736 enabled ET Open rules plus the lab rules. What did ET find?
> ```text
>     459 2200074 SURICATA TCPv4 invalid checksum
>     286 2200075 SURICATA UDPv4 invalid checksum
>      16 1000005 LAB TLS client fingerprint of the Python implant
>      16 1000001 LAB TLS connection to cdn-check.example
>       3 1000004 LAB possible port scan, many SYNs
>       2 2010939 ET SCAN Suspicious inbound to PostgreSQL port 5432
>       2 2010937 ET SCAN Suspicious inbound to mySQL port 3306
>       2 2010935 ET SCAN Suspicious inbound to MSSQL port 1433
>       1 1000003 LAB HTTP POST to non-standard port
>       1 1000002 LAB DNS query with long base32 label, possible tunnel
> ```
> Almost nothing about the attack. ET caught only the **scan's probes of database ports**, and only because `EXTERNAL_NET` was widened; with the default settings it caught none of it. ET's Nmap SYN-scan rule exists (`ET SCAN NMAP -sS window 1024`) but is disabled by default. The beacon, the DNS tunnel and the upload went to a new domain with a custom client, which no public rule describes: only the lab's own rules saw them. The **745 checksum alerts** are noise from capturing on the sending machine (checksums are filled in later by the network interface); on a real sensor you would fix the capture or disable those two rules. Public rulesets catch known malware and exploits; new infrastructure needs your own rules and hunting.

> [!output] Two lines of `fast.log`:
> ```text
> 12/19/2026-11:29:35.881244  [**] [1:1000001:1] LAB TLS connection to cdn-check.example [**] [Classification: (null)] [Priority: 3] {TCP} 172.28.0.10:60326 -> 172.28.0.66:443
> 12/19/2026-11:29:35.881244  [**] [1:1000005:1] LAB TLS client fingerprint of the Python implant [**] [Classification: (null)] [Priority: 3] {TCP} 172.28.0.10:60326 -> 172.28.0.66:443
> ```
> `[1:1000001:1]` is generator id 1 (the rule engine), signature id 1000001, revision 1. Both alerts fired on the same packet of the same connection: two independent rules (the domain and the client fingerprint) agree, which raises confidence. `Classification: (null)` and `Priority: 3` mean the lab rules have no `classtype`; ET rules set one, and priority 1 is the most severe.

> [!output] The same run, with a deliberately noisy rule added, before and after a `threshold.config`:
> ```text
> before:
>      16 1000001 LAB TLS connection to cdn-check.example
>     143 1000099 LAB noisy: any DNS query for an example domain
> after:
>       1 1000001 LAB TLS connection to cdn-check.example
> ```
> The suppression removed all 143 alerts of rule 1000099 for the victim's address, and the `type limit` threshold cut rule 1000001 from 16 alerts to 1 per hour, without editing either rule. The other rules were untouched. In production, the same file survives ruleset updates, and each line should have a comment with the reason and who approved it.

> [!output] One alert from `eve.json`, trimmed:
> ```text
> {"timestamp":"2026-12-19T11:30:36.171168+0000","src_ip":"172.28.0.10","dest_ip":"172.28.0.66","dest_port":8080,"alert":{"signature_id":1000003,"signature":"LAB HTTP POST to non-standard port","severity":3},"http":{"hostname":"update.cdn-check.example","url":"/upload","method":"POST"}}
> ```
> EVE adds the parsed protocol fields to the alert: the POST went to `update.cdn-check.example:8080/upload`. That host is also the beacon's TLS server name, which ties the upload to the implant. The alert alone does not show the size; Zeek's `conn.log` and `files.log` for the same connection do (3 MB out), which is why the two tools work best together, joined by time, addresses or Community ID.

---

## Self-Check Questions

> [!question]- 1. What is the difference between an IDS and an IPS?
> An IDS watches a copy of traffic and alerts; an IPS sits inline and can drop traffic.

> [!question]- 2. What is a sticky buffer?
> A keyword such as `tls.sni` or `http.uri` that makes the following `content` match only in that parsed field.

> [!question]- 3. Why bump `rev` when you edit a rule?
> So alerts can be tied to the exact version of the rule that produced them, and rule management tools see the change.

> [!question]- 4. Which `sid` range is for your own rules?
> 1000000 to 1999999.

> [!question]- 5. What does `threshold: type threshold, track by_src, count 50, seconds 10` do?
> Alerts only after 50 matches from the same source within 10 seconds (and again for each further 50).

> [!question]- 6. What is the difference between a suppression and disabling a rule?
> A suppression silences a rule only for specific addresses; disabling turns it off for everything.

> [!question]- 7. Why put tuning in `threshold.config` rather than editing ET rules?
> Rule updates would overwrite edits; the threshold file and `suricata-update`'s `disable.conf` and `modify.conf` persist.

> [!question]- 8. What is a benign true positive?
> The rule correctly detected the behaviour, but the behaviour is allowed, such as a scheduled vulnerability scan.

> [!question]- 9. Does an alert for an exploit mean the system is compromised?
> No: it means the attempt was seen. Check whether the target was vulnerable and what happened next.

> [!question]- 10. What can a rule still see in TLS 1.3 traffic?
> The server name (SNI), the client fingerprint (JA3/JA4), timing and sizes; not the certificate or content.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Update rules | `suricata-update` (ET Open by default) |
| Test config and rules | `suricata -T -c /etc/suricata/suricata.yaml` |
| Run on a capture | `suricata -r file.pcap -S local.rules -l outdir -k none` |
| Alerts by rule | `jq -r 'select(.event_type=="alert") \| .alert.signature' eve.json \| sort \| uniq -c` |
| Rule header | `action proto src sport -> dst dport` |
| Common buffers | `http.uri`, `http.host`, `dns.query`, `tls.sni`, `ja4.hash`, `file.data` |
| Rate limits | `threshold: type limit\|threshold\|both, track by_src, count N, seconds S` |
| Suppress | `suppress gen_id 1, sig_id N, track by_src, ip ADDR` in `threshold.config` |
| Lab | `cd lab/nsm && ./suricata.sh` |

---

## Connections

- **Parent:** [[S04 - Network Security Monitoring]]
- **Related:** [[Zeek Network Logs]], [[Encrypted Traffic Analysis]], [[Hunting C2, Tunnelling & Exfiltration]], [[Firewall & Packet Filtering]], [[S05 - SIEM & Detection Engineering]]
