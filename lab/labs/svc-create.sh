# title: Turn a script into a proper service
# machine: ubuntu
setup() {
  systemctl disable --now heartbeat.service 2>/dev/null; rm -f /etc/systemd/system/heartbeat.service; systemctl daemon-reload
  id heartbeat >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin heartbeat
  cat > /usr/local/bin/heartbeat <<'S'
#!/bin/bash
while true; do echo "beat $(date +%T)"; sleep 5; done
S
  chmod 755 /usr/local/bin/heartbeat
}
check() {
  t "heartbeat.service is active" systemctl is-active -q heartbeat
  t "it starts at boot (enabled)" systemctl is-enabled -q heartbeat
  t "it runs as the user heartbeat, not root" bash -c "[ \"\$(ps -o user= -p \$(systemctl show -P MainPID heartbeat))\" = heartbeat ]"
  t "it restarts on failure" bash -c "systemctl show -P Restart heartbeat | grep -qE 'on-failure|always'"
  t "its output reaches the journal" bash -c "journalctl -u heartbeat --since -2min | grep -q beat"
  t "after a kill -9 it comes back" bash -c "p=\$(systemctl show -P MainPID heartbeat); [ \"\$p\" != 0 ] || exit 1; kill -9 \$p; for i in \$(seq 20); do sleep 1; n=\$(systemctl show -P MainPID heartbeat); [ \"\$n\" != 0 ] && [ \"\$n\" != \$p ] && exit 0; done; exit 1"
}
