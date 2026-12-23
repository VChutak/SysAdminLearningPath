#!/usr/bin/env bash
# Capstone check for D06 - CI-CD. Read-only: it reads your project's files and
# runs the linters and your Makefile's lint and test targets. It pushes nothing.
# Usage: verify-d06.sh <project-dir>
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
WF=.github/workflows
shopt -s nullglob
files=("$WF"/*.yml "$WF"/*.yaml)
[ ${#files[@]} -gt 0 ] || { echo "no workflows in $DIR/$WF"; exit 2; }

# the workflow that runs on pull requests (the CI workflow)
ci=""
for f in "${files[@]}"; do grep -qE '^\s*pull_request\s*:?\s*$|^\s*pull_request:' "$f" && { ci=$f; break; }; done
# the workflow that runs on version tags (the release workflow)
rel=""
for f in "${files[@]}"; do grep -qE "tags:.*v\*" "$f" && { rel=$f; break; }; done

# 1. Makefile with lint and test, and CI calls it
probs=()
if [ -f Makefile ]; then
  grep -qE '^lint:' Makefile || probs+=("no lint target")
  grep -qE '^test:' Makefile || probs+=("no test target")
  if [ ${#probs[@]} -eq 0 ]; then make -s lint test >/tmp/d06-make.log 2>&1 || probs+=("make lint test fails (see /tmp/d06-make.log)"); fi
else probs+=("no Makefile"); fi
if [ -n "$ci" ]; then grep -qE 'run:.*make ' "$ci" || probs+=("$ci does not call make"); else probs+=("no workflow triggered by pull_request"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 1 "Makefile with lint and test passes, and $ci calls it"
else fail 1 "Makefile and CI" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. CI workflow shape and actionlint
probs=()
if [ -n "$ci" ]; then
  grep -qE 'branches:.*main|branches:\s*$' "$ci" || probs+=("no push trigger for main")
  grep -q 'matrix:' "$ci" || probs+=("no matrix")
  grep -qE 'cache:|actions/cache' "$ci" || probs+=("no dependency cache")
  grep -q 'concurrency:' "$ci" || probs+=("no concurrency")
  grep -q 'timeout-minutes:' "$ci" || probs+=("no timeout-minutes")
else probs+=("no CI workflow"); fi
if need actionlint; then actionlint >/tmp/d06-actionlint.log 2>&1 || probs+=("actionlint reports problems (see /tmp/d06-actionlint.log)")
else probs+=("actionlint is not installed"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 2 "CI: push to main and pull requests, matrix, cache, concurrency, timeouts; actionlint clean"
else fail 2 "CI workflow" "$(IFS=';'; echo "${probs[*]}")"; fi

# 3. permissions declared, actions pinned by SHA
probs=()
for f in "${files[@]}"; do
  grep -qE '^permissions:' "$f" || probs+=("$f has no top-level permissions")
  while read -r ref; do
    case $ref in ./*|docker://*) continue ;; esac
    [[ "${ref##*@}" =~ ^[0-9a-f]{40}$ ]] || probs+=("$f: $ref is not pinned to a commit SHA")
  done < <(grep -oE 'uses:\s*[^ #]+' "$f" | awk '{print $2}')
done
if [ ${#probs[@]} -eq 0 ]; then pass 3 "every workflow declares permissions; every action is pinned to a commit SHA"
else fail 3 "permissions and pins" "$(IFS=';'; echo "${probs[*]}")"; fi

# 4. zizmor: no medium or high findings
if need zizmor; then
  zizmor --offline --min-severity medium "$WF" >/tmp/d06-zizmor.log 2>&1
  if grep -qE '^(error|warning)\[' /tmp/d06-zizmor.log; then fail 4 "zizmor" "medium or high findings (see /tmp/d06-zizmor.log)"
  else pass 4 "zizmor reports no medium or high findings"; fi
else fail 4 "zizmor" "zizmor is not installed (pip install zizmor)"; fi

# 5. Dependabot for actions
if grep -qs 'package-ecosystem:\s*"\?github-actions' .github/dependabot.yml .github/dependabot.yaml; then pass 5 "Dependabot updates the action pins"
else fail 5 "Dependabot" "no .github/dependabot.yml entry for package-ecosystem: github-actions"; fi

# 6. release workflow
probs=()
if [ -n "$rel" ]; then
  grep -qE 'uses:\s*\./\.github/workflows/|make (lint|test)' "$rel" || probs+=("does not rerun the tests")
  grep -qE 'build-push-action|docker (buildx )?build' "$rel" || probs+=("does not build an image")
  grep -qE 'sha-' "$rel" || probs+=("no sha- tag")
  grep -qE 'environment:' "$rel" || probs+=("no environment")
  grep -qE 'attest-build-provenance|actions/attest@|provenance:' "$rel" || probs+=("no provenance or attestation")
else probs+=("no workflow triggered by v* tags"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 6 "release on v* tags: tests, image with version and sha- tags, environment, provenance"
else fail 6 "release workflow" "$(IFS=';'; echo "${probs[*]}")"; fi

# 7. judged by you
skip 7 "pipeline run locally, and a written rollback plan" "only you can judge this: tick it yourself"

summary d06
