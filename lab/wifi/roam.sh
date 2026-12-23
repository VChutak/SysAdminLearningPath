#!/usr/bin/env bash
# roam.sh DEVICE ap1|ap2: move a connected device to the other access point
# (same SSID) and show how long the handover took, from its own log.
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: roam.sh DEVICE ap1|ap2}; need_client "$c"; d=${DEV[$c]}
ssid=$(in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" status | sed -n 's/^ssid=//p')
case $2 in ap1) n=0 ;; ap2) n=1 ;; *) echo "usage: roam.sh DEVICE ap1|ap2"; exit 1 ;; esac
case $ssid in Corp) b=02:00:00:00:0$n:00 ;; Guest) b=02:00:00:00:0$n:01 ;; *) echo "$c: $ssid is only on ap1"; exit 1 ;; esac
cur=$(in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" status | sed -n 's/^bssid=//p')
[ "$cur" = "$b" ] && { echo "$c is already on $2"; exit 0; }
from=$(wc -l < /var/log/wifi/$c.log)
in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" roam "$b" >/dev/null
for _ in $(seq 1 20); do sleep 0.5; tail -n +"$((from+1))" /var/log/wifi/$c.log | grep -q CTRL-EVENT-CONNECTED && break; done
tail -n +"$((from+1))" /var/log/wifi/$c.log | grep -E 'Trying to authenticate|Trying to associate|AUTH-REJECT|Associated with|EAP-STARTED|EAP-SUCCESS|FT:|Key negotiation completed|CTRL-EVENT-CONNECTED' | grep -v 'Failed to set PTK' | sed -E 's/ \[id=[0-9]+ id_str=\]//'
tail -n +"$((from+1))" /var/log/wifi/$c.log | awk '/Trying to authenticate/ && !s { s = $1 + 0 } /CTRL-EVENT-CONNECTED/ { e = $1 + 0 }
  END { if (s && e) printf "handover: %.0f ms from the first frame to the new AP to connected\n", (e - s) * 1000 }' FS=': '
