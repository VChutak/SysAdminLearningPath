#!/usr/bin/env bash
# sbom.sh [HOST...]: write a CycloneDX SBOM (every package on the host, with versions) to
# out/HOST.cdx.json. Keep these: when the next big vulnerability is announced, whohas.sh
# answers "where do we run it?" from the SBOMs in seconds, without scanning again.
set -euo pipefail
cd "$(dirname "$0")"
hosts=("$@"); [ ${#hosts[@]} -gt 0 ] || mapfile -t hosts < <(tail -n +2 inventory.csv | cut -d, -f1)
for h in "${hosts[@]}"; do
  docker compose exec -T "$h" /opt/scan/trivy rootfs / --cache-dir /opt/scan/cache \
    --cache-backend memory --skip-db-update --skip-dirs /proc,/sys,/opt/scan \
    --format cyclonedx --quiet > "out/$h.cdx.json"
  echo "$h: $(jq '.components | length' "out/$h.cdx.json") components"
done
