---
title: "S01 - Security Foundations"
parent: "[[Security Roadmap]]"
order: 201
status: core-concept
track: security
requires:
  - "[[18 - Security Hardening]]"
  - "[[13 - Networking]]"
tags: [security, roadmap]
category: Security Roadmap
verified: 2026-12-18
difficulty: medium
outcome: "Talk about security in the terms teams use: risk, controls, ATT&CK techniques, zero trust, frameworks and EU reporting duties, and know the legal limits of security work."
---

# S01 - Security Foundations

**Parent:** [[Security Roadmap]] | **Previous:** [[Security Roadmap]] | **Next:** [[S02 - Windows Endpoint & Server Security]]

> [!info] Core Spine Node (Security track)
> How attacks work and how defence is organised, so every later spine has a frame. You come in knowing Linux, networking and hardening; this spine adds the language and the models security teams use every day.

> [!abstract] Spine node
> Five notes with labs on your own machine: find what a host exposes and threat-model it with STRIDE, query the official MITRE ATT&CK data with `jq` and map an intrusion in `auth.log` to techniques, and watch a phishing proxy relay a one-time code but fail against a passkey. The last two notes cover the frameworks and EU laws behind security jobs, how security teams and SOCs work, and the legal limits of testing.

## Before you start

Builds on (learn these first):

- [[18 - Security Hardening]]
- [[13 - Networking]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Authentication Logs]]
- [[Incident Response & Runbooks]]
- [[CIS Baselines & OpenSCAP]]
- [[Sudoers & PAM]]
- [[SSH & Tunneling]]
- [[Firewall & Packet Filtering]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Confidentiality, integrity, availability, assets, threats, vulnerabilities, risk scoring and treatment, control types, attack surface with `ss`, STRIDE threat modelling | [[CIA, Risk & Threat Modelling]] |
| The attack lifecycle, the Cyber Kill Chain, the 15 ATT&CK tactics, TTPs, ATT&CK data with `jq`, mapping log lines to techniques, the Pyramid of Pain, D3FEND and coverage | [[Attack Lifecycle & MITRE ATT&CK]] |
| Zero trust principles, ZTNA, segmentation, conditional access, MFA methods ranked, a code-relay vs passkey lab, attacks on MFA, FIDO2 keys for SSH | [[Zero Trust & Phishing-Resistant MFA]] |
| NIST CSF 2.0, CIS Controls v8.1, ISO/IEC 27001, NIS2, DORA, GDPR breach notification, the Cyber Resilience Act, audit evidence | [[Security Frameworks & EU Regulations]] |
| Blue, red and purple teams, SOC tiers and metrics, MSSP and MDR, authorisation and rules of engagement, coordinated vulnerability disclosure, ethics | [[Security Teams, SOC Roles & Ethics]] |

## Using AI here

Where it helps:

- Explaining an ATT&CK technique or a regulation article in plain words, then checking it against the source
- Drafting a first STRIDE table or risk register for you to correct
- Turning your notes into flashcards

Keep it safe:

- AI is often wrong about technique IDs, deadlines and legal details, which change: check ATT&CK data and the official legal text
- Never paste real company risk registers, incidents or personal data into an unapproved AI tool

## Certifications

- CompTIA Security+ (SY0-701): domains 1 (general security concepts) and 5 (security program management)
- ISC2 Certified in Cybersecurity (CC): domains 1 to 3

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[CIA, Risk & Threat Modelling]]: Explain confidentiality, integrity and availability with a real example of each being broken
1. [[Attack Lifecycle & MITRE ATT&CK]]: Describe an attack as a sequence of stages, and name the 15 ATT&CK Enterprise tactics
1. [[Zero Trust & Phishing-Resistant MFA]]: State the zero trust principles and what they change compared with a trusted internal network
1. [[Security Frameworks & EU Regulations]]: Describe NIST CSF 2.0, CIS Controls v8.1 and ISO/IEC 27001 and when each is used
1. [[Security Teams, SOC Roles & Ethics]]: Describe blue, red and purple teams and the main defensive roles

## Capstone task

> [!example] Scenario
> You are the first security-minded admin at a 50-person company that runs a web shop, a file server and remote access for staff. The owner asks: what are our biggest risks, would we notice an attack, and what does the law expect from us? Answer using your homelab as the company.

- [ ] An asset list and an attack-surface list from `ss -tlnp` on every homelab host, with an owner and reason for each listening port
- [ ] A STRIDE table for the most exposed service, with a control for each row
- [ ] A risk register of at least eight risks, scored likelihood × impact, each with a treatment and an owner
- [ ] An ATT&CK mapping of one simulated intrusion against your lab (from your own logs), with current technique IDs checked in the data
- [ ] An MFA plan: which accounts get FIDO2 or passkeys first, what happens to SMS, break-glass accounts, and how recovery works
- [ ] SSH on your lab uses keys only, ideally a FIDO2 key (`ed25519-sk`)
- [ ] A one-page map of your controls to the six NIST CSF 2.0 functions, with gaps marked
- [ ] An incident reporting sheet: which of NIS2, DORA and GDPR would apply to this company, and the deadlines
- [ ] Rules of engagement for the scans you will run in later spines

Done when someone else can read your pack and say which three risks you would fix first and why, and when every technique ID and deadline in it matches the current source.
