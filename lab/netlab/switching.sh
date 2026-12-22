#!/usr/bin/env bash
# switching.sh: a switching lab built from Linux bridges, run with sudo.
#
#   sudo ./switching.sh up     three switches (sw1, sw2, sw3) wired in a triangle,
#                              Spanning Tree on, a host on each switch (h1, h2, h3)
#   sudo ./switching.sh vlan   add VLANs: h1 and h3 in VLAN 10, h2 in VLAN 20,
#                              the switch-to-switch links become trunks
#   sudo ./switching.sh show   STP port states, MAC tables, VLAN table
#   sudo ./switching.sh down   remove everything
#
# The switches live in one container, each host in its own; nothing is added to
# your computer's own network. "sw" runs commands inside the switch container:
#   sudo ./switching.sh sw bridge fdb show br sw1
set -euo pipefail
IMG=nicolaka/netshoot
pid() { docker inspect -f '{{.State.Pid}}' "lab-$1"; }
ns() { local n=$1; shift; nsenter -t "$(pid "$n")" -n "$@"; }

up() {
  for c in sw h1 h2 h3; do
    docker run -d --rm --name "lab-$c" --hostname "$c" --network none --cap-add NET_ADMIN --cap-add NET_RAW "$IMG" sleep infinity >/dev/null
  done
  for s in 1 2 3; do
    ns sw ip link add "sw$s" type bridge stp_state 1 forward_delay 400 hello_time 200
    ns sw ip link set "sw$s" address "02:00:00:00:00:0$s"   # lowest MAC: sw1 becomes root
    ns sw ip link set "sw$s" up
  done
  # switch-to-switch links: sw1-sw2, sw2-sw3, sw1-sw3 (the triangle makes a loop)
  link() { ns sw ip link add "$1" type veth peer name "$3"
           ns sw ip link set "$1" master "$2" up; ns sw ip link set "$3" master "$4" up; }
  link sw1-p2 sw1 sw2-p1 sw2
  link sw2-p3 sw2 sw3-p2 sw3
  link sw1-p3 sw1 sw3-p1 sw3
  # one host per switch, 10.10.0.0/24
  for h in 1 2 3; do
    ns sw ip link add "sw$h-h$h" type veth peer name eth0
    ns sw ip link set eth0 netns "$(pid "h$h")"
    ns sw ip link set "sw$h-h$h" master "sw$h" up
    ns "h$h" ip link set eth0 address "02:00:00:00:10:0$h"   # easy to spot in MAC tables
    ns "h$h" ip addr add "10.10.0.$h/24" dev eth0
    ns "h$h" ip link set eth0 up
  done
  echo "Spanning Tree needs about 10 s (listening, then learning) before ports forward."
}

vlan() {
  for s in 1 2 3; do ns sw ip link set "sw$s" type bridge vlan_filtering 1; done
  # access ports: untagged, one VLAN
  ns sw bridge vlan add dev sw1-h1 vid 10 pvid untagged
  ns sw bridge vlan add dev sw2-h2 vid 20 pvid untagged
  ns sw bridge vlan add dev sw3-h3 vid 10 pvid untagged
  for p in sw1-h1 sw2-h2 sw3-h3; do ns sw bridge vlan del dev "$p" vid 1; done
  # trunks: tagged, VLANs 10 and 20
  for p in sw1-p2 sw2-p1 sw2-p3 sw3-p2 sw1-p3 sw3-p1; do ns sw bridge vlan add dev "$p" vid 10-20; done
}

show() {
  echo "== STP port states"; ns sw bridge link | sed "s/<[^>]*> //; s/ priority [0-9]* cost [0-9]*//"
  for s in 1 2 3; do ns sw ip -d link show "sw$s" | grep -oE "^[0-9]+: sw[0-9]|root_id [^ ]+|root_port [0-9]+|root_path_cost [0-9]+" | paste -sd" "; done
  for s in 1 2 3; do echo "== MAC table sw$s (hosts only)"; ns sw bridge fdb show br "sw$s" | grep "02:00:00:00:10" || true; done
  echo "== VLANs"; ns sw bridge vlan show
}

down() { for c in sw h1 h2 h3; do docker rm -f "lab-$c" >/dev/null 2>&1 || true; done; }

case "${1:-}" in
  up) up ;; vlan) vlan ;; show) show ;; down) down ;;
  sw) shift; ns sw "$@" ;;
  h1|h2|h3) n=$1; shift; ns "$n" "$@" ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
