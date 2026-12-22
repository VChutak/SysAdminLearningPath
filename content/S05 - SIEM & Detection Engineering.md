---
title: "S05 - SIEM & Detection Engineering"
parent: "[[Security Roadmap]]"
order: 205
status: core-concept
track: security
requires:
  - "[[S04 - Network Security Monitoring]]"
  - "[[14 - Logs Management]]"
tags: [security, roadmap, siem, detection, sigma]
category: Security Roadmap
verified: 2026-12-22
difficulty: hard
outcome: "Run a SIEM, get logs into it with consistent fields and time, write Sigma rules that catch real attacks, test and tune them as code, measure ATT&CK coverage and replace one-alert-per-event with risk-based alerting."
---

# S05 - SIEM & Detection Engineering

**Parent:** [[Security Roadmap]] | **Previous:** [[S04 - Network Security Monitoring]] | **Next:** [[S06 - SOC Operations]]

> [!info] Core Spine Node (Security track)
> Turn logs into alerts that fire on real attacks and stay quiet otherwise. A SIEM is only as good as its data and its rules: this spine builds both, and treats rules like software that is tested, reviewed and measured.

> [!abstract] Spine node
> Four notes around one lab. `lab/siem/` runs OpenSearch in Docker and loads 97,292 real Windows events recorded while attack tools ran in a small lab domain: Mimikatz, Dumpert and comsvcs dumping lsass, a DCSync, Rubeus, Empire stagers, PsExec-style lateral movement, scheduled-task and WMI persistence. You fix the pipeline bugs the data contains (mixed case, three clocks, unindexed fields), write ten Sigma rules that each catch their attack, test them offline in SQLite, tune a rule from 50% to 100% precision, map coverage to ATT&CK 20 and collapse 19 rule hits into 4 risk alerts. You need Docker, `jq`, Python and about 3 GB of free memory.

## Before you start

Builds on (learn these first):

- [[S04 - Network Security Monitoring]]
- [[14 - Logs Management]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Centralized Logging]]
- [[Auditd]]
- [[Monitoring]]

From earlier in this track, used throughout the lab: [[Windows Security Event Logs]] and [[AD Attack Paths]].

## What this spine covers

| Topic | Where |
| :--- | :--- |
| SIEM pipeline and products, the lab, ECS and OCSF normalisation, case, time and `ignore_above` bugs, PPL with SPL and KQL equivalents, stacking | [[SIEM Architecture & Log Pipelines]] |
| Sigma rule anatomy, modifiers and filters, writing rules from evidence, `sigma check` and `sigma convert`, backends and pipelines, running rules on the SIEM, correlation rules | [[Sigma Detection Rules]] |
| Rules in Git, unit tests in SQLite with real and hand-written events, proving tests catch mistakes, precision and recall, filters with owner and expiry, CI pipeline | [[Detection-as-Code & Tuning]] |
| Coverage reports and ATT&CK Navigator layers, reading coverage honestly, validation with emulation, risk-based alerting, risk objects and bypasses | [[ATT&CK Coverage & Risk-Based Alerting]] |

## Using AI here

Where it helps:

- Drafting Sigma rules, PPL, SPL or KQL from a description, and translating a query between languages
- Explaining an unfamiliar Windows event field, access mask or ATT&CK technique
- Summarising a risk alert's contributing events into a short case description

Keep it safe:

- Never paste real logs, hostnames, usernames or internal addresses into an unapproved AI tool; SIEM data is among the most sensitive a company has
- AI invents field names and Sigma modifiers: run `sigma check` and a `match` test on every drafted rule; a misspelled field passes validation and never fires
- Attackers use AI to produce new tools with new names and hashes, which is why the lab's rules describe behaviour (rights on lsass, a service running a shell) instead of names; see [[S11 - AI-Enabled Attacks]] and [[S12 - AI in the Blue Team]]

## Certifications

- Blue Team Level 1 (SIEM domain)
- Microsoft SC-200 (Sentinel and KQL)
- CompTIA CySA+ (CS0-003)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[SIEM Architecture & Log Pipelines]]: Draw the path of a log from the source to an alert, and run the spine's lab
1. [[Sigma Detection Rules]]: Read, write, validate and convert Sigma rules, and run them on the SIEM
1. [[Detection-as-Code & Tuning]]: Keep rules in Git with tests, measure precision and tune with expiring exceptions
1. [[ATT&CK Coverage & Risk-Based Alerting]]: Report coverage against ATT&CK, validate it, and alert on risky hosts and users instead of single events

## Capstone task

> [!example] Scenario
> A small company asks you to set up its first detection content. They run Windows workstations and a domain controller, have just started sending Sysmon and Security logs to a SIEM, and worry about ransomware. They want rules that work, proof that they work, and a short report on what they can and cannot detect.

- [ ] The lab running, with at least one additional OTRF recording of your choice loaded (for example a ransomware-related or log-clearing dataset) and normalised without errors
- [ ] Five new Sigma rules for behaviours the lab does not cover yet, including at least one for Defense Impairment (log clearing or disabling Sysmon) and one for Inhibit System Recovery (shadow copy deletion), all passing `sigma check`
- [ ] Each new rule with at least one `match` and two `nomatch` tests, `test_rules.py` green, and one deliberate break per rule shown to fail
- [ ] One rule tuned on real data, with precision before and after, and every filter carrying an owner, reason and expiry
- [ ] The rules converted for one commercial SIEM (Splunk or Elastic) and each converted query read and corrected where the pipeline got a field wrong
- [ ] `coverage.py` rerun, a Navigator layer exported, and three priority gaps named with the threat intelligence that justifies them
- [ ] `risk.py` extended with a second risk object (user) and a bypass for critical rules, with the before and after alert lists
- [ ] A one-page report: what is detected and validated, what is logged but not detected, what is not logged, and the next three logging or rule changes

Done when someone else can clone your rules repository, run the tests and the lab, see every rule fire on its attack and stay quiet on the benign events, and read in your report exactly what the company would miss.
