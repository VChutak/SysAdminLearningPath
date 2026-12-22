---
title: "SIEM Architecture & Log Pipelines"
parent: "[[S05 - SIEM & Detection Engineering]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "SIEM"
  - "log pipeline"
  - "Elastic Common Schema"
  - "ECS"
  - "OCSF"
  - "normalisation"
  - "OpenSearch"
  - "PPL"
tags: [security, siem, logging, opensearch, ecs, ocsf]
category: Security Roadmap
verified: 2026-12-22
---

# SIEM Architecture & Log Pipelines

**Parent:** [[S05 - SIEM & Detection Engineering]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> A SIEM (security information and event management) is a search engine for logs with detection rules on top. Before a single rule can work, logs from dozens of sources have to arrive, be parsed, get the same field names and the same clock, and be stored so searches are fast. Most of a detection engineer's bugs live in that pipeline, not in the rules. This note builds a working SIEM on your computer and shows the pipeline problems the real data contains.

> [!abstract] What you will be able to do after this note
> - Draw the path of a log from the source to an alert: collect, parse, normalise, enrich, store, detect
> - Run the spine's lab: OpenSearch in Docker, loaded with 97,292 real Windows events from attack recordings
> - Explain why field names must be normalised and compare Elastic Common Schema (ECS) and OCSF
> - Find and fix the three classic pipeline bugs: case, time and silently unindexed fields
> - Answer questions with PPL (OpenSearch's piped query language) and know its equivalents in SPL and KQL

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | SIEM domain: log sources, ingestion, searching |
> | **Microsoft SC-200** | Connect data to Microsoft Sentinel, KQL basics |
> | **CompTIA CySA+ (CS0-003)** | 1.3 Tools (SIEM), 2.x Log analysis |

---

## 1. What a SIEM Does

> [!model] Mental model: a library, a translator and a night watchman
> The pipeline is a translator: every source speaks its own dialect (Windows XML, syslog, JSON from a cloud API) and has to be translated into one language. The store is a library with a good index, so any question can be answered in seconds over months of data. The rules are a night watchman who walks the library every few minutes asking the same questions and rings a bell when an answer comes back.

```text
 sources          collect          parse + normalise        store            detect          respond
 Windows  --\     agent or        fields named one way,    index with       rules run on    alert -> case
 Linux    ---+--> forwarder  -->  one timestamp, enrich -> retention  -->   schedule or --> -> SOAR playbook
 cloud    --/     (Winlogbeat,    (ECS/OCSF, GeoIP,        (hot, warm,      streaming
 network          Vector, NXLog)  asset and user owner)    cold, archive)
```

| Product | Store and query language | Where you meet it |
| :--- | :--- | :--- |
| **Splunk** (Enterprise Security) | Own indexes, SPL | Large enterprises, MSSPs |
| **Microsoft Sentinel** | Log Analytics, KQL | Microsoft 365 and Azure shops; SC-200 |
| **Elastic Security** | Elasticsearch, KQL (Kibana's), EQL, ES\|QL | Mid-size companies, many MSSPs |
| **Google SecOps** (formerly Chronicle) | Own store, UDM search, YARA-L rules | Google Cloud customers |
| **Wazuh** | OpenSearch fork, Lucene and PPL | Free, popular in small companies and labs |
| **OpenSearch** (Security Analytics) | OpenSearch, Lucene, PPL, SQL | AWS customers, the lab here |
| **CrowdStrike Falcon LogScale, Sumo Logic, QRadar** | Own languages | Seen in job adverts, same ideas |

You do not need to learn every product. The skills that move between them are: knowing your data, writing rules in a vendor-neutral format ([[Sigma Detection Rules]]), testing them ([[Detection-as-Code & Tuning]]) and reading any query language well enough to translate.

**Practice:**
- [ ] Name the SIEM and query language used by three companies whose job adverts you have saved
- [ ] Draw the pipeline above for your own home lab: which sources, which collector, which store

---

## 2. The Lab: a SIEM With Real Attack Data

> [!model] Mental model: a flight recorder from a real flight
> The OTRF Security Datasets project ran real attack tools (Empire, Covenant, Rubeus, Mimikatz, Dumpert) in a small Windows domain called `theshire.local` and recorded everything the machines logged, including the normal background noise. Loading those recordings into a SIEM gives you the closest thing to a production incident without having one.

`lab/siem/` contains a Compose file for OpenSearch 3 and OpenSearch Dashboards, scripts to download and normalise eleven recordings, and everything the next notes use. It needs Docker and about 3 GB of free memory. On Fedora, install Docker Engine first:

```bash
sudo dnf -y install dnf-plugins-core
sudo dnf config-manager addrepo --from-repofile https://download.docker.com/linux/fedora/docker-ce.repo
sudo dnf install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER      # then log out and back in
docker run --rm hello-world
```

Then start the SIEM and load the data:

```bash
cd lab/siem
docker compose up -d                       # OpenSearch on 127.0.0.1:9200, Dashboards on :5601
curl -s localhost:9200 | jq -r .version.number
./get-data.sh                              # downloads 11 recordings, writes data/events.ndjson
./load.sh                                  # index template, then bulk load
```

```text
3.10.1
97292 events from 11 recordings -> data/events.ndjson
logs-windows: 97292 events
```

| Recording | What ran |
| :--- | :--- |
| `empire_mimikatz_logonpasswords` | Mimikatz inside Empire's PowerShell agent reads lsass |
| `psh_lsass_memory_dump_comsvcs` | `rundll32 comsvcs.dll MiniDump` dumps lsass to a file |
| `cmd_lsass_memory_dumpert_syscalls` | Dumpert dumps lsass with direct system calls |
| `covenant_dcsync_dcerpc_drsuapi_DsGetNCChanges` | A user account replicates password hashes from the DC (DCSync) |
| `empire_shell_rubeus_asktgt_ptt` | Rubeus turns a stolen hash into a Kerberos ticket |
| `empire_launcher_vbs` | A VBScript launches an encoded PowerShell stager |
| `empire_psexec_dcerpc_tcp_svcctl` | PsExec-style lateral movement: a service that runs PowerShell |
| `empire_schtasks_creation_standard_user` | A scheduled task for persistence |
| `empire_wmi_local_event_subscriptions_elevated_user` | WMI event subscription persistence (79,896 events, mostly noise) |
| `empire_shell_net_localgroup_administrators` | `net localgroup Administrators` discovery |
| `cmd_bitsadmin_download_psh_script` | `bitsadmin /transfer` downloads a file |

Dashboards on `http://localhost:5601` gives you Discover (search), visualisations and the Security Analytics plugin. The notes use the command line, because commands can be copied, tested and kept in Git.

> [!warning] Lab settings only
> The Compose file switches OpenSearch's security plugin off so you need no certificates, and binds only to 127.0.0.1. A SIEM holds the most sensitive data in a company; a real one has TLS, authentication, roles and audit logging switched on.

**Practice:**
- [ ] Start the lab and load the data
- [ ] Open Dashboards, create an index pattern for `logs-windows` with `@timestamp` as the time field, and find the 11 recordings on the timeline

---

## 3. Normalisation: One Name for One Thing

> [!model] Mental model: everybody calls the same street by a different name
> Windows Security events call the user `TargetUserName` or `SubjectUserName`, Sysmon calls it `User`, Linux auth logs put it inside a message, Okta calls it `actor.alternateId`. A rule that looks for "the user" in one field misses the others. Normalising means agreeing on one name per thing, so one question works everywhere.

Two schemas dominate:

| | **Elastic Common Schema (ECS)** | **Open Cybersecurity Schema Framework (OCSF)** |
| :--- | :--- | :--- |
| Shape | Flat dotted names: `user.name`, `process.command_line`, `source.ip` | Event classes (Process Activity, Authentication, Network Activity) with typed objects |
| Origin | Elastic, now merged into OpenTelemetry semantic conventions | AWS, Splunk, IBM and others; Linux Foundation project |
| Used by | Elastic, OpenSearch, many collectors | AWS Security Lake, Splunk, CrowdStrike, Cribl |

Splunk has its own Common Information Model (CIM), Sentinel its ASIM, Google SecOps its UDM. They all solve the same problem. `normalize.py` adds a small set of ECS fields next to the original ones:

```python
out["host.name"] = ev["Hostname"].split(".")[0].upper()                  # MORDORDC.theshire.local -> MORDORDC
user = ev.get("TargetUserName") or ev.get("User") or ev.get("SubjectUserName")
out["user.name"] = user.split("\\")[-1].lower()                          # THESHIRE\pgustavo -> pgustavo
out["process.executable"] = ev.get("Image") or ev.get("NewProcessName")  # Sysmon 1 or Security 4688
```

Keeping the original fields matters: Sigma rules for Windows use Windows field names (`Image`, `CommandLine`), and an investigator wants to see the raw event. The ECS fields make cross-source questions possible, such as "every logon of `pgustavo`, whatever logged it":

```bash
./q.sh 'source=logs-windows | where `event.code`="4624" | stats count() as logons by `user.name`, LogonType | sort - logons | head 6'
```

```text
logons  user.name      LogonType
56      mordordc$      3
48      system         5
32      workstation5$  3
12      pgustavo       3
6       wec$           3
5       workstation6$  3
```

Accounts ending in `$` are computer accounts; type 3 is a network logon, type 5 a service. `pgustavo` is the only human, with 12 network logons. See [[Windows Security Event Logs]] for the logon types.

**Practice:**
- [ ] Find which of the lab's fields became `process.parent.executable`, and which Windows event writes each source field
- [ ] Look up how OCSF's Process Activity class names the command line and the parent process

---

## 4. The Three Pipeline Bugs the Data Contains

> [!model] Mental model: the pipeline lies quietly
> A broken rule usually throws an error. A broken pipeline does not: it stores the events, searches run, and nothing matches. The only defence is to test detections against known-bad events (see [[Detection-as-Code & Tuning]]) and to look at your data before you trust it.

**Bug 1: two spellings of one value.** The first load counted channels like this:

```text
events  Channel
72376   Microsoft-Windows-Sysmon/Operational
13271   security
4417    Security
```

One collector wrote `security`, another `Security`. A search for `Channel:Security` found a quarter of the Security events. Worse, Windows itself mixes case in paths and command lines: the data has `C:\windows\system32` and `C:\Windows\System32`, `/Create` and `/create`. Sigma rules are case-insensitive by definition, but a `keyword` field in OpenSearch or Elasticsearch matches exactly. With the default mapping, three of ten rules missed their attack:

```text
0    low      Local Administrators Group Listed                    (wrote 'administrators', log says 'Administrators')
0    high     Scheduled Task Created to Run Hidden PowerShell      ('/create' vs '/Create')
2    high     PowerShell With Encoded Command and Hidden Window    (missed '-W hidden')
```

The fix is in the index template: every keyword passes through a lowercase **normalizer**, so storing and searching both ignore case. `normalize.py` also writes channel names with one spelling. Splunk's searches are case-insensitive for values by default; KQL's `==` is case-sensitive and `=~` is not; Elastic has a `case_insensitive` option on term queries.

**Bug 2: three clocks.** The recordings came through different collectors:

| Field | Meaning | Example (same event) |
| :--- | :--- | :--- |
| `EventTime` | Local time on the host | `2020-08-07 10:32:22` |
| `UtcTime` | When Sysmon saw it, UTC | `2020-08-07 14:32:22.692` |
| `@timestamp` | When the collector received it | `2020-08-07T14:32:25.358Z` |

In the newer recordings it is worse: every event has `TimeCreated`, Sysmon events also have `UtcTime`, and the two differ by exactly 16 hours (`07:50:06` against `23:50:05` on the same event). Taking `UtcTime` when present and `TimeCreated` otherwise put one host's events 16 hours apart, which breaks every correlation. The rule `normalize.py` follows: **use the field every event of a source has, so events line up with each other**, store it in UTC ISO 8601, and record which field it came from. Then check the source's real offset with a known event (a logon you made yourself at a known time).

**Bug 3: fields stored but not searchable.** Keyword fields have `ignore_above`: longer values are kept in the document but not indexed, so no search finds them, and no error says so. The lab's template gives `CommandLine` and `Message` 32,766 characters, but at first `process.command_line` was not covered: dynamic templates `match` the last part of a dotted name (`command_line`), not the full path, so it fell through to the generic template with an 8,191 limit. The longest command line here is 5,199 characters, but PowerShell stagers of 9 KB and more are common. The fix was `path_match`:

```bash
curl -s 'localhost:9200/logs-windows/_mapping/field/process.command_line' | jq -c '.[].mappings[].mapping[]'
```

```text
{"type":"keyword","ignore_above":32766,"normalizer":"lc","fields":{"text":{"type":"text"}}}
```

**Practice:**
- [ ] Remove the normalizer from `load.sh`, reload, and run `./detect.sh` to see the misses yourself; then put it back
- [ ] Find an event where `@timestamp` and `UtcTime` differ by more than a second, and explain the delay

---

## 5. Asking Questions: PPL, SPL and KQL

> [!model] Mental model: every query is a funnel
> Pick the data (an index or table), filter it down, then shape what is left: count, group, sort, keep a few fields. Every SIEM language works this way; only the words change.

`q.sh` sends a PPL query to OpenSearch and prints a table:

```bash
./q.sh 'source=logs-windows | where EventID=10 and like(TargetImage, "%lsass.exe")
        and GrantedAccess!="0x1000" and GrantedAccess!="0x1400"
        | stats count() as hits by SourceImage, GrantedAccess, dataset'
```

The same question in the other big languages:

| Step | PPL (OpenSearch) | SPL (Splunk) | KQL (Sentinel) |
| :--- | :--- | :--- | :--- |
| Pick data | `source=logs-windows` | `index=windows` | `SysmonEvent` (a table) |
| Filter | `\| where EventID=10` | `EventCode=10` | `\| where EventID == 10` |
| Contains | `like(f, "%lsass.exe")` | `TargetImage="*lsass.exe"` | `\| where TargetImage endswith "lsass.exe"` |
| Count by | `\| stats count() by a, b` | `\| stats count by a, b` | `\| summarize count() by a, b` |
| Sort | `\| sort - hits` | `\| sort - count` | `\| sort by count_ desc` |
| Keep fields | `\| fields a, b` | `\| table a, b` | `\| project a, b` |
| Top N | `\| head 10` | `\| head 10` | `\| take 10` |

A useful habit is **stacking**: count everything and read the rare end. Programs started by an unusual parent are a classic:

```bash
./q.sh 'source=logs-windows | where isnotnull(`process.executable`)
        | stats count() as starts by `process.parent.executable` | sort starts | head 8'
```

```text
starts  process.parent.executable
1       system
2       c:\packages\plugins\microsoft.azure.security.iaasantimalware\1.5.5.49\antimalwareconfig.exe
2       c:\windows\system32\dispdiag.exe
2       c:\windows\system32\net.exe
2       c:\windows\system32\userinit.exe
2       c:\windows\system32\wbem\wmiprvse.exe
2       c:\windows\system32\wscript.exe
2       c:\windowsazure\guestagent_2.7.41491.993_2020-09-04_183104\waappagent.exe
```

Two of these eight are attacks: `wscript.exe` started the VBScript stager, and `wmiprvse.exe` ran the WMI persistence. The others are Azure agents and Windows itself. Stacking does not decide; it gives you a short list to read. Values are lowercase because of the normalizer: the price of case-insensitive search is that aggregations show the normalised form.

**Practice:**
- [ ] Write the lsass query above in SPL and KQL from the table, then compare with the converted Sigma rule in [[Sigma Detection Rules]]
- [ ] Stack `GrantedAccess` values for access to lsass and explain the three most common

---

## 6. What You Will Stumble Upon at Work

- **Licensing by volume.** Splunk and Sentinel charge per gigabyte ingested, so teams argue about every log source. Filtering noisy events at the collector (Cribl, Vector, Logstash) is a whole job.
- **Retention tiers.** Hot storage for 30 to 90 days, cheaper cold or archive storage for a year or more; searching the archive is slow or costs extra. Regulations (NIS2, DORA, PCI DSS) set minimums.
- **A full disk stops ingestion.** OpenSearch and Elasticsearch set indexes read-only when the disk passes the flood-stage watermark (95% by default): new events are rejected with `TOO_MANY_REQUESTS ... read-only-allow-delete`. It happened while this lab was being built. Free space, then clear the block with `PUT _all/_settings {"index.blocks.read_only_allow_delete": null}`.
- **Silent sources.** A server that stopped sending logs looks exactly like a quiet server. Alert on sources that go silent (see [[Monitoring]]).
- **Parsing failures.** Events that did not parse land in a catch-all field or a dead-letter queue. Check their count every week.
- **Clock drift and time zones.** Hosts without NTP, logs in local time, collectors that stamp arrival time. See [[Time, Hostname & Locale]].

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Event counts per channel, first load. What is wrong?
> ```text
> events  Channel
> 72376   Microsoft-Windows-Sysmon/Operational
> 13271   security
> 4417    Security
> 4256    Windows PowerShell
> ```
> The Security log appears **twice**, spelled differently by two collectors. Any search or rule written for `Security` sees only 4,417 of 17,688 Security events, and a dashboard shows two lines where there should be one. Fix it in the pipeline (one spelling) and in the store (case-insensitive keywords), then recount: after the fix the line reads `17688 security`.

> [!output] Two time fields on the same lsass access event:
> ```text
> {"TimeCreated":"2020-10-18 07:50:06.025","UtcTime":"2020-10-18 23:50:05.994","EventID":10}
> ```
> Both claim to describe the same moment and differ by **16 hours**. At least one has a wrong time zone. Mixing them would place one host's Sysmon events 16 hours away from its Security events, and a correlation over five minutes or 24 hours would never join them. Pick the field every event has (`TimeCreated` here), use it consistently, and find the true offset from an event whose real time you know.

> [!output] Rule hits before the index used a lowercase normalizer:
> ```text
> 0    low      Local Administrators Group Listed
> 0    high     Scheduled Task Created to Run Hidden PowerShell
> 2    high     PowerShell With Encoded Command and Hidden Window
> ```
> The attacks are in the data; the rules missed them because the log says `Administrators`, `/Create` and `-W hidden` and the rules say `administrators`, `/create` and `-w hidden`. Sigma treats values as case-insensitive, but OpenSearch keyword fields compare exactly. After adding the normalizer, the same rules return 2, 1 and 3 hits. A rule that returns 0 is not proof that nothing happened.

> [!output] Index statistics after loading:
> ```text
> index        docs.count store.size
> logs-windows      97292     70.5mb
> ```
> About **760 bytes per event** on disk for compressed, indexed Windows events with all fields kept. The JSON file is several times larger. Use the number to estimate: 1,000 Windows machines logging 5,000 events a day each are 5 million events, about 3.5 GB a day, 1.3 TB a year before replicas. That is why teams filter noisy events before ingestion.

---

## Self-Check Questions

> [!question]- 1. What are the stages of a SIEM pipeline?
> Collect (agents or forwarders), parse, normalise and enrich (common field names, one timestamp, asset and user context), store (indexed, with retention tiers), detect (scheduled or streaming rules) and respond (alerts become cases, possibly automated).

> [!question]- 2. Why normalise field names?
> So one rule or search works across every source that records the same thing. Without it, a rule for "the user" must list every vendor's field name and silently misses new sources.

> [!question]- 3. Name two common schemas and one difference.
> ECS (flat dotted names such as `process.command_line`, from Elastic) and OCSF (event classes with typed objects, used by AWS Security Lake and Splunk). Splunk's CIM, Sentinel's ASIM and Google's UDM are others.

> [!question]- 4. Why keep the original fields after normalising?
> Sigma rules for Windows use Windows field names, investigators need the raw event, and a normalisation bug must not destroy evidence.

> [!question]- 5. Why did three rules miss their attacks at first?
> OpenSearch keyword fields match case-sensitively and the logs mixed case (`/Create`, `Administrators`), while Sigma rules are meant to be case-insensitive. A lowercase normalizer on the keyword fields fixed it.

> [!question]- 6. What is the difference between event time and ingest time?
> Event time is when it happened on the host; ingest time is when the collector or SIEM received it. Detections and timelines should use event time; the difference between the two measures pipeline delay.

> [!question]- 7. What does `ignore_above` do, and why is it dangerous?
> Keyword values longer than the limit are stored but not indexed, so searches cannot find them. Long PowerShell command lines are exactly what attackers produce, so a low limit hides the most interesting events without any error.

> [!question]- 8. What happens when an OpenSearch node's disk passes 95%?
> The flood-stage watermark sets indexes read-only (`read-only-allow-delete`); new events are rejected. Free space, then remove the block.

> [!question]- 9. Translate `stats count() by user` into SPL and KQL.
> SPL: `| stats count by user`. KQL: `| summarize count() by user`.

> [!question]- 10. What does stacking mean in hunting?
> Counting all values of a field and reading the rare end, because attacker activity is usually rare: an unusual parent process, a rare service name, a one-off destination.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Start the SIEM | `cd lab/siem && docker compose up -d` |
| Load the data | `./get-data.sh && ./load.sh` |
| Query | `./q.sh 'source=logs-windows \| stats count() by Channel'` |
| Index list | `curl -s 'localhost:9200/_cat/indices?v'` |
| Field mapping | `curl -s localhost:9200/logs-windows/_mapping/field/NAME` |
| Clear read-only block | `PUT _all/_settings {"index.blocks.read_only_allow_delete": null}` |
| Case | Sigma: insensitive. Keyword fields: exact (use a normalizer). KQL `==` exact, `=~` not |
| Time | Store UTC ISO 8601, event time, the field every event of the source has |
| Schemas | ECS (Elastic, OpenSearch), OCSF (AWS Security Lake), CIM (Splunk), ASIM (Sentinel), UDM (Google) |

---

## Connections

- **Parent:** [[S05 - SIEM & Detection Engineering]]
- **Next:** [[Sigma Detection Rules]]
- **Related:** [[Centralized Logging]], [[14 - Logs Management]], [[Windows Security Event Logs]], [[Monitoring]], [[Time, Hostname & Locale]]
