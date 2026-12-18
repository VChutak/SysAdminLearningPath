---
title: "Web Servers & Reverse Proxy"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
aliases:
  - "Web Servers & Reverse Proxy (nginx, HAProxy)"
  - "Web Servers and Reverse Proxy"
tags: [devops, linux, nginx, haproxy, reverse-proxy, load-balancing, web-server]
category: Linux Roadmap
verified: 2026-12-15
---

# Web Servers & Reverse Proxy (nginx, HAProxy)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node
> A **web server** serves content directly (static files, or handing requests to an application). A **reverse proxy** sits in front of one or more backend servers, accepting client requests on their behalf and forwarding them onward — the client never talks to the backend directly at all. **nginx** is the most common tool used for both roles simultaneously; **HAProxy** is a dedicated reverse proxy/load balancer, rarely used to serve content directly. Nearly every production web architecture beyond "one server, one app" involves at least one of these.

> [!abstract] What you will be able to do after this note
> - Explain the difference between a **web server** and a **reverse proxy**, and what TLS termination is
> - Write nginx **server blocks**, **`proxy_pass`** locations with forwarding headers, and an HTTP-to-HTTPS redirect
> - Configure an **HAProxy** frontend/backend with health checks and choose a balancing algorithm
> - Make it work on **RHEL:** firewalld services, SELinux booleans, file contexts and ports
> - Diagnose **502** and **504** errors and missing client IPs

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a web server objective as such, but SELinux tasks use web servers: `semanage fcontext`/`restorecon` for content, `semanage port` for a non-standard port, booleans, plus firewalld services |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration. Topics: web servers, reverse proxies and load balancers |
> | **LPIC-1 (v5.0)** | Not tested: web servers and proxies are LPIC-2 (topic 208) |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |

---

## 1. Web Server vs. Reverse Proxy: Two Different Jobs

> [!model] Mental model: one front door for many back rooms
> A web server answers requests itself, typically with files. A **reverse proxy** stands in front of applications: it accepts the client's connection, terminates TLS, picks a backend, forwards the request, and passes the answer back. Clients only ever see the proxy, which is why the backend needs headers like `X-Forwarded-For` to know the real client, and why a 502 or 504 means "the proxy could not get a good answer from the backend".

```flow
dir: right
title: A request through a reverse proxy
client | HTTPS to shop.example.com
-> TLS ends here
nginx or HAProxy | adds X-Forwarded-For
-> plain HTTP
app backends | 127.0.0.1:9001, :9002
```

| | Web server (serving directly) | Reverse proxy |
| :--- | :--- | :--- |
| What it does | Reads files from disk, or runs/talks to an app, and responds itself | Receives the request, forwards it to a backend, relays the backend's response back |
| Client's perspective | Talking directly to the thing that has the content | Talking to the proxy — has no idea what (or how many) backends exist behind it |
| Typical use | Serving static assets (images, CSS, JS), or fronting an app server directly | Load balancing across multiple backend instances, TLS termination, routing by hostname/path, hiding backend topology |

nginx is unusual in that it does **both** jobs well, often in the same configuration file — serving static files directly while reverse-proxying dynamic requests to an application server (Node.js, Gunicorn, PHP-FPM) running on a different port or host. HAProxy, by contrast, is built almost exclusively for the reverse-proxy/load-balancer role — it's rare to see it serving static files directly.

---

## 2. nginx: Core Concepts

### Server blocks (virtual hosts)
```nginx
# /etc/nginx/sites-available/example.com  (Debian/Ubuntu convention)
# or /etc/nginx/conf.d/example.com.conf   (RHEL-family convention)
server {
    listen 80;
    server_name example.com www.example.com;
    root /var/www/example.com;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }
}
```
A **server block** is nginx's term for what Apache calls a virtual host — one configuration unit, matched by `listen` port and `server_name` (the `Host:` header the client sent), letting one nginx instance serve entirely different content for different domains on the same IP address.

```bash
sudo ln -s /etc/nginx/sites-available/example.com /etc/nginx/sites-enabled/   # Ubuntu: enable via symlink
sudo nginx -t                    # TEST the configuration syntax before reloading -- always do this first
sudo systemctl reload nginx      # apply config changes WITHOUT dropping existing connections (unlike restart)
```

> [!warning] Always `nginx -t` before `reload`
> A syntax error in an nginx config file will cause `reload` (or `restart`) to fail outright, potentially leaving nginx either not running at all or running on the old configuration — `nginx -t` catches this **before** touching the live service, turning a potential outage into a simple "fix the typo and try again."

### Reverse proxying to a backend
```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```
`proxy_pass` is the core directive — any request matching this `location` block gets forwarded to the given backend address instead of being served by nginx directly. The `proxy_set_header` lines matter more than they might look: without them, the backend application sees **every single request as coming from nginx itself** (`127.0.0.1`), not from the real client — breaking anything that depends on knowing the actual client IP (rate limiting, logging, geolocation, abuse detection). `X-Forwarded-For` and `X-Real-IP` are the standard headers that carry the original client's address through the proxy.

### TLS termination
```nginx
server {
    listen 443 ssl;
    server_name example.com;
    ssl_certificate /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;
    # ... same location blocks as the plain-HTTP server above
}
server {
    listen 80;
    server_name example.com;
    return 301 https://$host$request_uri;    # redirect all plain HTTP to HTTPS
}
```
**TLS termination** means the proxy itself handles the HTTPS encryption/decryption, then talks to the backend over plain HTTP (usually fine, since that traffic stays on a private network or even the same host) — this is overwhelmingly the standard pattern, since it means certificates only need managing in one place (the proxy), not on every individual backend instance.

---

> [!lab] Lab `nginx-proxy`: Put nginx in front of an app
> An app runs on `127.0.0.1:8081`. Configure nginx so requests for `app.lab` on port 80 reach the app. Check with `curl -H 'Host: app.lab' http://localhost/`.
>
> ```bash
> lab setup nginx-proxy
> lab shell
> lab check nginx-proxy
> ```
>
> - [ ] Lab `nginx-proxy` passed

**Practice:**

- [ ] Configure an nginx `location` block to reverse-proxy to a simple local test application, and confirm `X-Forwarded-For` is being set correctly
- [ ] Set up nginx with TLS termination using a self-signed or Let's Encrypt certificate, and confirm plain HTTP redirects to HTTPS

## 3. HAProxy: Core Concepts

HAProxy's configuration is organized around four section types, and understanding what each one is for is most of understanding HAProxy itself:

```haproxy
# /etc/haproxy/haproxy.cfg

frontend http_front
    bind *:80
    default_backend web_servers

backend web_servers
    balance roundrobin
    server web1 192.168.1.10:8080 check
    server web2 192.168.1.11:8080 check
    server web3 192.168.1.12:8080 check
```

| Section | Purpose |
| :--- | :--- |
| `global` | Process-wide settings (logging, max connections, user/group to run as) |
| `defaults` | Shared settings inherited by every `frontend`/`backend` unless overridden |
| `frontend` | **Where traffic comes in** — bind address/port, and rules for routing to a backend |
| `backend` | **Where traffic goes out to** — the actual pool of real servers, and the load-balancing method |

`check` on each `server` line enables **active health checking** — HAProxy periodically probes each backend and automatically stops sending traffic to one that's failing, without any manual intervention. This is arguably HAProxy's single most valuable feature over a simpler proxy setup: a backend going down becomes a brief blip handled automatically, rather than every third request failing until a human notices and fixes it.

### Load balancing algorithms
```haproxy
balance roundrobin    # cycle through servers in order -- simple, even distribution
balance leastconn     # send to whichever server currently has the fewest active connections
balance source        # hash the client's source IP -- same client always lands on the same backend ("sticky" without cookies)
```

> [!note] `leastconn` is usually the better default for long-lived connections
> `roundrobin` assumes every request takes roughly the same amount of work — fine for typical quick web requests, but it can unevenly load servers if some connections are long-lived (websockets, large downloads, slow queries) while others are quick. `leastconn` actively accounts for current load rather than just taking turns, and is the generally recommended default for anything beyond simple, uniform request patterns.

### The stats page
```haproxy
frontend stats
    bind *:8404
    stats enable
    stats uri /stats
    stats refresh 10s
```
HAProxy's built-in real-time stats dashboard (showing each backend's health, connection counts, and response times at a glance) is one of its most practically useful features for day-to-day operations — genuinely worth enabling on any non-trivial deployment, usually restricted to an internal network or behind authentication rather than exposed publicly.

**Practice:**

- [ ] Install HAProxy, configure a `frontend`/`backend` pair load-balancing across two or three test servers, and confirm `balance roundrobin` distributes requests evenly
- [ ] Deliberately stop one backend server and confirm HAProxy's health check correctly removes it from rotation without any requests failing
- [ ] Enable HAProxy's stats page and use it to watch real traffic distribution live

---

## 4. nginx vs. HAProxy: When to Reach for Which

| | nginx | HAProxy |
| :--- | :--- | :--- |
| Can serve static files directly | Yes, very well | Not really its purpose |
| Load balancing sophistication | Good, adequate for most needs | More algorithms, more granular health-check tuning |
| TCP-level (not just HTTP) load balancing | Possible (`stream` module) | A core strength — built from the ground up for both TCP and HTTP |
| Typical role in an architecture | Often both the web server **and** the first proxy layer | Almost always purely a dedicated load balancer/proxy layer |

In practice, it's extremely common to see **both** in the same architecture: HAProxy as the outermost load balancer distributing traffic across multiple application servers, each of which runs nginx to serve static assets and reverse-proxy dynamic requests to the actual application process. Neither tool makes the other redundant — they solve overlapping but distinct problems, and combining them is a standard, not an unusual, pattern.

---

## 5. RHEL Specifics: SELinux and firewalld

On RHEL, nginx, Apache `httpd` and HAProxy run confined by SELinux. A configuration that works on Ubuntu can fail on RHEL with no error in your config, only a denial in the audit log. These are also classic RHCSA tasks (with `httpd`, the RHEL default web server):

```bash
# RHEL: install, start, open the firewall
sudo dnf install -y nginx            # or: httpd
sudo systemctl enable --now nginx
sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload

# 1. Proxy to a backend gives 502, and the error log says "(13: Permission denied) while connecting to upstream"
sudo setsebool -P httpd_can_network_connect on     # allow web servers/proxies to open outgoing connections

# 2. Serve content from a non-default directory (default is /var/www or /usr/share/nginx/html)
sudo semanage fcontext -a -t httpd_sys_content_t "/srv/www(/.*)?"
sudo restorecon -Rv /srv/www

# 3. Listen on a non-standard port (e.g. 8888)
sudo semanage port -a -t http_port_t -p tcp 8888
sudo firewall-cmd --permanent --add-port=8888/tcp && sudo firewall-cmd --reload

# Find the reason when something is denied
sudo ausearch -m AVC -ts recent
```
On Ubuntu, AppArmor doesn't confine nginx by default, and the firewall (`ufw`) is usually inactive: `sudo ufw allow 'Nginx Full'` when it is enabled. See [[SELinux]] and [[Firewall]].

**Practice:**

- [ ] Install nginx, create a server block for a test domain, and confirm it serves static content correctly

---

## 6. What You Will Stumble Upon at Work

- **"502 Bad Gateway" from nginx.** Means nginx itself is working fine, but the backend it's trying to `proxy_pass` to is unreachable, refusing connections, or crashed — check the backend application's own status and logs, not nginx's config, as the first step. Then read `/var/log/nginx/error.log`: on RHEL, `Permission denied while connecting to upstream` is SELinux (Section 5), not the backend.
- **"504 Gateway Timeout."** The backend is reachable but took too long to respond — check `proxy_read_timeout` (nginx) or the backend application's own performance, not a network problem between the proxy and client.
- **The backend application logging every single client request as coming from the same IP address.** Exactly Section 2's `X-Forwarded-For` issue — the backend needs to be configured to trust and read that header from its proxy, rather than using the raw TCP connection's source address.
- **A load balancer sending traffic to a server everyone knows is down.** Check whether health checks are actually configured and passing (`check` in HAProxy, or an nginx `upstream` block's own health-check module) — a load balancer with no health checking has no way to know a backend has failed short of the request itself failing.
- **Updating a certificate and having to restart every individual backend server.** The whole point of TLS termination at the proxy (Section 2) — if certificates are instead managed per-backend, that architectural choice is working against itself; centralizing TLS at the proxy layer is almost always the better long-term design.

---

## 7. Advanced / Troubleshooting

- **nginx `upstream` blocks**: group multiple backend addresses under a named pool (`upstream backend { server 10.0.0.1; server 10.0.0.2; }`) that a `proxy_pass http://backend;` directive can then reference — nginx's own equivalent of HAProxy's `backend` section, including basic load balancing and health-check directives (`max_fails`, `fail_timeout`).
- **WebSocket proxying**: requires explicit `proxy_set_header Upgrade $http_upgrade;` and `proxy_set_header Connection "upgrade";` in nginx — without these, a WebSocket connection's upgrade handshake fails silently, a frequently-hit gotcha when proxying real-time applications.
- **HAProxy ACLs**: pattern-matching rules (`acl is_api path_beg /api`) that let one `frontend` route different paths or hostnames to entirely different `backend` pools — HAProxy's equivalent of nginx's `location` block routing, with a more explicit, rule-based syntax.
- **Rate limiting**: both tools support it natively (`limit_req` in nginx, `stick-table` with rate tracking in HAProxy) — a first line of defense against abuse or accidental traffic spikes, implemented at the proxy layer rather than burdening every individual backend with its own rate-limiting logic.
- **Connection draining during a deploy**: gracefully taking a backend out of rotation (stop sending *new* connections, let *existing* ones finish) before actually stopping it — HAProxy supports this natively via its admin socket (`set server backend/web1 state drain`); achieving the same with nginx typically requires removing the backend from the config and reloading, a cruder but workable equivalent.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a web server and a reverse proxy?
> A web server answers requests itself; a reverse proxy forwards them to backends and relays the answers.

> [!question]- 2. What must you always run before reloading nginx?
> `nginx -t`, to test the configuration.

> [!question]- 3. Why set `X-Forwarded-For` in a proxy?
> So the backend learns the real client IP instead of seeing every request from the proxy.

> [!question]- 4. What does a 502 from nginx mean? A 504?
> 502: the backend couldn't be reached or failed. 504: the backend was reached but answered too slowly.

> [!question]- 5. On RHEL, nginx returns 502 and the error log says `Permission denied while connecting to upstream`. Fix?
> `setsebool -P httpd_can_network_connect on`.

> [!question]- 6. How do you serve web content from `/srv/www` on RHEL?
> `semanage fcontext -a -t httpd_sys_content_t "/srv/www(/.*)?"` then `restorecon -Rv /srv/www`.

> [!question]- 7. How do you let a web server listen on port 8888 on RHEL?
> `semanage port -a -t http_port_t -p tcp 8888` and open the port in firewalld.

> [!question]- 8. What does `check` do on an HAProxy `server` line?
> Enables health checks, so failed backends are taken out of rotation automatically.

> [!question]- 9. When is `leastconn` better than `roundrobin`?
> When connections have very different lengths (websockets, long downloads, slow queries).

> [!question]- 10. What is TLS termination, and why do it at the proxy?
> The proxy handles HTTPS and talks plain HTTP to backends, so certificates are managed in one place.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Test and reload nginx | `nginx -t && systemctl reload nginx` |
| Enable a site (Ubuntu) | `ln -s /etc/nginx/sites-available/SITE /etc/nginx/sites-enabled/` |
| Site config (RHEL) | `/etc/nginx/conf.d/SITE.conf` |
| Logs | `/var/log/nginx/access.log` · `/var/log/nginx/error.log` |
| Check HAProxy config | `haproxy -c -f /etc/haproxy/haproxy.cfg` |
| Open the firewall | `firewall-cmd --permanent --add-service=http --add-service=https` · `ufw allow 'Nginx Full'` |
| SELinux: allow proxying | `setsebool -P httpd_can_network_connect on` |
| SELinux: content dir / port | `semanage fcontext -a -t httpd_sys_content_t "/srv/www(/.*)?"` · `semanage port -a -t http_port_t -p tcp 8888` |
| Test from the client side | `curl -I http://HOST` · `curl -vk https://HOST` |

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[Firewall]], [[SELinux]], [[TLS Certificates]], [[HTTP Clients & File Transfers]], [[Network Configuration]], [[TCP/IP Stack]], [[Monitoring]], [[Packet Analysis]]
