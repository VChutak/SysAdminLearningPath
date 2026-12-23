#!/usr/bin/env bash
# stations.sh: the access points' view: who is connected to which SSID.
cd "$(dirname "$0")"; . ./lib.sh
printf "%-20s %-9s %-8s %-10s %s\n" AP/SSID DEVICE SIGNAL CONNECTED AUTHORIZED
for i in wlan0 wlan0-guest wlan0-dev wlan1 wlan1-guest; do
  [ -e /sys/class/net/$i ] || continue
  iw dev $i station dump | awk -v ap="$i" '
    /^Station/ { m = $2 } /signal:/ && !/avg/ { s = $2 } /authorized:/ { au = $2 }
    /connected time/ { print m, s, $3, au }' | while read -r m s t au; do
      printf "%-20s %-9s %-8s %-10s %s\n" "$(name_of "$(cat /sys/class/net/$i/address)")" "$(name_of "$m")" "$s dBm" "$t s" "$au"
  done
done
