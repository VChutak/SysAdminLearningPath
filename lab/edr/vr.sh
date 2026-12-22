#!/usr/bin/env bash
# vr.sh: run Velociraptor on web01 without a server.
#   ./vr.sh vql/FILE.vql            run a VQL query file (comment lines starting -- are dropped)
#   ./vr.sh Linux.Users.RootUsers   collect a built-in artifact
#   ./vr.sh list                    list the built-in Linux artifacts
set -euo pipefail
cd "$(dirname "$0")"
case "${1:?usage: vr.sh FILE.vql | ARTIFACT | list}" in
  list) docker exec web01 velociraptor artifacts list 2>/dev/null | grep '^Linux\.' ;;
  *.vql) docker cp "$1" web01:/root/query.vql >/dev/null
         docker exec web01 sh -c 'velociraptor query --format csv "$(grep -v "^--" /root/query.vql)"; rm -f /root/query.vql' ;;
  *) docker exec web01 velociraptor artifacts collect "$1" --format csv ;;
esac
