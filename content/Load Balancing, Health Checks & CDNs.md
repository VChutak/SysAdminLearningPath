---
title: "Load Balancing, Health Checks & CDNs"
parent: "[[D03 - Networking for DevOps]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Load balancing"
  - "L4 vs L7"
  - "Connection draining"
  - "CDN"
tags: [devops, networking, load-balancing, haproxy, health-checks, cdn, caching]
category: DevOps Roadmap
verified: 2026-12-15
---

# Load Balancing, Health Checks & CDNs

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A load balancer is what makes "one server" into "a service": it spreads requests across instances, stops sending traffic to broken ones, and lets you take an instance out for a deploy without users noticing. A CDN does the same at the edge of the internet, serving cached content close to users. This note explains the concepts with a real HAProxy in front of three small backends: you kill one, drain one, and watch what clients see. The configuration of nginx and HAProxy as products is in [[D04 - Web Servers and Reverse Proxies]]; here the subject is the behaviour.

> [!abstract] What you will be able to do after this note
> - Explain the difference between L4 and L7 load balancing and when each is used
> - Choose a balancing algorithm (round robin, least connections, hashing) for a workload
> - Design active and passive health checks, and explain liveness versus readiness
> - Drain an instance before a deploy, and explain why connections must be allowed to finish
> - Keep the client's IP address visible behind a load balancer (`X-Forwarded-For`, PROXY protocol)
> - Explain what a CDN caches, how anycast routes users to the nearest edge, and how to purge

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration: load balancers |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |
> | **CKA** | Services, kube-proxy, Ingress; probes |
> | **DevOps and platform roles** | Zero-downtime deploys depend on health checks and draining |

---

## 0. Set Up a Practice Area

```bash
sudo apt install -y haproxy socat        # RHEL: sudo dnf install haproxy socat
sudo systemctl disable --now haproxy     # we run our own copy
mkdir -p ~/lab-lb && cd ~/lab-lb
```

`backend.py`, a tiny backend that says who it is and which client address it was told about:

```python
"""Tiny backend: answers with its own name and the client headers it saw."""

import http.server
import sys

NAME, PORT = sys.argv[1], int(sys.argv[2])
HOST = sys.argv[3] if len(sys.argv) > 3 else "127.0.0.1"

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/healthz":
            body = b"ok\n"
        else:
            body = f"{NAME} xff={self.headers.get('X-Forwarded-For')}\n".encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass

http.server.ThreadingHTTPServer((HOST, PORT), H).serve_forever()
```

`haproxy.cfg`:

```text
global
    stats socket /home/you/lab-lb/haproxy.sock mode 600 level admin
defaults
    mode http
    timeout connect 2s
    timeout client 30s
    timeout server 30s
frontend web
    bind 127.0.0.1:8000
    option forwardfor
    default_backend app
backend app
    balance roundrobin
    option httpchk GET /healthz
    http-check expect status 200
    default-server inter 1s fall 2 rise 2
    server app1 127.0.0.1:9001 check
    server app2 127.0.0.1:9002 check
    server app3 127.0.0.1:9003 check
```

```bash
for i in 1 2 3; do python3 backend.py app$i 900$i & done
haproxy -c -f haproxy.cfg && haproxy -D -f haproxy.cfg -p haproxy.pid
for i in 1 2 3 4; do curl -s 127.0.0.1:8000/; done
# app1 xff=127.0.0.1
# app2 xff=127.0.0.1
# app3 xff=127.0.0.1
# app1 xff=127.0.0.1
```

---

## 1. L4 or L7

> [!model] Mental model: L4 sees connections, L7 sees requests
> A layer 4 balancer forwards **connections**: it only knows addresses and ports, so it is fast and protocol-agnostic. A layer 7 balancer understands **requests**: it can route by host, path or header, retry, and add headers, because it terminates the connection. Either way it should only send traffic to backends that pass health checks, and drain a backend before it is taken away.

| | Layer 4 (transport) | Layer 7 (application) |
| :--- | :--- | :--- |
| Sees | IP addresses and ports, TCP or UDP | Full HTTP: host, path, headers, cookies |
| Balances | **Connections** | **Requests** |
| TLS | Passes it through (or terminates it without reading HTTP) | Terminates it to read the request |
| Can route by | Port | Host, path, header, method |
| Can do | Very high throughput, any protocol (databases, MQTT, SMTP) | Retries, redirects, header changes, rate limits, WAF, caching |
| Examples | AWS NLB, LVS/IPVS, HAProxy `mode tcp`, kube-proxy | AWS ALB, nginx, HAProxy `mode http`, Envoy, Traefik, Ingress controllers |

> [!example] Why gRPC needs L7
> gRPC sends many requests over one long-lived HTTP/2 connection ([[HTTP in Depth for Operators]]). An L4 balancer places that **connection** on one backend once, so all of a client's requests go there and the other backends sit idle. An L7 balancer that understands HTTP/2 spreads the individual requests.

**Practice:**

- [ ] Run the three backends and HAProxy; confirm the round-robin order

---

## 2. Algorithms

| Algorithm | How it picks | Good for |
| :--- | :--- | :--- |
| Round robin | Next one in turn (weights allowed) | Equal backends, short similar requests: the default |
| Least connections | The one with the fewest open connections | Requests of very different length, long-lived connections, WebSockets |
| Random of two (power of two choices) | Pick two at random, take the less loaded | Large fleets with many load balancers (Envoy, nginx `random two`) |
| Hash of source IP / URL / header | The same key always goes to the same backend | Caches (same URL to the same cache), simple "stickiness" |
| Consistent hashing | Hashing where adding a backend moves only a small part of the keys | Cache clusters, sharded services |

**Sticky sessions** (a cookie that pins a user to one backend) keep a server-side session working, at the cost of uneven load and of sessions lost when that backend dies. The better fix is to keep session state outside the instances (a database or Redis), so any instance can serve any request.

---

## 3. Health Checks

A load balancer is only as good as its knowledge of which backends work. Kill one backend and watch:

```bash
pkill -f "backend.py app2"
sleep 3
for i in 1 2 3 4; do curl -s 127.0.0.1:8000/; done
# app3 xff=127.0.0.1
# app1 xff=127.0.0.1
# app3 xff=127.0.0.1
# app1 xff=127.0.0.1
echo "show stat" | socat stdio haproxy.sock | cut -d, -f1,2,18 | grep '^app'
# app,app1,UP
# app,app2,DOWN
# app,app3,UP
# app,BACKEND,UP
```

With `inter 1s fall 2`, two failed checks one second apart marked `app2` down; with `rise 2`, it needs two good checks to come back. Requests sent in the seconds **before** detection may still fail: tune `inter` and `fall` to how much of that you can accept.

| Type | How | Notes |
| :--- | :--- | :--- |
| **Active** | The balancer requests `/healthz` every few seconds | Finds dead backends even with no traffic |
| **Passive** (outlier detection) | The balancer counts real request errors and ejects bad backends | Finds "up but returning 500s" |
| TCP check | Can I connect? | Proves almost nothing: a hung application still accepts connections |

What a health endpoint should check:

| Check | Question | What failing means |
| :--- | :--- | :--- |
| **Liveness** | Is the process alive and not deadlocked? | Restart it (Kubernetes `livenessProbe`) |
| **Readiness** | Can it serve traffic **right now**? (started up, caches warm, not shutting down) | Stop sending it traffic, but do not restart it (Kubernetes `readinessProbe`, load balancer checks) |

> [!warning] Do not check your dependencies in the health endpoint
> If every instance's `/healthz` checks the database, a short database problem marks **every** instance unhealthy at once, and the load balancer has nowhere to send traffic: a partial outage becomes a full one. Health checks should test the instance itself. Report dependency problems through metrics and alerts instead.

**Practice:**

- [ ] Kill one backend and measure how long until HAProxy marks it `DOWN`; change `inter` and `fall` and measure again
- [ ] Start it again and watch `rise` bring it back
- [ ] Make `/healthz` return `503` in one backend (edit `backend.py`) and see it removed while it still answers `/`

---

## 4. Draining and Zero-Downtime Deploys

Removing an instance abruptly breaks the requests it is handling. **Draining** stops new work but lets current work finish:

```bash
echo "set server app/app3 state drain" | socat stdio haproxy.sock
for i in 1 2 3; do curl -s 127.0.0.1:8000/; done      # only app1 now (app2 is still down)
echo "show stat" | socat stdio haproxy.sock | cut -d, -f1,2,18 | grep '^app'
# app,app1,UP
# app,app2,DOWN
# app,app3,DRAIN
echo "set server app/app3 state ready" | socat stdio haproxy.sock
```

The same sequence, whatever the platform, is how a rolling deploy avoids errors:

1. Mark the instance not ready (drain, deregister, fail readiness).
2. Wait for in-flight requests to finish (the **deregistration delay** on AWS target groups, `terminationGracePeriodSeconds` in Kubernetes).
3. Stop the process with `SIGTERM`, and have it finish open requests before exiting ([[Process Signals & Killing Processes]]).
4. Deploy, start, wait until the health check passes.
5. Mark it ready; move to the next instance.

> [!tip] The Kubernetes race
> When a pod is deleted, endpoint removal and `SIGTERM` happen **at the same time**, so the pod can get new requests after it started shutting down. The usual fix is a short `preStop` sleep (a few seconds) before the application begins its shutdown.

**Practice:**

- [ ] Drain a backend with the runtime API and confirm it gets no new requests

---

## 5. Keeping the Client's Address

Behind a load balancer, the backend sees the balancer's address. The backend above printed `xff=127.0.0.1` because `option forwardfor` added `X-Forwarded-For` ([[HTTP in Depth for Operators]] explains which entries to trust).

For L4 balancing, where no HTTP header can be added, the **PROXY protocol** sends one extra line at the start of the TCP connection with the original addresses (`send-proxy` on HAProxy servers, `proxy_protocol` in nginx `listen`). Both ends must agree: a backend not expecting it sees garbage, and one expecting it rejects connections without it.

A third option, **direct server return** or transparent proxying, keeps the real source IP on the packets; it needs network-level setup and is mostly found in L4 balancers like IPVS.

**Practice:**

- [ ] Change `balance roundrobin` to `balance leastconn` and to `balance source`; explain the difference you see

---

## 6. CDNs and Edge Caching

A CDN (Cloudflare, Fastly, Akamai, CloudFront) is a global network of caching reverse proxies. Users connect to the nearest **edge** location; the edge answers from its cache or fetches from your **origin**.

| Concept | Meaning |
| :--- | :--- |
| **Anycast** | The same IP address is announced from every edge location; internet routing (BGP) delivers each user to the nearest one. Also used by public DNS resolvers like `1.1.1.1` |
| Cache hit / miss | Answered by the edge / fetched from the origin. Look for headers like `X-Cache: HIT`, `CF-Cache-Status`, `Age` |
| Cache key | What makes two requests "the same": usually host + path + query; cookies and headers only if configured |
| TTL | From `Cache-Control: s-maxage` / `max-age`, or CDN rules |
| Purge / invalidation | Remove content before its TTL ends; prefer versioned file names so you rarely need it |
| Origin shield | One middle cache layer, so many edges do not all hit the origin at once |
| Edge features | TLS termination, HTTP/3, DDoS absorption, WAF, rate limiting, redirects, small edge functions |

Cache **static** content for a long time with hashed file names (`app.3f9a1c.js` with `Cache-Control: public, max-age=31536000, immutable`), and **HTML** briefly or not at all, so a deploy shows up at once.

> [!danger] Lock the origin down
> If the origin is also reachable directly, attackers bypass the CDN's DDoS protection and WAF. Allow only the CDN's address ranges in the origin's firewall or security group, or use an authenticated tunnel (Cloudflare Tunnel, CloudFront origin access control).

**Practice:**

- [ ] Look at the response headers of a large website and find its CDN's cache headers (`curl -sI https://...`)

---

## 7. What You Will Stumble Upon at Work

- **Errors during every deploy**: no draining, no `preStop` delay, or an application that exits on `SIGTERM` without finishing requests.
- **All instances "unhealthy" at once** because the health check calls the database.
- **One backend overloaded** while others idle: long-lived connections (gRPC, WebSockets, database pools) balanced at L4, or sticky sessions.
- **`502` spikes** from the load balancer reusing a keep-alive connection the backend just closed: backend idle timeout shorter than the balancer's.
- **Logs full of the load balancer's IP**: `X-Forwarded-For` or the PROXY protocol not configured on the backend.
- **A CDN serving a user's private page to someone else**: personal pages marked cacheable.
- **Health check flapping** (up, down, up) during load spikes: the check times out under load. Use `rise`/`fall` and a check that is cheap to answer.

---

## Self-Check Questions

> [!question]- 1. What is the difference between an L4 and an L7 load balancer?
> L4 balances TCP or UDP connections using addresses and ports, without reading the content. L7 reads HTTP and balances individual requests, so it can route by host, path or header, retry, and modify headers.

> [!question]- 2. Why should a readiness check not test the database?
> If the database has a brief problem, every instance fails its check at once and the load balancer removes them all, turning a partial outage into a complete one. Check the instance itself and monitor dependencies separately.

> [!question]- 3. What does draining an instance do, and why is it needed for deploys?
> It stops new requests or connections from going to the instance while letting the ones in progress finish. Without it, stopping an instance breaks every request it is handling.

> [!question]- 4. When is least-connections better than round robin?
> When requests or connections vary a lot in duration (long uploads, WebSockets, slow queries): round robin keeps sending new work to a backend already busy with long requests.

> [!question]- 5. How does a backend behind an L4 load balancer learn the client's IP address?
> Through the PROXY protocol, which the balancer sends at the start of the TCP connection, or by keeping the original source address with direct server return or transparent proxying. `X-Forwarded-For` only works at L7.

> [!question]- 6. What is anycast, and why do CDNs use it?
> One IP address announced from many locations, so internet routing sends each user to the nearest one. CDNs use it to send users to the closest edge and to spread attack traffic across the whole network.

---

## Quick Cheat Sheet

| Task | Command or setting |
| :--- | :--- |
| Check HAProxy config | `haproxy -c -f haproxy.cfg` |
| Backend status | `echo "show stat" \| socat stdio SOCKET` |
| Drain / restore a server | `set server BACKEND/SRV state drain` / `state ready` |
| Mark a server in maintenance | `set server BACKEND/SRV state maint` |
| HTTP health check | `option httpchk GET /healthz` + `http-check expect status 200` |
| Check timing | `default-server inter 1s fall 2 rise 2` |
| Add client IP header | `option forwardfor` |
| Algorithms | `balance roundrobin` / `leastconn` / `source` / `uri` |
| CDN cache status | `curl -sI URL \| grep -iE 'cache\|age'` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[Web Servers & Reverse Proxy]] (nginx and HAProxy basics), [[HTTP in Depth for Operators]], [[TLS Automation, ACME & mTLS]]
- **Next:** [[Container Networking, Service Meshes & Zero Trust]]
- **Related:** [[DNS for Services & Service Discovery]] (DNS-based balancing and its limits), [[Process Signals & Killing Processes]] (graceful shutdown)
- **Where this leads:** [[D04 - Web Servers and Reverse Proxies]] (the configuration in depth), [[D09 - Kubernetes]] (Services, Ingress, probes), [[D10 - GitOps and Deployment Strategies]] (rolling, blue-green and canary deploys)
