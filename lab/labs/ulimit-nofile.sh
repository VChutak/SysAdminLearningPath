# title: Raise the open-files limit for a user and a service
# machine: ubuntu
setup() {
  id appsvc >/dev/null 2>&1 || useradd -m -s /bin/bash appsvc
  grep -ls appsvc /etc/security/limits.d/*.conf 2>/dev/null | xargs -r rm -f; sed -i '/^appsvc/d' /etc/security/limits.conf
  mkdir -p /opt/ingest
  cat > /opt/ingest/ingest.py <<'P'
import os, sys, time
files = []
try:
    for i in range(300): files.append(open("/dev/null"))
except OSError as e:
    sys.exit(f"ingest: cannot open input {len(files)}: {e}")
print(f"ingest: {len(files)} inputs open"); sys.stdout.flush()
while True: time.sleep(60)
P
  printf '[Unit]\nDescription=Ingest worker\n\n[Service]\nExecStart=/usr/bin/python3 /opt/ingest/ingest.py\nLimitNOFILE=128\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/ingest.service
  rm -rf /etc/systemd/system/ingest.service.d; systemctl daemon-reload; systemctl enable -q ingest; systemctl restart ingest; true
}
check() {
  t "appsvc gets a soft open-files limit of 4096 at login" bash -c "[ \"\$(su - appsvc -c 'ulimit -Sn')\" = 4096 ]"
  t "and a hard limit of 8192" bash -c "[ \"\$(su - appsvc -c 'ulimit -Hn')\" = 8192 ]"
  t "set in a file in /etc/security/limits.d/" bash -c "grep -lsE '^\s*appsvc\s' /etc/security/limits.d/*.conf | grep -q ."
  t "ingest is running (its limit was too low for its 300 inputs)" systemctl is-active -q ingest
  t "its limit is 4096, set in a drop-in, not in the unit in /usr/lib" bash -c "[ \"\$(systemctl show -P LimitNOFILESoft ingest)\" -ge 4096 ] && grep -qs LimitNOFILE /etc/systemd/system/ingest.service.d/*.conf && grep -q 'LimitNOFILE=128' /usr/lib/systemd/system/ingest.service"
  t "the running process has it" bash -c "awk '/^Max open files/{print \$4}' /proc/\$(systemctl show -P MainPID ingest)/limits | grep -qx '[0-9]*' && [ \$(awk '/^Max open files/{print \$4}' /proc/\$(systemctl show -P MainPID ingest)/limits) -ge 4096 ]"
}
