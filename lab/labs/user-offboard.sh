# title: Offboard a user without losing their work
# machine: ubuntu
setup() {
  for u in leaver manager; do id $u >/dev/null 2>&1 || useradd -m -s /bin/bash $u; done
  usermod -U leaver 2>/dev/null; chage -E -1 leaver; echo 'leaver:Leaver1!' | chpasswd
  mkdir -p /srv/projects/q4; echo plan > /srv/projects/q4/plan.txt; echo budget > /srv/projects/budget.xlsx
  chown -R leaver:leaver /srv/projects
  echo '*/5 * * * * /usr/bin/true' | crontab -u leaver -
  pkill -u leaver 2>/dev/null; (setsid runuser -u leaver -- sleep 100000 >/dev/null 2>&1 &)
}
check() {
  t "leaver's password is locked" bash -c "[ \"\$(passwd -S leaver | awk '{print \$2}')\" = L ]"
  t "the account is expired (no login by any method, keys included)" bash -c "e=\$(getent shadow leaver | cut -d: -f8); [ -n \"\$e\" ] && [ \"\$e\" -le \$(( \$(date +%s) / 86400 )) ]"
  t "no processes of leaver are running" bash -c "! pgrep -u leaver >/dev/null"
  t "leaver's crontab is removed" bash -c "! crontab -l -u leaver 2>/dev/null | grep -q ."
  t "everything in /srv/projects now belongs to manager" bash -c "[ -z \"\$(find /srv/projects ! -user manager)\" ]"
  t "the account and its home are kept (for now)" bash -c "id leaver && [ -d /home/leaver ]"
}
