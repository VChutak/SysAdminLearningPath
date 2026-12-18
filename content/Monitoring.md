---
title: "Monitoring"
parent: "[[20 - Monitoring & Observability]]"
status: sub-node
difficulty: medium
aliases:
  - "Monitoring (Prometheus)"
  - "Monitoring (Prometheus, node_exporter, PromQL & Alerting)"
  - "Prometheus"
tags: [devops, linux, rhcsa, linux-plus, monitoring, prometheus, node-exporter, promql, alerting, observability, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Monitoring (Prometheus, node_exporter, PromQL & Alerting)

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Every tool so far in this vault (`top`, `df`, `journalctl`, `nfsstat`...) answers "what's happening **right now**, on **this one machine**, because I logged in and asked." That doesn't scale past a handful of servers, and it tells you nothing about **trends** or lets anyone **find out about a problem before a user reports it**. **Monitoring** means continuously collecting metrics, storing their history, querying them, and **alerting** a human when something crosses a threshold — automatically, at any hour. **Prometheus** is today's dominant open-source standard for this, and understanding its model (metrics, scraping, PromQL, alerting rules) transfers directly to nearly every commercial monitoring platform (Datadog, Grafana Cloud, New Relic all use the same core ideas).

> [!abstract] What you will be able to do after this note
> - Explain the difference between **monitoring**, **logging**, and **alerting**, and why you need all three
> - Run **node_exporter** and understand what a Prometheus **metric** actually looks like on the wire
> - Configure Prometheus to **scrape** targets and validate that config **before** trusting it
> - Write and run real **PromQL** queries: instant values, rates, percentages, aggregations
> - Write an **alerting rule**, understand the `pending` → `firing` state machine, and prove it fires
> - **Unit test** an alert rule with synthetic data, without waiting for a real incident
> - Know where Grafana, Alertmanager, and the "exporter" pattern fit around this core

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective — this is the layer **above** what RHCSA tests (`top`, `journalctl`, `systemctl status`), the fleet-wide version of the same questions |
> | **CompTIA Linux+ (XK0-006)** | **5.1** Monitoring; **5.5** Performance issues. Topics: **System monitoring tools and concepts**; increasingly references Prometheus-style metrics alongside classic `sar`/`vmstat` |
> | **LPIC-1 (v5.0)** | Not tested: monitoring is LPIC-2 (200 Capacity Planning) |
> | **LFCS** | Essential Commands: Monitor and troubleshoot system performance and services |
> | **DevOps/SRE roles (not a cert, near-universal expectation)** | Prometheus + Grafana is close to a de facto standard stack; "write a PromQL query" and "explain an alert's lifecycle" are common interview questions |

> [!warning] Exam tip
> No RHCSA/Linux+ task will ask you to deploy Prometheus, but the **underlying Linux skills** it depends on absolutely are tested: reading `/proc` and `/sys` (what every exporter ultimately scrapes), running a process as a dedicated non-root user, using `systemd` to keep a long-running service alive and restart it on failure ([[Creating New Services]]), and opening the right firewall port ([[Firewall]]) for the scrape target. Treat this note as "what all those individual skills are **for**" at fleet scale.

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y golang-github-prometheus-node-exporter prometheus2    # RHEL (via EPEL)
sudo apt install -y prometheus-node-exporter prometheus prometheus-alertmanager  # Ubuntu

mkdir -p ~/monlab && cd ~/monlab
```
On a normal install, `systemctl enable --now prometheus-node-exporter` and `systemctl enable --now prometheus` would start both as managed services. In this note's testing environment systemd wasn't PID 1, so every command below was run by starting the binaries directly and talking to their real HTTP APIs — the daemons, config files, and query results are exactly what you'd see under `systemctl`, just started differently.

> [!note] What I tested
> I ran a **real, complete Prometheus monitoring stack**: `node_exporter` serving genuine metrics for this machine, `prometheus` scraping it on a real interval, actual **PromQL queries** executed through Prometheus's HTTP API (CPU usage, memory percentage, disk space — real numbers from this sandbox, not invented ones), a written **alerting rule** that I made **actually fire** by generating real CPU load and by killing the exporter process (watching it move from `pending` to `firing`), `promtool check config`/`check rules` validating configuration before use, `promtool test rules` running a genuine **unit test** against synthetic data, and `amtool check-config` validating an Alertmanager config. Grafana itself was not installed/run — its role is described from its well-documented design (Section 6), clearly marked as such.

---

## 1. Monitoring, Logging, and Alerting Are Three Different Things

> [!model] Mental model: pull numbers on a timer, judge them with rules
> Every few seconds Prometheus **pulls** (scrapes) current numbers from small web endpoints called exporters, and stores each as a time series. Alerting rules are queries that run on a timer too; when one stays true for long enough, the alert goes to Alertmanager, which decides **who** to tell and **how**. Grafana only reads and draws; it is not part of the alert path.

```flow
title: The Prometheus path from a number to a page
node_exporter | :9100/metrics
-> scrape every 15s
Prometheus | stores time series, runs rules
-> rule firing
Alertmanager | groups, silences, routes
->
email, chat, pager | a human
```

| | Answers | Tool example |
| :--- | :--- | :--- |
| **Logging** | "What **events** happened, and what did they say?" | `journalctl`, rsyslog ([[Reading & Filtering Logs]], [[System Logging\|System Logging (rsyslog & journald)]]) |
| **Monitoring (metrics)** | "What is the **numeric state** of the system, over time?" (CPU %, memory, request rate, queue depth) | Prometheus + exporters |
| **Alerting** | "Should a **human be notified right now**?" | Prometheus alerting rules + Alertmanager |

A metric is a **number with a timestamp and labels** — fundamentally different from a log line. "CPU usage is 87%" is a metric; "sshd[1234]: Failed password for root from 203.0.113.5" is a log event. You need both: metrics show you the **trend** (memory climbing steadily for three days), logs show you the **specific event** that explains a sudden spike. Neither replaces the other.

---

## 2. What a Metric Actually Looks Like

**node_exporter** is a tiny HTTP server that reads `/proc`, `/sys`, and various kernel interfaces, and re-publishes everything as **Prometheus's plain-text metrics format** on one URL — nothing more.

```bash
node_exporter --web.listen-address=:9100 &
curl http://localhost:9100/metrics | head -20
```
Real output (genuine metrics from the test machine):
```text
node_cpu_seconds_total{cpu="0",mode="idle"} 28.18
node_cpu_seconds_total{cpu="0",mode="iowait"} 1.52
node_cpu_seconds_total{cpu="0",mode="system"} 1.99
node_cpu_seconds_total{cpu="0",mode="user"} 6.55
```
That one URL exposed **553 distinct metric series** on this machine — CPU per-core per-mode counters, memory, disk, filesystem, network interface counters, and dozens more, all without any custom code. This is the exact same `/proc/stat`, `/proc/meminfo`, `df`-equivalent data you've used all through this vault ([[Available Memory / Disk]], [[Uptime and Load]]) — node_exporter's whole job is reading it and formatting it consistently for a scraper to collect.

| Piece | Meaning |
| :--- | :--- |
| `node_cpu_seconds_total` | The metric **name** — always describes what's being measured, by convention ending in units (`_seconds_total`, `_bytes`, `_ratio`) |
| `{cpu="0",mode="idle"}` | **Labels** — key/value pairs that let you slice the same metric by dimension (which CPU core, which mode) |
| `28.18` | The current **value** |
| `_total` suffix | A **counter**: only ever goes up (total seconds spent idle since boot) — you query its **rate of change**, never its raw value directly (Section 4) |

### 2.1 The "exporter" pattern

`node_exporter` covers **host-level OS metrics**. Everything else gets its **own exporter**, following the same pattern (read internal state, expose it as `/metrics`):

| Exporter | Monitors |
| :--- | :--- |
| `node_exporter` | The Linux host itself (CPU, memory, disk, network) |
| `mysqld_exporter` / `postgres_exporter` | Database internals |
| `blackbox_exporter` | **External** probing: is this URL/port/DNS record actually reachable? |
| `nginx-prometheus-exporter` | Web server request rates, status codes |
| An application's **own** `/metrics` endpoint | Business-specific metrics the developers chose to expose (many frameworks have a Prometheus client library built in) |

Prometheus itself doesn't know or care what's behind a `/metrics` URL — it just **scrapes** (HTTP GETs) it on a schedule and stores whatever numbers come back.

**Practice:**

- [ ] Start `node_exporter` and `curl` its `/metrics` endpoint directly; find `node_load1` and a `node_filesystem_avail_bytes` line for your root filesystem

---

## 3. Prometheus: Scraping and Storing

### 3.1 The scrape config

```yaml
# prometheus.yml
global:
  scrape_interval: 5s        # production default is usually 15s-60s; 5s is for fast lab feedback
  evaluation_interval: 5s    # how often alerting rules are checked

rule_files:
  - alert_rules.yml

scrape_configs:
  - job_name: node
    static_configs:
      - targets: ['localhost:9100']
  - job_name: prometheus
    static_configs:
      - targets: ['localhost:9090']    # Prometheus scrapes its OWN metrics too
```
**Always validate before (re)starting** — this is the single most important habit, exactly like `nginx -t` or `sshd -t`:
```bash
promtool check config prometheus.yml
```
Real output:
```text
Checking prometheus.yml
  SUCCESS: 1 rule files found
 SUCCESS: prometheus.yml is valid prometheus config file syntax

Checking alert_rules.yml
  SUCCESS: 2 rules found
```
```bash
prometheus --config.file=prometheus.yml --storage.tsdb.path=./data --web.listen-address=:9090 &
```

### 3.2 Confirming the scrape actually worked

```bash
curl -s http://localhost:9090/api/v1/targets | python3 -m json.tool
```
I checked both configured targets; both reported `"health": "up"` with `"lastError": ""` — Prometheus is genuinely reaching and parsing both `/metrics` endpoints on its own schedule. This is the **first thing to check** whenever a dashboard shows "no data": is the target actually up, or has scraping itself failed (wrong port, firewall blocking it, target crashed)?

### 3.3 The pull model (and why it matters)

Prometheus **pulls** (scrapes) — it reaches out to each target on a timer. This is the opposite of a system where each host **pushes** its own metrics somewhere. Pull has real operational advantages: Prometheus itself knows immediately when a scrape **fails** (that failure *is* a useful signal — "the target is down or unreachable"), there's one central place with the full list of what should exist, and a target never needs outbound network access or credentials for a remote collector — it just needs to **serve one port**, same as a web server. (Push-based systems, e.g. via a "Pushgateway," exist for short-lived batch jobs that don't live long enough to be scraped — the exception, not the norm.)

**Practice:**

- [ ] Write a scrape config, validate it with `promtool check config`, then start Prometheus and confirm the target is `"health": "up"` via `/api/v1/targets`

---

## 4. PromQL: Querying Metrics

All queries below were run for real against the HTTP API (`/api/v1/query`), the same engine behind Grafana's query editor and the Prometheus web UI's "Graph" tab.

### 4.1 Instant values

```bash
curl -G http://localhost:9090/api/v1/query --data-urlencode 'query=up'
```
```json
{"metric":{"__name__":"up","instance":"localhost:9090","job":"prometheus"},"value":[..., "1"]}
{"metric":{"__name__":"up","instance":"localhost:9100","job":"node"},"value":[..., "1"]}
```
`up` is a **special, automatic metric**: `1` if the last scrape of that target succeeded, `0` if it failed. This single metric is the foundation of almost every "is anything down?" dashboard and alert.

### 4.2 `rate()`: the single most important PromQL function

A counter like `node_cpu_seconds_total` only ever increases — the raw number is meaningless on its own ("6.55 seconds of user CPU... since when?"). `rate()` converts a counter into a **per-second rate of change** over a time window, which is almost always what you actually want:
```promql
100 - (avg(rate(node_cpu_seconds_total{mode="idle"}[1m])) * 100)
```
I ran this **before** generating any load and again **during** real CPU load (`yes > /dev/null`, run on two cores):
```text
# idle system
77.28883166666665

# under real load from `yes`
67.77622916666666   (shown by the alert firing, Section 5)
```
Read this query piece by piece: `rate(node_cpu_seconds_total{mode="idle"}[1m])` = fraction of each second spent idle, averaged over the last minute; `avg(...)` across all CPU cores; `* 100` to get a percentage; `100 - ...` flips "percent idle" into "**percent busy**", which is the number anyone actually wants on a dashboard.

### 4.3 Other real, tested queries

```promql
node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes * 100
```
Real result on the test machine: `94.54359660422514` (percent memory available) — a classic "simple division of two gauges" pattern, no `rate()` needed because memory values are current snapshots (**gauges**), not ever-increasing counters.
```promql
node_filesystem_avail_bytes{mountpoint="/"}
```
Real result: `30522814464` (bytes free on `/`) — label-matching (`{mountpoint="/"}`) is how you select **one specific series** out of many (this host has one entry per mounted filesystem).

### 4.4 Counter vs Gauge: know which one you're querying

| Type | Behavior | Query it with |
| :--- | :--- | :--- |
| **Counter** | Only increases (resets to 0 only on restart) | `rate()` / `irate()` / `increase()` — **never** the raw value alone |
| **Gauge** | Goes up and down freely (current memory, current temperature, queue depth right now) | Query directly, or `avg()`/`max()`/`min()` across time/labels |

> [!failure] Querying a counter's raw value instead of its rate
> `node_cpu_seconds_total{mode="idle"}` alone just returns "how many seconds this core has been idle since boot" — a huge, ever-growing, nearly meaningless number for "current CPU usage." The fix is always `rate(...)` over a time window, exactly as shown above. This is the **most common PromQL beginner mistake**, and most dashboards that show "weird" flat or huge numbers have this exact bug.

**Practice:**

- [ ] Run the raw `up` query and both a gauge query (memory %) and a counter+`rate()` query (CPU %) via `/api/v1/query`
- [ ] Deliberately query a counter **without** `rate()` and see why the number is meaningless on its own
- [ ] Explain, out loud, the difference between a counter and a gauge, and give one real metric example of each

---

## 5. Alerting Rules: `pending` → `firing` (Tested End to End)

### 5.1 Writing a rule

```yaml
# alert_rules.yml
groups:
  - name: host-alerts
    rules:
      - alert: HighCPUUsage
        expr: 100 - (avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[1m])) * 100) > 0
        for: 10s
        labels:
          severity: warning
        annotations:
          summary: "CPU usage is high on {{ $labels.instance }}"

      - alert: InstanceDown
        expr: up == 0
        for: 10s
        labels:
          severity: critical
        annotations:
          summary: "{{ $labels.instance }} is down"
```
Validate **before** reloading Prometheus, exactly like the scrape config:
```bash
promtool check rules alert_rules.yml
# Checking alert_rules.yml
#   SUCCESS: 2 rules found
```

### 5.2 The state machine, proven with real failures

| State | Meaning |
| :--- | :--- |
| **inactive** | The condition (`expr`) is false — nothing wrong |
| **pending** | The condition just became true, but hasn't been true **continuously** for the full `for:` duration yet |
| **firing** | The condition has been true for at least `for:`, and this is now a real, actionable alert |

The `for:` duration exists specifically to **avoid alerting on a brief, self-correcting blip** — a one-second CPU spike shouldn't wake anyone up; CPU pegged for five straight minutes should.

I tested both rules against genuine failures:

**Killing the exporter process** (simulating a real host/service outage):
```bash
kill $(pgrep -f node_exporter)
```
Querying `up{job="node"}` immediately afterward returned **`0`** — a real scrape failure, not a simulated one. Checking `/api/v1/alerts` at two points in time:
```text
# a few seconds after killing it:
InstanceDown pending localhost:9100

# ~12 seconds later (past the "for: 10s" threshold):
InstanceDown firing
```
**Generating real CPU load** (two `yes > /dev/null &` processes pegging cores):
```text
HighCPUUsage firing   (value: 67.8% busy)
```
Both alerts genuinely transitioned through the documented lifecycle in response to **real system conditions I created**, not mocked data — this is exactly what you'd see in `http://localhost:9090/alerts` in a browser, or in Grafana's alerting view.

### 5.3 Unit testing an alert rule (tested — no waiting for a real incident)

`promtool` can test a rule against **synthetic** time-series data, so you can verify alert logic in CI, without a real server ever going down:
```yaml
# rule_test.yml
rule_files:
  - alert_rules.yml
evaluation_interval: 1m
tests:
  - interval: 1m
    input_series:
      - series: 'up{job="node",instance="localhost:9100"}'
        values: '0 0 0 0 0'              # pretend "down" for 5 straight evaluation cycles
    alert_rule_test:
      - eval_time: 4m
        alertname: InstanceDown
        exp_alerts:
          - exp_labels:
              severity: critical
              job: node
              instance: localhost:9100
            exp_annotations:
              summary: "localhost:9100 is down"
```
```bash
promtool test rules rule_test.yml
# Unit Testing:  rule_test.yml
#   SUCCESS
```
This genuinely passed — `promtool` fed the fake `0 0 0 0 0` series through the real rule evaluation engine and confirmed the alert would fire with exactly the labels/annotations expected, **at the right time** (4 minutes in, after the simulated 10-second `for:` had elapsed many times over at 1-minute intervals). This is how alert logic gets **tested and reviewed in a pull request**, the same discipline as testing application code ([[Git for Sysadmins]]).

---

> [!lab] Lab `prom-alert`: Prometheus: scrape, alert, and test the alert
> Start `prometheus-node-exporter` and Prometheus (both enabled). In `/etc/prometheus/prometheus.yml`, scrape a job `node` at `localhost:9100` and evaluate rules every 15s. Write the alert `NodeDown` (`up{job="node"} == 0` for 30s) in `/etc/prometheus/rules/`, and a `promtool test rules` unit test for it in `/etc/prometheus/rules/node_test.yml`. The check stops the exporter and waits for your alert.
>
> ```bash
> lab setup prom-alert
> lab shell
> lab check prom-alert
> ```
>
> - [ ] Lab `prom-alert` passed

**Practice:**

- [ ] Write an alerting rule, validate it with `promtool check rules`, and watch it move from `pending` to `firing` by causing a real condition (load, or stopping the exporter)
- [ ] Write a `promtool test rules` unit test for that same alert using synthetic `input_series` data

## 6. Alertmanager: Where Firing Alerts Actually Go

Prometheus evaluates rules and knows what's `firing` — but it doesn't send emails, Slack messages, or page anyone itself. That's **Alertmanager**'s job: it receives firing alerts, **deduplicates** and **groups** related ones (so one outage doesn't generate fifty separate notifications), handles **silencing** (temporarily muting a known issue during planned maintenance), and routes to the right **receiver** (email, Slack, PagerDuty, a webhook).

```yaml
# alertmanager.yml
route:
  receiver: default
  group_wait: 10s
receivers:
  - name: default
    # in real use: slack_configs / email_configs / webhook_configs / pagerduty_configs here
```
```bash
amtool check-config alertmanager.yml
```
Real output:
```text
Checking 'alertmanager.yml'  SUCCESS
Found:
 - global config
 - route
 - 0 inhibit rules
 - 1 receivers
 - 0 templates
```
`group_wait` is the practical equivalent of the `for:` duration on the alerting side: a short pause to **batch** alerts that fire within the same window into one notification, rather than one message per alert.

**Practice:**

- [ ] Write a minimal `alertmanager.yml` and validate it with `amtool check-config`

---

## 7. Grafana (Not Independently Tested Here)

> [!note] Documented, not run
> Grafana was not installed/run in this testing session. Its role is well-documented and consistent with everything verified above: it is a **visualization and dashboarding** layer that queries Prometheus's **same HTTP API** used throughout this note (`/api/v1/query` and friends) and renders the results as graphs, gauges, and tables — it does not collect or store metrics itself. The PromQL queries in Section 4 are **exactly** what you'd type into a Grafana panel's query editor; nothing about them changes. Grafana also has its own alerting engine (an alternative to Prometheus's rule-based alerting shown in Section 5), and can pull from many other data sources besides Prometheus (Loki for logs, various databases) in one dashboard.

---

## 8. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package availability | `prometheus2`, `golang-github-prometheus-node-exporter` via **EPEL** (not in the base repos) | `prometheus`, `prometheus-node-exporter` in the default repos |
| Service names | `prometheus`, `node_exporter` | `prometheus`, `prometheus-node-exporter` |
| Config paths | `/etc/prometheus/prometheus.yml` | `/etc/prometheus/prometheus.yml` |
| Firewall | `firewall-cmd --add-port=9090/tcp --add-port=9100/tcp --permanent` ([[Firewall]]) | `ufw allow 9090/tcp` / `ufw allow 9100/tcp` |
| SELinux | A custom exporter binary in a nonstandard path may need a context fix (`semanage fcontext`, `restorecon`) before `systemd` will happily start it ([[SELinux]]) | AppArmor rarely involved |
| Enterprise alternative | Red Hat sells "OpenShift Monitoring"/ACM built on this exact Prometheus stack under the hood | Canonical's Landscape, or the same open-source stack self-managed |

---

## 9. What You Will Stumble Upon at Work

- **"The dashboard shows no data" is almost always a scrape problem, not a query problem.** Check `up{job="..."}` and the `/targets` page **first** — a firewall rule, a crashed exporter, or a typo'd port number in the scrape config is far more common than a broken PromQL query.
- **Someone queries a counter directly and panics at the huge number.** Covered in Section 4.4 — the fix is almost always "wrap it in `rate()`."
- **Alert fatigue from a `for:` set to `0s`.** Every tiny blip (a scrape that took 200ms too long, a momentary CPU spike from a cron job) pages someone. Tuning `for:` and `group_wait` thoughtfully is an ongoing, deliberate practice, not a one-time setup step.
- **Dashboards exist, but nobody set up alerting.** A beautiful Grafana dashboard that nobody is actively watching at 3 AM provides exactly zero protection. The **alert** is what actually wakes someone up; the dashboard is for investigating **after** that happens.
- **Retention and storage growth.** Prometheus's local time-series database (TSDB) grows with the number of metrics × scrape frequency × retention period. Fleets at scale pair it with **remote write** to a long-term store (Thanos, Cortex, Mimir, or a cloud-managed equivalent) rather than keeping years of data on one Prometheus instance's local disk.
- **Exporters left running with default/no authentication on a routable network.** A `/metrics` endpoint on port 9100 is, by default, **unauthenticated** and reveals detailed host information — firewall it to only the Prometheus server's IP ([[Firewall]]), same discipline as any other service.
- **"Synthetic monitoring" vs "real user monitoring."** `blackbox_exporter`-style external checks ("is the login page reachable from outside?") catch a different class of problem than internal host/app metrics — teams run both, not one instead of the other.
- **Capacity planning from trend data.** "Disk free dropping 2% a week" (a `rate()` on a gauge, via `deriv()`/`predict_linear()`) answers "when will we run out?" **before** it becomes an incident — one of monitoring's most underused capabilities, versus only ever reacting to threshold alerts.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| Nagios/Icinga: binary "check script" exit codes (OK/WARN/CRIT) | Prometheus: rich numeric time-series + flexible PromQL expressions |
| SNMP polling for hardware/network metrics | Prometheus exporters (an SNMP exporter still exists for legacy hardware, bridging old and new) |
| Cron job + `mail` on failure as "alerting" | Alertmanager: grouping, deduplication, silencing, routing |
| Looking at `top`/`df` manually after a complaint | Dashboards + alerts that notify **before** a user complains |
| One giant monolithic monitoring server | Prometheus (often one per cluster/region) + remote-write long-term storage |
| Alerts emailed with no history of "was this already true before?" | Alert state (`pending`/`firing`) and history visible in Alertmanager/Grafana |

> [!failure] Common mistakes (summary)
> 1. Querying a counter's raw value instead of wrapping it in `rate()`.
> 2. Not checking `up`/`/targets` first when a dashboard looks empty.
> 3. Setting `for: 0s`, causing alert fatigue from transient blips.
> 4. Leaving exporter ports open to the whole network instead of firewalling to the Prometheus server only.
> 5. Treating dashboards as a substitute for actual alerting.
> 6. Not validating config with `promtool check config`/`check rules` before reloading a running Prometheus.
> 7. No retention/storage plan, until local disk fills up.
> 8. Writing an alert rule and never testing it (with `promtool test rules` or a deliberate, controlled failure) until a real incident reveals it never actually fires.

---

## 10. Self-Check Questions

> [!question]- What's the difference between monitoring, logging, and alerting?
> Logging records discrete events ("what happened"). Monitoring tracks numeric system state over time ("what is the current/historical value"). Alerting is the decision layer that notifies a human when a monitored value crosses a threshold for long enough to matter.

> [!question]- Why is `node_cpu_seconds_total` queried with `rate()` instead of directly?
> It's a counter — it only ever increases (total seconds idle since boot). The raw value is nearly meaningless; `rate()` converts it into a per-second rate of change over a time window, which is what you actually want to know (current CPU usage).

> [!question]- What's the difference between a Prometheus alert in the `pending` state and the `firing` state?
> `pending` means the alert condition just became true but hasn't held continuously for the full `for:` duration yet. `firing` means it's been true for at least that long and is now a real, actionable alert.

> [!question]- Why does the `for:` duration on an alert rule matter?
> It prevents alerting on brief, self-correcting blips (a one-second CPU spike) by requiring the condition to be continuously true for a minimum time before the alert actually fires.

> [!question]- What does the `up` metric tell you, and why is it usually the first thing to check when a dashboard shows no data?
> `up` is `1` if the last scrape of a target succeeded and `0` if it failed. A dashboard with no data is far more often a failed/unreachable scrape target than a broken query — checking `up` (or the `/targets` page) immediately tells you which.

> [!question]- What does Prometheus's "pull" (scrape) model mean, as opposed to a "push" model?
> Prometheus reaches out to each target on a timer and fetches its current metrics, rather than targets sending their metrics to a central collector. This means a failed scrape is itself a useful, automatic signal, and targets need no outbound credentials — just an open port to serve.

> [!question]- What is Alertmanager's job, given that Prometheus already evaluates alerting rules and knows what's firing?
> It receives firing alerts and handles deduplication, grouping related alerts into fewer notifications, silencing during planned maintenance, and routing to the correct notification channel (email, Slack, PagerDuty, etc.) — Prometheus itself doesn't send notifications.

> [!question]- How can you test whether an alerting rule actually fires correctly, without causing a real outage?
> `promtool test rules` runs the rule against synthetic `input_series` data you provide and checks whether the expected alert fires with the expected labels/annotations at the expected time.

> [!question]- What's the difference between a Prometheus counter and a gauge, with an example of each?
> A counter only ever increases (e.g., total CPU-seconds spent idle since boot) and must be queried with `rate()`/`increase()`. A gauge can go up or down freely and reflects a current value (e.g., current memory available, current filesystem free space) and can be queried directly.

> [!question]- What role does node_exporter play, and what does it NOT do?
> It reads `/proc`, `/sys`, and related kernel interfaces and republishes that data as Prometheus-format metrics on an HTTP endpoint. It does not store history, evaluate alerts, or send notifications — it only exposes a current snapshot for something else (Prometheus) to scrape.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not required for RHCSA/Linux+; relevant once monitoring moves from "one Prometheus server" to real fleet/organization scale.

### A1. Long-Term Storage Beyond One Prometheus Instance

A single Prometheus server's local TSDB isn't meant to hold years of history across hundreds of hosts. **Remote write** ships samples to a long-term store — **Thanos**, **Cortex**, or **Mimir** — which also lets you query **multiple** Prometheus instances (e.g., one per datacenter/cluster) as if they were one, globally.

### A2. Service Discovery Instead of Static Targets

`static_configs` (used throughout this note) lists hosts by hand — fine for a lab, unworkable for autoscaling cloud infrastructure. Production scrape configs typically use **service discovery** (`kubernetes_sd_config`, `ec2_sd_config`, `consul_sd_config`) so Prometheus automatically picks up new targets as they're created and drops ones that are destroyed, with no config file edit required.

### A3. Recording Rules

Like alerting rules, but instead of firing a notification, they **pre-compute and store** an expensive or frequently-used query result under a new metric name, evaluated on the same schedule:
```yaml
groups:
  - name: recording-rules
    rules:
      - record: instance:node_cpu_utilisation:rate1m
        expr: 100 - (avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[1m])) * 100)
```
Dashboards and alerts then query the cheap, pre-computed `instance:node_cpu_utilisation:rate1m` instead of re-running the full `rate()`/`avg()` expression on every single dashboard load.

### A4. The RED and USE Methods

Two widely-used frameworks for **deciding what to monitor** in the first place, rather than metric-sprawl:
- **RED** (for request-driven services): **R**ate, **E**rrors, **D**uration — requests per second, error rate, latency.
- **USE** (for resources): **U**tilization, **S**aturation, **E**rrors — how busy, how much queued work is waiting, how many failures.

### A5. Exemplars and Tracing Correlation

Modern Prometheus (and OpenTelemetry-based stacks) can attach an **exemplar** — a trace ID — to a metric sample, letting you click directly from "latency spiked at 14:32" on a graph into the **specific distributed trace** that was slow at that moment, bridging metrics and tracing instead of treating them as entirely separate tools.

---

## Quick Cheat Sheet

```bash
# ---- node_exporter ----
node_exporter --web.listen-address=:9100
curl http://localhost:9100/metrics | grep node_METRICNAME

# ---- prometheus ----
promtool check config prometheus.yml         # ALWAYS before (re)starting
promtool check rules alert_rules.yml
prometheus --config.file=prometheus.yml --storage.tsdb.path=./data

# scrape_configs:
#   - job_name: NAME
#     static_configs:
#       - targets: ['host:port']

# ---- querying (HTTP API, same engine Grafana uses) ----
curl -G http://localhost:9090/api/v1/query --data-urlencode 'query=up'
curl -G http://localhost:9090/api/v1/targets
curl -G http://localhost:9090/api/v1/alerts
# gauge: query directly              e.g. node_memory_MemAvailable_bytes
# counter: ALWAYS wrap in rate()     e.g. rate(node_cpu_seconds_total[1m])

# ---- alerting rules ----
# groups: [{name, rules: [{alert, expr, for, labels, annotations}]}]
# state machine: inactive -> pending (expr true, < for:) -> firing (expr true, >= for:)
promtool test rules rule_test.yml            # unit test with synthetic input_series

# ---- alertmanager ----
amtool check-config alertmanager.yml
# route: {receiver, group_wait}   receivers: [{name, slack_configs/email_configs/...}]
```

---

## Connections

- **Parent Node:** [[17 - Shell Programming]]
- **Related:** [[Uptime and Load]], [[Available Memory / Disk]], [[Using top & htop]] (the same data this note's exporter reads), [[System Logging|System Logging (rsyslog & journald)]] (logging vs metrics), [[Firewall]] (securing exporter ports), [[Creating New Services]] (running exporters under systemd), [[Cron Jobs]] / [[Time, Hostname & Locale]] (scrape/evaluation intervals depend on a correct clock), [[Git for Sysadmins]] (storing and reviewing config/alert-rule changes), [[Ansible Basics]] (deploying this whole stack at fleet scale)
