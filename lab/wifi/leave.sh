#!/usr/bin/env bash
# leave.sh DEVICE: disconnect and stop the device's Wi-Fi client.
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: leave.sh DEVICE}; need_client "$c"
[ -f /run/wpa-$c.pid ] && kill "$(cat /run/wpa-$c.pid)" 2>/dev/null; rm -f /run/wpa-$c.pid
sleep 0.5; ip -n "$c" addr flush dev "${DEV[$c]}" 2>/dev/null; ip -n "$c" link set "${DEV[$c]}" up
echo "$c disconnected"
