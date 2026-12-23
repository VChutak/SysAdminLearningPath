#!/usr/bin/env bash
# dhcp.sh HOST: drop HOST's address and ask for a new one; show who answered.
cd "$(dirname "$0")"
h=${1:-h2}
./n.sh "$h" dhclient -r -lf "/var/lab/$h.lease" -pf "/run/dhclient-$h.pid" eth0 2>/dev/null
./n.sh "$h" ip addr flush dev eth0
docker exec netsec rm -f "/var/lab/$h.lease"
./n.sh "$h" timeout 20 dhclient -v -1 -lf "/var/lab/$h.lease" -pf "/run/dhclient-$h.pid" eth0 2>&1 | grep -E "^DHCP(OFFER|ACK)|^bound"
./n.sh "$h" ip -4 -br addr show eth0
./n.sh "$h" ip route show default
