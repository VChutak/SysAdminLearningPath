#!/usr/bin/env bash
# Builds the office inside the lab container: two access points, three SSIDs
# bridged to three VLANs, and five client devices each in its own network
# namespace. The radios are mac80211_hwsim radios, moved in by up.sh.
set -euo pipefail
L=/lab; V=/var/lab; mkdir -p $V /var/log/wifi
for i in 0 1 2 3 4 5 6; do
  [ -e /sys/class/net/wlan$i ] || { echo "wlan$i missing: see 'Before you start' in README.md"; exit 1; }
done
[ -f $V/certs/ca.pem ] || bash $L/gen-certs.sh $V/certs >/dev/null
iw reg set DE

# Wired side: one bridge per VLAN; this namespace routes between them.
for v in 10 30 50; do
  ip link show br$v >/dev/null 2>&1 || ip link add br$v type bridge
  ip addr replace 10.30.$v.1/24 dev br$v; ip link set br$v up
  dnsmasq --conf-file=/dev/null --port=0 --interface=br$v --bind-interfaces \
    --dhcp-range=10.30.$v.100,10.30.$v.150,1h --dhcp-option=3,10.30.$v.1 \
    --dhcp-leasefile=$V/leases-br$v --pid-file=/run/dnsmasq-br$v.pid \
    --log-facility=/var/log/wifi/dhcp.log
done
sysctl -qw net.ipv4.ip_forward=1
nft -f $L/conf/wlan-firewall.nft

# Access points: one hostapd runs both (wlan0 is ap1, wlan1 is ap2), logging
# to /var/log/wifi/ap.log. The running configs live in /var/lab, so ft.sh and
# break.sh can change them.
. $L/lib.sh
cp $L/conf/hostapd-ap1.conf $L/conf/hostapd-ap2.conf $V/
aps_restart

# Client devices: each radio goes into its own namespace, like a separate laptop.
for c in alice bob guest1 guest2 printer; do
  d=${DEV[$c]}; ip netns add $c 2>/dev/null || true
  iw phy "$(cat /sys/class/net/$d/phy80211/name)" set netns name $c
  ip -n $c link set lo up; ip -n $c link set $d up
done
ip link set hwsim0 up
echo "office ready: ap1 (2.4 GHz, ch 1), ap2 (5 GHz, ch 36); devices: alice bob guest1 guest2 printer"
