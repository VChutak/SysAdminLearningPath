#!/usr/bin/env bash
# up.sh: start the network device security lab (one container, many namespaces).
set -euo pipefail
cd "$(dirname "$0")"
docker build -q -t netsec-lab:lab image >/dev/null
docker rm -f netsec >/dev/null 2>&1 || true
# systempaths=unconfined: lets the router namespace turn on IP forwarding in /proc/sys
docker run -d --name netsec --hostname netsec --network none \
  --cap-add NET_ADMIN --cap-add NET_RAW --cap-add SYS_ADMIN \
  --security-opt systempaths=unconfined \
  -v "$PWD":/lab:ro netsec-lab:lab >/dev/null
docker exec netsec bash /lab/topo.sh
echo "ready: ./n.sh NAME COMMAND runs a command on a device (sw, r1, h1, h2, prn, homertr, srv, mgmt)"
# the two PCs get their addresses from the company DHCP server
for h in h1 h2; do ./dhcp.sh "$h" | grep '^bound' | sed "s/^/$h: /"; done
