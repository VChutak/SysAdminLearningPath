# title: Give one extra user read access with an ACL
# machine: ubuntu
setup() {
  id auditor >/dev/null 2>&1 || useradd -m -s /bin/bash auditor
  rm -rf /srv/reports; mkdir -p /srv/reports/2026
  echo "q1 numbers" > /srv/reports/2026/q1.txt
  chown -R root:root /srv/reports; chmod -R u=rwX,g=rX,o= /srv/reports
  setfacl -R -b /srv/reports
}
check() {
  local d=/srv/reports
  t "auditor can read the existing report" runuser -u auditor -- cat $d/2026/q1.txt
  t "auditor cannot write" bash -c "! runuser -u auditor -- sh -c 'echo x >> $d/2026/q1.txt'"
  t "a report created later is readable by auditor too (default ACL)" bash -c "echo new > $d/2026/q2.txt && runuser -u auditor -- cat $d/2026/q2.txt; r=\$?; rm -f $d/2026/q2.txt; exit \$r"
  t "the owner, group and other permissions were not loosened" bash -c "[ \"\$(stat -c %U:%G $d)\" = root:root ] && ! runuser -u student -- ls $d"
}
