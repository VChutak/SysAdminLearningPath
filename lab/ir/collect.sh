#!/usr/bin/env bash
# collect.sh: preserve triage evidence from files01 with UAC (Unix-like Artifacts
# Collector), then hash the result for chain of custody. UAC reads the live system and
# writes one archive; it changes nothing on the host. The archive and its SHA-256 land
# in evidence/.
set -euo pipefail
cd "$(dirname "$0")"
[ -d tools/uac ] || { echo "run ./get-tools.sh first"; exit 1; }
ts=$(date -u +%Y%m%dT%H%M%SZ)
docker exec files01 rm -rf /opt/uac /tmp/uac-out && docker cp tools/uac files01:/opt/uac
docker exec files01 mkdir -p /tmp/uac-out
# ir_triage is UAC's quick profile: logs, persistence, process and network state, hashes
docker exec files01 sh -c "cd /opt/uac && ./uac -p ir_triage /tmp/uac-out --hostname files01" 2>&1 | tail -15
f=$(docker exec files01 sh -c 'ls /tmp/uac-out/uac-*.tar.gz' | tr -d '\r')
docker cp "files01:$f" "evidence/collection-$ts.tar.gz"
( cd evidence && sha256sum "collection-$ts.tar.gz" | tee "collection-$ts.tar.gz.sha256" )
echo "collected to evidence/collection-$ts.tar.gz"
