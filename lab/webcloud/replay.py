#!/usr/bin/env python3
"""replay.py: one hour of a small shop's traffic, compressed into seconds.

Runs inside the replay container and sends every request to the WAF with an
X-Forwarded-For header, the way a cloud load balancer would. Client addresses are
documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24).

  normal visitors     192.0.2.10-29     browse, log in as alice, read her order
  a scanner           203.0.113.7       probes for files and admin pages, textbook injections
  metadata probe      203.0.113.66      asks the proxy for the cloud metadata service
  credential stuffing 198.51.100.x      leaked username/password pairs against /login;
                                        one works (alice reused her password)
  order enumeration   198.51.100.23     with alice's session, walks through order IDs"""
import random, urllib.error, urllib.parse, urllib.request

WAF = "http://10.78.0.10:8080"
random.seed(9)
BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0"

def req(ip, path, ua=BROWSER, data=None, host=None, cookie=None):
    r = urllib.request.Request(WAF + path, data=data, headers={"X-Forwarded-For": ip, "User-Agent": ua})
    r.add_header("Host", host or "shop.example")
    # what each client really sends: browsers a long Accept list, curl and requests */*
    r.add_header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" if ua == BROWSER else "*/*")
    if cookie:
        r.add_header("Cookie", cookie)
    if data:
        r.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            return resp.status, resp.headers.get("Set-Cookie")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Set-Cookie")

def login(ip, user, pw, ua):
    return req(ip, "/login", ua, urllib.parse.urlencode({"user": user, "password": pw}).encode())

counts = {}
def note(k): counts[k] = counts.get(k, 0) + 1

# normal visitors
for i in range(60):
    ip = f"192.0.2.{random.randint(10, 29)}"
    for p in random.choice([["/"], ["/", "/login"], ["/", "/login", "/"]]):
        req(ip, p); note("normal")
# real customers searching, with apostrophes and symbols in what they type
for ip, q in [("192.0.2.14", "O'Reilly linux books"), ("192.0.2.21", "select a desk chair"),
              ("192.0.2.16", "1/2 inch & 3/4 inch screws"), ("192.0.2.22", "monitor arm -- 27\" or larger"),
              ("192.0.2.12", "drop-down shelf <for kitchen>")]:
    req(ip, "/?q=" + urllib.parse.quote(q)); note("normal")
s, c = login("192.0.2.10", "alice", "correct horse battery staple", BROWSER); note("normal")
if c:  # the WAF may block the login itself at high paranoia levels
    req("192.0.2.10", "/api/orders?id=1001", cookie=c.split(";")[0]); note("normal")

# a scanner
SCAN_UA = "Mozilla/5.0 (compatible; scanner/2.1)"
for p in ["/.env", "/.git/config", "/wp-login.php", "/phpmyadmin/", "/server-status", "/actuator/env",
          "/backup.zip", "/config.php.bak", "/api/orders?id=1%27%20OR%20%271%27%3D%271",
          "/api/orders?id=1%20UNION%20SELECT%20username,password%20FROM%20users",
          "/?q=%3Cscript%3Ealert(1)%3C/script%3E", "/static/..%2f..%2f..%2fetc%2fpasswd",
          "/?file=../../../../etc/passwd", "/?cmd=%3Bcat%20/etc/passwd"]:
    req("203.0.113.7", p, SCAN_UA); note("scanner")

# the metadata service through a reverse proxy (the 2019 Capital One pattern)
for p in ["/latest/meta-data/", "/latest/meta-data/iam/security-credentials/"]:
    req("203.0.113.66", p, "curl/8.5.0", host="169.254.169.254"); note("metadata")

# credential stuffing: leaked pairs from another site's breach
names = ["alice", "bob", "carol", "dave", "erin", "frank", "grace", "heidi", "ivan", "judy",
         "mallory", "niaj", "olivia", "peggy", "rupert", "sybil", "trent", "victor", "walter"]
stuff_ua = "python-requests/2.32.3"
session = None
for i in range(57):
    ip = f"198.51.100.{random.choice([11, 12, 17, 23, 31, 42, 47, 58, 61, 77, 88, 93])}"
    user = random.choice(names)
    pw = f"{random.choice(['Summer', 'Winter', 'Qwerty', 'Passw0rd', 'Dragon'])}{random.randint(1, 99)}!"
    login(ip, user, pw, stuff_ua); note("stuffing")
s, c = login("198.51.100.23", "alice", "correct horse battery staple", stuff_ua); note("stuffing")
session = c.split(";")[0] if c else ""

# broken access control: the stolen session reads every order, not only alice's
for oid in range(990, 1030):
    req("198.51.100.23", f"/api/orders?id={oid}", stuff_ua, cookie=session); note("enumeration")

print(" ".join(f"{k}={v}" for k, v in counts.items()), "requests sent")
