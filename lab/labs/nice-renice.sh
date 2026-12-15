# title: Lower the priority of a running job
# machine: ubuntu
setup() {
  id render >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin render
  pkill -u render -f batch-render 2>/dev/null; sleep 0.5
  printf '#!/bin/bash\nwhile :; do :; done\n' > /usr/local/bin/batch-render; chmod 755 /usr/local/bin/batch-render
  (setsid runuser -u render -- /usr/local/bin/batch-render >/dev/null 2>&1 &)
  sleep 0.5; pgrep -u render -f batch-render | head -n1 > "$LAB_STATE/render.pid"
  printf '[Unit]\nDescription=Nightly backup\n\n[Service]\nType=oneshot\nExecStart=/bin/true\n' > /usr/lib/systemd/system/nightly-backup.service
  rm -rf /etc/systemd/system/nightly-backup.service.d; systemctl daemon-reload
}
check() {
  local pid; pid=$(cat "$LAB_STATE/render.pid")
  t "batch-render still runs with the same PID (not restarted)" bash -c "ps -p $pid -o comm= | grep -q batch-render"
  t "its nice value is 15" bash -c "[ \$(ps -o ni= -p $pid | tr -d ' ') -eq 15 ]"
  t "nightly-backup.service gets Nice=10 from a drop-in" bash -c "[ \"\$(systemctl show nightly-backup -p Nice --value)\" = 10 ] && ls /etc/systemd/system/nightly-backup.service.d/*.conf"
}
