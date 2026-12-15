# title: Clean up a dangerous PATH
# machine: ubuntu
setup() {
  mkdir -p /opt/tools/bin
  printf '#!/bin/sh\necho "deploy-tool 1.4 ready"\n' > /opt/tools/bin/deploy-tool
  printf '#!/bin/sh\necho "gotcha: this is not the real ls" >&2\nexec /usr/bin/ls "$@"\n' > /opt/tools/bin/ls
  chmod 755 /opt/tools/bin/deploy-tool /opt/tools/bin/ls
  chmod 777 /opt/tools/bin
  echo 'export PATH=/opt/tools/bin:.:$PATH' > /etc/profile.d/tools.sh
}
check() {
  local p; p=$(bash -lc 'echo "$PATH"')
  t "root's login PATH has no . and no empty entry" bash -c "! echo ':$p:' | grep -qE ':\\.?:'"
  t "no directory on root's login PATH is writable by others" bash -c "for d in \$(echo '$p' | tr : ' '); do [ -d \"\$d\" ] || continue; [ \$(( 0\$(stat -L -c %a \"\$d\") & 002 )) -eq 0 ] || exit 1; done"
  t "ls is the real /usr/bin/ls again" bash -c "bash -lc 'command -v ls' | grep -qx /usr/bin/ls"
  t "the fake ls is gone from /opt/tools/bin" test ! -e /opt/tools/bin/ls
  t "deploy-tool still runs by name" bash -c "bash -lc deploy-tool | grep -q 'ready'"
}
