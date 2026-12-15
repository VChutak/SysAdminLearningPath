# title: A backup script with options
# machine: ubuntu
setup() {
  rm -f /usr/local/bin/backup-dir; rm -rf /srv/lab-src /srv/lab-bak
  mkdir -p /srv/lab-src/conf /srv/lab-bak; echo one > /srv/lab-src/a.txt; echo two > /srv/lab-src/conf/b.conf
}
check() {
  local s=/usr/local/bin/backup-dir a; a=/srv/lab-bak/lab-src-$(date +%F).tar.gz
  rm -f /srv/lab-bak/*
  t "$s is executable" test -x "$s"
  t "-n (dry run) creates nothing, but says what it would do" bash -c "out=\$($s -n -s /srv/lab-src -d /srv/lab-bak) && [ -n \"\$out\" ] && [ -z \"\$(ls /srv/lab-bak)\" ]"
  t "-s /srv/lab-src -d /srv/lab-bak creates $a" bash -c "$s -s /srv/lab-src -d /srv/lab-bak && [ -s $a ]"
  t "the archive holds the files under lab-src/" bash -c "tar -tzf $a | grep -qx 'lab-src/conf/b.conf'"
  t "options work in any order (-d first)" bash -c "rm -f $a; $s -d /srv/lab-bak -s /srv/lab-src && [ -s $a ]"
  t "without -s or -d: usage on stderr, exit 2" bash -c "$s -s /srv/lab-src >/dev/null 2>/tmp/lab-e; [ \$? -eq 2 ] && grep -qi usage /tmp/lab-e"
  t "an unknown option: exit 2" bash -c "$s -x >/dev/null 2>&1; [ \$? -eq 2 ]"
  t "a source that is not a directory: error, exit 1" bash -c "$s -s /no/such/dir -d /srv/lab-bak >/dev/null 2>&1; [ \$? -eq 1 ]"
}
