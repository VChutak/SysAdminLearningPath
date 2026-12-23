---
title: "Security Roadmap"
parent: "[[Linux Roadmap]]"
status: index
track: security
tags: [security, roadmap, index]
category: Security Roadmap
verified: 2026-12-18
---


> [!info] The third track
> Cybersecurity, from the defender's side first: the jobs most people enter through are SOC analyst and security-minded sysadmin roles. Like DevOps, it builds on the [[Linux Roadmap]]: you defend systems you understand. Planned spines are outlines; [[S01 - Security Foundations]], [[S02 - Windows Endpoint & Server Security]], [[S03 - Active Directory & Entra ID]], [[S04 - Network Security Monitoring]], [[S05 - SIEM & Detection Engineering]], [[S06 - SOC Operations]], [[S07 - Endpoint Detection & Threat Hunting]], [[S08 - Vulnerability Management]], [[S09 - Web & Cloud Security]], [[S10 - Incident Response & Forensics]], [[S11 - AI-Enabled Attacks]] and [[S12 - AI in the Blue Team]] are written.

## How this track works

- **Linux core first.** Networking, logs, troubleshooting and hardening are where defence starts. Pick this track under *After Linux* in the study plan settings, or switch your daily plan to it in Settings.
- **Planned spines** stay out of your plan and statistics until they are written.
- **Ready when**: a spine counts as ready when 80% of the notes in each spine it builds on are marked Learned.
- **A lab you own.** Every attack technique here is practised only on machines you own or are allowed in writing to test.

## The spines and what they build on

| Security spine | Builds on |
|---|---|
| [[S01 - Security Foundations]] | [[18 - Security Hardening]], [[13 - Networking]] |
| [[S02 - Windows Endpoint & Server Security]] | [[S01 - Security Foundations]] |
| [[S03 - Active Directory & Entra ID]] | [[S02 - Windows Endpoint & Server Security]] |
| [[S04 - Network Security Monitoring]] | [[13 - Networking]], [[15 - Troubleshooting]] |
| [[S05 - SIEM & Detection Engineering]] | [[S04 - Network Security Monitoring]], [[14 - Logs Management]] |
| [[S06 - SOC Operations]] | [[S05 - SIEM & Detection Engineering]] |
| [[S07 - Endpoint Detection & Threat Hunting]] | [[S06 - SOC Operations]], [[07 - Process Management]] |
| [[S08 - Vulnerability Management]] | [[S01 - Security Foundations]], [[10 - Package Management]] |
| [[S09 - Web & Cloud Security]] | [[S08 - Vulnerability Management]], [[22 - Cloud & Virtualization]] |
| [[S10 - Incident Response & Forensics]] | [[S06 - SOC Operations]], [[15 - Troubleshooting]] |
| [[S11 - AI-Enabled Attacks]] | [[S01 - Security Foundations]] |
| [[S12 - AI in the Blue Team]] | [[S11 - AI-Enabled Attacks]], [[S05 - SIEM & Detection Engineering]] |
| [[S13 - Offensive Basics for Defenders]] | [[S07 - Endpoint Detection & Threat Hunting]], [[S03 - Active Directory & Entra ID]] |

## Stages

1. **Foundations**: how attacks and defence work, and vulnerability management.
2. **Windows and identity**: Windows endpoints and servers, Active Directory and Entra ID.
3. **Detect**: network monitoring, SIEM and detection engineering, SOC work, endpoint hunting.
4. **Respond and attack**: web and cloud security, incident response and forensics, offensive basics for defenders.
5. **AI**: how attackers use AI and attack AI systems, and how defenders use it safely.

## Modern practices

- **Identity is the perimeter.** Zero trust, phishing-resistant MFA (FIDO2 security keys and passkeys), least privilege and short-lived credentials.
- **Assume breach.** Detection and response matter as much as prevention; measure how fast you notice and recover.
- **Detection as code.** Sigma rules in Git, tested against sample events, reviewed like software, mapped to MITRE ATT&CK.
- **Prioritise by real risk.** Exploited-in-the-wild (CISA KEV) and EPSS before raw CVSS scores; patch internet-facing systems in days, not months.
- **Logs you can trust.** Central, time-synchronised, tamper-resistant, kept as long as the rules require.
- **EU rules shape the work.** NIS2, DORA, GDPR and the EU AI Act set reporting deadlines and duties that SOC and IT teams carry out.

## AI across the track

1. **Attackers use AI.** Expect better-written phishing, voice and video deepfakes, faster exploitation and automated reconnaissance: [[S11 - AI-Enabled Attacks]].
2. **AI systems are attack surface.** Prompt injection, data poisoning and over-privileged agents are covered with the OWASP Top 10 for LLM Applications and MITRE ATLAS.
3. **Defenders use AI with checks.** AI drafts triage notes and queries; every claim is checked against raw evidence and a person makes the decision: [[S12 - AI in the Blue Team]].
4. **Nothing sensitive in prompts** that your organisation has not approved.
