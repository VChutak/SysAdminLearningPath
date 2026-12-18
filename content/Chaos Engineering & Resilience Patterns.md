---
title: "Chaos Engineering & Resilience Patterns"
parent: "[[D14 - Reliability and Incident Response]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Chaos engineering"
  - "Game day"
  - "Toxiproxy"
  - "Timeouts and deadlines"
  - "Retries with backoff and jitter"
  - "Circuit breaker"
  - "Liveness and readiness"
tags: [devops, sre, chaos-engineering, resilience]
category: DevOps Roadmap
verified: 2026-12-17
---

# Chaos Engineering & Resilience Patterns

**Parent:** [[D14 - Reliability and Incident Response]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Every system has failure modes nobody has seen yet. Chaos engineering finds them on purpose, at a time you choose, with a small blast radius, instead of at 3 a.m. This note runs three experiments on the shop lab: the database stops, the database freezes, and the network to the database gets 100 ms slower. Each has a hypothesis written first, and each surprised: the health check stayed green through all of them, a frozen database hung requests for exactly as long as it was frozen, and 100 ms of latency took out half of the checkouts at a quarter of normal load. Then it covers the patterns that fix what the experiments found, and how to run a game day.

> [!abstract] What you will be able to do after this note
> - Write a chaos experiment: steady state, hypothesis, blast radius, abort condition
> - Inject failures: stop and pause containers, add latency with Toxiproxy
> - Explain why a frozen dependency is worse than a dead one
> - Apply timeouts, deadlines, retries with backoff and jitter, and circuit breakers
> - Design liveness and readiness checks that tell the truth
> - Plan and run a game day

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **No dedicated exam** | SRE interview material: failure modes, timeouts and retries, "how would you test resilience?" |
> | **CKA / CKAD** | Liveness and readiness probes (concepts in Section 6) |

---

## 0. Set Up a Practice Area

The Compose lab from [[Incident Command & On-Call]] with a pool of 10 connections. Toxiproxy 2.13 sits between the shop and PostgreSQL; the shop connects to `toxiproxy:5433`. Create the proxy once through Toxiproxy's API:

```bash
curl -s -XPOST localhost:8474/proxies \
  -d '{"name":"db","listen":"0.0.0.0:5433","upstream":"db:5432"}'
```

Why Toxiproxy and not `tc netem`? Kernel-level latency needs the `sch_netem` module, which the lab host did not have (`RTNETLINK answers: No such file or directory`, and Pumba's netem command failed the same way). Toxiproxy works in user space, anywhere. On a normal Linux host, `tc qdisc add dev eth0 root netem delay 100ms` in the container's network namespace does the same job.

---

## 1. An Experiment, Not Random Breakage

> [!model] Mental model: a hypothesis, tested on purpose, with a way to stop
> A chaos experiment is a science experiment, not random breakage. Define the **steady state** you can measure, predict what will happen when a failure is injected, limit the **blast radius**, and agree in advance on the condition that stops it. The surprises it finds (a frozen dependency hanging every request, a retry storm) are then fixed with timeouts, retries with backoff and jitter, and circuit breakers.

```flow
title: One chaos experiment
steady state | e.g. 99% of checkouts under 300 ms
->
hypothesis | "if the cache dies, checkouts slow but succeed"
->
inject the failure | small blast radius, abort condition set
->
observe | did the steady state hold?
-> no
fix and repeat | timeouts, retries, circuit breakers
```

1. **Steady state**: what "working" looks like in numbers. Here: 50 checkouts per second, under 1% errors, p95 under 50 ms.
2. **Hypothesis**: what you expect to happen. Written *before*, so the result can surprise you.
3. **Blast radius**: what can be affected. Start in a test environment, then a small share of production traffic, never everything at once.
4. **Abort condition**: when you stop immediately (error rate above 5%, a customer complaint), and how (one command that removes the fault).
5. **Run, observe, record**, then fix what you found and run it again.

Chaos experiments are only worth running once you can see the steady state ([[D12 - Observability]]); otherwise you break things without learning anything.

**Practice:**

- [ ] Write steady state, hypothesis, blast radius and abort condition for one experiment before running it

---

## 2. Experiment: the Database Stops

**Hypothesis:** checkout fails fast with a clear error; health checks report the problem; the app recovers on its own when the database returns.

```bash
docker compose stop db
```

```text
health:   {"status": "ok", "version": "1"}                                   200 0.0016s
ready:    {"db": "terminating connection due to administrator command"}   503 0.0024s
orders:   {"error": "PoolTimeout"}                                         503 2.0043s
checkout: {"error": "PoolTimeout"}                                         503 2.0018s
```

```bash
docker compose start db
# after db back: {"ok": true, "ms": 24} 200
```

Partly confirmed. The app recovered on its own (the pool reconnects). `/ready` reported the failure. But `/health` said "ok", and checkout took **2 seconds to fail** because it waited for the pool timeout rather than failing at once. When a dependency is known to be down, waiting is wasted capacity: that is what circuit breakers fix (Section 5).

**Practice:**

- [ ] Stop the database under the lab app, check `/health`, `/ready` and checkout, then start it and confirm recovery without a restart

---

## 3. Experiment: the Database Freezes

A dead process refuses connections; a frozen one (a long garbage-collection pause, a hung disk, a paused VM, a full network buffer) accepts them and never answers. `docker pause` freezes every process in the container while its network stack stays up.

**Hypothesis:** the same as a stop: requests fail within about 2 seconds.

```bash
docker compose pause db; (sleep 30; docker compose unpause db) &
curl -s -m 60 -XPOST -w " %{http_code} %{time_total}s\n" localhost:8080/checkout
```

```text
{"ok": true, "ms": 30121} 200 30.122230s
```

**Wrong.** The request hung for exactly as long as the freeze, 30 seconds, then succeeded. The pool timeout only covers *getting* a connection; this request already had one and waited on a query that never returned. Nothing in the code put a deadline on the query. With load:

```text
load 50/s during a 15s freeze: p(50)=1.11s p(95)=2s  failed 42.92% (643 of 1498)
health during: {"status": "ok"} 200
```

All 10 connections got stuck in frozen queries; every other request waited 2 seconds for a connection and failed. Four in ten checkouts failed, and the health check never noticed. **A slow or frozen dependency is worse than a dead one**, because it ties up your resources while it hangs.

Fixes: a deadline on every call (a client-side timeout on the query or the whole request, not only on connecting); TCP keepalives or a server-side `statement_timeout` help for some cases but not when the server is frozen solid; and a readiness check that fails when the pool is exhausted.

**Practice:**

- [ ] Pause the database during steady load, record how long single requests hang and the failure rate, and explain which timeout did and did not apply

---

## 4. Experiment: 100 ms More Latency

**Hypothesis:** each checkout gets about 100 ms slower; at 50 per second, well under the 450 per second the service handles normally with 10 connections, nothing fails.

```bash
curl -s -XPOST localhost:8474/proxies/db/toxics \
  -d '{"name":"lat","type":"latency","stream":"downstream","attributes":{"latency":100,"jitter":20}}'
```

```text
single checkout: {"ok": true, "ms": 428}            (was 24 ms)
latency100 rate 50:  p(50)=2s p(95)=2.44s  failed 52.23% (386 of 739)
latency100 rate 150: p(50)=2s p(95)=2.43s  failed 80.17%
```

```bash
curl -s -XDELETE localhost:8474/proxies/db/toxics/lat     # abort / end
```

**Very wrong.** A checkout did not get 100 ms slower; it got about **400 ms** slower, because it makes about four round trips to the database (begin, insert, query, commit), and each one paid the delay. With each request holding a connection for 430 ms, 10 connections serve about 23 per second ([[Load Testing & Capacity Planning]]). At 50 per second half the checkouts failed.

Lessons: latency multiplies by the number of round trips (chatty protocols, N+1 queries); a dependency moving to another zone or region can change capacity, not only speed; and capacity tests should include a slow-dependency case.

**Practice:**

- [ ] Add a latency toxic to the database link, measure single-request latency and failure rate under load, and explain the result with round trips and Little's law

---

## 5. Patterns That Fix What You Found

| Pattern | What it does | Watch out for |
| :--- | :--- | :--- |
| **Timeouts** | Bound how long one call may take: connect, query, whole request | A timeout longer than the caller's own timeout is useless |
| **Deadlines** | Pass the remaining time budget down the call chain (gRPC deadlines, a header) so inner calls give up when the user has gone | Each hop subtracts its own time |
| **Retries with exponential backoff and jitter** | Retry transient failures after 100 ms, 200 ms, 400 ms ... plus a random amount | Retry only idempotent operations; cap attempts; retries multiply load (3 layers x 3 retries = 27 calls) |
| **Retry budget** | Allow retries only up to, say, 10% of requests | Prevents retry storms that keep a recovering service down |
| **Circuit breaker** | After N failures, fail immediately for a while, then let a few requests through to test | Fixes the "2 seconds to fail" from Section 2 |
| **Bulkheads** | Separate pools per dependency or per feature, so one slow dependency cannot take all threads | Section 3 is what happens without them |
| **Load shedding** | Reject early (429/503) when queues are long, instead of making everyone wait | Better a fast "try again" than a slow failure |
| **Graceful degradation** | Serve a reduced experience (cached prices, no recommendations) when a dependency fails | Decide in advance which features are optional |

> [!warning] Retries without jitter
> If 1,000 clients all retry after exactly 1 second, the recovering service gets 1,000 requests in the same millisecond, falls over again, and they all retry again in 2 seconds. Random jitter spreads them out.

**Practice:**

- [ ] For each of the three experiments, name the pattern that would have limited the damage and where in the shop's code it belongs

---

## 6. Health Checks That Tell the Truth

| Check | Question | If it fails | Should check |
| :--- | :--- | :--- | :--- |
| **Liveness** | Is the process stuck beyond repair? | Restart it | Only the process itself (a deadlocked event loop). Never dependencies: a database outage would restart every instance at once and make things worse |
| **Readiness** | Should this instance get traffic right now? | Take it out of the load balancer, do not restart | Can it do useful work: dependencies reachable, pool not exhausted, warm-up finished |
| **Startup** | Has it finished starting? | Keep waiting (up to a limit) | Slow initialisation, so liveness does not kill it during start |

In the experiments `/health` (liveness) stayed 200 the whole time, which is right for liveness: restarting would not have helped. `/ready` correctly failed when the database stopped, but it would not have failed during the freeze, because it opens a new connection with a 1-second timeout and the pool was what was stuck. A readiness check that also looks at pool waiting time would have taken stuck instances out of rotation.

**Practice:**

- [ ] Decide what the lab's `/health` and `/ready` should check, and explain why liveness must not check the database

---

## 7. Game Days

A game day is a planned session where the team runs failure scenarios together, on purpose, and practises the response.

- **Pick a scenario** from real risks: a zone loss, the database failing over, a certificate expiring, a dependency slowing down, the on-call engineer's laptop dying.
- **Agree the scope and abort plan** with everyone affected; announce it.
- **Run it like a real incident**: an incident commander, the real runbooks, the real alerts. Did the alert fire? Did the runbook work? Did people know who to call?
- **Write it up like a postmortem** ([[Blameless Postmortems]]), with action items.
- **Repeat** on a schedule, and for new team members.

Tools for production-scale chaos: Chaos Mesh and LitmusChaos (Kubernetes), AWS Fault Injection Service, Gremlin. Start smaller than you think, and automate experiments only once they pass by hand.

> [!tip] Using AI here
> An assistant is useful for brainstorming failure modes from an architecture diagram ("what happens if the cache is slow but not down?") and for turning the experiment log into a write-up. Run the experiments yourself; a model's guess about how your system behaves under failure is exactly the kind of assumption chaos engineering exists to test.

**Practice:**

- [ ] Plan a one-hour game day for the lab: scenario, hypothesis, abort condition, roles, and what you will check

---

## 8. What You Will Stumble Upon at Work

- **Liveness probes that check the database**, so a database blip restarts the whole fleet.
- **No timeout at all** on an HTTP client or database query, because the library default is "wait forever".
- **Retries at every layer**, multiplying load during an outage.
- **Chaos in production with no steady-state dashboard**, so nobody can tell what broke.
- **"We tested failover once, three years ago."**
- **A circuit breaker that never closes again** because its test requests also fail on a cold cache.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The database was paused for 30 seconds. What does this tell you?
> ```text
> {"ok": true, "ms": 30121} 200 30.122230s
> ```
> The request waited the whole 30 seconds on a query, then succeeded when the database woke up. No timeout covered the query itself; the pool timeout only covers getting a connection. Every call to a dependency needs a deadline.

> [!output] 100 ms of latency was added. Why did each checkout get 400 ms slower?
> ```text
> single checkout: {"ok": true, "ms": 428}   (was 24 ms)
> ```
> A checkout makes about four round trips to the database, and every round trip pays the added latency. Network latency multiplies by the number of round trips.

> [!output] The database is stopped. Which check is right, and which is misleading?
> ```text
> health: {"status": "ok"}                                               200
> ready:  {"db": "terminating connection due to administrator command"}  503
> ```
> Both are right for their job. Liveness (`/health`) should stay 200: restarting the app would not fix the database. Readiness (`/ready`) correctly says "do not send me traffic". What would be misleading is using `/health` to decide whether users are being served.

---

## Self-Check Questions

> [!question]- 1. Why is a frozen dependency worse than a dead one?
> A dead one refuses connections at once, so callers fail fast. A frozen one accepts and never answers, so callers hold threads and connections while they wait, until the caller runs out of resources and fails for everyone.

> [!question]- 2. Why must retries have backoff and jitter?
> Without backoff, retries hammer a struggling service; without jitter, many clients retry at the same moment and knock a recovering service down again.

> [!question]- 3. Why should a liveness probe not check the database?
> A database outage would fail every instance's liveness probe, and the orchestrator would restart all of them at once. That cannot fix the database and adds a restart storm. Dependencies belong in readiness.

> [!question]- 4. What four things do you write down before a chaos experiment?
> The steady state in numbers, the hypothesis, the blast radius, and the abort condition with the command that ends the experiment.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Stop / start a dependency | `docker compose stop db` / `docker compose start db` |
| Freeze / unfreeze | `docker compose pause db` / `docker compose unpause db` |
| Create a Toxiproxy proxy | `curl -XPOST localhost:8474/proxies -d '{"name":"db","listen":"0.0.0.0:5433","upstream":"db:5432"}'` |
| Add latency | `curl -XPOST localhost:8474/proxies/db/toxics -d '{"name":"lat","type":"latency","attributes":{"latency":100}}'` |
| Remove a toxic | `curl -XDELETE localhost:8474/proxies/db/toxics/lat` |
| Kernel latency (needs netem) | `tc qdisc add dev eth0 root netem delay 100ms 20ms` |
| Time one request | `curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" URL` |

---

## Connections

- **Parent:** [[D14 - Reliability and Incident Response]]
- **Before this:** [[Load Testing & Capacity Planning]]
- **Related:** [[Debugging Kubernetes Workloads]], [[Kubernetes Architecture & Workloads]], [[Load Balancing, Health Checks & CDNs]], [[Deployment Strategies & Progressive Delivery]]
- **Where this leads:** [[Restore Drills, RTO & Point-in-Time Recovery]]
