# title: The app broke after the firewall hardening
# machine: ubuntu
# hint: The app itself is up (systemctl status shopfront). What does it say when it fails? curl -s localhost:8097 and journalctl -u shopfront. Which address does it connect to?
# hint: Its backend is on 127.0.0.1:6390, and that service is running too. Look at the new ruleset: nft list ruleset. What happens to a packet that arrives on lo?
# hint: The input chain has policy drop and no rule for the loopback interface. Add iif lo accept (and ct state established,related accept) near the top of the input chain in /etc/nftables.conf, reload with nft -f, and keep the policy drop.
do_break() {
  systemctl stop shopfront shop-backend 2>/dev/null; nft delete table inet hardening 2>/dev/null; mkdir -p /opt/shop2
  cat > /opt/shop2/backend.py <<'P'
import socketserver
class H(socketserver.StreamRequestHandler):
    def handle(self): self.wfile.write(b"stock: 42\n")
socketserver.TCPServer.allow_reuse_address = True
socketserver.TCPServer(("127.0.0.1", 6390), H).serve_forever()
P
  cat > /opt/shop2/front.py <<'P'
import http.server, socket
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            with socket.create_connection(("127.0.0.1", 6390), timeout=3) as s: body = s.recv(100)
            self.send_response(200)
        except OSError as e:
            body = f"backend unavailable: {e}\n".encode(); self.send_response(502)
        self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.HTTPServer(("0.0.0.0", 8097), H).serve_forever()
P
  printf '[Unit]\nDescription=Shop stock backend\n\n[Service]\nExecStart=/usr/bin/python3 /opt/shop2/backend.py\nRestart=always\n\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/shop-backend.service
  printf '[Unit]\nDescription=Shop front end\nAfter=shop-backend.service\n\n[Service]\nExecStart=/usr/bin/python3 /opt/shop2/front.py\nRestart=always\n\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/shopfront.service
  cat > /etc/nftables.conf <<'N'
#!/usr/sbin/nft -f
# hardening ticket SEC-114: default deny inbound, allow ssh and the shop
table inet hardening
delete table inet hardening
table inet hardening {
  chain input {
    type filter hook input priority 0; policy drop;
    ct state established,related accept
    tcp dport { 22, 8097 } ct state new accept
    icmp type echo-request accept
  }
}
N
  systemctl daemon-reload; systemctl enable -q --now shop-backend shopfront; sleep 1
  nft -f /etc/nftables.conf
}
verify() {
  t "the shop answers 200 with the stock" bash -c "curl -sf --max-time 5 http://localhost:8097/ | grep -q 'stock: 42'"
  t "the input policy is still drop (the firewall was not just turned off)" bash -c "nft list chain inet hardening input | grep -q 'policy drop'"
  t "loopback traffic is accepted by a rule" bash -c "nft list chain inet hardening input | grep -qE 'iif(name)? \"?lo\"? accept'"
  t "the fix is saved in /etc/nftables.conf" bash -c "grep -qE 'iif(name)? \"?lo\"? accept' /etc/nftables.conf && nft -c -f /etc/nftables.conf"
}
