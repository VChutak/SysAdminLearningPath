---
title: "S10 - Incident Response & Forensics"
parent: "[[Security Roadmap]]"
order: 210
status: core-concept
track: security
requires:
  - "[[S06 - SOC Operations]]"
  - "[[15 - Troubleshooting]]"
tags: [security, roadmap, incident-response, forensics, timeline, backups, ransomware]
category: Security Roadmap
verified: 2026-12-23
difficulty: hard
outcome: "Take an incident from first alert to a clean, documented recovery: respond without destroying evidence, triage a live host and preserve it with a hashed collection, build one timeline from off-host logs and filesystem metadata (catching timestomping), then contain, eradicate and recover from append-only backups the attacker could not delete, meeting the reporting clocks."
---

# S10 - Incident Response & Forensics

**Parent:** [[Security Roadmap]] | **Previous:** [[S09 - Web & Cloud Security]] | **Next:** [[S11 - AI-Enabled Attacks]]

> [!info] Core Spine Node (Security track)
> When prevention fails, someone has to run the response: stop the damage, find out what happened, prove it, and get clean service back without destroying the evidence or re-infecting the host. This is one of the clearest ways a sysadmin becomes a security engineer, because so much of it is systems work done carefully and under pressure: logs, timestamps, backups and restores.

> [!abstract] Spine node
> Four notes around one lab. `lab/ir/` is a small office: a file server (files01) that forwards its logs to a central log host, backs up each night to an append-only backup server, and reaches the internet only through a proxy. A fixture puts files01 into the state it would be in the morning after an overnight break-in — a reused password used over the VPN, a backdoor SSH key and a timestomped cron job, the finance and HR data wiped with ransom notes left. You respond: a read-only live-response sweep, a hashed evidence collection with UAC, one timeline built from the off-host logs and the filesystem's own change-times (which unmasks the timestomp), then containment, eradication, and recovery from the backups the attacker tried and failed to delete. Nothing in the lab is an attack tool: the fixture only stages the aftermath, and every lesson is in the response. You need Docker, Python 3 and about 2 GB of disk.

## Before you start

Builds on (learn these first):

- [[S06 - SOC Operations]]
- [[15 - Troubleshooting]]

Already in your notes:

- [[Incident Response & Runbooks]]: the operations side of handling an incident
- [[Centralized Logging]] and [[System Logging]]: forwarding logs off the host, which this spine turns into evidence
- [[Backups]], [[Snapshots & Restore Testing]] and [[Disaster Recovery]]: the recovery half
- [[Incident Command & On-Call]]: who runs the response

From earlier in this track: [[S07 - Endpoint Detection & Threat Hunting]] for finding footholds on a live host, and [[S09 - Web & Cloud Security]], whose cloud breach ended where this spine's methods begin.

## What this spine covers

| Topic | Where |
| :--- | :--- |
| The IR lifecycle (NIST 800-61r3 / CSF 2.0), first response without destroying evidence, order of volatility, chain of custody, who to call and the legal clock | [[Incident Response Lifecycle & First Response]] |
| Live response vs dead-box forensics, the triage sweep, finding persistence, collecting everything at once with UAC, what memory forensics adds | [[Live Response & Evidence Collection]] |
| MACB timestamps and timestomping, building a super-timeline from logs and filesystem metadata, why off-host logs make the case, reading the proxy log | [[Forensic Timelines & Artefacts]] |
| Containment, eradication (and when to rebuild), 3-2-1 and immutable/append-only backups, recovering safely, ransomware response and reporting deadlines | [[Containment, Eradication & Recovery]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar artefact, log line or persistence technique in plain words
- Drafting the incident timeline and the management summary from the facts you give it
- Suggesting where else to look (other persistence locations, related log sources), which you then check

Keep it safe:

- Evidence is sensitive: it contains credentials, personal data and a map of your weaknesses. Never paste it into a public AI tool; use only approved tooling and remove identifiers
- AI will confidently invent attribution ("this is APT-X") and misread timestamps. Attribution is rarely your job and almost never certain; stick to what the evidence shows
- During a live incident, do not let an AI suggestion have you run a destructive or evidence-changing command. Decide, record, then act. See [[S12 - AI in the Blue Team]]

## Certifications

- CompTIA Security+ (SY0-701) and CompTIA CySA+ (CS0-003): both cover the IR lifecycle and forensics basics
- GIAC GCIH (incident handling) or GCFA (forensic analysis), and Blue Team Level 1, later

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Incident Response Lifecycle & First Response]]: The frame, and the first hour that decides the rest
1. [[Live Response & Evidence Collection]]: Triage a live host and preserve it before it changes
1. [[Forensic Timelines & Artefacts]]: Put the fragments in order and unmask what was hidden
1. [[Containment, Eradication & Recovery]]: End the incident and recover from backups that survived it

## Capstone task

> [!example] Scenario
> You arrive on Monday to a file server with ransom notes in the finance share and a worried manager. You are the only responder until help arrives. Use `lab/ir/` from a fresh `./up.sh && ./seed.sh`.

- [ ] A first-response decision written down: isolate or power off, and what you will not do, with the evidence each choice protects
- [ ] A triage summary from `triage.sh`: the entry point, the privilege escalation, and every persistence foothold, each with the evidence
- [ ] A hashed evidence collection from `collect.sh`, with a chain-of-custody note (host, time, tool, hash, who)
- [ ] One timeline from `timeline.py` that tells the story start to finish, including the timestomped file and how you knew it was timestomped
- [ ] An eradication checklist in order, and a reasoned decision to clean in place or rebuild
- [ ] A verified recovery from `restore.sh`: proof the backups survived, the snapshot you trust and why, and the share restored to staging and checked
- [ ] A one-page incident report: timeline, scope (what was accessed or taken), root cause, actions taken, the reporting deadlines that apply, and the one control that would most likely have prevented it

Done when someone else could read your report, understand exactly what happened and what you did, and re-run every step from your notes.
