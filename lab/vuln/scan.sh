#!/usr/bin/env bash
# scan.sh [HOST...]: authenticated scan of each inventory host from the inside, with the
# Trivy "agent" mounted read-only at /opt/scan. Writes out/HOST.json and prints a summary.
# Only hosts with the agent can be scanned this way: a host missing from the inventory
# has no agent, so only the network scan (discover.sh) sees it.
set -euo pipefail
cd "$(dirname "$0")"
hosts=("$@"); [ ${#hosts[@]} -gt 0 ] || mapfile -t hosts < <(tail -n +2 inventory.csv | cut -d, -f1)
for h in "${hosts[@]}"; do
  docker compose exec -T "$h" /opt/scan/trivy rootfs / --cache-dir /opt/scan/cache \
    --cache-backend memory --skip-db-update --skip-dirs /proc,/sys,/opt/scan \
    --scanners vuln --format json --quiet > "out/$h.json"
  jq -r --arg h "$h" '[.Results[]?.Vulnerabilities[]?] as $v
    | "\($h)\t\(.Metadata.OS.Family // "?") \(.Metadata.OS.Name // "")\(if .Metadata.OS.EOSL then " (end of life)" else "" end)\t\($v|length) findings\t" +
      ([ "CRITICAL","HIGH","MEDIUM","LOW","UNKNOWN" ] | map(. as $s | "\($s[0:1])=\([$v[]|select(.Severity==$s)]|length)") | join(" "))' "out/$h.json"
done | awk -F'\t' '{printf "%-8s %-32s %-14s %s\n", $1, $2, $3, $4}'
