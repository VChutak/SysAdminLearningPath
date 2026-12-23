#!/usr/bin/env bash
# guest-isolation.sh on|off|show: isolate the Guest SSIDs' bridge ports, so
# guests on different access points cannot reach each other through the wired
# side either. ap_isolate in hostapd only covers guests on the same AP.
cd "$(dirname "$0")"
ports() { ip -br link show master br50 | awk '{print $1}' | cut -d@ -f1; }
case ${1:-show} in
  on|off) for p in $(ports); do bridge link set dev "$p" isolated "$1"; done ;;
  show) ;;
  *) echo "usage: guest-isolation.sh on|off|show"; exit 1 ;;
esac
for p in $(ports); do bridge -d link show dev "$p" | awk -v p="$p" '/isolated/ { for (i = 1; i <= NF; i++) if ($i == "isolated") print p, "isolated", $(i+1) }'; done
