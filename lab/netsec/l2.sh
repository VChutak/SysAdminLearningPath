#!/usr/bin/env bash
# l2.sh: switch protections on br0, the users LAN switch. p-r1 is the uplink to
# the router and the only trusted port.
#
#   ./l2.sh snooping on|off    DHCP snooping: DHCP server replies only from the uplink
#   ./l2.sh dai on|off         ARP inspection: ARP must match a known IP-to-MAC binding
#   ./l2.sh portsec on|off     port security on p-h1: only h1's known MAC may send
#   ./l2.sh show               rules with counters, bindings, port flags
cd "$(dirname "$0")"
sw() { ./n.sh sw "$@"; }
sw nft list table bridge l2guard >/dev/null 2>&1 || sw nft -f - <<'NFT'
table bridge l2guard {
	set bindings { type ipv4_addr . ether_addr; comment "IP-to-MAC bindings: DHCP leases plus static devices"; }
	chain forward { type filter hook forward priority 0; policy accept; }
}
NFT
delrule() { h=$(sw nft -a list chain bridge l2guard forward | awk -v c="\"$1" 'index($0, c) {print $NF}'); [ -n "$h" ] && sw nft delete rule bridge l2guard forward handle "$h"; }
case "$1 ${2:-}" in
  "snooping on")
    sw nft add rule bridge l2guard forward iifname != "p-r1" udp sport 67 udp dport 68 counter drop comment '"dhcp-snooping: server reply on an untrusted port"'
    echo "DHCP snooping on: only p-r1 may send DHCP server replies" ;;
  "snooping off") delrule dhcp-snooping; echo "DHCP snooping off" ;;
  "dai on")
    # The binding table: a switch learns it by watching DHCP ACKs; here it is read
    # from the DHCP server's lease file, plus the printer, which has a static address.
    sw nft flush set bridge l2guard bindings
    leases=$(sw awk '{printf "%s . %s, ", $3, $2}' /var/lab/r1.leases)
    sw nft add element bridge l2guard bindings "{ ${leases}10.20.10.50 . 02:00:00:00:00:50 }"
    sw nft add rule bridge l2guard forward iifname != "p-r1" ether type arp arp saddr ip . arp saddr ether != @bindings counter drop comment '"arp-inspection: sender does not match a binding"'
    echo "ARP inspection on: $(sw nft list set bridge l2guard bindings | grep -o '\. ' | wc -l) bindings" ;;
  "dai off") delrule arp-inspection; echo "ARP inspection off" ;;
  "portsec on")
    sw bridge fdb replace 02:00:00:00:00:11 dev p-h1 master static
    # forget every MAC learned on the port before it was locked
    sw sh -c 'bridge fdb show dev p-h1 | awk "!/permanent|static/{print \$1}" | while read -r m; do bridge fdb del "$m" dev p-h1 master; done'
    sw bridge link set dev p-h1 locked on
    echo "port security on p-h1: only 02:00:00:00:00:11 may send" ;;
  "portsec off")
    sw bridge link set dev p-h1 locked off
    sw bridge fdb del 02:00:00:00:00:11 dev p-h1 master static 2>/dev/null
    echo "port security off on p-h1" ;;
  "show "*)
    echo "== rules"; sw nft list chain bridge l2guard forward | grep -E "counter" | sed 's/^\t*//; s/ comment "/  # /; s/"$//'
    echo "== bindings"; sw nft list set bridge l2guard bindings | grep -oE '[0-9.]+ \. [0-9a-f:]+'
    echo "== locked ports"; sw bridge -d link show | awk '/locked on/{print $2}' ;;
  *) sed -n '2,9p' "$0" ;;
esac
