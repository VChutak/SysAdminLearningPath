#!/usr/bin/env bash
# Capstone check for D01 - Git and Version Control. Read-only.
# Usage: verify-d01.sh <clone-directory>
set -u
DIR=${1:?path to one of your clones}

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
need git || { echo "git is required"; exit 2; }
if ! cd "$DIR" || ! git rev-parse --git-dir >/dev/null 2>&1; then echo "$DIR is not a Git repository"; exit 2; fi

# 1. repository files and hooks
probs=()
[ -f .gitignore ] || probs+=(".gitignore missing")
[ -f CODEOWNERS ] || [ -f .github/CODEOWNERS ] || [ -f docs/CODEOWNERS ] || probs+=("CODEOWNERS missing")
grep -q gitleaks .pre-commit-config.yaml 2>/dev/null || probs+=(".pre-commit-config.yaml missing or without gitleaks")
grep -q pre-commit "$(git rev-parse --git-path hooks)/pre-commit" 2>/dev/null || probs+=("pre-commit hook not installed here (run pre-commit install)")
if [ ${#probs[@]} -eq 0 ]; then pass 1 ".gitignore, CODEOWNERS, pre-commit with gitleaks, hook installed"
else fail 1 "repository set-up" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. signed commits that verify
good=$(git log --format='%G?' -n 50 2>/dev/null | grep -c '^G')
if [ "$good" -gt 0 ]; then pass 2 "$good of the last 50 commits have a good signature (%G? = G)"
else fail 2 "commit signing" "no commit shows %G? = G: set gpg.format ssh, user.signingkey and gpg.ssh.allowedSignersFile"; fi

# 3. squash merge with a Conventional Commits title, and a rebased pull
cc=$(git log --format=%s -n 200 | grep -cE '^(feat|fix|docs|chore|refactor|test|ci|build|perf|style)(\([^)]+\))?!?: ')
rebased=$(git reflog -n 500 2>/dev/null | grep -c 'pull --rebase')
if [ "$cc" -gt 0 ] && [ "$rebased" -gt 0 ]; then pass 3 "$cc Conventional Commits subjects; a 'git pull --rebase' in the reflog"
else fail 3 "team flow" "Conventional Commits subjects: $cc, 'pull --rebase' in this clone's reflog: $rebased"; fi

# 4. force-with-lease: not visible afterwards
skip 4 "rebase and --force-with-lease --force-if-includes" "Git keeps no record of push options; tick it when the lease refused or accepted your push"

# 5. annotated tags and a changelog
first=$(git for-each-ref --format='%(refname:short) %(objecttype)' refs/tags | awk '$1=="v1.0.0"{print $2}')
later=$(git tag -l 'v*' --sort=-v:refname | head -1)
if [ "$first" = tag ] && [ -n "$later" ] && [ "$later" != v1.0.0 ]; then
  n=$(git log --format=%s "v1.0.0..$later" | grep -cE '^(feat|fix)')
  if [ "$n" -ge 2 ]; then pass 5 "annotated v1.0.0, then $later with $n feat/fix commits between them"
  else fail 5 "release" "fewer than two feat:/fix: commits between v1.0.0 and $later"; fi
else fail 5 "release tags" "need an annotated v1.0.0 (git tag -a) and a later v* tag"; fi

# 6. gitleaks finds the planted secret
if need gitleaks; then
  if gitleaks git . --no-banner >/dev/null 2>&1; then fail 6 "gitleaks" "gitleaks found nothing: commit the fake token with --no-verify first"
  else pass 6 "gitleaks git . reports a finding (now write the response steps)"; fi
else skip 6 "gitleaks finding" "gitleaks is not installed"; fi

# 7. bisect was run
if git reflog -n 1000 | grep -q 'bisect\|checkout: moving from .* to [0-9a-f]\{7,\}'; then pass 7 "the reflog shows bisect steps (detached checkouts)"
else fail 7 "git bisect run" "no bisect steps in the reflog"; fi

# 8. reset --hard and recovery
if git reflog -n 1000 | grep -q 'reset: moving to'; then pass 8 "the reflog shows a reset (recover the commit with its reflog entry)"
else fail 8 "lost commit" "no 'reset: moving to' entry in the reflog"; fi

# 9. a second worktree (now or earlier)
if [ "$(git worktree list | wc -l)" -gt 1 ]; then pass 9 "a second worktree is in use"
else fail 9 "worktree" "run this while the hotfix worktree still exists (git worktree add ../hotfix origin/main)"; fi

summary d01
