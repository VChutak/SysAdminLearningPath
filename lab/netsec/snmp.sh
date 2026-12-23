#!/usr/bin/env bash
# snmp.sh: SNMP from the management station to r1.
#   ./snmp.sh v2c        ask r1 for sysDescr, sysName and sysLocation (no MIB files in
#                        the container, so they show as numbers: 1.3.6.1.2.1.1.1.0 and so on) with community "public"
#   ./snmp.sh v3         the same with the SNMPv3 user (after ./snmp.sh harden)
#   ./snmp.sh sniff v2c|v3   what a packet capture on the path sees
#   ./snmp.sh harden     replace r1's SNMP configuration with conf/snmpd-r1-v3.conf
cd "$(dirname "$0")"
V3=(-v3 -l authPriv -u monitor -a SHA-512 -A Lab-Snmp-Auth-21 -x AES -X Lab-Snmp-Priv-22)
OIDS=(1.3.6.1.2.1.1.1.0 1.3.6.1.2.1.1.5.0 1.3.6.1.2.1.1.6.0)
walk() { if [ "$1" = v3 ]; then ./n.sh mgmt snmpget "${V3[@]}" -t 2 -r 0 10.20.99.1 "${OIDS[@]}"; else ./n.sh mgmt snmpget -v2c -c public -t 2 -r 0 10.20.99.1 "${OIDS[@]}"; fi; }
case "$1" in
  v2c|v3) walk "$1" ;;
  sniff)
    n=1; [ "$2" = v3 ] && n=2   # v3 first asks for the agent's engine ID; the second packet is the real request
    ./n.sh r1 sh -c "timeout 6 tcpdump -l -nn -K -X -c $n -i mgmt udp dst port 161 2>/dev/null > /var/lab/sniff.txt" &
    sleep 1; walk "$2" >/dev/null 2>&1; wait
    # the last packet captured, as hex and printable characters
    ./n.sh sw awk '/^[0-9]/ {b = ""} {b = b $0 ORS} END {printf "%s", b}' /var/lab/sniff.txt ;;
  harden)
    ./n.sh r1 sh -c 'kill $(cat /run/snmpd-r1.pid); sleep 1; snmpd -C -c /lab/conf/snmpd-r1-v3.conf -p /run/snmpd-r1.pid -Lf /var/log/snmpd-r1.log'
    sleep 2; echo "r1: SNMP is now v3 only (user monitor, authPriv)" ;;
  *) sed -n '2,6p' "$0" ;;
esac
