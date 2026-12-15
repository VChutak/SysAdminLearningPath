# title: Ban SSH brute-forcers with fail2ban
# machine: ubuntu
setup() {
  systemctl stop fail2ban 2>/dev/null; systemctl disable -q fail2ban 2>/dev/null
  rm -f /etc/fail2ban/jail.local /etc/fail2ban/jail.d/lab*.conf /var/lib/fail2ban/fail2ban.sqlite3
  ip netns del attacker 2>/dev/null
  ip netns add attacker; ip link add vatk type veth peer name eth0 netns attacker
  ip addr add 10.60.0.1/24 dev vatk; ip link set vatk up
  ip -n attacker addr add 10.60.0.2/24 dev eth0; ip -n attacker link set eth0 up; ip -n attacker link set lo up
  systemctl enable -q --now ssh.socket 2>/dev/null || systemctl enable -q --now ssh
  echo "An attacker can reach this machine's sshd from 10.60.0.2 (ip netns exec attacker ...)."
}
check() {
  t "jail.conf is untouched (your settings are in jail.local or jail.d/)" bash -c "dpkg --verify fail2ban 2>/dev/null | grep -q 'jail.conf\$' && exit 1 || exit 0"
  t "fail2ban is running and enabled" bash -c "systemctl is-active -q fail2ban && systemctl is-enabled -q fail2ban"
  t "the sshd jail is active" bash -c "fail2ban-client status sshd"
  t "it bans after 3 failures (maxretry = 3)" bash -c "[ \"\$(fail2ban-client get sshd maxretry)\" = 3 ]"
  t "failures count within 10 minutes (findtime = 600)" bash -c "[ \"\$(fail2ban-client get sshd findtime)\" = 600 ]"
  t "a ban lasts 1 hour (bantime = 3600)" bash -c "[ \"\$(fail2ban-client get sshd bantime)\" = 3600 ]"
  fail2ban-client set sshd unbanip 10.60.0.2 >/dev/null 2>&1
  local i; for i in 1 2 3 4; do ip netns exec attacker ssh -o BatchMode=yes -o StrictHostKeyChecking=no -o ConnectTimeout=3 "hacker$i@10.60.0.1" true >/dev/null 2>&1; done
  t "4 failed logins from 10.60.0.2 get it banned" bash -c "for _ in \$(seq 1 15); do fail2ban-client status sshd | grep -q '10.60.0.2' && exit 0; sleep 1; done; exit 1"
  t "and the ban really blocks it (port 22 unreachable from 10.60.0.2)" bash -c "! ip netns exec attacker timeout 3 bash -c 'exec 3<>/dev/tcp/10.60.0.1/22'"
  fail2ban-client set sshd unbanip 10.60.0.2 >/dev/null 2>&1
}
