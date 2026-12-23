#!/usr/bin/env bash
# flows.sh: flow records of traffic the users LAN sent to r1, as the
# collector on the management network received them (NetFlow v9 from pmacctd).
#   ./flows.sh                 all flows, oldest first
#   ./flows.sh 'FILTER'        only flows matching an nfdump filter, e.g. 'dst port 80'
#   ./flows.sh talkers         sources ranked by number of flows
# r1 exports a flow 5 s after it ends; the collector writes a file each minute, so
# flows show up within about 70 s of the traffic.
cd "$(dirname "$0")"
fmt='fmt:%ts %pr %sap -> %dap %flg %pkt %byt'
case "${1:-}" in
  "")      ./n.sh mgmt nfdump -q -R /var/nfcap -O tstart -o "$fmt" ;;
  talkers) ./n.sh mgmt nfdump -R /var/nfcap -s srcip/flows -n 5 | sed '/^$/,$d' ;;
  *)       ./n.sh mgmt nfdump -q -R /var/nfcap -O tstart -o "$fmt" "$1" ;;
esac
