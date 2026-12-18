---
title: "nginx Configuration in Depth"
parent: "[[D04 - Web Servers and Reverse Proxies]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "nginx location matching"
  - "proxy_pass"
  - "nginx upstream"
tags: [devops, nginx, reverse-proxy, web-server, upstream, location]
category: DevOps Roadmap
verified: 2026-12-15
---

# nginx Configuration in Depth

**Parent:** [[D04 - Web Servers and Reverse Proxies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Web Servers & Reverse Proxy]] introduced server blocks, `proxy_pass` and TLS termination. This note is about the parts of nginx that cause most real incidents: how a request is matched to a `server` and a `location`, the trailing-slash rule of `proxy_pass`, upstream pools with keep-alive, timeouts and retries that are on by default, and how to see the configuration nginx is actually running. Every behaviour below was produced with a local nginx and two small backends.

> [!abstract] What you will be able to do after this note
> - Read the structure of an nginx configuration: contexts, `include`, inheritance
> - Predict which `server` block and which `location` handle a request
> - Use `try_files` to serve files and fall back to an application
> - Get `proxy_pass` paths right, with and without a URI part
> - Configure an upstream pool with keep-alive, the right proxy headers and timeouts
> - Explain the retry nginx does by default, and the passive health check that can mark every backend down
> - Check and inspect the running configuration with `nginx -t` and `nginx -T`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration: web servers, reverse proxies |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |
> | **RHCSA** | Not tested directly (Apache `httpd` appears in SELinux and firewall tasks) |
> | **DevOps and platform roles** | nginx is the most common web server and ingress controller |

---

## 0. Set Up a Practice Area

```bash
sudo apt install -y nginx jq             # RHEL: sudo dnf install nginx jq
mkdir -p ~/lab-nginx && cd ~/lab-nginx
sudo mkdir -p /srv/lab/static /srv/lab/docs
echo "<h1>home</h1>"  | sudo tee /srv/lab/index.html
echo "static file"    | sudo tee /srv/lab/static/a.txt
echo "index of docs"  | sudo tee /srv/lab/docs/index.html
```

`echo.py` is a backend that echoes what it received as JSON; `/slow` takes 5 seconds and `/big` returns 50 kB (used in [[Rate Limiting, Caching & Compression]]):

```python
"""Backend for the lab: echoes what it received; /slow sleeps; /big returns 50 kB."""

import http.server
import json
import sys
import time

PORT = int(sys.argv[1])

class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # allows keep-alive from nginx

    def do_GET(self):
        if self.path.startswith("/slow"):
            time.sleep(5)
        if self.path.startswith("/big"):
            body = ("x" * 50_000).encode()
            ctype = "text/plain"
        else:
            body = json.dumps(
                {"port": PORT, "path": self.path, "headers": dict(self.headers)}, indent=1
            ).encode()
            ctype = "application/json"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass

http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
```

```bash
python3 echo.py 9001 & python3 echo.py 9002 &
curl -s 127.0.0.1:9001/a | jq -c '{port,path}'     # {"port":9001,"path":"/a"}
```

---

## 1. How the Configuration Is Built

```text
/etc/nginx/nginx.conf               main file: user, worker_processes, events {}, http {}
  http {
    include /etc/nginx/conf.d/*.conf;          # RHEL and Ubuntu
    include /etc/nginx/sites-enabled/*;        # Ubuntu/Debian only (symlinks to sites-available)
  }
```

| Context | Holds | Example directives |
| :--- | :--- | :--- |
| main | Process settings | `user`, `worker_processes auto`, `error_log` |
| `events` | Connection handling | `worker_connections` |
| `http` | Everything HTTP; shared settings | `log_format`, `gzip`, `limit_req_zone`, `upstream` |
| `server` | One virtual host: address, port, names | `listen`, `server_name`, `ssl_certificate` |
| `location` | Rules for matching URIs | `root`, `proxy_pass`, `try_files`, `return` |
| `upstream` | A pool of backends | `server`, `keepalive` |

Most directives **inherit** downward (http to server to location) unless a lower level sets the same directive. A few, notably `add_header` and `proxy_set_header`, replace the **whole** inherited list when used at a lower level: see [[TLS Termination & Security Headers]].

```bash
sudo nginx -t          # syntax and file check; never reload without it
sudo nginx -T | less   # the FULL configuration nginx would load, all includes expanded
sudo nginx -T 2>/dev/null | grep -n "server_name"
```

`nginx -T` answers "which file is this coming from?" faster than searching `/etc` by hand, and it is the first thing to look at on a server you did not set up.

> [!note] Ubuntu's default site and IPv6
> Ubuntu enables `/etc/nginx/sites-enabled/default`, which listens on port 80 for IPv4 and IPv6 and is the default server for unknown names. Remove the symlink if your own configuration should be the default. On a machine without IPv6, its `listen [::]:80` line makes `nginx -t` fail with `Address family not supported by protocol`.

**Practice:**

- [ ] Run `nginx -T` and find which file each `server_name` comes from

---

## 2. Choosing the `server` Block

> [!model] Mental model: two choices per request, then one handler
> For every request nginx makes **two choices**: first which `server` block (by the address and port the connection came in on, then the `Host` header), then which `location` inside it (by the URI). The chosen location decides what happens: serve a file, return a fixed answer, or proxy to an upstream. When a request ends up somewhere unexpected, find out which of the two choices went differently than you thought.

```flow
title: How nginx routes one request
request | GET /static/a.css, Host: lab.test, port 8080
-> 1. match listen, then server_name
server block | no name matches: default_server, else the first one
-> 2. match the URI
location | = exact; longest prefix (^~ stops here); regexes in order
->
handler | root/try_files, return, or proxy_pass to an upstream
```

For each request nginx first picks the `server` block:

1. Blocks whose `listen` matches the address and port the connection arrived on.
2. Among those, the one whose `server_name` matches the `Host` header: exact name, then the longest wildcard starting with `*`, then the longest ending with `*`, then the first matching regular expression (`~^api\d+\.example\.com$`).
3. If none matches: the block marked `default_server` on that `listen`, or else the **first** one defined.

Rule 3 surprises people: an unknown or missing `Host` lands on whichever site happens to load first (files in `conf.d` load in alphabetical order). Define an explicit catch-all:

```nginx
server {
    listen 80 default_server;
    server_name _;
    return 444;            # nginx-specific: close the connection without answering
}
```

**Practice:**

- [ ] Add a `default_server` catch-all that returns `444`, and test it with an unknown `Host`

---

## 3. Choosing the `location`

The lab server block (`/etc/nginx/conf.d/lab.conf`):

```nginx
upstream app {
    server 127.0.0.1:9001;
    server 127.0.0.1:9002;
    keepalive 16;                      # idle connections kept open to the backends
}

server {
    listen 127.0.0.1:8080;
    server_name lab.test;

    root /srv/lab;                      # static files

    location = /healthz { return 200 "ok\n"; }          # exact match
    location ^~ /static/ { expires 1h; }                 # prefix, stops regex search
    location ~* \.(png|jpg|svg)$ { return 200 "image rule\n"; }   # regex, case-insensitive
    location / { try_files $uri $uri/ @app; }            # file if it exists, else the app

    location @app {
        proxy_pass http://app;
        proxy_http_version 1.1;
        proxy_set_header Connection "";                 # needed for upstream keepalive
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 2s;
        proxy_read_timeout 3s;
    }

    location /api/ { proxy_pass http://app/; }          # trailing slash: /api/x -> /x
    location /raw/ { proxy_pass http://app; }           # no URI part: /raw/x -> /raw/x
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
C="curl -s -H Host:lab.test 127.0.0.1:8080"
$C/healthz             # ok                  (= exact)
$C/static/a.txt        # static file         (^~ prefix wins over the regex)
$C/static/logo.png     # 404 Not Found       (^~ stopped the regex; no such file)
$C/logo.PNG            # image rule          (~* regex, case-insensitive)
$C/                    # <h1>home</h1>       (try_files found index.html)
$C/docs/               # index of docs       ($uri/ found a directory index)
$C/orders/42 | jq -c '{port,path,host:.headers.Host,xff:.headers["X-Forwarded-For"]}'
# {"port":9001,"path":"/orders/42","host":"lab.test","xff":"127.0.0.1"}     (fell through to @app)
```

The matching order, which explains every line above:

| Step | Modifier | Behaviour |
| :--- | :--- | :--- |
| 1 | `=` | Exact match. If it matches, stop |
| 2 | none / `^~` | Find the **longest** matching prefix. If it has `^~`, stop and use it |
| 3 | `~` / `~*` | Try regular expressions **in the order they appear** in the file; first match wins |
| 4 | | No regex matched: use the longest prefix from step 2 |
| | `@name` | Named location: never matched by a URI, only reached by `try_files` or `error_page` |

So `/static/logo.png` returned 404: the `^~ /static/` prefix stopped the search before the image regex was tried. Without `^~`, the regex would have won. Most "why is this location ignored?" questions come down to steps 2 and 3.

**`try_files`** checks the arguments in order and uses the first that exists; the last argument is the fallback (a named location, a URI, or `=404`). `try_files $uri $uri/ @app` is the standard "static files first, application for everything else" pattern, and `try_files $uri /index.html` is the one for single-page apps.

**Practice:**

- [ ] Remove `^~` from `/static/` and predict, then check, what `/static/logo.png` returns
- [ ] Remove `proxy_set_header Host $host;` and see what `Host` the backend gets

---

## 4. `proxy_pass` and the Trailing Slash

```bash
$C/api/users | jq -c '{path}'    # {"path":"/users"}       proxy_pass http://app/;
$C/raw/users | jq -c '{path}'    # {"path":"/raw/users"}   proxy_pass http://app;
```

| `proxy_pass` value | Rule | `/api/users` becomes |
| :--- | :--- | :--- |
| `http://app` (no path after host) | The original URI is passed **unchanged** | `/api/users` |
| `http://app/` (a path, even just `/`) | The part matching the `location` prefix is **replaced** by that path | `/users` |
| `http://app/v2/` | Same rule | `/v2/users` |

One character changes every URL the backend sees. When a backend answers 404 for paths that "obviously exist", compare the `path` it received (the backend's access log, or an echo service like this one) with what you expected. Inside regex locations and named locations, `proxy_pass` must not have a URI part.

**Practice:**

- [ ] Change `proxy_pass http://app/;` to `http://app/v2/;` and check the path the backend receives

---

## 5. Upstreams, Keep-Alive and Headers

```bash
for i in 1 2 3 4; do $C/x | jq -r .port; done | tr '\n' ' '     # 9002 9001 9002 9001
ss -tn state established '( dport = :9001 or dport = :9002 )'    # idle connections kept open
```

An `upstream` block is a pool with round robin by default (`least_conn`, `hash $key consistent` and `ip_hash` are the alternatives), weights (`weight=3`) and `backup` servers.

Keep-alive to backends needs **three** settings together, and is easy to get half right:

| Setting | Why |
| :--- | :--- |
| `keepalive 16;` in the `upstream` | Idle connections each worker keeps open |
| `proxy_http_version 1.1;` | nginx talks HTTP/1.0 to backends by default, which closes after each request |
| `proxy_set_header Connection "";` | Removes the `Connection: close` header nginx would otherwise send |

Without them, every request opens a new TCP connection to the backend: more latency, and under load thousands of sockets in `TIME_WAIT`.

The proxy headers in `@app` are the standard set. `Host $host` matters most: without it the backend receives `Host: app` (the upstream name), which breaks virtual hosting and absolute URLs. `X-Forwarded-For` and `X-Forwarded-Proto` let the application see the real client and scheme ([[HTTP in Depth for Operators]]).

**Practice:**

- [ ] Remove the two keep-alive lines and compare `ss` output after 20 requests

---

## 6. Timeouts, Retries and Passive Health Checks

```bash
curl -s -o /dev/null -w '%{http_code} %{time_total}\n' -H Host:lab.test 127.0.0.1:8080/slow
# 504 6.006198
grep 'GET /slow' /var/log/nginx/error.log | grep -o 'upstream: "[^"]*"'
# upstream: "http://127.0.0.1:9002/slow"
# upstream: "http://127.0.0.1:9001/slow"
```

`proxy_read_timeout` is 3 seconds, yet the `504` came after **6**. nginx timed out on the first backend and then **retried the request on the second**: `proxy_next_upstream` is `error timeout` by default. For idempotent requests that is useful; for a slow report it doubles the wait, and for anything with side effects it can run the work twice (nginx does not retry `POST` by default, but it does retry `GET`s that change things).

| Directive | Default | Meaning |
| :--- | :--- | :--- |
| `proxy_connect_timeout` | 60s | Establishing the TCP connection |
| `proxy_read_timeout` | 60s | Time between two reads of the response (not the total) |
| `proxy_send_timeout` | 60s | Time between two writes of the request |
| `proxy_next_upstream` | `error timeout` | When to try the next server; add `http_502 http_503`, or `off` |
| `proxy_next_upstream_tries` / `_timeout` | 0 (unlimited) | Limit retries |
| `max_fails` / `fail_timeout` (on `server`) | 1 / 10s | One failure marks the server down for 10 seconds |

The last row is nginx's built-in **passive health check**, and it bit this lab: right after the two `/slow` timeouts, both backends were marked down, and the next requests got `502` with `no live upstreams while connecting to upstream` in the error log, until 10 seconds passed. One slow endpoint took the whole site down for 10 seconds. Fixes: separate locations (or upstreams) for slow endpoints, `max_fails=3`, and timeouts that match what each endpoint really needs. Open-source nginx has no active health checks; HAProxy, Envoy and Caddy do ([[Caddy, HAProxy & Envoy]]).

**Practice:**

- [ ] Run the two backends and the lab configuration; reproduce every `curl` result in section 3
- [ ] Reproduce the 6-second `504`, then set `proxy_next_upstream off;` and see it become 3 seconds
- [ ] Reproduce the `no live upstreams` 502s, then set `max_fails=3` on both servers

---

## 7. What You Will Stumble Upon at Work

- **A location that "does nothing"**: another location matched first (a regex earlier in the file, or a `^~` prefix). Test with `curl` and an obvious `return 200 "this one\n";`.
- **Backends receiving wrong paths** after someone added or removed a trailing slash in `proxy_pass`.
- **`502` bursts after one slow request**: `max_fails=1` marking every server down; check the error log for `no live upstreams`.
- **`upstream sent too big header`**: large cookies or JWTs; raise `proxy_buffer_size`.
- **`client intended to send too large body`**: uploads over `client_max_body_size` (default 1 MB), answered with `413`.
- **On RHEL, `connect() ... failed (13: Permission denied)` to the backend**: SELinux blocks nginx from connecting out; `sudo setsebool -P httpd_can_network_connect 1` ([[Web Servers & Reverse Proxy]]).
- **`if` inside `location`** in inherited configurations. It works for `return` and `rewrite` but behaves unexpectedly with most other directives; use `map` or separate locations.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A request to /api/slow returned 504 after 6 seconds. What happened?
> ```text
> "upstream_addr":"127.0.0.1:9002, 127.0.0.1:9001","upstream_status":"504, 504","request_time":6.006
> ```
> Two backends were tried, each timing out after the 3-second `proxy_read_timeout`: `proxy_next_upstream` retried the request on the second server. The user waited for both. Set `proxy_next_upstream off` (or `proxy_next_upstream_tries 1`) for requests that are slow by nature, or that must not run twice.

> [!output] Every request now fails with 502, even fast ones. The error log says this. Why?
> ```text
> [error] no live upstreams while connecting to upstream, client: 127.0.0.1, server: lab.test, request: "GET /api/x HTTP/1.1", upstream: "http://app/x"
> ```
> Passive health checks marked every server in the upstream as failed: after `max_fails` errors (timeouts count) within `fail_timeout`, nginx stops sending traffic to a server for `fail_timeout`. Slow requests timing out took the whole pool out. It recovers by itself after `fail_timeout`; the fix is the timeout or retry settings, not a restart.

> [!output] What does this curl result tell you about the server block that answered?
> ```text
> curl: (52) Empty reply from server
> ```
> The request matched the `default_server` catch-all, which ends with `return 444;`: nginx closes the connection without sending anything. The `Host` header did not match any `server_name`, which is what the catch-all is for.

---

## Self-Check Questions

> [!question]- 1. In what order does nginx choose a `location`?
> Exact `=` matches first. Otherwise it finds the longest matching prefix; if that prefix has `^~` it is used. Otherwise regular expressions are tried in file order and the first match wins; if none matches, the longest prefix is used.

> [!question]- 2. What is the difference between `proxy_pass http://app;` and `proxy_pass http://app/;` in `location /api/`?
> Without a URI part the original path is passed unchanged (`/api/users`). With one (even just `/`), the matched location prefix is replaced by it (`/users`).

> [!question]- 3. Which three settings enable keep-alive connections to an upstream?
> `keepalive N` in the `upstream` block, `proxy_http_version 1.1`, and `proxy_set_header Connection ""`.

> [!question]- 4. With `proxy_read_timeout 3s`, why can a request take 6 seconds before the `504`?
> `proxy_next_upstream` defaults to `error timeout`, so after the first backend times out nginx retries the request on the next one, which also times out.

> [!question]- 5. Why did a few slow requests cause `502 no live upstreams` for other users?
> Each server has `max_fails=1 fail_timeout=10s` by default: one failed (timed-out) request marks it unavailable for 10 seconds. When every server in the upstream is marked down, all requests fail until the timeout passes.

> [!question]- 6. What does `nginx -T` show that `nginx -t` does not?
> `-t` only checks the configuration. `-T` checks it and prints the complete effective configuration with every included file, showing exactly what nginx loads and where each part comes from.

---

## Quick Cheat Sheet

| Task | Command or directive |
| :--- | :--- |
| Check / show full config | `nginx -t` / `nginx -T` |
| Reload | `systemctl reload nginx` (or `nginx -s reload`) |
| Exact / prefix-stop / regex location | `location = /x` / `location ^~ /x/` / `location ~* \.png$` |
| File, then app | `try_files $uri $uri/ @app;` |
| Strip a prefix | `location /api/ { proxy_pass http://app/; }` |
| Upstream keep-alive | `keepalive 16;` + `proxy_http_version 1.1;` + `proxy_set_header Connection "";` |
| Standard proxy headers | `Host $host`, `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto $scheme` |
| No retries | `proxy_next_upstream off;` |
| Tolerate failures | `server 10.0.0.1:8080 max_fails=3 fail_timeout=10s;` |
| Catch-all server | `listen 80 default_server; server_name _; return 444;` |
| Body size | `client_max_body_size 50m;` |

---

## Connections

- **Parent:** [[D04 - Web Servers and Reverse Proxies]]
- **Before this:** [[Web Servers & Reverse Proxy]] (basics, SELinux and firewalld), [[HTTP in Depth for Operators]]
- **Next:** [[TLS Termination & Security Headers]]
- **Related:** [[Load Balancing, Health Checks & CDNs]] (the concepts behind upstreams), [[Debugging a Request Hop by Hop]]
- **Where this leads:** [[D09 - Kubernetes]] (ingress-nginx and Gateway API controllers use the same ideas)
