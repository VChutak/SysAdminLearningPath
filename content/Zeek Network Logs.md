---
title: "Zeek Network Logs"
parent: "[[S04 - Network Security Monitoring]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Zeek"
  - "Bro"
  - "conn.log"
  - "Zeek logs"
  - "conn_state"
  - "Community ID"
tags: [security, network, nsm, zeek, jq]
category: Security Roadmap
verified: 2026-12-19
---

# Zeek Network Logs

**Parent:** [[S04 - Network Security Monitoring]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Zeek (formerly Bro) watches traffic and writes what happened as logs: one line per connection, DNS query, HTTP request, TLS handshake and transferred file. It does not decide what is malicious; it gives you the facts to decide. Most SOCs and commercial network detection products are built on Zeek-style logs, so reading them is a core analyst skill.

> [!abstract] What you will be able to do after this note
> - Run Zeek on a capture and name what each main log records
> - Read `conn.log` fields, including `conn_state` and `history`, to tell scans, refusals and completed transfers apart
> - Follow one connection across logs with its `uid`, and across tools with Community ID
> - Answer investigation questions with `jq` on JSON logs and `zeek-cut` on the default format

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA CySA+ (CS0-003)** | 1.3 Tools, 2.x Analysing network indicators |
> | **CompTIA Security+ (SY0-701)** | 4.9 Data sources (network logs, metadata) |
> | **Blue Team Level 1** | Network analysis domain |

---

## 1. What Zeek Writes

> [!model] Mental model: a stenographer, not a judge
> An IDS like Suricata looks for known bad patterns and raises alerts. Zeek writes down every conversation it understands, good or bad, in structured logs. When an alert fires, or when you hunt without an alert, Zeek's logs tell you what else that machine did before and after.

Run it on the lab capture from [[Network Visibility & Packet Capture]]:

```bash
cd lab/nsm
./zeek.sh                      # runs zeek -r out/lab.pcap in a container, JSON logs in out/zeek/
```

The script runs `zeek -C -r out/lab.pcap LogAscii::use_json=T`: `-r` reads a capture, `-C` ignores bad checksums (common in captures taken on the sending machine), and `use_json` writes JSON instead of the default tab-separated format.

| Log | One line per | Key fields |
| :--- | :--- | :--- |
| `conn.log` | Connection (TCP, UDP, ICMP) | addresses, ports, `service`, `duration`, `orig_bytes`, `resp_bytes`, `conn_state`, `history` |
| `dns.log` | DNS query and answer | `query`, `qtype_name`, `rcode_name`, `answers`, `TTLs` |
| `http.log` | HTTP request | `method`, `host`, `uri`, `user_agent`, `status_code`, body lengths |
| `ssl.log` | TLS handshake | `server_name` (SNI), `version`, `cipher`, `established` |
| `x509.log` | Certificate seen | subject, issuer, validity; only when the certificate is visible (TLS 1.2 and earlier) |
| `files.log` | File transferred | `mime_type`, `total_bytes`, hashes if enabled |
| `notice.log` | Something Zeek scripts flagged | `note`, `msg` |
| `weird.log` | Protocol behaviour that does not follow the rules | `name` |
| `ssh.log`, `smtp.log`, `smb_files.log`, `kerberos.log`, ... | Their protocol | |

Zeek recognises protocols by content, not port: `service` says `http` for HTTP on port 8080, and an SSH server on port 443 shows up as `ssh`. That alone catches a lot of tunnelling and misuse.

**Practice:**
- [ ] Run `./zeek.sh` and list the logs it created; explain why there is no `x509.log` (hint: TLS 1.3)
- [ ] Count lines per log and say which activity each count comes from

---

## 2. Reading conn.log

> [!model] Mental model: every connection has a shape
> Who started it, how long it lasted, how many bytes went each way, and how it ended. A port scan is thousands of tiny refused connections. A beacon is many identical short ones. Exfiltration is one connection with far more bytes out than in. You can see all three without reading a single payload.

A real record from the lab (one of the beacon's check-ins):

```json
{"ts":1797679775.877742,"uid":"CwieQO2JPxHTZBXble","id.orig_h":"172.28.0.10","id.orig_p":60326,
 "id.resp_h":"172.28.0.66","id.resp_p":443,"proto":"tcp","service":"ssl","duration":0.0075,
 "orig_bytes":1774,"resp_bytes":3164,"conn_state":"SF","history":"ShADadfF",
 "orig_pkts":8,"resp_pkts":6,"community_id":"1:t0xH6piki+VagCFBMrxYf3QxqPU="}
```

`orig` is the side that started the connection, `resp` the side that answered. `orig_bytes` and `resp_bytes` count payload only.

Common `conn_state` values:

| State | Meaning | Typical cause |
| :--- | :--- | :--- |
| `SF` | Normal start and finish | Completed connection |
| `S0` | SYN sent, no answer | Filtered port, dead host, scan |
| `REJ` | SYN answered with RST | Closed port, scan |
| `RSTO` / `RSTR` | Established, then reset by originator / responder | Client gave up, server closed abruptly |
| `S1` | Established, not closed (still open at the end) | Long-running connection |
| `SH` | SYN then FIN, no SYN-ACK seen | Odd scans, or a sensor that sees only one direction |
| `OTH` | No SYN seen | Connection started before the capture, or asymmetric routing |

`history` is a letter per event, uppercase from the originator and lowercase from the responder: `S` SYN, `h` SYN-ACK, `A` ACK, `D` data, `F` FIN, `R` reset. `ShADadfF` is a clean connection: handshake, data both ways, both sides close.

**Practice:**
- [ ] Count `conn_state` values in the lab with `jq -r '.conn_state' out/zeek/conn.log | sort | uniq -c | sort -rn` and match the counts to the scenario
- [ ] Find the connection with the most `orig_bytes` and read its `history`

---

## 3. Pivoting: uid and Community ID

> [!model] Mental model: one key opens every drawer
> Each connection gets a `uid`, and every log line about that connection (its HTTP request, the file in it, its TLS handshake) carries the same `uid`. Start from an interesting line in any log and the `uid` finds the rest. Community ID does the same across tools: a hash of the five-tuple that Zeek, Suricata, Wireshark and many EDRs can all compute.

```bash
U=$(jq -r 'select(.method=="POST") | .uid' out/zeek/http.log)   # the upload's connection
grep -c "$U" out/zeek/*.log                                       # which logs mention it
jq -c --arg u "$U" 'select(.uid==$u) | {orig_bytes, resp_bytes, duration, conn_state, history}' out/zeek/conn.log
jq -c --arg u "$U" 'select(.uid==$u) | {fuid, mime_type, total_bytes, is_orig}' out/zeek/files.log
```

To add Community ID to `conn.log`, load the policy script: `zeek -C -r lab.pcap policy/protocols/conn/community-id-logging`. In Suricata, set `community-id: yes` in the EVE output. Then one value finds the same connection in both tools and in your SIEM.

**Practice:**
- [ ] Run the four commands above and explain each line of output
- [ ] Re-run Zeek with the Community ID script and find a beacon connection's `community_id`

---

## 4. Answering Questions with jq and zeek-cut

> [!model] Mental model: every question is a filter and a count
> "Which hosts did the most DNS queries?", "Which domains are new?", "Who sent the most data out?" Each is a select, a field, and a sort with a count. With JSON logs, `jq` does all of it; with Zeek's default tab-separated logs, `zeek-cut` picks the columns.

```bash
cd lab/nsm/out/zeek

# who talked to what, by service and outcome
jq -r '[.["id.resp_h"], (.["id.resp_p"]|tostring), .proto, (.service // "-"), .conn_state] | join(" ")' conn.log | sort | uniq -c | sort -rn | head

# the biggest uploads
jq -r 'select(.orig_bytes != null) | [.["id.orig_h"], .["id.resp_h"], (.["id.resp_p"]|tostring), (.orig_bytes|tostring), (.resp_bytes|tostring)] | join(" ")' conn.log | sort -k4 -nr | head -3

# registered domains queried, with counts
jq -r '.query | split(".") | .[-2:] | join(".")' dns.log | sort | uniq -c | sort -rn

# HTTP requests
jq -c '{method, host, uri, request_body_len, user_agent, status_code}' http.log
```

With the default tab-separated logs (what most Zeek installs write unless you switch to JSON), `zeek-cut` selects columns by name and `-d` turns timestamps into dates:

```bash
zeek-cut -d ts id.orig_h id.resp_h id.resp_p service orig_bytes resp_bytes conn_state < conn.log | grep 8080
```

In a SOC, the same logs go into a SIEM (Splunk, Elastic, Microsoft Sentinel) or a dedicated tool such as Security Onion, Brim/Zui or Malcolm, and you write the same questions in that tool's query language. See [[S05 - SIEM & Detection Engineering]].

**Production notes:** Zeek runs as a cluster on a sensor (`zeekctl` or the newer management framework), rotates logs hourly, and is extended with scripts and packages (`zkg`), for example JA4 fingerprints or detection of specific malware.

**Practice:**
- [ ] Run the four `jq` queries and write one sentence per query on what it shows about the scenario
- [ ] Write a query that lists every connection to `172.28.0.66` with its time and byte counts

---

## 5. What You Will Stumble Upon at Work

- **Security Onion or Malcolm** dashboards built on Zeek and Suricata logs: the same fields, behind a web interface.
- **`OTH` and `SH` states everywhere**, caused by a sensor seeing only one direction of traffic (asymmetric routing): check sensor placement before believing the logs.
- **Missed bytes** (`missed_bytes` above 0): the sensor dropped packets, so byte counts and file extraction are incomplete.
- **`weird.log` noise** from odd but harmless devices; a few weird names (`bad_TCP_checksum`, `active_connection_reuse`) are normal.
- **DNS logs as the most useful log** in many investigations: almost everything starts with a lookup.
- **Encrypted traffic**: `http.log` is nearly empty in modern networks; `ssl.log` and `conn.log` carry the investigation.

---

## Read the Output

Real output from Zeek on the lab capture. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `conn_state` counts for the whole capture. What happened?
> ```text
>     198 REJ
>     164 SF
>       4 RSTR
>       2 RSTO
> ```
> **198 refused connections** (`REJ`: SYN answered by RST, the port is closed) in a 4-minute capture of one machine is a **port scan**. Grouping them by destination shows 98 to `.20` and 100 to `.53`: the top 100 ports on two hosts, with only the shop's two open ports (80 and 443) missing from `.20`. The 164 `SF` are completed connections (DNS, web, the beacon, the upload). The two `RSTO` belong to the scan too: history `ShR` (SYN, SYN-ACK, then reset by the scanner) on ports 80 and 443 of `.20`, the open ports, which a SYN scan never completes. The four `RSTR` are the shop's HTTPS server resetting finished sessions (history `ShADadfr`).

> [!output] `zeek-cut` on conn.log, connections to port 8080:
> ```text
> 2026-12-19T11:29:54+0000	172.28.0.10	172.28.0.53	8080	-	0	0	REJ
> 2026-12-19T11:29:54+0000	172.28.0.10	172.28.0.20	8080	-	0	0	REJ
> 2026-12-19T11:30:35+0000	172.28.0.10	172.28.0.66	8080	http	3000187	120	SF
> ```
> The first two lines are part of the scan: refused, no bytes. The third is different: a completed **HTTP connection on port 8080** to `.66` that sent **3,000,187 bytes and received 120**. Zeek identified HTTP by content, not port. Almost all bytes going out on one connection is an upload; the next step is the `http.log` and `files.log` lines with the same `uid`.

> [!output] The upload's `uid`, followed into conn.log and files.log:
> ```text
> {"orig_bytes":3000187,"resp_bytes":120,"duration":1.01,"conn_state":"SF","history":"ShADawdfF"}
> {"fuid":"Ffdr233jw977yB8b68","mime_type":null,"total_bytes":3000000,"is_orig":true}
> {"fuid":"FszpweZQYox4kab6","mime_type":null,"total_bytes":2,"is_orig":false}
> ```
> One connection, one second, 3 MB sent. `files.log` shows a 3,000,000-byte file sent by the originator (`is_orig: true`) with **no recognisable file type** (`mime_type` null): Zeek could not match its first bytes to any known format. Encrypted or compressed data looks like that, which is what an attacker's archive usually is. The 2-byte file going the other way is the server's reply (`ok`).

> [!output] `jq` on dns.log: registered domains and their query counts.
> ```text
>     135 cdn-check.example
>       8 shop.example
> ```
> One machine made **135 queries for one domain** in four minutes, against 8 for the shop it actually browsed. Normal software does not look up the same domain 135 times in four minutes, because answers are cached for their TTL. The next step is to look at the full names under `cdn-check.example`: unique, random-looking subdomains would mean DNS tunnelling (see [[Hunting C2, Tunnelling & Exfiltration]]).

---

## Self-Check Questions

> [!question]- 1. What is the difference between Zeek and Suricata?
> Zeek logs every conversation it understands, without judging; Suricata matches traffic against rules and raises alerts (and also writes protocol logs).

> [!question]- 2. In conn.log, what are `orig` and `resp`?
> The originator, which started the connection, and the responder, which answered.

> [!question]- 3. What do `S0` and `REJ` mean?
> `S0`: a SYN got no answer. `REJ`: the SYN was answered with a reset (closed port).

> [!question]- 4. What does `history` `ShADadfF` describe?
> A full handshake, data in both directions, and both sides closing with FIN: a clean connection.

> [!question]- 5. How do you find the HTTP request and file belonging to a connection?
> Use the connection's `uid`: every log line about that connection carries it.

> [!question]- 6. What is Community ID for?
> A standard hash of the connection's addresses, ports and protocol, so the same connection can be matched across Zeek, Suricata, Wireshark, EDR and the SIEM.

> [!question]- 7. How does Zeek know port 8080 carries HTTP?
> It identifies protocols by their content (dynamic protocol detection), not by port number.

> [!question]- 8. Why is there no x509.log for TLS 1.3 traffic?
> TLS 1.3 encrypts the certificate, so Zeek cannot see it.

> [!question]- 9. What does `missed_bytes` greater than 0 tell you?
> The sensor missed packets, so byte counts and extracted files for that connection are incomplete.

> [!question]- 10. Which `zeek-cut` option turns timestamps into readable dates?
> `-d`.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Run on a capture | `zeek -C -r file.pcap` (`LogAscii::use_json=T` for JSON) |
| Add Community ID | `zeek -C -r file.pcap policy/protocols/conn/community-id-logging` |
| Columns from TSV logs | `zeek-cut -d ts id.orig_h id.resp_h id.resp_p < conn.log` |
| Count states | `jq -r '.conn_state' conn.log \| sort \| uniq -c` |
| Follow a connection | `grep UID *.log`, or `jq --arg u UID 'select(.uid==$u)'` |
| States | `SF` normal, `S0` no answer, `REJ` refused, `RSTO`/`RSTR` reset, `OTH` no SYN seen |
| History letters | `S` SYN, `h` SYN-ACK, `A` ACK, `D` data, `F` FIN, `R` reset; uppercase = originator |
| Lab | `cd lab/nsm && ./zeek.sh` |

---

## Connections

- **Parent:** [[S04 - Network Security Monitoring]]
- **Related:** [[Network Visibility & Packet Capture]], [[Suricata IDS & Rules]], [[Hunting C2, Tunnelling & Exfiltration]], [[DNS & Name Resolution]], [[Packet Analysis]]
