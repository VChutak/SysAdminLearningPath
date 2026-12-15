# title: A service helper with case and exit codes
# machine: ubuntu
setup() {
  rm -f /usr/local/bin/svcctl
  printf '[Unit]\nDescription=lab dummy\n\n[Service]\nExecStart=/bin/sleep infinity\n' > /usr/lib/systemd/system/labdummy.service
  systemctl daemon-reload; systemctl stop labdummy 2>/dev/null; true
}
check() {
  local s=/usr/local/bin/svcctl
  t "$s is executable" test -x "$s"
  t "svcctl start labdummy starts it (exit 0)" bash -c "$s start labdummy && systemctl is-active -q labdummy"
  t "svcctl status labdummy prints 'labdummy is running' and exits 0" bash -c "[ \"\$($s status labdummy)\" = 'labdummy is running' ]"
  t "svcctl stop labdummy stops it" bash -c "$s stop labdummy && ! systemctl is-active -q labdummy"
  t "status of a stopped unit prints 'labdummy is stopped' and exits 3" bash -c "out=\$($s status labdummy); rc=\$?; [ \"\$out\" = 'labdummy is stopped' ] && [ \$rc -eq 3 ]"
  t "svcctl restart labdummy works" bash -c "$s restart labdummy && systemctl is-active -q labdummy"
  t "an unknown action prints usage to stderr and exits 2" bash -c "out=\$($s explode labdummy 2>/dev/null); rc=\$?; [ \$rc -eq 2 ] && [ -z \"\$out\" ] && $s explode labdummy 2>&1 | grep -qi usage"
  t "a unit that does not exist exits 4" bash -c "$s status no-such-unit-here >/dev/null 2>&1; [ \$? -eq 4 ]"
  t "missing arguments exit 2" bash -c "$s >/dev/null 2>&1; [ \$? -eq 2 ]"
  systemctl stop labdummy 2>/dev/null
}
