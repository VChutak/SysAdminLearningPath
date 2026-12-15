# title: Know where each log lives
# machine: ubuntu
setup() { mkdir -p /root/answers; rm -f /root/answers/logs.txt; }
check() {
  local auth pkg sys
  if is_distro rhel; then auth=/var/log/secure; pkg=/var/log/dnf.log; sys=/var/log/messages
  else auth=/var/log/auth.log; pkg=/var/log/apt/history.log; sys=/var/log/syslog; fi
  t "line 1: the file with logins, sudo and SSH on this distribution" bash -c "[ \"\$(sed -n 1p /root/answers/logs.txt)\" = $auth ]"
  t "line 2: the general system log file" bash -c "[ \"\$(sed -n 2p /root/answers/logs.txt)\" = $sys ]"
  t "line 3: the package manager's history of installs" bash -c "[ \"\$(sed -n 3p /root/answers/logs.txt)\" = $pkg ]"
  t "line 4: the directory that holds the persistent journal" bash -c "[ \"\$(sed -n 4p /root/answers/logs.txt | sed 's:/*\$::')\" = /var/log/journal ]"
}
