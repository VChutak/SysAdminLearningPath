---
title: "20 - Monitoring & Observability"
parent: "[[Linux Roadmap]]"
order: 20
status: core-concept
aliases:
  - "20 - Monitoring and Observability"
tags: [devops, linux, monitoring, observability, prometheus, metrics, alerting, logging]
category: Linux Roadmap
---

# 🟡 20 - Monitoring & Observability

**Parent:** [[Linux Roadmap]] | **Previous:** [[19 - Automation & Config Management]] | **Next:** [[21 - Backup & Recovery]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Every tool earlier in this vault (`top`, `df`, `journalctl`, `nfsstat`...) answers "what's happening **right now**, on **this one machine**, because I logged in and asked." That stops working the moment you have more than a handful of servers, or want to know about a problem **before** a user reports it. Observability is the discipline of continuously answering three different questions — **what numeric state is the system in** (metrics), **what specific events happened** (logs), and **should a human be woken up right now** (alerting) — automatically, at fleet scale, at any hour.

---

## 1. Three Different Questions, Three Different Tools

| | Answers | Tool |
| :--- | :--- | :--- |
| **Logging** | What **events** happened, and what did they say? | `journalctl`, rsyslog ([[Reading & Filtering Logs]], [[System Logging\|System Logging (rsyslog & journald)]]) |
| **Monitoring (metrics)** | What is the **numeric state** of the system, over time? | Prometheus + exporters |
| **Alerting** | Should a **human be notified right now**? | Prometheus alerting rules + Alertmanager |

A metric is a number with a timestamp and labels ("CPU usage is 87% on host X at 14:32"); a log line is a discrete event ("sshd: Failed password for root"). Metrics show you the **trend**; logs show you the **specific event** that explains a spike. Neither replaces the other — a mature setup has all three.

---

## 2. The Prometheus Model in One Pass

```text
node_exporter (reads /proc, /sys)  --[HTTP /metrics]-->  Prometheus (scrapes, stores, evaluates rules)  --[firing alert]-->  Alertmanager (dedupes, routes)  -->  human
                                                                   │
                                                                   └─[PromQL]--> Grafana (dashboards) / your own queries
```

```bash
curl http://localhost:9100/metrics | grep node_load1    # the raw data, straight from the exporter
promtool check config prometheus.yml                      # ALWAYS validate before (re)loading
curl -G http://localhost:9090/api/v1/query --data-urlencode 'query=up'
```
**Counters** (`..._total`) only ever increase — query them with `rate()`. **Gauges** (current memory, current disk free) can be queried directly. This single distinction is behind most PromQL confusion.

### Alerting's state machine

| State | Meaning |
| :--- | :--- |
| inactive | Condition is false |
| **pending** | Condition just became true, hasn't held for the full `for:` duration yet |
| **firing** | Condition has held long enough — a real, actionable alert |

> [!warning] Exam/interview-relevant distinction
> The `for:` duration exists specifically to avoid paging someone over a one-second blip. A dashboard with "no data" is almost always a **failed scrape** (`up == 0`), not a broken query — check that first.

---

## 3. Where This Fits With Everything Else in the Vault

- [[Uptime and Load]], [[Available Memory / Disk]], [[Using top & htop]] are **exactly** the data an exporter reads and republishes — monitoring at scale is the same `/proc`/`/sys` data you already know, just automated and historized.
- [[Cron Jobs]] and [[Time, Hostname & Locale]] matter directly here: scrape/evaluation intervals and alert timestamps depend on a correct, synced clock.
- [[Firewall]] has to allow the scrape port (commonly 9100) **only** from the Prometheus server, never the whole network.
- [[Ansible Basics]] is how this entire stack gets deployed and kept consistent across a fleet, not configured by hand on each host.

---

## 4. Hands-On Checklist

- [ ] Run `node_exporter`, `curl` its `/metrics`, and find one counter and one gauge
- [ ] Write a scrape config, validate with `promtool check config`, confirm the target is `up`
- [ ] Run one `rate()` query and one direct gauge query via the HTTP API
- [ ] Write an alert rule with a `for:` duration and make it genuinely transition `pending` → `firing`
- [ ] Explain, out loud, why `rate()` matters and why a dashboard's "no data" usually isn't a query problem

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[19 - Automation & Config Management]] | **Next:** [[21 - Backup & Recovery]]
- **Children:** [[Monitoring]]
- **Related Notes:** [[System Logging|System Logging (rsyslog & journald)]], [[Reading & Filtering Logs]], [[Uptime and Load]], [[Available Memory / Disk]], [[Firewall]], [[Ansible Basics]], [[Cron Jobs]]
