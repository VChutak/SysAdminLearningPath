#!/usr/bin/env bash
# hunt.sh [PATTERN]: run the osquery hunts in hunts/ on web01 (all, or those whose file
# name contains PATTERN) and print each result as a table.
set -euo pipefail
cd "$(dirname "$0")"
for f in hunts/*${1:-}*.sql; do
  echo "== $(basename "$f" .sql): $(sed -n '1s/^-- //p' "$f")"
  out=$(docker exec -i web01 osqueryi < "$f" 2>/dev/null) || out="(query failed)"
  echo "${out:-(no rows)}"
  echo
done
