---
title: "Centralized Logging"
parent: "[[14 - Logs Management]]"
status: sub-node
difficulty: hard
priority: later
tags: [devops, linux, logging, loki, promtail, vector, fluent-bit, elk, opensearch, observability, sysadmin]
category: Linux Roadmap
verified: 2026-12-23
---

# Centralized Logging (`Vector`, `Fluent Bit`, `Promtail` → `Grafana Loki` & `OpenSearch/ELK`)

**Parent:** [[14 - Logs Management]]

> [!info] Sub-Node Scope & Modern DevOps Observability Philosophy
> In auto-scaling cloud fleets, [[Kubernetes Basics|Kubernetes]] clusters, and ephemeral VMs, **individual servers are cattle, not pets**—if a compromised host is wiped by an attacker or an auto-scaled node terminates after an OOM crash, local `/var/log/` files vanish with it. Centralized logging ships structured, enriched logs off every host in real time to a resilient, searchable observability backend (**[[Loki]]** or **[[Elastic Stack]] / OpenSearch**).
>
> The senior-observability layer is **treating the pipeline as a distributed system with its own failure modes**. Logs are not "sent"—they are produced by a kernel or a process, written to a ring buffer or a file, read by an agent that may be behind, buffered in memory or on disk, batched, compressed, sent over a network that may be down, and indexed by a backend that may be throttling. Every one of those stages can **drop**, **duplicate**, **reorder**, or **delay** an event, and none of them announces that it did. The pipeline is working correctly only if you are measuring its own health, not just the application's. The rest of this note is about that.

---

## 1. Modern Centralized Logging Pipeline Architecture

> [!model] Mental model: ship, buffer, store, then query
> Centralised logging is a pipeline: an agent on each host collects logs, adds labels, buffers them when the network or backend is slow, and ships them to central storage, where they are indexed and queried. Most problems belong to one stage: logs missing at the source, dropped when buffers overflow, or too expensive to store and query because of too many unique labels.

```flow
dir: right
title: The logging pipeline
sources | journald, files, containers
->
agent | Vector, Fluent Bit, Alloy
-> buffer and ship
storage | Loki, Elasticsearch
->
query and alerts | Grafana, LogQL
```

```
  [ Linux Host / Kubernetes Node ]                   [ Central Log Backend ]
  ┌──────────────────────────────┐
  │ • systemd-journald           │
  │ • /var/log/auth.log & nginx  │──► [ Lightweight Shipper ] ──(HTTPS + TLS + Batching)──► ┌──────────────────────┐
  │ • /var/log/pods/*.log        │      • Vector (Rust)                                     │ • Grafana Loki       │
  └──────────────────────────────┘      • Fluent Bit (C)                                    │ • OpenSearch / ELK   │
                                        • Grafana Alloy / Promtail                          │ • S3 Cold Archive    │
                                                                                            └──────────┬───────────┘
                                                                                                       ▼
                                                                                            [ Grafana / Kibana UI ]
                                                                                            (LogQL / KQL + Alerts)
```

### The Five Stages, and What Can Go Wrong at Each
The diagram collapses a lot; the pipeline is really five stages, each with its own failure mode:

| Stage | What happens | Typical failure | How you notice |
| :--- | :--- | :--- | :--- |
| **1. Produce** | Kernel ring buffer, journald, or an app writes to a file/stdout | App writes to a file the agent isn't watching; journal is volatile; log level too high | Logs are "missing" for one service but not others |
| **2. Collect** | Agent tails files / reads journal / reads CRI logs | Inotify watch limit hit; file rotated and the agent keeps the old inode; glob misses new files | A specific pod or unit's logs stop at a specific time |
| **3. Process** | Parse, enrich (host, pod, labels), redact | Regex doesn't match; multiline stacks split into one event per line; PII leaks through | Log bodies are unparseable; stacks scatter across events |
| **4. Buffer** | In-memory ring buffer, then disk queue | Memory buffer overflows during an outage; disk buffer fills; agent OOM-killed | Gaps in the log timeline that line up with a backend outage |
| **5. Ship** | Batch, compress, HTTP/gRPC to backend | Backend returns 429/503; TLS cert expired; DNS failure; auth token rotated | Shipper health metrics go red; backend ingest rate drops |

The important insight: **a failure at any stage is silent by default.** An app that logs correctly, an agent that has stopped tailing, and a backend that is rejecting writes all look identical from the UI — a gap in the timeline. This is why §7 (pipeline self-monitoring) is not optional.

### Where Each Source Lives
Worth knowing before writing a config, because the shipper needs a different source type per origin:

```bash
# systemd journal — read via the journal API (not by tailing files)
journalctl -u nginx.service -n 5 -o json

# Traditional text logs written by rsyslog/journald to disk
ls -l /var/log/auth.log /var/log/secure /var/log/nginx/access.log

# Kubernetes container logs (CRI format, symlinked from the pod's log dir)
ls -l /var/log/pods/<namespace>_<pod>_<uid>/<container>/
# or the kubelet-managed symlink:
ls -l /var/log/containers/<pod>_<namespace>_<container>-<id>.log
```

`journald` is a special case: on a host running only journald, the on-disk files may not exist at all (see [[Authentication Logs]] §1), so a shipper configured to tail `/var/log/auth.log` collects nothing. The shipper must be configured for the journal source, not the file, on those hosts.

**Practice:**

- [ ] Check `sysctl fs.inotify.max_user_watches` and `ls /var/log/containers/*.log | wc -l` on a Kubernetes node; explain what happens if the count exceeds the watch limit

---

## 2. Comparing Modern Log Shippers & Backends

### Lightweight Node Agents (Installed via `systemd` or Kubernetes `DaemonSet`)
| Log Shipper | Language & Footprint | Why Modern DevOps Teams Choose It |
| :--- | :--- | :--- |
| **`Vector`** *(Datadog OSS)* | Rust (~25 MB RAM) | Ultra-fast unified observability router (logs + metrics); powerful **VRL (Vector Remap Language)** for PII redaction, JSON parsing & multi-destination fan-out (Loki + S3) |
| **`Fluent Bit`** *(CNCF Graduated)* | C (~15 MB RAM) | Industry-standard lightweight `DaemonSet` for [[Kubernetes Basics\|Kubernetes]] & edge Linux nodes; native systemd journal & CRI log parsers |
| **`Grafana Alloy` / `Promtail`** | Go (~40 MB RAM) | Native service-discovery integration with [[Loki]] & [[Monitoring\|Prometheus]] labels (`unit`, `host`, `namespace`, `pod`) |

`Promtail` is worth a note on its own: Grafana deprecated it in early 2025 (Loki 3.4) and it reached **end of life on 2 March 2026**, so it no longer gets fixes, including security fixes. **`Alloy`** is the successor (and the OpenTelemetry-collector-compatible path); `alloy convert --source-format=promtail` translates an existing Promtail config. Existing Promtail installs still run, but plan the migration and never start a new deployment on it.

### Picking a Shipper, Concretely
The three overlap enough that the decision is usually made on operational fit rather than features:

- **Choose Vector** when you need **transformation** — parsing, enrichment, redaction, routing to multiple destinations, deduplication — and you want one agent that can do it in a single declarative config. It has the steepest learning curve (VRL is a real language) and the richest capability.
- **Choose Fluent Bit** when the priority is **small footprint and predictable behavior** on a fleet of thousands of nodes, or when you are already in the Fluent ecosystem (Fluentd on the backend, Fluent Bit on the edge — the standard pairing). Its plugin set is mature and its resource use is the lowest.
- **Choose Alloy/Promtail** when you are **already on the Grafana stack** and want label discovery to match what Prometheus is scraping — same service discovery, same relabeling model, same label semantics. The cost of adopting it is near zero if Loki and Prometheus are already there.

### Storage & Query Backends
- **[[Loki]] (Grafana Loki):** Indexes **only metadata labels** (`{host="web-01", unit="nginx.service", level="error"}`) and stores compressed log chunks in S3/GCS object storage—making it **5x–10x cheaper** to operate at scale than full-text indexing. Queried with **LogQL** (`{unit="nginx.service"} |= "502" | json | latency > 1s`).
- **[[Elastic Stack]] / OpenSearch:** Indexes **every word and JSON field** in inverted indices—offering sub-second full-text search and complex aggregations (`KQL` / `Lucene`), ideal for security SIEM auditing and complex ad-hoc analytics.

### The Real Difference: Index Model and Cost Curve
The label-versus-full-text distinction is the whole architectural choice, and it shows up in three places:

1. **Query cost.** Loki must **scan the chunks** that match the label selector. A query with a tight label selector scans little; a query with `{env="prod"}` and no further narrowing scans everything in prod. Elasticsearch answers "which logs contain `NullPointerException`" from the index without scanning, but pays for that index on every write.
2. **Storage cost.** Loki's chunk storage on S3 is roughly **an order of magnitude cheaper** per GB than an Elasticsearch index with replicas — but Loki keeps *all* the raw text, so at high volume the storage bill is still real. Elasticsearch's index is larger than the raw logs; Loki's is smaller.
3. **Write amplification.** Elasticsearch does full-text analysis, mapping, and index merges on every document, which is why an underprovisioned ES cluster falls behind under load in a way Loki does not. Loki's write path is append-only and embarrassingly parallel.

A useful mental model: **Loki is for "show me the logs from these labels, then filter the text"; Elasticsearch is for "search everything for this string, across all fields, right now."** Most incident response is the former; most security investigation is the latter.

### What Neither Is Good At
Worth knowing so you don't try to make them do it:
- **Long-term retention at low cost.** Both want cold storage offload (Loki → object storage naturally; ES → snapshots + searchable snapshots in OpenSearch). Neither is a substitute for S3 + Athena or Parquet for multi-year compliance retention.
- **Metrics.** A log backend that you query with aggregations is not a metrics store. `count_over_time` in LogQL is fine for alerting on log patterns; it is not a replacement for Prometheus for service-level metrics.

**Practice:**

- [ ] Practice writing a basic LogQL query (`{unit="ssh.service"} |= "Failed"`) or shipping systemd journal logs locally via `Vector` / `Fluent Bit`
- [ ] Take one production error that appears in logs and write both the LogQL and the KQL/Lucene query for it; note which one was faster and why

---

## 3. Structured Logging: The Prerequisite Nobody Mentions

Centralized logging is only as useful as the logs being shipped. A pipeline that ships unstructured text to a backend is a pipeline that ships **searchable text**, which is the least valuable form of log data. The single highest-leverage change before adopting any of this is to make applications log **structured events**:

```json
{"ts":"2026-11-25T14:02:11.482Z","level":"error","service":"orders-api","host":"prod-web-01",
 "trace_id":"a4f1c9...","span_id":"7d2e...","msg":"payment authorization failed",
 "order_id":"ord_8812","provider":"stripe","http_status":402,"latency_ms":1842}
```

Why this matters more than the backend choice:

- **Fields become queryable.** `latency_ms > 1000` is a LogQL/ES query; `grep 'took 1842ms'` is not, across ten services with ten different phrasings.
- **`trace_id` is the join key.** In a distributed system, the only way to assemble one request's log lines from seven services is a correlation ID propagated through them. No amount of centralization substitutes for it.
- **Levels are enforced by schema, not by convention.** A `level` field with a fixed enum is parseable; `[ERROR]`, `ERROR:`, and `error -` in the same fleet is not.

### Field Naming and Semconv
Two conventions are worth adopting rather than inventing:

- **OpenTelemetry Semantic Conventions** (`service.name`, `service.instance.id`, `http.request.method`, `http.response.status_code`, `trace_id`, `span_id`) — the emerging standard, and what OTel-native collectors expect.
- **ECS (Elastic Common Schema)** — the older Elastic standard, still what most ELK deployments target.

They overlap heavily on the fields that matter (`service`, `host`, `trace.id`). The important thing is **picking one and applying it fleet-wide**, so that the Loki labels and the ES field mappings can be written once.

### Multiline Logs
Java stack traces, Python tracebacks, and Go panic output span multiple lines. A naive shipper treats each line as an event, which produces a search index full of `    at com.example.Foo.bar(Foo.java:42)` fragments that are individually useless. Options, in order of preference:

1. **Log as one event** (the application emits a single JSON line with the stack in a field). This is the only fully reliable fix.
2. **Multiline parsing in the agent.** Fluent Bit (`multiline` parser), Vector (`multiline` in `remap` or a `reduce` transform), and Promtail/Alloy (multiline stage) can join continuation lines using a start-of-event regex. It works, but it has a window (a stack that pauses > 1s between lines gets split anyway).
3. **Parse at query time.** Accept the fragmentation and reassemble in the query. Worst option — expensive and brittle.

### Log Levels and Volume Are a Budget
A service at `DEBUG` produces 50–100× the volume of the same service at `INFO`. On a fleet of hundreds of nodes, an accidental `DEBUG` left on in production is a **cost incident** — it saturates the shipper, fills the disk buffer, and inflates the backend bill, all while producing data nobody reads. The controls that matter:

- **Levels are runtime-configurable** (an endpoint or signal, not a restart), so `DEBUG` can be enabled for a specific service during an incident and turned off after.
- **Sampling at the shipper** for high-volume debug traffic — keep 1 in N, or keep all errors and sample the rest.
- **Rate limits per source** in the shipper, so one noisy service cannot starve the others (Vector `throttle` transform, Fluent Bit `ratelimit`).

**Practice:**

- [ ] Search the backend for a `trace_id` end-to-end across at least two services and confirm the correlation works; if it does not, identify where in the application the ID is not being propagated

---

## 4. Production `Vector` Configuration Example (`/etc/vector/vector.toml`)

```toml
# /etc/vector/vector.toml — Collect systemd journal + Nginx logs, redact secrets, ship to Loki
[sources.systemd_journal]
type = "journald"
include_units = ["sshd.service", "nginx.service", "orders-api.service"]

[sources.nginx_access]
type = "file"
include = ["/var/log/nginx/access.log"]

[transforms.parse_and_redact]
type = "remap"
inputs = ["systemd_journal", "nginx_access"]
source = '''
  .host = get_hostname!()
  # Scrub Bearer tokens & passwords before logs ever leave the server!
  .message = replace(string!(.message), r'(?i)(bearer|password|token)[=:\s]+[^\s"]+', "$1=[REDACTED]")
'''

[sinks.loki_cluster]
type = "loki"
inputs = ["parse_and_redact"]
endpoint = "https://loki.observability.internal:3100"
encoding.codec = "json"
labels.host = "{{ host }}"
labels.source_type = "{{ source_type }}"
buffer.type = "disk"                 # Buffer on local disk if network/Loki is briefly unreachable!
buffer.max_size = 536870912          # 512 MiB disk buffer
```

### The Three Component Types
Every Vector config is built from exactly three kinds of components, and understanding the model makes any example readable:

- **`sources`** — where logs come from. One per origin: `journald`, `file`, `docker_logs`, `kubernetes_logs`, `syslog`, `http` (for applications that push directly), `prometheus_scrape` (for metrics).
- **`transforms`** — where logs are modified. `remap` is the general-purpose one (VRL); `filter` drops events; `reduce` merges multi-line; `throttle` rate-limits; `route` splits a stream by condition into named outputs.
- **`sinks`** — where logs go. `loki`, `elasticsearch`, `s3`, `http`, `prometheus_exporter` (for Vector's own metrics). Multiple sinks from the same transform is the fan-out pattern.

The `inputs = [...]` field on every transform and sink is the wiring. A sink that reads from a transform that reads from no source produces nothing, silently — the most common Vector misconfiguration.

### What the VRL Above Actually Does, and What It Misses
`get_hostname!()` returns the host name and **panics the event** if it fails (the `!` is the "abort on error" suffix). That is fine for hostname, which is always available on a host. For a field that may be missing — a JSON field that some log lines have and some don't — the correct form is a fallback:

```vrl
# Safe form: fall back rather than dropping the whole event
.host = get_hostname!() ?? "unknown"
.level = to_lower(parse_json(.message).level) ?? "info"
```

The regex in the example redacts `bearer|password|token` followed by `=`, `:`, or whitespace. That catches the common cases and **misses**:

- `Authorization: Basic <base64>` — not matched by `bearer`
- `X-Api-Key: abc123` — not matched
- JSON `{"password":"hunter2"}` — the `:` is there but the value is quoted, and `[^\s"]+` stops at the quote, leaving `""` — harmless, but the key is not redacted
- URL-embedded credentials (`postgres://user:pass@host/db`)
- Cookies and session IDs

The point is not that the regex is wrong; it is that **redaction-by-regex is a losing game** and the real control is not logging secrets in the first place (see §8). The regex is defense in depth, not the defense.

### Buffering and Delivery Semantics
`buffer.type = "disk"` with `max_size` is what makes the shipper survive a backend outage. Without it, the default is an in-memory buffer that **drops events when full** — the exact moment you most need the logs is the moment they are being discarded.

Two properties worth understanding:

- **Bounded buffers drop; unbounded buffers OOM.** The `max_size` cap is deliberate. When it is reached, Vector drops the oldest events (configurable via `buffer.when_full = "drop_newest"` to prefer the older ones). Neither choice is free; the point is that the choice is explicit.
- **Delivery is at-least-once at best.** Vector, Fluent Bit, and Promtail all retry on backend failure, which means the same event can arrive twice. The backend deduplicates imperfectly (Loki by timestamp+labels+content within a chunk; ES not at all unless you supply a document `_id`). If exact counts matter, count in a metrics system, not by counting log lines.

### Health of the Shipper Is a Metric
Vector exposes its own internal metrics on `:9598/metrics` (Prometheus format) by default — `vector_component_sent_events_total`, `vector_component_errors_total`, `vector_buffer_byte_size`, `vector_events_in_total`. Those four are the minimum set to alert on. Fluent Bit has `fluentbit_output_retries_total`, `fluentbit_output_errors_total`, and `fluentbit_input_records_total` via its HTTP metrics endpoint. A pipeline with no self-metrics is a pipeline you will discover was broken during the post-mortem.

**Practice:**

- [ ] Enable the shipper's own metrics endpoint (Vector `:9598/metrics`, Fluent Bit HTTP metrics) and identify the four counters that would catch a silent pipeline failure

---

## 5. Kubernetes Collection: What Is Different

Kubernetes is where most centralized logging now lives, and it has three wrinkles that host logging does not:

### The CRI Log Format
Container logs on disk are **not** raw application output. They are written by the container runtime in **CRI format**, with a timestamp, stream, and tag prefix:

```
2026-11-25T14:02:11.482391201Z stderr F 2026-11-25 14:02:11 ERROR payment failed
 │                              │      │ │
 │                              │      │ └─ the application's own line
 │                              │      └─ F = full (P = partial, when the line was > 16 KiB and split)
 │                              └─ stream: stdout or stderr
 └─ RFC3339Nano timestamp from the runtime
```

A shipper that reads `/var/log/containers/*.log` without parsing this prefix will index the runtime timestamp **as part of the message**, and queries for `^ERROR` will never match. Fluent Bit's `cri` parser and Vector's `cri` decoder handle it; hand-rolled regexes usually get the nanosecond field wrong.

### DaemonSet Collection and Metadata Enrichment
On Kubernetes, the shipper runs as a **DaemonSet** — one pod per node, reading that node's `/var/log/containers/*.log` via a hostPath mount. The shipper does not know which pod a log line came from; that comes from **enrichment**:

- The **kubelet** writes a symlink per container at `/var/log/containers/<pod>_<namespace>_<container>-<containerid>.log` — the filename *is* the metadata, which is why the standard collectors parse it.
- Richer enrichment (labels, annotations, node name, namespace labels) comes from a **Kubernetes API watch** — Vector's `kubernetes_logs` source and Fluent Bit's `kubernetes` filter both do this. The watch caches pod metadata and joins it to log lines by container ID.

Without enrichment, every log line in the backend looks like `{pod="unknown"}` and the labels you built the index on are useless.

### The Cardinality Boundary Is at the Pod
This is the Kubernetes-specific version of the cardinality rule from §6, and it is the one that bites:

- **Safe labels:** `namespace`, `container`, `app` (from a label), `node`. Bounded by your deployment topology.
- **Dangerous labels:** `pod` (replica set hashes change on every rollout — thousands of unique values per day), `pod_uid`, `container_id`. These explode Loki's stream count and make the index unusable within weeks.

The fix is to **drop the `pod` label from the Loki stream selector** and keep `pod` inside the log body (or in a structured metadata field where your Loki version supports it). Query by `{namespace="prod", app="orders-api"}` and then filter by `pod` in the pipeline; do not make `pod` a stream label.

### Multi-Line in Containers
The same problem as host logging, with an extra wrinkle: the `P` (partial) tag in CRI format exists specifically because the runtime splits lines over 16 KiB. A stack trace from a JVM is one *line* of >16 KiB, so it arrives as several `P` records followed by an `F` record. The shipper's multiline parser must reassemble by container ID and the `P`/`F` markers, not by content heuristics. The reliable alternative is the same as on hosts: **log JSON with the stack in a field**.

**Practice:**

- [ ] Parse one CRI log line from `/var/log/containers/` by hand and identify the runtime timestamp, stream, and tag; then confirm the shipper's `cri` parser strips them from the message
- [ ] On an Elasticsearch/OpenSearch cluster, check the disk watermark state (`GET _cluster/health`, `GET _cat/allocation?v`) and explain what happens at 85% vs. 90%

---

## 6. Grafana Loki Label Design (the Cardinality Rule in Depth)

Loki's cost and performance depend entirely on how you use labels, and the rule is simple enough to state and easy enough to violate that it deserves its own section.

### What a Loki Label Actually Costs
A **stream** in Loki is the unique combination of label values. `{host="web-01", unit="nginx.service", level="error"}` is one stream; changing any value creates a new stream. Each stream has:
- Its own in-memory index entry and chunk sequence.
- A **per-stream ingestion rate limit** (default often 3 MB/s) — a single verbose stream can be throttled while the rest of the cluster is idle.
- Its own set of chunks, and queries must fan out across every stream the selector matches.

At a few hundred streams, none of this matters. At tens of thousands, the ingester's memory and the query's fan-out dominate everything else.

### The Rule
**Labels must be low-cardinality and bounded by your topology, not by your data.**

| Field | As a label? | Why |
| :--- | :--- | :--- |
| `env` (prod/staging/dev) | ✓ | 3–5 values |
| `region` / `cluster` | ✓ | Bounded by your infrastructure |
| `host` | ✓ | Bounded by fleet size; the workhorse selector |
| `service` / `app` / `unit` | ✓ | Bounded by number of deployed services |
| `level` (error/warn/info) | (!) | 4–6 values — acceptable, but it multiplies streams by 6 |
| `namespace` (k8s) | ✓ | Bounded |
| `pod` | ✗ | New value per replica per rollout |
| `user_id`, `request_id`, `trace_id` | ✗ | Unbounded; one stream per request |
| `client_ip` | ✗ | Unbounded, and often the thing you most want to search |
| `http_status` | ✗ | 50+ values × everything else |

The fields marked ✗ **stay in the log body** and are queried with pipeline filters:

```logql
# Wrong: explodes cardinality
{service="orders-api", user_id="usr_8812"}

# Right: labels are topology, user_id is a body filter
{service="orders-api"} | json | user_id="usr_8812"
```

`| json` parses the body at query time, which is why structured logging (§3) is a prerequisite rather than a nice-to-have: only structured bodies support `| json | field="value"` filtering.

### When the Rule Is Too Restrictive: Structured Metadata
Modern Loki (2.9+) supports **structured metadata** — key/value pairs attached to log entries that are indexed for filtering but *do not* create new streams. This is the right home for `trace_id`, `pod`, `request_id` and similar fields: searchable with `| trace_id="..."` without the stream explosion. If your Loki version supports it, the label list shrinks further.

### LogQL Pipeline Stages, Briefly
The query language is a selector plus a chain of filters, and knowing the stages tells you what is cheap and what is not:

```logql
{namespace="prod", app="orders-api"}     # 1. stream selector — the only indexed part
  |= "timeout"                            # 2. line filter (substring, fast)
  != "healthcheck"                        # 3. line filter (exclude)
  | json                                  # 4. parser (extract fields from body)
  | level = "error"                       # 5. label filter (on parsed field)
  | latency_ms > 1000                     # 6. label filter
  | line_format "{{.msg}} ({{.latency_ms}}ms)"   # 7. rewrite the displayed line
```

Steps 1–3 run on the compressed chunks with minimal CPU. Step 4 onward requires parsing every matching line, which is why an overly broad selector (`{env="prod"}`) makes a `| json` query expensive. The ordering rule: **narrow the selector as much as possible before any parser stage.**

### OpenSearch / Elastic Lifecycle
The Elasticsearch/OpenSearch side has an analogous but different discipline — **index lifecycle management (ILM)**:

- **Hot** (recent, written and searched) → **Warm** (read-only, merged, maybe on cheaper nodes) → **Cold** (searchable snapshots) → **Delete** or **archive to object storage**.
- Without ILM, indices grow unboundedly and the cluster eventually refuses writes (`cluster_block_exception: FORBIDDEN/12/index read-only / allow delete (api)`) — the disk watermark is hit, the cluster goes read-only, and logging stops fleet-wide.
- The equivalent of Loki's label discipline on ES is **index mapping discipline**: fields you will aggregate on become `keyword`; fields you will full-text search become `text`; unbounded fields should not be indexed at all (`"index": false`).

**Practice:**

- [ ] Design a Loki label set for a three-service deployment and justify each label as low-cardinality; then write the query that filters by `user_id` and `trace_id` without putting them in the selector

---

## 7. Reliability: Buffering, Backpressure, and Delivery Semantics

This is the section that separates a demo pipeline from a production one. Every property here is about what happens **when something is broken**.

### Backpressure
When the backend is slow or down, the shipper's buffer fills. Three possible behaviors, and only one of them is acceptable:

| Behavior | Effect | Verdict |
| :--- | :--- | :--- |
| **Block the source** | The application's writes to the log pipe block; the app stalls | Never acceptable — logging must not stop the workload |
| **Drop events** | Buffer overflow drops the oldest (or newest) logs | Acceptable only with a bounded, monitored buffer and a known policy |
| **Spill to disk** | Buffer overflows to a bounded disk queue; resumes when backend recovers | The correct answer, with the queue size chosen deliberately |

Vector's `buffer.type = "disk"`, Fluent Bit's `storage.type filesystem` + `storage.max_chunks_up`, and Promtail/Alloy's WAL (`wal.enabled: true`) all implement the third. The size is a capacity-planning decision: a 512 MiB queue at 10 MB/s of log volume buys roughly **50 seconds** of backend outage. If your backend maintenance windows are 30 minutes, the queue needs to be sized for 30 minutes — or you accept the gap and document it.

### The `when_full` Policy
Every bounded queue must decide what to drop when it is full. Vector's `drop_newest` vs. `drop_oldest`:
- **`drop_oldest`** keeps the most recent logs — usually what you want for "what is happening now."
- **`drop_newest`** keeps the earliest logs — what you want if you suspect the incident *started* at the beginning of the gap.

The choice is a judgment call, but it must be **made**, not inherited from a default nobody looked at.

### Delivery Semantics
There is no exactly-once log delivery in any of these systems. The realistic guarantee is **at-least-once, with duplicates possible on retry**:

- On backend 429/503, the shipper retries the whole batch — including the events the backend already accepted before failing.
- On shipper restart, the disk queue replays unacknowledged events.
- Promtail/Alloy's WAL replays un-shipped entries after a crash.

The practical implications:
- **Do not count log lines to get an exact event count.** Use metrics for counts; use logs for content.
- **Duplicates are expected during backend incidents**, not a bug. A dedup layer (Loki's chunk-level dedup, or an `id` field with ES's `_id`) reduces their cost, but not to zero.
- **Ordering is not guaranteed** across retries. Within a stream, Loki stores chunks in timestamp order; across a retry that overlaps a recovery, a line can appear out of order in the UI.

### The Dead-Letter Queue
Events that consistently fail to ship — malformed, too large, wrong schema, rejected by the backend's validation — will be retried forever and clog the buffer. The right pattern is a **dead-letter sink**: route unparseable events to a separate destination (a file, a special index, an S3 prefix) rather than retrying them indefinitely. Vector's `route` transform + a `file` sink is the standard shape; Fluent Bit's `retry_limit` + a secondary output does the same.

Without a DLQ, one malformed log line can cause a shipper to fall behind forever — and the symptom is "logs from this host stopped" for a reason nothing on the host explains.

**Practice:**

- [ ] Set a disk buffer (`buffer.type = "disk"` in Vector, or `storage.type filesystem` in Fluent Bit, or the WAL in Promtail/Alloy) and compute how many seconds of backend outage the configured size covers at your observed log rate
- [ ] Write a dead-letter rule: route events that fail `parse_json` to a separate file sink instead of retrying them forever

---

## 8. Security and Privacy: Logs Leave the Trust Boundary

A centralized log pipeline is, by construction, a system that **copies everything an application says to a server you did not build the application on**. That is a security surface, and the controls are not optional.

### Secrets in Logs (the Leak That Happens Most)
Applications leak secrets into logs constantly, and they do it in predictable ways:

- **Authorization headers** logged by an HTTP client's debug mode (`Authorization: Bearer eyJ...`).
- **Database connection strings** in startup messages (`postgres://user:pass@host/db`).
- **API keys** in error messages when a request fails (`upstream returned 401 for key sk_live_...`).
- **Session tokens** and cookies in access logs.
- **Password-in-username mistakes** in `auth.log` (see [[Authentication Logs]] §5.3).

The layered defense, in order of effectiveness:
1. **Do not log them.** Structured logging (§3) makes this enforceable — a schema with no `authorization` field cannot accidentally include one.
2. **Redact at the shipper** (§4's VRL) as defense in depth, accepting that regex redaction is incomplete.
3. **Restrict access to the backend.** If a secret reaches the backend, the blast radius is "whoever can query Loki/ES." That list should be short and audited.

### Transport and Storage Encryption
- **TLS on the shipper-to-backend leg is mandatory**, not optional, even on "internal" networks. A cleartext log stream on a flat network is readable by anything on the network.
- **Authentication to the backend** should be per-shipper (mTLS or a bearer token scoped to the tenant), not a shared cluster-wide key. The failure mode of a shared key is a single compromised node whose shipper can write to (and, if the backend permits, read from) the whole cluster's logs.
- **Encryption at rest** for the object storage that Loki/ES write to. S3 server-side encryption is the default in most environments; confirm it rather than assume it.

### Access Control and Multi-Tenancy
- **Loki supports multi-tenancy** via the `X-Scope-OrgID` header. If you run one Loki for several teams, each team's shipper and query path must be scoped — otherwise every team can read every other team's logs.
- **Elasticsearch/OpenSearch** access control lives in roles and index patterns. The default of "any user who can query the cluster can query every index" is fine on a single-team deployment and a data-leak on any other.
- **Audit access to logs.** The logs contain the data that the security team will need after an incident — which means the people with access to them are part of the incident's blast radius.

### What Logs Reveal (Privacy and Compliance)
Even with no secrets, log bodies routinely contain PII: user IDs, email addresses in error messages, IP addresses, request bodies on failure. This is the data that GDPR/CCPA/HIPAA care about, and once it is in a log backend it is subject to the same retention and deletion rules as the database it came from. The practical controls:
- **Redact PII at the shipper** as with secrets, with the same caveat about regex.
- **Retention shorter than the database's** — logs are not a system of record for PII.
- **Deletion procedures** — if a user exercises a right to erasure, the answer must not be "we cannot delete it from Loki." Know how to delete by `user_id` before you need to.

**Practice:**

- [ ] Audit application logs for accidental cleartext secrets (`Authorization` headers, API keys, passwords) and design regex redaction rules

---

## 9. Time, Correlation, and Ordering

### NTP Is Not Optional
Correlating logs across services during an incident requires that every host's clock agrees with every other host's clock to within the resolution you care about. At 1 ms resolution, that is achievable; at "our clocks are within a few seconds," it is not:

- **A fleet with 2–3 s drift** means the login at `14:02:11` on `web-01` and the request at `14:02:11` on `web-02` may be in either order.
- **A host with a broken clock** produces logs that sort into the wrong place in every merged view — and are invisible to `--since`/`--until` queries that assume correct time.
- **A container inherits the host clock** (there is no per-container time), so a host with bad time produces a fleet of pods with bad time.

The checks:

```bash
timedatectl status                 # System clock synchronized: yes/no; NTP service: active
chronyc tracking                   # Stratum, System time offset, Last offset, Skew
chronyc sources -v                 # which servers, reachability
```

`System time offset` below a millisecond is healthy; a host in the tens of milliseconds is suspect; a host showing `Stratum 16` is **unsynchronized** and its logs cannot be trusted for ordering. On Kubernetes, `chronyd` (or `systemd-timesyncd`) should be running on the **node**, not only in a privileged pod — the node's clock is what the kubelet and every container read.

### Timestamps: Which One, and From Where
A log event has at least three relevant timestamps, and the pipeline must be clear about which one it uses:

- **Application time** — when the app decided the event happened (in the log line, if the app emits one).
- **Collection time** — when the shipper read it (the CRI prefix, the journald `__REALTIME_TIMESTAMP`, the file's mtime).
- **Ingestion time** — when the backend indexed it.

Loki and Elasticsearch both use the **collection** timestamp as the default event time unless told otherwise, because that is the one the shipper knows. For correlation, **application time is usually the right one** — a line buffered by the app and flushed 2 seconds later should sort by when it happened, not when it was read. The shipper's job is to parse the application timestamp and store it in the field the backend uses for ordering (Loki: `timestamp` stage; Fluent Bit: `time_key` + `time_format`).

A common failure: the app emits timestamps in **local time without an offset** (`2026-11-25 14:02:11`). The shipper interprets that in its own timezone, and a host on `America/New_York` and a host on `UTC` produce events that are off by 5 hours in the merged view. **Always emit ISO 8601 with a `Z` or an explicit offset.**

### Trace IDs Are the Join Key
Nothing in this note replaces the need for a **correlation ID propagated through every service in a request**. The pattern:

1. The edge (load balancer, ingress, first service) generates a `trace_id` (or accepts one from a header).
2. Every service includes it in its logs and forwards it in outbound requests (`traceparent` header, per W3C Trace Context).
3. The backend stores it as a field (body or structured metadata — not a Loki label, per §6).

Without it, assembling one user's request across seven services is a timestamp-join guess. With it, it is `{service=~".+"} | trace_id="a4f1..."` — one query, all services, exact.

### Ordering Guarantees (and the Lack Thereof)
Worth being explicit about what the systems do and do not promise:
- **Within a single stream**, Loki stores entries in timestamp order in chunks, and the query returns them in order.
- **Across streams**, the merge is by timestamp, and **ties are broken by insertion order** — which is not stable.
- **Retries can produce out-of-order entries** within a stream, which Loki rejects and logs as `entry too far behind` (see §10).
- **Nothing guarantees that events from different hosts are in causal order** even with perfect clocks, because a fast host and a slow host will disagree about which happened first at the microsecond level.

The practical rule: use logs to establish **relative order within one service**, and use trace IDs plus timestamps to establish **approximate order across services**. Do not build a causal argument on microsecond timestamps from different machines.

**Practice:**

- [ ] Verify NTP clock synchronization on your Linux host using `timedatectl status` and `chronyc tracking`

---

## 10. Retention, Cost, and the Questions They Answer

Centralized logging has a cost curve that surprises teams in their first quarter of production, and the controls are the ones that make the cost predictable.

### The Cost Drivers
- **Ingest volume** — GB/day times the backend's per-GB ingest price. This is dominated by `DEBUG`-level mistakes and by high-cardinality line volume from a few services.
- **Retention** — days of hot retention times the per-GB-per-day storage price. Longer retention is almost always cheaper in cold storage than in hot.
- **Index size vs. raw size** — Elasticsearch's index is larger than the raw logs (typically 1.1–1.5× after compression); Loki's is smaller (it compresses chunks and indexes only labels). This is why Loki is cheaper at the same volume.
- **Query volume** — expensive queries (broad selector + `| json`) consume backend CPU. On Loki, this is largely a performance concern; on ES, queries over huge time ranges are a real cost and a real outage risk.

### Retention Strategy That Survives Audit
The tiering that works in practice:
- **Hot, 7–14 days** — everything, searchable interactively. This is what you use during and after an incident.
- **Warm, 30–90 days** — still searchable but on cheaper storage; Loki on S3 with a retention policy, or ES with ILM to warm/cold nodes.
- **Cold/archive, 1+ years** — object storage in Parquet or compressed JSON, queried on demand (Athena, DuckDB, or a Loki "recent enough" subset). This is what satisfies compliance retention without paying hot-tier prices.
- **Delete** — after the compliance period, deliberately.

The thing that gets missed: **you must know which tier an incident's logs are in.** A 90-day investigation that needs to correlate an event from 60 days ago will not find it in a 14-day hot tier — and if there is no warm tier configured, it will not find it at all.

### The Questions Logs Are Actually For
Worth stating, because the pipeline should be judged against them:
- **"What happened during this incident?"** — the primary question; needs the last few days, at full fidelity.
- **"What happened just before this alert?"** — the reason alerts usually link to logs; needs seconds of precision and the ability to filter by trace ID.
- **"Has this happened before?"** — a full-text search over a longer window; the question that justifies retention.
- **"What does this error look like in aggregate?"** — an aggregation query, which is the one place ES is genuinely better than Loki.
- **"Who accessed this data?"** — an audit question that needs retention, immutability, and access controls, not just storage.

A centralized logging system that answers the first two well and the third poorly is a working system for incident response. One that also answers the fourth and fifth is an audit system. They are not the same build, and conflating them is how teams end up paying hot-tier prices for year-old logs nobody reads.

---

## 11. Production Best Practices & Real-World Traps

1. **Always Configure Disk-Backed Buffering on Log Shippers:**
   - During a network partition or Loki maintenance window, memory-only buffers drop logs or OOM-kill the shipper daemon. Configure a bounded disk buffer (`512 MB`) so queued logs flush automatically once connectivity recovers.
2. **Never Use High-Cardinality Values as Loki Labels:**
   - In Grafana Loki, putting `user_id`, `request_id`, or `client_ip` into **stream labels** explodes index cardinality and crashes the ingester! Keep labels low-cardinality (`env`, `region`, `host`, `service`) and leave high-cardinality fields inside the JSON log body for LogQL pipeline filtering.
3. **Sync Time Across Every Host (`chronyd` / NTP):**
   - Correlating logs across 50 microservices during an incident is impossible if server clocks drift by even 3 seconds. Verify **`chronyc tracking`** is synchronized (`Stratum 2/3`, `<1ms` offset) across your entire fleet.

### More Traps Worth Knowing
4. **`entry too far behind` (Loki) / rejected out-of-order entries.** Loki rejects entries whose timestamp is earlier than the chunk's newest by more than `max_chunk_age` (typically 1–2 hours). This happens when a shipper replays an old disk queue after a long outage, or when a host's clock jumps backward after an NTP correction. The symptom is dropped events that the *application* logged correctly, and the fix is either shrinking the replay window or accepting the gap. It is also the reason a host with a broken clock produces a burst of rejections when `chronyd` finally corrects it.
5. **inotify watch limits on hosts with many log files.** A shipper tailing `/var/log/containers/*.log` on a node with 200 pods uses 200+ inotify watches. The default `fs.inotify.max_user_watches` (8192 on older kernels, 65536 on many modern ones) is exceeded on large nodes, and new log files are simply **not watched** — the symptom is a specific pod's logs going missing while the rest work. `sysctl fs.inotify.max_user_watches` is the check; raising it is the fix.
6. **Log rotation and the open-inode problem.** A shipper that opens a file and tails it keeps the inode even after `logrotate` renames it — so it continues reading the *rotated* file, and the newly created `/var/log/nginx/access.log` is never read. Vector, Fluent Bit, and Promtail all detect the inode change (via file ID, not name) and reopen; a hand-rolled `tail -F` in a cron job does not. If a service's recent logs are missing from the backend but present on disk, the shipper is reading a stale inode.
7. **A shipper that quietly stopped after an upgrade.** The most common cause of "logs stopped for this host at 03:14" is not a pipeline failure — it is an unattended package upgrade that replaced the shipper binary and left the old process running (or failed to restart it). `systemctl status vector` / `fluent-bit` / `alloy` on a host where logs are missing is the first check, and the second is whether the **config file was rewritten by the package** — a dpkg/rpm conffile conflict that silently keeps the old config or resets it to the distro default.
8. **Multiline parsers that split on a `DEBUG` line.** A Java stack parser configured to start a new event on `^[0-9]{4}-` will fragment a stack that contains a timestamp inside a log message. The test is to replay a known stack through the shipper (`vector test`, or a test pipeline) before shipping it fleet-wide. Multiline bugs are subtle because they produce *plausible* single-line events that are individually useless.
9. **Backend watermark / read-only cluster.** Elasticsearch goes into a read-only block when disk usage crosses the low watermark (default 85%) and again at the high watermark (default 90%). The log pipeline then fails fleet-wide, with shippers receiving 403s. The fix is to **alert on the ES cluster's disk usage** at a threshold well below the watermark (70%), not to rely on the backend to fail loudly. The classic incident is a log-volume spike that fills the ES disk, which is discovered only when an unrelated team's logs stop arriving.
10. **Container log volume from a crashloop.** A pod crashlooping at startup writes its startup error to stdout on every restart — hundreds of times per minute. On a busy node, this is the single largest log source and it floods the backend with identical lines. The controls are: a **rate limit in the shipper** per container, a **log level** that doesn't print the full stack on every retry, and an alert on crashloop **as a Kubernetes event**, not as a log pattern.
11. **The `Promtail` → `Alloy` migration, now overdue.** Promtail has been end of life since March 2026; new deployments must not start on it, and any you find still running are unpatched software to migrate to Alloy or Vector. The migration is not a config drop-in — Alloy uses a different (River/HCL-like) config language — and it is easier to do voluntarily than during an incident when a critical feature is found to have no Promtail equivalent.
12. **DNS failure taking down the whole pipeline silently.** The shipper resolves `loki.observability.internal` at startup and (depending on the client) may not re-resolve on failure. A DNS change or an outage leaves shippers unable to reach the backend while `systemctl status` shows the process is fine. The health metric that catches this is **sink error rate**, not process liveness — and it must be alerting, not just dashboards.
13. **TLS certificate rotation and the client that didn't pick it up.** A shipper with a cached TLS session or a pinned certificate will start failing at the certificate's expiry with `x509: certificate has expired or is not yet valid`. The shipper's log is the only place this shows up; the backend is healthy and other shippers are fine. The fix is to alert on **certificate expiry** from the backend side (many backends expose it) and to avoid pinning where possible.
14. **Querying the whole retention window by mistake.** A LogQL query with `{env="prod"}` and no time bound, or an ES query with `@timestamp` unconstrained, will scan the entire retained dataset. On Loki this is a multi-minute query that ties up the querier; on ES it is a query that can OOM a data node. Every UI defaults to a time range for a reason — **always set one before adding a broad selector**.
15. **Logs as a substitute for metrics.** `count_over_time({...} |= "error" [5m]) > 10` is a legitimate alert, but a system that alerts on **every** error by counting log lines will page on transient blips and miss slow degradations. Metrics (Prometheus) are cheap to aggregate and alert on; logs are expensive to count and should be reserved for patterns that require the log body (specific error strings, stack fingerprints). The rule: **alert on metrics, investigate with logs.**

**Practice:**

- [ ] Identify the active shipper on a host (`systemctl status vector fluent-bit alloy promtail 2>/dev/null`) and confirm its config file location
- [ ] Demonstrate the rotation-inode trap: `tail -F` a file, rotate it, and show that the tailer is still reading the rotated file while the new file is unwatched; then confirm that Vector/Fluent Bit detect the inode change and reopen

---

## Self-Check Questions

> [!question]- 1. Name the five stages of a log pipeline.
> Produce (the app, journald or the kernel writes), collect (an agent reads files, the journal or container logs), process (parse, enrich, redact), buffer (memory, then disk), ship (batched and compressed to the backend).

> [!question]- 2. Logs from one service are missing in the backend. Which stages do you check, and how?
> Produce: does it log where the agent looks, at the expected level? Collect: is that file, unit or pod in the agent's config, and did a rotation or inotify limit lose it? Ship: the agent's own metrics and logs for errors, backend 429s or expired certificates.

> [!question]- 3. Which lightweight shippers would you consider, and what replaced Promtail?
> Vector, Fluent Bit, and Grafana Alloy, which replaced Promtail for Loki (Promtail has been end of life since March 2026).

> [!question]- 4. How do Loki and Elasticsearch/OpenSearch differ in what they index?
> Loki indexes only a small set of labels and scans the raw chunks at query time, so storage is cheap and label choice matters. Elasticsearch indexes the full text, so searches are fast and flexible but storage and indexing cost much more.

> [!question]- 5. What is the Loki label rule, and why does it matter?
> Labels must have few values, bounded by your infrastructure (env, cluster, host, service), not by your data. Each label combination is a separate stream, so a user ID or request ID as a label creates millions of streams and breaks performance.

> [!question]- 6. Why is structured (JSON) logging the prerequisite for everything else?
> Fields such as level, service and trace ID can be filtered and aggregated directly instead of guessed with fragile regexes, and a stack trace stays one event instead of one event per line.

> [!question]- 7. What are the options for multi-line stack traces, from best to worst?
> Log the whole event as one JSON line; join continuation lines with the agent's multiline parser; reassemble at query time (expensive and brittle).

> [!question]- 8. What delivery guarantee do log pipelines really give, and what follows from it?
> At least once: retries and replays can duplicate events. Don't count log lines for exact numbers; use metrics for counts and logs for content.

> [!question]- 9. A bounded buffer is full. What is the difference between `drop_oldest` and `drop_newest`?
> `drop_oldest` keeps the most recent logs (what is happening now). `drop_newest` keeps the earliest ones (useful if the incident started at the beginning of the gap). Choose deliberately.

> [!question]- 10. Which secrets leak into logs most often, and where is the best place to stop them?
> Authorization headers, connection strings with passwords, API keys in error messages, session cookies, passwords typed into the username field. Best: don't log them in the application; then redact in the shipper; then restrict who can read the backend.

> [!question]- 11. Why are NTP and timestamps with time zones essential for central logging?
> Correlating events across hosts depends on their clocks agreeing. A timestamp without an offset is read in the shipper's time zone, so hosts in different zones appear hours apart in the merged view.

> [!question]- 12. What does a container log line on disk look like, and what does `P` mean?
> The CRI format: `TIMESTAMP stream F|P message`, e.g. `2026-11-25T14:02:11Z stderr F ERROR payment failed`. `F` is a full line; `P` is a partial one, a long line the runtime split.

> [!question]- 13. Describe a retention strategy that satisfies both incidents and audits.
> Hot, searchable storage for 7 to 14 days, warm cheaper storage for 30 to 90 days, compressed archive in object storage for the compliance period, then deliberate deletion. Know which tier holds the logs you need.

---

## Quick Cheat Sheet

| Item | Practice |
| :--- | :--- |
| Shippers | Vector · Fluent Bit · Grafana Alloy (replaces Promtail) |
| Backends | Loki (labels + cheap chunks) · OpenSearch / Elasticsearch (full-text index) |
| Good Loki labels | `env`, `cluster`, `host`, `service`/`unit`, maybe `level` |
| Never a label | user ID, request or trace ID, IP address, URL path |
| LogQL | `{service="api", env="prod"} \|= "timeout" \| json \| status >= 500` |
| Multi-line | log one JSON event; else the agent's multiline parser |
| Delivery | at least once: expect duplicates, count with metrics |
| Buffers | disk buffer + an explicit `when_full` choice |
| Secrets | don't log them; redact in the shipper; restrict read access |
| Time | NTP everywhere; ISO 8601 timestamps with offset (`Z`) |
| Retention | hot 7-14 d · warm 30-90 d · archive for compliance · delete |
| Shipper health | watch its metrics: events in/out, errors, buffer use |

---

## Connections
- **Parent:** [[14 - Logs Management]]
- **Sibling Sub-Nodes:** [[Logs Location]], [[Reading & Filtering Logs]], [[Log Rotation|Log Rotation (logrotate)]], [[System Logging|System Logging (rsyslog & journald)]]
- **Related Spine Notes:** [[Loki]], [[Elastic Stack]], [[Monitoring|Prometheus]], [[Grafana]]
