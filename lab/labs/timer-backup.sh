# title: Schedule a job with a systemd timer
# machine: ubuntu
setup() {
  systemctl disable --now etc-backup.timer 2>/dev/null; rm -f /etc/systemd/system/etc-backup.*; systemctl daemon-reload
  rm -rf /var/backups/etc; mkdir -p /var/backups/etc
}
check() {
  t "etc-backup.service exists and is Type=oneshot" bash -c "[ \"\$(systemctl show -P Type etc-backup.service)\" = oneshot ]"
  t "etc-backup.timer is enabled and active" bash -c "systemctl is-enabled -q etc-backup.timer && systemctl is-active -q etc-backup.timer"
  t "the timer fires daily at 02:30" bash -c "systemctl show -P TimersCalendar etc-backup.timer | grep -q '02:30:00'"
  t "missed runs are caught up (Persistent=true)" bash -c "[ \"\$(systemctl show -P Persistent etc-backup.timer)\" = yes ]"
  t "running the service once creates a .tar.gz in /var/backups/etc" bash -c "systemctl start etc-backup.service && ls /var/backups/etc/*.tar.gz >/dev/null 2>&1"
}
