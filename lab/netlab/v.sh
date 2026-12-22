#!/usr/bin/env bash
# v.sh ROUTER 'command' ['command'...]: run FRRouting CLI commands on a router.
# Example: ./v.sh r2 'show ip route ospf'
r=$1; shift
args=(); for c in "$@"; do args+=(-c "$c"); done
docker compose -f "$(dirname "$0")/compose.yaml" exec -T "$r" vtysh "${args[@]}"
