#!/usr/bin/env python3
"""headers.py [URL]: check a site's security headers and its session cookie flags.

Requests the home page, then logs in (lab account) to see the Set-Cookie header.
Default URL: http://127.0.0.1:8080 with Host: shop.example."""
import sys, urllib.parse, urllib.request

url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

def fetch(path, data=None):
    r = urllib.request.Request(url + path, data=data, headers={"Host": "shop.example", "User-Agent": "headers.py"})
    try:
        return urllib.request.build_opener(NoRedirect).open(r, timeout=5).headers
    except urllib.error.HTTPError as e:
        return e.headers

h = fetch("/")
CHECKS = [
    ("Strict-Transport-Security", "browsers use HTTPS only (send it over HTTPS)"),
    ("Content-Security-Policy", "limits where scripts, frames and forms may come from"),
    ("X-Content-Type-Options", "stops browsers guessing content types (nosniff)"),
    ("Referrer-Policy", "limits what URLs leak to other sites"),
    ("Permissions-Policy", "turns off camera, microphone and similar APIs"),
]
bad = 0
for name, why in CHECKS:
    v = h.get(name)
    bad += v is None
    print(f"{'ok     ' if v else 'MISSING'}  {name:<26} {(v or why)[:70]}")
csp = h.get("Content-Security-Policy", "")
if "frame-ancestors" not in csp:
    bad += 1
    print(f"MISSING  {'CSP frame-ancestors':<26} page can be framed by other sites (clickjacking)")
srv = h.get("Server")
print(f"{'WARN   ' if srv and any(c.isdigit() for c in srv) else 'ok     '}  {'Server':<26} {srv or '(not sent)'}")

c = fetch("/login", urllib.parse.urlencode({"user": "alice", "password": "correct horse battery staple"}).encode()).get("Set-Cookie", "")
print(f"\nSet-Cookie: {c or '(none)'}")
flags = {p.strip().split("=")[0].lower(): p.strip() for p in c.split(";")[1:]}
for f, why in [("secure", "sent over HTTPS only"), ("httponly", "JavaScript cannot read it"), ("samesite", "not sent on cross-site requests")]:
    bad += f not in flags
    print(f"{'ok     ' if f in flags else 'MISSING'}  {f:<26} {flags.get(f, why)}")
print(f"\n{bad} problem(s)")
sys.exit(1 if bad else 0)
