# title: Write and validate an AppArmor profile
# machine: ubuntu
setup() {
  rm -f /etc/apparmor.d/usr.local.bin.reportgen /etc/apparmor.d/local/usr.local.bin.reportgen
  mkdir -p /srv/reports /var/lib/reportgen; echo "q3,100" > /srv/reports/q3.txt
  printf '#!/bin/bash\n# Summarises the reports into /var/lib/reportgen/summary.txt\ncat /srv/reports/*.txt > /var/lib/reportgen/summary.txt\n' > /usr/local/bin/reportgen
  chmod 755 /usr/local/bin/reportgen
  echo "Profile /usr/local/bin/reportgen in /etc/apparmor.d/usr.local.bin.reportgen"
}
check() {
  local p=/etc/apparmor.d/usr.local.bin.reportgen
  t "the profile file exists" test -s "$p"
  t "apparmor_parser accepts it (apparmor_parser -Q -T)" apparmor_parser -Q -T "$p"
  t "it attaches to /usr/local/bin/reportgen" bash -c "grep -qE '^\s*(profile\s+\S+\s+)?/usr/local/bin/reportgen\s.*\{' $p"
  t "it includes abstractions/base and abstractions/bash" bash -c "grep -qE 'include\s+<abstractions/base>' $p && grep -qE 'include\s+<abstractions/bash>' $p"
  t "it may read /srv/reports/ and write /var/lib/reportgen/" bash -c "grep -qE '^\s*/srv/reports/\S*\s+r' $p && grep -qE '^\s*/var/lib/reportgen/\S*\s+[a-z]*w' $p"
  t "it explicitly denies /etc/shadow" bash -c "grep -qE '^\s*(audit\s+)?deny\s+/etc/shadow' $p"
  t "it does not grant everything (no /** rw-style rule)" bash -c "! grep -qE '^\s*/\*\*\s+[a-z]*w' $p"
  t "it has a hook for local changes (include if exists <local/...>)" bash -c "grep -qE 'include if exists <local/usr.local.bin.reportgen>' $p"
}
