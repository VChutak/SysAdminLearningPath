---
title: "Enrichment & Threat Intelligence"
parent: "[[S06 - SOC Operations]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "enrichment"
  - "threat intelligence"
  - "IOC"
  - "indicators of compromise"
  - "Pyramid of Pain"
  - "TLP"
tags: [security, soc, threat-intelligence, enrichment]
category: Security Roadmap
verified: 2026-12-22
---

# Enrichment & Threat Intelligence

**Parent:** [[S06 - SOC Operations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Logs say *what* happened: an IP, a host name, an account. Enrichment adds what the logs do not say: whose machine that is and how important, whether the user is an admin, whether anyone has seen that IP before. The same event can be routine or critical depending on that context, which is why SOC platforms enrich every alert before an analyst opens it.

> [!abstract] What you will be able to do after this note
> - Enrich hosts, users and IPs with asset and identity context
> - Use a threat-intelligence list properly: confidence, source, TLP and expiry
> - Run a sighting search to find every host that touched an indicator
> - Rank indicators with the Pyramid of Pain and look techniques up in ATT&CK
> - Use public services (VirusTotal, AbuseIPDB, URLscan) and platforms (MISP, OpenCTI) without leaking data

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | Threat intelligence domain |
> | **CompTIA CySA+ (CS0-003)** | 1.4 Threat intelligence and threat hunting concepts |
> | **Microsoft SC-200** | Threat intelligence in Sentinel and Defender |

---

## 1. Asset and User Context

> [!model] Mental model: a doorman who knows the residents
> A stranger at 3 a.m. and a resident at 3 a.m. are the same event on camera. The doorman's knowledge of who lives where turns footage into a decision.

The most useful enrichment is internal, not threat intelligence:

- **Asset**: role, owner, criticality, operating system, location. Sources: CMDB, asset inventory, EDR console, cloud tags.
- **User**: name, department, title, manager, admin rights, MFA status, normal working hours. Sources: Active Directory or Entra ID, HR system.
- **Normal behaviour**: does this user usually log on to this host? Does this server usually talk to the internet?

`lab/soc/enrich.py` reads lab CSV files in `context/`, written for these exercises:

```text
$ python3 enrich.py --today 2020-09-20 host:WORKSTATION6 user:pgustavo ip:172.18.39.5
host: WORKSTATION6
  asset:    Finance workstation, Windows 10, owner unassigned, criticality medium. Shared desk; nobody should log on remotely
  SIEM:     9635 events on WORKSTATION6, 2020-08-05T06:09 to 2020-09-22T02:40

user: pgustavo
  user:     P. Gustavo, Accountant, Finance; admin: local admin on WORKSTATION5; MFA: yes; manager alice. No IT duties: remote admin to other machines is unexpected

ip: 172.18.39.5
  address:  internal, belongs to WORKSTATION5 (Finance workstation)
  SIEM:     57 events on MORDORDC, WORKSTATION6, 2020-08-05T06:10 to 2020-09-20T16:16 (as logon source)
```

An accountant without IT duties used remote service management to reach a shared desk computer: context alone makes the alert serious. A missing asset ("NOT IN INVENTORY") is itself a finding: unknown devices on the network are a classic way in.

**Practice:**
- [ ] Run `enrich.py` for all three hosts in the lab and rank them by how bad a compromise would be
- [ ] Add a column `usual_hours` to `users.csv` and make `enrich.py` print it

---

## 2. Threat Intelligence Lists

> [!model] Mental model: a wanted poster with a date and a source
> A poster is only useful if you know who issued it, how sure they were, and whether it is still current. An IP that hosted malware last year may belong to a hospital today.

An **indicator of compromise** (IOC) is an observable that points at malicious activity: IP, domain, URL, file hash, email address, user agent, registry key, named pipe. Each entry in a good intel list carries:

- **Source**: your own incident, a vendor report, a sharing community, an open feed
- **Confidence**: how sure the source is that it is malicious
- **TLP** (Traffic Light Protocol 2.0): who you may share it with. `TLP:CLEAR` public, `TLP:GREEN` your community, `TLP:AMBER` your organisation and its clients who need it (`TLP:AMBER+STRICT`: your organisation only), `TLP:RED` named recipients only
- **First seen and expiry**: IPs and domains change hands; old indicators cause false positives

The lab's list, `context/intel.csv`:

```text
ip: 10.10.10.5
  address:  internal, not in the asset inventory
  intel:    Empire C2 server seen in an earlier incident | confidence high, TLP:AMBER, source: internal IR case 2020-0812
  SIEM:     38 events on WORKSTATION5, WORKSTATION6, 2020-08-07T14:32 to 2020-09-20T16:17
```

Run with a later date and the same entry warns:

```text
  intel:    Empire C2 server seen in an earlier incident | confidence high, TLP:AMBER, source: internal IR case 2020-0812 | EXPIRED 2021-08-12: re-check before trusting
```

Not every match means much. The list also holds the service name `Updater`, marked low confidence: "Generic name: not an indicator on its own". Thousands of legitimate services are called something similar.

**Practice:**
- [ ] Add an indicator from a public report you trust to `intel.csv`, with source, confidence, TLP and expiry, and enrich it
- [ ] Explain why the IE11 user agent is marked low confidence even though Empire uses it by default

---

## 3. Sightings: Who Else Touched It?

> [!model] Mental model: checking the guest book
> When you find a fake key, you do not just change the one lock. You check the guest book for everyone who used that key.

The most valuable question after a true positive: **where else did this indicator appear?** The sighting check in `enrich.py` searches the SIEM for every event with the IP. For `10.10.10.5`: 38 events on **two** hosts, starting **2020-08-07**, six weeks before the WORKSTATION6 alert. WORKSTATION5 had been talking to the same server since August. The case is not one compromised shared desk; the Finance user's own workstation has been in contact with the attacker's server for weeks, and is the most likely place `pgustavo`'s credentials were taken from. (In the lab the recordings were made separately, but the investigation method is the same.)

This is scoping: the investigation grows from the alert to everything the indicator and the account touched. Without it, the SOC cleans WORKSTATION6 and the attacker carries on from WORKSTATION5.

Search for each indicator type in the field that holds it: destination IP and DNS query logs for addresses and domains, proxy logs for URLs and user agents, EDR or Sysmon hashes for files, mail logs for senders and subjects.

**Practice:**
- [ ] Run a sighting for `user:pgustavo` and list every host the account appears on
- [ ] Write the PPL query that lists every process that connected to `10.10.10.5`, with host and time (hint: `../siem/q.sh`)

---

## 4. The Pyramid of Pain and ATT&CK

> [!model] Mental model: what it costs the attacker to change
> Blocking a hash costs the attacker a recompile. Blocking a technique costs them a new way of working. Spend your effort where changing costs them most.

David Bianco's Pyramid of Pain ranks indicators by how much pain blocking them causes the attacker, from bottom to top:

| Level | Example from the lab | Cost to change |
| :--- | :--- | :--- |
| Hash values | the stager script's hash | trivial: change one byte |
| IP addresses | `10.10.10.5` | easy: a new server |
| Domain names | (none here) | simple: register a new one |
| Network and host artefacts | `/news.php`, the IE11 user agent, a service running `cmd /c ... -enc` | annoying: change the tool's settings |
| Tools | PowerShell Empire | challenging: learn another framework |
| Tactics, techniques and procedures | remote service creation, AMSI bypass | tough: change how they operate |

Block IOCs quickly, but write detections for the upper levels: the S05 rules for "service that runs a shell" and "encoded PowerShell with a hidden window" catch Empire, its forks and the next AI-written tool alike. AI-generated malware makes the bottom of the pyramid worth even less: every sample can have a new hash ([[S11 - AI-Enabled Attacks]]).

ATT&CK IDs in rules and reports are only useful if everyone reads them the same way; `enrich.py` looks them up in the ATT&CK data from S05:

```text
technique: T1569.002
  ATT&CK:   Service Execution (execution)
technique: T1059.001
  ATT&CK:   PowerShell (execution)
```

**Practice:**
- [ ] Place every indicator from the WORKSTATION6 case on the pyramid
- [ ] Look up the ATT&CK techniques for the AMSI bypass and for turning off script block logging, and check they are not revoked

---

## 5. Public Services and Intel Platforms

> [!model] Mental model: asking the neighbours, carefully
> Other people may have seen your stranger before. But asking loudly in the street also tells the stranger you are on to them.

Public lookups an analyst uses daily:

| Service | For | Careful with |
| :--- | :--- | :--- |
| VirusTotal | File hashes, URLs, domains, IPs: verdicts from many engines, relations | **Uploading** a file shares it with every paying customer; search the hash instead |
| AbuseIPDB, GreyNoise | IP reputation; GreyNoise tells mass internet scanners from targeted traffic | Shared cloud IPs have mixed histories |
| URLscan.io | Screenshot and requests of a URL, from their servers | Public scans are visible to everyone, including the attacker |
| Shodan, Censys | What an internet-facing IP runs | |
| WHOIS, passive DNS | Domain age and history | New domains (days old) are suspicious |

From the command line, with your own key (shown for reference; the lab does not call the internet):

```bash
curl -s -H "x-apikey: $VT_API_KEY" https://www.virustotal.com/api/v3/files/<sha256> | jq '.data.attributes.last_analysis_stats'
```

Companies collect intel in a **threat intelligence platform**: MISP (open source, sharing communities, events with attributes and tags) or OpenCTI (open source, STIX 2.1 knowledge graph), and feed it to the SIEM and firewalls automatically. National CERTs and sector ISACs share through MISP.

**Rules for safe handling**: defang indicators in writing; open suspicious URLs only in an isolated browser or sandbox; never upload files that may hold company data to public services without permission; respect the TLP of what you received when you share.

**Practice:**
- [ ] Compute the SHA-256 of the HTML attachment in `mail/phish.eml` (`mailcheck.py` prints it) and explain why you would search VirusTotal for the hash rather than upload the file
- [ ] Read the MISP data model page and map the lab's `intel.csv` columns to MISP attributes and tags

---

## 6. What You Will Stumble Upon at Work

- **Feeds that flood the SIEM** with stale indicators: thousands of matches on old IPs that now belong to cloud providers. Expiry and confidence fields exist for this.
- **Enrichment built into the SIEM or XDR**: Sentinel's entity pages, Splunk's asset and identity framework, Defender's device and user timelines. Learn where they get their data and how stale it is.
- **CMDBs that are wrong**: the asset owner left two years ago. Report it; your enrichment is only as good as the inventory.
- **Vendor threat reports** with IOCs and ATT&CK mappings: hunt for the indicators, then check whether your rules would catch the techniques.
- **Requests to "just block it"**: blocking a shared CDN IP can cut off a business tool. Check what else lives on it first.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Enriching the account:
> ```text
> user: pgustavo
>   user:     P. Gustavo, Accountant, Finance; admin: local admin on WORKSTATION5; MFA: yes; manager alice. No IT duties: remote admin to other machines is unexpected
>   SIEM:     980 events on WORKSTATION5, MORDORDC, WORKSTATION6, 2020-08-05T06:10 to 2020-09-22T02:39
> ```
> > [!note]- What it means
> > An accountant with local admin rights only on their own workstation and no IT duties. The account appears on three hosts, including the domain controller, which is normal for authentication but worth checking. Remote service creation from this account is out of character, so the WORKSTATION6 alert cannot be an admin's routine work.

> [!output] Enriching the destination IP:
> ```text
> ip: 10.10.10.5
>   address:  internal, not in the asset inventory
>   intel:    Empire C2 server seen in an earlier incident | confidence high, TLP:AMBER, source: internal IR case 2020-0812
>   SIEM:     38 events on WORKSTATION5, WORKSTATION6, 2020-08-07T14:32 to 2020-09-20T16:17
> ```
> > [!note]- What it means
> > The address is private but no known asset owns it, the company's own incident team has seen it as an Empire server, and two hosts have contacted it, the first six weeks earlier. The scope now includes WORKSTATION5 since August. TLP:AMBER means the indicator may be shared inside the company and with clients who need it to protect themselves, not posted publicly.

> [!output] The same indicator, enriched a year later:
> ```text
>   intel:    Empire C2 server seen in an earlier incident | confidence high, TLP:AMBER, source: internal IR case 2020-0812 | EXPIRED 2021-08-12: re-check before trusting
> ```
> > [!note]- What it means
> > The entry passed its expiry date. The address may have been reassigned since, so a match today could be an innocent machine. Expired indicators should stop raising alerts automatically and be re-checked or removed; otherwise old intel slowly fills the queue with false positives.

> [!output] Enriching a service name:
> ```text
> service: Updater
>   intel:    Generic name: not an indicator on its own | confidence low, TLP:CLEAR, source: none
> ```
> > [!note]- What it means
> > The name matches the intel list, but the entry says it is too generic to mean anything. A match is not a verdict: always read confidence and description. Blocking or alerting on every service called "Updater" would hit legitimate software; detect the behaviour (a service running a shell) instead.

---

## Self-Check Questions

> [!question]- 1. Why is internal context often more useful than threat intelligence?
> The same event is routine or critical depending on whose asset it is, how important it is, and what the user normally does; intel cannot tell you that.

> [!question]- 2. What should every threat-intelligence entry record?
> Source, confidence, TLP, first seen and expiry, and a description.

> [!question]- 3. What does TLP:AMBER allow?
> Sharing within your organisation and with its clients who need the information to protect themselves.

> [!question]- 4. What is a sighting search, and why run it after a true positive?
> A search for every occurrence of an indicator across all logs; it reveals other affected hosts and accounts, the true scope.

> [!question]- 5. What did the sighting for 10.10.10.5 change in the lab case?
> It showed WORKSTATION5 had contacted the server since August, so the compromise started there, weeks earlier.

> [!question]- 6. Why are hashes at the bottom of the Pyramid of Pain?
> The attacker changes them by changing one byte; blocking them costs almost nothing to evade.

> [!question]- 7. Why search VirusTotal for a hash instead of uploading the file?
> Uploads are shared with other customers and may contain company data or tip off the attacker.

> [!question]- 8. Why do indicators expire?
> IP addresses and domains change owners; stale entries cause false positives on innocent systems.

> [!question]- 9. What are MISP and OpenCTI?
> Open-source threat intelligence platforms for collecting, sharing and feeding indicators and context to security tools.

> [!question]- 10. Why write detections for TTPs as well as blocking IOCs?
> TTPs are expensive for attackers to change, so the detection keeps working when the IPs and hashes change.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Enrich | `python3 enrich.py host:H user:U ip:I technique:T1059.001 INDICATOR` |
| Pretend a date | `--today 2021-09-01` (expiry checks) |
| Context files | `context/assets.csv`, `users.csv`, `intel.csv` |
| TLP 2.0 | CLEAR, GREEN, AMBER, AMBER+STRICT, RED |
| Pyramid of Pain | hashes, IPs, domains, artefacts, tools, TTPs |
| Hash a file | `sha256sum file` |
| Defang | `hxxp://example[.]com`, `10[.]10[.]10[.]5` |
| Platforms | MISP, OpenCTI; STIX 2.1 format, TAXII transport |

---

## Connections

- **Parent:** [[S06 - SOC Operations]]
- **Previous:** [[Alert Triage & Investigation]] | **Next:** [[Phishing Analysis]]
- **Related:** [[Attack Lifecycle & MITRE ATT&CK]], [[ATT&CK Coverage & Risk-Based Alerting]], [[S11 - AI-Enabled Attacks]]
