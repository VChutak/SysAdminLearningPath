---
title: "Security Teams, SOC Roles & Ethics"
parent: "[[S01 - Security Foundations]]"
order: 5
status: sub-node
difficulty: easy
aliases:
  - "SOC tiers"
  - "Blue team"
  - "Red team"
  - "Purple team"
  - "Rules of engagement"
  - "Responsible disclosure"
tags: [security, soc, careers, ethics, law, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# Security Teams, SOC Roles & Ethics

**Parent:** [[S01 - Security Foundations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Who does what in security, where you fit as someone coming from Linux administration, and the rules that keep security work legal. The last part matters most: the same command is a job when you are authorised in writing and a crime when you are not.

> [!abstract] What you will be able to do after this note
> - Describe blue, red and purple teams and the main defensive roles
> - Explain SOC tiers, what an L1 analyst does in a shift, and how SOC work is measured
> - Tell an in-house SOC, an MSSP and an MDR provider apart
> - Explain why written authorisation and a defined scope come before any testing
> - Write simple rules of engagement for a test in your own lab
> - Report a vulnerability you find responsibly

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 1.1 Security roles; 5.5 Penetration testing (rules of engagement, known and unknown environments); 5.6 Awareness |
> | **ISC2 Certified in Cybersecurity (CC)** | Domain 1: ISC2 Code of Ethics |

---

## 1. Blue, Red and Purple

> [!model] Mental model: defenders, simulated attackers, and the two working together
> The blue team defends and responds every day. The red team plays a realistic attacker, with permission, to show what the blue team misses. Purple teaming is the two in the same room: run one technique, check whether the alert fired, fix it, repeat. Most jobs, and almost all entry jobs, are blue.

| Team | Does | Typical roles |
| :--- | :--- | :--- |
| **Blue** | Prevents, detects, responds | SOC analyst, incident responder, detection engineer, threat hunter, security engineer, vulnerability analyst, IAM engineer, cloud security engineer |
| **Red** | Attacks with permission to find weaknesses | Penetration tester, red team operator, application security tester |
| **Purple** | Improves detection through joint exercises | Detection engineers and red teamers together; often a practice rather than a team |
| **GRC** | Governance, risk and compliance | Risk analyst, compliance analyst, auditor, security officer |

The fastest route from Linux administration is usually **SOC analyst**, **security-minded sysadmin** or **vulnerability management**: you already know logs, services, permissions and networks, which is what alerts are made of.

---

## 2. Inside a SOC

A Security Operations Centre watches alerts from the SIEM, EDR, email security, identity provider and cloud, around the clock or in business hours.

| Tier | Does | Needs |
| :--- | :--- | :--- |
| **L1 / triage** | Reviews alerts in the queue, gathers context, closes false positives, escalates real ones with a clear note | Logs, networking, Windows and Linux basics, careful writing |
| **L2 / incident response** | Investigates escalations, scopes them, contains (isolates hosts, disables accounts) | Deeper OS and network forensics, EDR and SIEM queries |
| **L3 / threat hunting and engineering** | Hunts for what alerts missed, writes and tunes detections, handles major incidents | Attacker techniques, scripting, detection as code |
| **SOC manager** | Staffing, metrics, process, reporting | People and process |

An L1 shift looks like: hand-over notes from the last shift, the alert queue, phishing reports from users, ticket updates, escalations, and a hand-over note at the end. Most alerts are false positives; the skill is closing them quickly **and** recognising the one that isn't.

How SOCs are measured:

- **MTTD**: mean time to detect.
- **MTTA**: mean time to acknowledge an alert.
- **MTTR**: mean time to respond (or recover).
- **False positive rate** per detection rule, which drives tuning.
- **Dwell time**: how long an attacker was inside before being found.

**Who runs the SOC:**

- **In-house SOC**: the company's own team; common in large companies and banks.
- **MSSP** (managed security service provider): monitors your logs for you, usually alerts you and leaves response to you.
- **MDR** (managed detection and response): monitors and also responds, typically through an EDR it can control (isolating hosts).

Many first SOC jobs in Poland, Czechia and Romania are at MSSPs, MDR providers and the security operations hubs of international companies, often in shifts. That means many customers, many tools and fast learning.

---

## 3. The Law: Authorisation First

> [!warning] Only on systems you own, or are allowed in writing to test
> Scanning, exploiting or logging into systems without permission is a crime across the EU (Directive 2013/40/EU on attacks against information systems, implemented in every member state's criminal code) and in most other countries (the Council of Europe's Budapest Convention). "I was only checking" and "I didn't change anything" are not defences. This includes your employer's systems: being an employee is not authorisation to test.

What authorisation means in practice:

- **Written** permission from someone who has the authority to give it (the system owner, not a colleague).
- A **scope**: exact hosts, IP ranges, domains, applications. Anything outside it is off limits, even if it is "obviously" related.
- **Rules of engagement**: what is allowed (scanning, exploitation, phishing, social engineering, denial of service is almost always forbidden), when, from which source addresses, and who to call if something breaks.
- **Third parties**: a cloud provider or hosting company may have its own testing policy. AWS, Azure and GCP publish theirs.

**Rules of engagement for your own lab**, as practice:

```text
Test:      Port scan and SSH password audit of the homelab
Owner:     alice (owns all systems listed)
Scope:     192.168.56.10 (web1), 192.168.56.11 (db1). Nothing else.
Allowed:   nmap TCP scans, SSH login attempts with a 20-word list
Forbidden: denial of service, other devices on the home network, the internet
When:      Saturday 10:00-12:00
Stop if:   any host becomes unresponsive; anything outside scope responds
Results:   written up in the homelab repo, issues fixed and retested
```

**Practice:**

- [ ] Write rules of engagement like the one above for a test in your own lab before you run any scan in later spines
- [ ] Find and read the published penetration testing policy of one cloud provider you use

---

## 4. When You Find a Vulnerability

You will find things by accident: a misconfigured service at a supplier, a public bucket, an exposed admin panel. Do this:

1. **Stop**. Do not explore further, download data, or "prove" it by using it.
2. **Write down** what you saw, when, and how, without accessing more.
3. **Report** through the official channel: the organisation's `security.txt` file (`https://example.com/.well-known/security.txt`), its vulnerability disclosure policy or bug bounty programme, or the national CSIRT, which can coordinate.
4. **Keep it confidential** until it is fixed or the agreed disclosure date passes.

This is **coordinated vulnerability disclosure (CVD)**. NIS2 requires every EU country to designate a CSIRT as a coordinator, and many companies publish a policy that promises not to take legal action against good-faith reporters who follow it. Bug bounty platforms add payment and a clear scope; their rules still apply.

```bash
# does a site publish a security contact?
curl -s https://DOMAIN/.well-known/security.txt   # replace DOMAIN; a 404 means none is published
```

---

## 5. Ethics at Work

Security roles see a lot: emails, chats, browsing history, personal files. Professional rules (such as the ISC2 Code of Ethics: protect society, act honourably, provide competent service, advance the profession) come down to:

- Look only at what the investigation needs, and record why you looked.
- Personal data you see in logs stays confidential; GDPR applies to security teams too.
- Never use access for curiosity, for a colleague's request outside the process, or to check on someone.
- Report honestly, including your own mistakes during an incident.
- Keep evidence intact: copy, hash and document it (S10).

---

## 6. What You Will Stumble Upon at Work

- **Job titles that mean different things**: "security engineer" can be SOC, firewall administration or cloud architecture. Read the duties.
- **Shift work and on-call**: common in SOCs; ask about rotation and night shifts in interviews.
- **Alert fatigue**: thousands of low-value alerts. Good SOCs tune rules; analysts who suggest tuning with evidence get noticed.
- **The tempting shortcut**: a manager asks you to "just quickly scan" a partner's server. The answer is a written scope from the partner first.
- **Homelab and CTF as proof of skill**: hiring managers ask what you built and what you detected. Your homelab write-ups are your portfolio.

---

## Self-Check Questions

> [!question]- 1. What do blue, red and purple teams do?
> Blue defends, detects and responds. Red attacks with permission to find weaknesses. Purple combines them: run a technique, check detection, improve, repeat.

> [!question]- 2. What does an L1 SOC analyst do?
> Triage alerts: gather context, close false positives, escalate real incidents with a clear note, and handle user phishing reports.

> [!question]- 3. What is the difference between an MSSP and an MDR provider?
> An MSSP monitors and alerts; response stays with the customer. An MDR provider monitors and also responds, usually through EDR it controls.

> [!question]- 4. What do MTTD and MTTR measure?
> Mean time to detect an incident and mean time to respond to or recover from it.

> [!question]- 5. What makes testing a system legal?
> Written authorisation from someone with the authority to give it, with a defined scope and rules of engagement.

> [!question]- 6. Does being an employee authorise you to scan your employer's servers?
> No. You need explicit written permission and a scope, like any tester.

> [!question]- 7. What belongs in rules of engagement?
> Scope, allowed and forbidden activities, time window, source addresses, contacts, stop conditions and how results are reported.

> [!question]- 8. You notice a supplier's database is publicly reachable. What do you do?
> Stop, note what you saw without accessing more, and report it through their security.txt, disclosure policy or the national CSIRT.

> [!question]- 9. What is a security.txt file?
> A file at /.well-known/security.txt that tells researchers how to report vulnerabilities to the organisation.

> [!question]- 10. Name two ethical rules for handling data during an investigation.
> Look only at what the investigation needs and record why; keep personal data you see confidential; never use access out of curiosity.

---

## Quick Cheat Sheet

| Topic | Remember |
| :--- | :--- |
| Teams | blue defends, red attacks with permission, purple improves detection together |
| SOC tiers | L1 triage, L2 response, L3 hunting and engineering |
| Providers | MSSP alerts you; MDR also responds |
| Metrics | MTTD, MTTA, MTTR, false positive rate, dwell time |
| Legal testing | written authorisation + scope + rules of engagement |
| EU law | Directive 2013/40/EU; Budapest Convention |
| Found a vuln | stop, note, report (security.txt, VDP, national CSIRT), keep confidential |
| Ethics | need-to-know, confidentiality, honesty, intact evidence |

---

## Connections

- **Parent:** [[S01 - Security Foundations]]
- **Related:** [[S06 - SOC Operations]], [[S10 - Incident Response & Forensics]], [[S13 - Offensive Basics for Defenders]], [[Homelab Project]]
