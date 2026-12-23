#!/usr/bin/env bash
# Capstone check for D13 - Secrets and Supply-Chain Security. It reads your
# repository folder and checks it. It starts nothing, contacts nothing and
# changes nothing. Expected content (names can differ, the script searches):
#   .sops.yaml and SOPS-encrypted Kubernetes Secrets
#   OpenBao or Vault policies (*.hcl)
#   CI workflows (.github/workflows/*.yml or .gitlab-ci.yml)
#   .trivyignore.yaml and/or OpenVEX files (*.vex.json or vex.json)
#   Kubernetes manifests (Namespace, workloads, RBAC, NetworkPolicy, admission policy)
# If gitleaks is installed, it also scans the folder (and its Git history).
# Needs: python3 with PyYAML.
# Usage: verify-d13.sh path/to/repo
set -u
DIR=${1:?path to your repository folder}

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

# ---- optional gitleaks scan, used by check 2 ----
GITLEAKS=skip
if command -v gitleaks >/dev/null 2>&1; then
  GITLEAKS=ok
  gitleaks dir "$DIR" --no-banner --redact >"$WORK/gl.txt" 2>&1 || GITLEAKS="fail: gitleaks dir found leaks"
  if [ -d "$DIR/.git" ] && [ "$GITLEAKS" = ok ]; then
    gitleaks git "$DIR" --no-banner --redact >>"$WORK/gl.txt" 2>&1 || GITLEAKS="fail: gitleaks found leaks in Git history"
  fi
fi

# ---- checks 1-9 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$DIR" "$GITLEAKS" >"$WORK/results.txt" <<'PY'
import datetime, json, os, re, sys, yaml
root, gitleaks = sys.argv[1:3]
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")
rel = lambda p: os.path.relpath(p, root)
SKIPDIRS = {".git", "node_modules", ".venv", "venv", "__pycache__"}

docs, texts, jsons, hcl = [], [], [], []
for d, dirs, files in os.walk(root):
    dirs[:] = [x for x in dirs if x not in SKIPDIRS]
    for f in files:
        p = os.path.join(d, f)
        try:
            if os.path.getsize(p) > 2_000_000: continue
            t = open(p, errors="replace").read()
        except Exception:
            continue
        texts.append((p, t))
        try:
            if f.endswith((".yml", ".yaml")):
                for doc in yaml.safe_load_all(t):
                    if isinstance(doc, dict): docs.append((p, doc))
            elif f.endswith(".json"):
                jsons.append((p, json.loads(t)))
            elif f.endswith(".hcl"):
                hcl.append((p, t))
        except Exception as e:
            print(f"0|FAIL|parse|{rel(p)}: " + " ".join(str(e).split()).replace("|", "/"))

def workflows():
    for p, d in docs:
        n = rel(p).replace(os.sep, "/")
        if "/.github/workflows/" in "/" + n or n.endswith(".gitlab-ci.yml"):
            yield p, open(p, errors="replace").read()
wf = list(workflows())
wftext = "\n".join(t for _, t in wf)

# 1 secrets in Git are SOPS-encrypted
probs = []
sops_cfg = [d for p, d in docs if os.path.basename(p) == ".sops.yaml"]
if not sops_cfg: probs.append("no .sops.yaml")
for d in sops_cfg:
    for r in d.get("creation_rules") or []:
        if not any(k in r for k in ("age", "kms", "gcp_kms", "azure_keyvault", "hc_vault_transit_uri", "pgp", "key_groups")):
            probs.append(".sops.yaml rule without a key")
secrets = [(p, d) for p, d in docs if d.get("kind") == "Secret" and os.path.basename(p) != ".sops.yaml"]
enc = 0
for p, d in secrets:
    if "sops" not in d:
        probs.append(f"{rel(p)}: Secret {d.get('metadata', {}).get('name')} is not encrypted")
        continue
    vals = list((d.get("data") or {}).values()) + list((d.get("stringData") or {}).values())
    if any(not str(v).startswith("ENC[") for v in vals):
        probs.append(f"{rel(p)}: a value in data/stringData is not encrypted")
    else:
        enc += 1
if sops_cfg and not enc: probs.append("no SOPS-encrypted Secret found")
out(1, not probs, f"Secrets in the repository are encrypted with SOPS ({enc} file(s))", probs)

# 2 no plain-text keys or credentials in the files
probs = []
pats = {
    "age private key": r"AGE-SECRET-KEY-1[0-9A-Z]{58}",
    "private key": r"-----BEGIN (RSA |EC |OPENSSH |DSA |)PRIVATE KEY-----",
    "AWS access key": r"\b(AKIA|ASIA)[0-9A-Z]{16}\b",
    "GitHub token": r"\bgh[pousr]_[A-Za-z0-9]{36,}\b",
    "OpenBao/Vault token": r"\b(hvs\.[A-Za-z0-9_-]{24,}|s\.[A-Za-z0-9]{24})\b",
}
for p, t in texts:
    for name, rx in pats.items():
        if re.search(rx, t): probs.append(f"{rel(p)}: {name}")
    if os.path.basename(p) in (".env", ".env.local", ".env.production"):
        probs.append(f"{rel(p)}: environment file in the repository")
if gitleaks.startswith("fail"): probs.append(gitleaks)
out(2, not probs, "No plain-text keys, tokens or environment files"
    + (", gitleaks found nothing" if gitleaks == "ok" else ""), probs)

# 3 OpenBao/Vault policies are least privilege
probs = []
pol = [(p, t) for p, t in hcl if re.search(r'^\s*path\s+"', t, re.M)]
if not pol: probs.append("no OpenBao/Vault policy (*.hcl with path blocks)")
for p, t in pol:
    for m in re.finditer(r'path\s+"([^"]+)"\s*\{([^}]*)\}', t, re.S):
        path, body = m.group(1), m.group(2)
        caps = re.findall(r'"(\w+)"', body.split("capabilities", 1)[-1])
        if path in ("*", "+/*", "sys/*") or path.startswith("sys/"):
            probs.append(f"{rel(p)}: path \"{path}\" is too broad")
        if "sudo" in caps: probs.append(f"{rel(p)}: sudo on \"{path}\"")
        if re.match(r"secret/(?!data/|metadata/)", path):
            probs.append(f"{rel(p)}: \"{path}\" lacks data/ (KV v2 paths are secret/data/...)")
out(3, not probs, f"Secrets-manager policies are least privilege ({len(pol)} file(s))", probs)

# 4 CI scans and fails the build on what matters
probs = []
if not wf: probs.append("no CI workflow (.github/workflows/*.yml or .gitlab-ci.yml)")
else:
    if not re.search(r"\b(trivy|grype)\b", wftext): probs.append("no image or dependency scan (trivy or grype)")
    elif not re.search(r"--exit-code[ =]+[1-9]|--fail-on[ =]+\w+|exit-code:\s*['\"]?[1-9]", wftext):
        probs.append("scanner never fails the build (--exit-code 1 / --fail-on)")
    if re.search(r"\btrivy\b", wftext) and not re.search(r"--severity|severity:", wftext):
        probs.append("trivy gate has no severity filter")
    if not re.search(r"\b(gitleaks|trufflehog|detect-secrets)\b", wftext): probs.append("no secret scan in CI")
out(4, not probs, "CI scans for vulnerabilities and secrets and fails on fixable HIGH/CRITICAL", probs)

# 5 actions pinned by commit SHA, scanner versions pinned
probs = []
for p, t in wf:
    for m in re.finditer(r"uses:\s*['\"]?([^\s'\"#]+)", t):
        u = m.group(1)
        if u.startswith(("./", "docker://")): continue
        if not re.search(r"@[0-9a-f]{40}$", u): probs.append(f"{rel(p)}: {u} is not pinned to a commit SHA")
    for m in re.finditer(r"\b((?:aquasec/trivy|anchore/grype|anchore/syft|zricethezav/gitleaks|ghcr\.io/gitleaks/gitleaks)(?::[\w.-]+)?)", t):
        if m.group(1).endswith(":latest") or ":" not in m.group(1):
            probs.append(f"{rel(p)}: {m.group(1)} has no fixed version")
out(5, not probs and bool(wf), "Third-party actions are pinned by SHA and scanner images by version", probs or ([] if wf else ["no workflow"]))

# 6 every accepted finding has a reason and an expiry
probs, n = [], 0
today = datetime.date.today()
for p, d in docs:
    if os.path.basename(p) == ".trivyignore.yaml":
        for sect in ("vulnerabilities", "misconfigurations", "secrets", "licenses"):
            for e in d.get(sect) or []:
                n += 1
                if not e.get("statement"): probs.append(f"{e.get('id')}: no statement (reason)")
                exp = e.get("expired_at")
                if not exp: probs.append(f"{e.get('id')}: no expired_at")
                else:
                    exp = exp if isinstance(exp, datetime.date) else datetime.date.fromisoformat(str(exp)[:10])
                    if exp < today: probs.append(f"{e.get('id')}: expired on {exp}, review it")
                    elif (exp - today).days > 366: probs.append(f"{e.get('id')}: expiry more than a year away")
for p, t in texts:
    if os.path.basename(p) == ".trivyignore":
        ids = [l for l in t.splitlines() if l.strip() and not l.startswith("#")]
        if ids: probs.append(f"{rel(p)}: plain .trivyignore has no reasons or expiry, use .trivyignore.yaml")
for p, d in jsons:
    if isinstance(d, dict) and "openvex" in str(d.get("@context", "")):
        for s in d.get("statements") or []:
            n += 1
            st = s.get("status")
            if st not in ("not_affected", "affected", "fixed", "under_investigation"):
                probs.append(f"{rel(p)}: invalid status {st}")
            if st == "not_affected" and not (s.get("justification") or s.get("impact_statement")):
                probs.append(f"{rel(p)}: not_affected without a justification")
out(6, not probs, f"Accepted findings have a reason and an expiry ({n} recorded)", probs)

# 7 images are signed by digest, with provenance, and verified by identity
probs = []
if not re.search(r"cosign\s+sign\b", wftext): probs.append("no cosign sign step")
elif not re.search(r"cosign\s+sign\b[^\n]*(@sha256:|@\$\{\{|@\$[A-Z_]*DIGEST|digest)", wftext, re.I):
    probs.append("cosign signs a tag, not a digest")
if not re.search(r"cosign\s+attest\b|attest-build-provenance|actions/attest@|--provenance|slsa-github-generator", wftext):
    probs.append("no attestation or provenance (cosign attest, --provenance, actions/attest)")
alltext = "\n".join(t for _, t in texts)
ver = re.search(r"cosign\s+verify\b", alltext) or re.search(r"verifyImages", alltext)
if not ver: probs.append("nothing verifies signatures (cosign verify or Kyverno verifyImages)")
elif re.search(r"cosign\s+verify\b", alltext) and not re.search(r"--key\b|--certificate-identity", alltext):
    probs.append("cosign verify without --key or --certificate-identity accepts anyone's signature")
if re.search(r"--certificate-identity", alltext) and not re.search(r"--certificate-oidc-issuer", alltext):
    probs.append("--certificate-identity without --certificate-oidc-issuer")
out(7, not probs, "Images are signed by digest, carry provenance, and are verified by identity", probs)

# 8 workloads pass restricted Pod Security and pin images by digest
probs = []
nss = [d for p, d in docs if d.get("kind") == "Namespace"]
for d in nss:
    lab = (d.get("metadata") or {}).get("labels") or {}
    if lab.get("pod-security.kubernetes.io/enforce") != "restricted":
        probs.append(f"namespace {d['metadata'].get('name')}: no enforce=restricted label")
def podspec(d):
    k = d.get("kind")
    if k == "Pod": return d.get("spec") or {}
    if k == "CronJob": return (((d.get("spec") or {}).get("jobTemplate") or {}).get("spec") or {}).get("template", {}).get("spec") or {}
    if k in ("Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job"):
        return ((d.get("spec") or {}).get("template") or {}).get("spec") or {}
wl = [(p, d, podspec(d)) for p, d in docs if podspec(d) is not None]
if not wl: probs.append("no workload manifests")
for p, d, s in wl:
    name = f"{d['kind']}/{(d.get('metadata') or {}).get('name')}"
    psc = s.get("securityContext") or {}
    if s.get("automountServiceAccountToken") is not False: probs.append(f"{name}: automountServiceAccountToken not false")
    for c in (s.get("initContainers") or []) + (s.get("containers") or []):
        sc = c.get("securityContext") or {}
        if not (sc.get("runAsNonRoot") or psc.get("runAsNonRoot")): probs.append(f"{name}/{c.get('name')}: runAsNonRoot")
        seccomp = (sc.get("seccompProfile") or psc.get("seccompProfile") or {}).get("type")
        if seccomp not in ("RuntimeDefault", "Localhost"): probs.append(f"{name}/{c.get('name')}: seccompProfile")
        if sc.get("allowPrivilegeEscalation") is not False: probs.append(f"{name}/{c.get('name')}: allowPrivilegeEscalation")
        if "ALL" not in ((sc.get("capabilities") or {}).get("drop") or []): probs.append(f"{name}/{c.get('name')}: capabilities.drop ALL")
        if "@sha256:" not in str(c.get("image", "")): probs.append(f"{name}/{c.get('name')}: image not pinned by digest")
out(8, not probs, f"{len(wl)} workload(s) pass restricted Pod Security and pin images by digest", probs)

# 9 RBAC, default-deny networking and an admission policy
probs = []
for p, d in docs:
    k = d.get("kind")
    if k in ("ClusterRoleBinding", "RoleBinding") and (d.get("roleRef") or {}).get("name") == "cluster-admin":
        probs.append(f"{k} {d['metadata'].get('name')} grants cluster-admin")
    if k in ("Role", "ClusterRole"):
        for r in d.get("rules") or []:
            if "*" in (r.get("verbs") or []) or "*" in (r.get("resources") or []):
                probs.append(f"{k} {d['metadata'].get('name')}: wildcard")
            if "secrets" in (r.get("resources") or []) and set(r.get("verbs") or []) & {"get", "list", "watch", "*"} and not r.get("resourceNames"):
                probs.append(f"{k} {d['metadata'].get('name')}: reads all Secrets")
nps = [d for p, d in docs if d.get("kind") == "NetworkPolicy"]
deny = [d for d in nps if (d.get("spec") or {}).get("podSelector") in ({}, None)
        and set((d.get("spec") or {}).get("policyTypes") or []) >= {"Ingress", "Egress"}
        and not (d["spec"].get("ingress") or d["spec"].get("egress"))]
if not deny: probs.append("no default-deny NetworkPolicy (podSelector {} with Ingress and Egress, no rules)")
dns = any(53 in [pt.get("port") for e in (d.get("spec") or {}).get("egress") or [] for pt in e.get("ports") or []] for d in nps)
if deny and not dns: probs.append("default-deny egress without a DNS (port 53) allow rule")
adm = [d for p, d in docs if d.get("kind") in ("ValidatingAdmissionPolicy", "ClusterPolicy", "Policy", "ConstraintTemplate")]
if not adm: probs.append("no admission policy (ValidatingAdmissionPolicy, Kyverno or Gatekeeper)")
vap = [d for p, d in docs if d.get("kind") == "ValidatingAdmissionPolicy"]
if vap and not any(d.get("kind") == "ValidatingAdmissionPolicyBinding" for p, d in docs):
    probs.append("ValidatingAdmissionPolicy without a binding does nothing")
out(9, not probs, "Least-privilege RBAC, default-deny networking with DNS, and an admission policy", probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$n" = 0 ]; then echo "     parse error: $probs"; continue; fi
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"
[ -s "$WORK/gl.txt" ] && grep -E 'leaks found|Finding:' "$WORK/gl.txt" | head -5

# 10. judged by you
skip 10 "You rotated a secret end to end, and proved with requests that must fail that the policy, RBAC role, network policy and admission policy each deny what they should" "judge it yourself"

summary d13
