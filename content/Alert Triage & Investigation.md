---
title: "Alert Triage & Investigation"
parent: "[[S06 - SOC Operations]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "alert triage"
  - "SOC triage"
  - "true positive"
  - "false positive"
  - "benign true positive"
tags: [security, soc, triage, investigation]
category: Security Roadmap
verified: 2026-12-22
---

# Alert Triage & Investigation

**Parent:** [[S06 - SOC Operations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Triage is deciding, fast and with evidence, what an alert is: an attack, something real but harmless, or a rule that fired on nothing. It is most of an L1 analyst's day. The skill is not knowing every attack; it is asking the same few questions in the same order, pivoting from one clue to the next, and writing down what you found and what you could not check.

> [!abstract] What you will be able to do after this note
> - Explain the SOC tiers and the three verdicts, and why "benign true positive" matters
> - Run the first ten minutes of an investigation: who, what, where, when, how far
> - Pivot from an alert to logons, processes, network connections and persistence
> - Decode an obfuscated PowerShell payload and pull out the indicators
> - Build a timeline, notice when clocks disagree, and know when to escalate

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | SIEM and incident response domains: alert investigation |
> | **CompTIA CySA+ (CS0-003)** | 2.x Incident response: analysis, 1.x indicators of malicious activity |
> | **Microsoft SC-200** | Investigate incidents in Microsoft Defender XDR and Sentinel |

---

## 1. The SOC and Its Verdicts

> [!model] Mental model: a hospital emergency department
> Triage nurses (L1) see everyone, decide quickly how serious each case is and send it on. Doctors (L2) investigate the serious ones. Specialists (L3, incident response, threat hunting) handle the rare complex cases. Nobody treats everyone in full; everyone records what they saw.

Typical tiers:

| Tier | Work | Typical title |
| :--- | :--- | :--- |
| L1 | Watch the queue, triage, close the clear cases, escalate the rest with evidence | SOC analyst, security analyst |
| L2 | Deep investigation, scoping, containment with IT, tuning requests | Senior SOC analyst, incident responder |
| L3 | Incidents, threat hunting, detection engineering, forensics | Incident response, threat hunting, detection engineer |

Many companies buy the SOC as a service (MSSP or MDR); then the company's own sysadmins receive the escalations and do the containment.

Every alert ends with a **verdict**:

- **True positive (TP)**: the rule caught malicious activity. Escalate or contain.
- **Benign true positive (BTP)**: the rule worked, the activity is real, but it is allowed: an admin running encoded PowerShell from a management tool, a vulnerability scanner. Close it, and if it repeats, ask for a tuning exception (with an owner and an expiry).
- **False positive (FP)**: the rule matched something it should not have. Close it and send the rule to detection engineering.

A missed attack (no alert) is a **false negative**, invisible in the queue. That is why closing alerts quickly without evidence is dangerous: a wrong "FP" turns a true positive into a false negative.

**Practice:**
- [ ] For each of the 19 rule hits from `../siem/detect.sh`, guess the verdict from the rule name and recording name alone, then note what evidence would confirm it
- [ ] Explain to a non-security colleague why "benign true positive" is a different verdict from "false positive"

---

## 2. The First Ten Minutes

> [!model] Mental model: five questions, always in the same order
> Who did it, on what, from where, when, and how far did it get? Answering them in order keeps you from following the first interesting clue down a rabbit hole while the attacker moves on.

When you pick up an alert:

1. **Read the alert**: which rule, which host, which user, what time. Open the rule: what does it look for, and how often is it wrong?
2. **Who**: which account? Is it a person, a service account or a machine account (ending in `$`)? Is it an admin? Does this person normally log on here?
3. **What**: which process, with which parent, which command line? Is the program signed and in its normal location?
4. **Where from**: was the logon local, over the network, or remote desktop? From which IP and which machine?
5. **When**: inside working hours? What happened just before and after?
6. **How far**: other hosts with the same signs? Outbound connections? Persistence (services, tasks, Run keys)? Credentials touched?

Then decide: close with a verdict, keep investigating, or escalate. Write down each answer **with the evidence** (event ID, time, field value). A case note like "checked, looks fine" helps nobody.

The lab alert: `risk.py` raised WORKSTATION6 with a score of 100 and three tactics (execution, lateral movement, stealth) from two rules: "PowerShell With Encoded Command and Hidden Window" and "Service Installed That Runs a Shell".

**Practice:**
- [ ] Write the five questions on a card and keep it next to you for the rest of this spine
- [ ] Open both rules in `../siem/rules/` and write one sentence each on what would make them fire falsely

---

## 3. Pivoting From the Alert

> [!model] Mental model: pulling a thread
> The alert is one loose thread. Each answer gives you a new value, an account, an IP, a process ID, and each value is a new search. You pull until the story is complete or the threads run out.

`lab/soc/pivot.sh` asks the standard questions for one host and time window:

```bash
./pivot.sh WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'
```

**Who and from where** (Security 4624):

```text
@timestamp               LogonType  TargetUserName  IpAddress    AuthenticationPackageName
2020-09-20 16:16:58.212  3          pgustavo        172.18.39.5  Kerberos
```

Logon type 3 is a network logon (file share, remote service management); type 10 is Remote Desktop; type 2 is at the keyboard. A Finance user logging on over the network to a shared desk computer, from another workstation, is not normal.

**What ran** (Sysmon 1):

```text
user.name   process.parent.executable                                   process.executable
system      C:\Windows\System32\services.exe                            C:\Windows\System32\cmd.exe
system      C:\Windows\System32\cmd.exe                                 C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
system      C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe  C:\Windows\System32\whoami.exe
```

`services.exe` starting `cmd.exe` means a service was started whose program is a shell: that is how PsExec and its many copies run commands remotely. Then PowerShell as SYSTEM runs `whoami`, the first thing an attacker does to see what rights they have.

**Persistence** (System 7045): a service named `Updater`, installed by `pgustavo`, whose ImagePath is `%COMSPEC% /C start /b ...powershell -noP -sta -w 1 -enc SQBmACgA...`.

**Network** (Sysmon 3):

```text
process.executable  Initiated  SourceIp     DestinationIp  DestinationPort
svchost.exe         false      172.18.39.5  172.18.39.6    135
services.exe        false      172.18.39.5  172.18.39.6    49726
svchost.exe         true       172.18.39.6  172.18.38.5    123
powershell.exe      true       172.18.39.6  10.10.10.5     80
```

`Initiated false` means inbound: WORKSTATION5 connected to the RPC endpoint mapper (135) and then to the Service Control Manager on a dynamic port. `true` means outbound: NTP to the domain controller (normal), and PowerShell to `10.10.10.5` on port 80. PowerShell running as SYSTEM and speaking HTTP to an address that is not in the asset list is the strongest clue so far.

**Practice:**
- [ ] Run `pivot.sh` for WORKSTATION6 and write the five answers with their evidence
- [ ] Pivot to the source: run `pivot.sh WORKSTATION5` for the same window and find the PowerShell process that made the connection

---

## 4. Decoding the Payload

> [!model] Mental model: a letter in an envelope in an envelope
> Attackers wrap commands in Base64, sometimes several times, and scramble letter case so simple searches miss them. Decoding is opening envelopes until you reach readable text. You read it; you never run it.

`-enc` (`-EncodedCommand`) takes Base64 of UTF-16LE text. `lab/soc/decode_ps.py` decodes every layer it finds and lists what matters:

```text
$ python3 decode_ps.py --siem WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'
-- 2020-09-20T16:16:56.597Z
layers decoded: 2, decoded length: 7124 characters
URLs:        hxxp://10[.]10[.]10[.]5/news[.]php
IPs:         10[.]10[.]10[.]5
User agent:  Mozilla/5.0 (Windows NT 6.1; WOW64; Trident/7.0; rv:11.0) like Gecko
Technique:   AMSI bypass (amsiInitFailed)
Technique:   Script block logging turned off
Technique:   Download and run in memory (IEX / DownloadData)
Technique:   Proxy credentials reused
```

This is a PowerShell Empire stager: it disables the Antimalware Scan Interface and PowerShell logging, then downloads its next stage from `/news.php` with an Internet Explorer 11 user agent through the company proxy, and runs it in memory. The URL matches the connection Sysmon recorded. CyberChef ("From Base64", "Decode text UTF-16LE") does the same in a browser; use an offline copy for anything sensitive.

The indicators are printed **defanged** (`hxxp`, `[.]`) so nobody clicks them in a case or chat.

**Practice:**
- [ ] Decode a payload by hand: `echo '<base64>' | base64 -d | iconv -f UTF-16LE -t UTF-8`
- [ ] Run `decode_ps.py --siem` on WORKSTATION5 for 2020-09-04 and compare the indicators with the WORKSTATION6 payload

---

## 5. The Timeline, and Clocks That Disagree

> [!model] Mental model: witness statements with different watches
> Each log source is a witness with its own watch. Sort their statements by time and you get a story, but a watch that is two seconds fast can put the effect before the cause.

A timeline lists events from all sources, sorted by time, in UTC. The playbook in [[SOAR, Cases & Shift Work]] builds one for this alert:

```text
2020-09-20 16:16:56  ALERT RULE  PowerShell With Encoded Command and Hidden Window (+50)
2020-09-20 16:16:58  LOGON       type 3 pgustavo from 172.18.39.5 (WORKSTATION5)
2020-09-20 16:16:58  ALERT RULE  Service Installed That Runs a Shell (+50)
2020-09-20 16:17:01  CONNECTION  powershell.exe -> 10.10.10.5:80
```

The PowerShell process appears two seconds *before* the logon and the service that started it. That is impossible as cause and effect. The Sysmon and Security events come from different log channels whose recorded times differ slightly, and the lab data also had two different clocks per event (see [[SIEM Architecture & Log Pipelines]]). Hosts disagree too: WORKSTATION5 logged its outbound connection to WORKSTATION6's port 135 at 16:16:58.794, and WORKSTATION6 logged the same connection arriving at 16:16:56.010, a 2.8-second skew between two machines. Rules for timelines:

- Store and show everything in UTC; note the time zone of every source you add by hand.
- Do not argue causality from a gap of a few seconds between different sources; argue it from the data (process IDs, logon IDs, parent-child links).
- When a source's clock is off, write down the offset in the case.

The story, in cause-and-effect order: `pgustavo`'s credentials were used from WORKSTATION5 for a network logon to WORKSTATION6, a service was installed that runs an encoded PowerShell command, PowerShell started as SYSTEM, turned off defences, contacted `10.10.10.5`, and ran `whoami`. Verdict: **true positive**, lateral movement with a command-and-control implant. The questions it leaves (how did the attacker get `pgustavo`'s credentials, what else did WORKSTATION5 do) are the scope.

**Practice:**
- [ ] Build the timeline by hand from the `pivot.sh` output for both workstations, in UTC
- [ ] Find the Security `LogonId` of the 4624 event and look for other events with the same value: what does it link?

---

## 6. When to Escalate

> [!model] Mental model: the fire alarm rule
> If in doubt, raise it. An escalation that turns out harmless costs L2 ten minutes; a sat-on attack can cost the company weeks.

Escalate (to L2, incident response or the on-call engineer, as your runbook says) when:

- The verdict is true positive and the activity is beyond one isolated event: lateral movement, credential theft, command and control, data leaving
- A critical asset is involved: domain controllers, identity systems, backups, payment systems
- You cannot reach a verdict within your time limit (often 15–30 minutes for L1)
- Containment is needed: only people with that authority isolate hosts or disable accounts

An escalation states: the verdict or your best assessment, the evidence, what you have and have not checked, the affected assets and accounts, and the action you recommend. The case template in [[SOAR, Cases & Shift Work]] follows this order.

**Practice:**
- [ ] Write the escalation for the WORKSTATION6 case in under 150 words
- [ ] Look up your favourite company's or MSSP's published SOC SLAs and find their time to escalate a critical alert

---

## 7. What You Will Stumble Upon at Work

- **Queues of hundreds of alerts** where most are noise from a few rules: triage the high severity and critical assets first, and report the noisy rules.
- **XDR and EDR consoles** (Microsoft Defender XDR, CrowdStrike Falcon, SentinelOne) that already group alerts into incidents with a process tree; the same questions apply.
- **PsExec, remote services and WMI used by IT** every day: the same telemetry as the lab's attack. Context (who, from which admin host, at what time) separates them.
- **Missing logs**: no Sysmon on that host, no command-line logging. Write "not logged" in the case; it is a finding too.
- **Users asked to confirm activity** ("was that you at 16:17?"): use a channel the attacker does not control, such as a phone call, not email.
- **Time limits per alert** and quality reviews by L2: a clear note with evidence is what gets you promoted.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `pivot.sh`, logons into WORKSTATION6:
> ```text
> @timestamp               LogonType  TargetUserName  IpAddress    AuthenticationPackageName
> 2020-09-20 16:16:58.212  3          pgustavo        172.18.39.5  Kerberos
> ```
> > [!note]- What it means
> > A network logon (type 3) by the user `pgustavo` from 172.18.39.5, which the asset list says is WORKSTATION5. A Finance user connecting to another workstation over the network is unusual on its own; two seconds later a service was installed. Kerberos means a domain account authenticated through the domain controller: whoever did this had the password or a ticket.

> [!output] `pivot.sh`, processes on WORKSTATION6:
> ```text
> system   C:\Windows\System32\services.exe                            C:\Windows\System32\cmd.exe
> system   C:\Windows\System32\cmd.exe                                 C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
> system   C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe  C:\Windows\System32\whoami.exe
> ```
> > [!note]- What it means
> > The Service Control Manager started `cmd.exe`, which started PowerShell, all as SYSTEM: a service whose program is a shell, the PsExec pattern. PowerShell then ran `whoami`, an attacker checking their privileges. Legitimate services run their own program, not `cmd.exe`.

> [!output] `pivot.sh`, network connections on WORKSTATION6:
> ```text
> svchost.exe         false      172.18.39.5  172.18.39.6    135
> services.exe        false      172.18.39.5  172.18.39.6    49726
> powershell.exe      true       172.18.39.6  10.10.10.5     80
> ```
> > [!note]- What it means
> > The first two are inbound (`Initiated false`): WORKSTATION5 reached the RPC endpoint mapper and then the Service Control Manager, which is how a service is installed remotely. The third is outbound: PowerShell running as SYSTEM sent HTTP to 10.10.10.5, an address in no inventory. That is the command-and-control channel.

> [!output] The case timeline:
> ```text
> 2020-09-20 16:16:56  ALERT RULE  PowerShell With Encoded Command and Hidden Window (+50)
> 2020-09-20 16:16:58  LOGON       type 3 pgustavo from 172.18.39.5 (WORKSTATION5)
> 2020-09-20 16:16:58  ALERT RULE  Service Installed That Runs a Shell (+50)
> ```
> > [!note]- What it means
> > PowerShell appears before the logon and the service that launched it, which cannot be. The events come from different channels (Sysmon and Security) whose recorded times disagree by about two seconds. Use parent-child links and logon IDs for causality, not sub-second ordering across sources, and note clock offsets in the case.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a false positive and a benign true positive?
> A false positive is a rule matching something it should not; a benign true positive is the rule correctly detecting real activity that is allowed.

> [!question]- 2. Why is closing an alert as FP without evidence risky?
> If it was an attack, it becomes a false negative that nobody looks at again.

> [!question]- 3. What are the five questions of the first ten minutes?
> Who, what, where from, when, and how far.

> [!question]- 4. What do logon types 2, 3 and 10 mean?
> Interactive at the keyboard, network (shares, remote service management), and Remote Desktop.

> [!question]- 5. Why is `services.exe` starting `cmd.exe` suspicious?
> It means a service runs a shell, the pattern of PsExec-style remote execution; normal services run their own program.

> [!question]- 6. What does `Initiated false` in Sysmon event 3 tell you?
> The connection was inbound to this host.

> [!question]- 7. How is a PowerShell `-enc` payload encoded?
> Base64 of UTF-16LE text, often with more Base64 inside.

> [!question]- 8. Why defang indicators in cases?
> So nobody, or no chat tool's link preview, opens a malicious URL by accident.

> [!question]- 9. An event appears before its cause in your timeline. What do you do?
> Check the sources' clocks and time fields, rely on parent-child and logon IDs for causality, and record the offset.

> [!question]- 10. Name three reasons to escalate.
> A true positive beyond one event, a critical asset involved, no verdict within the time limit, or containment needed.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Standard pivots | `./pivot.sh HOST 'FROM' 'TO'` |
| Decode PowerShell | `python3 decode_ps.py 'command line'` or `--siem HOST FROM TO` |
| By hand | `base64 -d \| iconv -f UTF-16LE -t UTF-8` |
| Logon types | 2 interactive, 3 network, 4 batch, 5 service, 7 unlock, 10 RDP, 11 cached |
| Key events | 4624 logon, 4625 failed, 4672 admin rights, 4688 or Sysmon 1 process, Sysmon 3 network, 7045 service, 4698 task |
| Verdicts | TP, BTP, FP; false negative = missed |
| Escalation note | verdict, evidence, checked and not checked, assets, recommended action |

---

## Connections

- **Parent:** [[S06 - SOC Operations]]
- **Next:** [[Enrichment & Threat Intelligence]]
- **Related:** [[Windows Security Event Logs]], [[PowerShell & Sysmon Logging]], [[ATT&CK Coverage & Risk-Based Alerting]], [[AD Attack Paths]]
