#!/usr/bin/env bash
# harden.sh: fix what privesc-audit.sh found on web01, one change per finding, each
# printed as it is made. Run it from the host: ./harden.sh. Then run the audit again.
set -euo pipefail
docker exec -i web01 bash -s <<'IN'
set -euo pipefail
umask 022
say(){ printf 'fixed: %s\n' "$1"; }
# sudo: a fixed command line instead of programs that can start a shell; sudoedit for edits
echo 'alice ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx, sudoedit /etc/nginx/sites-available/default' > /etc/sudoers.d/alice
visudo -cq -f /etc/sudoers.d/alice && say "alice's sudo rule narrowed to a fixed restart and sudoedit"
gpasswd -d ubuntu sudo >/dev/null 2>&1 && say "default account ubuntu removed from the sudo group" || true
# leftovers with special rights
chmod u-s,g-s /usr/local/bin/find-helper && rm /usr/local/bin/find-helper && say "SUID find-helper removed"
setcap -r /usr/local/bin/backup-tar && rm /usr/local/bin/backup-tar && say "capability removed and backup-tar deleted"
# what root runs must be owned by root and writable only by root
chown root:root /opt/scripts/cleanup.sh /opt/report/run.sh && chmod 755 /opt/scripts/cleanup.sh /opt/report/run.sh && say "root-run scripts owned by root, mode 755"
chown root:root /etc/systemd/system/report.service && chmod 644 /etc/systemd/system/report.service && systemctl daemon-reload && say "report.service owned by root, mode 644"
# secret readable by the app only (here root; in production the service's own account)
chmod 600 /opt/app/.env && say "/opt/app/.env mode 600"
IN
