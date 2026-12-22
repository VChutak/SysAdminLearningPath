---
title: "ATT&CK Coverage & Risk-Based Alerting"
parent: "[[S05 - SIEM & Detection Engineering]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "detection coverage"
  - "ATT&CK Navigator"
  - "risk-based alerting"
  - "RBA"
  - "alert correlation"
  - "detection gaps"
tags: [security, siem, mitre-attack, detection, risk]
category: Security Roadmap
verified: 2026-12-22
---

# ATT&CK Coverage & Risk-Based Alerting

**Parent:** [[S05 - SIEM & Detection Engineering]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Two questions every SOC manager asks: *what can we detect?* and *why are there so many alerts?* The first is answered by mapping rules to MITRE ATT&CK and finding the gaps that matter for your threats. The second by risk-based alerting: rules stop paging people one hit at a time and instead add risk to the host or user they saw, and only an entity whose risk adds up becomes an alert, with the whole story attached.

> [!abstract] What you will be able to do after this note
> - Produce a coverage report from rule tags against current ATT&CK data, and an ATT&CK Navigator layer
> - Explain why "13 of 706 techniques" is neither bad nor the goal, and pick gaps by threat, not by count
> - Validate that covered techniques really fire, using emulation
> - Turn 19 rule hits into 4 risk alerts, and explain what risk-based alerting hides
> - Choose risk objects (host, user) and decide which rules should still alert on their own

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | SIEM domain, threat intelligence (ATT&CK) |
> | **Microsoft SC-200** | Sentinel incidents and entity behaviour (UEBA), MITRE coverage view |
> | **CompTIA CySA+ (CS0-003)** | 1.4 Threat intelligence and frameworks, 3.x Incident response |

---

## 1. Coverage: What Can We Detect?

> [!model] Mental model: a map with the lit streets marked
> ATT&CK is the map of every street an attacker has been seen using. Each rule lights one or more streets. A coverage report shows the lit ones, but a lit street only helps if the light works (validation) and if attackers actually walk there (threat relevance).

Every lab rule carries ATT&CK tags (see [[Sigma Detection Rules]]). `coverage.py` reads them and looks each technique up in MITRE's current STIX data:

```bash
curl -sSfLo data/attack.json \
  https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json
python3 coverage.py data/attack.json
```

```text
ATT&CK Enterprise v20.1: 706 techniques and sub-techniques, 13 covered by 10 rules

Reconnaissance          0 of 46
Resource Development    0 of 51
Initial Access          0 of 22
Execution               5 of 66  #####
                          T1047 Windows Management Instrumentation
                          T1053.005 Scheduled Task
                          T1059.001 PowerShell
                          T1197 BITS Jobs
                          T1569.002 Service Execution
Persistence             3 of 113 ###
                          T1053.005 Scheduled Task
                          T1197 BITS Jobs
                          T1546.003 Windows Management Instrumentation Event Subscription
Privilege Escalation    2 of 96  ##
                          T1053.005 Scheduled Task
                          T1546.003 Windows Management Instrumentation Event Subscription
Stealth                 2 of 151 ##
                          T1027 Obfuscated Files or Information
                          T1197 BITS Jobs
Defense Impairment      0 of 57
Credential Access       3 of 68  ###
                          T1003.001 LSASS Memory
                          T1003.006 DCSync
                          T1558 Steal or Forge Kerberos Tickets
Discovery               1 of 49  #
                          T1069.001 Local Groups
Lateral Movement        2 of 23  ##
                          T1021.002 SMB/Windows Admin Shares
                          T1550.002 Pass the Hash
Collection              0 of 41
Command and Control     0 of 45
Exfiltration            0 of 20
Impact                  0 of 33
```

It also writes `coverage-layer.json`. Open ATT&CK Navigator (`mitre-attack.github.io/attack-navigator/`), choose *Open Existing Layer*, upload the file, and the covered techniques appear coloured on the matrix, with the rule titles as comments. Sentinel, Elastic and Splunk ES have built-in versions of the same view.

Notice how tactics count: one technique can belong to several tactics (BITS Jobs is Stealth, Persistence and Execution), so the per-tactic numbers add up to more than 13. And notice the version: ATT&CK 20 has **Stealth** and **Defense Impairment** where older material shows Defense Evasion.

**Practice:**
- [ ] Run `coverage.py`, load the layer into Navigator and screenshot it for your portfolio
- [ ] Find the techniques with the most sub-techniques and explain why "covering T1003" with one rule overstates coverage

---

## 2. Reading Coverage Honestly

> [!model] Mental model: a percentage is a question, not an answer
> "We cover 60% of ATT&CK" sounds good and says little. Covered how well, against which variants, on which systems, and does anybody attack you that way? A small, validated set aimed at your real threats beats a big untested one.

Three traps:

| Trap | Example in the lab | Better question |
| :--- | :--- | :--- |
| **One rule = covered** | T1003.001 LSASS Memory has two rules, but a tool using a different access mask or a driver bypasses both | Which procedures (tools and variants) does the rule catch? |
| **Tag = works** | A tag says nothing about whether the log source exists on every machine | Do all servers send Sysmon event 10? |
| **Count = priority** | Reconnaissance (46 techniques, 0 covered) mostly happens outside your network and is invisible to a SIEM | Which techniques do the groups that target us use? |

Prioritise gaps with threat intelligence: ATT&CK's group pages, vendor reports, CISA advisories and the Red Canary Threat Detection Report list the techniques seen most often. For many years the top of those lists has been PowerShell and other command interpreters, scheduled tasks, credential dumping, remote services, and ingress tool transfer, with abuse of valid accounts and cloud identities growing fast. Ransomware groups add backup deletion and shadow copy removal (Inhibit System Recovery, T1490), which the lab does not cover at all: a good next rule.

**Data sources** decide what is possible. Each ATT&CK technique lists the data components that can detect it (process creation, command execution, logon session, network traffic...). A coverage review often ends with a logging request, not a rule.

**Practice:**
- [ ] Pick one group from ATT&CK that targets your country or sector and list five of its techniques the lab does not cover
- [ ] Write a Sigma rule for `vssadmin delete shadows` or `wmic shadowcopy delete` (T1490), with a test, and rerun `coverage.py`

---

## 3. Validation: Does the Light Work?

> [!model] Mental model: test the alarm, not the wiring diagram
> Coverage comes from reading tags. Validation comes from running the technique and watching the alert arrive. Only the second counts in an incident review.

The lab's recordings are a validation set: each rule fired on its own recording and nowhere else ([[Sigma Detection Rules]]). In a company you validate continuously:

| Tool | What it does |
| :--- | :--- |
| **Atomic Red Team** (Red Canary) | Small, safe tests per technique, run with `Invoke-AtomicTest T1003.001` on a test machine |
| **MITRE Caldera** | Automated adversary emulation: chains techniques like a real operator |
| **Recorded datasets** (OTRF, EVTX-ATTACK-SAMPLES, Splunk attack_data) | Replay known attack logs into a test index, as the lab does |
| **Breach and attack simulation** (commercial) | Scheduled emulation with reports per control |
| **Purple-team exercise** | A red teamer runs techniques live while the blue team watches the SIEM |

A validation run produces three lists: detected and alerted, detected only in logs (data exists, no rule), and not seen at all (no data). Each feeds a different backlog: tuning, rule writing, logging.

> [!warning] Only on systems you own, with permission
> Atomic Red Team and Caldera run real attacker techniques: they dump credentials, create persistence, disable defences. Use a lab VM, or a test machine with written approval from its owner. Never on production without a change ticket.

**Practice:**
- [ ] On a Windows lab VM with Sysmon, install Atomic Red Team, run one test for T1053.005 and find the event in your SIEM
- [ ] Classify each of the lab's 11 recordings as alerted, logged only, or not seen, using `./detect.sh` and PPL

---

## 4. Risk-Based Alerting

> [!model] Mental model: a credit score for every host and user
> Instead of calling the bank for every unusual purchase, each one moves your score. One odd purchase does nothing; five in a day freeze the card. Rules become score changes, and analysts look at the entities whose score crossed the line, with every contributing event in one place.

`risk.py` runs every rule against the SIEM, turns each hit into a **risk event** with points from the rule's level (low 10, medium 25, high 50, critical 100), adds the points per host over a sliding 24-hour window, and raises one alert when a host reaches 100 points or shows three or more ATT&CK tactics:

```bash
python3 risk.py
```

```text
19 rule hits on 3 hosts -> 4 risk alerts

WORKSTATION5  score 125  from 2020-09-04 20:09  tactics: execution, persistence, stealth
    +100  2 x PowerShell With Encoded Command and Hidden Window
    +25   1 x PowerShell Started by the WMI Provider Host
WORKSTATION5  score 250  from 2020-10-18 07:50  tactics: credential-access
    +50   1 x LSASS Dump With comsvcs.dll MiniDump
    +200  4 x Suspicious Access to LSASS Memory
WORKSTATION6  score 100  from 2020-09-20 16:16  tactics: execution, lateral-movement, stealth
    +50   1 x PowerShell With Encoded Command and Hidden Window
    +50   1 x Service Installed That Runs a Shell
MORDORDC  score 300  from 2020-08-05 06:10  tactics: credential-access
    +300  3 x Directory Replication Requested by a User Account (DCSync)

Below the threshold, no alert (the risk events stay searchable for hunting):
    WORKSTATION5  2020-08-07 14:32  +50   Suspicious Access to LSASS Memory
    WORKSTATION5  2020-09-21 07:15  +50   Scheduled Task Created to Run Hidden PowerShell
    WORKSTATION5  2020-09-21 23:18  +10   Local Administrators Group Listed
    WORKSTATION5  2020-09-21 23:18  +10   Local Administrators Group Listed
    MORDORDC      2020-09-22 02:39  +25   Kerberos TGT Requested With RC4 for a User Account
    WORKSTATION5  2020-10-23 02:36  +25   File Download With bitsadmin
```

Nineteen alerts became four, and each of the four tells a story: the first joins the VBScript stager and the WMI persistence, which ran on the same workstation the same evening; the third is lateral movement onto `WORKSTATION6` (an encoded stager arriving as a new service). That is the promise of risk-based alerting (RBA), the model behind Splunk ES's risk framework, Sentinel's entity behaviour and incidents, and Elastic's entity risk scoring.

**Practice:**
- [ ] Change `THRESHOLD` to 75 and to 150 and count the alerts each time; which real attack is lost first?
- [ ] Give `Local Administrators Group Listed` a score of 5 and explain why discovery rules usually score low

---

## 5. What Risk-Based Alerting Hides

> [!model] Mental model: averaging blurs spikes
> Adding points smooths noise away, and sometimes the attack with it. Every RBA design needs escape hatches.

The "below the threshold" list contains two real attacks:

- **Mimikatz reading lsass** (`2020-08-07 14:32`, +50). One high-severity event on a host with nothing else that day. Credential theft is too important to wait for company: **some rules must alert on their own** whatever the score. In Splunk ES these stay as correlation searches that create notable events; in the lab, mark them `critical`, or add a rule list that bypasses scoring.
- **The Rubeus ticket** (`MORDORDC`, +25). The 4768 event is written by the domain controller, so the risk went to the DC, not to the workstation that asked for the ticket or the user `pgustavo`. Risk scored on the wrong **risk object** never adds up. Real RBA scores several objects per event: the host that did it, the user, and sometimes the source address. Scored on `pgustavo`, this event would join the user's other activity.

| Design choice | Options | Trade-off |
| :--- | :--- | :--- |
| Risk objects | Host, user, source address, cloud identity | More objects, more chances to join the story; needs good normalisation (`user.name`, `host.name`) |
| Points | By level, by asset criticality (DC x2), by user privilege (admin x2) | A DC or admin deserves a lower bar |
| Window | 1 hour, 24 hours, 7 days | Long windows catch slow attackers, and join unrelated noise |
| Threshold | Score, distinct tactics, distinct rules | Distinct tactics resists one noisy rule pumping the score |
| Bypass | Critical rules alert directly | Keeps the "one event is enough" detections |

The first risk alert also shows the window's double edge: the stager (20:09) and the WMI persistence (20:43) were separate exercises in the dataset, joined because they hit the same machine within 24 hours. In a real network that join is usually right; occasionally it ties an attack to an unrelated admin task, and the analyst separates them.

**Practice:**
- [ ] Add `user.name` as a second risk object in `risk.py` and rerun: does `pgustavo` reach the threshold?
- [ ] Add a bypass: rules with `level: critical` or the tag `attack.t1003.001` always alert. Which below-threshold event becomes an alert?

---

## 6. What You Will Stumble Upon at Work

- **Coverage slides for management**: a Navigator heat map in every quarterly report. Ask how the colours were validated.
- **Detection backlogs** ranked by threat intelligence and data availability, worked in sprints like software.
- **MITRE ATT&CK Evaluations** results in EDR vendor marketing: useful for comparing visibility, not a ranking of products.
- **Splunk ES risk index and risk notables**, **Sentinel incidents grouping alerts by entity**, **Elastic entity risk scores**: the same idea with different names.
- **Asset and identity context** (CMDB, HR data): RBA is only as good as knowing that `MORDORDC` is a domain controller and `pgustavo` an administrator.
- **ATT&CK version churn**: tactics and techniques get renamed, split and revoked twice a year. Re-run coverage after each release; dead tags drop out of the report.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The header of the coverage report:
> ```text
> ATT&CK Enterprise v20.1: 706 techniques and sub-techniques, 13 covered by 10 rules
> ```
> Ten rules touch 13 techniques because several rules carry more than one technique (the WMI rule covers WMI execution and WMI event subscription). 13 of 706 is under 2%, which is normal for a lab and not a goal to maximise: many techniques happen outside your network (reconnaissance, resource development) or cannot be seen in Windows logs. The useful follow-up is "which of the techniques used against companies like ours are missing?", answered with threat intelligence.

> [!output] Two tactics from the coverage report:
> ```text
> Stealth                 2 of 151 ##
> Defense Impairment      0 of 57
> ```
> These names exist since ATT&CK 20; together they replace **Defense Evasion**. Stealth covers hiding (obfuscation, masquerading, BITS jobs); Defense Impairment covers breaking your defences (disabling security tools, clearing logs, tampering with EDR). Zero coverage of Defense Impairment is a real gap: an attacker who disables logging blinds every other rule. A rule for event 1102 (Security log cleared) or for stopping the Sysmon service is a cheap first step. Tag it with the new IDs: ATT&CK 20 revoked T1070.001 and T1562.001 and moved them to **T1685.005** Clear Windows Event Logs and **T1685** Disable or Modify Tools; `coverage.py` lists old IDs under "not current ATT&CK techniques".

> [!output] `risk.py`, the first alert:
> ```text
> WORKSTATION5  score 125  from 2020-09-04 20:09  tactics: execution, persistence, stealth
>     +100  2 x PowerShell With Encoded Command and Hidden Window
>     +25   1 x PowerShell Started by the WMI Provider Host
> ```
> Three rule hits on one host within 24 hours: two encoded, hidden PowerShell starts (+50 each) and PowerShell started by WMI (+25). 125 points passes the threshold of 100, and three tactics would have passed the tactic rule too. The analyst gets one case: a stager ran (the VBScript launcher at 20:09), then a WMI event subscription started a second stager (20:43). Without RBA these were three separate alerts, possibly picked up by three different analysts.

> [!output] `risk.py`, below the threshold:
> ```text
>     WORKSTATION5  2020-08-07 14:32  +50   Suspicious Access to LSASS Memory
>     MORDORDC      2020-09-22 02:39  +25   Kerberos TGT Requested With RC4 for a User Account
> ```
> Both are real attacks that produced **no alert**. The first is Mimikatz reading credentials: a single high event on an otherwise quiet day. Credential dumping should bypass scoring and alert directly. The second was scored against the domain controller that logged it instead of the user who asked for the ticket, so it could never add up with the user's other activity. RBA reduces noise; these two lines are what it costs if it is designed without bypasses and the right risk objects.

---

## Self-Check Questions

> [!question]- 1. What does a coverage report built from rule tags show, and what does it not show?
> Which ATT&CK techniques have at least one rule. Not whether the rule works, which variants it catches, whether every system sends the needed logs, or whether attackers relevant to you use the technique.

> [!question]- 2. Why can tactic counts add up to more than the number of techniques covered?
> One technique can belong to several tactics; BITS Jobs counts under Stealth, Persistence and Execution.

> [!question]- 3. How do you choose which gaps to fill first?
> By threat intelligence (techniques used by groups targeting your sector, most common techniques in reports), weighed by data availability and impact.

> [!question]- 4. What is detection validation, and name two ways to do it?
> Running a technique and confirming the alert arrives. Atomic Red Team tests, Caldera emulation, replaying recorded datasets, purple-team exercises.

> [!question]- 5. What are the three possible outcomes of validating a technique?
> Alerted; logged but no alert (write a rule); not logged at all (fix logging).

> [!question]- 6. How does risk-based alerting reduce alert volume?
> Rule hits add points to a risk object instead of alerting; only objects whose accumulated risk passes a threshold (or shows several tactics) become alerts, with all contributing events attached.

> [!question]- 7. What is a risk object? Give two.
> The entity that receives the risk points: a host, a user, a source IP, a cloud identity.

> [!question]- 8. Why did the Rubeus ticket event not join anything?
> It was written by the domain controller and scored against the DC, not against the user or workstation that requested the ticket.

> [!question]- 9. Which detections should bypass risk scoring?
> High-confidence, high-impact ones where one event is enough: credential dumping, DCSync, log clearing, known ransomware behaviour.

> [!question]- 10. What replaced Defense Evasion in ATT&CK 20?
> Two tactics: Stealth (hiding activity) and Defense Impairment (disabling or tampering with defences).

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| ATT&CK data | `curl -sSfLo data/attack.json https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json` |
| Coverage report | `python3 coverage.py data/attack.json` (writes `coverage-layer.json`) |
| Heat map | ATT&CK Navigator, *Open Existing Layer* |
| Risk alerts | `python3 risk.py` (`THRESHOLD`, `WINDOW`, `POINTS` at the top) |
| Validation tools | Atomic Red Team, Caldera, recorded datasets, purple teaming |
| Risk objects | host, user, source IP; normalise them first |
| Bypass scoring | credential dumping, DCSync, log clearing, ransomware behaviour |
| ATT&CK 20 tactics | Stealth + Defense Impairment replace Defense Evasion |

---

## Connections

- **Parent:** [[S05 - SIEM & Detection Engineering]]
- **Previous:** [[Detection-as-Code & Tuning]]
- **Related:** [[Attack Lifecycle & MITRE ATT&CK]], [[AD Attack Paths]], [[S06 - SOC Operations]], [[S07 - Endpoint Detection & Threat Hunting]]
