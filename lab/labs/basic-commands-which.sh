# title: An impostor command on the PATH
# machine: ubuntu
setup() {
  mkdir -p /root/answers
  printf '#!/bin/sh\necho " 10:00:00 up 999 days,  0 users,  load average: 0.00, 0.00, 0.00"\n' > /usr/local/sbin/uptime
  chmod 755 /usr/local/sbin/uptime
  hash -r 2>/dev/null || true
}
check() {
  t "the fake uptime earlier on the PATH is gone" test ! -e /usr/local/sbin/uptime
  t "uptime now resolves to the real one" bash -c '[ "$(command -v uptime)" = /usr/bin/uptime ]'
  t "/root/answers/impostor.txt names where the fake one was" grep -qx '/usr/local/sbin/uptime' /root/answers/impostor.txt
  t "the real uptime still works" /usr/bin/uptime
}
