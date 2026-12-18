---
title: "S11 - AI-Enabled Attacks"
parent: "[[Security Roadmap]]"
order: 211
status: core-concept
difficulty: medium
track: security
requires:
  - "[[S01 - Security Foundations]]"
tags: [security, roadmap, ai]
category: Security Roadmap
verified: 2026-12-18
outcome: "Recognise how attackers use AI, defend the processes it targets with controls a model cannot fake, and secure the AI systems your company runs."
---

# S11 - AI-Enabled Attacks

**Parent:** [[Security Roadmap]] | **Previous:** [[S10 - Incident Response & Forensics]] | **Next:** [[S12 - AI in the Blue Team]]

> [!info] Core Spine Node (Security track)
> How attackers use AI, and how AI systems themselves are attacked. The theme of every note: AI changes how convincing and how fast an attack is, not what it needs. Defend the step it needs (a click, a reset, an exposed service, a permission) with a control that does not depend on spotting the fake.

> [!abstract] Spine node
> Five notes, each with a lab that runs on your own machine and touches nothing outside it: analyse a phishing email's headers, write a helpdesk identity-proofing procedure, find an automated probe in a web log, watch a toy AI agent leak a secret through prompt injection and then block it, and find a "deleted" API key in Git history and a model file that runs code when loaded.

## Before you start

Builds on (learn these first):

- [[S01 - Security Foundations]]

Already in your notes (each of these links back here under *Where this leads*):

- [[MTA Basics]]
- [[DNS & Name Resolution]]
- [[Reading & Filtering Logs]]
- [[Authentication Logs]]
- [[Patch Management]]
- [[AI-Assisted Administration]]
- [[Calling an LLM API from a Script]]
- [[D13 - Secrets and Supply-Chain Security]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| What AI changes in phishing, SPF, DKIM and DMARC, From vs Reply-To vs Return-Path, reading link domains, adversary-in-the-middle kits that steal sessions, phishing-resistant MFA, L1 phishing triage | [[AI-Powered Phishing & Account Takeover]] |
| Voice cloning and video deepfakes, helpdesk impersonation, executive payment fraud, callback verification, dual approval, helpdesk identity proofing, pressure patterns | [[Deepfakes & Voice-Cloning Fraud]] |
| Faster reconnaissance and exploitation, spotting automated probes in access logs, CISA KEV and EPSS, attack surface management, behaviour-based detections | [[AI-Accelerated Reconnaissance & Exploitation]] |
| Direct and indirect prompt injection, a toy agent lab, tool allow-lists and human approval, OWASP Top 10 for LLM Applications 2025, MITRE ATLAS | [[Prompt Injection & Attacks on AI Applications]] |
| Leaked AI API keys and Git history, gitleaks, pickle model files that run code, safetensors, least privilege for agents and MCP servers, shadow AI, EU AI Act | [[Securing AI Agents, Keys & Models]] |

## Using AI here

Where it helps:

- Explaining a suspicious email's headers or an unfamiliar log line
- Drafting awareness material, procedures and policy text for review
- Summarising new attack reports from AI providers and security vendors

Keep it safe:

- Never paste a real phishing email with customer data, or real keys and logs, into a public AI tool; redact first or use an approved one
- An AI verdict on "is this phishing?" is a hint; the headers and links are the evidence
- Everything here is for defence and for your own lab; testing other people's systems needs written permission

## Certifications

- CompTIA Security+ (SY0-701): social engineering, email security, vulnerability management, application attacks
- CompTIA CySA+ (CS0-003): phishing analysis, log analysis, vulnerability prioritisation
- AI security topics are being added to most security exams; OWASP and MITRE ATLAS are the common references

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[AI-Powered Phishing & Account Takeover]]: Explain what AI changes in phishing, and what it does not change
1. [[Deepfakes & Voice-Cloning Fraud]]: Describe the two main deepfake attacks on companies: helpdesk impersonation and executive payment fraud
1. [[AI-Accelerated Reconnaissance & Exploitation]]: Describe how AI speeds up each early attack stage: reconnaissance, weaponisation, exploitation
1. [[Prompt Injection & Attacks on AI Applications]]: Explain direct and indirect prompt injection, and why the model cannot reliably tell instructions from data
1. [[Securing AI Agents, Keys & Models]]: Show why deleting a secret in a later commit does not remove it, and find it with `gitleaks`

## Capstone task

> [!example] Scenario
> A 300-person company has just rolled out an AI assistant connected to email and the ticket system. Last month the helpdesk reset an MFA device for a caller who "lost their phone", and an API key for the assistant was found in a public repository. Management asks you for a short AI threat assessment and a list of fixes they can approve.

- [ ] A phishing triage of one real spam message (from your own mailbox): headers, link domains, verdict, and what you would block
- [ ] The DMARC policy of the company's domain (use one you own or a public one) and a recommendation to reach `p=reject`
- [ ] A helpdesk procedure for password and MFA resets that never relies on voice, video or public information
- [ ] A payment and bank-detail-change procedure with callback and dual approval
- [ ] An access-log analysis that separates an automated probe from normal traffic, and a detection rule for it
- [ ] A patch priority list for five real CVEs using KEV, EPSS and exposure, with reasons
- [ ] A review of the AI assistant's design: its account, its tools per task, what needs approval, what is logged, and which OWASP LLM risks apply
- [ ] The leaked-key response: revoke, rotate, check usage, clean history, and a gitleaks hook in CI
- [ ] A one-page AI use policy with an approved tool and data categories

Done when someone who has never seen your work can read the assessment and pick the three fixes that matter most, and when every control in it would still work if the attacker's email, voice or exploit were perfect.
