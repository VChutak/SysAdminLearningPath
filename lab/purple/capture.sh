#!/usr/bin/env bash
# capture.sh: record web01's network traffic, as a defender's sensor would see it.
#   ./capture.sh start      begin writing out/capture.pcap (sidecar in web01's network)
#   ./capture.sh stop       stop the capture
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
case "${1:-}" in
  start) docker rm -f purple-capture >/dev/null 2>&1 || true
         docker run -d --name purple-capture --network container:web01 --cap-add NET_RAW --cap-add NET_ADMIN \
           -v "$PWD/out:/out" purple-scanner:lab tcpdump -i eth1 -nn -U -w /out/capture.pcap >/dev/null
         sleep 2; echo "capturing on web01 (eth1, the purple-lab network) to out/capture.pcap";;
  stop)  docker stop purple-capture >/dev/null; docker rm purple-capture >/dev/null; echo "capture stopped";;
  *) echo "usage: $0 start|stop"; exit 2;;
esac
