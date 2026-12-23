#!/usr/bin/env bash
# reg.sh [COUNTRY]: the regulatory domain and the 5 GHz channels it allows.
# With a country code, switch to it first (for example: ./reg.sh US).
cd "$(dirname "$0")"
[ -n "${1:-}" ] && { iw reg set "$1"; sleep 1; }
iw reg get | sed -n '1,/^$/p' | grep -v '^$'
echo "== 5 GHz channels on ap2's radio"
iw phy "$(cat /sys/class/net/wlan1/phy80211/name)" channels | awk '
  /^\t\* 5[0-9]+ MHz/ { if (c) print c; c = sprintf("%-6s %-9s", $4, $2" MHz"); next }
  /Radar detection/ { c = c "  radar (DFS)" } /No IR/ { c = c "  no transmitting (No IR)" } /Disabled/ { c = c "  disabled" }
  /^\t\* [^5]/ { if (c) print c; c = "" } END { if (c) print c }' | head -30
