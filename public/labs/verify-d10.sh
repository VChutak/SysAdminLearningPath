#!/usr/bin/env bash
# Capstone check for D10 - GitOps and Deployment Strategies. It reads your
# GitOps repository: renders every Kustomize folder, reads the Flux or Argo CD
# resources and the Git history. It never contacts a cluster and changes nothing.
# Needs: git, kubectl (for `kubectl kustomize`), python3 with PyYAML.
# Usage: verify-d10.sh <gitops-repo-dir>
set -u
REPO=${1:?path to your GitOps repository}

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
for t in git kubectl python3; do need "$t" || { echo "$t is not installed"; exit 2; }; done
python3 -c 'import yaml' 2>/dev/null || { echo "python3 needs PyYAML: pip install pyyaml"; exit 2; }
[ -d "$REPO" ] || { echo "no such directory: $REPO"; exit 2; }
WORK=$(mktemp -d)

# ---- render every folder that has a kustomization.yaml; collect failures ----
: >"$WORK/render.tsv"
while IFS= read -r -d '' k; do
  d=$(dirname "$k")
  rel=${d#"$REPO"/}
  out="$WORK/r$(printf '%s' "$rel" | tr '/ ' '__').yaml"
  if kubectl kustomize "$d" >"$out" 2>"$out.err"; then
    printf '%s\tok\t%s\n' "$rel" "$out" >>"$WORK/render.tsv"
  else
    printf '%s\tfail\t%s\n' "$rel" "$(head -c 160 "$out.err" | tr '\n\t' '  ')" >>"$WORK/render.tsv"
  fi
done < <(find "$REPO" -path "$REPO/.git" -prune -o \( -name kustomization.yaml -o -name kustomization.yml \) -print0)

# ---- checks 1-7 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$REPO" "$WORK/render.tsv" >"$WORK/results.txt" <<'PY'
import os, sys, yaml
repo, tsv = sys.argv[1], sys.argv[2]
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")

renders = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip()]
# every YAML document in the repository (outside .git), with its file
docs = []
for root, dirs, files in os.walk(repo):
    dirs[:] = [d for d in dirs if d != ".git"]
    for f in files:
        if f.endswith((".yaml", ".yml")):
            p = os.path.join(root, f)
            try:
                for d in yaml.safe_load_all(open(p)):
                    if isinstance(d, dict): docs.append((os.path.relpath(p, repo), d))
            except Exception:
                pass
def kind(*ks): return [(p, d) for p, d in docs if d.get("kind") in ks]
rendered = []
for rel, st, info in renders:
    if st == "ok":
        for d in yaml.safe_load_all(open(info)):
            if isinstance(d, dict): rendered.append((rel, d))

# 1 base plus at least two environments, all rendering
probs = [f"{rel}: {info}" for rel, st, info in renders if st != "ok"]
envs = {rel for rel, st, _ in renders if st == "ok" and "base" not in rel.split("/") and "flux-system" not in rel}
has_base = any("base" in rel.split("/") for rel, _, _ in renders)
if not has_base: probs.append("no base folder with a kustomization.yaml")
if len(envs) < 2: probs.append(f"fewer than two environment folders render ({sorted(envs)})")
out(1, not probs, f"A base and {len(envs)} environment folder(s) render with Kustomize", probs)

# 2 a reconciler points at folders that exist
probs, targets = [], []
for p, d in kind("Kustomization"):
    if str(d.get("apiVersion", "")).startswith("kustomize.toolkit.fluxcd.io"):
        targets.append(("flux", p, d, d["spec"].get("path", "./")))
for p, d in kind("Application"):
    targets.append(("argo", p, d, d.get("spec", {}).get("source", {}).get("path", "")))
appsets = kind("ApplicationSet")
for t, p, d, path in targets:
    if "{{" not in path and not os.path.isdir(os.path.join(repo, path.lstrip("./") if path not in ("./", ".") else "")):
        probs.append(f"{p}: {d['kind']}/{d['metadata']['name']} points at missing path {path}")
if not targets and not appsets: probs.append("no Flux Kustomization, Argo CD Application or ApplicationSet")
out(2, not probs, f"{len(targets)} Flux/Argo CD app(s) and {len(appsets)} ApplicationSet(s) point at existing folders", probs)

# 3 automated sync with prune (Flux prune, Argo automated prune + selfHeal)
probs = []
for t, p, d, path in targets:
    n = d["metadata"]["name"]
    if t == "flux" and d["spec"].get("prune") is not True: probs.append(f"Flux Kustomization/{n} has no prune: true")
    if t == "argo":
        a = (d["spec"].get("syncPolicy") or {}).get("automated")
        if a is None and "prod" not in n: probs.append(f"Application/{n} has no automated sync")
        elif a is not None and not (a.get("prune") and a.get("selfHeal")): probs.append(f"Application/{n}: automated sync without prune and selfHeal")
for p, d in appsets:
    a = ((d["spec"].get("template", {}).get("spec", {}) or {}).get("syncPolicy") or {}).get("automated")
    if not (a and a.get("prune") and a.get("selfHeal")): probs.append(f"ApplicationSet/{d['metadata']['name']}: template lacks automated prune and selfHeal")
out(3, not probs and (targets or appsets), "Reconciliation is automated and prunes what was removed from Git", probs or (["no apps"] if not (targets or appsets) else []))

# 4 production is gated behind staging
gated, prod = False, []
for t, p, d, path in targets:
    n = d["metadata"]["name"] + " " + path
    if "prod" in n:
        prod.append(d["metadata"]["name"])
        if t == "flux" and d["spec"].get("dependsOn") and (d["spec"].get("wait") or d["spec"].get("healthChecks")): gated = True
        if t == "argo" and not (d["spec"].get("syncPolicy") or {}).get("automated"): gated = True
probs = [] if gated else ([f"production app(s) {prod} have neither dependsOn with health checks (Flux) nor manual sync (Argo CD)"] if prod else ["no app whose name or path contains 'prod'"])
out(4, gated, "Production only changes after staging is healthy, or by a person", probs)

# 5 no readable secrets in the repository
probs = []
for p, d in kind("Secret"):
    if (d.get("data") or d.get("stringData")) and "sops" not in d:
        probs.append(f"{p}: Secret/{d.get('metadata',{}).get('name')} is not encrypted")
enc = [p for p, d in kind("Secret") if "sops" in d] + [p for p, d in kind("ExternalSecret", "SealedSecret")]
if not enc: probs.append("no SOPS-encrypted Secret, ExternalSecret or SealedSecret")
out(5, not probs, f"Secrets are encrypted or external ({len(enc)} found), none in plain text", probs)

# 6 progressive delivery with automated analysis
probs = []
ros = [d for _, d in rendered + docs if d.get("kind") == "Rollout"]
canaries = [d for _, d in rendered + docs if d.get("kind") == "Canary" and "flagger" in str(d.get("apiVersion"))]
ok = False
for r in ros:
    st = r.get("spec", {}).get("strategy", {})
    c, bg = st.get("canary") or {}, st.get("blueGreen") or {}
    if any("analysis" in s for s in c.get("steps", [])) or c.get("analysis") or bg.get("prePromotionAnalysis") or bg.get("postPromotionAnalysis"):
        ok = True
if canaries and any(c.get("spec", {}).get("analysis") for c in canaries): ok = True
if not ok: probs.append("no Rollout (canary or blue/green) or Flagger Canary with an analysis")
out(6, ok, "A canary or blue/green release with automated analysis", probs)

# 7 images pinned in every rendered environment
probs = []
for rel, d in rendered:
    spec = d.get("spec", {}) or {}
    tmpl = (spec.get("template") or {}).get("spec") or {}
    for c in tmpl.get("containers", []) + tmpl.get("initContainers", []):
        img = c.get("image", "")
        tag = img.split("@")[0].rsplit(":", 1)[1] if ":" in img.split("/")[-1] else ""
        if "@sha256:" not in img and tag in ("", "latest"):
            probs.append(f"{rel}: {d['kind']}/{d['metadata']['name']} image '{img}' has no fixed tag")
out(7, not probs and bool(rendered), "Every rendered image has a fixed tag or digest", probs or (["nothing rendered"] if not rendered else []))
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"

# 8. a rollback was done by reverting a commit
if git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1; then
  rev=$(git -C "$REPO" log --oneline --grep='^Revert "' | head -1)
  if [ -n "$rev" ]; then pass 8 "History shows a rollback by git revert: $rev"
  else fail 8 "Rollback by git revert" "no commit starting with 'Revert \"' in the history"; fi
else
  fail 8 "Rollback by git revert" "$REPO is not a Git repository"
fi

# 9. judged by you
skip 9 "A feature was released behind a flag with a safe default, and the analysis was tested against a broken version" "judge it yourself"

summary d10
