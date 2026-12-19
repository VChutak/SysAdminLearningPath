---
title: "S04 - Network Security Monitoring"
parent: "[[Security Roadmap]]"
order: 204
status: core-concept
track: security
requires:
  - "[[13 - Networking]]"
  - "[[15 - Troubleshooting]]"
tags: [security, roadmap, network, nsm]
category: Security Roadmap
verified: 2026-12-19
difficulty: hard
outcome: "Collect network evidence in the right places, read it with Zeek, Suricata and TLS metadata, and find command-and-control, tunnelling and data theft even when the traffic is encrypted."
---

# S04 - Network Security Monitoring

**Parent:** [[Security Roadmap]] | **Previous:** [[S03 - Active Directory & Entra ID]] | **Next:** [[S05 - SIEM & Detection Engineering]]

> [!info] Core Spine Node (Security track)
> See attacks in network traffic: what was talked to, how, and what was taken. Every intrusion has to use the network to receive commands and to move data out, and the network is harder for an attacker to clean up than an endpoint.

> [!abstract] Spine node
> Five notes around one lab. `lab/nsm/` is a small Docker network where a victim machine browses a web shop while an attacker scans the network, runs an HTTPS beacon, smuggles a customer file out through DNS and uploads an archive. A sensor records every packet. You then find each step with `tcpdump` and `tshark`, Zeek's logs, Suricata rules you write yourself, TLS fingerprints, and hunting scripts, and you rebuild the stolen file from DNS logs alone. Everything runs on your computer, with nothing installed but Docker, `jq`, Python and Wireshark's command-line tools.

## Before you start

Builds on (learn these first):

- [[13 - Networking]]
- [[15 - Troubleshooting]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Packet Analysis]]
- [[Firewall & Packet Filtering]]
- [[TLS Certificates]]
- [[DNS & Name Resolution]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| SPAN ports, taps, host and cloud capture, flow logs; full capture vs protocol logs vs flows; `tcpdump` for evidence, BPF filters, capture summaries; the spine's lab | [[Network Visibility & Packet Capture]] |
| Zeek's logs and what each answers, `conn_state` and `history`, pivoting with `uid` and Community ID, answering questions with `jq` and `zeek-cut` | [[Zeek Network Logs]] |
| IDS vs IPS, ET Open and other rulesets, rule anatomy and sticky buffers, writing and testing rules on a capture, `eve.json`, tuning with thresholds and suppressions | [[Suricata IDS & Rules]] |
| What TLS 1.2, 1.3, QUIC and DoH still reveal, SNI and certificates, certificate red flags, JA4 and JA4+ fingerprints, Encrypted Client Hello, TLS inspection trade-offs | [[Encrypted Traffic Analysis]] |
| Beaconing and how to score it, DNS tunnelling and rebuilding the data, exfiltration by direction and volume, the hunting loop, RITA and Security Onion | [[Hunting C2, Tunnelling & Exfiltration]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar protocol field, Zeek log column or Suricata keyword
- Drafting `jq` queries, BPF filters and Suricata rules, which you then test on the lab capture
- Summarising a long list of alerts or connections into a timeline for your report

Keep it safe:

- Never paste real captures, internal IP addresses, hostnames or alert data into an unapproved AI tool
- AI often invents rule keywords and log fields: run every rule with `suricata -T` and every query on real logs
- Attackers use AI to write new implants with unfamiliar fingerprints, which is why behaviour (timing, volume, rarity) matters more than signatures; see [[S11 - AI-Enabled Attacks]]

## Certifications

- Blue Team Level 1 (network analysis domain)
- CompTIA CySA+ (CS0-003)
- CompTIA Security+ (SY0-701): monitoring and data sources

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Network Visibility & Packet Capture]]: Choose between a SPAN port, a network tap, host capture, cloud traffic mirroring and flow logs for a given network
1. [[Zeek Network Logs]]: Run Zeek on a capture and name what each main log records
1. [[Suricata IDS & Rules]]: Explain IDS vs IPS, signature vs anomaly detection, and where Suricata sits next to Zeek
1. [[Encrypted Traffic Analysis]]: List what a sensor can and cannot see in TLS 1.2, TLS 1.3, QUIC and DNS over HTTPS
1. [[Hunting C2, Tunnelling & Exfiltration]]: Explain why command-and-control traffic beacons, and measure beaconing from Zeek's `conn.log`

## Capstone task

> [!example] Scenario
> Your manager hands you a capture from a branch office: "One of the PCs is acting strangely. Tell me what it talked to, whether anything left, and what we should block." You use the lab to build that capture: change the victim script so the attacker's interval, domain, encoding and upload are different from the ones in the notes, record it, and investigate it as if you had not written it.

- [ ] `victim.sh` modified (a new C2 domain and interval, a different tunnel encoding or label length, a different exfiltration channel) and recorded with `./run.sh`
- [ ] A capture summary: duration, conversations, protocol mix, and the address you would look at first
- [ ] Zeek logs produced, with the scan, the beacon, the tunnel and the exfiltration each found with a saved `jq` query
- [ ] Suricata rules written for each activity, tested to fire on your capture, and tuned so the beacon alerts once, not on every check-in
- [ ] The beacon's JA4 fingerprint and server name, compared with the normal browsing traffic
- [ ] The tunnelled data rebuilt from `dns.log`, or, if your encoding prevents it, the amount of data estimated from the queries
- [ ] A one-page incident report: a timeline, what left and how much, indicators to block (domains, addresses, fingerprints), and the detections you would deploy

Done when someone else can run your rules and queries on your capture and reach the same findings, and your report lets a manager decide what to block and whether a breach notification is needed.
