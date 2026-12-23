#!/usr/bin/env bash
# up.sh: start the office from scratch (files01, loghost, backup, proxy), wait for
# systemd on files01, create the backup repository and take two nightly backups.
set -euo pipefail
cd "$(dirname "$0")"
docker compose --profile attacker down -v >/dev/null 2>&1 || true
rm -rf logs evidence && mkdir -p logs/loghost logs/backup logs/proxy evidence && chmod 0777 logs/*
docker compose build -q files01
docker compose up -d files01 loghost backup proxy 2>&1 | grep -v "^ *\(Container\|Network\|Volume\)" || true
for i in $(seq 60); do
  s=$(docker exec files01 systemctl is-system-running 2>/dev/null || true)
  [ "$s" = running ] && break
  sleep 2
done
echo "files01: $(docker exec files01 systemctl is-active ssh cron rsyslog | paste -sd' ')"
R="env RESTIC_REPOSITORY=rest:http://backup:8000/files01 RESTIC_PASSWORD_FILE=/root/.restic-pass"
docker exec files01 $R restic init --quiet >/dev/null
docker exec files01 /usr/local/sbin/restic-backup
docker exec files01 sh -c 'echo "Notes from the weekly meeting." >> /srv/share/projects/erp-upgrade.md'
docker exec files01 /usr/local/sbin/restic-backup
docker exec files01 $R restic snapshots --compact | tail -4
