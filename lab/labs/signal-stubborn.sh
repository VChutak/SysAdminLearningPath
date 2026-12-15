# title: A process that ignores SIGTERM
# machine: ubuntu
setup() {
  pkill -f 'stuck-export' 2>/dev/null; sleep 0.5
  printf '#!/bin/bash\ntrap "" TERM\nwhile true; do sleep 1; done\n' > /usr/local/bin/stuck-exporter
  printf '#!/bin/bash\nwhile true; do sleep 1; done\n' > /usr/local/bin/stuck-exporter-v2
  chmod 755 /usr/local/bin/stuck-exporter /usr/local/bin/stuck-exporter-v2
  (setsid /usr/local/bin/stuck-exporter >/dev/null 2>&1 &)
  (setsid /usr/local/bin/stuck-exporter-v2 >/dev/null 2>&1 &)
}
check() {
  t "stuck-exporter is gone" bash -c "! pgrep -f '/usr/local/bin/stuck-exporter\$' >/dev/null"
  t "stuck-exporter-v2 is still running (it was not the problem)" pgrep -f '/usr/local/bin/stuck-exporter-v2'
}
