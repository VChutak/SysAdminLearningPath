#!/usr/bin/env bash
# snapshot.sh NAME: save web01's persistence inventory (units, cron, keys, accounts,
# SUID files, listening ports, login scripts) to out/NAME.json. Take one while the
# machine is known to be clean; compare later with diff.py.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
q() { docker exec web01 osqueryi --json "$1" 2>/dev/null; }
{
  echo '{'
  echo '"systemd_units":'; q "SELECT id, fragment_path, unit_file_state FROM systemd_units WHERE id LIKE '%.service' OR id LIKE '%.timer';"; echo ','
  echo '"crontab":'; q "SELECT path, minute, hour, event, command FROM crontab;"; echo ','
  echo '"authorized_keys":'; q "SELECT u.username, k.key_file, k.key FROM users u CROSS JOIN authorized_keys k USING (uid);"; echo ','
  echo '"users":'; q "SELECT username, uid, gid, shell FROM users;"; echo ','
  echo '"suid_sgid_files":'; q "$(grep -v '^--' hunts/08-suid-outside-system.sql | sed 's/, datetime(mtime, .unixepoch.) AS mtime//')"; echo ','
  echo '"suid_bin":'; q "SELECT path, permissions FROM suid_bin;"; echo ','
  echo '"listening_ports":'; q "SELECT p.name, l.port, l.protocol FROM listening_ports l JOIN processes p USING (pid) WHERE l.port != 0;"; echo ','
  echo '"startup_files":'; q "SELECT path, md5 FROM hash WHERE path IN (SELECT path FROM file WHERE directory IN ('/etc/profile.d') OR path IN ('/etc/profile', '/etc/bash.bashrc', '/etc/ld.so.preload', '/root/.bashrc'));"
  echo '}'
} > "out/$1.json"
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(sys.argv[1] + ': ' + ', '.join(f'{len(v)} {k}' for k, v in d.items()))" "out/$1.json"
