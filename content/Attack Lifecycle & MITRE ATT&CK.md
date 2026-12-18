---
title: "Attack Lifecycle & MITRE ATT&CK"
parent: "[[S01 - Security Foundations]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "MITRE ATT&CK"
  - "TTPs"
  - "Cyber Kill Chain"
  - "MITRE D3FEND"
  - "Pyramid of Pain"
tags: [security, attack, mitre, detection, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# Attack Lifecycle & MITRE ATT&CK

**Parent:** [[S01 - Security Foundations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Attacks follow a pattern: get in, stay in, gain more rights, move around, take what they came for. MITRE ATT&CK is the shared catalogue of how attackers do each step, built from real incidents. SOC analysts tag alerts with it, detection engineers measure coverage with it, and threat reports describe groups with it. This note teaches you to read it and use its data from the command line.

> [!abstract] What you will be able to do after this note
> - Describe an attack as a sequence of stages, and name the 15 ATT&CK Enterprise tactics
> - Explain tactics, techniques, sub-techniques and procedures (TTPs)
> - Look up a technique in the official ATT&CK data with `jq`, including what replaced a revoked one
> - Map log lines from an intrusion to ATT&CK techniques
> - Explain why detecting behaviour beats blocking IP addresses and hashes (the Pyramid of Pain)
> - Know what the Cyber Kill Chain and MITRE D3FEND are for

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.4 Indicators of malicious activity; 4.8 Incident response (frameworks) |
> | **CompTIA CySA+ (CS0-003)** | Attack frameworks (ATT&CK, Kill Chain, Diamond Model) |
> | **ISC2 Certified in Cybersecurity (CC)** | Domain 2: Incident response concepts |

---

## 1. An Attack Is a Sequence

> [!model] Mental model: every step is a chance to catch them
> An intruder has to succeed at many steps in a row; you only have to catch one. Thinking in stages turns "we were hacked" into "we missed the login, but we could have caught the new account, the cron job or the log wipe". Each tactic in ATT&CK is a place to put a detection.

The **Cyber Kill Chain** (Lockheed Martin, 2011) was the first popular model: reconnaissance, weaponisation, delivery, exploitation, installation, command and control, actions on objectives. It is still quoted, but it describes an outside attacker delivering malware. **MITRE ATT&CK** replaced it in daily SOC work because it also covers stolen credentials, insiders, cloud and identity attacks, and because it is far more detailed.

---

## 2. Tactics, Techniques, Procedures

- **Tactic**: the attacker's goal at a step, the *why*. Example: Credential Access.
- **Technique**: *how* they achieve it. Example: T1110 Brute Force.
- **Sub-technique**: a more specific way. Example: T1110.001 Password Guessing.
- **Procedure**: how a specific group or tool did it in a real case. Example: "the group sprayed common passwords at the VPN portal from rented servers".

Together these are **TTPs**. The 15 tactics of ATT&CK Enterprise, in the order an attack usually moves:

| ID | Tactic | The attacker is trying to... |
| :--- | :--- | :--- |
| TA0043 | Reconnaissance | gather information to plan |
| TA0042 | Resource Development | set up infrastructure, accounts, tools |
| TA0001 | Initial Access | get in |
| TA0002 | Execution | run their code |
| TA0003 | Persistence | keep access across reboots and password changes |
| TA0004 | Privilege Escalation | get higher rights |
| TA0005 | Stealth | avoid being noticed |
| TA0112 | Defense Impairment | disable or blind your defences and logs |
| TA0006 | Credential Access | steal passwords, keys and tokens |
| TA0007 | Discovery | learn your environment |
| TA0008 | Lateral Movement | move to other systems |
| TA0009 | Collection | gather the data they want |
| TA0011 | Command and Control | talk to systems they control |
| TA0010 | Exfiltration | take data out |
| TA0040 | Impact | encrypt, destroy, disrupt |

> [!warning] ATT&CK changes
> MITRE releases new versions about twice a year. The data used here (July 2026) splits the old *Defense Evasion* tactic into **Stealth** (hiding) and **Defense Impairment** (breaking your defences); older books, courses and tools still say Defense Evasion. Techniques also get renumbered or merged. Look IDs up in current data rather than memorising them; the lab shows how.

---

## 3. Lab: ATT&CK from the Command Line

ATT&CK is published as STIX JSON on GitHub. Download the Enterprise data (about 50 MB):

```bash
curl -sSLO https://raw.githubusercontent.com/mitre/cti/master/enterprise-attack/enterprise-attack.json
```

Count what is in it:

```bash
# techniques and sub-techniques that are current (not revoked or deprecated)
jq '[.objects[] | select(.type=="attack-pattern" and (.revoked|not) and (.x_mitre_deprecated|not))
     | .x_mitre_is_subtechnique // false] | group_by(.) | map(length)' enterprise-attack.json

# how many techniques serve each tactic
jq -r '.objects[] | select(.type=="attack-pattern" and (.revoked|not) and (.x_mitre_deprecated|not))
       | .kill_chain_phases[]?.phase_name' enterprise-attack.json | sort | uniq -c | sort -rn
```

A lookup script that also follows revoked techniques to their replacement:

```bash
# attack.sh ID: look up an ATT&CK technique in enterprise-attack.json
# prints its name, tactics and platforms, or what replaced it if it was revoked
jq -r --arg id "$1" '
  def ext: .external_references[0].external_id;
  (.objects | map(select(.type=="attack-pattern"))) as $ap
  | (.objects | map(select(.type=="relationship" and .relationship_type=="revoked-by"))) as $rv
  | $ap[] | select(ext==$id)
  | if .revoked then
      .id as $old | ($rv[] | select(.source_ref==$old) | .target_ref) as $new
      | ($ap[] | select(.id==$new)) as $n
      | "\($id) was revoked; replaced by \($n|ext) \($n.name)"
    else
      "\($id) \(.name)\n  tactics:   \([.kill_chain_phases[].phase_name] | join(", "))\n  platforms: \(.x_mitre_platforms | join(", "))"
    end' enterprise-attack.json
```

```bash
bash attack.sh T1110.001
bash attack.sh T1070.002
```

Now map an intrusion. Save this `auth.log` excerpt:

```text
Dec 18 02:11:04 web1 sshd[4121]: Failed password for invalid user admin from 203.0.113.50 port 51122 ssh2
Dec 18 02:11:06 web1 sshd[4121]: Failed password for invalid user test from 203.0.113.50 port 51124 ssh2
Dec 18 02:11:09 web1 sshd[4125]: Failed password for bob from 203.0.113.50 port 51130 ssh2
Dec 18 02:11:12 web1 sshd[4125]: Failed password for bob from 203.0.113.50 port 51131 ssh2
Dec 18 02:11:15 web1 sshd[4130]: Accepted password for bob from 203.0.113.50 port 51140 ssh2
Dec 18 02:13:40 web1 sudo:      bob : TTY=pts/0 ; PWD=/home/bob ; USER=root ; COMMAND=/usr/sbin/useradd -m -s /bin/bash support
Dec 18 02:14:02 web1 useradd[4188]: new user: name=support, UID=1002, GID=1002, home=/home/support, shell=/bin/bash, from=/dev/pts/0
Dec 18 02:15:31 web1 sudo:      bob : TTY=pts/0 ; PWD=/home/bob ; USER=root ; COMMAND=/usr/bin/crontab -u root -e
Dec 18 02:16:05 web1 sudo:      bob : TTY=pts/0 ; PWD=/home/bob ; USER=root ; COMMAND=/usr/bin/journalctl --vacuum-time=1s
```

And tag each line with the technique it is evidence of:

```bash
# map.sh LOG: tag each line with the ATT&CK technique it is evidence of
awk '
/Failed password/                { t="T1110.001 Password Guessing" }
/Accepted password/              { t="T1078 Valid Accounts" }
/COMMAND=.*useradd|new user:/    { t="T1136.001 Create Account: Local Account" }
/COMMAND=.*crontab/              { t="T1053.003 Scheduled Task/Job: Cron" }
/COMMAND=.*(vacuum|rm .*\/var\/log)/ { t="T1685.006 Clear Linux or Mac System Logs" }
t { print $3, t; t="" }' "$1"
```

```bash
bash map.sh auth.log
```

Read it as a story: password guessing, then a successful login (the guessed password worked), a new local account and a root cron job for persistence, then the attacker wiping the journal. Every one of those lines could have raised an alert. In S05 you will turn exactly these patterns into Sigma rules.

**Practice:**

- [ ] Run the lab and look up every technique the mapper prints with `attack.sh`
- [ ] Add a line to `auth.log` for `COMMAND=/usr/bin/systemctl stop auditd`, find its technique in the data (search names with `jq` and `test("Audit"; "i")`) and add it to `map.sh`
- [ ] Open the ATT&CK Navigator (mitre-attack.github.io/attack-navigator) and colour the techniques from this lab: that is a coverage map

---

## 4. Why Behaviour Beats Indicators: the Pyramid of Pain

David Bianco's **Pyramid of Pain** ranks what you can detect by how much it hurts the attacker when you block it:

| Level | Example | Cost to the attacker to change |
| :--- | :--- | :--- |
| Hash values | SHA-256 of a malware file | Trivial: recompile, change one byte |
| IP addresses | 203.0.113.50 | Easy: a new server or proxy |
| Domain names | login-check.example | Easy: register another |
| Network and host artefacts | A user agent, a file path, a registry key | Annoying |
| Tools | A specific attack tool | Hard: find or build another |
| **TTPs** | "Guess passwords, then add a local account and a cron job" | Hardest: change how they work |

Blocking indicators (hashes, IPs, domains) is still worth doing, fast and automated, but it buys minutes. Detecting **behaviour**, the TTPs, keeps working when the attacker changes infrastructure, and when AI makes every phishing email and malware sample unique.

---

## 5. The Defender's Side: D3FEND and Coverage

**MITRE D3FEND** is the companion catalogue of defensive techniques (such as credential hardening, file integrity monitoring, network traffic analysis), linked to the ATT&CK techniques they counter. Use it to answer "what could we do about T1110?".

Teams use ATT&CK to:

- **Tag alerts and incidents** so reports speak one language.
- **Measure detection coverage**: which techniques used against companies like yours have a tested detection?
- **Read threat intelligence**: reports list a group's techniques; you check whether you would see them.
- **Plan purple-team exercises**: run a technique safely, see if the alert fires (S13).

Coverage is not "colour every box green". Focus on techniques that groups targeting your sector actually use, and test that each detection really fires.

---

## 6. What You Will Stumble Upon at Work

- **Alerts tagged with ATT&CK IDs** in the SIEM and EDR. Knowing the tactic tells you what the attacker was trying to do and what to check next.
- **Old IDs in old rules**: detection rules written years ago reference revoked techniques. The lookup script above is how you fix the mapping.
- **Threat reports** that list TTPs in a table at the end: compare them against your detections.
- **"We blocked the IP"** as the whole response: useful, but ask which behaviour you would catch next time.
- **Coverage heatmaps in management slides**: ask whether each green box was tested.

---

## Read the Output

Real output from the lab above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Read this intrusion as a story.
> ```text
> 02:11:12 T1110.001 Password Guessing
> 02:11:15 T1078 Valid Accounts
> 02:13:40 T1136.001 Create Account: Local Account
> 02:15:31 T1053.003 Scheduled Task/Job: Cron
> 02:16:05 T1685.006 Clear Linux or Mac System Logs
> ```
> Guessing worked within seconds (a weak password), the attacker logged in as a real user, created a backdoor account and a root cron job so they could come back, then tried to wipe the journal. Credential access, initial access, persistence, then defence impairment. The account creation and the log wipe are the loudest signs and should both alert.

> [!output] A detection rule references T1070.002. What does the data say?
> ```text
> T1070.002 was revoked; replaced by T1685.006 Clear Linux or Mac System Logs
> ```
> MITRE moved log clearing into the new Defense Impairment tactic under a new ID. The behaviour is the same, so the rule still works, but its tag is out of date and coverage reports built on it will be wrong. Update the mapping.

> [!output] Which tactics have the most techniques?
> ```text
>     151 stealth
>     113 persistence
>      96 privilege-escalation
>      68 credential-access
>      66 execution
>      57 defense-impairment
> ```
> Hiding and staying in are where attackers have the most options, so they are where defenders need the widest set of detections. A technique can serve several tactics (Valid Accounts serves four), so the counts add up to more than the number of techniques.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a tactic and a technique?
> A tactic is the attacker's goal at a step (the why, such as Persistence). A technique is how they achieve it (such as T1053 Scheduled Task/Job).

> [!question]- 2. What are TTPs?
> Tactics, techniques and procedures: what attackers try to achieve, how, and how a specific group did it in practice.

> [!question]- 3. Why did ATT&CK replace the Cyber Kill Chain in SOC work?
> It covers more than malware delivery (stolen credentials, insiders, cloud, identity) and is far more detailed, with techniques mapped from real incidents.

> [!question]- 4. Name the tactics an attacker uses to keep access and to blind you.
> Persistence for keeping access; Stealth and Defense Impairment for avoiding notice and disabling defences and logs.

> [!question]- 5. Why should you look up ATT&CK IDs in current data rather than memorise them?
> MITRE releases new versions twice a year and revokes, renumbers and merges techniques. Old IDs leave mappings wrong.

> [!question]- 6. Which ATT&CK techniques does creating a local account and a root cron job map to?
> T1136.001 Create Account: Local Account, and T1053.003 Scheduled Task/Job: Cron.

> [!question]- 7. Why is detecting TTPs better than blocking hashes and IPs?
> Hashes, IPs and domains are cheap for attackers to change. Changing how they work is expensive, so behaviour detections keep working.

> [!question]- 8. What is MITRE D3FEND?
> A catalogue of defensive techniques linked to the ATT&CK techniques they counter.

> [!question]- 9. What does a detection coverage map show, and what is its trap?
> Which techniques you have detections for. The trap is counting untested or irrelevant techniques as covered.

> [!question]- 10. Why can a technique appear under several tactics?
> One action can serve several goals. Valid Accounts gives initial access, persistence, privilege escalation and stealth.

---

## Quick Cheat Sheet

| Goal | How |
| :--- | :--- |
| Get the data | `curl -sSLO https://raw.githubusercontent.com/mitre/cti/master/enterprise-attack/enterprise-attack.json` |
| Look up an ID | `bash attack.sh T1110.001` |
| Find techniques by name | `jq -r '.objects[] \| select(.type=="attack-pattern" and (.revoked\|not)) \| select(.name\|test("cron";"i")) \| .name' enterprise-attack.json` |
| Visual coverage | ATT&CK Navigator |
| Order of tactics | recon, resources, initial access, execution, persistence, priv-esc, stealth, defence impairment, credential access, discovery, lateral movement, collection, C2, exfiltration, impact |
| What to detect | behaviour (TTPs) over indicators (hashes, IPs, domains) |
| Defences for a technique | MITRE D3FEND |

---

## Connections

- **Parent:** [[S01 - Security Foundations]]
- **Related:** [[Authentication Logs]], [[Auditd]], [[Cron Jobs]], [[S05 - SIEM & Detection Engineering]], [[S13 - Offensive Basics for Defenders]]
