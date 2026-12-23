#!/usr/bin/env bash
# seed-weak.sh: runs inside web01 as root (from up.sh). Adds the kind of weak
# configuration that real servers collect over years of quick fixes, for
# privesc-audit.sh to find and harden.sh to remove. It only changes permissions and
# configuration; it adds no exploit and no attacker tooling.
set -euo pipefail
umask 022   # docker exec can start with umask 0000; be explicit
command -v getcap >/dev/null || { apt-get update -qq && apt-get install -y -qq libcap2-bin >/dev/null; }
id bob >/dev/null 2>&1 || useradd -m -s /bin/bash bob
getent group devs >/dev/null || groupadd devs
usermod -aG devs bob
# 1. "alice only needs to restart things and search logs": sudo rules that are too wide
echo 'alice ALL=(root) NOPASSWD: /usr/bin/find, /usr/bin/vim.tiny, /usr/bin/systemctl restart nginx' > /etc/sudoers.d/alice
chmod 440 /etc/sudoers.d/alice
# 2. a root cron job whose script anyone can edit
mkdir -p /opt/scripts
printf '#!/bin/sh\nfind /tmp -type f -mtime +7 -delete\n' > /opt/scripts/cleanup.sh
chmod 777 /opt/scripts/cleanup.sh
echo '*/10 * * * * root /opt/scripts/cleanup.sh' > /etc/cron.d/cleanup; chmod 644 /etc/cron.d/cleanup
# 3. a service unit the developers' group may edit, running a script bob owns
mkdir -p /opt/report
printf '#!/bin/sh\necho report done\n' > /opt/report/run.sh
chown bob:bob /opt/report/run.sh; chmod 755 /opt/report/run.sh
printf '[Unit]\nDescription=Nightly report\n[Service]\nType=oneshot\nExecStart=/opt/report/run.sh\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/report.service
chown root:devs /etc/systemd/system/report.service; chmod 664 /etc/systemd/system/report.service
systemctl daemon-reload; systemctl enable report.service >/dev/null 2>&1
# 4. a "helper" copy of find with the SUID bit, left over from a troubleshooting session
cp /usr/bin/find /usr/local/bin/find-helper; chmod 4755 /usr/local/bin/find-helper
# 5. a capability on a copy of tar so a backup user could read every file
cp /bin/tar /usr/local/bin/backup-tar; setcap cap_dac_read_search+ep /usr/local/bin/backup-tar
# 6. an application secret readable by every account
mkdir -p /opt/app
printf 'DB_HOST=db01\nDB_USER=shop\nDB_PASSWORD=Lab-Only-Pass-41\n' > /opt/app/.env
chmod 644 /opt/app/.env
echo "weak configuration added: six weak spots"
