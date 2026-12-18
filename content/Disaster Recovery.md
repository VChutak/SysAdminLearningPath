---
title: "Disaster Recovery"
parent: "[[21 - Backup & Recovery]]"
status: sub-node
difficulty: medium
priority: later
tags: [devops, linux, backup, disaster-recovery, rto, rpo, runbooks, dr]
category: Linux Roadmap
verified: 2026-12-17
---

# Disaster Recovery: RPO, RTO, Runbooks

**Parent:** [[21 - Backup & Recovery]]

> [!info] Sub-Node
> [[Snapshots & Restore Testing]] introduced RTO/RPO briefly and focused on the mechanics of one restore. [[Incident Response & Runbooks]] covered responding to an ordinary production incident. This note is about the scenario one level more severe than either: **an entire site, region, or piece of critical infrastructure becomes unavailable** — and the deliberate, pre-planned process (not improvisation) for getting the business back to an acceptable state, within an acceptable amount of time, with an acceptable amount of data loss. Disaster recovery (DR) is where backup mechanics, restore testing, and incident process all get combined into one organization-level plan.

---

## 1. What Makes This "Disaster Recovery" Rather Than Just "An Incident"

> [!model] Mental model: two numbers decide everything: how much data, how much time
> A DR plan starts from two agreed numbers. **RPO** is how much data you may lose: the gap between the last good copy and the disaster. **RTO** is how long the service may be down: the gap between the disaster and recovery. Every design choice (backup frequency, replicas, standby sites) buys a smaller RPO or RTO at a price, and only a drill proves the numbers are real.

```flow
dir: right
title: RPO and RTO on a timeline
last good copy | 02:00 backup
-> RPO: data lost
disaster | 09:30
-> RTO: downtime
service restored | 11:00
```

[[Incident Response & Runbooks]] already covers the process for a production incident — a crashed service, a slow database, a bad deploy. **Disaster recovery** specifically addresses scenarios where the normal remediation playbook (restart the service, roll back the deploy, fail over within the same datacenter) isn't available, because the thing that would normally be relied on to fix it is itself what's gone: an entire datacenter losing power, a cloud region having a multi-hour outage, a ransomware attack encrypting primary storage and its on-site backups simultaneously, or a natural disaster taking out physical infrastructure entirely. The defining characteristic of a DR scenario is that recovery requires standing up service **somewhere else**, from backups, rather than fixing the existing, still-reachable infrastructure in place.

---

## 2. RPO — How Much Data Can You Afford to Lose?

**Recovery Point Objective** is the maximum acceptable amount of data loss, measured as a span of *time* — "how far back can the restored data be from the moment of disaster, and still be acceptable?"

```
Last backup ─────────────────────────── Disaster occurs
     │◄──────────── RPO window ────────────►│
     (any data created/changed in this window is lost)
```
- An RPO of **24 hours** means nightly backups are acceptable — if disaster strikes at 3pm, everything since last night's backup (up to a full day) is genuinely, acceptably lost.
- An RPO of **5 minutes** means backups (or continuous replication) must happen roughly every 5 minutes at most — nightly backups would badly violate this requirement.

> [!tip] RPO is a business decision, not a technical one — but it drives every technical choice afterward
> Nobody can correctly choose backup frequency, replication technology, or snapshot cadence without first knowing the actual RPO the business genuinely needs. A financial transaction system might need an RPO measured in seconds (near-continuous replication); an internal wiki that changes rarely might be perfectly fine with an RPO of a full day. Building the "best" technical backup solution without first asking this question is solving the wrong problem — potentially over-engineering (and over-spending) for a system that never needed sub-minute RPO, or dangerously under-protecting one that did.

---

## 3. RTO — How Long Can the Business Tolerate Being Down?

**Recovery Time Objective** is the maximum acceptable *duration* of the outage itself — from the moment disaster strikes to the moment service is actually restored and usable again.

```
Disaster occurs ─────────────────────────── Service restored
     │◄──────────────── RTO window ────────────────►│
     (this entire duration is downtime)
```
- An RTO of **4 hours** means the recovery process (standing up replacement infrastructure, restoring data, validating it works, redirecting traffic) must complete, start to finish, within 4 hours.
- An RTO of **near-zero** (sometimes called "hot standby" or "active-active") means a fully redundant, already-running secondary environment takes over near-instantly — an entirely different, far more expensive architecture than simply "restore from backup faster."

> [!warning] RTO and RPO pull in different directions and both cost money
> A very low RPO (near-zero data loss) and a very low RTO (near-zero downtime) together typically require continuously-replicated, already-running standby infrastructure — which is expensive to build and operate continuously, whether or not disaster ever actually strikes. A realistic DR plan explicitly trades these against actual business cost tolerance — not every system in an organization needs (or can justify the cost of) the same RTO/RPO targets, and treating all systems identically is itself usually a planning mistake, not a safe default.

**Practice:**

- [ ] Compare that honest number against what the business would actually say it needs, and identify any gap

---

## 4. Tiering Systems by Actual Criticality

A mature DR plan doesn't apply one blanket RTO/RPO to everything — it explicitly tiers systems:

| Tier | Example | Typical RTO | Typical RPO |
| :--- | :--- | :--- | :--- |
| **Tier 1 — Critical** | Customer-facing production database, payment processing | Minutes | Seconds to minutes |
| **Tier 2 — Important** | Internal business applications, reporting systems | Hours | Hours |
| **Tier 3 — Low priority** | Internal wikis, archived/historical data, dev/test environments | Days | A day or more |

This tiering is precisely what justifies spending disproportionately more engineering effort and infrastructure cost on the genuinely critical systems, while deliberately accepting simpler (and cheaper) backup/recovery approaches for everything else — a defensible, explicit decision rather than either over-spending uniformly or, worse, discovering during an actual disaster that an uncritical assumption was made about something that turned out to matter a great deal.

**Practice:**

- [ ] Tier at least three systems you know by criticality (Section 4) and justify each tier assignment in a sentence

---

## 5. DR Architecture Patterns, From Cheapest to Most Expensive

| Pattern | Description | Rough RTO | Rough cost |
| :--- | :--- | :--- | :--- |
| **Backup & restore** | Data is backed up regularly; in a disaster, new infrastructure is provisioned from scratch and data restored onto it | Hours to a day+ | Lowest — mostly just storage cost |
| **Pilot light** | A minimal, always-on skeleton of critical infrastructure (often just the database, kept in sync) exists in the DR location; the rest is provisioned and scaled up only when disaster actually strikes | Tens of minutes to a few hours | Moderate |
| **Warm standby** | A smaller-scale, but fully functional, running copy of the whole environment exists continuously in the DR location, scaled up to full capacity only when needed | Minutes | Higher — running infrastructure continuously, even when idle |
| **Hot standby / active-active** | A full-scale, already-running duplicate environment actively serves some or all production traffic continuously; failover is close to instant | Near-zero | Highest — effectively doubling (or more) infrastructure cost |

This progression is exactly where [[Terraform Intro|Infrastructure as Code: Terraform Intro]] and [[cloud-init & Images]] become directly relevant in practice — a "pilot light" or "backup & restore" pattern's recovery speed depends heavily on how quickly replacement infrastructure can actually be stood up from scratch, and a well-maintained, already-tested Terraform configuration (rather than manually rebuilding infrastructure by memory during an actual disaster) is frequently the single biggest factor in whether a stated RTO is realistically achievable at all.

---

## 6. Writing an Actual DR Plan Document

A real DR plan is a specific, concrete document — not a vague intention — typically covering:

- **Scope**: which systems this plan covers, and their assigned tier (Section 4)
- **Declared RTO/RPO** per tier, agreed with actual business stakeholders, not decided unilaterally by the infrastructure team alone
- **Roles and responsibilities**: who is authorized to formally *declare* a disaster (this matters — invoking a full DR response has real cost and disruption, and shouldn't happen on one engineer's individual judgment call alone during an ambiguous situation) and who executes each recovery step
- **Step-by-step recovery procedure** per system — effectively a specialized, more severe-scenario runbook, following the same spirit as [[Incident Response & Runbooks]]'s runbook format, but for "the primary site is entirely gone," not "this one service crashed"
- **Communication plan**: who informs customers/stakeholders, and through what channel, during a DR event specifically
- **Contact information and access procedures** that don't themselves depend on the systems that just went down (a DR plan stored *only* on the internal wiki that's hosted in the now-unavailable primary datacenter is a real, embarrassingly common planning failure)

**Practice:**

- [ ] Write a short DR plan section for one system, including who is authorized to declare a disaster for it

---

## 7. DR Drills — Why "We Have a Plan" Isn't Enough

> [!danger] An unrehearsed DR plan is exactly as untrustworthy as an unrestored backup
> [[Snapshots & Restore Testing]] already made this argument for individual backups specifically — the same argument applies, at larger scale and with higher stakes, to an entire DR plan. A written plan that's never actually been executed, even partially, commonly turns out to have missing steps, outdated contact information, assumptions that silently stopped being true, or dependencies nobody noticed (a recovery procedure that itself depends on a tool or credential that only exists in the primary, now-unavailable environment). Scheduled **DR drills** — actually failing over to the DR environment (fully, or via a limited/simulated version) on a planned, controlled basis — are what surface these gaps safely, rather than discovering them for the first time during a real disaster.

Real organizations vary in how far they take this: some perform a full, genuine regional failover on a planned schedule (a true test of the entire pattern from Section 5, including the website being actually served from the DR location for a period); others do a smaller-scale tabletop exercise (walking through the plan step by step as a discussion, without actually executing infrastructure changes) as a lighter-weight, more frequent complement to a less frequent full drill.

---

> [!lab] Lab `dr-restore`: The server is gone: rebuild it from its backups
> `notes01` is dead. Bring its notes service back on this machine (port 8096) from the nightly archives in `/backups/notes01`. Check the archives first: not every copy is good. The service, its data and its owner must come back as they were. Then write `/root/dr/notes01-plan.md` with the sections Tier, RPO, RTO, Declaring a disaster, Recovery steps and Lessons learned, and give the restore point you actually reached.
>
> ```bash
> lab setup dr-restore
> lab shell
> lab check dr-restore
> ```
>
> - [ ] Lab `dr-restore` passed

**Practice:**

- [ ] Participate in or simulate a tabletop DR drill — walk through the written plan step by step without executing it, and note any gap, stale reference, or missing step it surfaces

## 8. What You Will Actually Encounter at Work

- **Being asked "what's our RTO/RPO for this system" and not having a confident answer.** This is a genuinely common, revealing moment — it usually means the actual backup/DR architecture was built based on technical convenience or habit rather than an explicitly stated business requirement, and it's a strong, concrete prompt to go get that requirement properly defined rather than guessing or assuming the existing setup already happens to satisfy it.
- **A DR plan that references a person who left the company, or a tool/vendor that's since been replaced.** A clear sign the plan hasn't been reviewed or drilled recently — exactly the staleness problem [[Incident Response & Runbooks]] already flagged for ordinary runbooks, just at higher stakes here.
- **Leadership wanting "zero downtime, zero data loss" for everything, without wanting to fund the hot-standby architecture that actually requires.** A very real, recurring conversation — the practical skill is translating the cost/complexity tradeoff from Section 3/5 into terms a non-technical stakeholder can make an informed decision from, rather than either silently over-building (wasting budget) or silently under-building (creating false confidence) based on an unstated assumption.
- **A DR drill revealing that restoring one specific critical system takes far longer than its stated RTO.** Exactly the outcome a drill exists to catch — the correct response is adjusting either the architecture (invest in a faster recovery pattern) or the stated RTO itself (if the business genuinely can tolerate the longer, actual recovery time) — not simply hoping the next real disaster goes faster than the drill did.
- **Ransomware specifically forcing a DR scenario** even though the primary infrastructure is technically still physically intact and running — a modern, increasingly common disaster category where the "disaster" is an adversary rather than a physical failure, and where [[Snapshots & Restore Testing]]'s point about immutable/WORM backup storage becomes directly, practically relevant to whether a real restore is even possible at all.

**Practice:**

- [ ] For one real system you're responsible for, write down its actual, honest current RTO and RPO based on how backups/restores currently work — not an aspirational number

---

## 9. Advanced / Troubleshooting

- **Multi-region cloud architectures**: cloud providers make warm-standby and active-active patterns (Section 5) considerably more accessible than they traditionally were with physical datacenters — but genuinely implementing them correctly (data replication consistency, DNS failover, session handling across regions) remains a substantial undertaking, not something achieved simply by "being in the cloud."
- **DNS failover and its real latency**: even a technically-ready DR environment doesn't help if traffic is still being routed to the dead primary — DNS TTL values and health-check-based failover configuration directly affect how quickly users actually get redirected, and are a commonly-overlooked part of a stated RTO that focuses only on data/infrastructure readiness.
- **Testing partial failure, not just total failure**: a mature DR practice tests not only "the entire primary site is gone" but also partial/degraded scenarios (a single critical dependency is unreachable while everything else still works) — these partial scenarios are statistically far more common in practice than a full site loss, and a plan built only around the dramatic, total-loss scenario can leave these messier, more common partial failures underprepared for.
- **Compliance-driven DR requirements**: certain regulatory frameworks mandate specific, documented DR testing cadence and evidence (tying back to [[CIS Baselines & OpenSCAP]]'s broader compliance theme) — in those environments, DR drills aren't just good practice, they're an auditable requirement with real consequences for skipping them.
- **The business continuity plan vs. the DR plan**: DR specifically concerns IT/infrastructure recovery; a broader **business continuity plan (BCP)** covers the entire organization's ability to keep functioning during a disaster (alternate physical workspaces, staff communication trees, non-IT operational continuity) — DR is properly one component nested inside this larger organizational plan, not a synonym for it.

---

## Self-Check Questions

> [!question]- 1. What makes a situation disaster recovery rather than an ordinary incident?
> The primary environment itself is gone or can't be trusted (a lost data centre or region, ransomware, a destroyed database), so you recover somewhere else from copies instead of repairing in place.

> [!question]- 2. Define RPO and RTO.
> RPO (recovery point objective): the most data you may lose, measured as time between the last good copy and the disaster. RTO (recovery time objective): the longest the service may be down, from the disaster until it is usable again.

> [!question]- 3. Backups run nightly at 02:00 and the disaster hits at 09:30. What is the actual RPO, and what would lower it?
> Seven and a half hours of data. More frequent backups, continuous log shipping, or replication to the DR site.

> [!question]- 4. Who decides the RPO and RTO, and why not the infrastructure team alone?
> The business owners of the service, with the infrastructure team's cost estimates. They are business decisions about acceptable loss, and lower numbers cost more.

> [!question]- 5. Why tier systems instead of giving everything the same targets?
> Making everything critical costs too much. A payment database might need minutes of RTO and seconds of RPO, an internal wiki can wait days. Tiers put the money where the loss would hurt.

> [!question]- 6. Order the DR patterns from cheapest to most expensive and give their rough RTO.
> Backup and restore (hours to a day or more), pilot light (tens of minutes to hours), warm standby (minutes), hot standby or active-active (near zero).

> [!question]- 7. What is a pilot light?
> A minimal always-on core at the DR site, usually the replicated database, with the rest of the environment built and scaled up only when disaster is declared.

> [!question]- 8. List the sections of a real DR plan.
> Scope and tiers, agreed RTO/RPO per tier, who may declare a disaster, step-by-step recovery per system, a communication plan, and contacts and access procedures that don't depend on the failed systems.

> [!question]- 9. Why must the DR plan not live only on the internal wiki?
> The wiki may be in the environment that just failed. Keep copies (and the credentials needed to use them) somewhere reachable during the disaster.

> [!question]- 10. Why are DR drills necessary?
> An unrehearsed plan is as untrustworthy as an untested backup. Drills reveal missing steps, stale credentials and the real RTO, and train the people who will have to do it.

> [!question]- 11. Before restoring from a set of nightly archives, what do you check?
> That each archive is intact and complete (`tar -tzf` or a checksum), and which is the newest good one. A corrupt or partial latest copy means restoring an older one and accepting a larger data loss.

---

## Quick Cheat Sheet

| Item | What it means |
| :--- | :--- |
| RPO | Most data you may lose (time since the last good copy) |
| RTO | Longest acceptable downtime |
| Tier 1 / 2 / 3 | Minutes / hours / days of RTO |
| Backup and restore | Cheapest, slowest (hours to days) |
| Pilot light | Database replicated, rest built on demand |
| Warm standby | Small running copy, scaled up on failover (minutes) |
| Hot standby / active-active | Full copy serving now (near zero) |
| Plan contents | Scope, targets, who declares, steps, communication, offline contacts |
| Check a backup | `tar -tzf backup.tar.gz > /dev/null && echo ok` · `sha256sum -c SUMS` |
| Prove the plan | Scheduled drills; time them against the RTO |

---

## Connections
- **Parent Node:** [[21 - Backup & Recovery]]
- **Related Notes:** [[Snapshots & Restore Testing]], [[Incident Response & Runbooks]], [[Terraform Intro|Infrastructure as Code: Terraform Intro]], [[cloud-init & Images]], [[CIS Baselines & OpenSCAP]], [[22 - Cloud & Virtualization]]
