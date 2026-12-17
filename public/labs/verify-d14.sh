#!/usr/bin/env bash
# Capstone check for D14 - Reliability and Incident Response. It reads your
# reliability folder and checks it. It starts nothing and changes nothing.
# Expected content (names can differ, the script searches the folder):
#   an incident process document (severity levels, roles, escalation)    *.md
#   runbooks (one per alert)                                              *.md
#   a postmortem                                                          *.md
#   a k6 load test (*.js) and a capacity plan (*.md)
#   chaos experiment records                                              *.md
#   Kubernetes or Compose manifests with health checks                    *.yaml
#   PostgreSQL settings with WAL archiving (postgresql.conf or compose/manifest args)
#   alert rules for backups (Prometheus rules, *.yaml)
#   a restore drill record with measured RTO and RPO                      *.md
# Needs: python3 with PyYAML.
# Usage: verify-d14.sh path/to/folder
set -u
DIR=${1:?path to your reliability folder}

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
trap 'rm -r "$WORK"' EXIT

# ---- checks 1-9 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$DIR" >"$WORK/results.txt" <<'PY'
import datetime, os, re, sys, yaml
root = sys.argv[1]
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")
rel = lambda p: os.path.relpath(p, root)
SKIPDIRS = {".git", "node_modules", ".venv", "venv"}

md, js, docs, conf = [], [], [], []
for d, dirs, files in os.walk(root):
    dirs[:] = [x for x in dirs if x not in SKIPDIRS]
    for f in files:
        p = os.path.join(d, f)
        try:
            t = open(p, errors="replace").read()
        except Exception:
            continue
        if f.endswith(".md"): md.append((p, t))
        elif f.endswith((".js", ".ts")): js.append((p, t))
        elif f.endswith(".conf"): conf.append((p, t))
        elif f.endswith((".yml", ".yaml")):
            conf.append((p, t))
            try:
                for doc in yaml.safe_load_all(t):
                    if isinstance(doc, dict): docs.append((p, doc))
            except Exception as e:
                print(f"0|FAIL|parse|{rel(p)}: " + " ".join(str(e).split()).replace("|", "/"))

def heads(t): return [h.strip().lower() for h in re.findall(r"^#{1,4}\s+(.+)$", t, re.M)]
def has(hs, *words): return any(any(w in h for w in words) for h in hs)
def kind(t, *words):
    hs = heads(t)
    return all(has(hs, *w) if isinstance(w, tuple) else has(hs, w) for w in words)

# 1 incident process: severities, roles, escalation, update rhythm
probs = []
proc = [(p, t) for p, t in md if re.search(r"\bSEV-?1\b", t) and re.search(r"\bSEV-?2\b", t)]
if not proc: probs.append("no document defining SEV1 and SEV2")
for p, t in proc[:1]:
    low = t.lower()
    if "incident commander" not in low and not re.search(r"\bIC\b", t): probs.append(f"{rel(p)}: no incident commander role")
    if "escalat" not in low: probs.append(f"{rel(p)}: no escalation policy")
    if not re.search(r"\b(\d+)\s*(min|minutes)\b", low): probs.append(f"{rel(p)}: no times (acknowledge within, update every N minutes)")
    if "status" not in low and "update" not in low: probs.append(f"{rel(p)}: no communication rhythm")
out(1, not probs, "Incident process: severity levels, incident commander, escalation and update rhythm", probs)

# 2 runbooks: symptoms, mitigation, escalation
probs = []
rbs = [(p, t) for p, t in md if has(heads(t), "symptom") and not re.search(r"\bSEV-?1\b", t)]
if not rbs: probs.append("no runbook (a Markdown file with a Symptoms section)")
for p, t in rbs:
    hs = heads(t)
    if not has(hs, "mitigat", "resolution", "fix", "rollback", "roll back"): probs.append(f"{rel(p)}: no mitigation section")
    if not has(hs, "escalat"): probs.append(f"{rel(p)}: no escalation section")
    if not re.search(r"```", t): probs.append(f"{rel(p)}: no commands to run")
out(2, not probs, f"{len(rbs)} runbook(s) with symptoms, mitigation, escalation and commands", probs)

# 3 a blameless postmortem with owned, dated action items
probs = []
pms = [(p, t) for p, t in md if has(heads(t), "timeline") and has(heads(t), "action")]
if not pms: probs.append("no postmortem (sections Timeline and Action items)")
for p, t in pms:
    hs = heads(t)
    for need in (("summary",), ("impact",), ("contributing", "factor", "cause")):
        if not has(hs, *need): probs.append(f"{rel(p)}: no {need[0]} section")
    low = t.lower()
    if re.search(r"root cause:?\s*human error|be more careful|pay more attention", low):
        probs.append(f"{rel(p)}: blames people (human error / be more careful)")
    sect = re.split(r"^#{1,4}\s+.*action.*$", t, flags=re.M | re.I)
    acts = sect[1] if len(sect) > 1 else ""
    acts = re.split(r"^#{1,4}\s", acts, flags=re.M)[0]
    rows = [l for l in acts.splitlines() if l.strip().startswith(("|", "-", "*")) and not re.match(r"^\|\s*:?-", l.strip())]
    rows = [r for r in rows if not re.search(r"\|\s*action\s*\|", r, re.I)]
    if not rows: probs.append(f"{rel(p)}: no action items listed")
    for r in rows:
        if not re.search(r"\d{4}-\d{2}-\d{2}", r): probs.append(f"{rel(p)}: action without a due date: {r.strip()[:50]}")
        elif re.search(r"\|\s*(team|everyone|all|tbd|)\s*\|", r, re.I): probs.append(f"{rel(p)}: action without one owner: {r.strip()[:50]}")
    if not re.search(r"\d+(\.\d+)?\s*%|\d+\s+(of|out of)\s+\d+", t): probs.append(f"{rel(p)}: impact has no numbers")
out(3, not probs, f"Blameless postmortem with impact numbers and owned, dated action items ({len(pms)})", probs)

# 4 load test: open model with thresholds, and a capacity plan
probs = []
k6 = [(p, t) for p, t in js if "k6" in t]
if not k6: probs.append("no k6 test")
for p, t in k6:
    if not re.search(r"(constant|ramping)-arrival-rate", t): probs.append(f"{rel(p)}: closed model only (use an arrival-rate executor)")
    if "thresholds" not in t: probs.append(f"{rel(p)}: no thresholds, so the run never fails")
    elif not re.search(r"http_req_failed", t) or not re.search(r"http_req_duration", t):
        probs.append(f"{rel(p)}: thresholds should cover errors and latency")
    if re.search(r"p\(95\)|p\(99\)", t) is None and "thresholds" in t: probs.append(f"{rel(p)}: latency threshold is not a percentile")
cap = [(p, t) for p, t in md if re.search(r"capacity", t, re.I) and re.search(r"(per second|/s|rps|req/s)", t, re.I)]
if not cap: probs.append("no capacity plan (a Markdown file with capacity and a rate per second)")
for p, t in cap[:1]:
    low = t.lower()
    if not re.search(r"n\+1|headroom|failure of one|lose one|zone", low): probs.append(f"{rel(p)}: no headroom or failure tolerance")
    if not re.search(r"max_connections|connection|pool|database", low): probs.append(f"{rel(p)}: no shared limit (database, connections)")
out(4, not probs, "Load test uses an arrival rate with error and percentile thresholds; capacity plan has headroom and shared limits", probs)

# 5 chaos experiments written as experiments
probs = []
ch = [(p, t) for p, t in md if has(heads(t), "hypothes")]
if not ch: probs.append("no chaos experiment record (a Hypothesis section)")
for p, t in ch:
    hs = heads(t)
    for need in (("steady",), ("blast", "scope"), ("abort", "stop", "rollback"), ("result", "observ", "finding")):
        if not has(hs, *need): probs.append(f"{rel(p)}: no {need[0]} section")
out(5, not probs, f"{len(ch)} chaos experiment(s) with steady state, hypothesis, blast radius, abort and result", probs)

# 6 health checks: readiness separate from liveness, liveness not on dependencies
probs = []
def pods(d):
    k = d.get("kind")
    if k in ("Deployment", "StatefulSet", "DaemonSet"): return ((d.get("spec") or {}).get("template") or {}).get("spec") or {}
    if k == "Pod": return d.get("spec") or {}
wl = [(p, d, pods(d)) for p, d in docs if pods(d)]
compose = [(p, d) for p, d in docs if isinstance(d.get("services"), dict)]
if not wl and not compose: probs.append("no Kubernetes workload or Compose file")
def probe_path(pr):
    if not pr: return None
    return str((pr.get("httpGet") or {}).get("path") or (pr.get("exec") or {}).get("command") or (pr.get("tcpSocket") or {}).get("port"))
for p, d, s in wl:
    for c in s.get("containers") or []:
        n = f"{d['kind']}/{d['metadata'].get('name')}/{c.get('name')}"
        rp, lp = probe_path(c.get("readinessProbe")), probe_path(c.get("livenessProbe"))
        if not rp: probs.append(f"{n}: no readinessProbe")
        if lp and rp and lp == rp: probs.append(f"{n}: liveness and readiness check the same thing")
        if lp and re.search(r"db|database|ready|deps|depend", lp, re.I): probs.append(f"{n}: liveness checks dependencies ({lp})")
if compose and not wl:
    for p, d in compose:
        for name, svc in d["services"].items():
            if isinstance(svc, dict) and svc.get("ports") and not svc.get("healthcheck"):
                probs.append(f"{rel(p)}: service {name} has no healthcheck")
out(6, not probs, "Health checks: readiness on, liveness separate and not on dependencies", probs)

# 7 database backups: WAL archiving with a bounded RPO
probs = []
alltext = "\n".join(t for _, t in conf)
if not re.search(r"archive_mode\s*[=:]?\s*['\"]?on", alltext): probs.append("archive_mode=on not found")
if not re.search(r"archive_command|archive_library|wal-g|pgbackrest|barman", alltext, re.I): probs.append("no archive_command or backup tool")
m = re.search(r"archive_timeout\s*[=:]?\s*['\"]?(\d+)\s*(s|min)?", alltext)
if not m: probs.append("no archive_timeout, so the RPO is unbounded on a quiet database")
else:
    secs = int(m.group(1)) * (60 if (m.group(2) or "") == "min" else 1)
    if secs > 900: probs.append(f"archive_timeout {secs}s is longer than 15 minutes")
out(7, not probs, "PostgreSQL archives WAL continuously with a bounded archive_timeout", probs)

# 8 backups are monitored
probs = []
rules = [r for p, d in docs for g in (d.get("groups") or []) if isinstance(g, dict) for r in (g.get("rules") or []) if isinstance(r, dict) and r.get("alert")]
bk = [r for r in rules if re.search(r"archiv|backup|wal", str(r.get("expr", "")) + str(r.get("alert", "")), re.I)]
if not bk: probs.append("no alert on WAL archiving or backup age")
for r in bk:
    if "for" not in r: probs.append(f"{r['alert']}: no for:")
    if not ((r.get("annotations") or {}).get("runbook_url")): probs.append(f"{r['alert']}: no runbook_url")
out(8, not probs, f"{len(bk)} alert(s) on failing archiving or stale backups, with runbooks", probs)

# 9 a restore drill with measured RTO and RPO, recent
probs = []
dr = [(p, t) for p, t in md if re.search(r"\bRTO\b", t) and re.search(r"\bRPO\b", t) and re.search(r"drill|restore", t, re.I)]
if not dr: probs.append("no restore drill record (mentions RTO, RPO and restore/drill)")
for p, t in dr[:1]:
    if not re.search(r"RTO[^\n]{0,40}?\d+\s*(s|sec|second|min|minute|h|hour)", t, re.I): probs.append(f"{rel(p)}: RTO has no measured value")
    if not re.search(r"RPO[^\n]{0,40}?\d+\s*(s|sec|second|min|minute|h|hour)", t, re.I): probs.append(f"{rel(p)}: RPO has no measured value")
    dates = [datetime.date.fromisoformat(x) for x in re.findall(r"\b(20\d\d-\d\d-\d\d)\b", t)]
    if not dates: probs.append(f"{rel(p)}: no date")
    elif (datetime.date.today() - max(dates)).days > 100: probs.append(f"{rel(p)}: last drill more than 100 days ago")
    if not re.search(r"recovery_target|point.in.time|pitr", t, re.I): probs.append(f"{rel(p)}: not a point-in-time restore")
out(9, not probs, "A recent restore drill to a point in time, with measured RTO and RPO", probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$n" = 0 ]; then echo "     parse error: $probs"; continue; fi
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"

# 10. judged by you
skip 10 "You ran a game day or incident drill with assigned roles, and the alert, runbook and rollback worked as written" "judge it yourself"

summary d14
