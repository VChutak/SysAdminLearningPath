---
title: "Caddy, HAProxy & Envoy"
parent: "[[D04 - Web Servers and Reverse Proxies]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Caddy"
  - "HAProxy"
  - "Envoy"
  - "Choosing a reverse proxy"
tags: [devops, caddy, haproxy, envoy, reverse-proxy, load-balancing]
category: DevOps Roadmap
verified: 2026-12-15
---

# Caddy, HAProxy & Envoy

**Parent:** [[D04 - Web Servers and Reverse Proxies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> nginx is not the only reverse proxy you will meet. **Caddy** gets HTTPS right with almost no configuration. **HAProxy** is the specialist load balancer, found in front of databases and large sites. **Envoy** is the API-driven proxy inside service meshes and many Kubernetes gateways. This note runs the same two backends behind each, so you can compare the configuration style, the defaults and the tools for looking inside.

> [!abstract] What you will be able to do after this note
> - Write a Caddyfile that proxies to two backends with health checks and automatic HTTPS
> - Route with HAProxy ACLs, add a request ID, deny by source, and reload without dropping connections
> - Read a static Envoy configuration (listener, route, cluster) and use its admin interface
> - Know which headers each proxy adds by default
> - Pick a proxy for a job and explain why

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |
> | **CKA / CKAD** | Ingress and Gateway API controllers are often Envoy, HAProxy or nginx underneath |
> | **DevOps and platform roles** | Reading an unfamiliar proxy's config during an incident |

---

## 0. Set Up a Practice Area

The backends are the two `echo.py` servers from [[nginx Configuration in Depth]] (ports 9001 and 9002, with `/healthz` and `/slow`). Install the proxies:

```bash
sudo apt install haproxy            # Ubuntu 24.04: HAProxy 2.8
# Caddy and Envoy: single static binaries from their GitHub releases
#   github.com/caddyserver/caddy/releases   (caddy_<ver>_linux_amd64.tar.gz)
#   github.com/envoyproxy/envoy/releases    (envoy-<ver>-linux-x86_64)
mkdir -p ~/lab-proxy && cd ~/lab-proxy
```

Each proxy below listens on its own port, so all can run next to nginx.

---

## 1. Caddy

> [!model] Mental model: the same three parts under different names
> Every reverse proxy has the same three parts: something that **accepts** connections, **rules** that choose where a request goes, and **pools** of backends with health checks. Caddy calls them site blocks, matchers and upstreams; HAProxy frontends, ACLs and backends; Envoy listeners, routes and clusters. Learn the parts once, and each new proxy is mostly vocabulary.

```layers
title: One concept, three vocabularies
accept connections | the concept ;; site block | Caddy ;; frontend | HAProxy ;; listener | Envoy
choose a destination | the concept ;; matcher | Caddy ;; ACL, use_backend | HAProxy ;; route | Envoy
pool of backends | the concept ;; upstreams | Caddy ;; backend | HAProxy ;; cluster | Envoy
```

```caddy
{
	http_port 9080
	https_port 9443
}

shop.lab.test {
	tls internal
	encode zstd gzip
	reverse_proxy 127.0.0.1:9001 127.0.0.1:9002 {
		lb_policy round_robin
		health_uri /healthz
		health_interval 5s
	}
	log {
		output stdout
		format json
	}
}
```

```bash
./caddy validate --config Caddyfile
XDG_DATA_HOME=$PWD/caddydata ./caddy run --config Caddyfile &
```

What those dozen lines did:

| Behaviour | Result in the lab |
| :--- | :--- |
| HTTPS | `tls internal` makes Caddy its own CA and issue a certificate. With a public name and no `tls` line, Caddy gets one from Let's Encrypt and renews it by itself |
| HTTP redirect | `curl -sI -H Host:shop.lab.test 127.0.0.1:9080/x` returns `308` to `https://shop.lab.test/x` |
| Proxy headers | Backend sees `X-Forwarded-For`, `X-Forwarded-Proto: https`, `X-Forwarded-Host` without any configuration |
| HTTP/2 | On by default over TLS |
| Logs | JSON, one object per request with status, duration and URI |

Trust the local CA to test:

```bash
curl -s --cacert caddydata/caddy/pki/authorities/local/root.crt \
     --resolve shop.lab.test:9443:127.0.0.1 https://shop.lab.test:9443/ -o /dev/null -w '%{http_version} %{http_code}\n'
# 2 200
```

The internal leaf certificate lasts 12 hours and is renewed automatically, which is a useful demonstration that short certificates are not a burden once renewal is automated ([[TLS Automation, ACME & mTLS]]).

Notes for real use: Caddy reloads with `caddy reload --config Caddyfile` (graceful), keeps its certificates and keys under its data directory (back it up or share it between nodes), and has a JSON admin API on `localhost:2019`. Choose Caddy for small and medium sites, internal tools and anything where "HTTPS just works" matters more than fine tuning.

**Practice:**

- [ ] Run Caddy with the Caddyfile above and check the redirect, the certificate issuer and the forwarded headers
- [ ] Stop one backend and watch Caddy's health check remove it
- [ ] Write one paragraph: which proxy would you pick for a small company's website, and why?

---

## 2. HAProxy

```haproxy
global
    master-worker
    log stdout format raw local0

defaults
    mode http
    log global
    option httplog
    timeout connect 3s
    timeout client  30s
    timeout server  30s

frontend web
    bind 127.0.0.1:8100
    acl is_api   path_beg /api/
    acl is_admin hdr(host) -i admin.lab.test
    acl office   src 127.0.0.0/8
    http-request deny deny_status 403 if is_admin !office
    http-request set-header X-Request-ID %[uuid()]
    use_backend api if is_api
    default_backend web

backend api
    server a1 127.0.0.1:9001 check

backend web
    option httpchk GET /healthz
    server w1 127.0.0.1:9002 check inter 2s fall 3 rise 2
```

```bash
haproxy -c -f haproxy.cfg                      # check: "Configuration file is valid"
haproxy -f haproxy.cfg -D -p hap.pid
```

The HAProxy model: **frontends** accept connections, **ACLs** are named conditions, **backends** are server pools. Rules read like sentences: `use_backend api if is_api`, `deny if is_admin !office`.

```bash
curl -s 127.0.0.1:8100/api/x | grep -i port       # served by 9001
curl -s 127.0.0.1:8100/other | grep -i port       # served by 9002
curl -s 127.0.0.1:8100/x | grep -i x-request-id   # x-request-id: 6f1c...-uuid
curl -s -o /dev/null -w '%{http_code}\n' -H Host:admin.lab.test 127.0.0.1:8100/
# 200 (from 127.0.0.0/8); change office to 10.0.0.0/8 and reload: 403
```

Reload without dropping connections: the master process starts new workers with the new config, and old workers finish their connections:

```bash
kill -USR2 "$(cat hap.pid)"
# [NOTICE] ... Reloading HAProxy
# [NOTICE] ... Loading success.
```

With the packaged service, `sudo systemctl reload haproxy` does the same. Each request produces one `httplog` line with timers (`Tq/Tw/Tc/Tr/Ta`), status, bytes, the frontend, backend and server names, and the termination state, which tells you whether the client, the server or a timeout ended the request.

Choose HAProxy for high-traffic load balancing, TCP proxying (databases, MQTT, any port), detailed health checks, and when you need its statistics page (`stats enable` in a frontend) or runtime API to drain servers.

**Practice:**

- [ ] Run HAProxy, test the three ACLs, then reload with `USR2` after changing `office`
- [ ] Add a `stats` frontend to HAProxy and open it in a browser

---

## 3. Envoy

Envoy is configured in YAML (or over an API, which is how service meshes drive it). A minimal static configuration:

```yaml
static_resources:
  listeners:
  - name: web
    address: { socket_address: { address: 127.0.0.1, port_value: 10000 } }
    filter_chains:
    - filters:
      - name: envoy.filters.network.http_connection_manager
        typed_config:
          "@type": type.googleapis.com/envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager
          stat_prefix: ingress
          route_config:
            virtual_hosts:
            - name: app
              domains: ["*"]
              routes:
              - match: { prefix: "/" }
                route:
                  cluster: app
                  timeout: 3s
                  retry_policy: { retry_on: "5xx,connect-failure", num_retries: 2 }
          http_filters:
          - name: envoy.filters.http.router
            typed_config:
              "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router
  clusters:
  - name: app
    type: STATIC
    lb_policy: LEAST_REQUEST
    load_assignment:
      cluster_name: app
      endpoints:
      - lb_endpoints:
        - endpoint: { address: { socket_address: { address: 127.0.0.1, port_value: 9001 } } }
        - endpoint: { address: { socket_address: { address: 127.0.0.1, port_value: 9002 } } }
    health_checks:
    - timeout: 1s
      interval: 5s
      unhealthy_threshold: 2
      healthy_threshold: 1
      http_health_check: { path: /healthz }
admin:
  address: { socket_address: { address: 127.0.0.1, port_value: 9901 } }
```

```bash
./envoy --mode validate -c envoy.yaml        # "configuration 'envoy.yaml' OK"
./envoy -c envoy.yaml --log-level warn &
```

The vocabulary maps to nginx: **listener** = `listen`, **route** = `location`, **cluster** = `upstream`, **endpoint** = `server`. **Filters** are the plugins that do the work (the HTTP connection manager, then the router).

```bash
curl -s 127.0.0.1:10000/slow -o /dev/null -w '%{http_code} %{time_total}\n'   # 504 3.0...
curl -s 127.0.0.1:9901/clusters | grep health_flags    # ...::health_flags::healthy
curl -s 127.0.0.1:9901/stats | grep 'cluster.app.upstream_rq_2xx'
```

> [!warning] Envoy's default headers
> Envoy adds `x-request-id`, `x-forwarded-proto` and `x-envoy-expected-rq-timeout-ms`, but in this setup it did **not** add `X-Forwarded-For`. Set `use_remote_address: true` on the connection manager when Envoy is the edge, or the backend never learns the client address. Never expose the admin port beyond localhost: it can shut Envoy down.

Choose Envoy when you need dynamic configuration from a control plane, rich retries and circuit breaking, gRPC, and detailed metrics: in practice, through Istio, Envoy Gateway, Contour or a cloud gateway rather than hand-written YAML ([[Container Networking, Service Meshes & Zero Trust]]).

---

## 4. Side by Side

| | nginx | Caddy | HAProxy | Envoy |
| :--- | :--- | :--- | :--- | :--- |
| Strength | Web server and proxy in one, everywhere | Automatic HTTPS, simple config | Load balancing, TCP, health checks | Dynamic config, observability, meshes |
| Config | Directives in blocks | Caddyfile or JSON | Sections with ACLs | YAML or xDS API |
| Serves static files | Yes, very fast | Yes | No | No |
| Automatic certificates | No (certbot or lego) | Yes | Since 3.2 (built-in ACME client); older versions use certbot | No (control plane or cert-manager) |
| `X-Forwarded-For` by default | No, set it | Yes | `option forwardfor` | Needs `use_remote_address` |
| Reload | `nginx -s reload` | `caddy reload` | master `USR2` | Hot restart or xDS updates |
| Look inside | Logs, `stub_status` | Admin API, metrics | Stats page, runtime API | Admin `/clusters`, `/stats`, metrics |

Rule of thumb: nginx or Caddy at the edge of a small setup; HAProxy when load balancing is the job; Envoy when a platform manages the proxies for you. In an incident the important skill is not loving one of them but finding, in any of them, the routing rule, the timeout and the health-check state.

**Practice:**

- [ ] Run Envoy, call `/slow`, and find the timeout and retries in `/stats`
- [ ] Look for `x-forwarded-for` at the backend behind each of the four proxies, and fix the ones without it

---

## 5. What You Will Stumble Upon at Work

- **A Kubernetes ingress controller** that is nginx, HAProxy, Traefik or Envoy underneath; its annotations map to the directives in these notes.
- **HAProxy in front of PostgreSQL or Redis** in `mode tcp`, with a health check that asks which node is primary.
- **"The client IP is wrong"** behind Envoy: missing `use_remote_address` or `xff_num_trusted_hops`.
- **Envoy 503 with `UH` or `UF` in the access log**: no healthy upstream, or upstream connection failure. Envoy's response flags are the fastest diagnosis tool it has.
- **A Caddy server that cannot get a certificate** because port 80 is blocked or DNS points elsewhere; Caddy's log says which challenge failed.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A request to Caddy on the plain HTTP port gave this. What did Caddy do and why?
> ```text
> HTTP/1.1 308 Permanent Redirect
> Location: https://shop.lab.test/x
> ```
> Automatic HTTPS: Caddy redirects every HTTP request for a site it serves over TLS. 308 (unlike 301) keeps the method and body. The redirect points to the standard port 443, not the lab's 9443, so in a lab on nonstandard ports you follow it by hand.

> [!output] An app behind Envoy logs this request. What is missing, and what does that break?
> ```text
> x-request-id: 1f0c...
> x-forwarded-proto: http
> x-envoy-expected-rq-timeout-ms: 3000
> ```
> There is no `X-Forwarded-For`, so the app sees Envoy's address as the client: rate limits, logs and geo rules all use the wrong IP. Set `use_remote_address: true` on the HTTP connection manager when Envoy is the edge.

---

## Self-Check Questions

> [!question]- 1. What does Caddy do automatically that nginx needs certbot for?
> It obtains certificates (from Let's Encrypt, or its internal CA with `tls internal`), renews them, and redirects HTTP to HTTPS, all with no extra configuration.

> [!question]- 2. In HAProxy, what are ACLs, and how do they combine?
> Named conditions on the request (path, header, source address and so on). Rules use them with `if` and `unless`; listing several means AND, `!` negates, and `||` means OR.

> [!question]- 3. How does HAProxy reload without dropping connections in master-worker mode?
> The master gets `USR2`, starts new workers with the new configuration, and tells the old workers to stop accepting connections; they exit after their current connections finish.

> [!question]- 4. Map Envoy's listener, route, cluster and endpoint to nginx.
> Listener to `listen` in a `server` block, route to `location` (with `proxy_pass`), cluster to `upstream`, endpoint to a `server` line inside the upstream.

> [!question]- 5. A backend behind Envoy always sees the proxy's IP. What is missing?
> `X-Forwarded-For` handling: set `use_remote_address: true` on the HTTP connection manager at the edge (and `xff_num_trusted_hops` if other proxies are in front).

> [!question]- 6. Name a case for each: Caddy, HAProxy, Envoy.
> Caddy: a small site or internal tool needing easy HTTPS. HAProxy: high-traffic HTTP or TCP load balancing, such as in front of a database cluster. Envoy: services in a mesh or gateway controlled by a platform, needing retries, circuit breaking and detailed metrics.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Caddy check / run / reload | `caddy validate`, `caddy run`, `caddy reload --config Caddyfile` |
| Caddy format file | `caddy fmt --overwrite Caddyfile` |
| HAProxy check | `haproxy -c -f /etc/haproxy/haproxy.cfg` |
| HAProxy reload | `systemctl reload haproxy` or `kill -USR2 <master pid>` |
| HAProxy runtime API | `echo "show servers state" \| socat stdio /run/haproxy/admin.sock` |
| Envoy check | `envoy --mode validate -c envoy.yaml` |
| Envoy health of upstreams | `curl -s localhost:9901/clusters \| grep health_flags` |
| Envoy counters | `curl -s localhost:9901/stats \| grep upstream_rq` |

---

## Connections

- **Parent:** [[D04 - Web Servers and Reverse Proxies]]
- **Before this:** [[nginx Configuration in Depth]], [[Load Balancing, Health Checks & CDNs]]
- **Next:** [[Access Logs & Zero-Downtime Reloads]]
- **Related:** [[TLS Automation, ACME & mTLS]] (what Caddy automates), [[Container Networking, Service Meshes & Zero Trust]] (Envoy as sidecar)
- **Where this leads:** [[D09 - Kubernetes]] (Ingress and Gateway API controllers)
