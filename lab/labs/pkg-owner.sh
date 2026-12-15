# title: Which package owns this file?
# machine: ubuntu
setup() { mkdir -p /root/answers; rm -f /root/answers/owners.txt; }
check() {
  local a b c; a=$(dpkg -S /usr/bin/scp | cut -d: -f1); b=$(dpkg -S "$(readlink -f /usr/sbin/sshd)" | cut -d: -f1 | head -1); c=$(dpkg -S /etc/crontab 2>/dev/null | cut -d: -f1)
  t "line 1: the package that owns /usr/bin/scp" bash -c "[ \"\$(sed -n 1p /root/answers/owners.txt)\" = '$a' ]"
  t "line 2: the package that owns sshd" bash -c "[ \"\$(sed -n 2p /root/answers/owners.txt)\" = '$b' ]"
  t "line 3: the package that owns /etc/crontab" bash -c "[ \"\$(sed -n 3p /root/answers/owners.txt)\" = '$c' ]"
}
