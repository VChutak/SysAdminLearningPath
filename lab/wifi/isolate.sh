#!/usr/bin/env bash
# isolate.sh: who can reach whom. Guests should reach only the gateway.
cd "$(dirname "$0")"; . ./lib.sh
ip_of() { ip -n "$1" -4 -o addr show dev "${DEV[$1]}" 2>/dev/null | awk '{sub(/\/.*/,"",$4); print $4}'; }
try() {
  local from=$1 to=$2 why=$3 dst; dst=$(ip_of "$to"); [ "$to" = gw50 ] && dst=10.30.50.1
  [ -n "$dst" ] || { printf "%-7s -> %-8s %-15s %-9s %s\n" "$from" "$to" "-" "not up" "$why"; return; }
  if in_ns "$from" ping -c1 -W1 "$dst" >/dev/null 2>&1; then r=reaches; else r=blocked; fi
  printf "%-7s -> %-8s %-15s %-9s %s\n" "$from" "$to" "$dst" "$r" "$why"
}
try guest1 gw50    "gateway, for DHCP and the internet"
try guest1 guest2  "another guest (client isolation)"
try guest1 alice   "staff VLAN (gateway firewall)"
try guest1 printer "devices VLAN (gateway firewall)"
try alice  printer "staff may print"
try alice  bob     "staff to staff"
