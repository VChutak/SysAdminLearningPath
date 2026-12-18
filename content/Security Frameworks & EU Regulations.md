---
title: "Security Frameworks & EU Regulations"
parent: "[[S01 - Security Foundations]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "NIST CSF 2.0"
  - "CIS Controls"
  - "ISO 27001"
  - "NIS2"
  - "DORA"
  - "GDPR breach notification"
  - "Cyber Resilience Act"
tags: [security, compliance, frameworks, eu, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# Security Frameworks & EU Regulations

**Parent:** [[S01 - Security Foundations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> You will not write compliance documents in your first security job, but you will meet them every week: an auditor asks for evidence, a policy says logs are kept for a year, an incident has a 24-hour reporting deadline. Frameworks are organised lists of good practice; regulations are laws with deadlines and fines. In the EU, NIS2, DORA and GDPR are a large part of why companies are hiring security people right now.

> [!abstract] What you will be able to do after this note
> - Describe NIST CSF 2.0, CIS Controls v8.1 and ISO/IEC 27001 and when each is used
> - Name the six CSF functions and map an everyday task to one
> - Explain who NIS2 and DORA apply to and their incident reporting deadlines
> - Know GDPR's 72-hour breach notification rule and when individuals must be told
> - Know what the Cyber Resilience Act requires from companies that make software
> - Explain how a sysadmin produces audit evidence

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 5.1 Security governance (policies, standards, regulations); 5.4 Compliance; 5.5 Audits and assessments |
> | **ISC2 Certified in Cybersecurity (CC)** | Domain 1: Governance elements, standards, regulations |

---

## 1. Frameworks: Organised Good Practice

> [!model] Mental model: a framework is a checklist with a structure, a regulation is a checklist with a deadline
> A framework tells you what a good security programme contains, so nothing obvious is missed. A regulation tells you what you must do by law, and what happens if you don't. Companies pick a framework to organise their work, then show regulators and auditors how it meets the laws that apply to them.

| Framework | From | What it is | Where you meet it |
| :--- | :--- | :--- | :--- |
| **NIST CSF 2.0** (2024) | US NIST, used worldwide | Six functions and outcomes, not specific controls | Strategy, board reporting, maturity assessments |
| **CIS Controls v8.1** (2024) | Center for Internet Security | 18 prioritised controls, split into Implementation Groups | Practical "where do we start" for IT teams |
| **ISO/IEC 27001:2022** | ISO | A certifiable management system (ISMS) with 93 reference controls in Annex A | Certificates customers ask for; audits |
| **CIS Benchmarks** | CIS | Hardening settings for one product (Ubuntu, RHEL, Windows, nginx) | Server hardening, OpenSCAP scans |

### NIST CSF 2.0: six functions

| Function | Question | Sysadmin example |
| :--- | :--- | :--- |
| **Govern** (new in 2.0) | Who decides, what is the strategy and the risk appetite? | Following the written patch policy |
| **Identify** | What do we have and what are the risks? | Keeping the asset inventory current |
| **Protect** | How do we prevent harm? | MFA, hardening, backups, least privilege |
| **Detect** | How do we notice? | Central logs, alerts, EDR |
| **Respond** | What do we do during an incident? | Isolating a host, following a runbook |
| **Recover** | How do we get back to normal? | Restoring from backup, lessons learned |

### CIS Controls: where to start

The 18 controls start with the basics most breaches exploit: (1) inventory of enterprise assets, (2) inventory of software, (3) data protection, (4) secure configuration, (5) account management, (6) access control management, and continue with vulnerability management, audit logs, email and browser protections, malware defences, data recovery, and more. **Implementation Group 1 (IG1)** is the set of safeguards called "essential cyber hygiene": the minimum every organisation should have. For a small company, IG1 is a realistic first target.

### ISO/IEC 27001

ISO 27001 certifies a **management system**: that the company assesses risks, chooses controls, documents them, measures them and improves. Annex A's 93 controls are grouped into organisational, people, physical and technological themes. Certification audits happen every year (surveillance) with a full recertification every three years. For you, it means change records, access reviews and evidence requests.

---

## 2. EU Regulations That Create Security Work

| Law | Applies to | What it demands | Reporting deadlines |
| :--- | :--- | :--- | :--- |
| **NIS2** (Directive 2022/2555, national laws from October 2024) | Medium and large organisations in 18 sectors: energy, transport, banking, health, water, digital infrastructure, cloud and managed IT services, public administration, manufacturing, food, postal and more | Risk management measures (incident handling, business continuity, supply chain security, MFA, encryption, vulnerability handling, training), management accountability | Early warning within **24 hours**, incident notification within **72 hours**, final report within **one month** |
| **DORA** (Regulation 2022/2554, applies from 17 January 2025) | Banks, insurers, investment firms, payment providers, crypto providers, and their critical ICT suppliers | ICT risk management, incident classification and reporting, resilience testing (threat-led penetration tests for large firms), third-party risk | Initial notification within **4 hours** of classifying a major incident (at most 24 hours after detection), intermediate report within **72 hours**, final report within **one month** |
| **GDPR** (Regulation 2016/679) | Anyone processing personal data of people in the EU | Security appropriate to the risk (Article 32); breach records | Supervisory authority within **72 hours** of becoming aware of a personal data breach (Article 33); the people affected **without undue delay** if the risk to them is high (Article 34) |
| **Cyber Resilience Act** (Regulation 2024/2847) | Makers of products with digital elements sold in the EU (software and connected hardware) | Secure by design, security updates for the support period, a vulnerability handling process, SBOMs | Actively exploited vulnerabilities and severe incidents reported to ENISA and the national CSIRT: early warning within **24 hours** (from 11 September 2026); full obligations from 11 December 2027 |
| **EU AI Act** (Regulation 2024/1689) | Providers and users of AI systems | Risk-based duties; see [[Securing AI Agents, Keys & Models]] | Serious incidents with high-risk AI |

NIS2 fines reach at least **€10 million or 2% of worldwide turnover** for essential entities and **€7 million or 1.4%** for important ones, and managers can be held personally responsible. That is why boards fund security teams.

Each country runs NIS2 through its own law and authority, with a national CSIRT that receives reports: for example **CERT Polska** and the sector CSIRTs in Poland, **NÚKIB** in Czechia, and **DNSC** in Romania. Check the current national law for the country you work in: the details (which sectors, which size thresholds, the reporting portal) differ.

> [!warning] Clocks start at awareness
> The 24- and 72-hour clocks start when the organisation becomes aware of a significant incident, and that often means when a SOC analyst raises it. Accurate timestamps in your tickets and notes are legal evidence. Escalate promptly; deciding whether it is reportable is the job of the incident manager, legal and the data protection officer.

---

## 3. Audits and Evidence

An auditor asks "show me that this control works", and a sysadmin produces the evidence:

| Control | Evidence an auditor accepts |
| :--- | :--- |
| Patching within the policy window | Patch reports with dates, exceptions with an approved owner |
| Access reviews | The list of admin accounts, who reviewed it, when, and what was removed |
| MFA for remote access | Conditional access policy export, sign-in logs |
| Backups and restore tests | Backup job history, a documented restore test with the date and result |
| Logging and retention | SIEM sources, retention settings, a sample of log searches |
| Change management | Tickets linked to changes, approvals, Git history |

Good habits that make audits easy: everything in tickets or Git, configuration as code, automated reports instead of screenshots, and dated restore tests.

**Practice:**

- [ ] Take your homelab and list which CIS Controls IG1 safeguards you already meet for asset inventory, secure configuration, account management and data recovery, and which you don't
- [ ] For one fictional incident (ransomware on a file server holding customer data at a hospital), write the reporting timeline: which laws apply, to whom, and the deadline for each report
- [ ] Map five of your weekly sysadmin tasks to the six NIST CSF 2.0 functions

---

## 4. What You Will Stumble Upon at Work

- **Policies, standards and procedures**: a policy says *what* and *why* ("all remote access uses MFA"), a standard says *which* ("FIDO2 keys for admins"), a procedure says *how* (the step-by-step runbook).
- **"Is this in scope for NIS2?"**: the answer depends on sector, size and the national law. Ask the compliance team; don't guess.
- **Supplier questionnaires**: customers send long security questionnaires; answers come from your controls and evidence.
- **Compliance is not security**: a company can pass an audit and still be breached. Frameworks are the floor, not the ceiling.
- **Data protection officer (DPO)**: the person to involve as soon as personal data might be affected.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a framework and a regulation?
> A framework is organised good practice a company chooses to follow. A regulation is a law with obligations, deadlines and penalties.

> [!question]- 2. Name the six NIST CSF 2.0 functions.
> Govern, Identify, Protect, Detect, Respond, Recover.

> [!question]- 3. What is CIS Controls Implementation Group 1?
> The set of safeguards described as essential cyber hygiene: the minimum every organisation should implement first.

> [!question]- 4. What does ISO/IEC 27001 certify?
> An information security management system: that risks are assessed and controls chosen, documented, measured and improved.

> [!question]- 5. What are the NIS2 incident reporting deadlines?
> Early warning within 24 hours, incident notification within 72 hours, final report within one month.

> [!question]- 6. Who does DORA apply to, and what is its first reporting deadline?
> Financial entities such as banks, insurers, investment and payment firms, and their critical ICT suppliers. Initial notification within 4 hours of classifying a major incident, and no later than 24 hours after detection.

> [!question]- 7. When must a personal data breach be reported under GDPR?
> To the supervisory authority within 72 hours of becoming aware, and to the affected people without undue delay if the risk to them is high.

> [!question]- 8. What does the Cyber Resilience Act require from software makers?
> Secure-by-design products, security updates through the support period, vulnerability handling, SBOMs, and reporting of actively exploited vulnerabilities within 24 hours.

> [!question]- 9. Why do accurate timestamps in SOC tickets matter legally?
> Reporting deadlines start when the organisation becomes aware of an incident. Tickets are the evidence of when that was.

> [!question]- 10. What is the difference between a policy, a standard and a procedure?
> Policy: what and why. Standard: which specific requirement or technology. Procedure: step-by-step how.

> [!question]- 11. Give two pieces of evidence for "backups work".
> Backup job history and a dated, documented restore test with its result.

---

## Quick Cheat Sheet

| Name | Remember |
| :--- | :--- |
| NIST CSF 2.0 | Govern, Identify, Protect, Detect, Respond, Recover |
| CIS Controls v8.1 | 18 prioritised controls; IG1 = essential hygiene |
| ISO/IEC 27001:2022 | certifiable ISMS, 93 Annex A controls |
| NIS2 | 18 sectors, medium and large orgs; 24 h / 72 h / 1 month |
| DORA | financial sector; 4 h (max 24 h from detection) / 72 h / 1 month |
| GDPR | authority within 72 h; individuals without undue delay if high risk |
| Cyber Resilience Act | products with software; exploited vulns reported within 24 h from Sept 2026 |
| Audit evidence | tickets, Git, automated reports, dated restore tests |

---

## Connections

- **Parent:** [[S01 - Security Foundations]]
- **Related:** [[CIS Baselines & OpenSCAP]], [[Incident Response & Runbooks]], [[Backups]], [[Patch Management]], [[Securing AI Agents, Keys & Models]]
