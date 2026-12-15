# title: Inspect files: hidden names, links and real types
# machine: ubuntu
setup() {
  rm -rf /srv/inspect; mkdir -p /srv/inspect /root/answers
  cd /srv/inspect || exit 1
  echo "token=1234" > .credentials
  echo "quarterly numbers" | gzip > report.txt
  echo hello > notes.md
  ln -s /etc/hostname current
  touch -d '2020-01-01 10:00' notes.md
}
check() {
  local f=/root/answers/inspect.txt
  t "/root/answers/inspect.txt exists" test -s "$f"
  t "line 1: the name of the hidden file in /srv/inspect" bash -c "sed -n 1p $f | grep -qx '.credentials'"
  t "line 2: the full path the link 'current' points to" bash -c "sed -n 2p $f | grep -qx '/etc/hostname'"
  t "line 3: what report.txt really is (one word, from file)" bash -c "sed -n 3p $f | grep -qix 'gzip'"
  t "line 4: the year notes.md was last modified" bash -c "sed -n 4p $f | grep -qx '2020'"
}
