# title: Which service is listening where?
# machine: ubuntu
setup() {
  mkdir -p /root/answers /opt/listeners; rm -f /root/answers/ports.txt
  local p1=$((RANDOM % 1000 + 7000)) p2=$((RANDOM % 1000 + 8100)) p3=$((RANDOM % 1000 + 9200))
  echo "$p1 $p2 $p3" > "$LAB_STATE/listeners"
  mk() { printf '[Unit]\nDescription=%s\n\n[Service]\nExecStart=/usr/bin/python3 -m http.server %s --bind %s --directory /opt/listeners\n\n[Install]\nWantedBy=multi-user.target\n' "$1" "$2" "$3" > "/usr/lib/systemd/system/$1.service"; rm -f "/etc/systemd/system/$1.service"; }
  mk metrics-agent "$p1" 127.0.0.1
  mk legacy-file-share "$p2" 0.0.0.0
  mk report-api "$p3" 127.0.0.1
  systemctl unmask legacy-file-share >/dev/null 2>&1 || true
  systemctl daemon-reload
  for s in metrics-agent legacy-file-share report-api; do systemctl enable "$s" >/dev/null 2>&1; systemctl restart "$s"; done
}
check() {
  local p1 p2 p3; read -r p1 p2 p3 < "$LAB_STATE/listeners"
  t "report_api_port= the TCP port report-api listens on" bash -c "grep -qx 'report_api_port=$p3' /root/answers/ports.txt"
  t "nothing listens on all interfaces on port $p2 any more" bash -c "! ss -Htln 'sport = :$p2' | grep -q ."
  t "the service that did is masked (it cannot be started by accident)" bash -c "[ \"\$(systemctl is-enabled legacy-file-share 2>/dev/null)\" = masked ]"
  t "metrics-agent and report-api still run" bash -c "systemctl is-active -q metrics-agent && systemctl is-active -q report-api"
}
