#!/usr/bin/env bash
# n.sh DEVICE COMMAND...: run a command on one device of the lab.
#   ./n.sh r1 nft list ruleset      ./n.sh h1 ping -c2 10.20.20.10      ./n.sh sw bridge link
d=$1; shift
if [ "$d" = sw ]; then exec docker exec -i netsec "$@"; fi
exec docker exec -i netsec ip netns exec "$d" "$@"
