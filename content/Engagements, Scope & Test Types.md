---
title: "Engagements, Scope & Test Types"
parent: "[[S13 - Offensive Basics for Defenders]]"
order: 1
status: sub-node
difficulty: easy
aliases:
  - "rules of engagement"
  - "penetration test vs red team"
  - "pentest report"
  - "TLPT"
  - "TIBER-EU"
tags: [security, offensive, pentest, red-team, scope, rules-of-engagement]
category: Security Roadmap
verified: 2026-12-23
---

# Engagements, Scope & Test Types

**Parent:** [[S13 - Offensive Basics for Defenders]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Offensive security is a profession with paperwork, because the only thing that separates a test from a crime is permission. As a defender you will scope tests, sit on the other side of them, read their reports and fix what they find. This note covers the kinds of test, what an engagement contains, how to enforce scope technically rather than by good intentions, and where you can practise offensive skills legally.

> [!abstract] What you will be able to do after this note
> - Tell apart a vulnerability scan, a penetration test, a red team exercise, purple teaming, a bug bounty and threat-led testing (TLPT)
> - List what rules of engagement contain and why each part exists
> - Enforce a scope in tooling, and keep an engagement log the SOC can use for deconfliction
> - Read a penetration test report and turn it into work
> - Name legal places to practise offensive skills

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 5.5 audits and assessments (penetration testing types, rules of engagement) |
> | **CompTIA PenTest+ (PT0-003)** | 1.0 engagement management (scope, ROE, reporting) |
> | **eJPT** | Assessment methodologies |

---

## 1. The Kinds of Test

> [!model] Mental model: a health check, an exam and a fire drill
> A vulnerability scan is a health check: wide and automatic. A penetration test is an exam: a skilled person tries to get in within a set time. A red team exercise is an unannounced fire drill: does the whole organisation notice and respond?

| Test | Question it answers | Typical form |
| :--- | :--- | :--- |
| Vulnerability scan | Which known weaknesses do we have? | Automated, weekly or continuous ([[S08 - Vulnerability Management]]) |
| Penetration test | Can a skilled attacker get in, how far, and through what? | Days to weeks, a scope, a report with findings |
| Red team exercise | Would we detect and stop a realistic attacker pursuing a goal? | Weeks to months, few people know, tests people and process too |
| Purple teaming | Which techniques do our detections catch, and how do we fix the rest? | Attackers and defenders together, technique by technique ([[Purple Teaming & Detection Testing]]) |
| Bug bounty | What do outside researchers find in what we publish? | Public or private programme with rules and rewards |
| TLPT | Can a threat-intelligence-led attack on live critical systems succeed? | Required for some financial entities under DORA (applicable since January 2025), run under TIBER-EU style frameworks |

Pentests come in **black box** (no information, like an outsider), **grey box** (some information, such as a normal user account) and **white box** (full information, source code). Grey box gives most value per day, because the tester does not spend half the budget on what you could simply have told them.

**Practice:**
- [ ] For each row of the table, write one situation where it is the right choice
- [ ] Explain why a company with no asset inventory gets little from a red team exercise

---

## 2. What an Engagement Contains

> [!model] Mental model: a contract for doing something that is otherwise illegal
> Every clause exists because someone, somewhere, got it wrong: tested the wrong host, crashed production, or could not prove they had permission.

The law and the basic shape of rules of engagement are in [[Security Teams, SOC Roles & Ethics]]. A professional engagement adds:

- **Authorisation letter**, signed by someone with authority over every system in scope, and the third parties' permission (cloud, hosting, managed services)
- **Scope**: exact addresses, domains, applications, accounts; and what is **out**: production databases, a partner's systems, the gateway
- **Allowed and forbidden techniques**: social engineering yes or no, denial of service almost always no, data exfiltration only with test files
- **Window and source**: test dates and hours, and the tester's source addresses, so the SOC can tell the test from a real attack (**deconfliction**)
- **Contacts and stop conditions**: who to call at 02:00 if something breaks; when the tester must stop and report at once (a critical finding, signs of a real intruder)
- **Data handling**: what the tester may keep, how the report is protected, when evidence is destroyed

A test of your own lab deserves the same discipline. It is how you will work later, and it is a habit interviewers look for.

**Practice:**
- [ ] Read `lab/purple/scope.txt` and add the stop conditions it is missing
- [ ] Explain deconfliction, and what happens in the SOC without it

---

## 3. Enforcing Scope in Tooling

> [!model] Mental model: guard rails, not good intentions
> Everyone means to stay in scope. Typos, a wrong subnet mask and a host name that resolves somewhere new are how tests leave it.

In `lab/purple/`, `scan.sh` will not run nmap until `scope.py` has checked the plan against `scope.txt`:

```bash
./scan.sh 8.8.8.8 -sS                                       # refused: outside 10.88.0.0/24
./scan.sh 10.88.0.0/24 -sn                                  # refused: includes excluded hosts
./scan.sh 10.88.0.0/24 -sn --exclude 10.88.0.1,10.88.0.5   # allowed
cat out/engagement.log
```

It checks the window, resolves names to addresses (scope is about addresses, and a name can point anywhere), requires excluded hosts to be excluded explicitly, and refuses options the engagement forbids (`--script`, `-T5`, `--min-rate`). Every attempt, allowed or refused, goes to `out/engagement.log` with a UTC timestamp. That log is part of the report: it proves what was and was not done, and lets the client match the SOC's alerts to test activity.

Scope rules are only as good as your understanding of the tool. The next note shows that `-sV` runs Nmap Scripting Engine probes even though `--script` is forbidden here.

**Practice:**
- [ ] Try three refused commands and one allowed one, then read the engagement log
- [ ] Add a rule to `scope.py` that refuses scans outside 08:00-18:00 UTC, and test it

---

## 4. Reading a Penetration Test Report

> [!model] Mental model: a to-do list written by someone who broke in
> The report is not the deliverable for you; the fixes are.

A good report has: an **executive summary** (business risk in plain words), the **scope and method**, **findings** each with severity (often CVSS), affected assets, evidence, reproduction steps and remediation, and an **attack narrative** showing how findings chained together ("weak password on the VPN, then a readable secret, then a sudo rule, then domain admin").

How defenders use it:

1. Confirm each finding is real and in your environment, then create tickets with owners and deadlines by severity ([[Remediation, Exceptions & Reporting]])
2. Read the narrative for the **chain**: breaking one link often matters more than fixing every medium finding
3. For each step of the narrative, ask "would we have detected this?" and check your SIEM for that day. Every "no" is a detection to build
4. Book a **retest**: a finding is closed when the tester confirms it is gone

**Practice:**
- [ ] Find a public penetration test report (several open-source projects publish theirs) and list its three most important findings
- [ ] For one finding in that report, write the detection that would have shown it happening

---

## 5. Where to Practise Legally

> [!model] Mental model: a shooting range, not the street
> Offensive skills are learned on targets built to be attacked, owned by someone who invites you.

- **TryHackMe**: guided rooms from beginner level, good for the first months; has defensive (SOC) paths too
- **Hack The Box**: harder machines and a structured Academy; certifications of its own
- **PortSwigger Web Security Academy**: free, the best place to learn web vulnerabilities, with labs
- **OverTheWire** (Bandit and others): free Linux and shell wargames
- **Intentionally vulnerable VMs** (VulnHub, Metasploitable, OWASP Juice Shop) on an isolated network in your own lab, never on a network you share
- **Capture-the-flag events** (CTFtime lists them), many with defensive and forensics categories

As a defender, spend your offensive time on what you defend: Linux privilege escalation, Active Directory, web applications, and cloud misconfiguration. Each technique you understand from the attacker's side is a detection you can design.

**Practice:**
- [ ] Create a free account on one platform and complete one beginner room or level
- [ ] For that room, write the log lines or alerts a defender would have seen

---

## 6. What You Will Stumble Upon at Work

- **"The pentesters are coming next week"**: you prepare accounts, whitelists (only if agreed), contacts, and tell the SOC the source addresses and window
- **Alerts from test activity** that nobody announced: deconfliction failures; check the engagement log before escalating, then escalate anyway if in doubt
- **Reports with fifty findings** and a deadline: prioritise by the attack chain and exploitability, not just CVSS
- **A colleague "just scanning" a partner's network**: not authorised, whatever the intention

---

## Read the Output

Real output from the `lab/purple/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Three scans the scope refused
> ```text
> scope: REFUSED: 8.8.8.8/32 is not inside the scope 10.88.0.0/24
> scope: REFUSED: 10.88.0.1 is excluded from scope but inside 10.88.0.0/24: list targets, or add --exclude 10.88.0.1
> scope: REFUSED: 10.88.0.5 is excluded from scope but inside 10.88.0.0/24: list targets, or add --exclude 10.88.0.5
> scope: REFUSED: option --script is not allowed in this engagement
> ```
> > [!note]- What it means
> > The first scan targeted an address outside the authorised range. The second targeted the whole lab subnet, which contains two hosts the scope excludes (the gateway, and the tester's own scanner): a subnet that looks right can still include what is out of scope. The third used NSE scripts, forbidden in this engagement. Nothing was sent in any of the three cases.

> [!output] `./scan.sh 10.88.0.0/24 -sn --exclude 10.88.0.1,10.88.0.5`
> ```text
> scope: ok (PT-LAB-2026-12, 10.88.0.0/24)
> # Nmap 7.94SVN scan initiated Wed Dec 23 05:14:26 2026 as: nmap -sn --exclude 10.88.0.1,10.88.0.5 -oN - 10.88.0.0/24
> Nmap scan report for web01.purple-lab (10.88.0.10)
> Host is up (0.000034s latency).
> MAC Address: F2:0D:29:64:79:A1 (Unknown)
> # Nmap done at Wed Dec 23 05:14:28 2026 -- 254 IP addresses (1 host up) scanned in 1.91 seconds
> ```
> > [!note]- What it means
> > With the exclusions explicit, the scope check passes and nmap runs a host discovery (`-sn`: find live hosts, do not scan ports) over the subnet. One host answered: web01. The first line of nmap's output records the exact command, which is why keeping the normal output as evidence is worth the disk space.

> [!output] Options the engagement forbids
> ```text
> scope: REFUSED: option -T5 is not allowed in this engagement
> scope: REFUSED: option --min-rate is not allowed in this engagement
> ```
> > [!note]- What it means
> > The targets were in scope, but the methods were not. `-T5` ("insane" timing) and a forced packet rate can overload fragile systems such as old network gear, printers and industrial controllers; many engagements forbid them in production. Rules of engagement limit how you test, not only what.

> [!output] `cat out/engagement.log`
> ```text
> 2026-12-23T05:14:26Z REFUSED nmap 8.8.8.8 -sS
> 2026-12-23T05:14:26Z REFUSED nmap 10.88.0.0/24 -sn
> 2026-12-23T05:14:26Z REFUSED nmap 10.88.0.10 -sV --script vuln
> 2026-12-23T05:14:26Z ALLOWED nmap 10.88.0.0/24 -sn --exclude 10.88.0.1,10.88.0.5
> 2026-12-23T05:14:57Z ALLOWED nmap 10.88.0.10 -sS -p- --open
> 2026-12-23T05:15:06Z ALLOWED nmap 10.88.0.10 -sV -p 22,80
> ```
> > [!note]- What it means
> > Every attempt with its UTC time and result. The SOC can match its alerts against the ALLOWED lines (a scan of web01 at 05:14:57 was the test, not an attacker), and the client can see that refused commands never ran. If the SOC sees scanning that has no line here, that is not the tester: escalate.

---

## Self-Check Questions

> [!question]- 1. What separates a penetration test from a red team exercise?
> A pentest finds as many ways in as possible within a scope and time; a red team pursues a goal stealthily to test detection and response, with few people informed.

> [!question]- 2. Why is grey-box testing often the best value?
> The tester starts with information you would give anyway, so the budget goes into finding weaknesses rather than rediscovering basics.

> [!question]- 3. What is TLPT and who must do it in the EU?
> Threat-led penetration testing on live critical systems, required for certain financial entities under DORA, run under TIBER-EU style frameworks.

> [!question]- 4. What is deconfliction and what makes it possible?
> Telling test activity from a real attack; it needs the tester's source addresses, window and an engagement log.

> [!question]- 5. Why resolve host names before checking scope?
> Scope is defined by addresses; a name can resolve to something outside scope.

> [!question]- 6. Why can a correct-looking subnet still be out of scope?
> It can contain excluded hosts (gateways, the tester's own machines, other tenants); exclusions must be explicit.

> [!question]- 7. Why do engagements forbid `-T5` or forced rates?
> Aggressive scanning can crash fragile devices; ROE limit methods as well as targets.

> [!question]- 8. When is a pentest finding closed?
> When a retest confirms it is fixed, not when the ticket is marked done.

> [!question]- 9. What should a defender look for first in a report's attack narrative?
> The chain of findings, and for each step whether it would have been detected.

> [!question]- 10. Name three legal places to practise offensive skills.
> TryHackMe, Hack The Box, PortSwigger Web Security Academy, OverTheWire, isolated vulnerable VMs in your own lab, CTF events.

---

## Quick Cheat Sheet

| Goal | Command or rule |
| :--- | :--- |
| Check a plan against scope | `python3 scope.py TARGET [options]` |
| Scan only within scope | `./scan.sh TARGET [nmap options]` |
| Exclude hosts | `--exclude 10.88.0.1,10.88.0.5` |
| Host discovery only | `nmap -sn RANGE` |
| Engagement record | `out/engagement.log` (UTC, allowed and refused) |
| Before any test | Written authorisation, scope, ROE, contacts, stop conditions |
| After a report | Tickets by chain and severity, detections per step, retest |

---

## Connections

- **Parent:** [[S13 - Offensive Basics for Defenders]]
- **Next:** [[Reconnaissance & Scanning From Both Sides]]
- **Related:** [[Security Teams, SOC Roles & Ethics]], [[S08 - Vulnerability Management]], [[Remediation, Exceptions & Reporting]], [[AI-Accelerated Reconnaissance & Exploitation]]
