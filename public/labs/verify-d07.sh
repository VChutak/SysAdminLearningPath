#!/usr/bin/env bash
# Capstone check for D07 - Infrastructure as Code. It reads your .tf files and runs
# terraform fmt, init -backend=false, validate and test, and tflint if installed.
# It never runs plan or apply against your configured backend.
# Note: terraform test applies the runs that use "command = apply" in a temporary
# state and destroys them afterwards, as it always does.
# Usage: verify-d07.sh <project-dir>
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
TF=terraform
need terraform || { need tofu && TF=tofu; }
need "$TF" || { echo "terraform (or tofu) is not installed"; exit 2; }
root=(*.tf)
[ ${#root[@]} -gt 0 ] || { echo "no .tf files in $DIR"; exit 2; }
LOG=$(mktemp -d)
# all .tf files outside .terraform directories
mapfile -t alltf < <(find . -name '*.tf' -not -path '*/.terraform/*')

# 1. fmt and validate
probs=()
"$TF" fmt -check -recursive >"$LOG/fmt.log" 2>&1 || probs+=("badly formatted: $(tr '\n' ' ' <"$LOG/fmt.log")")
if "$TF" init -backend=false -input=false >"$LOG/init.log" 2>&1; then
  "$TF" validate -no-color >"$LOG/validate.log" 2>&1 || probs+=("validate fails (see $LOG/validate.log)")
else probs+=("init -backend=false fails (see $LOG/init.log)"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 1 "fmt -check and validate pass"
else fail 1 "Format and validate" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. version constraints and a committed lock file
probs=()
grep -qE '^\s*required_version\s*=' "${root[@]}" || probs+=("no required_version in the root module")
grep -qE '^\s*required_providers\s*\{' "${root[@]}" || probs+=("no required_providers block in the root module")
# every provider entry inside required_providers needs a version
awk '/required_providers *\{/{inb=1;next} inb&&/^\s*\}\s*$/&&depth==0{inb=0} inb&&/= *\{/{depth++;blk="";name=$1} inb&&depth>0{blk=blk $0} inb&&/^\s*\}/&&depth>0{depth--; if(blk!~/version/) print name}' "${root[@]}" >"$LOG/nover.txt"
[ -s "$LOG/nover.txt" ] && probs+=("providers without a version: $(tr '\n' ' ' <"$LOG/nover.txt")")
if [ -f .terraform.lock.hcl ]; then
  if git rev-parse --git-dir >/dev/null 2>&1; then
    git ls-files --error-unmatch .terraform.lock.hcl >/dev/null 2>&1 || probs+=(".terraform.lock.hcl is not committed")
  fi
else probs+=("no .terraform.lock.hcl"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 2 "Terraform and providers have version constraints; lock file committed"
else fail 2 "Versions and lock file" "$(IFS=';'; echo "${probs[*]}")"; fi

# 3. remote backend, no state files committed
probs=()
if grep -qE '^\s*backend\s+"([a-z0-9]+)"' "${root[@]}"; then
  grep -qE '^\s*backend\s+"local"' "${root[@]}" && probs+=("the backend is \"local\"")
elif grep -qE '^\s*cloud\s*\{' "${root[@]}"; then :
else probs+=("no backend block (state would be a local file)"); fi
if git rev-parse --git-dir >/dev/null 2>&1; then
  st=$(git ls-files | grep -E '\.tfstate(\.backup)?$|(^|/)\.terraform/' | head -3 | tr '\n' ' ')
  [ -n "$st" ] && probs+=("committed: $st")
fi
if [ ${#probs[@]} -eq 0 ]; then pass 3 "Remote backend configured; no state committed"
else fail 3 "Remote state" "$(IFS=';'; echo "${probs[*]}")"; fi

# 4. a module with typed, described variables, validation and outputs, called with for_each
probs=()
mods=(modules/*/)
if [ ${#mods[@]} -eq 0 ]; then probs+=("no modules/ directory")
else
  m=${mods[0]%/}
  mtf=("$m"/*.tf)
  nvar=$(cat "${mtf[@]}" | grep -cE '^\s*variable\s+"')
  [ "$nvar" -gt 0 ] || probs+=("$m has no variables")
  # variables missing a type or a description
  awk '/^\s*variable\s+"/{if(v!="" && (t==0||d==0)) print v; v=$2; t=0; d=0} /^\s*type\s*=/{t=1} /^\s*description\s*=/{d=1} END{if(v!="" && (t==0||d==0)) print v}' "${mtf[@]}" >"$LOG/untyped.txt"
  [ -s "$LOG/untyped.txt" ] && probs+=("variables without type or description: $(tr '\n' ' ' <"$LOG/untyped.txt")")
  grep -qE '^\s*validation\s*\{' "${mtf[@]}" || probs+=("no validation rule in $m")
  grep -qE '^\s*output\s+"' "${mtf[@]}" || probs+=("no outputs in $m")
  # the root calls a local module with for_each
  awk '/^\s*module\s+"/{inm=1; src=0; fe=0} inm&&/source\s*=\s*"\.\/modules\//{src=1} inm&&/for_each\s*=/{fe=1} inm&&/^\}/{if(src&&fe) ok=1; inm=0} END{exit ok?0:1}' "${root[@]}" || probs+=("the root does not call a ./modules/ module with for_each")
fi
if [ ${#probs[@]} -eq 0 ]; then pass 4 "Module $m: typed, described variables, validation, outputs; called with for_each"
else fail 4 "Module" "$(IFS=';'; echo "${probs[*]}")"; fi

# 5. tflint clean
if need tflint; then
  if { tflint --init && tflint --recursive --no-color; } >"$LOG/tflint.log" 2>&1; then pass 5 "tflint reports no issues"
  else fail 5 "tflint" "$(grep -m1 -E 'issue|Error' "$LOG/tflint.log" || echo "see $LOG/tflint.log")"; fi
else fail 5 "tflint" "tflint is not installed"; fi

# 6. terraform test with a plan test and an expect_failures test
probs=()
tests=$(find . -name '*.tftest.hcl' -not -path '*/.terraform/*')
if [ -z "$tests" ]; then probs+=("no .tftest.hcl files")
else
  # shellcheck disable=SC2086
  grep -qE 'command\s*=\s*plan' $tests || probs+=("no run with command = plan")
  # shellcheck disable=SC2086
  grep -q 'expect_failures' $tests || probs+=("no expect_failures test")
  # run tests in every directory that has a tests/ folder or test files
  for d in $(for t in $tests; do dirname "$(dirname "$t")"; done | sort -u); do
    if [ "$d" != "." ]; then (cd "$d" && "$TF" init -backend=false -input=false >/dev/null 2>&1); fi
    (cd "$d" && "$TF" test -no-color) >>"$LOG/test.log" 2>&1 || probs+=("terraform test fails in $d (see $LOG/test.log)")
  done
fi
if [ ${#probs[@]} -eq 0 ]; then pass 6 "terraform test passes, with plan and expect_failures tests"
else fail 6 "Tests" "$(IFS=';'; echo "${probs[*]}")"; fi

# 7. no hard-coded secrets; sensitive values marked
probs=()
hits=$(grep -nEi '^\s*(password|secret|token|access_key|secret_key|private_key|api_key)[a-z_]*\s*=\s*"[^"$]{4,}"' "${alltf[@]}" | head -3)
[ -n "$hits" ] && probs+=("hard-coded value: $(echo "$hits" | tr '\n' ' ')")
aws=$(grep -nE 'AKIA[0-9A-Z]{16}' "${alltf[@]}" | head -1)
[ -n "$aws" ] && probs+=("AWS key: $aws")
# variables named like secrets must be sensitive
awk '/^\s*variable\s+"/{if(v!="" && v~/(password|secret|token|key)/ && s==0) print v; v=$2; s=0} /sensitive\s*=\s*true/{s=1} END{if(v!="" && v~/(password|secret|token|key)/ && s==0) print v}' "${alltf[@]}" >"$LOG/nonsens.txt"
[ -s "$LOG/nonsens.txt" ] && probs+=("not marked sensitive: $(tr '\n' ' ' <"$LOG/nonsens.txt")")
if [ ${#probs[@]} -eq 0 ]; then pass 7 "No hard-coded secrets; secret variables are sensitive"
else fail 7 "Secrets" "$(IFS=';'; echo "${probs[*]}")"; fi

# 8. judged by you
skip 8 "Plan on pull requests, apply after approval; an import or moved block" "judge it yourself"

summary d07
