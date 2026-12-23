#!/usr/bin/env bash
# radar.sh: make ap2 detect a (simulated) weather radar on its channel. On a
# DFS channel the AP must stop and move; on a non-DFS channel nothing happens.
cd "$(dirname "$0")"; . ./lib.sh
h=$(hwsim_dir wlan1) || exit 1
before=$(wc -l < /var/log/wifi/ap.log)
echo 1 > "$h/dfs_simulate_radar"; sleep 4
tail -n +"$((before+1))" /var/log/wifi/ap.log | grep -E 'DFS-|CHANNEL-SWITCH' | grep '^wlan1'
iw dev wlan1 info | grep channel
