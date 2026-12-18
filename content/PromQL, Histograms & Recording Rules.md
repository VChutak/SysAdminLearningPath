---
title: "PromQL, Histograms & Recording Rules"
parent: "[[D12 - Observability]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "PromQL"
  - "histogram_quantile"
  - "Recording rules"
  - "RED method"
  - "USE method"
  - "Golden signals"
  - "Cardinality"
tags: [devops, observability, prometheus, promql]
category: DevOps Roadmap
verified: 2026-12-17
---

# PromQL, Histograms & Recording Rules

**Parent:** [[D12 - Observability]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Monitoring]] introduced Prometheus, `rate()` and a first alert. This note goes deeper into what you need for services: which signals to watch (golden signals, RED and USE), how histograms really work and why a p99 can lie, how to aggregate without losing the labels you need, how to precompute expensive queries with recording rules, and how to keep the number of time series under control. Every query here ran against the shop API from [[Instrumenting Services with OpenTelemetry]].

> [!abstract] What you will be able to do after this note
> - Choose the right signals for a service (RED) and a resource (USE)
> - Write PromQL with `rate`, `sum by`, ratios and `histogram_quantile`
> - Read histogram buckets and know the error of a computed percentile
> - Write recording rules with the `level:metric:operations` naming convention
> - Find and prevent high cardinality

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Prometheus Certified Associate (PCA)** | PromQL (selectors, rates, aggregation, histograms), recording rules, instrumentation and best practices |
> | **OpenTelemetry Certified Associate (OTCA)** | How OTel metrics map to Prometheus |

---

## 0. Set Up a Practice Area

The Compose stack from [[Instrumenting Services with OpenTelemetry]]: the shop API sends metrics through the Collector into Prometheus 3.17 on <http://localhost:9090>. Queries can run in the web UI or from the shell:

```bash
curl -s localhost:9090/api/v1/query --data-urlencode 'query=up' | jq '.data.result'
```

---

## 1. What to Measure

> [!model] Mental model: counters only go up, so ask how fast
> Most metrics are **counters**: totals that only ever grow (and reset to zero on restart). A raw counter value means little; `rate()` turns it into a per-second speed, and `sum by` adds those speeds up across instances. Histograms are counters too, one per latency bucket, so a percentile is estimated from bucket rates, and is only as precise as the buckets around it.

| Method | For | Signals |
| :--- | :--- | :--- |
| **Golden signals** (Google SRE book) | Any user-facing system | Latency, traffic, errors, saturation |
| **RED** | Request-driven services | **R**ate (requests/s), **E**rrors (failed/s or %), **D**uration (latency distribution) |
| **USE** | Resources: CPU, disk, NIC, pool, queue | **U**tilisation (% busy), **S**aturation (queued work), **E**rrors |

RED tells you that users are hurting; USE tells you which resource is the bottleneck. A service dashboard starts with RED per route; a node dashboard with USE per resource (the Linux tools for USE are in [[sar, sysstat & tuned]] and [[Analyzing Disk Performance]]).

Latency should be measured for successful and failed requests separately when you can: a fast 502 lowers the average and hides the problem.

---

## 2. Rates and Aggregation

Counters only go up (and reset to zero when a process restarts). Always look at them through `rate()`:

```promql
sum by (http_route) (rate(http_server_request_duration_seconds_count[2m]))
```

```text
{http_route="/checkout"} 3.9898572194603243
{http_route="/recommend"} 0.9815594070654101
```

- `rate(x[2m])` is the per-second increase over the last 2 minutes, handling resets. The window should be at least 4 times the scrape or push interval.
- `sum by (http_route)` adds up all series and keeps only `http_route`. `sum without (instance)` removes only the labels you name. Aggregate **after** `rate`, never `rate(sum(...))`: a reset in one series breaks the sum.
- `irate` uses only the last two samples: for spiky graphs, not for alerts.
- `increase(x[1h])` is `rate * 3600`: "how many in the last hour".

**Errors as a ratio:**

```promql
sum by (http_route) (rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))
/
sum by (http_route) (rate(http_server_request_duration_seconds_count[5m]))
```

Division matches series with the same labels on both sides. Both sides are summed by the same labels, so they match. If one side has extra labels, use `on(...)` or `ignoring(...)`; if many series on one side match one on the other, `group_left`.

A typical join brings resource attributes from `target_info` into a query:

```promql
rate(shop_orders_total[5m]) * on (job, instance) group_left (service_version) target_info
```

**Practice:**

- [ ] Join `target_info` to add `service_version` to a query

Try it: move the evaluation time across the spike and the counter reset, and compare `rate`, `increase` and `irate` over different ranges.

```explore promql
```

---

## 3. Histograms

A histogram counts observations in **buckets** with upper bounds (`le` = less than or equal), plus a `_count` and `_sum`. The buckets are cumulative. The lab's checkout histogram after a few minutes:

```text
{le="0.025"} 0
{le="0.05"} 245
{le="0.075"} 528
{le="0.1"} 532
{le="0.25"} 532
...
{le="0.75"} 532
{le="1"} 540
{le="+Inf"} 540
```

245 requests took 50 ms or less, 528 took 75 ms or less, and 8 took between 750 ms and 1 s (the injected slow payments). Average latency is `rate(_sum) / rate(_count)`.

**Percentiles** come from `histogram_quantile`, which finds the bucket that holds the requested rank and **interpolates linearly** inside it:

```promql
histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{http_route="/checkout"}[2m])))
```

```text
p50  0.0526
p95  0.0735
p99  0.7805
```

The p99 of 0.78 s is not a measured value: it says "somewhere between 0.75 and 1 s", placed by interpolation. Percentile error is as large as the bucket that holds it. Choose bucket boundaries around your SLO threshold (if the target is 300 ms, have a bucket at 0.3).

Rules:

- Keep `le` in the `sum by` (`sum by (le, http_route)`), or `histogram_quantile` gets nonsense.
- You can aggregate histograms across instances (sum the buckets); you cannot average percentiles. Prometheus **summaries** compute quantiles in the client and cannot be aggregated; prefer histograms.
- To ask "what fraction were faster than 250 ms", divide the `le="0.25"` bucket rate by the `_count` rate. That is exact, no interpolation, and is what latency SLOs use.

**Native histograms** (exponential buckets chosen automatically, one series instead of one per bucket) are stable in Prometheus 3 and are what OTel exponential histograms map to. They give better precision with fewer series; the query functions are the same.

**Practice:**

- [ ] Write RED queries per route: rate, error ratio, p50/p95/p99
- [ ] Read a histogram's buckets and say between which values the p99 lies
- [ ] Compute the exact share of requests under 250 ms from buckets

Try it: change the bucket counts and the quantile, and see how `histogram_quantile()` interpolates inside one bucket.

```explore promql histogram
```

---

## 4. Recording Rules

A dashboard with ten panels each running `histogram_quantile` over all pods recomputes the same thing every refresh. A **recording rule** computes it once per interval and stores the result as a new series:

```yaml
# rules/shop.yml
groups:
  - name: shop-api-recording
    interval: 30s
    rules:
      - record: route:http_requests:rate5m
        expr: sum by (service_name, http_route) (rate(http_server_request_duration_seconds_count[5m]))
      - record: route:http_errors:rate5m
        expr: sum by (service_name, http_route) (rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))
      - record: route:http_latency_seconds:p95_5m
        expr: histogram_quantile(0.95, sum by (service_name, http_route, le) (rate(http_server_request_duration_seconds_bucket[5m])))
```

The name follows **level:metric:operations**: the labels it is aggregated to (`route`), the metric, and what was done (`rate5m`, `p95_5m`). Anyone reading `route:http_errors:rate5m` knows what it holds without opening the rule.

```text
route:http_latency_seconds:p95_5m{http_route="/checkout", service_name="shop-api"} 0.0737
route:http_latency_seconds:p95_5m{http_route="/recommend", service_name="shop-api"} 0.6756
```

Check rules before loading them, then reload Prometheus (it needs `--web.enable-lifecycle` for the HTTP reload):

```bash
promtool check rules rules/shop.yml
curl -X POST localhost:9090/-/reload
```

```text
Checking rules/shop.yml
  SUCCESS: 11 rules found
```

Recording rules also make alerts and SLOs readable (next notes) and are what you federate or remote-write to a long-term store instead of raw series.

**Practice:**

- [ ] Write three recording rules with proper names; check them with `promtool`; reload

---

## 5. Cardinality

Every unique combination of metric name and labels is a series. Memory, disk and query time grow with the number of series. Find the biggest:

```bash
curl -s localhost:9090/api/v1/status/tsdb | jq '.data.headStats.numSeries, .data.seriesCountByMetricName[:3]'
```

Summarised:

```text
headStats 1402 series
top metrics by series:
  gen_ai_client_token_usage_bucket 192
  http_server_request_duration_seconds_bucket 90
  prometheus_http_request_duration_seconds_bucket 70
```

```promql
topk(10, count by (__name__) ({__name__=~".+"}))
count by (http_route) (http_server_request_duration_seconds_bucket)
```

A histogram multiplies: buckets x routes x status codes x instances. The token histogram has 192 series from 2 models x 2 token types x 16 buckets x 3 instances.

> [!note] Lab detail: instances add up
> After three restarts of the app in 30 minutes:
> ```text
> count by (job) (count_over_time(target_info{job="shop-api"}[30m]))
> {job="shop-api"} 3
> ```
> Each process start gets a new `service.instance.id`, so a new `instance` label and new series for every metric. Old ones go stale after 5 minutes but stay in the TSDB head for a while. In Kubernetes, every rollout does this for every pod; keep that in mind when sizing Prometheus.

Prevent it:

- Never use unbounded values as labels: user, email, order, session, request or trace IDs, full URLs, raw paths with IDs, error messages.
- Use the route template (`/orders/{id}`), which is what `http.route` holds.
- Drop labels at the source, in the Collector (`attributes` or `transform` processor), or with `metric_relabel_configs` in a scrape config.
- Set limits: `sample_limit` and `label_limit` in scrape configs make a scrape fail instead of flooding the TSDB.

**Practice:**

- [ ] Find the five metrics with the most series and explain each count

---

## 6. Staleness and Missing Data

When a series stops, Prometheus marks it stale and queries return nothing for it, not zero. In the lab, after the app was stopped:

```text
rate(http_server_request_duration_seconds_count{http_route="/checkout"}[2m])
(no result)
absent_over_time(target_info{job="shop-api"}[5m])
{job="shop-api"} 1
```

An alert on `error_ratio > 0.05` cannot fire when there is no ratio. That is why every service needs a separate "no data" alert (`absent_over_time`, or `up == 0` for scraped targets). More in [[SLOs & Alerting That Matters]].

---

## 7. What You Will Stumble Upon at Work

- **`rate(sum(...))`** or averaged percentiles on a dashboard: numbers that look fine and are wrong.
- **A p99 that is always exactly a bucket boundary** or jumps between two values: the buckets are too coarse there.
- **Dashboards that time out** at 30 days: add recording rules.
- **A Prometheus that ran out of memory** after a deploy added a label with IDs. `tsdb` status finds it.
- **Graphs that drop to nothing** in place of zero, confusing people: the series disappeared. Use `or vector(0)` only where zero is truly correct.
- **Counters compared across restarts** without `rate` or `increase`.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] p50 is 53 ms and p95 is 74 ms. Is the p99 of 780 ms real?
> ```text
> {le="0.5"} 532
> {le="0.75"} 532
> {le="1"} 540
> {le="+Inf"} 540
> ```
> Eight requests took between 750 ms and 1 s, so the p99 is somewhere in that bucket; 0.78 is linear interpolation, not a measurement. The slow requests are real (slow payments), the exact value is not. A finer bucket around your threshold gives a better estimate.

> [!output] Why does the token histogram have 192 series?
> ```text
> gen_ai_client_token_usage_bucket 192
> ```
> 2 models x 2 token types x 16 buckets x 3 `instance` values (three app restarts). Every label value multiplies the bucket count. Adding a per-user label here would multiply it by the number of users.

> [!output] The app was stopped. Why does the error-rate alert not fire?
> ```text
> rate(http_server_request_duration_seconds_count{http_route="/checkout"}[2m])
> (no result)
> absent_over_time(target_info{job="shop-api"}[5m])
> {job="shop-api"} 1
> ```
> With no samples the ratio has no result, and a comparison on no result is false. The `absent_over_time` query returns 1 because the series is missing: that is the expression for a separate "no telemetry" alert.

---

## Self-Check Questions

> [!question]- 1. Why `sum(rate(x[5m]))` and not `rate(sum(x)[5m])`?
> `rate` detects counter resets per series. Summing first hides a reset in one series as a drop in the total, which `rate` reads as a huge reset and a wrong increase.

> [!question]- 2. Can you average the p95 of ten pods to get the service p95?
> No. Percentiles do not average. Sum the bucket rates of all pods `by (le)` and run `histogram_quantile` on that.

> [!question]- 3. What does the name `route:http_errors:rate5m` tell you?
> Aggregated to the route level (plus whatever labels are always kept, like the service), from HTTP errors, as a 5-minute rate.

> [!question]- 4. RED or USE for a database connection pool?
> USE: utilisation (connections in use / max), saturation (requests waiting for a connection), errors (timeouts getting one). RED fits the queries the service sends to the database.

---

## Quick Cheat Sheet

| Task | PromQL |
| :--- | :--- |
| Requests per second by route | `sum by (http_route) (rate(..._count[5m]))` |
| Error ratio | `sum(rate(..._count{code=~"5.."}[5m])) / sum(rate(..._count[5m]))` |
| p95 | `histogram_quantile(0.95, sum by (le) (rate(..._bucket[5m])))` |
| Share under 250 ms | `sum(rate(..._bucket{le="0.25"}[5m])) / sum(rate(..._count[5m]))` |
| Average | `sum(rate(..._sum[5m])) / sum(rate(..._count[5m]))` |
| Add a resource label | `x * on (job, instance) group_left (service_version) target_info` |
| Biggest metrics | `topk(10, count by (__name__) ({__name__=~".+"}))` |
| No data | `absent_over_time(metric{job="x"}[5m])` |
| Check rules | `promtool check rules rules/*.yml` |

---

## Connections

- **Parent:** [[D12 - Observability]]
- **Before this:** [[Instrumenting Services with OpenTelemetry]]
- **Related:** [[Monitoring]], [[sar, sysstat & tuned]], [[Analyzing Disk Performance]]
- **Where this leads:** [[Logs and Traces with Loki & Tempo]]
