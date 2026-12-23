---
title: "S13 - Offensive Basics for Defenders"
parent: "[[Security Roadmap]]"
order: 213
status: core-concept
track: security
requires:
  - "[[S07 - Endpoint Detection & Threat Hunting]]"
  - "[[S03 - Active Directory & Entra ID]]"
tags: [security, roadmap, offensive, pentest, purple-team, privilege-escalation, reconnaissance]
category: Security Roadmap
verified: 2026-12-23
difficulty: medium
outcome: "Understand how attacks are tested so your defences are real: scope a test and enforce it in tooling, scan a lab host and read the scan from the target's side, audit and close the paths from a local account to root, and run harmless technique tests that measure which detections fire, classifying every miss and fixing what is worth fixing."
---

# S13 - Offensive Basics for Defenders

**Parent:** [[Security Roadmap]] | **Previous:** [[S12 - AI in the Blue Team]]

> [!info] Core Spine Node (Security track)
> You cannot detect what you do not understand. This last spine of the track looks at attacks from the attacker's side, always to make defence better: how tests are authorised and scoped, what reconnaissance reveals and what it looks like to the target, how a normal account becomes root, and how to prove your detections work by running techniques against them. It is also the bridge to red teaming, if you later want to cross it, and it gives you the vocabulary to work with pentesters instead of only receiving their reports.

> [!abstract] Spine node
> Four notes around one lab. `lab/purple/` reuses web01 from the S07 lab, with its EDR sensor, osquery and detection rules, and adds a scanner on a fixed internal network. A written scope is enforced by the scan wrapper, which logs every attempt; you scan web01 and read the same scan from web01's packets and logs; an audit finds six weak spots that let a local account become root (plus one the base image brought along), and you close them; nine harmless technique tests mapped to ATT&CK measure which ones the detections catch, before and after you write new rules. There are no exploits, no vulnerable services and no attack tools in the lab: every exercise ends in a detection, a fix or a documented decision. You need Docker, Python 3 with PyYAML and about 3 GB of disk.

## Before you start

Builds on (learn these first):

- [[S07 - Endpoint Detection & Threat Hunting]]: the sensor, rules and `detect.py` this spine tests
- [[S03 - Active Directory & Entra ID]]: [[AD Attack Paths]] is the Active Directory side of this spine

Already in your notes:

- [[Security Teams, SOC Roles & Ethics]]: the law, and rules of engagement for your own lab
- [[Asset Discovery & Vulnerability Scanning]]: nmap for inventory
- [[Sudoers & PAM]] and [[ACLs, umask & Special Permissions]]: the administration side of privilege escalation
- [[Velociraptor & Detection Testing]]: the three ways of testing detections
- [[SSH & Tunneling]] and [[Firewall & Packet Filtering]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Vulnerability scans, pentests, red teams, purple teaming, bug bounties and TLPT; what an engagement contains; enforcing scope in tooling; reading a pentest report; legal practice platforms | [[Engagements, Scope & Test Types]] |
| Passive reconnaissance and attack surface, SYN, connect and version scans, what the target's packets and logs show, detecting internal scans, enumeration after a foothold | [[Reconnaissance & Scanning From Both Sides]] |
| Linux escalation families (sudo, SUID, capabilities, writable root jobs, secrets), auditing and hardening, the Windows equivalents, detecting escalation | [[Privilege Escalation Paths & How to Close Them]] |
| Purple teaming, safe technique tests, grading per technique, the four kinds of miss (including telemetry gaps), regression testing and coverage maps | [[Purple Teaming & Detection Testing]] |

## Using AI here

Where it helps:

- Explaining what a technique does and what traces it leaves, with the ATT&CK ID (check the ID: [[Verifying AI Output & Grading AI Tools]])
- Drafting a detection rule from a test's telemetry, which you then run against the test
- Turning a pentest report's findings into tickets and a remediation plan

Keep it safe:

- Do not ask AI to plan attacks on systems you are not authorised to test, and do not run AI-suggested offensive commands you do not fully understand, even in a lab
- AI-generated "detections" often look plausible and never fire; the purple test is how you find out
- Pentest reports are confidential: they describe how to break into your company. Approved tools only

## Certifications

- eJPT (INE): a practical junior penetration testing exam, a good first offensive certificate
- CompTIA PenTest+ (PT0-003): the vendor-neutral, multiple-choice route
- PNPT or OSCP later, only if you move towards red teaming; for a SOC or sysadmin job, the lab write-up from this spine is better evidence

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Engagements, Scope & Test Types]]: Permission, scope and the kinds of test
1. [[Reconnaissance & Scanning From Both Sides]]: What scanning reveals, and what the target sees
1. [[Privilege Escalation Paths & How to Close Them]]: The ways up to root, found and closed
1. [[Purple Teaming & Detection Testing]]: Run the techniques, measure the detections, fix the gaps

## Capstone task

> [!example] Scenario
> Your manager has approved a one-day internal purple-team exercise on web01 and wants a report on Friday. Use `lab/purple/` from a fresh `./up.sh` (after `../edr/up.sh`).

- [ ] Rules of engagement in writing: scope, window, allowed and forbidden methods, stop conditions, contacts; `scope.txt` updated to match, including one rule you added to `scope.py`
- [ ] A reconnaissance section: the SYN and version scans, the target's packet view and log view, and a detection idea for internal scanning
- [ ] The privilege escalation audit before and after hardening, each fix justified by the job it still allows, and one detection idea for escalation attempts
- [ ] A purple-team table from `purple.py`: technique, result, rule, and for each miss its class (no rule, wrong rule, telemetry gap, accepted)
- [ ] At least two new detection rules in `rules/`, proven by a re-run, including one for a technique not in the original nine (write its test too)
- [ ] The P04 telemetry gap fixed or worked around (for example a check on osquery's scheduled `authorized_keys` results) and shown detected in a re-run
- [ ] The engagement log, and a one-page summary for the manager: what was tested, what we see, what we fixed, what we accepted and why, and what to test next

Done when someone else could repeat your exercise from the report alone and get the same coverage numbers.
