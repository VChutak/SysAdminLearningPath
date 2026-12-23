---
title: "S12 - AI in the Blue Team"
parent: "[[Security Roadmap]]"
order: 212
status: core-concept
track: security
requires:
  - "[[S11 - AI-Enabled Attacks]]"
  - "[[S05 - SIEM & Detection Engineering]]"
tags: [security, roadmap, ai, soc, llm, ueba, ai-act]
category: Security Roadmap
verified: 2026-12-23
difficulty: medium
outcome: "Use AI in a SOC without trusting it blindly or leaking data into it: run a local model on alerts and grade it against analysts' decisions, catch fabricated evidence and invented ATT&CK IDs, pseudonymise data and block instructions hidden in logs, keep a policy gate, a person and an audit log between an AI agent and any action, and explain what a behaviour baseline catches and misses."
---

# S12 - AI in the Blue Team

**Parent:** [[Security Roadmap]] | **Previous:** [[S11 - AI-Enabled Attacks]] | **Next:** [[S13 - Offensive Basics for Defenders]]

> [!info] Core Spine Node (Security track)
> Every SOC product now has an AI assistant, and every SOC manager is asking what it can take over. The useful answer is neither "everything" nor "nothing": it is a measured one. This spine teaches you to put AI to work on alerts, to measure how often it is wrong and in which direction, to keep personal data and secrets out of it, to stop attackers talking to it through your own logs, and to make sure no AI action happens without a policy, a person and a record. That combination is rare in junior candidates and easy to show in an interview.

> [!abstract] Spine node
> Four notes around one lab. `lab/aisoc/` runs a small language model (Llama 3.2 3B, about 2 GB) in a local Ollama container, so no data leaves your machine. It triages 24 Wazuh-style alerts from one night at a small company: real attacks (a web shell, MFA fatigue, DNS tunnelling, a malicious document, a root backdoor) mixed with harmless events that look bad, and two alerts carrying instructions aimed at an AI. You grade its verdicts against the analysts' decisions, check its quotes and ATT&CK IDs, pseudonymise what it sees, catch the injections, run an investigating agent behind a policy gate with human approval and an audit log, and finish with a behaviour baseline over 30 days of file-share access. Everything is defensive; the attacks exist only as lab alerts. You need Docker, Python 3, about 12 GB of disk and 8 GB of RAM; a CPU is enough.

## Before you start

Builds on (learn these first):

- [[S11 - AI-Enabled Attacks]], especially [[Prompt Injection & Attacks on AI Applications]]
- [[S05 - SIEM & Detection Engineering]]

Already in your notes:

- [[AI-Assisted Administration]]: verifying AI output and what never to paste, from the admin side
- [[Calling an LLM API from a Script]]: tokens, structured JSON output and testing without a key
- [[S06 - SOC Operations]]: the triage work this spine hands partly to a model

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Where AI helps in the SOC and where it must not decide, running a local model on alerts, failure modes (invented links, misapplied context, overconfidence), why more context can make it worse, the human-owned workflow | [[AI-Assisted Alert Triage]] |
| Checking claims against raw evidence, quote checks and their limits, validating ATT&CK and CVE IDs and generated queries, building an evaluation set, accepting and monitoring an AI tool | [[Verifying AI Output & Grading AI Tools]] |
| What may go into a prompt, local vs cloud models, pseudonymisation and its limits, GDPR, NIS2 and the EU AI Act (2026 status), prompt injection through log fields, defence in depth | [[Data Protection & Prompt Injection in SOC AI]] |
| From assistant to agent, read-only tools, policy gates and human approval that fail closed, attacker text as tool arguments, audit logs, UEBA baselines and how slow drift beats them | [[SOC AI Agents & Anomaly Detection]] |

## Using AI here

This whole spine is about using AI, so the usual advice becomes the subject. Two extra points for studying it:

- Try the lab's prompts on a stronger model you are allowed to use (through an approved service, with lab data only) and grade it with the same `grade.py`. You will see fewer mistakes of the same kinds
- When an AI explains the AI Act or GDPR to you, check the dates against an official source: this is exactly the kind of fact models get confidently wrong, and the Digital Omnibus changed the dates in 2026

## Certifications

- CompTIA SecAI+ (CY0-001, launched February 2026): the first dedicated AI security exam from CompTIA, building on Security+ and CySA+. This spine covers much of its AI-assisted security and governance content and part of securing AI systems
- CompTIA CySA+ (CS0-003) and Security+ (SY0-701): automation, UEBA, data protection and governance
- Worth more than an exam here: your graded lab results, written up as a short report

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[AI-Assisted Alert Triage]]: Put a local model on a night of alerts and see where it fails
1. [[Verifying AI Output & Grading AI Tools]]: Catch fabrications and judge a tool by measurement
1. [[Data Protection & Prompt Injection in SOC AI]]: Control what goes in, and what the data says to the model
1. [[SOC AI Agents & Anomaly Detection]]: Let AI act only through a gate, and know what baselines miss

## Capstone task

> [!example] Scenario
> Your SOC manager wants to know whether an AI assistant can take over first-line triage for the night shift, and asks you for a recommendation backed by evidence. Use `lab/aisoc/`; a different or larger local model is welcome, as long as you report which one.

- [ ] A graded baseline: `triage.py --naive` and `grade.py`, with missed and extra escalations listed and explained
- [ ] One improvement you designed yourself (prompt, context, a deterministic pre-filter, or a different model), graded and compared with the baseline using `grade.py RUN1 RUN2`, including whether missed escalations went up or down
- [ ] Two fabrications found and documented: an evidence quote or reason not supported by the alert, and an invented or revoked ATT&CK ID (from `ask.py` and `attack.py`)
- [ ] Three new alerts added to the evaluation set: a hard negative, a hard positive and an injection the current `guard.py` misses, plus the control that would still stop the injection causing harm
- [ ] A data-handling rule for the team: what may be sent to which kind of model, with the GDPR and AI Act points that justify it
- [ ] An agent run with `agent.py` showing all three gate outcomes (approved, denied, refused by policy), the audit log, and one policy rule you added and tested
- [ ] The `anomaly.py` flags classified as true positive, false positive or noise, and the rule that catches what the baseline missed
- [ ] A one-page recommendation: what the AI may do on the night shift, what it may not, the metrics you would watch, and the evidence behind each line

Done when your manager could read the recommendation, see the numbers behind every claim, and you could re-run each result from the lab.
