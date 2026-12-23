---
title: "S07 - Endpoint Detection & Threat Hunting"
parent: "[[Security Roadmap]]"
order: 207
status: core-concept
track: security
requires:
  - "[[S06 - SOC Operations]]"
  - "[[07 - Process Management]]"
tags: [security, roadmap, edr, threat-hunting, osquery, velociraptor, persistence]
category: Security Roadmap
verified: 2026-12-22
difficulty: hard
outcome: "Explain what an EDR sensor records and where it goes blind, read a process tree to reconstruct an intrusion, hunt persistence on Linux and Windows with osquery, Velociraptor and event logs, run a hypothesis-driven hunt and turn what it finds into detections that you test by replaying the attack."
---

# S07 - Endpoint Detection & Threat Hunting

**Parent:** [[Security Roadmap]] | **Previous:** [[S06 - SOC Operations]] | **Next:** [[S08 - Vulnerability Management]]

> [!info] Core Spine Node (Security track)
> Network sensors and SIEM rules see an attacker from the outside. The endpoint is where the attack actually runs: every program started, every file written, every connection opened. This spine is about reading that telemetry, and about hunting: looking for an attacker who is already inside and set off no alert.

> [!abstract] Spine node
> Four notes around one lab. `lab/edr/` runs an Ubuntu server, web01, with a small eBPF sensor you can read line by line, osquery and Velociraptor. A second container guesses a user's SSH password, logs in, and plants nine kinds of persistence as root: a systemd service, two cron jobs, an SSH key, a second UID 0 account, `/etc/ld.so.preload`, a login script, a SUID shell and a process disguised as a kernel thread whose program has been deleted. You find all nine with process trees, osquery hunts and a before-and-after snapshot, then write Sigma-style rules that catch them and replay the attack to prove that every rule fires. The Windows side uses the S05 recordings: a scheduled task, a service and a WMI subscription. You need Docker, Python and about 2 GB of disk.

## Before you start

Builds on (learn these first):

- [[S06 - SOC Operations]]
- [[07 - Process Management]]

Already in your notes:

- [[Auditd]]
- [[SELinux]]
- [[Diagnosing System Issues]]: eBPF tools from the performance side
- [[Creating New Services]] and [[Cron Jobs]]: the two most common Linux persistence places, from the admin side

From earlier in this track: [[PowerShell & Sysmon Logging]], [[Windows Security Event Logs]], [[Sigma Detection Rules]] and [[Defender, ASR & Application Control]].

## What this spine covers

| Topic | Where |
| :--- | :--- |
| What a sensor records and how (eBPF, ETW, kernel callbacks), the cloud side, process trees, blind spots and evasion, response actions, choosing and running an EDR | [[How EDR Works]] |
| Persistence on Linux (systemd, cron, SSH keys, accounts, LD_PRELOAD, login scripts, SUID) and Windows (run keys, services, tasks, WMI), osquery hunts, baselines and diffs, file integrity monitoring | [[Hunting Persistence on Linux & Windows]] |
| Hypothesis-driven hunting, PEAK and the hunting loop, stacking and the long tail, living off the land with GTFOBins and LOLBAS, writing up a hunt, turning it into detections | [[Threat Hunting Method & Living off the Land]] |
| Velociraptor and VQL, artifacts, YARA on memory and files, collecting evidence at scale, Atomic Red Team and replaying attacks to test detections | [[Velociraptor & Detection Testing]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar binary, command line or osquery table, and drafting an osquery or VQL query that you then run and check
- Turning a hunt hypothesis into a list of data sources and queries
- Converting a rule between formats (Sigma, KQL, osquery SQL), then testing it on real events

Keep it safe:

- Endpoint data contains user names, paths, internal host names and sometimes secrets in command lines: use only approved AI tools for it
- Never upload a suspicious binary or memory dump to a public AI tool or sandbox without permission
- AI happily invents osquery tables, VQL plugins and event fields; run every query before you trust it. See [[S12 - AI in the Blue Team]]

## Certifications

- CompTIA CySA+ (CS0-003)
- Blue Team Level 1 and 2 (threat hunting and digital forensics domains)
- GIAC GCIH, and GIAC GCFA or GDAT later

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[How EDR Works]]: What the sensor sees, how it sees it, and where it is blind
1. [[Hunting Persistence on Linux & Windows]]: Find every way an attacker made sure to come back
1. [[Threat Hunting Method & Living off the Land]]: Hunt with a hypothesis, find the rare, and turn hunts into detections
1. [[Velociraptor & Detection Testing]]: Ask every machine a question at once, and prove your detections work

## Capstone task

> [!example] Scenario
> The SOC escalates web01 to you: an outgoing connection to an unknown address on port 8443 every 20 seconds. The owner says nobody has touched the server in weeks. You have the lab's sensor log, osquery, Velociraptor and a baseline snapshot from last month.

- [ ] A timeline of the intrusion from the first failed SSH password to the last command, with process IDs, users and times, built from `tree.py`, the SSH log and `fim.py`
- [ ] All nine persistence mechanisms found, each with the evidence that proves it and the exact command that removes it
- [ ] A hunt report for one hypothesis of your own (not one in the lab's hunt files), with the query, the result, and the verdict even if it found nothing
- [ ] Two new detection rules in `rules/` for activity the 12 existing rules miss, with a replay showing both fire and a note on their false positives
- [ ] The Windows recordings hunted with `win-hunt.py`: the three persistence mechanisms explained, and one long-tail entry from `stack pair` proved benign
- [ ] A clean-up plan in the right order (cut the C2, remove persistence, rotate credentials, then decide whether to rebuild) and the reason you would rebuild web01 instead of cleaning it

Done when another analyst can follow your timeline and clean-up plan without asking you a question, and `detect.py` after a fresh `./up.sh && ./intrusion.sh` shows your rules firing and none silent.
