# title: Enable Cockpit on its own port, and lock it down
# machine: ubuntu
setup() {
  systemctl disable -q --now cockpit.socket 2>/dev/null; systemctl stop cockpit 2>/dev/null
  rm -rf /etc/systemd/system/cockpit.socket.d /root/answers/cockpit.txt; rm -f /etc/cockpit/cockpit.conf; systemctl daemon-reload
  echo 'root:labroot' | chpasswd
  # someone "fixed" a login problem by letting root in
  printf '# List of users which are not allowed to login to Cockpit\n' > /etc/cockpit/disallowed-users
  echo "Note: Prometheus (another lab) owns port 9090, Cockpit's default. Put Cockpit on 9091."
}
check() {
  # shellcheck disable=SC2329  # called through t below
  code() { curl -sk -o /dev/null -w '%{http_code}' --max-time 10 -u "$1" "https://localhost:9091/cockpit/login"; }
  t "cockpit.socket is enabled and listening on port 9091" bash -c "systemctl is-enabled -q cockpit.socket && systemctl is-active -q cockpit.socket && ss -ltnH 'sport = :9091' | grep -q ."
  t "the port is changed with a drop-in, not by editing the packaged unit" bash -c "ls /etc/systemd/system/cockpit.socket.d/*.conf >/dev/null 2>&1 && [ ! -e /etc/systemd/system/cockpit.socket ] && l=\$(systemctl show -P Listen cockpit.socket) && grep -q ':9091 ' <<<\"\$l\" && ! grep -q ':9090 ' <<<\"\$l\""
  t "student can log in over HTTPS" bash -c "$(declare -f code); [ \"\$(code student:student)\" = 200 ]"
  t "root is refused by Cockpit even with its right password (disallowed-users)" bash -c "$(declare -f code); grep -qx root /etc/cockpit/disallowed-users && [ \"\$(code root:labroot)\" = 403 ]"
  t "idle sessions end after 15 minutes (IdleTimeout=15 under [Session])" bash -c "awk '/^\[/{s=\$0} s==\"[Session]\" && /^ *IdleTimeout *= *15 *$/{f=1} END{exit !f}' /etc/cockpit/cockpit.conf"
  t "/root/answers/cockpit.txt names the commands behind Services, Logs and Storage" bash -c "f=/root/answers/cockpit.txt; grep -q systemctl \$f && grep -q journalctl \$f && grep -qE 'lsblk|df|lvs|findmnt|mount' \$f"
}
