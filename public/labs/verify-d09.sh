#!/usr/bin/env bash
# Capstone check for D09 - Kubernetes. It renders your manifests (Kustomize
# directory, Helm chart, or plain YAML files), converts them to JSON with
# kubectl --dry-run=client and checks them. If a cluster is reachable it also
# validates them with --dry-run=server. It never creates or changes anything.
# Needs: kubectl, python3; helm only for a chart.
# Usage: verify-d09.sh <manifest-dir> [helm-values-file]
set -u
DIR=${1:?directory with kustomization.yaml, Chart.yaml or *.yaml manifests}
VALUES=${2:-}

# ---- helpers: each check prints one line; the last line is the code to paste ----
PASSED=()
FAILED=()
pass() { PASSED+=("$1"); printf '\033[32mPASS\033[0m %s. %s\n' "$1" "$2"; }
fail() { FAILED+=("$1"); printf '\033[31mFAIL\033[0m %s. %s\n     -> %s\n' "$1" "$2" "$3"; }
skip() { printf '\033[33mSKIP\033[0m %s. %s (%s)\n' "$1" "$2" "$3"; }
need() { command -v "$1" >/dev/null 2>&1; }
summary() {
  local IFS=,
  echo
  echo "Paste this line into the capstone box on the spine page:"
  echo "CAPSTONE $1 PASS ${PASSED[*]:-none} FAIL ${FAILED[*]:-none}"
}
need kubectl || { echo "kubectl is not installed"; exit 2; }
need python3 || { echo "python3 is not installed"; exit 2; }
[ -d "$DIR" ] || { echo "no such directory: $DIR"; exit 2; }
WORK=$(mktemp -d)

# ---- render ----
if [ -f "$DIR/kustomization.yaml" ] || [ -f "$DIR/kustomization.yml" ]; then
  how="kustomize"; kubectl kustomize "$DIR" >"$WORK/all.yaml" 2>"$WORK/render.err"
elif [ -f "$DIR/Chart.yaml" ]; then
  need helm || { echo "helm is needed to render a chart"; exit 2; }
  how="helm"
  if [ -n "$VALUES" ]; then helm template capstone "$DIR" -f "$VALUES" >"$WORK/all.yaml" 2>"$WORK/render.err"
  else helm template capstone "$DIR" >"$WORK/all.yaml" 2>"$WORK/render.err"; fi
else
  how="plain YAML"
  find "$DIR" -maxdepth 2 \( -name '*.yaml' -o -name '*.yml' \) -print0 | sort -z | xargs -0 -r awk 'FNR==1{print "---"}{print}' >"$WORK/all.yaml" 2>"$WORK/render.err"
fi
rc=$?

# 1. renders and validates
probs=()
if [ $rc -ne 0 ] || [ ! -s "$WORK/all.yaml" ]; then
  probs+=("rendering with $how failed: $(head -c 200 "$WORK/render.err")")
elif ! kubectl create --dry-run=client -o json -f "$WORK/all.yaml" >"$WORK/raw.json" 2>"$WORK/client.err"; then
  probs+=("kubectl cannot parse the manifests: $(head -c 200 "$WORK/client.err")")
fi
server="not checked (no cluster reachable)"
if [ ${#probs[@]} -eq 0 ] && kubectl version --request-timeout=5s >/dev/null 2>&1; then
  if kubectl apply --dry-run=server -f "$WORK/all.yaml" >"$WORK/server.log" 2>&1; then server="valid on the cluster"
  else
    # a missing namespace is not a manifest error
    if grep -q 'namespaces ".*" not found' "$WORK/server.log" && ! grep -v 'namespaces ".*" not found' "$WORK/server.log" | grep -qi error; then
      server="valid except for namespaces that do not exist yet"
    else probs+=("server-side dry run fails: $(grep -m1 -i error "$WORK/server.log" | head -c 250)"); fi
  fi
fi
if [ ${#probs[@]} -eq 0 ]; then pass 1 "Manifests render with $how and parse; server dry run: $server"
else fail 1 "Render and validate" "$(IFS=';'; echo "${probs[*]}")"; fi
if [ ! -s "$WORK/raw.json" ]; then
  for n in 2 3 4 5 6 7; do fail "$n" "Not checked" "the manifests did not render"; done
  skip 8 "Rolled out, rolled back and debugged on a cluster" "judge it yourself"
  summary d09; exit 0
fi

# ---- checks 2-7 in python: one line per check, "PASS|text" or "FAIL|text|problems" ----
python3 - "$WORK/raw.json" >"$WORK/results.txt" <<'PY'
import json, sys
text, dec, items, i = open(sys.argv[1]).read(), json.JSONDecoder(), [], 0
while True:
    while i < len(text) and text[i].isspace(): i += 1
    if i >= len(text): break
    obj, i = dec.raw_decode(text, i)
    items += obj.get("items", []) if obj.get("kind") == "List" else [obj]
def kind(k): return [o for o in items if o.get("kind") == k]
def name(o): return f'{o["kind"]}/{o["metadata"]["name"]}'
workloads = kind("Deployment") + kind("StatefulSet")
def containers(o): return o["spec"]["template"]["spec"].get("containers", [])
def out(n, ok, text, probs):
    print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")

# 2 workloads: replicas or HPA, pinned images, rolling update
probs = []
hpa_targets = {h["spec"]["scaleTargetRef"]["name"] for h in kind("HorizontalPodAutoscaler")}
if not workloads: probs.append("no Deployment or StatefulSet")
for w in workloads:
    if w["spec"].get("replicas", 1) < 2 and w["metadata"]["name"] not in hpa_targets:
        probs.append(f"{name(w)} has fewer than 2 replicas and no HPA")
    for c in containers(w):
        img = c.get("image", "")
        tag = img.split("@")[0].rsplit(":", 1)[1] if ":" in img.split("/")[-1] else ""
        if "@sha256:" not in img and tag in ("", "latest"):
            probs.append(f"{name(w)} image {img} has no fixed tag")
    if w["kind"] == "Deployment" and w["spec"].get("strategy", {}).get("type", "RollingUpdate") != "RollingUpdate":
        probs.append(f"{name(w)} does not use RollingUpdate")
out(2, not probs, f"{len(workloads)} workload(s): replicas or HPA, pinned images, rolling updates", probs)

# 3 resources
probs = []
for w in workloads:
    for c in containers(w):
        r = c.get("resources", {})
        req, lim = r.get("requests", {}), r.get("limits", {})
        miss = [x for x, ok in (("cpu request", "cpu" in req), ("memory request", "memory" in req), ("memory limit", "memory" in lim)) if not ok]
        if miss: probs.append(f"{name(w)}/{c['name']}: no {', '.join(miss)}")
out(3, not probs and workloads, "Every container has CPU and memory requests and a memory limit", probs or (["no workloads"] if not workloads else []))

# 4 probes
probs = []
for w in workloads:
    for c in containers(w):
        miss = [p for p in ("readinessProbe", "livenessProbe") if p not in c]
        if miss: probs.append(f"{name(w)}/{c['name']}: no {' or '.join(miss)}")
out(4, not probs and workloads, "Every container has readiness and liveness probes", probs or (["no workloads"] if not workloads else []))

# 5 security context
probs = []
for w in workloads:
    ps = w["spec"]["template"]["spec"].get("securityContext", {})
    for c in containers(w):
        cs = c.get("securityContext", {})
        nonroot = cs.get("runAsNonRoot", ps.get("runAsNonRoot")) is True
        seccomp = (cs.get("seccompProfile") or ps.get("seccompProfile") or {}).get("type") in ("RuntimeDefault", "Localhost")
        checks = {
            "runAsNonRoot": nonroot,
            "allowPrivilegeEscalation=false": cs.get("allowPrivilegeEscalation") is False,
            "capabilities.drop ALL": "ALL" in (cs.get("capabilities", {}).get("drop") or []),
            "seccompProfile RuntimeDefault": seccomp,
            "readOnlyRootFilesystem": cs.get("readOnlyRootFilesystem") is True,
        }
        miss = [k for k, ok in checks.items() if not ok]
        if miss: probs.append(f"{name(w)}/{c['name']}: missing {', '.join(miss)}")
out(5, not probs and workloads, "Containers meet the restricted profile and use a read-only root filesystem", probs or (["no workloads"] if not workloads else []))

# 6 service selects pods, and a route or ingress points at it
probs = []
svcs = kind("Service")
selected = set()
for s in svcs:
    sel = s["spec"].get("selector") or {}
    hits = [w for w in workloads if sel and all(w["spec"]["template"]["metadata"].get("labels", {}).get(k) == v for k, v in sel.items())]
    if sel and not hits: probs.append(f"Service/{s['metadata']['name']} selects no workload ({sel})")
    if hits: selected.add(s["metadata"]["name"])
if not svcs: probs.append("no Service")
routes = kind("HTTPRoute")
backends = {b.get("name") for r in routes for rule in r["spec"].get("rules", []) for b in rule.get("backendRefs", [])}
for ing in kind("Ingress"):
    for rule in ing["spec"].get("rules", []):
        for p in rule.get("http", {}).get("paths", []):
            backends.add(p.get("backend", {}).get("service", {}).get("name"))
if not (routes or kind("Ingress")): probs.append("no HTTPRoute (or Ingress)")
elif not backends & selected: probs.append(f"routes point at {sorted(b for b in backends if b)}, none of which selects a workload")
out(6, not probs, "A Service selects the pods and an HTTPRoute sends traffic to it", probs)

# 7 config and secrets
probs = []
cms = kind("ConfigMap")
for s in kind("Secret"):
    if s.get("data") or s.get("stringData"):
        probs.append(f"Secret/{s['metadata']['name']} holds values in the manifests (use External Secrets, Sealed Secrets or SOPS)")
for w in workloads:
    for c in containers(w):
        for e in c.get("env", []):
            n = e.get("name", "").upper()
            if "value" in e and any(k in n for k in ("PASSWORD", "SECRET", "TOKEN", "API_KEY", "APIKEY")):
                probs.append(f"{name(w)}/{c['name']}: {e['name']} set as a plain value")
uses_cm = any("configMapRef" in str(c) or "configMapKeyRef" in str(c) or "configMap" in str(w["spec"]["template"]["spec"].get("volumes", [])) for w in workloads for c in containers(w))
if not (cms and uses_cm): probs.append("no ConfigMap used by the workload")
out(7, not probs, "Configuration from a ConfigMap; no secret values in the manifests", probs)

# 8 HPA and PDB (reported as part of 2's data but checked separately)
probs = []
if not kind("HorizontalPodAutoscaler"): probs.append("no HorizontalPodAutoscaler")
if not kind("PodDisruptionBudget"): probs.append("no PodDisruptionBudget")
out(8, not probs, "An HPA and a PodDisruptionBudget protect the service", probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"

# 9. judged by you
skip 9 "Rolled out a new version, rolled back a broken one, and debugged a failure on a cluster" "judge it yourself"

summary d09
