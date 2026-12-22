#!/usr/bin/env bash
# detect.sh [RULE.yml...]: convert Sigma rules to OpenSearch Lucene queries with sigma-cli,
# run each against logs-windows, and print hits per recording.
# Default: every rule in rules/. Needs sigma-cli with the opensearch and sysmon plugins.
set -euo pipefail
cd "$(dirname "$0")"
OS=${OS:-http://localhost:9200}
[ $# -gt 0 ] || set -- rules/*.yml
for rule in "$@"; do
  title=$(sed -n 's/^title: //p' "$rule")
  level=$(sed -n 's/^level: //p' "$rule")
  query=$(sigma convert -t opensearch_lucene -p sysmon -p windows-logsources "$rule" 2>/dev/null | tail -1)
  body=$(jq -n --arg q "$query" '{size: 0, query: {query_string: {query: $q}},
          aggs: {by: {terms: {field: "dataset", size: 20}}}}')
  res=$(curl -sS "$OS/logs-windows/_search" -H 'Content-Type: application/json' -d "$body")
  total=$(jq '.hits.total.value' <<<"$res")
  printf '%-4s %-8s %s\n' "$total" "$level" "$title"
  jq -r '.aggregations.by.buckets[] | "             \(.doc_count)  \(.key)"' <<<"$res"
done
