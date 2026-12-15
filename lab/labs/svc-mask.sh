# title: Make sure a service can never start
# machine: ubuntu
setup() {
  cat > /usr/lib/systemd/system/legacy-agent.service <<'U'
[Unit]
Description=Legacy agent
[Service]
ExecStart=/usr/bin/sleep infinity
[Install]
WantedBy=multi-user.target
U
  systemctl unmask legacy-agent 2>/dev/null; systemctl daemon-reload; systemctl enable -q legacy-agent; systemctl restart legacy-agent
}
check() {
  t "legacy-agent is stopped" bash -c "! systemctl is-active -q legacy-agent"
  t "legacy-agent is masked" bash -c "[ \"\$(systemctl is-enabled legacy-agent 2>/dev/null)\" = masked ]"
  t "a manual start is refused" bash -c "! systemctl start legacy-agent 2>/dev/null"
}
