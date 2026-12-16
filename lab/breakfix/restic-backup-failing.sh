# title: The backups stopped nine days ago
# machine: ubuntu
# hint: The timer is fine: systemctl list-timers shows it firing. What does the service it starts say? systemctl status nightly-backup, journalctl -u nightly-backup.
# hint: Which user does the service run as (User= in systemctl cat nightly-backup)? Try what it does as that user: sudo -u backup restic -r /backups/repo --password-file /etc/restic/password snapshots.
# hint: The backup user cannot read /etc/restic/password (root, mode 600). Give that user read access to the password file only (chown or a group, still not world-readable), or run the service as root. Then systemctl start nightly-backup and list the snapshots.
do_break() {
  systemctl disable -q --now nightly-backup.timer 2>/dev/null; systemctl stop nightly-backup 2>/dev/null
  rm -rf /backups/repo /etc/restic /srv/shop
  id backup >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin backup
  mkdir -p /etc/restic /srv/shop /backups/repo; echo "order 1" > /srv/shop/orders.csv; chmod -R a+rX /srv/shop
  (umask 077; openssl rand -base64 24 > /etc/restic/password)
  restic -q -r /backups/repo --password-file /etc/restic/password init >/dev/null
  restic -q -r /backups/repo --password-file /etc/restic/password backup /srv/shop --time "$(date -d '9 days ago' '+%F %T')" >/dev/null
  chown -R backup: /backups/repo
  # a "least privilege" change made nine days ago: run the backup as the backup user
  printf '[Unit]\nDescription=Nightly restic backup of /srv/shop\n\n[Service]\nType=oneshot\nUser=backup\nExecStart=/usr/bin/restic -r /backups/repo --password-file /etc/restic/password backup /srv/shop\n' > /etc/systemd/system/nightly-backup.service
  printf '[Unit]\nDescription=Nightly backup\n\n[Timer]\nOnCalendar=*-*-* 02:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/nightly-backup.timer
  systemctl daemon-reload; systemctl enable -q --now nightly-backup.timer
  systemctl start nightly-backup 2>/dev/null; true
}
verify() {
  local r=(restic -q -r /backups/repo --password-file /etc/restic/password)
  t "the timer is still enabled" systemctl is-enabled -q nightly-backup.timer
  t "starting nightly-backup.service succeeds" bash -c "systemctl start nightly-backup && [ \"\$(systemctl show -P Result nightly-backup)\" = success ]"
  t "there is a snapshot from today" bash -c "${r[*]} snapshots --json | jq -e --arg d \"\$(date +%F)\" 'any(.[]; .time[:10] == \$d)' >/dev/null"
  t "the password file is still not world-readable" bash -c "[ \$(( 0\$(stat -c %a /etc/restic/password) & 7 )) -eq 0 ]"
}
