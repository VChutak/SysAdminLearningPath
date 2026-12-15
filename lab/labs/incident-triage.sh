# title: Handle an incident, then write it up
# machine: ubuntu
setup() {
  systemctl stop shop debug-logger 2>/dev/null; systemctl unmask -q debug-logger 2>/dev/null
  umount /srv/shop-data 2>/dev/null; mkdir -p /srv/shop-data; mount -t tmpfs -o size=20m tmpfs /srv/shop-data
  rm -rf /root/incident; mkdir -p /root/incident /opt/shop
  cat > /opt/shop/shop.py <<'P'
import http.server, time
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            with open("/srv/shop-data/orders.log", "a") as f: f.write(f"{time.time()} order\n" * 50)
            self.send_response(200); body = b"order saved\n"
        except OSError as e:
            self.send_response(500); body = f"error: {e}\n".encode()
        self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.HTTPServer(("0.0.0.0", 8095), H).serve_forever()
P
  printf '[Unit]\nDescription=Shop front end\n\n[Service]\nExecStart=/usr/bin/python3 /opt/shop/shop.py\nRestart=always\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/shop.service
  printf '[Unit]\nDescription=Verbose debug logging (left on after a test)\n\n[Service]\nExecStart=/bin/bash -c "while :; do head -c 1000000 /dev/urandom | base64 >> /srv/shop-data/debug.log 2>/dev/null; sleep 0.2; done"\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/debug-logger.service
  systemctl daemon-reload; systemctl enable -q --now shop debug-logger
  local i; for i in $(seq 1 30); do   # wait until the volume is full and the shop fails
    [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://localhost:8095/)" = 500 ] && break; sleep 1
  done
  echo "TICKET: customers get errors from the shop (http://localhost:8095/) since a few minutes ago. Restore service, then write it up in /root/incident/."
}
check() {
  local p=/root/incident/postmortem.md r=/root/incident/runbook.md
  # shellcheck disable=SC2329  # called through t below
  sec() { awk -v h="$2" 'tolower($0) ~ "^## *"tolower(h) {f=1; next} /^## /{f=0} f' "$1"; }
  t "the shop answers 200 again" bash -c "for _ in 1 2 3; do [ \"\$(curl -s -o /dev/null -w %{http_code} --max-time 3 http://localhost:8095/)\" = 200 ] || exit 1; done"
  t "the cause cannot come back: debug-logger is stopped and disabled (or masked)" bash -c "! systemctl is-active -q debug-logger && ! systemctl is-enabled -q debug-logger"
  t "/srv/shop-data is less than half full" bash -c "[ \$(df --output=pcent /srv/shop-data | tail -1 | tr -dc 0-9) -lt 50 ]"
  t "the shop's orders were kept (orders.log is still there)" test -s /srv/shop-data/orders.log
  t "postmortem.md has Summary, Timeline, Root cause, Resolution, Action items" bash -c "for h in Summary Timeline 'Root cause' Resolution 'Action items'; do grep -qiE \"^## *\$h\" $p || exit 1; done"
  t "its timeline has at least 3 entries with a time (HH:MM)" bash -c "$(declare -f sec); [ \$(sec $p Timeline | grep -cE '[0-2][0-9]:[0-5][0-9]') -ge 3 ]"
  t "its root cause names the service that filled the disk" bash -c "$(declare -f sec); sec $p 'Root cause' | grep -q debug-logger"
  t "it has at least one action item as a checkbox (- [ ])" bash -c "$(declare -f sec); sec $p 'Action items' | grep -qE '^\s*- \[ \]'"
  t "runbook.md has Symptoms, Immediate Triage, Common Causes, Resolution Steps, Escalation" bash -c "for h in Symptoms 'Immediate Triage' 'Common Causes' 'Resolution Steps' Escalation; do grep -qiE \"^## *\$h\" $r || exit 1; done"
  t "and gives the commands to run, in a code block" bash -c "grep -q '^\`\`\`' $r"
}
