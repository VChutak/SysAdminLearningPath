#!/usr/bin/env bash
# restore.sh: recover /srv/share from the append-only backup server after the incident.
# The attacker had root on files01 and the repository password, and still could not
# delete the snapshots: the backup server refuses DELETE and overwrite (append-only),
# so every DELETE in logs/backup/access.log came back 403. We restore to a staging
# directory first, check it, then put it back.
set -euo pipefail
cd "$(dirname "$0")"
R="env RESTIC_REPOSITORY=rest:http://backup:8000/files01 RESTIC_PASSWORD_FILE=/root/.restic-pass"
echo "== the attacker's deletion attempts, as the backup server saw them =="
grep '"DELETE' logs/backup/access.log | grep ' 403 ' | awk '{print $6, $7, $9}' | sort | uniq -c
echo
docker exec files01 $R restic unlock --remove-all >/dev/null 2>&1 || true
echo "== snapshots still on the server =="
docker exec files01 $R restic snapshots --compact
SNAP=${1:-latest}
echo
echo "== integrity check =="
docker exec files01 $R restic check --read-data 2>&1 | tail -3
echo
echo "== restore snapshot '$SNAP' to a staging area and compare =="
docker exec files01 sh -c "rm -rf /tmp/restore && $R restic restore $SNAP --target /tmp/restore"
echo "files recovered: $(docker exec files01 sh -c 'find /tmp/restore/srv/share -type f | wc -l')"
docker exec files01 sh -c 'find /tmp/restore/srv/share -type f | sort | sed "s#/tmp/restore##" | head'
echo
echo "To put it back, after you have preserved evidence and cleaned the host:"
echo "  docker exec files01 sh -c 'rm -rf /srv/share && cp -a /tmp/restore/srv/share /srv/share && chown -R alice:alice /srv/share'"
