#!/usr/bin/env bash
# whohas.sh PATTERN: search every SBOM in out/ for components whose name matches PATTERN
# (a regular expression) and print host, name, version and package URL.
set -euo pipefail
cd "$(dirname "$0")"
[ $# -eq 1 ] || { echo "usage: whohas.sh PATTERN" >&2; exit 2; }
for f in out/*.cdx.json; do
  jq -r --arg h "$(basename "$f" .cdx.json)" --arg p "$1" \
    '.components[]? | select(.name | test($p)) | [$h, .name, .version, .purl] | @tsv' "$f"
done | awk -F'\t' 'BEGIN{printf "%-8s %-22s %-30s %s\n","host","component","version","purl"} {printf "%-8s %-22s %-30s %s\n",$1,$2,$3,$4; n++} END{print n+0 " match(es)"}'
