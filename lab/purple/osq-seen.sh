#!/usr/bin/env bash
# osq-seen.sh PATTERN: which osquery sources on web01 recorded something matching
# PATTERN, and when. One line per result: time, source (a scheduled query, or
# file_events for the real-time file watch), action, and the matching value.
# Use it when a rule stays silent: is the rule wrong, or did the telemetry never arrive?
#   ./osq-seen.sh authorized_keys
set -euo pipefail
docker exec web01 jq -r --arg p "$1" '
  select([.columns[]? | tostring | contains($p)] | any)
  | [.calendarTime[11:19], .name, .action, ([.columns[] | tostring | select(contains($p))][0])] | @tsv' \
  /var/log/osquery/osqueryd.results.log | awk -F"\t" '{printf "%-9s %-16s %-8s %s\n", $1, $2, $3, $4}'
