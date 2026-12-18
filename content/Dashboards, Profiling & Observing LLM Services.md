---
title: "Dashboards, Profiling & Observing LLM Services"
parent: "[[D12 - Observability]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Grafana dashboards as code"
  - "Continuous profiling"
  - "Pyroscope"
  - "eBPF observability"
  - "LLM observability"
  - "GenAI semantic conventions"
tags: [devops, observability, grafana, profiling, ebpf, llm]
category: DevOps Roadmap
verified: 2026-12-17
---

# Dashboards, Profiling & Observing LLM Services

**Parent:** [[D12 - Observability]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The last pieces: dashboards that people can trust because they live in Git, continuous profiling as the fourth signal that answers "which function burns the CPU", eBPF tools that observe services without touching their code, and what changes when the service calls a large language model: tokens, cost and model latency become metrics you watch like any other.

> [!abstract] What you will be able to do after this note
> - Provision Grafana datasources and dashboards from files
> - Lay out a service dashboard: RED, SLO budget, logs, with variables
> - Explain continuous profiling and read a flame graph
> - Describe what eBPF-based tools (Beyla, Pixie, Parca) can observe without code changes
> - Instrument and monitor LLM calls: latency, tokens, cost, errors, with GenAI conventions

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Prometheus Certified Associate (PCA)** | Dashboarding and visualisation |
> | **OpenTelemetry Certified Associate (OTCA)** | Semantic conventions (GenAI), zero-code instrumentation |

---

## 0. Set Up a Practice Area

The Compose stack from [[Instrumenting Services with OpenTelemetry]] with Grafana 13.3 on <http://localhost:3000> (anonymous admin for the lab only). The shop API's `/recommend` route pretends to call an LLM: it picks `small-model` or `large-model`, sleeps in proportion to the output tokens, and records GenAI attributes and a token histogram.

> [!warning] Not run in the lab
> Pyroscope profiling, Grafana Beyla and other eBPF tools were not run in this lab (they need kernel privileges or a native profiling agent that the lab setup did not include). Those sections explain the tools without lab output. Grafana provisioning, the GenAI metrics and the TraceQL queries were run.

---

## 1. Dashboards as Code

> [!model] Mental model: a dashboard answers questions in a fixed order
> A good service dashboard is read from top to bottom like a checklist: are users affected (request rate, errors, duration and the error budget), then where (by route, version or instance), then why (logs, traces, saturation). Profiling goes one level deeper, showing which functions use the CPU time; for an LLM service, token counts and cost join latency and errors as signals that matter.

A dashboard edited by hand in the UI drifts, breaks silently when a metric is renamed, and is lost with the Grafana database. Provision it from files instead, like every other config in [[D10 - GitOps and Deployment Strategies]]:

```yaml
# grafana/provisioning/dashboards/shop.yaml
apiVersion: 1
providers:
  - name: shop
    folder: Services
    type: file
    allowUiUpdates: false
    options: {path: /var/lib/grafana/dashboards}
```

The dashboard JSON goes in that folder. Export it from the UI once (Share, Export, "Export for sharing externally" off), then keep it in Git and review changes. Generators make it shorter: **Grafonnet** (Jsonnet), the **Grafana Foundation SDK** (Go, TypeScript, Python), or Terraform's Grafana provider.

```bash
curl -s 'localhost:3000/api/search?query=shop'
```

```text
[{"uid":"shop-red","title":"shop-api RED","url":"/d/shop-red/shop-api-red","type":"dash-db","folderTitle":"Services",...}]
```

Give every dashboard a fixed `uid` so links in runbooks and alerts keep working. With `allowUiUpdates: false`, Grafana refuses to save UI edits to it: changes go through Git.

**Practice:**

- [ ] Provision datasources and one dashboard from files; confirm it appears in a folder with a fixed `uid`

---

## 2. A Service Dashboard

The lab dashboard, top to bottom:

| Row | Panels | Query (recording rules from [[PromQL, Histograms & Recording Rules]]) |
| :--- | :--- | :--- |
| RED | Rate, error %, p95 latency per route | `route:http_requests:rate5m{http_route=~"$route"}` and friends |
| SLO | Error budget left | `1 - (slo:checkout_errors:ratio_rate6h / 0.005)` |
| Logs | Error lines | `{service_name="shop-api"} \| severity_text="ERROR"` (Loki) |

`$route` is a dashboard **variable** filled from `label_values(route:http_requests:rate5m, http_route)`, so one dashboard serves every route (and with a `$service` variable, every service).

Guidelines:

- Top row answers "are users OK?"; lower rows help find why. Five to ten panels, not fifty.
- Units on every axis (`reqps`, `percentunit`, `s`); latency on a log scale when tails matter.
- Show the SLO threshold as a line on the latency and error panels.
- Link to the runbook, the trace search and the logs from the dashboard.
- Use recording rules so a 30-day view loads.

**Practice:**

- [ ] Build a RED dashboard with a `$route` variable from recording rules
- [ ] Add an error-budget panel and a logs panel

---

## 3. Continuous Profiling

Metrics say the service uses 4 CPUs; traces say a span took 800 ms; neither says **which function**. A profiler samples stack traces many times a second; a **continuous** profiler does it always, in production, at about 1-2% overhead, and stores the results so you can compare "before the deploy" with "after".

A **flame graph** shows the samples: the x-axis is the share of samples (not time order), the y-axis is the call stack, and a wide box near the top is a function that is itself on the CPU a lot. Read it by looking for the widest plateaus.

| Tool | How it collects |
| :--- | :--- |
| **Grafana Pyroscope** | SDKs per language (push), Grafana Alloy scraping pprof endpoints, or eBPF |
| **Parca** | eBPF agent, whole host, no code changes |
| **OpenTelemetry profiles** | A fourth OTLP signal, still in development; the Collector and some backends accept it |
| Language tools | Go `pprof`, Java async-profiler / JFR, Python `py-spy`, .NET `dotnet-trace` |

Profiles link to traces too: with span profiles, Grafana shows the flame graph of one slow span.

On a single Linux host, `perf top` and `perf record -g` plus a flame-graph script do the same job manually ([[Diagnosing System Issues]]).

**Practice:**

- [ ] Read a flame graph (from `perf` or any profiler) and name the widest function

---

## 4. eBPF: Observing Without Code Changes

eBPF runs small verified programs inside the Linux kernel on events: system calls, network packets, function entries. Observability tools use it to see every request a process handles, in any language, without an SDK:

| Tool | Gives you |
| :--- | :--- |
| **Grafana Beyla** (now **OpenTelemetry eBPF Instrumentation, OBI**) | RED metrics and basic spans for HTTP and gRPC services, exported as OTLP |
| **Pixie** | Request-level data for a Kubernetes cluster, including SQL queries and payloads |
| **Cilium Hubble** | Network flows between pods, DNS, dropped packets |
| **Parca / Pyroscope eBPF** | CPU profiles of every process |
| `bpftrace`, BCC tools | Ad-hoc questions on one host: `opensnoop`, `execsnoop`, `biolatency`, `tcpretrans` |

Limits: it needs a recent kernel and privileges (a DaemonSet with `CAP_BPF` and friends, or root), it sees requests but not business meaning (no "order placed"), and encrypted traffic needs uprobes on the TLS library. Use it to cover services you cannot instrument and to get a first view of a new cluster; keep SDK instrumentation for the services you own.

---

## 5. Observing LLM Services

When a service calls an LLM, the call is often its slowest and most expensive dependency, and it can fail in new ways (rate limits, refusals, truncated output). Treat it like any dependency, plus cost.

**What to record** (OpenTelemetry GenAI semantic conventions, still marked development):

| Where | Name | Why |
| :--- | :--- | :--- |
| Span | `chat {model}` with `gen_ai.operation.name`, `gen_ai.request.model`, `gen_ai.response.model` | Latency per call in the trace |
| Span | `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.response.finish_reasons` | Cost and truncation per request |
| Metric | `gen_ai.client.token.usage` (histogram, by `gen_ai.token.type`) | Tokens per second, cost per day |
| Metric | `gen_ai.client.operation.duration` | Latency SLI for the model call |
| Metric | time to first token (streaming) | What users feel in a chat UI |

The lab app's span:

```python
with tracer.start_as_current_span(f"chat {model}") as span:
    span.set_attribute("gen_ai.operation.name", "chat")
    span.set_attribute("gen_ai.request.model", model)
    span.set_attribute("gen_ai.usage.input_tokens", inp)
    span.set_attribute("gen_ai.usage.output_tokens", out)
    attrs = {"gen_ai.request.model": model, "gen_ai.operation.name": "chat"}
    tokens.record(inp, {**attrs, "gen_ai.token.type": "input"})
    tokens.record(out, {**attrs, "gen_ai.token.type": "output"})
```

Libraries such as OpenLLMetry and the OTel instrumentations for provider SDKs add these automatically.

**Queries** from the lab:

```promql
sum by (gen_ai_request_model, gen_ai_token_type) (rate(gen_ai_client_token_usage_sum[2m]))
```

```text
{gen_ai_request_model="large-model", gen_ai_token_type="input"} 354.2
{gen_ai_request_model="large-model", gen_ai_token_type="output"} 100.8
{gen_ai_request_model="small-model", gen_ai_token_type="input"} 381.9
{gen_ai_request_model="small-model", gen_ai_token_type="output"} 122.4
```

Tokens per second by model and type. Multiply by the price per token in a recording rule and you have cost per hour as a metric, which you can budget and alert on like latency ([[AWS Managed Services, Cost & Shared Responsibility]] covers the cloud side).

Tokens per call (`_sum` rate / `_count` rate), over 10 minutes:

```text
{gen_ai_request_model="small-model", gen_ai_token_type="input"} 765.6
{gen_ai_request_model="small-model", gen_ai_token_type="output"} 218.8
{gen_ai_request_model="large-model", gen_ai_token_type="input"} 752.0
{gen_ai_request_model="large-model", gen_ai_token_type="output"} 222.3
```

Slow calls to the large model, from traces:

```traceql
{ span.gen_ai.request.model = "large-model" && duration > 500ms }
```

```text
3668c842fb7060d8c139da99075e1af3 GET /recommend 523 ms
ff74cef499d0248dd5e4d1228577f39e GET /recommend 658 ms
7a47c062a1f55fed61a55cf7682751a3 GET /recommend 517 ms
```

**Operator rules for LLM calls:**

- Alert on the provider's rate-limit errors (HTTP 429) and on cost per hour, not only on latency.
- Set a timeout and retries with backoff; record retries as span events.
- Watch `finish_reasons`: many `length` finishes mean truncated answers.
- **Do not log prompts and responses by default.** They contain user data and secrets. The GenAI conventions keep content out unless you opt in (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT`); if you do, restrict and shorten retention.
- Quality (is the answer correct?) is not an infrastructure metric; it needs evaluations, which tools like Langfuse or Phoenix add on top of the same traces.

**Practice:**

- [ ] Record tokens and model on LLM calls; write a PromQL query for tokens per second by model
- [ ] Turn tokens into cost per hour with a recording rule and a price per token

---

## 6. What You Will Stumble Upon at Work

- **A dashboard called "Copy of Copy of Service Overview (new)"** with half the panels showing "No data" after a metric rename.
- **Grafana upgrades** that change panel JSON; provisioned dashboards survive, hand-made ones may not.
- **A CPU regression after a deploy** that only profiles explain: one new regex in a hot path.
- **An eBPF agent DaemonSet** blocked by the cluster's Pod Security level (it needs privileges): it goes in a dedicated namespace with an exception.
- **An LLM bill** that jumped because a retry loop resent long prompts. A tokens-per-minute alert catches it in an hour, not at the end of the month.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Which model costs more per hour?
> ```text
> {gen_ai_request_model="large-model", gen_ai_token_type="input"} 354.2
> {gen_ai_request_model="large-model", gen_ai_token_type="output"} 100.8
> {gen_ai_request_model="small-model", gen_ai_token_type="input"} 381.9
> {gen_ai_request_model="small-model", gen_ai_token_type="output"} 122.4
> ```
> Token rates are similar, so cost depends on price: if the large model costs five times as much per token, it costs about four times as much per hour despite slightly fewer tokens. Output tokens usually cost several times more than input. Put the prices in a recording rule to see money, not tokens.

> [!output] The large model takes 500-650 ms per call. Is that the model or the app?
> ```text
> 3668c842fb7060d8c139da99075e1af3 GET /recommend 523 ms
> ff74cef499d0248dd5e4d1228577f39e GET /recommend 658 ms
> ```
> The TraceQL search matched the `chat large-model` span with a duration over 500 ms, inside requests of similar length: the model call is nearly all of the request. In the lab app, latency grows with output tokens, as with real models: shorter answers or a smaller model make it faster.

> [!output] Is the dashboard in Git or in the database?
> ```text
> [{"uid":"shop-red","title":"shop-api RED","url":"/d/shop-red/shop-api-red","type":"dash-db","folderTitle":"Services",...}]
> ```
> It sits in the "Services" folder created by the file provider, with the fixed `uid` from the JSON file, so it came from provisioning. The API alone does not prove it; the provisioning config and `allowUiUpdates: false` do.

---

## Self-Check Questions

> [!question]- 1. Why give dashboards a fixed `uid`?
> The URL contains the uid. Alerts, runbooks and other dashboards link to it; a new uid after a re-import breaks every link.

> [!question]- 2. In a flame graph, what does a wide box at the top of a stack mean?
> That function was on the CPU itself in a large share of the samples: it is where time is spent, not just a caller of something slow.

> [!question]- 3. What can an eBPF tool like Beyla not tell you that an SDK can?
> Business context: order IDs, payment method, internal steps that are not network calls, custom metrics. It sees requests and system calls, not what they mean.

> [!question]- 4. Why are prompts not logged by default?
> They often contain personal data, customer content and sometimes secrets, and logs are widely readable and kept for weeks. Record tokens, model, latency and finish reason; capture content only deliberately, with access control and short retention.

---

## Quick Cheat Sheet

| Task | Command or query |
| :--- | :--- |
| Find a dashboard | `curl -s 'localhost:3000/api/search?query=shop'` |
| Datasources | `curl -s localhost:3000/api/datasources` |
| Grafana health | `curl -s localhost:3000/api/health` |
| Tokens per second | `sum by (gen_ai_request_model, gen_ai_token_type) (rate(gen_ai_client_token_usage_sum[5m]))` |
| Tokens per call | `rate(..._sum[10m]) / rate(..._count[10m])` |
| Slow LLM calls | `{ span.gen_ai.request.model = "large-model" && duration > 500ms }` |
| CPU profile on a host | `perf record -F 99 -g -p PID -- sleep 30 && perf report` |
| Which files a process opens | `opensnoop-bpfcc -p PID` |

---

## Connections

- **Parent:** [[D12 - Observability]]
- **Before this:** [[SLOs & Alerting That Matters]]
- **Related:** [[Diagnosing System Issues]], [[Calling an LLM API from a Script]], [[AWS Managed Services, Cost & Shared Responsibility]]
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]]
