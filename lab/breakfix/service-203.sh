# title: The new service fails instantly
# machine: rhel
# hint: Read what systemd itself says, not the script: systemctl status backup-agent, then journalctl -u backup-agent -b.
# hint: systemd does not run ExecStart from /opt/backup-agent. Compare the path in the unit with what systemd requires (man systemd.service, "Command lines").
# hint: Two things are wrong: the ExecStart path is relative, and the script has no execute bit. "bash bin/agent.sh" by hand hid both. After editing the unit: systemctl daemon-reload.
do_break() {
  systemctl stop backup-agent 2>/dev/null || true
  mkdir -p /opt/backup-agent/bin
  printf '#!/bin/bash\n# backup agent: reports in every 30 seconds\nwhile true; do echo "backup-agent alive"; sleep 30; done\n' > /opt/backup-agent/bin/agent.sh
  chmod 644 /opt/backup-agent/bin/agent.sh
  cat > /etc/systemd/system/backup-agent.service <<'U'
[Unit]
Description=Backup agent

[Service]
WorkingDirectory=/opt/backup-agent
ExecStart=bin/agent.sh
Restart=on-failure

[Install]
WantedBy=multi-user.target
U
  systemctl daemon-reload
  systemctl start backup-agent 2>/dev/null || true
}
verify() {
  t "backup-agent.service is active" systemctl is-active backup-agent
  t "ExecStart uses an absolute path" grep -Eq '^ExecStart=/' /etc/systemd/system/backup-agent.service
  t "the script is executable" test -x /opt/backup-agent/bin/agent.sh
  t "it survives a restart" bash -c 'systemctl restart backup-agent && sleep 2 && systemctl is-active backup-agent'
}
