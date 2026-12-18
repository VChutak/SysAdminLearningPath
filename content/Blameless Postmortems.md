---
title: "Blameless Postmortems"
parent: "[[D14 - Reliability and Incident Response]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Postmortem"
  - "Post-incident review"
  - "Incident timeline"
  - "Contributing factors"
  - "Action items"
tags: [devops, sre, incident-response, postmortem]
category: DevOps Roadmap
verified: 2026-12-17
---

# Blameless Postmortems

**Parent:** [[D14 - Reliability and Incident Response]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> An incident costs you the outage. A postmortem is how you get something back for it: a shared, written understanding of what happened, why the system allowed it, and a short list of changes that make the next one less likely or less painful. It only works if people can describe their decisions honestly, which is why it must be blameless. This note writes the postmortem for the slow-checkout incident from [[Incident Command & On-Call]], from the evidence the lab produced, and shows the parts that usually go wrong: "human error" as a root cause, action items nobody owns, and a document nobody reads.

> [!abstract] What you will be able to do after this note
> - Explain what "blameless" means and why it produces better fixes
> - Build a timeline from evidence (events, logs, chat), not from memory
> - State impact in numbers users and the business understand
> - Find contributing factors instead of a single root cause or a person to blame
> - Write action items that are specific, owned, dated and tracked
> - Run the review meeting and share what was learned

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **No dedicated exam** | SRE and DevOps interview material: postmortem culture, "what did you change after an incident?" |

[[Incident Response & Runbooks]] introduces the postmortem as the last step of an incident. This note is how to write one well.

---

## 0. Set Up a Practice Area

You need the evidence from the incident in [[Incident Command & On-Call]]: the container events, the deployed configuration, the load test summary, and your status updates. In real incidents add the chat log, the alert history and the deploy log. Write the postmortem in the team's usual place (a Markdown file in a `postmortems/` folder of a repository works well: reviewed like code, searchable, versioned).

---

## 1. What Blameless Means

> [!model] Mental model: ask what made the mistake possible, not who made it
> People act sensibly with what they knew at the time; an incident happens when the system lets an ordinary action cause harm. A blameless postmortem looks for those conditions (missing safeguards, confusing tools, alerts that did not fire), because they are what you can fix. Blaming a person teaches everyone to hide information, and the same conditions wait for the next person.

Blameless does not mean nobody is accountable. It means the review assumes that **everyone acted reasonably given what they knew and the tools they had**, and asks why the system made the wrong action easy and the right one hard.

| Blaming | Blameless |
| :--- | :--- |
| "Bo deployed a bad config." | "A configuration change that tripled database time per checkout reached production without a load test." |
| "Root cause: human error." | "The deploy pipeline does not check the change against expected traffic, and the pool size was not documented as a capacity limit." |
| Fix: "Bo will be more careful." | Fix: "Add a load test stage at the current peak rate before production." |

If people fear blame, they hide details, and the details are where the fixes are. "Be more careful" is not an action item: next time it will be someone else, equally careful.

**Practice:**

- [ ] Rewrite three blaming sentences from a real or imagined incident as blameless ones that point at the system

---

## 2. The Timeline, From Evidence

Build the timeline from timestamps, then add what people saw and decided. Memory gets the order wrong. From the lab:

| Time (UTC) | Source | Event |
| :--- | :--- | :--- |
| 12:02:38 | `docker events` (k6 start) | Steady checkout traffic, 40 requests per second, all succeeding in about 25 ms |
| 12:02:58 | `docker events` | `die` / `start` of `shop`: version 2 deployed with `WORK_MS=150` |
| 12:03 | k6 | Checkout latency rises to about 2 s; first 503 responses (`PoolTimeout`) |
| about 12:03:13 | manual check | `/health` returns 200 `version 2`; checkout 503 after 2.0 s. Incident declared, SEV2 |
| about 12:03:14 | `docker inspect` | Confirmed new version and setting deployed at 12:02:58 |
| about 12:03:14 | decision | Roll back to version 1 |
| about 12:03:20 | deploy | Version 1 running; checkout back to about 27 ms |
| to 12:03:28 | k6 | No further failures; incident moved to monitoring |

Note what is **not** in the timeline: when an alert fired. In the lab no alert existed; a person noticed. That is a finding in itself.

**Practice:**

- [ ] Build a timeline for the lab incident with a source for every line, and mark the gap between start of impact and detection

---

## 3. Impact, in Numbers

| Measure | Value |
| :--- | :--- |
| Duration of impact | About 20 seconds in the lab (12:02:58 to about 12:03:20); in production, until rollback |
| Failed checkouts | 194 of 2,001 in the measured window (9.69%) |
| Slow checkouts | Median 1.12 s, p95 2.14 s, against a normal 25 ms |
| Error budget used | For a 99.5% monthly checkout SLO: 194 failures out of a budget of 0.5% of the month's checkouts |
| Data loss | None: failed checkouts were not written |

Give the business the numbers it cares about (failed orders, affected customers, revenue at risk) and engineers the ones they need (error rate, latency, budget). Do not round impact down to make it look smaller.

**Practice:**

- [ ] Write the impact section for the lab incident with duration, failed requests, latency and data loss

---

## 4. Contributing Factors, Not One Root Cause

Complex systems fail when several things line up. "Five whys" is a useful start but tends to follow a single chain to a single culprit. Ask instead: **what made this possible, what made it worse, what made it last, and what went well?**

For the lab incident:

- **What made it possible:** a change to database work per request was deployed with no load test; nobody knew that 5 connections at 150 ms give about 33 checkouts per second, below normal traffic of 40.
- **What made it worse:** the pool waited up to 2 seconds before failing, so every request was slow *and* many failed; clients that retry would have added load.
- **What made it last (or could have):** no alert on checkout errors or latency, only on process health; detection depended on someone looking.
- **What went well:** the rollback was one command and took 10 seconds; the change was easy to identify from deploy events.

Also record **what was lucky**: low traffic at the time, or the right person happening to be online. Luck is not a control.

**Practice:**

- [ ] List contributing factors for the lab incident under "made possible", "made worse", "made it last" and "went well"

---

## 5. Action Items That Get Done

An action item is a change to the system, with an owner and a date, tracked in the same place as other work. Prefer a few that matter over many that do not.

| Action | Type | Owner | Due |
| :--- | :--- | :--- | :--- |
| Alert on checkout error-budget burn and on checkout p95 above 500 ms | Detect | Ana | 2026-12-31 |
| Add a load test at current peak rate to the deploy pipeline, failing on p95 and error thresholds | Prevent | Bo | 2027-01-15 |
| Document pool size and maximum throughput per instance in the service's runbook | Mitigate | Ana | 2026-12-22 |
| Change `/ready` to fail when the pool is exhausted, so the load balancer stops sending traffic to a stuck instance | Mitigate | Bo | 2027-01-15 |

Test each item against these questions:

- **Specific?** "Improve monitoring" is not; "alert on checkout burn rate" is.
- **Owned by one person?** A team cannot own a ticket.
- **Dated and tracked?** In the backlog, reviewed until closed. Many teams report the share of postmortem actions closed on time.
- **Does it change the system?** "Remind people" changes nothing.

**Practice:**

- [ ] Write three action items for the lab incident (detect, prevent, mitigate), each specific, owned and dated

---

## 6. The Review and Sharing

- **Write the draft within a few days**, while people remember. The IC or someone they choose writes it.
- **Hold a review meeting** of 30 to 60 minutes with the people involved. A facilitator who was not in the incident keeps it blameless and on time. Walk the timeline, agree on factors, agree on actions.
- **Publish it widely.** Other teams learn from your incident; a searchable archive of postmortems is one of the most valuable documents an organisation has.
- **Revisit**: a monthly look across postmortems finds themes (half the incidents started with a config change) that no single postmortem shows.

A template that fits on one screen:

```markdown
# Postmortem: <title> (<date>, SEV<n>)
## Summary            two or three sentences anyone can understand
## Impact             duration, users affected, failed requests, data loss, budget used
## Timeline           time, source, event (UTC)
## Contributing factors  made possible / made worse / made it last / went well / lucky
## Action items       action, type, owner, due date, ticket
## Lessons            what others should know
```

> [!tip] Using AI here
> An assistant can turn the incident channel and alert history into a draft timeline and a first summary. Check every timestamp against its source and rewrite any sentence that assigns blame; drafts tend to name people ("X deployed...") rather than conditions.

**Practice:**

- [ ] Write a complete one-page postmortem for the lab incident using the template

---

## 7. What You Will Stumble Upon at Work

- **"Root cause: human error"**, followed by training.
- **Postmortems written weeks later** from memory, with the order of events wrong.
- **Twenty action items, none closed.** Pick the few that matter.
- **A postmortem only for SEV1s.** Near-misses and SEV3s are cheaper lessons.
- **The meeting turns into a hunt for who did it.** The facilitator stops it.
- **Postmortems kept private to the team**, so the next team repeats the incident.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] This is the first line of the timeline that came from monitoring. What is missing, and why does it matter?
> ```text
> 12:02:58  docker events  die / start of shop: version 2 deployed
> 12:03:13  manual check   checkout 503 after 2.0 s. Incident declared
> ```
> There is no alert between impact and detection: a person noticed. The time to detect depended on luck. "Alert on checkout errors and latency" is an action item.

> [!output] Which contributing factor do these numbers point to?
> ```text
> POOL_SIZE=5
> WORK_MS=150
> rate 40 requests per second
> ```
> Five connections, each busy for about 150 ms, can serve about 33 checkouts per second. Normal traffic was 40. The change pushed the service past its capacity, and nobody knew the limit because it was not documented or tested.

> [!output] Is this an acceptable action item?
> ```text
> - Be more careful when changing WORK_MS (team)
> ```
> No. It does not change the system, nobody owns it, and it has no date. Replace it with something like "add a load test at peak rate to the pipeline, owner Bo, due 15 January".

---

## Self-Check Questions

> [!question]- 1. Why is "human error" not a useful root cause?
> It stops the investigation at the person instead of asking why the system allowed the action, and its only fix is "be careful", which does not prevent the next person making the same reasonable mistake.

> [!question]- 2. Why build the timeline from logs and events rather than from what people remember?
> Memory under stress is unreliable, especially about order and timing. Evidence gives exact times and reveals gaps, such as the time between impact and detection.

> [!question]- 3. What makes an action item good?
> It is a specific change to the system, owned by one person, has a due date, and is tracked in the normal backlog until done.

> [!question]- 4. Why record what went well and what was lucky?
> What went well should be kept (a fast rollback); what was lucky is a risk hiding as success and may need its own action.

---

## Quick Cheat Sheet

| Section | Question it answers |
| :--- | :--- |
| Summary | What happened, in two sentences anyone understands? |
| Impact | How many users, how long, which numbers, any data loss? |
| Timeline | What happened when, according to which source? |
| Contributing factors | What made it possible, worse, last? What went well, what was lucky? |
| Action items | Which specific changes, by whom, by when? |
| Lessons | What should other teams know? |

---

## Connections

- **Parent:** [[D14 - Reliability and Incident Response]]
- **Before this:** [[Incident Command & On-Call]]
- **Related:** [[Incident Response & Runbooks]], [[SLOs & Alerting That Matters]], [[Debugging a Request Hop by Hop]]
- **Where this leads:** [[Load Testing & Capacity Planning]]
