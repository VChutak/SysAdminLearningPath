#!/usr/bin/env bash
# join.sh DEVICE [CONFIG]: connect a device to Wi-Fi and get an address.
# The default config is conf/client-DEVICE.conf.
set -uo pipefail
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: join.sh DEVICE [CONFIG]}; need_client "$c"; d=${DEV[$c]}
conf=${2:-/lab/conf/client-$c.conf}
./leave.sh "$c" >/dev/null 2>&1
in_ns "$c" wpa_supplicant -B -i "$d" -c "$conf" -P /run/wpa-$c.pid -t -f /var/log/wifi/$c.log
for _ in $(seq 1 30); do
  st=$(in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" status 2>/dev/null | sed -n 's/^wpa_state=//p')
  [ "$st" = COMPLETED ] && break; sleep 0.5
done
if [ "$st" != COMPLETED ]; then
  echo "$c: not connected (state $st); last log lines:"; tail -4 /var/log/wifi/$c.log; exit 1
fi
in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" status | grep -E '^(bssid|freq|ssid|key_mgmt|pairwise_cipher|pmf|EAP state|selectedMethod)='
in_ns "$c" busybox udhcpc -i "$d" -n -q -t 4 -T 2 -s /lab/udhcpc.script 2>/dev/null | grep -E '^(bound|no DHCP)'
