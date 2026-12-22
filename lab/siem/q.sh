#!/usr/bin/env bash
# q.sh 'PPL query': run a Piped Processing Language query and print a table.
# Example: ./q.sh 'source=logs-windows | stats count() by Channel'
OS=${OS:-http://localhost:9200}
jq -n --arg q "$1" '{query: $q}' |
  curl -sS -XPOST "$OS/_plugins/_ppl" -H 'Content-Type: application/json' -d @- |
  python3 -c '
import json, sys
r = json.load(sys.stdin)
if "error" in r:
    e = r["error"]
    sys.exit("error: " + str(e.get("reason", e)) + "\n" + str(e.get("details", "")))
rows = [[c["name"] for c in r["schema"]]] + [["" if v is None else str(v) for v in row] for row in r["datarows"]]
w = [max(len(row[i]) for row in rows) for i in range(len(rows[0]))]
for row in rows:
    print("  ".join(v.ljust(w[i]) for i, v in enumerate(row)).rstrip())'
