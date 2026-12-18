---
title: "Instrumenting Services with OpenTelemetry"
parent: "[[D12 - Observability]]"
order: 1
status: sub-node
difficulty: hard
aliases:
  - "OpenTelemetry"
  - "OTel"
  - "OpenTelemetry Collector"
  - "OTLP"
  - "Semantic conventions"
tags: [devops, observability, opentelemetry, otlp]
category: DevOps Roadmap
verified: 2026-12-17
---

# Instrumenting Services with OpenTelemetry

**Parent:** [[D12 - Observability]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Monitoring]] showed Prometheus scraping exporters on hosts. Applications are different: you want to know what each request did, not only how busy the machine was. OpenTelemetry (OTel) is the vendor-neutral standard for that. One SDK in the app produces traces, metrics and logs; one protocol (OTLP) carries them; one Collector receives, processes and forwards them to whatever backend you use. This note instruments a small Python shop API, runs a Collector, and sends the three signals to Tempo, Prometheus and Loki.

> [!abstract] What you will be able to do after this note
> - Explain traces, spans, metrics and logs, and how context links them
> - Instrument a service with zero-code auto-instrumentation and add manual spans and metrics
> - Configure the SDK with standard `OTEL_*` environment variables
> - Build an OpenTelemetry Collector pipeline: receivers, processors, exporters
> - Use semantic conventions so dashboards and queries work across services

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **OpenTelemetry Certified Associate (OTCA)** | Fundamentals of observability, the OTel API and SDK, the Collector, debugging pipelines |
> | **Prometheus Certified Associate (PCA)** | Instrumentation and exporters: how application metrics reach Prometheus |

---

## 0. Set Up a Practice Area

A Docker Compose stack on one machine. Everything in this spine was run with these versions:

| Component | Image or package |
| :--- | :--- |
| App | `python:3.12-slim`, Flask 3.1.3, `opentelemetry-distro` 0.67b1, `opentelemetry-exporter-otlp` 1.46.1 |
| Collector | `otel/opentelemetry-collector-contrib:0.167.0` |
| Metrics | `prom/prometheus:v3.17.0`, `prom/alertmanager:v0.35.1` |
| Logs, traces | `grafana/loki:3.7.11`, `grafana/tempo:3.1.2` |
| Dashboards | `grafana/grafana:13.3.3` |

```bash
mkdir -p ~/obs/app && cd ~/obs
```

The app (`app/app.py`) has a `/checkout` route that reserves stock and charges a card, failing at a rate set by `ERROR_RATE` and sleeping an extra 0.8 s at `SLOW_RATE`, and a `/recommend` route that pretends to call an LLM. A `load` container calls it a few times per second.

---

## 1. Three Signals and the Context Between Them

> [!model] Mental model: one producer, one pipe, one sorting office
> The SDK inside your app **produces** all three signals and stamps them with the same trace context. OTLP is the **pipe** that carries them. The Collector is the **sorting office**: it receives everything, can batch, filter or enrich it, and sends each signal to the backend that stores it. Changing backends means changing the Collector's config, not your code.

```flow
dir: right
title: How telemetry travels from the app to storage
app + OTel SDK | traces, metrics, logs
-> OTLP
Collector | receivers, processors, exporters
->
Tempo, Prometheus, Loki | one backend per signal
```

| Signal | Answers | Example |
| :--- | :--- | :--- |
| **Metrics** | How much, how often, how fast, in aggregate | 4 checkouts/s, p95 74 ms, 0.5% errors |
| **Traces** | Where the time went in one request, across services | `GET /checkout` 866 ms, of which `payments.charge` 856 ms |
| **Logs** | What exactly happened, in words | `checkout failed: card processor returned 502` |

A **trace** is a tree of **spans**. Each span has a name, start and end time, attributes, a status, and the IDs that place it in the tree: a `trace_id` shared by the whole request and its own `span_id` plus its parent's. The **context** (trace and span ID) travels between services in the W3C `traceparent` HTTP header, and inside a process the SDK keeps it as the "current span".

The point of OTel is that the three signals share that context. A log line written inside a span carries its `trace_id` and `span_id`; a histogram can carry an **exemplar** pointing to a trace. You go from "error rate is up" (metric) to one failing request (trace) to the exact error (log) without guessing.

**Resource attributes** describe who sent the telemetry: `service.name`, `service.version`, `deployment.environment.name`, `host.name`, `k8s.pod.name`. Every signal from a process carries the same resource.

**Practice:**

- [ ] Write a log line inside a span and find its `trace_id` in the log backend
- [ ] Find the Collector's accepted and sent counters for each signal

---

## 2. Zero-Code Instrumentation

Most languages have an agent or wrapper that instruments common libraries (HTTP servers and clients, database drivers, message queues) without code changes. For Python:

```dockerfile
FROM python:3.12-slim
RUN pip install --no-cache-dir flask==3.1.3 opentelemetry-distro==0.67b1 opentelemetry-exporter-otlp==1.46.1 \
 && opentelemetry-bootstrap -a install
COPY app.py /app/app.py
WORKDIR /app
USER 10001
ENV OTEL_SERVICE_NAME=shop-api \
    OTEL_TRACES_EXPORTER=otlp OTEL_METRICS_EXPORTER=otlp OTEL_LOGS_EXPORTER=otlp \
    OTEL_EXPORTER_OTLP_PROTOCOL=grpc \
    OTEL_SEMCONV_STABILITY_OPT_IN=http \
    OTEL_METRIC_EXPORT_INTERVAL=10000
CMD ["opentelemetry-instrument", "flask", "--app", "app", "run", "--host", "0.0.0.0", "--port", "8080"]
```

- `opentelemetry-bootstrap -a install` looks at the installed packages and installs the matching instrumentation (here Flask, logging and others).
- `opentelemetry-instrument` wraps the start command, sets up the SDK from the environment, and patches the libraries.

| Variable | Purpose |
| :--- | :--- |
| `OTEL_SERVICE_NAME` | The `service.name` resource attribute. Always set it; otherwise you get `unknown_service` |
| `OTEL_RESOURCE_ATTRIBUTES` | More resource attributes: `service.version=1.4.0,deployment.environment.name=prod` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Where to send: the Collector, `http://otel-collector:4317` for gRPC, `:4318` for HTTP |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `grpc` or `http/protobuf` |
| `OTEL_TRACES_SAMPLER` | `parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` keeps 10% of traces |
| `OTEL_SEMCONV_STABILITY_OPT_IN` | `http` switches old HTTP metric names to the stable ones (below) |

These variables are the same in every language SDK, which is why platform teams can set them in a Helm chart or a Kubernetes operator (the OpenTelemetry Operator injects them with an `Instrumentation` resource).

> [!note] Lab detail: two things that changed in recent releases
> **Logs.** Older guides set `OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED=true`. With SDK 1.46 the app started, sent traces and metrics, and sent no logs at all. Its own output said why:
> ```text
> OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED is no longer supported. To export standard library logs, install opentelemetry-instrumentation-logging and unset OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED.
> ```
> Removing the variable fixed it (`opentelemetry-bootstrap` had already installed the logging instrumentation). The app's own logger also needs a level of INFO, or `log.info()` lines never reach the handler.
>
> **HTTP metric names.** Without `OTEL_SEMCONV_STABILITY_OPT_IN=http`, the Flask instrumentation still produced the old `http_server_duration_milliseconds` histogram. With it, the stable `http_server_request_duration_seconds` with `http_route` and `http_response_status_code` labels. Dashboards from the community expect the stable names.

**Practice:**

- [ ] Run an app with `opentelemetry-instrument` and find its HTTP spans in a trace backend

---

## 3. Manual Spans, Metrics and Logs

Auto-instrumentation gives you a span per HTTP request. Business steps need your own spans, and business numbers need your own metrics:

```python
from opentelemetry import trace, metrics
tracer = trace.get_tracer("shop.api")
meter = metrics.get_meter("shop.api")
log = logging.getLogger("shop.api")
log.setLevel(logging.INFO)

orders = meter.create_counter("shop.orders", unit="{order}", description="Orders placed")

def charge_card(amount):
    with tracer.start_as_current_span("payments.charge") as span:
        span.set_attribute("payment.amount", amount)
        ...                                     # call the payment provider
        if failed:
            raise RuntimeError("card processor returned 502")

@app.get("/checkout")
def checkout():
    with tracer.start_as_current_span("inventory.reserve"):
        ...
    try:
        charge_card(amount)
    except RuntimeError as e:
        log.error("checkout failed: %s", e, extra={"order.amount": amount})
        trace.get_current_span().set_status(trace.Status(trace.StatusCode.ERROR, str(e)))
        return jsonify(error=str(e)), 502
    orders.add(1, {"payment.method": method})
    log.info("order placed", extra={"order.amount": amount})
```

- `start_as_current_span` makes the new span a child of the current one (the HTTP span) and records an exception that escapes it, with status ERROR.
- The log calls are ordinary Python logging. The logging instrumentation turns them into OTel log records with `trace_id`, `span_id`, severity and the `extra` fields as attributes.
- Instruments: **Counter** (only goes up: orders, bytes), **UpDownCounter** (queue length), **Histogram** (durations, sizes: gives percentiles), **Gauge** (a current value: temperature, pool size).

**Attribute rule:** an attribute on a metric becomes a label, and every distinct combination of labels is a separate time series. `payment.method` with two values is fine. A user ID, order ID or URL with IDs in it creates a series per user and can take down Prometheus. Put high-cardinality data on spans and logs, not metrics.

**Practice:**

- [ ] Add one manual span around a business step and one counter with a low-cardinality attribute

---

## 4. Semantic Conventions

Semantic conventions are the standard names for attributes and metrics, so that `http.response.status_code` means the same in a Go service, a Java service and a load balancer.

| Area | Examples |
| :--- | :--- |
| HTTP | `http.request.method`, `http.route`, `http.response.status_code`, metric `http.server.request.duration` (seconds) |
| Database | `db.system.name`, `db.namespace`, `db.operation.name` |
| Resource | `service.name`, `service.version`, `deployment.environment.name`, `k8s.namespace.name` |
| Errors | `error.type` |
| GenAI | `gen_ai.request.model`, `gen_ai.usage.input_tokens`, metric `gen_ai.client.token.usage` |

Prometheus 3 translates OTel names when it receives them: dots become underscores and the unit and `_total` are added, so `http.server.request.duration` (unit `s`) becomes `http_server_request_duration_seconds`, and `shop.orders` becomes `shop_orders_total`. Resource attributes go into a separate `target_info` series, except the ones you promote to labels (Section 5).

---

## 5. The OpenTelemetry Collector

Apps could send straight to backends, but a Collector in between lets you batch, retry, add or remove attributes, sample, and change backends without touching apps. It runs as a sidecar, a DaemonSet on each node (agent), or a central Deployment (gateway), often both: agents on nodes forwarding to a gateway.

```yaml
# otelcol.yaml
receivers:
  otlp:
    protocols:
      grpc: {endpoint: 0.0.0.0:4317}
      http: {endpoint: 0.0.0.0:4318}

processors:
  memory_limiter: {check_interval: 1s, limit_mib: 200}
  resource:
    attributes:
      - {key: deployment.environment.name, value: lab, action: upsert}

exporters:
  otlp_http/prometheus:
    endpoint: http://prometheus:9090/api/v1/otlp
    sending_queue: {batch: {}}
  otlp_http/loki:
    endpoint: http://loki:3100/otlp
    sending_queue: {batch: {}}
  otlp_grpc/tempo:
    endpoint: tempo:4317
    tls: {insecure: true}
    sending_queue: {batch: {}}

service:
  pipelines:
    traces:  {receivers: [otlp], processors: [memory_limiter, resource], exporters: [otlp_grpc/tempo]}
    metrics: {receivers: [otlp], processors: [memory_limiter, resource], exporters: [otlp_http/prometheus]}
    logs:    {receivers: [otlp], processors: [memory_limiter, resource], exporters: [otlp_http/loki]}
  telemetry:
    metrics:
      readers:
        - pull: {exporter: {prometheus: {host: 0.0.0.0, port: 8888}}}
```

- **Receivers** take data in (`otlp`, `prometheus` to scrape, `filelog` to tail files, `hostmetrics`, `k8s_cluster`).
- **Processors** change it in order. `memory_limiter` goes first so the Collector refuses data instead of being killed when it is overloaded. Others: `resource` and `attributes` (add, rename, delete), `transform` (OTTL statements), `filter`, `k8sattributes` (adds pod and namespace), `tail_sampling`.
- **Exporters** send it out. Defining a component does nothing until a pipeline in `service` uses it.
- `telemetry.metrics` exposes the Collector's own metrics on :8888 for Prometheus to scrape.

All three backends here accept OTLP directly: Prometheus 3 with `--web.enable-otlp-receiver` on `/api/v1/otlp`, Loki 3 on `/otlp`, Tempo on the standard OTLP ports. No vendor-specific exporters needed.

On the Prometheus side, in `prometheus.yml`:

```yaml
otlp:
  promote_resource_attributes: [service.name, deployment.environment.name]
storage:
  tsdb:
    out_of_order_time_window: 30m
```

`promote_resource_attributes` turns those resource attributes into labels on every series (`service_name="shop-api"`), so you can filter by service without joining `target_info`. The out-of-order window accepts samples that arrive late through batching.

> [!note] Lab detail: deprecations in Collector 0.167
> The first config used the names found in most guides. The Collector started, worked, and logged:
> ```text
> warn  "otlp" alias is deprecated; use "otlp_grpc" instead
> warn  "otlphttp" alias is deprecated; use "otlp_http" instead
> warn  The batch processor is deprecated. Use exporter-level batching or the queue_batch processor.
> ```
> The config above is the updated one: `otlp_grpc` and `otlp_http` exporters, and batching in each exporter's `sending_queue` instead of a `batch` processor. Read the Collector's warnings after every upgrade; deprecated names are removed later.

**Practice:**

- [ ] Build a Collector config with traces, metrics and logs pipelines and `memory_limiter` first
- [ ] Break the pipeline (wrong exporter endpoint) and find where it breaks from the Collector metrics

---

## 6. Debugging the Pipeline

When data is missing, follow it hop by hop:

1. **App side.** Is the SDK running? Look at the app's own output for exporter errors (connection refused, `unknown_service`, the warning in Section 2).
2. **Collector input.** `otelcol_receiver_accepted_spans`, `_metric_points`, `_log_records` and their `_refused_` twins.
3. **Collector output.** `otelcol_exporter_sent_*` and `otelcol_exporter_send_failed_*`, plus queue size.
4. **Temporarily** add the `debug` exporter (`verbosity: detailed`) to one pipeline to print what passes through. Remove it after.

In the lab, logs were missing. The Collector's metrics showed it at a glance:

```text
otelcol_receiver_accepted_spans{receiver="otlp", transport="grpc"} 874
otelcol_receiver_accepted_metric_points{receiver="otlp", transport="grpc"} 60
otelcol_exporter_sent_spans{exporter="otlp_grpc/tempo"} 874
```

No `log_records` line at all: the Collector never received a single log, so the problem was in the app, not in Loki.

---

## 7. Sampling

Tracing every request in a busy service is expensive. Options:

| Where | How | Trade-off |
| :--- | :--- | :--- |
| **Head sampling** in the SDK | `parentbased_traceidratio`, keep 10% | Cheap, but decided before you know if the request failed |
| **Tail sampling** in a Collector gateway | `tail_sampling` processor: keep all errors, all slow traces, 5% of the rest | Keeps the interesting traces; the gateway must see all spans of a trace (load-balance by trace ID) and buffers them |

`parentbased` means a service follows the decision of its caller, so a trace is not half sampled. Metrics are not sampled: compute rates from metrics, never from a sampled trace count.

---

## 8. What You Will Stumble Upon at Work

- **`unknown_service`** everywhere because `OTEL_SERVICE_NAME` was not set.
- **Broken traces**: each service shows its own root span because a proxy or message queue dropped the `traceparent` header, or two services use different propagators.
- **Old and new metric names side by side** after a library upgrade (`http_server_duration_milliseconds` and `http_server_request_duration_seconds`); dashboards show half the data.
- **A Collector killed by OOM** with no `memory_limiter`, losing all buffered data.
- **A cardinality explosion** after someone added `user.id` to a metric.
- **Vendor agents** that can be replaced by the OTel SDK and Collector, keeping the backend.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Traces and metrics arrive, logs do not. Where is the problem?
> ```text
> otelcol_receiver_accepted_spans{receiver="otlp", transport="grpc"} 874
> otelcol_receiver_accepted_metric_points{receiver="otlp", transport="grpc"} 60
> otelcol_exporter_sent_spans{exporter="otlp_grpc/tempo"} 874
> ```
> The Collector has no log records counter at all, so it never received a log: Loki and the logs pipeline are not the problem. Look at the app. Here the SDK was ignoring the old `OTEL_PYTHON_LOGGING_AUTO_INSTRUMENTATION_ENABLED` variable and said so in its output.

> [!output] Which metric should the dashboard use?
> ```text
> http_server_duration_milliseconds_bucket{} 48
> http_server_request_duration_seconds_bucket{} 30
> ```
> Two HTTP histograms from the same app: the old semantic convention in milliseconds and the stable one in seconds, after `OTEL_SEMCONV_STABILITY_OPT_IN=http` was set. Use the stable `http_server_request_duration_seconds`; the old series stops getting samples and disappears.

> [!output] What does this line in Prometheus tell you about the app?
> ```text
> target_info{deployment_environment_name="lab", instance="253cccba-...", job="shop-api", service_version="1.4.0", telemetry_auto_version="0.67b1", telemetry_sdk_language="python", telemetry_sdk_name="opentelemetry", telemetry_sdk_version="1.46.1"} 1
> ```
> The resource attributes of the process: a Python app at version 1.4.0 using auto-instrumentation 0.67b1 and SDK 1.46.1 in the lab environment. `job` comes from `service.name` and `instance` from `service.instance.id`, a random ID per process start.

---

## Self-Check Questions

> [!question]- 1. What links a log line to the request that produced it?
> The `trace_id` and `span_id` that the SDK adds to log records written while a span is current. The log backend stores them, and Grafana turns them into a link to the trace.

> [!question]- 2. Why must `memory_limiter` be the first processor?
> It checks memory before other processors do work and refuses data when the limit is near, so receivers push back on senders instead of the Collector growing until the kernel kills it.

> [!question]- 3. You want every failed request traced but only 5% of the successful ones. Head or tail sampling?
> Tail sampling in a Collector gateway: only after the trace is complete do you know whether it failed. Head sampling decides at the start.

> [!question]- 4. A developer wants to add `customer.id` to the checkout counter. What do you suggest?
> Put it on the span (and the log line) instead. On a metric it becomes a label with one series per customer. If they need per-customer numbers, query traces or logs, or aggregate in a data warehouse.

---

## Quick Cheat Sheet

| Task | Command or setting |
| :--- | :--- |
| Install Python auto-instrumentation | `pip install opentelemetry-distro opentelemetry-exporter-otlp && opentelemetry-bootstrap -a install` |
| Run instrumented | `opentelemetry-instrument python app.py` |
| Name the service | `OTEL_SERVICE_NAME=shop-api` |
| Send to a Collector | `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4317` |
| Sample 10% | `OTEL_TRACES_SAMPLER=parentbased_traceidratio OTEL_TRACES_SAMPLER_ARG=0.1` |
| Validate a Collector config | `otelcol-contrib validate --config=otelcol.yaml` |
| Collector health | `curl -s localhost:8888/metrics \| grep otelcol_receiver_accepted` |
| Prometheus OTLP receiver | `prometheus --web.enable-otlp-receiver` |

---

## Connections

- **Parent:** [[D12 - Observability]]
- **Before this:** [[Monitoring]], [[Centralized Logging]]
- **Related:** [[Python for Sysadmins]], [[D09 - Kubernetes]], [[Calling an LLM API from a Script]]
- **Where this leads:** [[PromQL, Histograms & Recording Rules]]
