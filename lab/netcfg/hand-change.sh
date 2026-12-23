#!/usr/bin/env bash
# hand-change.sh 1|2|3: someone changes a router by hand, the way drift really
# happens. Find out what changed with drift.sh and backup.sh, then decide: put
# the device back (reset.sh, or push the intended config), or update intended/.
cd "$(dirname "$0")"; . ./lib.sh
case ${1:-} in
  1) # Friday evening, testing a "backup path": raises r1's OSPF cost, forgets it
     cli r1 'configure terminal' 'interface eth-r2' 'ip ospf cost 200' 'end' 'write memory' >/dev/null 2>&1
     echo "change made on r1 (by hand, saved)" ;;
  2) # A "quick fix" during an outage: a static route on r2 that is still there months later
     cli r2 'configure terminal' 'ip route 192.168.10.0/24 10.40.12.1' 'end' >/dev/null 2>&1
     echo "change made on r2 (by hand, not saved)" ;;
  3) # A colleague "tidies up" and removes the passive setting on the LAN interface
     cli r1 'configure terminal' 'interface eth-lan' 'no ip ospf passive' 'end' 'write memory' >/dev/null 2>&1
     echo "change made on r1 (by hand, saved)" ;;
  *) echo "usage: hand-change.sh 1|2|3"; exit 1 ;;
esac
