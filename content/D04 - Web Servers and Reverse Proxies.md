---
title: "D04 - Web Servers and Reverse Proxies"
parent: "[[DevOps Roadmap]]"
order: 104
status: core-concept
track: devops
requires:
  - "[[09 - Service Management (systemd)]]"
  - "[[13 - Networking]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Configure, secure and debug nginx and its alternatives as reverse proxies, with TLS, rate limits, caching, useful logs and zero-downtime reloads."
---

# D04 - Web Servers and Reverse Proxies

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D03 - Networking for DevOps]] | **Next:** [[D05 - Containers in Depth]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> Almost every service sits behind nginx, HAProxy, Caddy, Envoy or a cloud load balancer. Configuring, securing and debugging them is daily DevOps work.

> [!abstract] Spine node
> Five notes, all tested in a lab with two small backends behind nginx 1.24, Caddy, HAProxy 2.8 and Envoy. Start with nginx configuration, then secure it with TLS and headers, protect and speed it up, compare the other proxies, and finish with logs and safe reloads.

## Before you start

Builds on (learn these first):

- [[09 - Service Management (systemd)]]
- [[13 - Networking]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Web Servers & Reverse Proxy]]
- [[TLS Certificates]]
- [[Creating New Services]]
- [[Checking Service Logs]]
- [[Reading & Filtering Logs]]
- [[Log Rotation]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| nginx: server blocks, locations, `proxy_pass`, upstreams, timeouts, retries | [[nginx Configuration in Depth]] |
| TLS termination, HTTP to HTTPS redirects, HSTS, security headers | [[TLS Termination & Security Headers]] |
| Rate limiting, caching and compression | [[Rate Limiting, Caching & Compression]] |
| Caddy automatic HTTPS; HAProxy and Envoy frontends, backends, health checks | [[Caddy, HAProxy & Envoy]] |
| Structured (JSON) access logs, incident queries, zero-downtime reloads | [[Access Logs & Zero-Downtime Reloads]] |

## Using AI here

Where it helps:

- Drafting a server block or HAProxy backend from a description
- Explaining an unfamiliar configuration you inherited
- Finding patterns in access logs: top clients, error spikes, slow paths

Keep it safe:

- Always run `nginx -t` (or the proxy's check) and test with `curl` before reloading
- Compare TLS settings with a current reference: models suggest outdated ciphers and protocols

## Certifications

- No dedicated exam

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[nginx Configuration in Depth]]: Read the structure of an nginx configuration: contexts, `include`, inheritance
1. [[TLS Termination & Security Headers]]: Decide where TLS terminates (edge, proxy, application) and whether to re-encrypt to the backend
1. [[Rate Limiting, Caching & Compression]]: Limit requests per client with `limit_req` and connections with `limit_conn`, and choose `burst` and `nodelay`
1. [[Caddy, HAProxy & Envoy]]: Write a Caddyfile that proxies to two backends with health checks and automatic HTTPS
1. [[Access Logs & Zero-Downtime Reloads]]: Define a JSON `log_format` with the upstream timing fields

## Capstone task

> [!example] Scenario
> A small shop runs two copies of its application on one server. Put a production-ready reverse proxy in front of them.

- [ ] Two backends behind an nginx upstream with keepalive, sensible timeouts and passive health checks
- [ ] A `default_server` that drops requests for unknown host names
- [ ] HTTPS with the Mozilla intermediate profile, an HTTP redirect, HSTS (short `max-age`) and security headers on every path, error pages included
- [ ] A rate limit on `/api/` returning 429, and a short cache with stale serving on a public page
- [ ] A JSON access log with upstream fields, covered by logrotate
- [ ] The same routing rebuilt in Caddy or HAProxy, with notes on what was easier or harder
- [ ] Proof: 500 requests during five reloads with zero errors, and one backend stopped with the site still answering

Done when you can stop a backend, break the config and rotate the logs without a single failed request, and show each from the JSON log.

### Check it

Download [verify-d04.sh](/labs/verify-d04.sh) and read it before running it. It reads nginx's configuration and sends test requests; check 7 reloads nginx five times while it sends 500 requests (`NO_RELOAD=1` skips that). Run it on the lab machine:

```bash
SITE=shop.lab.test HTTP=http://127.0.0.1 HTTPS=https://127.0.0.1 \
  CA=~/lab/ca.crt LOG=/var/log/nginx/access.json.log bash verify-d04.sh
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d04 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
