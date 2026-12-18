---
title: "CIA, Risk & Threat Modelling"
parent: "[[S01 - Security Foundations]]"
order: 1
status: sub-node
difficulty: easy
aliases:
  - "CIA triad"
  - "Risk management"
  - "STRIDE"
  - "Threat modeling"
  - "Security controls"
tags: [security, risk, threat-modelling, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# CIA, Risk & Threat Modelling

**Parent:** [[S01 - Security Foundations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Security is not "make everything locked down". It is deciding what you are protecting, from whom, how likely and how bad each problem would be, and which controls are worth their cost. This note gives you the words every security conversation uses (CIA, asset, threat, vulnerability, risk, control) and a simple way to threat-model one service before an attacker does.

> [!abstract] What you will be able to do after this note
> - Explain confidentiality, integrity and availability with a real example of each being broken
> - Tell an asset, a threat, a vulnerability and a risk apart, and score a risk as likelihood times impact
> - Choose a risk treatment: mitigate, transfer, avoid or accept
> - Classify controls as preventive, detective or corrective, and as technical, administrative or physical
> - List what a Linux host exposes with `ss`, and threat-model one service with STRIDE

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 1.1 Control categories and types; 1.2 CIA, non-repudiation, zero trust basics; 5.2 Risk management |
> | **ISC2 Certified in Cybersecurity (CC)** | Domain 1: Security principles, risk management, controls |

---

## 1. The CIA Triad

> [!model] Mental model: three ways to hurt data
> An attacker, a bug or an accident can let the wrong person **read** something (confidentiality), **change** something (integrity), or **stop** people using something (availability). Every incident you will ever handle breaks at least one of the three. Naming which one tells you what to check and what to restore.

| Property | Broken when | Example | Typical controls |
| :--- | :--- | :--- | :--- |
| **Confidentiality** | The wrong person reads data | A leaked database dump, an `.env` file served by the web server | Access control, encryption, MFA |
| **Integrity** | Data or systems are changed without authorisation | A defaced website, a tampered package, an edited log | Hashes and signatures, file integrity monitoring, change control |
| **Availability** | People cannot use the system when needed | Ransomware, a DDoS attack, a full disk | Backups, redundancy, capacity, DDoS protection |

Two more words you will meet: **authenticity** (it really came from who it claims, such as a signed email or package) and **non-repudiation** (the sender cannot later deny it, through signatures and trustworthy logs).

Ransomware is the modern example that hits all three: data is stolen (confidentiality), encrypted (integrity) and unusable (availability).

---

## 2. Assets, Threats, Vulnerabilities, Risk

| Term | Meaning | Example |
| :--- | :--- | :--- |
| **Asset** | Something of value | The customer database, an admin account, the company's reputation |
| **Threat** | Something that could cause harm | A criminal group, a careless admin, a flood |
| **Vulnerability** | A weakness a threat can use | An unpatched VPN, a reused password, no off-site backup |
| **Risk** | The chance and cost of a threat using a vulnerability against an asset | Ransomware through the unpatched VPN encrypting the database |
| **Control** | Something that reduces risk | Patching, MFA, offline backups |

A simple, common scoring: **risk = likelihood × impact**, each on a 1–5 scale. A risk register is just a table of risks with their score, owner and treatment. It does not need special software; a spreadsheet works.

| Risk | Likelihood | Impact | Score | Treatment |
| :--- | :---: | :---: | :---: | :--- |
| Ransomware through the unpatched VPN | 4 | 5 | 20 | Mitigate: patch within 48 h of a KEV listing, MFA, offline backups |
| Laptop stolen with customer data | 3 | 3 | 9 | Mitigate: full-disk encryption, remote wipe |
| Office flood destroys the server room | 1 | 4 | 4 | Transfer: insurance; mitigate: cloud backups |

**Risk treatment** has four options:

- **Mitigate**: add controls to reduce likelihood or impact (the most common).
- **Transfer**: move the cost elsewhere, such as insurance or a provider's contract.
- **Avoid**: stop doing the risky thing (turn off the unused service).
- **Accept**: a named owner decides the remaining risk is acceptable, in writing.

What is left after controls is the **residual risk**. Someone with authority must accept it; that is management's job, not the admin's.

---

## 3. Types of Controls

By **what they do**:

- **Preventive**: stop it happening (MFA, firewall rules, least privilege).
- **Detective**: notice it happening (logs, alerts, file integrity monitoring).
- **Corrective**: fix it afterwards (restoring backups, reimaging, patching).
- Also **deterrent** (warning banners, visible cameras) and **compensating** (an alternative when the normal control is impossible, such as extra monitoring on a system that cannot be patched).

By **how they work**:

- **Technical**: in software or hardware (encryption, EDR, firewalls).
- **Administrative** (managerial and operational): policies, procedures, training, background checks.
- **Physical**: locks, badges, cameras, fire suppression.

**Defence in depth** means layering several kinds so one failure is not a breach: MFA **and** patching **and** logging **and** backups. **Least privilege** means every account, service and person gets only the access its job needs.

---

## 4. What Does This Host Expose?

Threat modelling starts with the attack surface: what can someone reach? Start two test services, one listening on all interfaces and one on loopback only, and see the difference:

```bash
python3 -m http.server 8080 --bind 0.0.0.0 &
python3 -m http.server 8081 --bind 127.0.0.1 &
ss -tlnp
kill %1 %2
```

`0.0.0.0` (or `[::]`, or `*`) means "every interface": reachable from the network unless a firewall blocks it. `127.0.0.1` means this machine only. On a real server, every line in `ss -tlnp` that listens on all interfaces should have an owner and a reason, or be turned off.

---

## 5. Threat-Modelling One Service with STRIDE

STRIDE, from Microsoft, is a checklist of six kinds of threat. Walk through it for one service and write down what could happen and which control covers it.

| Letter | Threat | Breaks | Question to ask | SSH server example |
| :--- | :--- | :--- | :--- | :--- |
| **S** | Spoofing | Authenticity | Can someone pretend to be a user or the server? | Password guessing; a fake host key on first connect |
| **T** | Tampering | Integrity | Can someone change data or code? | Editing `authorized_keys` after access |
| **R** | Repudiation | Non-repudiation | Can someone deny what they did? | Shared accounts; logs on the same host the attacker controls |
| **I** | Information disclosure | Confidentiality | Can someone read what they shouldn't? | Private keys readable by other users |
| **D** | Denial of service | Availability | Can someone stop it working? | Connection floods; locking out the only admin |
| **E** | Elevation of privilege | Authorisation | Can someone gain more rights? | A sudo rule that allows a shell |

Then match controls: key-only login and fail2ban or sshd's own penalties (S), file permissions and integrity monitoring (T), named accounts and logs shipped to another host (R), `600` keys (I), rate limits and a second admin path (D), a reviewed sudoers file (E). Four questions frame the whole exercise: *What are we building? What can go wrong? What are we going to do about it? Did we do a good job?*

**Practice:**

- [ ] Run `ss -tlnp` on your homelab server and write the owner and purpose of every listening port; turn off anything you cannot explain
- [ ] Write a STRIDE table for one service you run (SSH, a web app, a file share) with at least one control per row
- [ ] Start a risk register with five risks for your homelab, scored and with a treatment each

---

## 6. What You Will Stumble Upon at Work

- **"Security says no"** reputations come from blocking without explaining the risk. Talk in likelihood and impact, and offer a safer way to do the thing.
- **Risk registers nobody reads**: the value is the conversation and the owner's signature on the accepted risk, not the spreadsheet.
- **Availability forgotten**: teams obsess over confidentiality and then have no tested backups. Ransomware turns that into the biggest risk.
- **Compensating controls** for old systems that cannot be patched: isolate them on their own network segment and watch them closely.
- **Threat modelling in design reviews**: in modern teams, a short STRIDE pass on new services is part of the design review, not a separate audit.

---

## Read the Output

Real output from the commands above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Which of these services can other machines reach?
> ```text
> State  Recv-Q Send-Q Local Address:Port  Peer Address:PortProcess
> LISTEN 0      5          127.0.0.1:8081       0.0.0.0:*    users:(("python3",pid=511,fd=3))
> LISTEN 0      5            0.0.0.0:8080       0.0.0.0:*    users:(("python3",pid=509,fd=3))
> ```
> Only port 8080: it listens on `0.0.0.0`, every interface, so it is reachable from the network unless a firewall stops it. Port 8081 listens on `127.0.0.1` and only this machine can connect. The `users:` column names the process, so every exposed port has an owner to ask about.

---

## Self-Check Questions

> [!question]- 1. What do confidentiality, integrity and availability each protect against?
> Confidentiality: the wrong people reading data. Integrity: unauthorised changes. Availability: people being unable to use the system when they need it.

> [!question]- 2. Which parts of the CIA triad does ransomware break?
> All three: data is often stolen first (confidentiality), then encrypted (integrity), and systems are unusable (availability).

> [!question]- 3. What is the difference between a threat and a vulnerability?
> A threat is something that could cause harm (an attacker, a flood). A vulnerability is a weakness it can use (an unpatched service, no backups).

> [!question]- 4. How do you score a risk simply?
> Likelihood times impact, each on a small scale such as 1 to 5.

> [!question]- 5. Name the four risk treatments.
> Mitigate, transfer, avoid, accept.

> [!question]- 6. Who accepts residual risk?
> A named owner with the authority to do so, usually management, in writing; not the admin who found it.

> [!question]- 7. Classify: MFA, log alerts, restoring from backup.
> MFA is preventive, log alerts are detective, restoring from backup is corrective. All three are technical controls.

> [!question]- 8. What is a compensating control?
> An alternative control used when the normal one is not possible, such as isolating and closely monitoring a system that cannot be patched.

> [!question]- 9. What does `0.0.0.0:8080` in `ss -tlnp` mean?
> The service listens on every interface, so the network can reach it unless a firewall blocks it.

> [!question]- 10. What do the letters of STRIDE stand for?
> Spoofing, Tampering, Repudiation, Information disclosure, Denial of service, Elevation of privilege.

> [!question]- 11. Why should logs be shipped to another host, in STRIDE terms?
> Repudiation and tampering: an attacker who controls the host can edit or delete local logs.

---

## Quick Cheat Sheet

| Term or task | In one line |
| :--- | :--- |
| CIA | Confidentiality (who reads), Integrity (who changes), Availability (can it be used) |
| Risk | likelihood × impact, of a threat using a vulnerability against an asset |
| Treatments | mitigate, transfer, avoid, accept |
| Control functions | preventive, detective, corrective, deterrent, compensating |
| Control types | technical, administrative, physical |
| Attack surface | `ss -tlnp`: anything on `0.0.0.0` or `[::]` is network-reachable |
| STRIDE | Spoofing, Tampering, Repudiation, Information disclosure, DoS, Elevation |
| Four questions | what are we building, what can go wrong, what will we do, did we do well |

---

## Connections

- **Parent:** [[S01 - Security Foundations]]
- **Related:** [[Firewall & Packet Filtering]], [[SSH & Tunneling]], [[Sudoers & PAM]], [[CIS Baselines & OpenSCAP]], [[Backups]]
