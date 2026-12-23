#!/usr/bin/env bash
# swap-device.sh: someone unplugs h1 and plugs their own laptop into the same wall
# socket (simulated by giving h1 a new MAC address), then tries the network.
# ./swap-device.sh back   puts the original device back.
cd "$(dirname "$0")"
if [ "${1:-}" = back ]; then mac=02:00:00:00:00:11; else mac=02:00:00:00:00:99; fi
./n.sh h1 ip link set eth0 address "$mac"
./n.sh h1 ip neigh flush dev eth0
if ./n.sh h1 ping -c2 -W1 10.20.10.1 >/dev/null; then r=works; else r=fails; fi
echo "device $mac on p-h1 -> gateway: $r"
echo "switch table for p-h1:"
./n.sh sw bridge fdb show dev p-h1 | grep -v "33:33\|01:00:5e\|permanent" | sed 's/^/  /'
