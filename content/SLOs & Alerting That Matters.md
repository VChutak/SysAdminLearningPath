---
title: "SLOs & Alerting That Matters"
parent: "[[D12 - Observability]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "SLO"
  - "SLI"
  - "Error budget"
  - "Burn rate"
  - "Alertmanager routing"
  - "Alert fatigue"
tags: [devops, observability, slo, alerting, alertmanager]
category: DevOps Roadmap
verified: 2026-12-17
---

# SLOs & Alerting That Matters

**Parent:** [[D12 - Observability]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> An alert should wake someone only when users are hurt or soon will be, and it should tell them where to start. Alerts on CPU above 80% do neither. Service level objectives (SLOs) turn "users are hurt" into a number, and burn-rate alerts fire when that number is at risk, fast for a sudden outage and slower for a slow leak. This note defines an SLO for the shop's checkout, writes multi-window burn-rate alerts, tests them with `promtool`, routes them with Alertmanager, and breaks the service to watch one fire.

> [!abstract] What you will be able to do after this note
> - Define SLIs and SLOs and compute an error budget
> - Write multi-window, multi-burn-rate alerts with recording rules
> - Unit-test alert rules with `promtool test rules`
> - Route, group, inhibit and silence alerts in Alertmanager
> - Write alerts that are actionable: severity, summary, runbook link, no-data alert

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Prometheus Certified Associate (PCA)** | Alerting rules, Alertmanager routing, grouping, inhibition and silences |
> | **OpenTelemetry Certified Associate (OTCA)** | Using telemetry to define service objectives |

---

## 0. Set Up a Practice Area

The Compose stack from [[Instrumenting Services with OpenTelemetry]] with Alertmanager 0.35 and a small webhook receiver (`alert-sink`) that prints every notification. Prometheus loads `rules/*.yml` and sends alerts to Alertmanager:

```yaml
# prometheus.yml (part)
rule_files: [/etc/prometheus/rules/*.yml]
alerting:
  alertmanagers: [{static_configs: [{targets: [alertmanager:9093]}]}]
```

`promtool` and `amtool` come inside the Prometheus and Alertmanager images (`docker compose exec alertmanager amtool ...`).

---

## 1. SLI, SLO, Error Budget

> [!model] Mental model: alert on how fast the budget is burning
> An SLO of 99.9% leaves an **error budget** of 0.1% of requests over the window. Burn rate is how fast you spend it: at a burn rate of 1 the budget lasts exactly the window, at 14.4 a 30-day budget lasts about two days. Page a person only for fast burns that threaten the SLO, open a ticket for slow ones, and require a short and a long window to agree so a brief spike does not wake anyone.

| Term | Meaning | Checkout example |
| :--- | :--- | :--- |
| **SLI** (indicator) | A ratio of good events to all events, measured where users feel it | Checkout requests that did not return 5xx / all checkout requests |
| **SLO** (objective) | The target for the SLI over a window | 99.5% over 30 days |
| **Error budget** | 100% minus the SLO: how much failure is allowed | 0.5% of requests, about 3.6 hours of full outage in 30 days |
| **SLA** (agreement) | A contract with penalties; looser than the SLO | 99% or money back |

Good SLIs:

- **Availability:** share of requests not failing with a server error.
- **Latency:** share of requests faster than a threshold (from histogram buckets: `le="0.3"` / count). Not "average latency".
- **Freshness, correctness, throughput** for pipelines and batch jobs.

The budget is a decision tool: with budget left, ship features and take risks; with the budget spent, slow down releases and spend time on reliability. That is why 100% is the wrong target: it leaves no room to change anything.

**Practice:**

- [ ] Define an availability and a latency SLI for one service, and an SLO with its error budget in minutes

---

## 2. Burn Rate

**Burn rate** = how fast you use the budget compared with the steady rate that would use exactly all of it in the window. Error ratio / budget:

- error ratio 0.5% = burn rate 1: the budget lasts exactly 30 days.
- error ratio 7.2% = burn rate 14.4: 2% of the monthly budget gone in 1 hour, all of it in about 2 days.

A single threshold does not work: `error_ratio > 0.5%` over 5 minutes pages on every blip; over 30 days it fires a week late. The standard answer (Google SRE workbook) is **multi-window, multi-burn-rate**:

| Severity | Burn rate | Long window | Short window | Budget used when it fires |
| :--- | :--- | :--- | :--- | :--- |
| Page | 14.4 | 1 h | 5 m | 2% |
| Page | 6 | 6 h | 30 m | 5% |
| Ticket | 1 | 3 d | 6 h | 10% |

The **long window** makes sure enough budget is really burning; the **short window** makes the alert resolve quickly once the problem is fixed (otherwise the 1-hour ratio keeps it firing for an hour after recovery).

Try it: pick an SLO and an error rate and see how fast the budget burns and which alert would fire.

```explore slo
```

---

## 3. The Rules

Recording rules for the SLI at each window, then the alerts. SLO 99.5%, so the budget is 0.005:

```yaml
# rules/shop.yml (continued from the recording rules in the PromQL note)
      - record: slo:checkout_errors:ratio_rate5m
        expr: |
          sum by (service_name) (rate(http_server_request_duration_seconds_count{http_route="/checkout",http_response_status_code=~"5.."}[5m]))
          / sum by (service_name) (rate(http_server_request_duration_seconds_count{http_route="/checkout"}[5m]))
      # the same for [30m], [1h] and [6h]: slo:checkout_errors:ratio_rate30m, _rate1h, _rate6h

  - name: shop-api-slo-alerts
    rules:
      - alert: CheckoutErrorBudgetFastBurn
        expr: slo:checkout_errors:ratio_rate1h > (14.4 * 0.005) and slo:checkout_errors:ratio_rate5m > (14.4 * 0.005)
        for: 2m
        labels: {severity: page}
        annotations:
          summary: "Checkout is burning its 30-day error budget 14x too fast"
          description: "1h error ratio {{ $value | humanizePercentage }}. At this rate the budget is gone in about 2 days."
          runbook_url: "https://runbooks.example.internal/shop-api/checkout-errors"
      - alert: CheckoutErrorBudgetSlowBurn
        expr: slo:checkout_errors:ratio_rate6h > (6 * 0.005) and slo:checkout_errors:ratio_rate30m > (6 * 0.005)
        for: 15m
        labels: {severity: ticket}
        annotations:
          summary: "Checkout is burning its error budget 6x too fast"
          runbook_url: "https://runbooks.example.internal/shop-api/checkout-errors"
      - alert: ShopApiNoTelemetry
        expr: absent_over_time(target_info{job="shop-api"}[5m])
        for: 5m
        labels: {severity: page}
        annotations:
          summary: "No telemetry from shop-api for 5 minutes"
          runbook_url: "https://runbooks.example.internal/shop-api/no-telemetry"
```

(The slow burn here is a ticket, not a page, to show routing. Many teams page on both.)

Every alert has:

- **`for:`** so one bad evaluation does not notify (the alert is *pending* until the condition has held that long).
- **`severity`** that routing uses: `page` wakes someone, `ticket` goes to a queue.
- **`summary`** that says what is wrong for whom, and a **`runbook_url`** with the first steps ([[Incident Response & Runbooks]]).
- A partner **no-data alert**. A burn-rate alert cannot fire when there are no requests to compute a ratio from (Section 6 shows it).

**SLO tooling:** writing these by hand for many services is tedious. **Sloth** and **Pyrra** generate the recording rules and alerts from a short SLO spec, and the **OpenSLO** format describes SLOs vendor-neutrally. They produce the same kind of rules as above.

**Practice:**

- [ ] Write recording rules for the SLI at 5m, 30m, 1h and 6h
- [ ] Write fast-burn and slow-burn alerts with `for`, severity, summary and runbook link
- [ ] Write a no-data alert

---

## 4. Test the Rules Before Production

`promtool test rules` feeds synthetic series to your rules and checks which alerts fire, with which labels and annotations:

```yaml
# shop_test.yml
rule_files: [rules/shop.yml]
evaluation_interval: 1m
tests:
  - interval: 1m
    input_series:
      # 10 requests/s, 2 of them failing: a 20% error ratio
      - series: 'http_server_request_duration_seconds_count{service_name="shop-api",http_route="/checkout",http_response_status_code="200"}'
        values: '0+480x120'
      - series: 'http_server_request_duration_seconds_count{service_name="shop-api",http_route="/checkout",http_response_status_code="502"}'
        values: '0+120x120'
      - series: 'target_info{job="shop-api"}'
        values: '1x120'
    alert_rule_test:
      - eval_time: 70m
        alertname: CheckoutErrorBudgetFastBurn
        exp_alerts:
          - exp_labels: {severity: page, service_name: shop-api}
            exp_annotations:
              summary: "Checkout is burning its 30-day error budget 14x too fast"
              description: "1h error ratio 20%. At this rate the budget is gone in about 2 days."
              runbook_url: "https://runbooks.example.internal/shop-api/checkout-errors"
      - eval_time: 70m
        alertname: ShopApiNoTelemetry
        exp_alerts: []
```

`'0+480x120'` means start at 0 and add 480 every minute for 120 minutes (8 per second). Run it in CI next to `promtool check rules`:

```bash
promtool test rules shop_test.yml
```

```text
Processing test file: shop_test.yml
  SUCCESS
```

When a test fails, it prints what it expected and what it got:

```text
  FAILED:
    alertname: CheckoutErrorBudgetFastBurn, time: 1h10m,
        exp:[ 0: Labels:{alertname="CheckoutErrorBudgetFastBurn", service_name="shop-api", severity="ticket"} ... ]
        got:[ 0: Labels:{alertname="CheckoutErrorBudgetFastBurn", service_name="shop-api", severity="page"} ... ]
```

**Practice:**

- [ ] Unit-test the alerts with `promtool test rules` and make one test fail on purpose

---

## 5. Alertmanager: Route, Group, Inhibit, Silence

Prometheus decides *that* an alert fires; Alertmanager decides *who hears about it and how often*.

```yaml
# alertmanager.yml
route:
  receiver: default
  group_by: [alertname, service_name]
  group_wait: 10s          # wait for more alerts of the same group before the first notification
  group_interval: 1m       # wait before notifying about changes in a group
  repeat_interval: 4h      # re-send while still firing
  routes:
    - matchers: [severity="page"]
      receiver: oncall
receivers:
  - name: default
    webhook_configs: [{url: http://alert-sink:9000/default}]
  - name: oncall
    webhook_configs: [{url: http://alert-sink:9000/oncall}]
inhibit_rules:
  - source_matchers: [severity="page"]
    target_matchers: [severity="ticket"]
    equal: [service_name]
```

- **Routes** are a tree; an alert goes to the first matching child (add `continue: true` to keep matching). Real receivers are PagerDuty, Opsgenie, Slack, email, or webhooks.
- **Grouping** turns 50 pods failing into one notification listing 50 alerts.
- **Inhibition**: while a page fires for a service, its tickets are muted. Classic use: "datacenter down" inhibits every per-host alert there.
- **Silences** mute alerts temporarily by matchers, for maintenance or a known incident. They expire; always write who and why.

Check and test it:

```bash
amtool check-config alertmanager.yml
amtool config routes test --config.file=alertmanager.yml severity=page
```

```text
Checking 'alertmanager.yml'  SUCCESS
Found:
 - global config
 - route
 - 1 inhibit rules
 - 2 receivers
 - 0 templates

oncall
```

**Practice:**

- [ ] Route pages and tickets to different receivers, add an inhibit rule, test routes with `amtool`

---

## 6. Break It and Watch

The app normally fails 0.5% of checkouts, exactly the budget. Raise it to 25%:

```bash
ERROR_RATE=0.25 docker compose up -d shop-api
```

Four minutes later, Prometheus at `/api/v1/alerts`:

```text
CheckoutErrorBudgetFastBurn firing  05:45:43
CheckoutErrorBudgetSlowBurn pending 05:45:13
slo:checkout_errors:ratio_rate5m{service_name="shop-api"} 0.2070
slo:checkout_errors:ratio_rate1h{service_name="shop-api"} 0.1521
```

The 5-minute ratio is near the real 25% (the restart briefly lowered it); the 1-hour ratio still includes the healthy minutes before. Both are above 7.2%, the condition held for 2 minutes, so the fast burn fires. The slow burn is pending its 15 minutes. The receiver got:

```text
/oncall firing   CheckoutErrorBudgetFastBurn severity=page Checkout is burning its 30-day error budget 14x too fast
```

On call acknowledges and silences it while working on it:

```bash
amtool --alertmanager.url=http://localhost:9093 silence add alertname=CheckoutErrorBudgetFastBurn \
  --duration=1h --comment="payments vendor incident INC-1234" --author=lab
amtool --alertmanager.url=http://localhost:9093 silence query
```

```text
ID                                    Matchers                                 Ends At                  Created By  Comment
29fa99f8-cc9e-4530-a084-902cf5cd05e3  alertname="CheckoutErrorBudgetFastBurn"  2026-12-17 06:48:24 UTC  lab         payments vendor incident INC-1234
```

Then the app was stopped entirely. Seven minutes later:

```text
CheckoutErrorBudgetSlowBurn pending
ShopApiNoTelemetry pending
```

The fast burn is gone: no requests, no 5-minute ratio, nothing to compare. A total outage made the error alert *resolve*. Only the no-data alert catches it (and the slow burn, until its 30-minute window empties too).

**Practice:**

- [ ] Break a service, watch the alert go pending then firing, silence it, fix it, watch it resolve

---

## 7. Alerts That Matter

- **Page on symptoms, not causes.** Users see errors and latency, not CPU. Cause metrics (disk 90% full, certificate expiring in 14 days) become tickets, unless they predict a symptom soon (disk full in 4 hours: page).
- **Every page needs an action.** If the answer is "wait and see", it is not a page.
- **Review alerts regularly.** Count pages per week; delete or demote alerts nobody acted on.
- **Do not alert on everything that has a dashboard.** Dashboards are for diagnosis; alerts are for interrupts.
- **Watch the watchers.** A "dead man's switch" (an always-firing alert, `vector(1)`, sent to an external service that pages when it stops arriving) catches a dead Prometheus or Alertmanager.

---

## 8. What You Will Stumble Upon at Work

- **Hundreds of alerts nobody reads**, so the real one is missed. Start with SLO alerts and delete the rest.
- **Alerts with no runbook** and a summary like `HighErrorRate`.
- **Flapping** alerts with no `for:` or with a threshold right at the normal level.
- **An outage that paged nobody** because the error-ratio alert had no data. Add the no-data alert.
- **Silences that never end** (set for 30 days and forgotten) hiding a new problem.
- **SLOs nobody agreed to**: set them with the product owner, from real user expectations and past data.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Why is one alert firing and the other pending?
> ```text
> CheckoutErrorBudgetFastBurn firing  05:45:43
> CheckoutErrorBudgetSlowBurn pending 05:45:13
> slo:checkout_errors:ratio_rate5m{service_name="shop-api"} 0.2070
> slo:checkout_errors:ratio_rate1h{service_name="shop-api"} 0.1521
> ```
> Both conditions are true (ratios far above 7.2% and 3%), but each alert waits its `for:` time: 2 minutes for the fast burn, which has passed, and 15 minutes for the slow burn, which has not. Pending alerts are not sent to Alertmanager.

> [!output] The service is completely down. Where did the fast-burn alert go?
> ```text
> CheckoutErrorBudgetSlowBurn pending
> ShopApiNoTelemetry pending
> ```
> With no requests the error ratio has no value, so the fast-burn condition is not true and the alert resolved. The no-data alert (`absent_over_time`) catches the outage. Every SLO alert needs that partner.

> [!output] What did this test catch?
> ```text
> exp:[ 0: Labels:{alertname="CheckoutErrorBudgetFastBurn", service_name="shop-api", severity="ticket"} ... ]
> got:[ 0: Labels:{alertname="CheckoutErrorBudgetFastBurn", service_name="shop-api", severity="page"} ... ]
> ```
> The alert fired as expected, but with `severity="page"` where the test expected `ticket`. Either the rule or the test is wrong; in a team, this is the review question "should this wake someone?". Severity drives routing, so it is worth a test.

---

## Self-Check Questions

> [!question]- 1. Your SLO is 99.9% over 30 days. How much full downtime is that, and what error ratio is a burn rate of 14.4?
> 0.1% of 30 days is about 43 minutes. A burn rate of 14.4 is an error ratio of 1.44%.

> [!question]- 2. Why does a burn-rate alert need both a long and a short window?
> The long window proves enough budget is really being spent (no paging on blips). The short window makes the alert stop soon after recovery, instead of staying on until the long window forgets the bad period.

> [!question]- 3. What is the difference between inhibition and a silence?
> Inhibition is a rule in the config: while one alert fires, matching others are muted automatically. A silence is a temporary manual mute, created during maintenance or an incident, that expires.

> [!question]- 4. Disk 85% full: page or ticket?
> Ticket, unless the growth rate says it will be full soon (`predict_linear(node_filesystem_avail_bytes[6h], 4*3600) < 0` is a page). A page needs urgency and an action.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Check rules | `promtool check rules rules/*.yml` |
| Unit-test rules | `promtool test rules tests/*.yml` |
| Firing alerts | `curl -s localhost:9090/api/v1/alerts` |
| Check Alertmanager config | `amtool check-config alertmanager.yml` |
| Which receiver? | `amtool config routes test --config.file=alertmanager.yml severity=page` |
| Alerts in Alertmanager | `amtool --alertmanager.url=http://localhost:9093 alert query` |
| Silence | `amtool silence add alertname=X --duration=1h --comment="why" --author=me` |
| Expire a silence | `amtool silence expire <id>` |
| Budget left (rough) | `1 - (slo:x:ratio_rate30d / 0.005)` |

---

## Connections

- **Parent:** [[D12 - Observability]]
- **Before this:** [[Logs and Traces with Loki & Tempo]]
- **Related:** [[Monitoring]], [[Incident Response & Runbooks]], [[D14 - Reliability and Incident Response]], [[Deployment Strategies & Progressive Delivery]]
- **Where this leads:** [[Dashboards, Profiling & Observing LLM Services]]
