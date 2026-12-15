---
title: "D12 - Observability"
parent: "[[DevOps Roadmap]]"
order: 112
status: core-concept
track: devops
planned: true
requires:
  - "[[14 - Logs Management]]"
  - "[[20 - Monitoring & Observability]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Instrument systems with metrics, logs and traces, and write alerts that fire for real user impact and nothing else."
---

# D12 - Observability

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D11 - A Cloud Provider (AWS)]] | **Next:** [[D13 - Secrets and Supply-Chain Security]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Metrics, logs, traces and profiles that tell you what a distributed system is doing, and alerts that wake you only when it matters.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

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

## What this spine will cover

- OpenTelemetry: SDKs, the Collector, semantic conventions
- Prometheus: exporters, PromQL, recording rules
- Grafana dashboards; logs and traces with Loki and Tempo (or the ELK stack)
- Alerting on symptoms and SLOs, alert fatigue, runbook links
- eBPF-based instrumentation and continuous profiling
- The four golden signals and the RED/USE methods
- Observing LLM-backed services: latency, token use, cost and error rates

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

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
