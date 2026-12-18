---
title: "Load Testing & Capacity Planning"
parent: "[[D14 - Reliability and Incident Response]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "k6"
  - "Little's law"
  - "Saturation point"
  - "Capacity planning"
  - "Connection pool sizing"
  - "Headroom"
tags: [devops, sre, performance, load-testing, capacity]
category: DevOps Roadmap
verified: 2026-12-17
---

# Load Testing & Capacity Planning

**Parent:** [[D14 - Reliability and Incident Response]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Every service has a request rate at which it stops getting slower gradually and falls off a cliff. You want to know that number before your users find it. This note load-tests the shop API with k6, predicts its limit on paper with Little's law before measuring it, finds the cliff within a few percent of the prediction, watches what happens past it, moves the bottleneck by resizing the connection pool, and hits the next limit (PostgreSQL's connection cap). Then it turns the numbers into a capacity plan and a load-test gate in CI.

> [!abstract] What you will be able to do after this note
> - Write k6 tests that model arrival rate (open model), with thresholds
> - Predict a service's throughput limit with Little's law
> - Find the saturation point and explain the shape of the latency curve
> - Find the bottleneck and move it, then find the next one
> - Plan capacity with headroom for peaks, failures and growth
> - Add a load test with pass/fail thresholds to a pipeline

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **No dedicated exam** | SRE interview material: capacity planning, Little's law, "how would you load-test this?" |

---

## 0. Set Up a Practice Area

The Compose lab from [[Incident Command & On-Call]] and k6 2.4: the shop API does about 20 ms of database work per checkout (`WORK_MS=20`) with a pool of 5 connections. k6 runs from its image and needs no install:

```bash
docker run --rm --network host -v "$PWD":/s grafana/k6 run -e RATE=100 -e BASE=http://localhost:8080 /s/step.js
```

Load test from a different machine than the system under test in real work, or the load generator competes for the same CPU. And never load-test production or a shared environment without agreement: a load test is an attack with permission.

---

## 1. Open and Closed Models

> [!model] Mental model: requests in the system = arrival rate x time each one takes
> Little's law links three numbers: the average number of requests in progress equals the arrival rate times the average time each spends in the system. With 50 workers and 100 ms per request, a service tops out near 500 requests a second; beyond that, requests queue and latency climbs steeply. A load test finds that point and the resource that hits it first; capacity planning keeps peak traffic well below it.

| Model | How load is generated | k6 executor | Hides problems? |
| :--- | :--- | :--- | :--- |
| **Closed** | N virtual users, each waits for a response before the next request | `constant-vus`, `ramping-vus` | Yes: when the service slows, users send less, so load drops just when it matters |
| **Open** | Requests arrive at a fixed rate whatever the response time | `constant-arrival-rate`, `ramping-arrival-rate` | No: like real users on the internet, they keep coming |

Real traffic is open: a thousand customers do not wait for each other. Use arrival-rate executors for capacity tests.

```javascript
// load.js: ramp the arrival rate and fail on thresholds
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 20, timeUnit: '1s', preAllocatedVUs: 50, maxVUs: 400,
      stages: [
        { target: 100, duration: '30s' },
        { target: 200, duration: '30s' },
        { target: 300, duration: '30s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300'],
  },
};

export default function () {
  const r = http.post(`${__ENV.BASE}/checkout`);
  check(r, { 'status 200': (x) => x.status === 200 });
}
```

```text
  █ THRESHOLDS
    http_req_duration
    ✗ 'p(95)<300' p(95)=1.58s
    http_req_failed
    ✓ 'rate<0.01' rate=0.00%

    http_req_duration..............: avg=320.11ms min=21.29ms med=23.05ms max=1.79s p(90)=1.21s p(95)=1.58s
    dropped_iterations.............: 460    5.012162/s
time="..." level=warning msg="Insufficient VUs, reached 400 active VUs and cannot initialize more"
time="..." level=error msg="thresholds on metrics 'http_req_duration' have been crossed"
```

The median is 23 ms but p95 is 1.58 s: the test went past the limit somewhere in the ramp. `dropped_iterations` and the VU warning mean k6 could not start requests on time because so many were waiting; the service, not k6, is the bottleneck here. k6 exits non-zero when a threshold fails, which is what a pipeline needs.

**Practice:**

- [ ] Write a ramping arrival-rate test with error and p95 thresholds and run it until a threshold fails

---

## 2. Predict the Limit: Little's Law

**Little's law**: the average number of requests in a system equals the arrival rate times the time each spends inside.

```text
L = λ × W        concurrency = throughput × latency
```

Turn it around for a resource with a fixed number of slots: **maximum throughput = slots / time per request.**

For the shop: 5 pool connections, each held for about 22 ms per checkout (20 ms of work plus round trips):

```text
max throughput ≈ 5 / 0.022 s ≈ 227 checkouts per second
```

That prediction takes ten seconds and needs no test. Now measure.

**Practice:**

- [ ] Predict the throughput limit of the lab service from its pool size and per-request time, before running any test

---

## 3. Find the Cliff

Step the rate and hold each step for 20 seconds:

```text
rate 100: p(50)=22.34ms p(95)=24.04ms  failed 0.00%  99.9/s
rate 150: p(50)=22.19ms p(95)=23.6ms   failed 0.00%  149.9/s
rate 200: p(50)=22.08ms p(95)=23.46ms  failed 0.00%  199.8/s
rate 220: p(50)=22.08ms p(95)=23.64ms  failed 0.00%  219.8/s
rate 260: p(50)=1.01s   p(95)=1.77s    failed 0.00%  223.4/s   dropped_iterations 315
```

Up to 220 per second latency does not move at all. At 260 per second throughput stops at **223**, within 2% of the prediction, and median latency jumps from 22 ms to a full second. This is the typical shape: flat, then a wall. There is no gentle warning, which is why you measure before production does.

Past the wall, requests queue for a connection. Hold the overload longer and the queue reaches the pool's 2-second timeout:

```text
rate 300 for 40s: p(50)=2.01s p(95)=2.02s  failed 19.62% (2254 of 11488)  273.4/s
shop-1  | checkout failed: PoolTimeout couldn't get a connection after 2.00 sec
```

Now one in five requests fails, and every request that succeeds takes two seconds. Users see both a slow and a broken service. A shorter queue timeout would fail faster and keep successful requests fast; that trade-off is called **load shedding**.

**Practice:**

- [ ] Step the arrival rate until latency jumps, and compare the measured limit with your prediction

---

## 4. Move the Bottleneck, Find the Next

The pool is the bottleneck, and the database barely works: CPU of both containers was under 1% between tests. Raise the pool to 20:

```text
pool20 rate 260: p(50)=22.14ms p(95)=24.1ms   failed 0.00%  259.8/s
pool20 rate 600: p(50)=23.1ms  p(95)=30.35ms  failed 0.00%  599.4/s
```

Same work, four times the slots, and 600 per second is easy (Little's law says the new limit is about 900). Fixing one bottleneck reveals the next. Push further with heavier work (200 ms per checkout) and a pool of 150:

```text
$ psql -tAc "show max_connections"
100
pool150 work200 rate 600: p(50)=1.62s p(95)=2.05s  failed 0.00%  468.0/s
shop-1  | error connecting in 'pool-1': connection failed: ... FATAL:  sorry, too many clients already
```

PostgreSQL allows 100 connections (a few reserved for superusers), so the pool never got its 150. About 97 connections at 200 ms is about 485 per second; it measured 468. **Every layer has a slot limit**: worker threads, pool size, database connections, file descriptors, load balancer connections. In production, five app replicas with a pool of 30 each already need 150 connections. That is why large deployments put a connection pooler (PgBouncer, RDS Proxy) in front of PostgreSQL rather than raising `max_connections`.

**Practice:**

- [ ] Raise the pool size, show the limit moves, then make the database's `max_connections` the bottleneck and find the error in the logs

---

## 5. From Numbers to a Capacity Plan

A capacity plan answers: **how many instances do we need, and when will that change?**

1. **Measure the limit per instance** at the latency your SLO allows (here about 220 checkouts per second per instance at 25 ms p95, with a pool of 5).
2. **Plan to run below it.** Latency rises steeply near the limit, so plan to about 60 to 70% of it: about 150 per second per instance.
3. **Size for peak, not average.** Use last year's busiest hour, plus the expected growth.
4. **Survive a failure (N+1).** With 4 instances needed at peak, run 5, so losing one (or one zone) does not push the rest past the limit.
5. **Check the shared limits**: database connections, the database's own capacity, third-party rate limits. Doubling app instances does not double the database.
6. **Revisit** after every major release (a code change can halve the limit, as the incident in [[Incident Command & On-Call]] did) and every quarter for growth.

Autoscaling (Kubernetes HPA, AWS Auto Scaling, see [[EC2, Auto Scaling & Load Balancers]]) helps with daily swings, but it needs a minimum that survives a sudden spike while new instances start, and a maximum that the shared limits can take.

**Practice:**

- [ ] Write a one-paragraph capacity plan for the lab service at a peak of 1,000 checkouts per second: instances, headroom, failure tolerance and the database limit

---

## 6. A Load Test in the Pipeline

A short load test at the expected peak rate, with thresholds, catches regressions like the one in the incident before production:

```yaml
- name: Load test at peak rate
  run: |
    docker run --rm --network host -v "$PWD":/s grafana/k6:2.4.0 run \
      -e RATE=200 -e DUR=60s -e BASE=http://staging.internal:8080 /s/gate.js
```

```javascript
// gate.js: the step test plus thresholds
export const options = {
  scenarios: { s: { executor: 'constant-arrival-rate', rate: __ENV.RATE, timeUnit: '1s',
    duration: __ENV.DUR, preAllocatedVUs: 100, maxVUs: 1000 } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<100'] },
};
```

Run it against an environment shaped like production (same instance sizes, same pool settings, a realistic amount of data), and compare results over time: a p95 that creeps up 10% per release is a regression even if it still passes.

**Practice:**

- [ ] Add a k6 gate with failure and p95 thresholds to a pipeline and show that a slower build fails it

---

## 7. What You Will Stumble Upon at Work

- **Closed-model tests** that report fine latency because the virtual users slowed down with the service.
- **Averages** in the report. The average hides the tail; use p95 and p99.
- **Testing an empty database**: queries that are fast on 100 rows and slow on 100 million.
- **The load generator is the bottleneck** (its CPU is at 100%, or k6 warns about VUs). Check it before blaming the service.
- **Raising `max_connections` to 2,000** instead of adding a pooler, and the database falling over from per-connection memory.
- **Capacity planned for the average day**, then a sale or a launch.
- **Retries that double the load** on a struggling service ([[Chaos Engineering & Resilience Patterns]]).

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Where is the limit, and how close was a prediction of 227 per second?
> ```text
> rate 220: p(50)=22.08ms p(95)=23.64ms  failed 0.00%  219.8/s
> rate 260: p(50)=1.01s   p(95)=1.77s    failed 0.00%  223.4/s   dropped_iterations 315
> ```
> The service tops out at about 223 per second: asked for 260, it delivered 223 and latency jumped from 22 ms to a second. The prediction from Little's law (5 connections / 0.022 s) was within 2%.

> [!output] Why do half the successful requests take exactly two seconds?
> ```text
> rate 300 for 40s: p(50)=2.01s p(95)=2.02s  failed 19.62%
> checkout failed: PoolTimeout couldn't get a connection after 2.00 sec
> ```
> The service is overloaded, so requests wait in the queue for a pool connection. The wait is capped by the pool's 2-second timeout: requests that get a connection just before it succeed after about 2 s; the rest fail with `PoolTimeout`.

> [!output] The pool size is 150. Why can the service not use it?
> ```text
> show max_connections → 100
> FATAL:  sorry, too many clients already
> ```
> PostgreSQL accepts at most 100 connections, a few of them reserved, so the database becomes the limit. Use a connection pooler in front of the database rather than ever-larger pools.

---

## Self-Check Questions

> [!question]- 1. Why use an arrival-rate (open) model for capacity tests?
> Real users keep arriving whether or not the service is slow. A closed model sends less load as the service slows down, hiding the overload you are trying to find.

> [!question]- 2. A service has 8 worker threads and each request takes 40 ms. What is its maximum throughput?
> 8 / 0.04 s = 200 requests per second (Little's law).

> [!question]- 3. Why plan capacity to 60 to 70% of the measured limit?
> Latency rises steeply close to the limit, traffic has short spikes above the average, and you must survive losing an instance or zone without the rest going over the limit.

> [!question]- 4. You doubled the app instances and throughput did not change. What do you check?
> A shared bottleneck: database connections or capacity, a lock, a third-party rate limit, the load balancer, or the load generator itself.

---

## Quick Cheat Sheet

| Task | How |
| :--- | :--- |
| Run k6 without installing | `docker run --rm --network host -v "$PWD":/s grafana/k6 run /s/test.js` |
| Fixed arrival rate | `executor: 'constant-arrival-rate', rate: N, timeUnit: '1s'` |
| Ramp the rate | `executor: 'ramping-arrival-rate', stages: [...]` |
| Fail the run | `thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<300'] }` |
| Percentiles in summary | `summaryTrendStats: ['p(50)', 'p(95)', 'p(99)']` |
| Little's law | concurrency = throughput x latency; max throughput = slots / time per request |
| PostgreSQL connection limit | `show max_connections;` and `select count(*) from pg_stat_activity;` |
| Container CPU during a test | `docker stats --no-stream` |

---

## Connections

- **Parent:** [[D14 - Reliability and Incident Response]]
- **Before this:** [[Blameless Postmortems]]
- **Related:** [[PromQL, Histograms & Recording Rules]], [[EC2, Auto Scaling & Load Balancers]], [[Load Balancing, Health Checks & CDNs]], [[Uptime and Load]]
- **Where this leads:** [[Chaos Engineering & Resilience Patterns]]
