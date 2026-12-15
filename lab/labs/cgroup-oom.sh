# title: A service the memory cgroup keeps killing
# machine: ubuntu
setup() {
  mkdir -p /root/answers /opt/thumbnailer; rm -f /root/answers/cgroup.txt
  local lim=$(( (RANDOM % 6 + 4) * 10 ))
  echo "$lim" > "$LAB_STATE/cgroup-oom"
  cat > /opt/thumbnailer/thumb.py <<'P'
import time
cache = []
for _ in range(150):                     # builds a 150 MiB cache, then serves from it
    cache.append(bytearray(1024 * 1024)); cache[-1][::4096] = b"x" * 256
    time.sleep(0.02)
while True: time.sleep(60)
P
  printf '[Unit]\nDescription=Thumbnail service\n\n[Service]\nExecStart=/usr/bin/python3 /opt/thumbnailer/thumb.py\nMemoryMax=%sM\nRestart=always\nRestartSec=3\n\n[Install]\nWantedBy=multi-user.target\n' "$lim" > /usr/lib/systemd/system/thumbnailer.service
  rm -rf /etc/systemd/system/thumbnailer.service.d; systemctl daemon-reload; systemctl enable -q thumbnailer; systemctl restart thumbnailer
  echo "thumbnailer keeps restarting. Find out why."
}
check() {
  local f=/root/answers/cgroup.txt lim; lim=$(cat "$LAB_STATE/cgroup-oom")
  t "line 1: the service's cgroup (as in /proc/PID/cgroup or systemctl status)" bash -c "sed -n 1p $f | tr -d ' ' | grep -qE '^([0-9]+:[a-z_,=]*:)?(/[^ ]*)?/system\.slice/thumbnailer\.service\$'"
  t "line 2: the memory limit it had, in MiB" bash -c "[ \"\$(sed -n 2p $f | tr -dc 0-9)\" = $lim ]"
  t "line 3: what killed it: oom-kill" bash -c "sed -n 3p $f | grep -qiE '^\s*oom[- ]?kill(ed)?\s*\$'"
  t "the limit is now 256M, in a drop-in" bash -c "[ \"\$(systemctl show -P MemoryMax thumbnailer)\" = \$((256*1024*1024)) ] && grep -qs MemoryMax /etc/systemd/system/thumbnailer.service.d/*.conf"
  t "thumbnailer has stayed up for at least 10 seconds" bash -c "systemctl is-active -q thumbnailer && [ \$(ps -o etimes= -p \$(systemctl show -P MainPID thumbnailer)) -ge 10 ]"
}
