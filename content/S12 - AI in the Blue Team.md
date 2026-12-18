---
title: "S12 - AI in the Blue Team"
parent: "[[Security Roadmap]]"
order: 212
status: core-concept
track: security
planned: true
requires:
  - "[[S11 - AI-Enabled Attacks]]"
  - "[[S05 - SIEM & Detection Engineering]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S12 - AI in the Blue Team

**Parent:** [[Security Roadmap]] | **Previous:** [[S11 - AI-Enabled Attacks]] | **Next:** [[S13 - Offensive Basics for Defenders]]

> [!info] Planned spine
> Use AI to work faster in the SOC without trusting it blindly or leaking data into it.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[S11 - AI-Enabled Attacks]]
- [[S05 - SIEM & Detection Engineering]]

Already in your notes:

- [[AI-Assisted Administration]]
- [[Calling an LLM API from a Script]]

## What this spine will cover

- Where AI helps: alert triage summaries, query and rule drafting, log explanation, report drafts
- Failure modes: invented facts, missed context, overconfidence, and attackers writing logs aimed at your AI
- Checking every AI claim against the raw evidence; keeping a human decision for every action
- Data protection: what may go into a prompt, local models vs cloud services, GDPR and the EU AI Act
- Securing AI agents in the SOC: read-only first, scoped tools, approval and audit logs
- Machine-learning anomaly detection: what it finds, its false positives, and its limits
- Lab: a local model triages Wazuh alerts; you grade it against ground truth

## Certifications

- No dedicated exam yet; ISC2 and CompTIA are adding AI topics

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
