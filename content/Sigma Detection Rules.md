---
title: "Sigma Detection Rules"
parent: "[[S05 - SIEM & Detection Engineering]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Sigma"
  - "Sigma rules"
  - "sigma-cli"
  - "pySigma"
  - "detection rule"
tags: [security, siem, sigma, detection]
category: Security Roadmap
verified: 2026-12-22
---

# Sigma Detection Rules

**Parent:** [[S05 - SIEM & Detection Engineering]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Sigma is a vendor-neutral format for detection rules: YAML that describes which log events to look for, which tools then convert into Splunk SPL, Elastic queries, Sentinel KQL, OpenSearch and dozens of others. It is to log detection what YARA is to files and Suricata rules are to network traffic. Thousands of community rules exist in Sigma, and job adverts for detection engineers and SOC analysts name it more and more often.

> [!abstract] What you will be able to do after this note
> - Read a Sigma rule: log source, detection selections, condition, metadata
> - Write rules with modifiers (`endswith`, `contains|all`), lists and filters
> - Validate rules with `sigma check` and convert them with `sigma convert`, choosing the right pipeline
> - Run ten rules against the lab SIEM and see each one catch a real attack
> - Read a converted query well enough to spot what the conversion got wrong

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | SIEM domain: writing and using detection rules |
> | **Microsoft SC-200** | Analytics rules in Sentinel (Sigma converts to KQL) |
> | **CompTIA CySA+ (CS0-003)** | 1.3 Tools, 2.x Detection and analysis |

---

## 1. Anatomy of a Rule

> [!model] Mental model: a recipe card, not a cooked dish
> A Sigma rule says what to look for in words every SIEM can understand: "process creation on Windows where the image ends with `rundll32.exe` and the command line contains `comsvcs` and `MiniDump`". It never says how a particular SIEM stores that. A converter cooks the recipe for your kitchen.

A rule from the lab, `rules/proc_creation_comsvcs_minidump.yml`:

```yaml
title: LSASS Dump With comsvcs.dll MiniDump
id: 5b0c7a1e-3c55-4d6e-9a4e-2f1d7c0b9a02     # a UUID, never changes, even when the title does
status: test                                  # experimental -> test -> stable
description: rundll32 calls the MiniDump export of comsvcs.dll ...
references:
  - https://lolbas-project.github.io/lolbas/Libraries/comsvcs/
author: SysAdmin Learning Path lab
date: 2026-12-22
tags:
  - attack.credential-access                  # ATT&CK tactic
  - attack.t1003.001                          # ATT&CK technique: LSASS Memory
logsource:                                    # WHICH events
  category: process_creation
  product: windows
detection:                                    # WHAT inside them
  selection:
    Image|endswith: '\rundll32.exe'
    CommandLine|contains|all:
      - 'comsvcs'
      - 'MiniDump'
  condition: selection
falsepositives:
  - Unlikely
level: high                                   # informational, low, medium, high, critical
```

| Part | Meaning |
| :--- | :--- |
| `logsource` | Abstract source: `category` (process_creation, process_access, network_connection, file_event, registry_set...), `product` (windows, linux, aws, okta...), `service` (security, system, sysmon, sshd...) |
| Selection | A map: every key must match (AND). A list of values under one key: any may match (OR) |
| Modifiers | `contains`, `startswith`, `endswith`, `all` (every list value), `re`, `cidr`, `base64offset`, `windash` (also `/` and `-` variants), `exists` |
| `condition` | Combines selections: `selection and not filter`, `1 of selection_*`, `all of them` |
| `level` | How severe a true positive is, not how often the rule fires |
| `falsepositives` | Known benign causes: the start of tuning |

Values are **case-insensitive** unless you use the `cased` modifier, and wildcards `*` and `?` work in plain values. The full specification lives at `sigmahq.io`; version 2 added correlation rules and filters as separate files.

**Practice:**
- [ ] Read three rules in the SigmaHQ repository (`rules/windows/process_creation/`) and say in one sentence what each detects
- [ ] Find a rule that uses `windash` and explain why it exists

---

## 2. Writing Rules for the Lab Data

> [!model] Mental model: write from the evidence, not from memory
> Look at what the attack actually logged, pick the parts the attacker cannot easily change, and describe those. A rule copied from a blog post may use fields your logs do not have.

The data showed every attack in [[SIEM Architecture & Log Pipelines]]. For example, the processes started during the recordings:

```bash
./q.sh 'source=logs-windows | where EventID=1 and Channel="Microsoft-Windows-Sysmon/Operational"
        and (like(Image,"%schtasks.exe") or like(Image,"%net.exe"))
        | fields dataset, ParentImage, CommandLine'
```

```text
empire_schtasks_creation_standard_user  ...\powershell.exe  "C:\windows\system32\schtasks.exe" /Create /F /SC DAILY /ST 09:00
                                                             /TN MordorSchtask /TR "C:\Windows\System32\WindowsPowerShell\v1.0\
                                                             powershell.exe -NonI -W hidden -c \"IEX ([Text.Encoding]::UNICODE.
                                                             GetString([Convert]::FromBase64String((gp HKCU:\Software\Microsoft\
                                                             Windows\CurrentVersion debug).debug)))\""
empire_shell_net_localgroup_administrators  ...\powershell.exe  "C:\windows\system32\net.exe" localgroup Administrators
```

The task name (`MordorSchtask`) and the time are the attacker's choice; that `schtasks /create` starts a hidden PowerShell is not. The lab has ten rules:

| Rule | Event | Key logic | Level |
| :--- | :--- | :--- | :--- |
| `proc_access_lsass_suspicious` | Sysmon 10 | `TargetImage` lsass with read rights (`0x1010`, `0x1410`, `0x1fffff`...) minus known agents | high |
| `proc_creation_comsvcs_minidump` | Sysmon 1 | rundll32 + `comsvcs` + `MiniDump` | high |
| `proc_creation_powershell_encoded` | Sysmon 1 | PowerShell with `-enc` **and** a hidden window | high |
| `proc_creation_wmiprvse_child_powershell` | Sysmon 1 | Parent `WmiPrvSE.exe`, child PowerShell or cmd | medium |
| `proc_creation_schtasks_powershell` | Sysmon 1 | `schtasks /create` with hidden PowerShell | high |
| `proc_creation_bitsadmin_download` | Sysmon 1 | `bitsadmin /transfer` | medium |
| `proc_creation_net_admins_discovery` | Sysmon 1 | `net localgroup administrators` | low |
| `win_security_dcsync` | Security 4662 | Replication rights GUIDs, account not ending in `$` | critical |
| `win_system_service_install_shell` | System 7045 | New service whose path runs cmd or PowerShell | high |
| `win_security_tgt_rc4_user` | Security 4768 | TGT with RC4 (`0x17`) for a user | medium |

Two show the important patterns. Filters, written as separate selections and removed in the condition:

```yaml
detection:
  selection:
    TargetImage|endswith: '\lsass.exe'
    GrantedAccess: ['0x1010', '0x1410', '0x1438', '0x143a', '0x1fffff']
  filter_system:
    SourceImage|startswith: ['C:\windows\system32\csrss.exe', 'C:\windows\system32\wininit.exe']
  filter_azure_agent:
    SourceImage|startswith: 'C:\WindowsAzure\GuestAgent_'
    SourceImage|endswith: '\CollectGuestLogs.exe'
  condition: selection and not 1 of filter_*
```

And several selections that must all match, so neither half alone fires:

```yaml
detection:
  selection_img:
    Image|endswith: '\powershell.exe'
  selection_enc:
    CommandLine|contains: [' -enc ', ' -e ', ' -encodedcommand ']
  selection_hidden:
    CommandLine|contains: [' -w 1 ', ' -w hidden ', ' -windowstyle hidden ']
  condition: all of selection_*
```

PowerShell accepts any unambiguous prefix of a parameter (`-e`, `-en`, `-enco`...) and `-` or `/`. A real rule needs `windash` and more variants, or a regular expression; the lab's version catches what the data contains, and [[Detection-as-Code & Tuning]] shows how tests keep such rules honest.

> [!tip] Behaviour beats names
> `MordorSchtask`, `Outflank-Dumpert.exe` and `Updater` are names the attacker picked. Rules on them break the next time. Rules on behaviour (rights requested on lsass, a service that runs a shell, replication by a user) survive renamed tools, and AI-written malware that never existed before still has to do those things. See [[S11 - AI-Enabled Attacks]].

The tester below runs a rule against fourteen process events, each labelled malicious or benign, so you see alerts, false positives and misses while you edit. The first preset is deliberately too broad: change `'-enc'` until the false positive disappears and the encoded command is still caught, then try the `windash` modifier.

```explore detect
```

**Practice:**
- [ ] Write a rule for the VBScript stager in `empire_launcher_vbs`: `wscript.exe` or `cscript.exe` starting PowerShell
- [ ] Rewrite the encoded PowerShell rule with the `windash` modifier and the prefixes `-e`, `-en`, `-enc`

---

## 3. Validating and Converting

> [!model] Mental model: a compiler with a dialect file
> `sigma convert` is a compiler. The **backend** is the target language (Splunk, Lucene, ES|QL, KQL...). The **pipeline** is a dialect file that renames fields and adds conditions for how your SIEM stores the data: `Image` becomes `process.executable` for Elastic, `logsource: process_creation` becomes `EventID=1` on the Sysmon channel.

Install the tools in a virtual environment:

```bash
python3 -m venv ~/venvs/sigma && . ~/venvs/sigma/bin/activate
pip install sigma-cli pysigma-backend-opensearch pysigma-backend-splunk \
            pysigma-backend-sqlite pysigma-pipeline-sysmon pysigma-pipeline-windows
sigma list targets
sigma check rules/
```

```text
Found 0 errors, 0 condition errors and 0 issues.
No rule errors found.
No condition errors found.
No validation issues found.
```

`sigma check` downloads the current ATT&CK data and checks the tags against it. That check caught something on the first run:

```text
issue=InvalidATTACKTagIssue severity=medium description=Invalid MITRE ATT&CK tagging
  rule=rules/proc_creation_bitsadmin_download.yml tag=attack.defense-evasion
```

ATT&CK version 20 replaced the Defense Evasion tactic with **Stealth** and **Defense Impairment**; rules and courses written before then still use the old tag. See [[Attack Lifecycle & MITRE ATT&CK]].

Converting one rule for four SIEMs:

```bash
sigma convert -t splunk -p splunk_windows -p sysmon rules/proc_access_lsass_suspicious.yml
sigma convert -t opensearch_lucene -p sysmon -p windows-logsources rules/proc_access_lsass_suspicious.yml
sigma convert -t esql -p ecs_windows rules/proc_creation_comsvcs_minidump.yml
sigma convert -t sqlite rules/proc_creation_comsvcs_minidump.yml
```

```text
source="WinEventLog:Microsoft-Windows-Sysmon/Operational" EventCode=10 TargetImage="*\\lsass.exe" (GrantedAccess IN
("0x1010", "0x1410", "0x1438", "0x143a", "0x1fffff")) NOT (SourceImage IN ("C:\\windows\\system32\\csrss.exe*",
"C:\\windows\\system32\\wininit.exe*") OR (SourceImage="C:\\WindowsAzure\\GuestAgent_*" SourceImage="*\\CollectGuestLogs.exe"))

Channel:Microsoft\-Windows\-Sysmon\/Operational AND (EventID:10 AND ((TargetImage:*\\lsass.exe AND (GrantedAccess:(0x1010
OR 0x1410 OR 0x1438 OR 0x143a OR 0x1fffff))) AND (NOT ((SourceImage:(C\:\\windows\\system32\\csrss.exe* OR ...

from * metadata _id, _index, _version | where ends_with(to_lower(`process.executable`), "\\rundll32.exe") and
to_lower(`process.command_line`) like "*comsvcs*" and to_lower(`process.command_line`) like "*minidump*"

SELECT * FROM logs WHERE Image LIKE '%\\rundll32.exe' ESCAPE '\' AND (CommandLine LIKE '%comsvcs%' ESCAPE '\' AND
CommandLine LIKE '%MiniDump%' ESCAPE '\')
```

Read them: the Sysmon pipeline turned `category: process_access` into `EventID 10` on the Sysmon channel; the ECS pipeline renamed `Image` to `process.executable` and lowercased both sides so case does not matter. For Microsoft Sentinel there is a KQL backend (`pysigma-backend-kusto`); at the time of writing its release lagged behind pySigma 2 and failed to load next to the others, so check compatibility before installing it into the same environment. Sentinel and Elastic can also import Sigma directly.

**Practice:**
- [ ] Convert the DCSync rule for Splunk and read which index and source type the pipeline assumed
- [ ] Convert any rule with `-p ecs_windows` and find a field whose ECS name surprised you

---

## 4. Running the Rules on the SIEM

> [!model] Mental model: a fire drill
> A rule is untested until it has fired on the attack it was written for. The lab has the attacks, so every rule gets a drill.

`detect.sh` converts each rule to a Lucene query, runs it against `logs-windows` and counts the hits per recording:

```bash
./detect.sh
```

```text
5    high     Suspicious Access to LSASS Memory
             2  cmd_lsass_memory_dumpert_syscalls
             2  psh_lsass_memory_dump_comsvcs
             1  empire_mimikatz_logonpasswords
1    medium   File Download With bitsadmin
             1  cmd_bitsadmin_download_psh_script
1    high     LSASS Dump With comsvcs.dll MiniDump
             1  psh_lsass_memory_dump_comsvcs
2    low      Local Administrators Group Listed
             2  empire_shell_net_localgroup_administrators
3    high     PowerShell With Encoded Command and Hidden Window
             1  empire_launcher_vbs
             1  empire_psexec_dcerpc_tcp_svcctl
             1  empire_wmi_local_event_subscriptions_elevated_user
1    high     Scheduled Task Created to Run Hidden PowerShell
             1  empire_schtasks_creation_standard_user
1    medium   PowerShell Started by the WMI Provider Host
             1  empire_wmi_local_event_subscriptions_elevated_user
3    critical Directory Replication Requested by a User Account (DCSync)
             3  covenant_dcsync_dcerpc_drsuapi_dsgetncchanges
1    high     Service Installed That Runs a Shell
             1  empire_psexec_dcerpc_tcp_svcctl
1    medium   Kerberos TGT Requested With RC4 for a User Account
             1  empire_shell_rubeus_asktgt_ptt
```

Every rule fires, every hit is in the recording of the attack it was written for, and nothing fires in the other recordings: 19 hits in 97,292 events. The lsass rule fires twice for Dumpert, twice for the comsvcs dump (rundll32 opened lsass twice, with `0x1410` and then `0x1fffff`) and once for Mimikatz, whose PowerShell process asked for `0x1010`, the classic Mimikatz access mask.

Recordings of a few minutes are kind to a rule. In production the same rule meets months of data from thousands of machines, which is where false positives appear; the next note measures that.

**Practice:**
- [ ] Run `./detect.sh rules/win_security_dcsync.yml` and find the three events in Dashboards
- [ ] Add your wscript rule from section 2 and check that it fires only in `empire_launcher_vbs`

---

## 5. Correlation Rules

> [!model] Mental model: two weak clues make a strong one
> PowerShell with an encoded command happens in normal IT. WMI starting PowerShell happens too. Both on the same machine within five minutes is much rarer. Sigma version 2 can say that.

```yaml
title: Encoded PowerShell Stager Launched Through WMI
correlation:
  type: temporal                       # also: event_count, value_count, temporal_ordered
  rules:
    - 5b0c7a1e-3c55-4d6e-9a4e-2f1d7c0b9a03   # PowerShell With Encoded Command and Hidden Window
    - 5b0c7a1e-3c55-4d6e-9a4e-2f1d7c0b9a04   # PowerShell Started by the WMI Provider Host
  group-by:
    - Hostname
  timespan: 5m
level: high
```

```bash
sigma convert -t splunk -p splunk_windows -p sysmon \
  rules/proc_creation_powershell_encoded.yml rules/proc_creation_wmiprvse_child_powershell.yml \
  correlations/wmi_stager_temporal.yml
```

```text
| bin _time span=5m
| stats dc(event_type) as event_type_count by _time Hostname
| search event_type_count >= 2
```

| Correlation type | Question | Example |
| :--- | :--- | :--- |
| `event_count` | How many times? | 20 failed logons for one account in 10 minutes |
| `value_count` | How many different values? | One source logging on to 15 different hosts in an hour |
| `temporal` | Did these rules all fire? | Encoded PowerShell and WMI child on one host within 5 minutes |
| `temporal_ordered` | In this order? | A new service, then lsass access, on one host |

Correlation support differs by backend: Splunk and ES|QL support it, Lucene cannot express it. The ES|QL conversion of the rule above grouped by `winlog.event_data.Hostname`, a field the ECS pipeline invented for a name it did not know; a real Elastic index has `host.name`. Read every converted query before you deploy it.

**Practice:**
- [ ] Write an `event_count` correlation for 4625 failed logons by `IpAddress`, and convert it for Splunk
- [ ] Change the correlation above to group by `Computer` and convert it with `-t esql -p ecs_windows`: which field appears now?

---

## 6. What You Will Stumble Upon at Work

- **The SigmaHQ repository** (`github.com/SigmaHQ/sigma`): over 3,000 rules. Start there, but test each one on your data; many assume Sysmon with full configuration.
- **Rules you cannot run** because the log source is missing: no Sysmon, no command-line auditing (event 4688 without the command line), no PowerShell script block logging. Detection engineering often starts with a request to the Windows team to turn on logging.
- **Vendor content packs** (Splunk ES, Sentinel solutions, Elastic prebuilt rules): hundreds of rules switched on at once, most noisy. Teams review and enable them in batches.
- **Field name mismatches** after conversion: the pipeline assumed Winlogbeat, the company uses NXLog. Custom pipelines are YAML files you can write.
- **Sigma as a shared language** in threat intelligence reports: vendors and CERTs publish Sigma rules next to indicators.
- **AI-drafted rules** that reference fields or modifiers that do not exist. `sigma check` and a test event catch most of them.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Every process that opened lsass with rights other than the two common ones:
> ```text
> hits  SourceImage                                                   GrantedAccess  dataset
> 2     C:\Users\wardog\Desktop\Outflank-Dumpert.exe                  0x1fffff       cmd_lsass_memory_dumpert_syscalls
> 1     C:\windows\System32\WindowsPowerShell\v1.0\powershell.exe     0x1010         empire_mimikatz_logonpasswords
> 1     C:\WindowsAzure\GuestAgent_...183104\CollectGuestLogs.exe     0x1410         empire_wmi_local_event_subscriptions_elevated_user
> 1     C:\windows\system32\csrss.exe                                 0x1fffff       empire_wmi_local_event_subscriptions_elevated_user
> 1     C:\windows\system32\wininit.exe                               0x1fffff       empire_wmi_local_event_subscriptions_elevated_user
> 1     C:\Windows\System32\rundll32.exe                              0x1fffff       psh_lsass_memory_dump_comsvcs
> ```
> Three attacks and three normal processes request similar rights. `0x1010` (query limited information + read memory) from PowerShell is the Mimikatz pattern; `0x1fffff` is all access. `csrss.exe` and `wininit.exe` are Windows' own processes, which start lsass and legitimately hold full access, and `CollectGuestLogs.exe` is Azure's VM agent. Access rights alone cannot separate them; the rule adds filters for the known good processes, by full path, because an attacker can name a program `csrss.exe` but not easily place it in `C:\Windows\System32`.

> [!output] `sigma check` on the first version of the rules:
> ```text
> issue=InvalidATTACKTagIssue severity=medium description=Invalid MITRE ATT&CK tagging
>   rule=rules/proc_creation_powershell_encoded.yml tag=attack.defense-evasion
> ```
> The rule is fine; its **tag** names a tactic that no longer exists. ATT&CK 20 split Defense Evasion into Stealth and Defense Impairment, and `sigma check` validates against the current release. Old tags matter because coverage reports (see [[ATT&CK Coverage & Risk-Based Alerting]]) count rules by tag; a rule with a dead tag counts for nothing.

> [!output] The Splunk conversion of the correlation rule:
> ```text
> | bin _time span=5m
> | stats dc(event_type) as event_type_count by _time Hostname
> | search event_type_count >= 2
> ```
> Before these lines, the converter writes the two base searches and labels each hit with its rule (`event_type`). Then it cuts time into 5-minute bins, counts how many **different** rules fired per host per bin (`dc` = distinct count), and keeps hosts where both did. Fixed bins have an edge case: two events four minutes apart that fall on either side of a bin boundary are never joined. Sliding windows avoid that at a higher cost.

> [!output] Rule hits per recording for the RC4 ticket rule:
> ```text
> 1    medium   Kerberos TGT Requested With RC4 for a User Account
>              1  empire_shell_rubeus_asktgt_ptt
> ```
> One TGT request with encryption type `0x17` (RC4) for `pgustavo`, in the recording where Rubeus used a stolen NT hash to ask for a ticket (overpass-the-hash). The NT hash **is** the RC4 key, so a tool holding only the hash has to ask for RC4. The other recording with Kerberos traffic had 8 TGT requests, all AES, and none matched. In a company with old devices or service accounts still set to RC4 this rule needs an allow-list; Microsoft is removing RC4 from Kerberos defaults, which makes the rule cleaner every year.

---

## Self-Check Questions

> [!question]- 1. What problem does Sigma solve?
> It lets detection logic be written once in a neutral format and converted to any SIEM's query language, so rules can be shared between teams, vendors and products.

> [!question]- 2. What are the `logsource` and `detection` sections for?
> `logsource` says which events (category, product, service); `detection` says what to match inside them (selections, filters, condition).

> [!question]- 3. In a selection, how do keys and list values combine?
> Different keys must all match (AND); several values in a list under one key mean any of them (OR), unless the `all` modifier is used.

> [!question]- 4. What is the difference between a backend and a pipeline in pySigma?
> The backend is the target query language. The pipeline maps fields and log sources to how a specific SIEM stores data (for example `Image` to `process.executable`, `process_creation` to Sysmon event 1).

> [!question]- 5. Why use the full path in a filter instead of just the file name?
> Anyone can name a program `csrss.exe`; placing it in `C:\Windows\System32` requires administrator rights and is itself suspicious.

> [!question]- 6. Why does the encoded PowerShell rule require both encoding and a hidden window?
> Each alone has common legitimate uses (management agents use `-enc`); together they are much rarer and typical of stagers. It trades a little recall for much better precision.

> [!question]- 7. What does `level` mean?
> How serious a true positive would be, not how confident or how frequent the rule is.

> [!question]- 8. What does `sigma check` validate besides syntax?
> Rule structure, conditions, duplicate IDs and, among others, ATT&CK tags against the current ATT&CK data.

> [!question]- 9. Name the four Sigma correlation types.
> `event_count`, `value_count`, `temporal` and `temporal_ordered`.

> [!question]- 10. Why read the converted query before deploying it?
> Pipelines can map fields to names your SIEM does not use, backends may not support every feature, and case or wildcard handling may differ. A query that runs without error can still match nothing.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Install | `pip install sigma-cli pysigma-backend-splunk pysigma-backend-opensearch pysigma-pipeline-sysmon` |
| Targets and pipelines | `sigma list targets`, `sigma list pipelines` |
| Validate | `sigma check rules/` |
| Splunk | `sigma convert -t splunk -p splunk_windows -p sysmon rule.yml` |
| Elastic | `sigma convert -t esql -p ecs_windows rule.yml` (or `lucene`, `eql`) |
| OpenSearch | `sigma convert -t opensearch_lucene -p sysmon -p windows-logsources rule.yml` |
| Run on the lab | `./detect.sh [rule.yml...]` |
| Modifiers | `contains`, `startswith`, `endswith`, `all`, `re`, `windash`, `cidr`, `base64offset`, `cased` |
| Condition | `selection and not 1 of filter_*`, `all of selection_*` |
| Levels | informational, low, medium, high, critical |

---

## Connections

- **Parent:** [[S05 - SIEM & Detection Engineering]]
- **Previous:** [[SIEM Architecture & Log Pipelines]] | **Next:** [[Detection-as-Code & Tuning]]
- **Related:** [[Suricata IDS & Rules]], [[Windows Security Event Logs]], [[Attack Lifecycle & MITRE ATT&CK]], [[AD Attack Paths]]
