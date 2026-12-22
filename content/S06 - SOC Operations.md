---
title: "S06 - SOC Operations"
parent: "[[Security Roadmap]]"
order: 206
status: core-concept
track: security
requires:
  - "[[S05 - SIEM & Detection Engineering]]"
tags: [security, roadmap, soc, triage, phishing, soar]
category: Security Roadmap
verified: 2026-12-22
difficulty: medium
outcome: "Work an L1/L2 SOC shift: triage an alert to a verdict with evidence, enrich it with asset, user and threat-intelligence context, analyse a reported phish, automate the repetitive steps with a playbook, write a case others can act on, and read the metrics that show where the shift's time goes."
---

# S06 - SOC Operations

**Parent:** [[Security Roadmap]] | **Previous:** [[S05 - SIEM & Detection Engineering]] | **Next:** [[S07 - Endpoint Detection & Threat Hunting]]

> [!info] Core Spine Node (Security track)
> The entry-level security job: a SOC analyst watches the alert queue, decides which alerts are real, collects the evidence and either closes them or hands them on. S05 built the alerts; this spine is about working them, quickly and accurately, shift after shift.

> [!abstract] Spine node
> Four notes around one lab. `lab/soc/` works on the S05 SIEM lab's real attack recordings. You triage a lateral-movement alert to a verdict: a Finance user's account logged on from another workstation, installed a service called "Updater", and PowerShell ran as SYSTEM and called a command-and-control server, whose address you decode from two layers of Base64. Enrichment then shows the same server was contacted by a second host a month earlier. You analyse three emails (a real one, a lookalike phish that passes SPF and DKIM, and a spoof that DMARC rejects), run a playbook that turns four risk alerts into cases, and find out from a month of case data why the night shift is slow. You need the S05 lab, Python and about 3 GB of free memory.

## Before you start

Builds on (learn these first):

- [[S05 - SIEM & Detection Engineering]]

Already in your notes:

- [[Incident Response & Runbooks]]
- [[Incident Command & On-Call]]
- [[Blameless Postmortems]]
- [[MTA Basics]]: SMTP, MX, SPF and DKIM from the mail server's side

From earlier in this track, used throughout the lab: [[Windows Security Event Logs]], [[PowerShell & Sysmon Logging]] and [[AI-Powered Phishing & Account Takeover]].

## What this spine covers

| Topic | Where |
| :--- | :--- |
| The SOC and its tiers, verdicts (true, benign true and false positive), the first ten minutes, pivoting from an alert, building a timeline, decoding PowerShell, clocks that disagree, when to escalate | [[Alert Triage & Investigation]] |
| Asset and user context, threat-intelligence lists with confidence, TLP and expiry, sightings, the Pyramid of Pain, ATT&CK lookups, VirusTotal, MISP and OpenCTI, defanging and safe handling | [[Enrichment & Threat Intelligence]] |
| Reading headers, SPF, DKIM and DMARC alignment, lookalike domains, links whose text lies, HTML smuggling and other attachments, sandboxes, responding to a phishing campaign | [[Phishing Analysis]] |
| SOAR playbooks and what never to automate, cases that others can act on, escalation, shift handover, MTTD, MTTA, MTTC and MTTR, false-positive budgets, ITIL and burnout | [[SOAR, Cases & Shift Work]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar event ID, command line or obfuscated script, and drafting the case summary from your notes
- Turning a question ("which hosts talked to this IP?") into a SIEM query you then check
- Comparing a reported email's wording with known phishing patterns

Keep it safe:

- Alerts, emails and case notes hold names, addresses and internal details: use only the AI tools your company has approved for them
- Never paste a suspicious attachment or URL into a public AI tool or public sandbox without permission; it may contain company data or alert the attacker
- AI summaries miss and invent details; the verdict rests on the raw events you looked at, and a person decides containment. See [[S12 - AI in the Blue Team]]

## Certifications

- Blue Team Level 1 (SOC, phishing and SIEM domains)
- CompTIA CySA+ (CS0-003)
- Microsoft SC-200

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Alert Triage & Investigation]]: Take an alert from the queue to a verdict backed by evidence
1. [[Enrichment & Threat Intelligence]]: Add what the logs do not say: who, what the asset is, and whether anyone has seen this before
1. [[Phishing Analysis]]: Decide whether a reported email is malicious and what to do about everyone who received it
1. [[SOAR, Cases & Shift Work]]: Automate the repetitive steps, write cases others can act on, and measure the shift

## Capstone task

> [!example] Scenario
> You join a small SOC for a company of 300 people. On your first week, the lead gives you the alert queue from the S05 lab, three reported emails and last month's case export, and asks for your assessment of all three.

- [ ] Every risk alert from `risk.py` triaged to a verdict, each with the evidence that decided it (event IDs, times, fields) and the questions you could not answer
- [ ] One full investigation written up: timeline, decoded payloads, indicators (defanged), affected hosts and accounts, scope beyond the first host, recommended containment
- [ ] `enrich.py` extended with one more context source of your choice (for example a CSV of VPN logins or a list of approved admin tools) and used in the write-up
- [ ] A fourth sample email you craft with `mkmail.py` that passes DMARC but is still malicious, with your analysis of how you would catch it
- [ ] The playbook gap fixed: credential-access alerts propose the right human decisions (whose credentials to treat as stolen, which resets), with the before and after case files
- [ ] A one-page report on the case export: the two changes that would most cut workload or response time, with the numbers that justify them
- [ ] A shift handover note for the next analyst covering everything still open

Done when another analyst can read your cases and handover, make the containment decisions without asking you a question, and reproduce every number in your report.
