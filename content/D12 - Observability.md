---
title: "D12 - Observability"
parent: "[[DevOps Roadmap]]"
order: 112
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[14 - Logs Management]]"
  - "[[20 - Monitoring & Observability]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-17
outcome: "Instrument systems with metrics, logs and traces, and write alerts that fire for real user impact and nothing else."
---

# D12 - Observability

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D11 - A Cloud Provider (AWS)]] | **Next:** [[D13 - Secrets and Supply-Chain Security]]

> [!info] Core Spine Node (DevOps track)
> Metrics, logs, traces and profiles that tell you what a distributed system is doing, and alerts that wake you only when it matters.

> [!abstract] Spine node
> Five notes, each tested on one Docker Compose stack: a Python shop API instrumented with OpenTelemetry (SDK 1.46, auto-instrumentation 0.67), the OpenTelemetry Collector 0.167, Prometheus 3.17 with Alertmanager 0.35, Loki 3.7, Tempo 3.1 and Grafana 13.3. Instrument a service, send all three signals through a Collector, query them with PromQL, LogQL and TraceQL, define an SLO with burn-rate alerts tested by `promtool`, route them, break the service and watch the alert fire. Profiling and eBPF tools are explained but were not run.

## Before you start

Builds on (learn these first):

- [[14 - Logs Management]]
- [[20 - Monitoring & Observability]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Monitoring]]
- [[Centralized Logging]]
- [[System Logging]]
- [[Reading & Filtering Logs]]
- [[sar, sysstat & tuned]]
- [[Uptime and Load]]
- [[Analyzing Disk Performance]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Traces, spans and context, zero-code and manual instrumentation, `OTEL_*` variables, semantic conventions, the Collector, sampling | [[Instrumenting Services with OpenTelemetry]] |
| Golden signals, RED and USE, rates and aggregation, histograms and percentile error, recording rules, cardinality, staleness | [[PromQL, Histograms & Recording Rules]] |
| OTLP logs in Loki, LogQL, TraceQL, reading a trace tree, metric to trace to log | [[Logs and Traces with Loki & Tempo]] |
| SLIs, SLOs and error budgets, multi-window burn-rate alerts, `promtool` tests, Alertmanager routing, inhibition and silences | [[SLOs & Alerting That Matters]] |
| Dashboards as code, continuous profiling, eBPF tools, observing LLM calls: tokens, latency, cost | [[Dashboards, Profiling & Observing LLM Services]] |

## Using AI here

Where it helps:

- Writing PromQL and LogQL from a question in plain language
- Summarising a noisy alert storm into the likely cause
- Spotting anomalies across many dashboards

Keep it safe:

- Run every generated query and check that the numbers make sense
- An alert summary is a lead, not a diagnosis: confirm it in the raw data

## Certifications

- Prometheus Certified Associate (PCA)
- OpenTelemetry Certified Associate (OTCA)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Instrumenting Services with OpenTelemetry]]: Explain traces, spans, metrics and logs, and how context links them
1. [[PromQL, Histograms & Recording Rules]]: Choose the right signals for a service (RED) and a resource (USE)
1. [[Logs and Traces with Loki & Tempo]]: Explain how Loki stores OTLP logs: labels, structured metadata and the line
1. [[SLOs & Alerting That Matters]]: Define SLIs and SLOs and compute an error budget
1. [[Dashboards, Profiling & Observing LLM Services]]: Provision Grafana datasources and dashboards from files

## Capstone task

> [!example] Scenario
> The shop API runs in production with a few dashboards somebody made by hand and an alert on CPU that pages every night. Replace it with an observability setup kept in Git: one config folder that a new team member can read to see what is collected, what is promised to users, and who gets woken up when the promise is at risk.

- [ ] An OpenTelemetry Collector config with traces, metrics and logs pipelines, `memory_limiter` first, and no `debug` exporter left in
- [ ] Recording rules for the RED signals, named `level:metric:operations`
- [ ] Every alert has `for:`, a `severity` label, a `summary` and a `runbook_url`
- [ ] An SLO for the service with a multi-window burn-rate alert (a long and a short window joined with `and`)
- [ ] An alert that fires when the service's telemetry stops
- [ ] Alertmanager routes pages and tickets to different receivers, groups alerts, and has an inhibit rule
- [ ] Grafana datasources (metrics plus logs or traces) and at least one dashboard are provisioned from files
- [ ] The alerts have `promtool` unit tests, and no rule groups by a per-user or per-request label
- [ ] You broke the service, watched the burn-rate alert fire, followed a trace from the alert to the log line, and saw it resolve

Done when the whole setup starts from the folder with no clicks in a UI, a deliberate failure pages exactly once with a runbook link, and you can go from that page to the failing request's log line in under five minutes.

### Check it

Download [verify-d12.sh](/labs/verify-d12.sh) and read it before running it. It reads the config folder and starts nothing. It needs Python 3 with PyYAML; if `promtool` and `amtool` are installed, it also runs `promtool check rules`, `promtool test rules` and `amtool check-config` on your files.

```bash
bash verify-d12.sh ~/obs
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d12 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
