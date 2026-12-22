#!/usr/bin/env bash
# load.sh: create the index template and load data/events.ndjson into the index
# logs-windows, 5,000 events per bulk request. Run ./get-data.sh first.
set -euo pipefail
cd "$(dirname "$0")"
OS=${OS:-http://localhost:9200}
# Every string is a keyword (exact match, good for filters and counts) stored through a
# lowercase normalizer, so matching ignores case the way Sigma rules expect: Windows
# writes C:\Windows and C:\windows, /Create and /create. The long text fields also
# get a .text sub-field for full-text search.
curl -sS -XPUT "$OS/_index_template/logs-windows" -H 'Content-Type: application/json' -d '{
  "index_patterns": ["logs-windows*"],
  "template": {
    "settings": {"number_of_replicas": 0, "index.mapping.total_fields.limit": 3000,
      "analysis": {"normalizer": {"lc": {"type": "custom", "filter": ["lowercase"]}}}},
    "mappings": {
      "date_detection": false,
      "dynamic_templates": [
        {"long_text": {"match_pattern": "regex", "path_match": "^(Message|CommandLine|ScriptBlockText|Payload|process\\.command_line)$",
          "mapping": {"type": "keyword", "normalizer": "lc", "ignore_above": 32766, "fields": {"text": {"type": "text"}}}}},
        {"strings": {"match_mapping_type": "string", "mapping": {"type": "keyword", "normalizer": "lc", "ignore_above": 8191}}}
      ],
      "properties": {"@timestamp": {"type": "date"}, "EventID": {"type": "integer"}}
    }
  }
}' >/dev/null
curl -sS -XDELETE "$OS/logs-windows" >/dev/null 2>&1 || true
split -l 5000 data/events.ndjson data/chunk.
for c in data/chunk.*; do
  jq -c '{"index":{"_index":"logs-windows"}}, .' "$c" |
    curl -sS -XPOST "$OS/_bulk?refresh=false" -H 'Content-Type: application/x-ndjson' --data-binary @- |
    jq -e '.errors == false' >/dev/null || { echo "bulk errors in $c"; exit 1; }
done
rm -f data/chunk.*
curl -sS -XPOST "$OS/logs-windows/_refresh" >/dev/null
echo "logs-windows: $(curl -sS "$OS/logs-windows/_count" | jq .count) events"
