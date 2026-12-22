#!/usr/bin/env bash
# up.sh: start the routing lab and remove the default route Docker gives every
# container, so the routers learn their default route from OSPF and BGP only.
set -euo pipefail
cd "$(dirname "$0")"
docker compose up -d
for r in r1 r2 r3 r4; do
  docker compose exec -T "$r" ip route del default 2>/dev/null || true
done
# OSPF waits one dead interval (40 s) before electing a designated router, so the
# first adjacencies take about a minute. Poll until r1 has two Full neighbours and
# its BGP session is up, for at most 3 minutes.
printf 'Waiting for OSPF and BGP'
for i in $(seq 1 36); do
  n=$(docker compose exec -T r1 vtysh -c 'show ip ospf neighbor' | grep -c Full || true)
  b=$(docker compose exec -T r1 vtysh -c 'show bgp summary' | grep -c 'provider-r4' || true)
  pfx=$(docker compose exec -T r1 vtysh -c 'show bgp summary' | awk '/provider-r4/{print $(NF-2)}')
  if [ "$n" -ge 2 ] && [[ "$pfx" =~ ^[0-9]+$ ]]; then echo " converged after $((i * 5)) s"; break; fi
  printf '.'; sleep 5
done
docker compose exec -T r1 vtysh -c 'show ip ospf neighbor' -c 'show bgp summary'
