# title: Find out why a service will not start
# machine: ubuntu
setup() {
  mkdir -p /etc/inventory; rm -f /etc/inventory/inventory.conf
  cat > /usr/lib/systemd/system/inventory.service <<'U'
[Unit]
Description=Inventory agent
[Service]
ExecStart=/bin/bash -c 'test -r /etc/inventory/inventory.conf || { echo "cannot read /etc/inventory/inventory.conf" >&2; exit 78; }; exec sleep infinity'
[Install]
WantedBy=multi-user.target
U
  systemctl daemon-reload; systemctl enable -q inventory; systemctl restart inventory 2>/dev/null; true
}
check() {
  t "/root/answers/inventory.txt holds the exit code the service failed with" bash -c "[ \"\$(tr -d ' \\n' < /root/answers/inventory.txt 2>/dev/null)\" = 78 ]"
  t "the missing file /etc/inventory/inventory.conf now exists" test -r /etc/inventory/inventory.conf
  t "inventory.service is active" systemctl is-active -q inventory
  t "it is not left in a failed state" bash -c "! systemctl is-failed -q inventory"
}
