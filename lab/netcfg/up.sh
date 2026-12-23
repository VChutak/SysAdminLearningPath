#!/usr/bin/env bash
# up.sh: build the image and start the config lab: two FRRouting routers (r1,
# r2) running OSPF, reachable over SSH from the container's own namespace,
# which plays the automation server.
set -euo pipefail
cd "$(dirname "$0")"
docker build -q -t netcfg-lab:lab image >/dev/null
docker rm -f netcfg >/dev/null 2>&1 || true
# NET_ADMIN for interfaces and routes; SYS_ADMIN for the per-router network
# and hostname namespaces. /lab is read-only: everything the lab writes stays
# inside the container (/var/lab).
docker run -d --name netcfg --hostname automation --network none \
  --cap-add NET_ADMIN --cap-add NET_RAW --cap-add SYS_ADMIN \
  --security-opt systempaths=unconfined \
  -v "$PWD":/lab:ro netcfg-lab:lab >/dev/null
docker exec netcfg bash /lab/topo.sh
echo "shell on the automation server: ./n.sh   (then: ./drift.sh, ssh -F /var/lab/ssh_config r1, cd automation ...)"
