#!/usr/bin/env bash
# discover.sh: find every live host on 10.77.0.0/24 and the services they expose, from the
# scanner container, the way an unauthenticated network scan sees them. Writes
# out/discovery.xml (for reconcile.py) and prints nmap's normal output.
# Scope: the lab subnet only; 10.77.0.1 (the Docker host) and the scanner are excluded.
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T scanner nmap -sV -sC --script-args http.useragent=lab-scanner \
  -p- --min-rate 2000 --exclude 10.77.0.1,10.77.0.5 -oX /out/discovery.xml 10.77.0.0/24
