#!/usr/bin/env bash
# Check for the Homelab project. It reads your homelab repository and checks
# the evidence for each stage. It starts nothing and changes nothing.
# Expected content (names can differ, the script searches the folder):
#   README.md with an architecture diagram and how to rebuild the lab
#   Ansible: an inventory and playbooks                                *.yml / inventory*
#   hardening in Ansible: SSH keys only, a firewall                      *.yml / *.j2
#   monitoring: prometheus.yml with scrape targets, alert rules with for:
#   backups: a backup script or task plus a timer/cron, and a restore drill record (*.md)
#   containers: a Dockerfile (non-root, HEALTHCHECK) and compose/Kubernetes files
#   CI/CD: a GitHub Actions workflow that tests and deploys
#   operations: a runbook and a postmortem                               *.md
# Needs: python3 with PyYAML.
# Usage: verify-homelab.sh path/to/homelab-repo
set -u
DIR=${1:?path to your homelab repository}

PASSED=()
FAILED=()
pass() { PASSED+=("$1"); printf '\033[32mPASS\033[0m %s. %s\n' "$1" "$2"; }
fail() { FAILED+=("$1"); printf '\033[31mFAIL\033[0m %s. %s\n     -> %s\n' "$1" "$2" "$3"; }
skip() { printf '\033[33mSKIP\033[0m %s. %s (%s)\n' "$1" "$2" "$3"; }
summary() {
  local IFS=,
  echo
  echo "Paste this line into the box on the Homelab project page:"
  echo "CAPSTONE $1 PASS ${PASSED[*]:-none} FAIL ${FAILED[*]:-none}"
}
command -v python3 >/dev/null 2>&1 || { echo "python3 is not installed"; exit 2; }
python3 -c 'import yaml' 2>/dev/null || { echo "PyYAML is missing: pip install pyyaml"; exit 2; }
[ -d "$DIR" ] || { echo "no such folder: $DIR"; exit 2; }
WORK=$(mktemp -d)
trap 'rm -r "$WORK"' EXIT


# ---- checks 1-8 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$DIR" >"$WORK/results.txt" <<'PY'
import datetime, os, re, sys, yaml
root = sys.argv[1]
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(p.replace('|', '/') for p in probs[:4])}")
rel = lambda p: os.path.relpath(p, root)
SKIPDIRS = {".git", "node_modules", ".venv", "venv", "__pycache__"}

files, md, docs = [], [], []
for d, dirs, fs in os.walk(root):
    dirs[:] = [x for x in dirs if x not in SKIPDIRS]
    for f in fs:
        p = os.path.join(d, f)
        try:
            t = open(p, errors="replace").read()
        except Exception:
            continue
        files.append((p, t))
        if f.endswith(".md"): md.append((p, t))
        if f.endswith((".yml", ".yaml")):
            try:
                for doc in yaml.safe_load_all(t):
                    if doc is not None: docs.append((p, doc))
            except Exception as e:
                print(f"0|FAIL|parse|{rel(p)}: " + " ".join(str(e).split()).replace("|", "/"))
alltext = "\n".join(t for _, t in files)
def heads(t): return [h.strip().lower() for h in re.findall(r"^#{1,4}\s+(.+)$", t, re.M)]

# 1 README: what it is, a diagram, how to rebuild
probs = []
readme = next((t for p, t in md if os.path.basename(p).lower() == "readme.md" and os.path.dirname(p) == root.rstrip("/")), None)
if readme is None: probs.append("no README.md at the top of the repository")
else:
    if not re.search(r"```mermaid|!\[[^\]]*\]\([^)]+\.(png|svg|jpg)\)", readme, re.I): probs.append("README has no diagram (a mermaid block or an image)")
    if len(readme.split()) < 150: probs.append("README is under 150 words: say what runs where and why")
    if not re.search(r"ansible-playbook|make |\./", readme): probs.append("README does not show the command that rebuilds the lab")
out(1, not probs, "README with an architecture diagram and the rebuild command", probs)

# 2 Ansible: inventory with at least 2 hosts, playbooks that target them
probs = []
plays = [(p, d) for p, d in docs if isinstance(d, list) and d and all(isinstance(x, dict) and "hosts" in x for x in d)]
inv = [(p, t) for p, t in files if re.search(r"(^|/)(inventory|hosts)(\.ini|\.ya?ml)?$|/inventory/", p)]
if not plays: probs.append("no Ansible playbook (a YAML list of plays with hosts:)")
if not inv: probs.append("no inventory file (inventory.ini, hosts.yml or an inventory/ folder)")
else:
    names = set(re.findall(r"^\s*([a-z0-9][\w.-]+)(?:\s+ansible_host|:\s*$)", "\n".join(t for _, t in inv), re.M | re.I))
    if len(names) < 2: probs.append("the inventory lists fewer than 2 hosts")
if plays and not re.search(r"\b(roles|import_role|include_role|tasks)\b", "\n".join(open(p).read() for p, _ in plays)): probs.append("playbooks have no tasks or roles")
out(2, not probs, f"Ansible rebuilds the lab: {len(plays)} playbook(s) and an inventory", probs)

# 3 hardening: password SSH off, root login off, a firewall managed
probs = []
if not re.search(r"PasswordAuthentication\s*:?\s*\"?(no|false)", alltext, re.I): probs.append("nothing sets PasswordAuthentication no")
if not re.search(r"PermitRootLogin\s*:?\s*\"?(no|prohibit-password|false)", alltext, re.I): probs.append("nothing sets PermitRootLogin no")
if not re.search(r"\b(ufw|firewalld|ansible\.posix\.firewalld|community\.general\.ufw|nftables)\b", alltext): probs.append("no firewall managed (ufw, firewalld or nftables)")
if not re.search(r"\b(selinux|apparmor|fail2ban|unattended-upgrades|dnf-automatic)\b", alltext, re.I): probs.append("no extra hardening (SELinux/AppArmor, fail2ban or automatic security updates)")
out(3, not probs, "Hardening in code: SSH keys only, no root login, a firewall and one more layer", probs)

# 4 monitoring: scrape config and an alert rule with for: and a runbook
probs = []
scrape = [d for _, d in docs if isinstance(d, dict) and d.get("scrape_configs")]
rules = [r for _, d in docs if isinstance(d, dict) for g in (d.get("groups") or []) if isinstance(g, dict) for r in (g.get("rules") or []) if isinstance(r, dict) and r.get("alert")]
if not scrape: probs.append("no prometheus.yml with scrape_configs")
else:
    targets = sum(len(sc.get("static_configs") or []) + len(sc.get("file_sd_configs") or []) for d in scrape for sc in d["scrape_configs"] if isinstance(sc, dict))
    if targets < 2: probs.append("fewer than 2 scrape jobs or target groups (the hosts and the app)")
if not rules: probs.append("no alert rules")
for r in rules:
    if "for" not in r: probs.append(f"{r['alert']}: no for:")
    if not (r.get("annotations") or {}).get("runbook_url") and not (r.get("annotations") or {}).get("runbook"): probs.append(f"{r['alert']}: no runbook link")
out(4, not probs, f"Monitoring: Prometheus scrapes the lab, {len(rules)} alert rule(s) with for: and a runbook", probs)

# 5 backups: a scheduled backup and a timed restore drill
probs = []
if not re.search(r"\b(restic|borg|pg_dump|pg_basebackup|rsnapshot)\b", alltext): probs.append("no backup command (restic, borg, pg_dump ...)")
if not re.search(r"OnCalendar=|\bcron(tab)?\b|ansible\.builtin\.cron", alltext): probs.append("the backup is not scheduled (systemd timer or cron)")
dr = [(p, t) for p, t in md if re.search(r"restore", t, re.I) and re.search(r"drill|test", t, re.I) and re.search(r"\b20\d\d-\d\d-\d\d\b", t)]
if not dr: probs.append("no dated restore drill record (Markdown with restore, drill and a date)")
for p, t in dr[:1]:
    if not re.search(r"\d+\s*(s|sec|seconds?|min|minutes?|h|hours?)\b", t): probs.append(f"{rel(p)}: no measured restore time")
out(5, not probs, "Backups run on a schedule and a restore drill is recorded with its time", probs)

# 6 containers: a Dockerfile that runs as non-root with a health check, plus compose or k8s
probs = []
dfs = [(p, t) for p, t in files if re.search(r"(^|/)(Docker|Container)file(\.\w+)?$", p)]
if not dfs: probs.append("no Dockerfile")
for p, t in dfs:
    users = re.findall(r"^\s*USER\s+(\S+)", t, re.M | re.I)
    if not users or users[-1] in ("root", "0"): probs.append(f"{rel(p)}: runs as root (no USER)")
    if not re.search(r"^\s*HEALTHCHECK\s", t, re.M | re.I) and not re.search(r"livenessProbe|readinessProbe|healthcheck:", alltext): probs.append(f"{rel(p)}: no health check here or in the manifests")
orch = [p for p, d in docs if isinstance(d, dict) and (d.get("services") or d.get("kind") in ("Deployment", "StatefulSet"))]
if not orch: probs.append("no compose.yaml or Kubernetes Deployment")
out(6, not probs, "Containers: non-root image with a health check, run by compose or Kubernetes", probs)

# 7 CI/CD: a workflow that runs tests and deploys
probs = []
wfs = [(p, d) for p, d in docs if "/.github/workflows/" in p.replace(os.sep, "/") and isinstance(d, dict)]
if not wfs: probs.append("no GitHub Actions workflow in .github/workflows/")
else:
    steps = " ".join(str(s.get("run", "")) + " " + str(s.get("uses", "")) for _, d in wfs for j in (d.get("jobs") or {}).values() if isinstance(j, dict) for s in (j.get("steps") or []) if isinstance(s, dict))
    if not re.search(r"pytest|npm test|go test|ansible-lint|yamllint|shellcheck|promtool", steps): probs.append("no step runs tests or linters")
    if not re.search(r"ansible-playbook|docker (push|compose)|kubectl|helm|deploy|ssh ", steps, re.I) and not re.search(r"deploy", " ".join(str(k) for _, d in wfs for k in (d.get("jobs") or {})), re.I): probs.append("no deploy step or job")
    if not any("main" in str(d.get("on", d.get(True, ""))) or "push" in str(d.get("on", d.get(True, ""))) for _, d in wfs): probs.append("not triggered by a push")
out(7, not probs, f"CI/CD: {len(wfs)} workflow(s) that test and deploy on push", probs)

# 8 operations: a runbook and a postmortem
probs = []
rbs = [p for p, t in md if any("symptom" in h for h in heads(t))]
pms = [(p, t) for p, t in md if any("timeline" in h for h in heads(t)) and any("action" in h for h in heads(t))]
if not rbs: probs.append("no runbook (a Markdown file with a Symptoms section)")
if not pms: probs.append("no postmortem (Timeline and Action items sections)")
for p, t in pms[:1]:
    if not any("cause" in h or "contributing" in h for h in heads(t)): probs.append(f"{rel(p)}: no cause or contributing factors section")
out(8, not probs, f"Operations: {len(rbs)} runbook(s) and {len(pms)} postmortem(s)", probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$n" = 0 ]; then echo "     parse error: $probs"; continue; fi
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"

# 9. judged by you
skip 9 "The lab ran for 30 days, and an alert reached your phone at least once" "judge it yourself"

summary hl
