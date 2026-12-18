---
title: "Logs and Traces with Loki & Tempo"
parent: "[[D12 - Observability]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "Grafana Loki"
  - "LogQL"
  - "Grafana Tempo"
  - "TraceQL"
  - "Distributed tracing"
  - "Structured metadata"
tags: [devops, observability, loki, tempo, logql, traceql]
category: DevOps Roadmap
verified: 2026-12-17
---

# Logs and Traces with Loki & Tempo

**Parent:** [[D12 - Observability]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Centralized Logging]] shipped host logs to Loki with Vector and explained why labels must stay few. Here the logs come from an application over OTLP, already carrying trace IDs, and they sit next to the traces in Tempo. This note queries both: LogQL for logs, TraceQL for traces, and the jump from an error log to the trace of that request and back.

> [!abstract] What you will be able to do after this note
> - Explain how Loki stores OTLP logs: labels, structured metadata and the line
> - Write LogQL filters, parsers and metric queries
> - Find traces with TraceQL by status, duration and attributes
> - Read a trace tree and find the slow or failing span
> - Move from a metric to a trace to a log, and set it up in Grafana

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **OpenTelemetry Certified Associate (OTCA)** | Traces and spans, context propagation, logs data model |
> | **Prometheus Certified Associate (PCA)** | Observability concepts: how metrics, logs and traces complement each other |

---

## 0. Set Up a Practice Area

The Compose stack from [[Instrumenting Services with OpenTelemetry]]: the Collector sends logs to Loki 3.7 (`http://localhost:3100`) and traces to Tempo 3.1 (`http://localhost:3200`). Tempo's config is short:

```yaml
# tempo.yaml
stream_over_http_enabled: true
server: {http_listen_port: 3200}
distributor:
  receivers:
    otlp:
      protocols:
        grpc: {endpoint: 0.0.0.0:4317}
storage:
  trace:
    backend: local            # s3, gcs or azure in production
    local: {path: /var/tempo/traces}
    wal: {path: /var/tempo/wal}
```

Loki needs `allow_structured_metadata: true` in `limits_config` (the default in Loki 3) and the `tsdb` index with schema `v13`.

`logcli` and `tempo-cli` exist; the queries below use the HTTP APIs with `curl`, which work everywhere.

---

## 1. How OTLP Logs Land in Loki

> [!model] Mental model: pick the streams by label, then search inside them
> Loki indexes only the **labels** of a log stream, not the text of each line. A LogQL query therefore first selects streams with labels, which is cheap, then filters and parses lines inside them, which is work. Keep labels few and low-cardinality, and put per-request details like a trace ID in structured metadata. A trace ID in a log line is the bridge from "this failed" to the exact trace in Tempo.

```flow
dir: right
title: How a LogQL query runs
{service="api"} | label index: picks streams
->
line filter: "error" | scans lines in those streams
->
parser: json | extracts fields
->
results | trace_id links to Tempo
```

Loki indexes only **labels**; everything else is stored compressed and scanned at query time. For OTLP, Loki turns a few **resource attributes** into labels by default (`service_name`, `service_namespace`, `deployment_environment_name`, `k8s_*` names and some others) and stores the remaining attributes as **structured metadata**: key-value pairs next to each line, filterable but not indexed.

```bash
curl -s localhost:3100/loki/api/v1/labels
```

```text
{"status":"success","data":["deployment_environment_name","service_instance_id","service_name"]}
```

One log record from the app as Loki returns it (stream and metadata merged, shortened):

```text
service_name=shop-api  deployment_environment_name=lab  severity_text=ERROR  detected_level=error
scope_name=shop.api  order_amount=40.53
trace_id=c75e59d7e6661122a25c5d0cdd4e9881  span_id=fd926102186ec298
| checkout failed: card processor returned 502
```

The `extra={"order.amount": ...}` from Python became `order_amount`; the trace and span IDs came from the SDK. The `trace_id` is metadata, not a label: one label value per request would destroy Loki's index (the same cardinality rule as for Prometheus).

**Practice:**

- [ ] List Loki's labels and explain why `trace_id` is not one of them

---

## 2. LogQL

A query starts with a **stream selector** on labels, then a pipeline:

```logql
{service_name="shop-api"} |= "checkout failed"
{service_name="shop-api"} | severity_text="ERROR"
{service_name="shop-api"} | severity_text="ERROR" | order_amount > 100
{service_name="shop-api"} |~ "timeout|refused" != "healthz"
```

| Stage | Does |
| :--- | :--- |
| `\|= "x"`, `!= "x"`, `\|~ "re"`, `!~ "re"` | Line filters: fastest, run them first |
| `\| json`, `\| logfmt`, `\| pattern "<ip> - <_> <status>"`, `\| regexp` | Parse the line into fields |
| `\| field="v"`, `\| field > 100` | Filter on structured metadata or parsed fields |
| `\| line_format "{{.order_amount}} {{__line__}}"` | Rewrite the output line |
| `\| drop x`, `\| keep a, b` | Remove or keep fields |

**Metric queries** wrap a log query in a range function, like PromQL:

```logql
sum by (severity_text) (rate({service_name="shop-api"}[2m]))
```

```text
{severity_text="ERROR"} 0.0167
{severity_text="INFO"} 8.97
```

Other functions: `count_over_time`, `bytes_over_time`, and `unwrap` to take a number from a field (`avg_over_time({...} | json | unwrap duration_ms [5m])`). Loki can evaluate such queries as **alerting and recording rules** through its ruler, so "more than 10 checkout failures a minute" can alert even where there is no metric.

**Performance rules:** select the smallest set of streams with labels, put line filters before parsers, keep time ranges short. A query that starts with `{deployment_environment_name="lab"}` and parses JSON scans every line of the environment.

**Practice:**

- [ ] Write a LogQL query for ERROR lines and one for error lines per minute by severity
- [ ] Filter logs on a structured metadata field with a number comparison

---

## 3. Traces in Tempo

Tempo stores whole traces in object storage, indexed by trace ID, with columnar (Parquet) blocks that **TraceQL** can search.

```traceql
{ resource.service.name = "shop-api" && status = error }
{ name = "payments.charge" && duration > 500ms }
{ span.gen_ai.request.model = "large-model" && duration > 500ms }
{ span.http.response.status_code >= 500 } >> { name = "payments.charge" }
```

```bash
curl -s -G localhost:3200/api/search \
  --data-urlencode 'q={ name = "payments.charge" && duration > 500ms }' --data-urlencode limit=3
```

```text
5d6e80d2d918704a539e9613b5ca7dde GET /checkout 866 ms
243371ced675153159518cb3ee74c236 GET /checkout 840 ms
334082058f02c2ee05f273fccb268c0b GET /checkout 835 ms
```

- `resource.` attributes describe the process, `span.` attributes the operation; `.x` searches both.
- Intrinsics: `name`, `status`, `duration`, `kind`, `trace:rootService`, `trace:duration`.
- `>>` means "descendant of", `>` "child of", `&&` across spansets "both exist in the trace".
- Aggregates: `{ ... } | count() > 3`, `| avg(duration) > 1s`, and with metrics queries `{ ... } | rate() by (resource.service.name)`.

Fetch one trace:

```bash
curl -s localhost:3200/api/v2/traces/5d6e80d2d918704a539e9613b5ca7dde
```

The slow request, as a tree (span ID, parent, name, duration, status):

```text
dff442f66e367a72 parent=-                GET /checkout        866.5ms UNSET  {'http.response.status_code': '200', 'http.route': '/checkout'}
d777c892eaa24a94 parent=dff442f66e367a72 inventory.reserve      9.2ms UNSET
75bad20b725f95ab parent=dff442f66e367a72 payments.charge      856.1ms UNSET
```

Read it top-down: the request took 866 ms, the payment call 856 ms of it. The payment provider is slow, not your code or the database.

> [!note] Lab detail: IDs in the v2 API
> The `/api/v2/traces/` JSON encodes span and trace IDs in base64 (`/ZJhAhhu...`), not hex. Convert with `base64 -d | xxd -p` when you want to match them to the hex `span_id` in logs. Grafana does this for you.

**Practice:**

- [ ] Find failed and slow traces with TraceQL
- [ ] Read a trace tree and name the span responsible for the latency

---

## 4. From Metric to Trace to Log

The workflow during an incident:

1. **Metric:** the error ratio for `/checkout` is up (alert or dashboard).
2. **Trace:** TraceQL `{ resource.service.name = "shop-api" && status = error }`, or click an **exemplar** dot on the latency graph. Open one trace:

   ```text
   622ded6dbce51f55 parent=fd926102186ec298 inventory.reserve      7.9ms UNSET
   961691c21321bb2d parent=fd926102186ec298 payments.charge       29.3ms STATUS_CODE_ERROR RuntimeError: card processor returned 502
   fd926102186ec298 parent=-                GET /checkout         38.9ms STATUS_CODE_ERROR card processor returned 502 {'error.type': '502', ...}
   ```

   The error starts in `payments.charge` and propagates to the HTTP span.
3. **Log:** query Loki for the trace: `{service_name="shop-api"} | trace_id="c75e59d7e6661122a25c5d0cdd4e9881"`. The error log line has `span_id=fd926102186ec298`: written inside the HTTP span, after the exception came back from `payments.charge`.

In Grafana the links are configured on the datasources:

```yaml
# grafana/provisioning/datasources/ds.yaml
apiVersion: 1
datasources:
  - name: Prometheus
    uid: prom
    type: prometheus
    url: http://prometheus:9090
    jsonData:
      exemplarTraceIdDestinations: [{name: trace_id, datasourceUid: tempo}]
  - name: Loki
    uid: loki
    type: loki
    url: http://loki:3100
    jsonData:
      derivedFields:
        - {name: trace, matcherType: label, matcherRegex: trace_id, datasourceUid: tempo, url: "$${__value.raw}"}
  - name: Tempo
    uid: tempo
    type: tempo
    url: http://tempo:3200
    jsonData:
      tracesToLogsV2: {datasourceUid: loki, filterByTraceID: true}
```

`derivedFields` turns the `trace_id` field of a log into a button that opens Tempo; `tracesToLogsV2` adds a "Logs for this span" button to every span. (`$$` escapes the `$` in provisioning files.)

> [!warning] Not run in the lab
> The links were provisioned and Grafana listed the three datasources, but clicking through them was not tested in a browser in this lab. The same correlation was done with the APIs above.

**Practice:**

- [ ] Go from an error log line to its trace and from a span to its logs

---

## 5. Retention and Cost

| | Metrics | Logs | Traces |
| :--- | :--- | :--- | :--- |
| Volume | Low, fixed per series | Grows with traffic and verbosity | Grows with traffic; sample it |
| Typical retention | 15 days local, months in long-term storage (Mimir, Thanos) | 7-30 days | 3-14 days |
| Cost lever | Cardinality | Log level, dropping noisy lines, labels | Sampling, span count |

Drop health-check logs and spans in the Collector (`filter` processor) before they cost storage. Keep DEBUG off in production unless you can switch it per service at runtime.

---

## 6. What You Will Stumble Upon at Work

- **"Maximum active stream limit exceeded"** in Loki after someone made `trace_id` or `pod_ip` a label.
- **Queries that time out** because they select a whole environment and then grep.
- **Traces that end at the load balancer** or at a queue: the context was not propagated. Look for a new root span with no parent where you expect a child.
- **Logs with no trace ID** because they are written outside any request (startup, background jobs): give jobs their own spans.
- **Clock skew** between hosts making child spans start before their parent in the waterfall.
- **Developers grepping one pod with `kubectl logs`** during an incident while the logs of all pods are in Loki.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Where did the 866 ms go?
> ```text
> dff442f66e367a72 parent=-                GET /checkout        866.5ms UNSET  {'http.response.status_code': '200'}
> d777c892eaa24a94 parent=dff442f66e367a72 inventory.reserve      9.2ms UNSET
> 75bad20b725f95ab parent=dff442f66e367a72 payments.charge      856.1ms UNSET
> ```
> Almost all of it in `payments.charge`, the call to the payment provider. The request succeeded (200, status UNSET), it was just slow. Look at the provider's latency and your timeout, not at your own code.

> [!output] Which span failed first, and which log line belongs to this trace?
> ```text
> 961691c21321bb2d parent=fd926102186ec298 payments.charge       29.3ms STATUS_CODE_ERROR RuntimeError: card processor returned 502
> fd926102186ec298 parent=-                GET /checkout         38.9ms STATUS_CODE_ERROR card processor returned 502
> ```
> `payments.charge` raised the error; the HTTP span (the root) got it and returned 502. The matching log line is the one with `trace_id=c75e59d7...` and `span_id=fd926102186ec298`: written in the root span's handler after catching the exception.

> [!output] Is this ratio of log lines a problem?
> ```text
> {severity_text="ERROR"} 0.0167
> {severity_text="INFO"} 8.97
> ```
> One error line a minute against about nine info lines a second: about 0.2% of lines, consistent with the 0.5% failure rate set in the lab (each checkout writes one line, each recommendation none). Compare it with the error ratio from metrics, which is the number to alert on.

---

## Self-Check Questions

> [!question]- 1. Why is `trace_id` stored as structured metadata in Loki and not as a label?
> Labels define streams and are indexed. One value per request would create millions of tiny streams. Structured metadata is stored with each line and can still be filtered on.

> [!question]- 2. Write a TraceQL query for checkout requests where the payment span took over half a second.
> `{ name = "GET /checkout" } >> { name = "payments.charge" && duration > 500ms }`, or just `{ name = "payments.charge" && duration > 500ms }`.

> [!question]- 3. A trace shows the frontend span and then nothing. The backend logs show the request. What is wrong?
> The trace context did not reach the backend, or the backend started a new trace: a proxy dropped `traceparent`, the backend is not instrumented, or the propagators differ. Look for the backend's spans as a separate root trace at the same time.

> [!question]- 4. Why put line filters before `| json` in LogQL?
> A line filter is a cheap string search that discards most lines; parsing JSON is expensive. Parse only what is left.

---

## Quick Cheat Sheet

| Task | Query |
| :--- | :--- |
| Lines containing text | `{service_name="shop-api"} \|= "failed"` |
| By severity | `{service_name="shop-api"} \| severity_text="ERROR"` |
| Parse JSON and filter | `{app="x"} \|= "status" \| json \| status >= 500` |
| Lines per second | `sum by (severity_text) (rate({service_name="shop-api"}[5m]))` |
| Logs of one trace | `{service_name="shop-api"} \| trace_id="<id>"` |
| Failed traces | `{ resource.service.name = "shop-api" && status = error }` |
| Slow spans | `{ name = "payments.charge" && duration > 500ms }` |
| Loki labels | `curl -s localhost:3100/loki/api/v1/labels` |
| One trace | `curl -s localhost:3200/api/v2/traces/<id>` |

---

## Connections

- **Parent:** [[D12 - Observability]]
- **Before this:** [[PromQL, Histograms & Recording Rules]]
- **Related:** [[Centralized Logging]], [[Reading & Filtering Logs]], [[System Logging]]
- **Where this leads:** [[SLOs & Alerting That Matters]]
