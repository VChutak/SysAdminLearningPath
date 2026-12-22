#!/usr/bin/env bash
# up.sh: download the tools, build and start web01 from scratch, wait until systemd,
# osquery and the EDR sensor are running, and save a known-good baseline snapshot.
set -euo pipefail
cd "$(dirname "$0")"
./get-tools.sh
docker compose --profile attacker down -v >/dev/null 2>&1 || true
docker compose up -d --build web01
for i in $(seq 60); do
  s=$(docker exec web01 systemctl is-system-running 2>/dev/null || true)
  [ "$s" = running ] && break
  sleep 2
done
docker exec web01 systemctl is-active osqueryd edr-sensor nginx ssh cron | paste -sd' '
sleep 5
./snapshot.sh baseline
