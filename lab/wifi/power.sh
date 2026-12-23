#!/usr/bin/env bash
# power.sh ap1|ap2 DBM|auto: set an access point's transmit power and watch
# the devices' signal change. In the simulator, received signal is simply
# transmit power minus 50 dB; real buildings add walls, distance and noise.
cd "$(dirname "$0")"
case ${1:-} in ap1) i=wlan0 ;; ap2) i=wlan1 ;; *) echo "usage: power.sh ap1|ap2 DBM|auto"; exit 1 ;; esac
v=${2:?usage: power.sh ap1|ap2 DBM|auto}
if [ "$v" = auto ]; then iw dev $i set txpower auto; else iw dev $i set txpower fixed "$((v * 100))"; fi
iw dev $i info | grep txpower
