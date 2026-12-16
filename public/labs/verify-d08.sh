#!/usr/bin/env bash
# Capstone check for D08 - Config Management at Scale. It reads your project's
# files and runs ansible-lint, ansible-playbook --syntax-check and molecule test.
# It never runs a playbook against your hosts. Molecule creates and removes its
# own test containers, as it always does.
# Usage: verify-d08.sh <project-dir>
set -u
DIR=${1:?project directory}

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
cd "$DIR" || exit 2
shopt -s nullglob
LOG=$(mktemp -d)
mapfile -t yml < <(find . \( -name '*.yml' -o -name '*.yaml' \) -not -path './.git/*' -not -path '*/.cache/*' -not -path './collections/*')
# playbooks: a top-level list whose plays have hosts: (inventories have hosts: but no leading "- ")
mapfile -t playbooks < <(grep -lE '^-? +hosts:|^- hosts:' "${yml[@]}" 2>/dev/null | xargs -r grep -lE '^- ' | grep -v '/molecule/' | grep -v '/roles/')

# 1. ansible.cfg and two inventories with group_vars
probs=()
[ -f ansible.cfg ] || probs+=("no ansible.cfg at the project root")
invs=(inventories/*/ inventory/*/)
n=0
for d in "${invs[@]}"; do
  hosts=0
  for f in "$d"*; do case ${f##*/} in group_vars|host_vars) ;; *) hosts=1 ;; esac; done
  if [ -d "$d/group_vars" ] && [ "$hosts" -eq 1 ]; then n=$((n+1)); fi
done
[ "$n" -ge 2 ] || probs+=("need at least two inventories (inventories/<env>/) each with hosts and group_vars; found $n")
if [ ${#probs[@]} -eq 0 ]; then pass 1 "ansible.cfg and $n inventories with group_vars"
else fail 1 "Project layout" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. two roles with defaults, tasks, meta, and handlers or templates; FQCN
probs=()
good=0
for r in roles/*/; do
  r=${r%/}
  [ -f "$r/tasks/main.yml" ] && [ -f "$r/defaults/main.yml" ] && [ -f "$r/meta/main.yml" ] \
    && { [ -f "$r/handlers/main.yml" ] || [ -n "$(ls "$r"/templates 2>/dev/null)" ]; } && good=$((good+1))
done
[ "$good" -ge 2 ] || probs+=("need two roles with tasks/, defaults/, meta/ and handlers/ or templates/; found $good")
# module keys written without a collection: the first key after "- name:" at the task's indentation
short=$(find roles -path '*/molecule' -prune -o \( -path '*/tasks/*.yml' -o -path '*/handlers/*.yml' \) -print 2>/dev/null \
  | while read -r f; do
      awk -v f="$f" '
        /^ *- name:/ { match($0, /^ */); ind = RLENGTH + 2; next }
        ind && match($0, /^ *[a-z_]+:/) {
          m = $0; match(m, /^ */)
          if (RLENGTH == ind) {
            key = substr(m, RLENGTH + 1); sub(/:.*/, "", key)
            if (key ~ /^(apt|yum|dnf|package|copy|template|file|service|systemd|user|group|lineinfile|command|shell|debug|uri|get_url|unarchive|git|cron|mount|sysctl|firewalld|assert|slurp)$/) print f ":" NR ": " key
          }
        }' "$f"
    done | head -3)
[ -n "$short" ] && probs+=("short module names: $(echo "$short" | tr '\n' ' ')")
if [ ${#probs[@]} -eq 0 ]; then pass 2 "$good complete roles; module names fully qualified"
else fail 2 "Roles" "$(IFS=';'; echo "${probs[*]}")"; fi

# 3. vault-encrypted secrets, vault_ mapping, no password file committed
probs=()
# shellcheck disable=SC2016  # the literal $ANSIBLE_VAULT header
mapfile -t vaults < <(grep -lF '$ANSIBLE_VAULT;' "${yml[@]}" 2>/dev/null)
[ ${#vaults[@]} -gt 0 ] || grep -rqs '!vault' --include='*.yml' . || probs+=("no vault-encrypted files or values")
grep -rqsE '\{\{\s*vault_[a-z0-9_]+' --include='*.yml' . || probs+=("no variable maps a vault_ variable (name: \"{{ vault_name }}\")")
if git rev-parse --git-dir >/dev/null 2>&1; then
  pw=$(git ls-files | grep -iE 'vault[-_.]?pass|\.vault_pass|vault-password' | head -2 | tr '\n' ' ')
  [ -n "$pw" ] && probs+=("committed password file: $pw")
fi
# plain secrets in vars files
plain=$(grep -rnsE '^\s*[a-z_]*(password|secret|token)[a-z_]*:\s*["'\'']?[^"'\''{ ][^ ]{3,}' --include='*.yml' inventories roles group_vars host_vars 2>/dev/null | grep -v 'ANSIBLE_VAULT' | head -2)
[ -n "$plain" ] && probs+=("plain-text secret: $(echo "$plain" | tr '\n' ' ')")
if [ ${#probs[@]} -eq 0 ]; then pass 3 "Secrets in Vault with vault_ mapping; no password file committed"
else fail 3 "Secrets" "$(IFS=';'; echo "${probs[*]}")"; fi

# 4. ansible-lint and syntax check
probs=()
if need ansible-lint; then
  ansible-lint >"$LOG/lint.log" 2>&1 || probs+=("ansible-lint fails: $(grep -m1 -E '^Failed' "$LOG/lint.log")")
else probs+=("ansible-lint is not installed"); fi
if need ansible-playbook; then
  [ ${#playbooks[@]} -gt 0 ] || probs+=("no playbooks found")
  for p in "${playbooks[@]}"; do
    ansible-playbook --syntax-check "$p" >>"$LOG/syntax.log" 2>&1 || probs+=("syntax check fails: $p")
  done
else probs+=("ansible-playbook is not installed"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 4 "ansible-lint passes; ${#playbooks[@]} playbook(s) pass --syntax-check"
else fail 4 "Lint and syntax" "$(IFS=';'; echo "${probs[*]}")"; fi

# 5. a Molecule scenario with idempotence and verify, and it passes
probs=()
mol=(roles/*/molecule/*/molecule.yml)
if [ ${#mol[@]} -eq 0 ]; then probs+=("no roles/<role>/molecule/<scenario>/molecule.yml")
else
  m=${mol[0]}
  sdir=$(dirname "$m")
  [ -f "$sdir/verify.yml" ] || probs+=("$sdir has no verify.yml")
  if grep -q 'test_sequence' "$m" && ! grep -q 'idempotence' "$m"; then probs+=("test_sequence leaves out idempotence"); fi
  if need molecule; then
    role=$(echo "$m" | cut -d/ -f2); scen=$(basename "$sdir")
    (cd "roles/$role" && molecule test -s "$scen") >"$LOG/molecule.log" 2>&1 || probs+=("molecule test fails (see $LOG/molecule.log)")
  else probs+=("molecule is not installed"); fi
fi
if [ ${#probs[@]} -eq 0 ]; then pass 5 "Molecule scenario $sdir passes, with idempotence and verify"
else fail 5 "Molecule" "$(IFS=';'; echo "${probs[*]}")"; fi

# 6. serial, a failure limit, and a health check in a playbook
probs=()
if [ ${#playbooks[@]} -gt 0 ]; then
  grep -qE '^\s*serial:' "${playbooks[@]}" || probs+=("no play uses serial")
  grep -qE '^\s*(max_fail_percentage|any_errors_fatal):' "${playbooks[@]}" || probs+=("no max_fail_percentage or any_errors_fatal")
  grep -qE 'ansible\.builtin\.(uri|wait_for)|community\.general\.haproxy' "${playbooks[@]}" || probs+=("no health check (uri or wait_for) in the playbooks")
else probs+=("no playbooks found"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 6 "Batched rollout that stops on failure, with a health check"
else fail 6 "Rolling updates" "$(IFS=';'; echo "${probs[*]}")"; fi

# 7. judged by you
skip 7 "Idempotent second run on staging, drift found with --check --diff, layer owners written down" "judge it yourself"

summary d08
