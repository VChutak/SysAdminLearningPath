---
title: "D14 - Reliability and Incident Response"
parent: "[[DevOps Roadmap]]"
order: 114
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[15 - Troubleshooting]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-17
outcome: "Run production calmly: coordinate incidents, learn from them without blame, know your limits before users find them, and prove you can restore."
---

# D14 - Reliability and Incident Response

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D13 - Secrets and Supply-Chain Security]]

> [!info] Core Spine Node (DevOps track)
> Running production well: measuring reliability, responding to incidents calmly and learning from them.

> [!abstract] Spine node
> Five notes on one Compose lab: a Python shop API with a connection pool, PostgreSQL 18, Toxiproxy 2.13 for fault injection and k6 2.4 for load. Run an incident caused by a bad deploy and roll it back, write its blameless postmortem, predict the service's limit with Little's law and find it within 2%, break the database three ways and see what the health check missed, and restore PostgreSQL to the second before an accidental delete. Kernel-level latency (`tc netem`) could not run on the lab host and Toxiproxy was used instead; production chaos tools and Velero are explained but were not run.

## Before you start

Builds on (learn these first):

- [[15 - Troubleshooting]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Incident Response & Runbooks]]
- [[Diagnosing System Issues]]
- [[Network Troubleshooting]]
- [[Using top & htop]]
- [[Disaster Recovery]]
- [[Backups]]
- [[Snapshots & Restore Testing]]

SLIs, SLOs, error budgets and alert routing are in [[SLOs & Alerting That Matters]] (D12); this spine uses them.

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Declaring incidents, severity levels, incident commander and other roles, the first fifteen minutes, mitigate first, status updates, sustainable on-call and escalation | [[Incident Command & On-Call]] |
| Blameless culture, timelines from evidence, impact in numbers, contributing factors, action items that get done, the review meeting | [[Blameless Postmortems]] |
| Open and closed load models, k6 thresholds, Little's law, the saturation cliff, moving bottlenecks, connection limits, capacity plans, load tests in CI | [[Load Testing & Capacity Planning]] |
| Chaos experiments, stopped vs frozen vs slow dependencies, timeouts, deadlines, retries with jitter, circuit breakers, liveness vs readiness, game days | [[Chaos Engineering & Resilience Patterns]] |
| RPO and RTO, base backups and WAL archiving, point-in-time recovery, silent archiving failures, backups that survive attackers and regions, restore drills | [[Restore Drills, RTO & Point-in-Time Recovery]] |

## Using AI here

Where it helps:

- An incident assistant that gathers the timeline, related alerts, recent deploys and runbooks
- Drafting status updates and the postmortem from the incident channel
- Suggesting likely causes from similar past incidents

Keep it safe:

- People run the incident: an AI suggests, the incident commander decides
- Start AI troubleshooting agents read-only; any action needs approval and is logged
- Check every suggested command before running it on a broken system

## Certifications

- No dedicated exam; SRE and DevOps interview material
- Liveness and readiness probes also appear in CKA and CKAD

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Incident Command & On-Call]]: Declare an incident and assign a severity from impact, not from how scary it looks
1. [[Blameless Postmortems]]: Explain what "blameless" means and why it produces better fixes
1. [[Load Testing & Capacity Planning]]: Write k6 tests that model arrival rate (open model), with thresholds
1. [[Chaos Engineering & Resilience Patterns]]: Write a chaos experiment: steady state, hypothesis, blast radius, abort condition
1. [[Restore Drills, RTO & Point-in-Time Recovery]]: Define RPO and RTO and turn them into backup and drill requirements

## Capstone task

> [!example] Scenario
> The shop has had three outages this quarter. Each time, people discovered the problem from customer complaints, argued about who should do what, and wrote nothing down afterwards. Nobody knows how much traffic it can take, and the last time anyone restored the database was "probably at launch". Build the reliability folder a new on-call engineer would want on their first day, and prove the parts that can be proved.

- [ ] An incident process: severity levels, incident commander, escalation with times, and a status update rhythm
- [ ] A runbook for each page, with symptoms, mitigation, escalation and the commands to run
- [ ] A blameless postmortem of a real or drilled incident, with impact in numbers and owned, dated action items
- [ ] A k6 load test with an arrival-rate model and thresholds on errors and percentile latency, and a capacity plan with headroom and shared limits
- [ ] At least one chaos experiment written up with steady state, hypothesis, blast radius, abort condition and result
- [ ] Health checks: readiness separate from liveness, and liveness that does not check dependencies
- [ ] PostgreSQL archives WAL continuously, with an `archive_timeout` that bounds the RPO
- [ ] Alerts on failing WAL archiving or stale backups, with `for:` and a runbook link
- [ ] A restore drill from the last 100 days: a point-in-time restore with measured RTO and RPO
- [ ] You ran a game day or incident drill with assigned roles, and the alert, runbook and rollback worked as written

Done when a deliberate bad deploy is detected by an alert rather than a person, rolled back by someone following the runbook in under ten minutes, and written up within the week; when you can state the service's maximum throughput and where it comes from; and when the last restore drill met the agreed RTO and RPO.

### Check it

Download [verify-d14.sh](/labs/verify-d14.sh) and read it before running it. It reads the folder and starts nothing. It needs Python 3 with PyYAML.

```bash
bash verify-d14.sh ~/reliability
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d14 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
