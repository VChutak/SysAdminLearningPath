#!/usr/bin/env bash
# up.sh: start web01 from the S07 lab if it is not running, start the scanner, attach
# web01 to the purple lab network as 10.88.0.10, and add the weak configuration that
# the privilege-escalation audit is meant to find (seed-weak.sh).
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(docker inspect -f '{{.State.Running}}' web01 2>/dev/null)" != true ]; then (cd ../edr && ./up.sh); fi
docker compose up -d --build 2>&1 | grep -v "^ *\(Container\|Network\|Image\)" || true
docker network connect --ip 10.88.0.10 purple-lab web01 2>/dev/null || true
docker cp seed-weak.sh web01:/tmp/seed-weak.sh
docker exec web01 bash /tmp/seed-weak.sh
docker exec web01 rm /tmp/seed-weak.sh
mkdir -p out
echo "ready: scanner 10.88.0.5, web01 10.88.0.10"
