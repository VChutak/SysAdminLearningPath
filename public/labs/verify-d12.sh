#!/usr/bin/env bash
# Capstone check for D12 - Observability. It reads the configuration folder of
# your observability stack and checks it. It starts nothing and changes nothing.
# Expected layout (names can differ, the script searches the folder):
#   otelcol.yaml (or any file with receivers/exporters/service.pipelines)
#   prometheus.yml and rule files (groups: ...)
#   alertmanager.yml (route: ... receivers: ...)
#   grafana provisioning: datasources and dashboards (*.yaml and *.json)
# If promtool and amtool are installed, they also check the files.
# Needs: python3 with PyYAML.
# Usage: verify-d12.sh path/to/folder
set -u
DIR=${1:?path to your observability config folder}

# ---- helpers: each check prints one line; the last line is the code to paste ----
PASSED=()
FAILED=()
pass() { PASSED+=("$1"); printf '\033[32mPASS\033[0m %s. %s\n' "$1" "$2"; }
fail() { FAILED+=("$1"); printf '\033[31mFAIL\033[0m %s. %s\n     -> %s\n' "$1" "$2" "$3"; }
skip() { printf '\033[33mSKIP\033[0m %s. %s (%s)\n' "$1" "$2" "$3"; }
summary() {
  local IFS=,
  echo
  echo "Paste this line into the capstone box on the spine page:"
  echo "CAPSTONE $1 PASS ${PASSED[*]:-none} FAIL ${FAILED[*]:-none}"
}
command -v python3 >/dev/null 2>&1 || { echo "python3 is not installed"; exit 2; }
python3 -c 'import yaml' 2>/dev/null || { echo "PyYAML is missing: pip install pyyaml"; exit 2; }
[ -d "$DIR" ] || { echo "no such folder: $DIR"; exit 2; }
WORK=$(mktemp -d)

# ---- optional tool checks, used by checks 2, 6 and 8 ----
PROMTOOL=skip
AMTOOL=skip
if command -v promtool >/dev/null 2>&1; then
  PROMTOOL=ok
  while IFS= read -r f; do
    if grep -q '^groups:' "$f"; then
      promtool check rules "$f" >>"$WORK/promtool.txt" 2>&1 || PROMTOOL="fail: promtool check rules $f"
    fi
    if grep -q '^tests:' "$f"; then
      (cd "$(dirname "$f")" && promtool test rules "$(basename "$f")") >>"$WORK/promtool.txt" 2>&1 \
        || PROMTOOL="fail: promtool test rules $f"
    fi
  done < <(find "$DIR" -name '*.y*ml' -type f)
fi
if command -v amtool >/dev/null 2>&1; then
  AMTOOL=ok
  while IFS= read -r f; do
    if grep -q '^route:' "$f"; then
      amtool check-config "$f" >>"$WORK/amtool.txt" 2>&1 || AMTOOL="fail: amtool check-config $f"
    fi
  done < <(find "$DIR" -name '*.y*ml' -type f)
fi

# ---- checks 1-8 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$DIR" "$PROMTOOL" "$AMTOOL" >"$WORK/results.txt" <<'PY'
import json, os, re, sys, yaml
root, promtool, amtool = sys.argv[1:4]
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")

docs, jsons = [], []
for d, _, files in os.walk(root):
    for f in files:
        p = os.path.join(d, f)
        try:
            if f.endswith((".yml", ".yaml")):
                for doc in yaml.safe_load_all(open(p)):
                    if isinstance(doc, dict): docs.append((p, doc))
            elif f.endswith(".json"):
                jsons.append((p, json.load(open(p))))
        except Exception as e:
            print(f"0|FAIL|parse|{p}: " + " ".join(str(e).split()).replace("|", "/"))
rel = lambda p: os.path.relpath(p, root)

# 1 collector: traces, metrics and logs pipelines, memory_limiter first
probs = []
col = [(p, d) for p, d in docs if isinstance(d.get("service"), dict) and "pipelines" in d["service"]]
if not col: probs.append("no OpenTelemetry Collector config (service.pipelines)")
for p, d in col:
    pipes = d["service"]["pipelines"] or {}
    for sig in ("traces", "metrics", "logs"):
        names = [k for k in pipes if k.split("/")[0] == sig]
        if not names: probs.append(f"{rel(p)}: no {sig} pipeline")
        for k in names:
            pl = pipes[k] or {}
            if not pl.get("receivers") or not pl.get("exporters"):
                probs.append(f"{rel(p)}: {k} needs receivers and exporters")
            procs = pl.get("processors") or []
            if not procs or not procs[0].startswith("memory_limiter"):
                probs.append(f"{rel(p)}: {k} should start with memory_limiter")
            if any(x.split("/")[0] == "debug" for x in pl.get("exporters") or []):
                probs.append(f"{rel(p)}: {k} still exports to debug")
out(1, not probs, "Collector has traces, metrics and logs pipelines with memory_limiter first", probs)

# rule files
groups = [(p, g) for p, d in docs for g in (d.get("groups") or []) if isinstance(g, dict)]
rules = [(p, r) for p, g in groups for r in (g.get("rules") or [])]
alerts = [(p, r) for p, r in rules if "alert" in r]
records = [(p, r) for p, r in rules if "record" in r]

# 2 recording rules named level:metric:operations
probs = []
if not records: probs.append("no recording rules")
for p, r in records:
    if r["record"].count(":") < 2: probs.append(f"{r['record']}: name it level:metric:operations")
if promtool.startswith("fail"): probs.append(promtool)
out(2, not probs, f"{len(records)} recording rule(s), named level:metric:operations"
    + (", promtool check passed" if promtool == "ok" else ""), probs)

# 3 every alert has for, severity, summary and runbook_url
probs = []
if not alerts: probs.append("no alerting rules")
for p, r in alerts:
    a, lab, ann = r["alert"], r.get("labels") or {}, r.get("annotations") or {}
    if "for" not in r: probs.append(f"{a}: no for:")
    if "severity" not in lab: probs.append(f"{a}: no severity label")
    if "summary" not in ann: probs.append(f"{a}: no summary")
    if "runbook_url" not in ann: probs.append(f"{a}: no runbook_url")
out(3, not probs, f"{len(alerts)} alert(s), each with for, severity, summary and runbook_url", probs)

# 4 SLO burn-rate alert over two windows
probs = []
rec = {r["record"]: r["expr"] for _, r in records}
def windows(expr, depth=0):
    w = set(re.findall(r"\[(\d+[smhdw])\]", expr))
    if depth < 3:
        for name, e in rec.items():
            if re.search(r"(?<![\w:])" + re.escape(name) + r"(?![\w:])", expr):
                w |= windows(e, depth + 1)
    return w
burn = [a for _, a in alerts if " and " in a["expr"] and len(windows(a["expr"])) >= 2]
if not burn: probs.append("no alert that compares a long and a short window with and")
out(4, not probs, "Multi-window burn-rate alert: " + ", ".join(a["alert"] for a in burn[:3]), probs)

# 5 an alert for missing data
probs = []
nodata = [a["alert"] for _, a in alerts if re.search(r"\babsent(_over_time)?\(|\bup\s*==\s*0", a["expr"])]
if not nodata: probs.append("no absent(), absent_over_time() or up == 0 alert: burn-rate alerts go quiet when data stops")
out(5, not probs, "Alert for missing telemetry: " + ", ".join(nodata[:3]), probs)

# 6 alertmanager routing
probs = []
am = [(p, d) for p, d in docs if isinstance(d.get("route"), dict) and "receivers" in d]
if not am: probs.append("no Alertmanager config (route and receivers)")
for p, d in am:
    rt = d["route"]
    if not rt.get("receiver"): probs.append(f"{rel(p)}: route has no default receiver")
    if not rt.get("group_by"): probs.append(f"{rel(p)}: route has no group_by")
    if not rt.get("routes"): probs.append(f"{rel(p)}: no child routes (e.g. severity=page to on-call)")
    if not d.get("inhibit_rules"): probs.append(f"{rel(p)}: no inhibit_rules")
    names = {r.get("name") for r in d.get("receivers") or []}
    def walk(r):
        if r.get("receiver") and r["receiver"] not in names: probs.append(f"{rel(p)}: unknown receiver {r['receiver']}")
        for c in r.get("routes") or []: walk(c)
    walk(rt)
if amtool.startswith("fail"): probs.append(amtool)
out(6, not probs, "Alertmanager routes, groups and inhibits" + (", amtool check passed" if amtool == "ok" else ""), probs)

# 7 grafana provisioning
probs = []
ds = [x for _, d in docs for x in (d.get("datasources") or []) if isinstance(x, dict)]
types = {x.get("type") for x in ds}
if "prometheus" not in types: probs.append("no provisioned Prometheus datasource")
if not types & {"loki", "tempo", "jaeger", "elasticsearch"}: probs.append("no provisioned logs or traces datasource")
prov = [x for _, d in docs for x in (d.get("providers") or []) if isinstance(x, dict)]
if not prov: probs.append("no dashboard provider (provisioning/dashboards)")
dash = [(p, d) for p, d in jsons if isinstance(d, dict) and "panels" in d]
if not dash: probs.append("no dashboard JSON")
for p, d in dash:
    if not d.get("uid"): probs.append(f"{rel(p)}: dashboard has no uid")
out(7, not probs, f"Grafana: {len(ds)} datasource(s), {len(dash)} dashboard(s) as code", probs)

# 8 alerts are unit-tested and no grouping by high-cardinality labels
probs = []
tests = [p for p, d in docs if "tests" in d and "rule_files" in d]
if not tests: probs.append("no promtool unit test file (rule_files + tests)")
if promtool.startswith("fail"): probs.append(promtool)
bad = re.compile(r"\b(user_?id|customer_?id|email|session_?id|request_?id|trace_?id|span_?id|order_?id|ip|client_ip|url|path)\b")
for _, r in rules:
    for m in re.finditer(r"\bby\s*\(([^)]*)\)", r["expr"]):
        hit = bad.findall(m.group(1))
        if hit: probs.append(f"{r.get('alert') or r.get('record')}: groups by {', '.join(hit)}")
out(8, not probs, "Alert rules have unit tests; no rule groups by a per-user or per-request label"
    + (", promtool test passed" if promtool == "ok" else ""), probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$n" = 0 ]; then echo "     parse error: $probs"; continue; fi
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"
[ -s "$WORK/promtool.txt" ] && grep -E 'FAILED|error' "$WORK/promtool.txt" | head -5

# 9. judged by you
skip 9 "You broke the service, watched the burn-rate alert fire, followed a trace from the alert to the log line, and saw it resolve" "judge it yourself"

summary d12
