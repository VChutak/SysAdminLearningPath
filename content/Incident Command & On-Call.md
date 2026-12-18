---
title: "Incident Command & On-Call"
parent: "[[D14 - Reliability and Incident Response]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Incident commander"
  - "Incident severity levels"
  - "On-call rotation"
  - "Escalation policy"
  - "Status page updates"
tags: [devops, sre, incident-response, on-call]
category: DevOps Roadmap
verified: 2026-12-17
---

# Incident Command & On-Call

**Parent:** [[D14 - Reliability and Incident Response]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Most incidents are not made worse by a lack of skill but by a lack of coordination: three people debugging the same thing, nobody telling customers, a fix applied without anyone knowing, and the person who knows the system asleep because nobody was sure whether to wake them. Incident command is a small set of roles and habits that prevents this. This note sets up those roles, severity levels and a communication rhythm, then runs a real incident on the lab: a deploy makes the shop's checkout slow and failing under load, and you find what changed, roll back first and investigate after.

> [!abstract] What you will be able to do after this note
> - Declare an incident and assign a severity from impact, not from how scary it looks
> - Run the incident commander, operations and communications roles
> - Work the first fifteen minutes: impact, what changed, mitigate
> - Prefer mitigation (rollback, failover, feature flag) over diagnosis while users are hurt
> - Write status updates on a fixed rhythm, for customers and for the company
> - Design an on-call rotation and escalation policy people can sustain

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **No dedicated exam** | SRE and DevOps interview material: incident roles, on-call, "tell me about an incident you handled" |

The general triage flow, the "what changed" question and runbook structure are in [[Incident Response & Runbooks]]. This note is about running an incident with more than one person.

---

## 0. Set Up a Practice Area

A small Compose lab used throughout this spine: a Python shop API (`/health`, `/ready`, `POST /checkout`, `/orders`) with a connection pool of 5, PostgreSQL 18, and Toxiproxy between them for injecting faults later. Load comes from k6 (`docker run grafana/k6`).

```yaml
# compose.yaml (shortened)
services:
  db:
    image: postgres:18
    environment: {POSTGRES_USER: shop, POSTGRES_PASSWORD: shop, POSTGRES_DB: shop}
  toxiproxy:
    image: toxiproxy:lab          # Toxiproxy 2.13
    ports: ["8474:8474"]
  shop:
    image: shop:1
    environment:
      DATABASE_URL: postgresql://shop:shop@toxiproxy:5433/shop
      VERSION: "1"
      WORK_MS: "20"               # database work per checkout
      POOL_SIZE: "5"
    ports: ["8080:8080"]
```

```javascript
// step.js: a constant request rate, the way real users arrive
import http from 'k6/http';
export const options = {
  scenarios: { s: { executor: 'constant-arrival-rate', rate: __ENV.RATE, timeUnit: '1s',
    duration: __ENV.DUR || '20s', preAllocatedVUs: 100, maxVUs: 1000 } },
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)'],
};
export default function () { http.post(`${__ENV.BASE}/checkout`); }
```

---

## 1. Declare Early, Name a Severity

> [!model] Mental model: stop the bleeding first, find the cause later
> An incident has two separate goals that people mix up under pressure: **mitigate** (make users whole again, often by rolling back) and **understand** (find the cause). Mitigation comes first and is allowed to be crude; understanding happens calmly in the postmortem. Declaring early is what lets a team switch into this mode before the damage grows.

```flow
dir: right
title: The life of an incident
detect | alert or report
->
declare | severity, commander
->
mitigate | rollback, failover
->
resolve | users unaffected
->
postmortem | causes, actions
```

An incident is any unplanned event that hurts users or puts them at risk and needs coordinated response. **Declaring it is cheap; not declaring it is expensive.** Declaring means: open an incident channel or bridge, name an incident commander, set a severity. If it turns out to be nothing, close it in five minutes.

Severity comes from **impact**, decided in advance so nobody argues at 3 a.m.:

| Severity | Impact | Response |
| :--- | :--- | :--- |
| **SEV1** | Core function down or data at risk for many users (checkout failing, data loss, security breach) | Page immediately, all hands needed, status page, leadership informed |
| **SEV2** | Core function degraded or down for some users | Page on-call, status page if customers notice |
| **SEV3** | Minor function broken, a workaround exists | Business hours, ticket |
| **SEV4** | No user impact yet (a redundant node down) | Ticket |

Severity can go up or down during the incident; say so in the channel when it changes.

**Practice:**

- [ ] Write a four-level severity table for a service you know, with one concrete example per level

---

## 2. Roles

One person cannot debug and coordinate at the same time. For anything beyond a one-person fix, split:

| Role | Does | Does not |
| :--- | :--- | :--- |
| **Incident commander (IC)** | Owns the incident: sets priorities, assigns work, decides (rollback or not), keeps the timeline moving, calls for help | Type commands. The moment the IC starts debugging, nobody is coordinating |
| **Operations lead** | Investigates and changes the system, says out loud before every change | Change things silently |
| **Communications lead** | Writes status page and internal updates on the rhythm, shields responders from questions | Promise times or causes nobody has confirmed |
| **Scribe** (or the IC) | Keeps the timeline: what was seen, decided and done, with times | |
| **Subject-matter experts** | Join when called, leave when done | Take over without the IC knowing |

On a small team the first responder is IC until someone takes over with a clear handoff: "I am handing IC to Ana. Current state: checkout errors about 10%, suspected deploy at 12:02, rollback in progress." The new IC repeats it back.

Useful IC habits:

- **Ask, then assign with a name and a time**: "Bo, check the database for locks, report back in 5 minutes."
- **Announce changes before making them**: "Rolling back shop to v1 now." Two people fixing at once is how incidents get worse.
- **Summarise every 15 to 30 minutes** in the channel, so latecomers can catch up without interrupting.

**Practice:**

- [ ] Write the handoff message you would post when passing incident command to someone else

---

## 3. The First Fifteen Minutes, on the Lab

The lab runs 40 requests per second against `/checkout`. At 12:02 version 2 is deployed: it does more database work per checkout (`WORK_MS: "150"`). The pool still has 5 connections.

**Step 1: confirm impact, in user terms.**

```text
$ curl -s localhost:8080/health
{"status": "ok", "version": "2"}
$ for i in 1 2 3; do curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" -XPOST localhost:8080/checkout; done
503 2.001219s
200 2.153386s
503 2.004865s
```

The health check says everything is fine. Checkout says otherwise: about two seconds, and failures. This is a SEV2 (core function degraded for some users). Declare it.

**Step 2: what changed?** Look for the most recent change before the symptoms started: deploys, config changes, traffic, dependencies.

```text
$ docker events --since 15m --until 0s --filter type=container --filter event=start --filter event=die \
    --format '{{.Time}} {{.Action}} {{.Actor.Attributes.name}}'
1797508978 die d14-shop-1
1797508978 start d14-shop-1

$ docker inspect d14-shop-1 --format '{{.State.StartedAt}} {{range .Config.Env}}{{println .}}{{end}}'
2026-12-17T12:02:58.669301438Z
VERSION=2
WORK_MS=150
POOL_SIZE=5
```

The first number is Unix time (`date -d @1797508978` prints 12:02:58 UTC). The service restarted at 12:02:58 with a new version and a new setting. In a real system the same question goes to the deploy log, `kubectl rollout history`, the GitOps repository's recent commits, and the cloud provider's status page.

**Step 3: mitigate first.** The deploy is the prime suspect and rolling back is fast and safe. Roll back now; understand why later.

```text
$ # revert VERSION and WORK_MS, redeploy
after rollback 200 0.028684s
after rollback 200 0.025981s
```

The whole 50-second load test, across the bad deploy and the rollback:

```text
http_req_duration..............: p(50)=1.12s p(95)=2.14s p(99)=2.15s
http_req_failed................: 9.69% 194 out of 2001
```

About 10% of checkouts in the window failed. That number goes in the status update and the postmortem.

**Why did 150 ms of work cause two-second waits and errors?** Five connections at about 150 ms each can serve roughly 33 checkouts per second; 40 arrived. The queue for a connection grew until requests hit the pool's 2-second timeout. The explanation of that arithmetic is in [[Load Testing & Capacity Planning]].

> [!tip] Mitigations to reach for first
> Roll back the last deploy. Turn off the new feature flag. Fail over to another region or replica. Scale out. Shed load (rate-limit a noisy client). Restart only if you have saved the evidence you need (logs, a thread dump) and understand that you might be hiding the cause.

**Practice:**

- [ ] Run steady load on the lab, deploy a change that makes checkout slower, find the change from container events and configuration, roll back, and record the failed-request percentage

---

## 4. Communication Rhythm

Silence during an incident reads as "they do not know it is broken". Update on a fixed rhythm (every 30 minutes for SEV1, hourly for SEV2) even if the update is "still investigating".

An update answers four questions: **what is affected, what users should do, what we are doing, when the next update comes.**

```text
[Investigating] 12:06 UTC - Some customers are seeing errors or slow responses when
completing checkout. Browsing and carts are not affected. We are investigating and will
update by 12:36 UTC.

[Monitoring] 12:14 UTC - We rolled back a change made at 12:02 UTC and checkout is
responding normally again. About 10% of checkout attempts between 12:02 and 12:13 UTC
failed; customers who saw an error were not charged and can retry. We are monitoring
and will post a final update by 13:00 UTC.
```

Do not guess a cause in public, do not blame a vendor until confirmed, and do not promise a time to fix. Internally, post the same facts plus the technical detail and who is working on what.

**Practice:**

- [ ] Write an "investigating" and a "monitoring" status update for the lab incident, each answering the four questions

---

## 5. On-Call That People Can Sustain

| Practice | Why |
| :--- | :--- |
| **Rotation of at least 5 to 8 people**, one week each | Fewer means on-call every few weeks and burnout |
| **Primary and secondary** | The secondary is paged if the primary does not acknowledge in 5 to 15 minutes |
| **Escalation policy written down** | Primary, secondary, team lead, then the IC pool for SEV1; nobody hesitates to wake the next person |
| **Hand-off at a fixed time** with notes | Open issues, silences in place, risky changes planned this week |
| **Follow-the-sun** if the team spans time zones | Nobody is paged at night routinely |
| **Count pages**: aim for no more than about two pages per shift | More means alerts need fixing ([[SLOs & Alerting That Matters]]), not more stamina |
| **Time off after a night incident**, paid on-call | Tired people make mistakes in the next incident |
| **Practice**: game days, shadow shifts for new people | The first real incident should not be the first time |

Every page must be actionable and link a runbook ([[Incident Response & Runbooks]]). A page that nobody acts on should be deleted or downgraded at the next on-call review.

> [!tip] Using AI here
> An incident assistant can gather the timeline from the channel, list recent deploys and related alerts, and draft status updates. The incident commander still decides, and every command an assistant suggests is read before it runs on a system that is already broken. Start such assistants read-only.

**Practice:**

- [ ] Write an escalation policy (who, after how many minutes) and an on-call handoff template for your team

---

## 6. What You Will Stumble Upon at Work

- **Everyone debugging, nobody coordinating**, and two people restarting the same service.
- **A green health check during an outage**, because it checks that the process runs, not that users can do anything.
- **An hour of diagnosis before trying the rollback** that would have taken two minutes.
- **Status page updated once**, then silence for three hours.
- **Severity decided by who shouts loudest**, not by the table.
- **The expert not paged** because "it is the middle of the night". The escalation policy decides, not politeness.
- **On-call of three people**, paged every night, quitting one by one.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Is the service healthy?
> ```text
> $ curl -s localhost:8080/health
> {"status": "ok", "version": "2"}
> $ curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" -XPOST localhost:8080/checkout
> 503 2.001219s
> ```
> No. `/health` only proves the process answers. Checkout, the thing users care about, fails after two seconds (the pool timeout). Judge impact by user journeys and SLIs, not by health checks.

> [!output] What is the most likely cause, and what do you do first?
> ```text
> 1797508978 die d14-shop-1
> 1797508978 start d14-shop-1
> 2026-12-17T12:02:58Z  VERSION=2  WORK_MS=150
> ```
> The service was redeployed with a new version and setting at 12:02:58, right when checkout started failing. Roll back first, then investigate the change while users are no longer affected.

> [!output] What goes in the status update from this?
> ```text
> http_req_failed................: 9.69% 194 out of 2001
> ```
> About 10% of checkout attempts failed during the window. Customer updates use plain numbers and the time range; the exact count goes in the postmortem.

---

## Self-Check Questions

> [!question]- 1. Why should the incident commander not run commands?
> Because coordinating (priorities, assignments, decisions, communication) is a full-time job during an incident. An IC who starts debugging stops coordinating, and the incident loses its structure.

> [!question]- 2. Users are hurt and you suspect the last deploy, but you are not sure. Roll back or investigate?
> Roll back, if it is safe and quick. Mitigation comes first while users are affected; if the rollback does not help, you have ruled out the deploy and lost a few minutes.

> [!question]- 3. What four things does every status update say?
> What is affected, what users should do, what you are doing, and when the next update comes.

> [!question]- 4. The team gets ten pages a week, half of them at night. What is the fix?
> Fix the alerts, not the people: delete or demote pages nobody acts on, page only on user-facing symptoms (SLO burn), and fix the recurring causes. Then make sure the rotation is large enough.

---

## Quick Cheat Sheet

| Task | How |
| :--- | :--- |
| Declare | Channel or bridge, an IC, a severity, first update |
| Hand off IC | State, suspected cause, actions in progress, next update time; new IC repeats it |
| What changed (containers) | `docker events --since 15m --until 0s`, `docker inspect <ctr>` |
| What changed (Kubernetes) | `kubectl rollout history deploy/x`, `kubectl get events --sort-by=.lastTimestamp` |
| Roll back (Kubernetes) | `kubectl rollout undo deploy/x` |
| Measure impact | Failed and slow requests from load balancer logs or SLI metrics, with a time range |
| Update rhythm | SEV1 every 30 min, SEV2 hourly, even with no news |

---

## Connections

- **Parent:** [[D14 - Reliability and Incident Response]]
- **Before this:** [[Incident Response & Runbooks]], [[SLOs & Alerting That Matters]]
- **Related:** [[Deployment Strategies & Progressive Delivery]], [[Feature Flags & Platform Engineering]], [[Debugging a Request Hop by Hop]], [[Diagnosing System Issues]]
- **Where this leads:** [[Blameless Postmortems]]
