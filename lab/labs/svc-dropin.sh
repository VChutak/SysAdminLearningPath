# title: Change a packaged service with a drop-in
# machine: ubuntu
setup() {
  cat > /usr/lib/systemd/system/reporter.service <<'U'
[Unit]
Description=Report generator
[Service]
Environment=REPORT_MODE=basic
ExecStart=/bin/bash -c 'while true; do echo "mode=$REPORT_MODE"; sleep 10; done'
[Install]
WantedBy=multi-user.target
U
  rm -rf /etc/systemd/system/reporter.service.d; systemctl daemon-reload; systemctl enable reporter -q; systemctl restart reporter
  cp /usr/lib/systemd/system/reporter.service /var/lib/lab/reporter.orig 2>/dev/null || { mkdir -p /var/lib/lab; cp /usr/lib/systemd/system/reporter.service /var/lib/lab/reporter.orig; }
}
check() {
  t "the vendor file in /usr/lib is unchanged" cmp -s /usr/lib/systemd/system/reporter.service /var/lib/lab/reporter.orig
  t "a drop-in exists in /etc/systemd/system/reporter.service.d/" bash -c "ls /etc/systemd/system/reporter.service.d/*.conf >/dev/null 2>&1"
  t "the running service has REPORT_MODE=full" bash -c "tr '\\0' '\\n' < /proc/\$(systemctl show -P MainPID reporter)/environ | grep -qx REPORT_MODE=full"
  t "the service is limited to 100M of memory" bash -c "[ \"\$(systemctl show -P MemoryMax reporter)\" = 104857600 ]"
  t "it is still active" systemctl is-active -q reporter
}
