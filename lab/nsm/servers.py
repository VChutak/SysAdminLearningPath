# servers.py web|c2: the lab's web shop, or the attacker's server.
#   web: HTTP on 80, HTTPS on 443 (self-signed certificate for www.shop.example)
#   c2:  HTTPS on 443 (beacons: GET /api/v2/status), HTTP on 8080 (POST /upload)
import http.server, ssl, sys, threading, os

role = sys.argv[1]
CERTS = "/lab/out/certs"

class H(http.server.BaseHTTPRequestHandler):
    server_version = "nginx" if role == "web" else "Apache"
    sys_version = ""
    def reply(self, body, ctype="text/html"):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        if role == "c2":
            return self.reply(b'{"task":"sleep","interval":15}', "application/json")
        page = f"<html><body><h1>Shop</h1><p>{self.path}</p>{'x' * 2000}</body></html>"
        self.reply(page.encode())
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        left = n
        while left > 0:
            left -= len(self.rfile.read(min(65536, left)))
        self.reply(b"ok", "text/plain")
    def log_message(self, *a):
        pass

def serve(port, tls=None):
    srv = http.server.ThreadingHTTPServer(("0.0.0.0", port), H)
    if tls:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(f"{CERTS}/{tls}.crt", f"{CERTS}/{tls}.key")
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

if role == "web":
    serve(80); serve(443, "web")
else:
    serve(443, "c2"); serve(8080)
print(role, "ready", flush=True)
threading.Event().wait()
