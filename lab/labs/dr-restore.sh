# title: The server is gone: rebuild it from its backups
# machine: ubuntu
setup() {
  systemctl disable -q --now notes 2>/dev/null; rm -f /etc/systemd/system/notes.service; systemctl daemon-reload
  userdel notes 2>/dev/null; groupdel notes 2>/dev/null
  rm -rf /etc/notes /srv/notes /usr/local/bin/notes-server /backups/notes01 /root/dr; mkdir -p /backups/notes01 /root/dr
  local w day n a; w=$(mktemp -d)
  mkdir -p "$w/etc/notes" "$w/etc/systemd/system" "$w/srv/notes" "$w/usr/local/bin"
  printf 'port = 8096\ndata = /srv/notes/notes.txt\n' > "$w/etc/notes/notes.conf"
  cat > "$w/usr/local/bin/notes-server" <<'P'
#!/usr/bin/python3
import http.server
conf = dict(l.split(" = ", 1) for l in open("/etc/notes/notes.conf").read().splitlines() if " = " in l)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = open(conf["data"], "rb").read()
        self.send_response(200); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.HTTPServer(("0.0.0.0", int(conf["port"])), H).serve_forever()
P
  printf '[Unit]\nDescription=Team notes\nAfter=network.target\n\n[Service]\nUser=notes\nExecStart=/usr/local/bin/notes-server\nRestart=on-failure\n\n[Install]\nWantedBy=multi-user.target\n' > "$w/etc/systemd/system/notes.service"
  chmod 755 "$w/usr/local/bin/notes-server"; chmod 640 "$w/etc/notes/notes.conf"; chmod 750 "$w/srv/notes"
  # one nightly archive per day; the notes grow every day
  for day in 10 11 12 13 14; do
    for n in $(seq 10 "$day"); do echo "2026-12-$n: notes from the standup on the ${n}th"; done > "$w/srv/notes/notes.txt"
    chmod 640 "$w/srv/notes/notes.txt"
    local a="/backups/notes01/notes01-2026-12-$day.tar"
    tar -cf "$a" -C "$w" --numeric-owner --owner=0 --group=0 etc/systemd usr
    # data and config belong to the service account (uid 1500), as on the old server
    tar -rf "$a" -C "$w" --numeric-owner --owner=1500 --group=1500 etc/notes srv/notes
    gzip -f "$a"
    touch -d "2026-12-$day 02:00" "/backups/notes01/notes01-2026-12-$day.tar.gz"
  done
  rm -rf "$w"
  ( cd /backups/notes01 && sha256sum ./*.tar.gz > SHA256SUMS )
  # the last night's copy was damaged on its way to the backup server
  printf 'XX' | dd of=/backups/notes01/notes01-2026-12-14.tar.gz bs=1 seek=200 conv=notrunc status=none
  echo "notes01 died tonight and will not boot. Its nightly backups are in /backups/notes01. Bring the notes service back on this machine (port 8096), then write /root/dr/notes01-plan.md."
}
check() {
  local p=/root/dr/notes01-plan.md
  t "the notes service is enabled and running" bash -c "systemctl is-enabled -q notes && systemctl is-active -q notes"
  t "it runs as the user notes, uid 1500 as on the old server" bash -c "[ \"\$(id -u notes 2>/dev/null)\" = 1500 ] && [ \"\$(ps -o user= -p \$(systemctl show -P MainPID notes))\" = notes ]"
  t "http://localhost:8096/ serves the notes" bash -c "curl -sf --max-time 3 http://localhost:8096/ | grep -q standup"
  t "they are restored from the newest good backup (up to 2026-12-13)" bash -c "b=\$(curl -sf --max-time 3 http://localhost:8096/); grep -q '^2026-12-13:' <<<\"\$b\" && ! grep -q '^2026-12-14:' <<<\"\$b\""
  t "config and data keep their owner and modes (notes:notes, 640)" bash -c "for f in /etc/notes/notes.conf /srv/notes/notes.txt; do [ \"\$(stat -c '%U:%G %a' \$f)\" = 'notes:notes 640' ] || exit 1; done"
  t "the plan has Tier, RPO, RTO, Declaring a disaster, Recovery steps, Lessons learned" bash -c "for h in Tier RPO RTO 'Declaring a disaster' 'Recovery steps' 'Lessons'; do grep -qiE \"^## *\$h\" $p || exit 1; done"
  t "it states the restore point you actually reached (2026-12-13)" grep -q 2026-12-13 "$p"
  t "its recovery steps verify the backup before restoring (sha256sum)" grep -q sha256sum "$p"
  t "RPO and RTO each give a number with a unit" bash -c "for h in RPO RTO; do awk -v h=\"\$h\" 'toupper(\$0) ~ \"^## *\"h {f=1; next} /^## /{f=0} f' $p | grep -qiE '[0-9]+ *(min|minute|h|hour|day|d\\b)' || exit 1; done"
}
