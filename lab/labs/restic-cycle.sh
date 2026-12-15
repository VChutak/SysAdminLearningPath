# title: A restic backup that runs itself, and a restore that proves it
# machine: ubuntu
setup() {
  systemctl disable -q --now app-backup.timer 2>/dev/null; systemctl stop app-backup.service 2>/dev/null
  rm -f /etc/systemd/system/app-backup.* /usr/local/sbin/app-backup; systemctl daemon-reload
  rm -rf /srv/app /backups/restic /etc/restic /restore
  mkdir -p /srv/app/config /srv/app/uploads /srv/app/cache /backups
  echo "db_host=10.0.0.5" > /srv/app/config/app.conf; chmod 640 /srv/app/config/app.conf
  echo "contract signed 2026-12-01" > /srv/app/uploads/contract.pdf
  dd if=/dev/urandom of=/srv/app/uploads/photo1.jpg bs=1k count=500 status=none
  for n in 1 2 3; do head -c 200000 /dev/urandom > /srv/app/cache/session$n.tmp; done
}
check() {
  local r=(restic -q -r /backups/restic --password-file /etc/restic/password)
  t "the repository /backups/restic opens with /etc/restic/password" "${r[@]}" cat config
  t "the password file is readable by root only" bash -c "[ \$(stat -c %a /etc/restic/password) = 600 ] && [ \$(stat -c %U /etc/restic/password) = root ]"
  t "the latest snapshot has the uploads but no *.tmp cache files" bash -c "l=\$(${r[*]} ls latest); grep -qx /srv/app/uploads/contract.pdf <<<\"\$l\" && ! grep -q '\.tmp$' <<<\"\$l\""
  t "app-backup.timer is enabled and active, and runs daily" bash -c "systemctl is-enabled -q app-backup.timer && systemctl is-active -q app-backup.timer && systemctl cat app-backup.timer | grep -qiE '^OnCalendar=.*(daily|\*-\*-\*)'"
  t "starting app-backup.service makes a new snapshot (it needs no shell variables)" bash -c "b=\$(${r[*]} snapshots --json latest | jq -r '.[0].id'); systemctl start app-backup.service && [ \"\$(systemctl show -P Result app-backup.service)\" = success ] && a=\$(${r[*]} snapshots --json latest | jq -r '.[0].id') && [ -n \"\$a\" ] && [ \"\$a\" != \"\$b\" ]"
  t "the backup applies the retention policy (forget --keep-daily 7 --prune)" bash -c "u=\$(systemctl cat app-backup.service); { echo \"\$u\"; for f in \$(grep -oE '/[^ ;\"]+' <<<\"\$u\"); do [ -f \"\$f\" ] && [ \"\$(head -c2 \"\$f\")\" = '#!' ] && cat \"\$f\"; done; } | grep forget | grep -E 'keep-daily[ =]7' | grep -q -- --prune"
  t "the latest snapshot was restored to /restore: /restore/srv/app matches /srv/app (without *.tmp)" bash -c "diff -r -x '*.tmp' /srv/app /restore/srv/app >/dev/null && ! find /restore/srv/app -name '*.tmp' | grep -q ."
  t "restic check finds no errors" "${r[@]}" check
}
