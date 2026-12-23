#!/usr/bin/env bash
# acl.sh v1|v2|off|show: load an access list on r1, remove it, or show it with counters.
cd "$(dirname "$0")"
case "${1:-show}" in
  v1|v2) ./n.sh r1 nft -f "/lab/conf/acl-$1.nft" && echo "r1: acl-$1 loaded" ;;
  off)   ./n.sh r1 nft flush ruleset && echo "r1: no access list" ;;
  show)  ./n.sh r1 nft list ruleset | sed -n '/chain/,/}/p' | sed 's/^\t*//; s/ comment "/  # /; s/"$//' ;;
esac
