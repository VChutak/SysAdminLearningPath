#!/usr/bin/env bash
# Capstone check for D02 - Programming for Ops (the certcheck tool).
# Runs the project's own checks and the tool itself; changes nothing.
# Usage: verify-d02.sh <project-directory>
set -u
DIR=${1:?path to the certcheck project}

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
# ---- checks ----
need uv || { echo "uv is required"; exit 2; }
cd "$DIR" || exit 2
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# 1. project and lock file committed
if [ -f pyproject.toml ] && [ -f uv.lock ] && git ls-files --error-unmatch pyproject.toml uv.lock >/dev/null 2>&1; then pass 1 "pyproject.toml and uv.lock are committed"
else fail 1 "project files" "need pyproject.toml and uv.lock, both committed to Git"; fi

# 2. bad config: exit 2 with a message
printf 'hosts: [this is: not valid\n' > "$tmp/bad.yaml"
uv run -q certcheck --config "$tmp/bad.yaml" >"$tmp/out" 2>&1; rc=$?
if [ "$rc" = 2 ] && [ -s "$tmp/out" ]; then pass 2 "a broken config file exits 2 with a message"
else fail 2 "config validation" "broken YAML gave exit $rc (expected 2 and a message)"; fi

# 3 + 4 + 5. real certificates, options, exit codes
printf -- '- host: example.com\n  port: 443\n- host: expired.badssl.com\n  port: 443\n' > "$tmp/hosts.yaml"
printf -- '- host: example.com\n  port: 443\n' > "$tmp/good.yaml"
uv run -q certcheck --config "$tmp/good.yaml" --json >"$tmp/gjson" 2>/dev/null; grc=$?
uv run -q certcheck --config "$tmp/hosts.yaml" --json >"$tmp/json" 2>/dev/null; rc=$?
if [ "$grc" = 0 ] && jq -e . "$tmp/gjson" >/dev/null 2>&1 && jq -e . "$tmp/json" >/dev/null 2>&1; then pass 3 "example.com checks out (exit 0) and --json output parses"
else fail 3 "certificate check" "example.com alone gave exit $grc (expected 0, needs network access), or --json output did not parse with jq"; fi
uv run -q certcheck --help >"$tmp/help" 2>&1
missing=$(for o in --config --warn-days --json -v; do grep -q -- "$o" "$tmp/help" || printf '%s ' "$o"; done)
if [ -z "$missing" ]; then pass 4 "options --config, --warn-days, --json, -v are there"
else fail 4 "options" "missing from --help: $missing"; fi
if [ "$grc" = 0 ] && [ "$rc" = 1 ]; then pass 5 "exit 1 when a certificate is expired (expired.badssl.com)"
else fail 5 "exit codes" "example.com alone: $grc (expected 0); with expired.badssl.com added: $rc (expected 1)"; fi

# 6. webhook: optional
if grep -q -- --webhook "$tmp/help"; then pass 6 "--webhook option present"
else skip 6 "webhook" "optional"; fi

# 7. tests pass without network
if need unshare && [ "$(id -u)" = 0 ]; then unshare -n uv run -q --offline pytest -q >"$tmp/pt" 2>&1; rc=$?; how="with the network switched off"
else uv run -q pytest -q >"$tmp/pt" 2>&1; rc=$?; how="(run as root to also test without network)"; fi
if [ "$rc" = 0 ]; then pass 7 "pytest passes $how"
else fail 7 "pytest" "$(tail -1 "$tmp/pt")"; fi

# 8. linters and types
probs=()
uv run -q ruff check . >/dev/null 2>&1 || probs+=("ruff check")
uv run -q ruff format --check . >/dev/null 2>&1 || probs+=("ruff format --check")
uv run -q mypy src >/dev/null 2>&1 || probs+=("mypy src")
grep -q ruff .pre-commit-config.yaml 2>/dev/null || probs+=("no ruff in .pre-commit-config.yaml")
if [ ${#probs[@]} -eq 0 ]; then pass 8 "ruff, ruff format, mypy pass; pre-commit runs them"
else fail 8 "quality checks" "failing: $(IFS=','; echo "${probs[*]}")"; fi

# 9. Go version: stretch
if ls ./*.go go/*.go >/dev/null 2>&1 || [ -f go.mod ] || [ -f go/go.mod ]; then pass 9 "Go version present (compare the two yourself)"
else skip 9 "Go version" "stretch goal"; fi

summary d02
