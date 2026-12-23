#!/usr/bin/env python3
"""A tiny shop: a home page, a login form and an orders API. Deliberately plain:
it sets a session cookie without security flags and sends no security headers, so
the WAF note can fix both in front of it. It does nothing dangerous with input."""
import json, secrets, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

USERS = {"alice": "correct horse battery staple"}
ORDERS = {"1001": {"id": 1001, "item": "keyboard", "owner": "alice"},
          "1002": {"id": 1002, "item": "monitor", "owner": "bob"}}

class H(BaseHTTPRequestHandler):
    server_version = "shop/1.0"
    def send(self, code, body, ctype="text/html", cookie=None):
        b = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(b)
    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/":
            self.send(200, "<h1>Example Shop</h1><a href='/login'>Log in</a>")
        elif u.path == "/login":
            self.send(200, "<form method=post><input name=user><input name=password type=password><button>Log in</button></form>")
        elif u.path == "/api/orders":
            oid = parse_qs(u.query).get("id", [""])[0]
            o = ORDERS.get(oid)
            self.send(200 if o else 404, json.dumps(o or {"error": "not found"}), "application/json")
        else:
            self.send(404, "not found")
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        f = parse_qs(self.rfile.read(n).decode(errors="replace"))
        user, pw = f.get("user", [""])[0], f.get("password", [""])[0]
        ok = urlparse(self.path).path == "/login" and USERS.get(user) == pw
        # the application's own authentication log: who, from where, result; never the password
        with open("/var/log/app/auth.jsonl", "a") as log:
            log.write(json.dumps({"time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                  "event": "login", "user": user, "result": "success" if ok else "failure",
                                  "client": self.headers.get("X-Real-Ip", self.client_address[0]),
                                  "user_agent": self.headers.get("User-Agent", "")}) + "\n")
        if ok:
            self.send(302, "", cookie=f"session={secrets.token_hex(16)}; Path=/")
        else:
            self.send(401, "login failed")
    def log_message(self, *a):
        pass

ThreadingHTTPServer(("0.0.0.0", 8000), H).serve_forever()
