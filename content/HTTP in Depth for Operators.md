---
title: "HTTP in Depth for Operators"
parent: "[[D03 - Networking for DevOps]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "HTTP/2"
  - "HTTP/3"
  - "QUIC"
  - "HTTP caching headers"
tags: [devops, networking, http, http2, http3, quic, caching, curl]
category: DevOps Roadmap
verified: 2026-12-15
---

# HTTP in Depth for Operators

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Nearly every request in a modern system is HTTP: users to the load balancer, the load balancer to services, services to each other and to cloud APIs. [[HTTP Clients & File Transfers]] taught `curl` as a tool. This note is about the protocol itself, at the level an operator needs: what a request and response contain, which headers decide routing and caching, how HTTP/1.1, HTTP/2 and HTTP/3 differ on the wire, and how to read `curl -v` to see all of it. Every example runs against a local nginx you set up in section 0.

> [!abstract] What you will be able to do after this note
> - Read a raw HTTP request and response, and name what each header line does
> - Explain how the `Host` header lets one IP address serve many sites, and test a site before DNS points at it
> - Choose the right status code family when reading logs (`2xx`/`3xx`/`4xx`/`5xx`) and know who produced it
> - Explain keep-alive, HTTP/2 multiplexing and HTTP/3 over QUIC, and see which one `curl` used
> - Read and set caching headers (`Cache-Control`, `ETag`, `304 Not Modified`)
> - Know the headers proxies add (`X-Forwarded-For`, `Forwarded`, `Via`) and why you must not trust them blindly

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration (web servers, proxies); **5.3** Networking issues (`curl`, `nc`) |
> | **LFCS** | Networking: Monitor and troubleshoot networking; Implement reverse proxies and load balancers |
> | **CKA / CKAD** | Ingress and probes speak HTTP; status codes and headers appear in troubleshooting tasks |
> | **DevOps and platform roles** | Reading `curl -v`, access logs and proxy headers is daily incident work |

---

## 0. Set Up a Practice Area

On Ubuntu (`sudo dnf install nginx` on RHEL). The lab uses its own small certificate authority, so TLS works without warnings:

```bash
sudo apt install -y nginx
mkdir -p ~/lab-http && cd ~/lab-http

# A private CA and a certificate for app.lab.test (see TLS Certificates for what these do)
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 \
  -keyout ca.key -out ca.crt -subj "/CN=Lab Root CA"
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout app.key -out app.csr -subj "/CN=app.lab.test"
openssl x509 -req -in app.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 7 -out app.crt \
  -extfile <(printf "subjectAltName=DNS:app.lab.test,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth")

sudo mkdir -p /srv/lab && echo "hello from backend" | sudo tee /srv/lab/index.html
```

`/etc/nginx/conf.d/lab.conf` (replace `/home/you` with your home directory):

```nginx
server { listen 127.0.0.1:8080; server_name a.lab.test; location / { return 200 "site A\n"; } }
server { listen 127.0.0.1:8080; server_name b.lab.test; location / { return 200 "site B\n"; } }

server {
    listen 127.0.0.1:8443 ssl http2;        # nginx 1.25.1 and later: "listen ... ssl;" plus "http2 on;"
    server_name app.lab.test;
    ssl_certificate     /home/you/lab-http/app.crt;
    ssl_certificate_key /home/you/lab-http/app.key;
    location / {
        root /srv/lab;
        add_header Cache-Control "public, max-age=60";
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

> [!warning] Proxy variables
> If your shell has `http_proxy` or `https_proxy` set (common on company laptops), `curl` sends even `127.0.0.1` requests through the proxy. Run `unset http_proxy https_proxy` for the lab, or add `--noproxy '*'`.

---

## 1. What Is on the Wire

> [!model] Mental model: a request is a few lines of text, and Host picks the site
> An HTTP/1.1 request is readable text: a line with the method and path, header lines, a blank line, and an optional body; the response is a status line, headers and a body. The `Host` header names the site, which is how one IP address serves hundreds of them, and why `curl --resolve` can test a site before DNS points at it. HTTP/2 and HTTP/3 change how those messages travel, not what they mean.

HTTP/1.1 is plain text. You can type a request by hand:

```bash
printf 'GET / HTTP/1.1\r\nHost: b.lab.test\r\nConnection: close\r\n\r\n' | nc 127.0.0.1 8080
```

```text
HTTP/1.1 200 OK                          <- status line: version, code, reason
Server: nginx/1.24.0 (Ubuntu)            <- response headers
Date: Tue, 15 Dec 2026 13:25:06 GMT
Content-Type: text/plain
Content-Length: 7
Connection: close
                                         <- empty line: headers end here
site B                                   <- body
```

A request is the same shape: a request line (`GET /path HTTP/1.1`), headers, an empty line, an optional body. Everything else in this note is about what those headers mean.

### `Host`: many sites, one address

Both lab sites listen on the same IP and port. nginx picks the `server` block by the **`Host`** header:

```bash
curl -s http://127.0.0.1:8080/ -H "Host: a.lab.test"     # site A
curl -s http://127.0.0.1:8080/ -H "Host: b.lab.test"     # site B
```

This is **virtual hosting**, and it is how a load balancer or ingress serves hundreds of domains on one IP. For HTTPS, the server must choose a certificate before it has seen any HTTP header, so the client also sends the name in the TLS handshake: **SNI** (Server Name Indication). That is why `openssl s_client` needs `-servername`.

**Testing a site before DNS points at it**: `--resolve` makes curl connect to an address you choose while sending the right `Host` and SNI, exactly as a real client would after the DNS change:

```bash
curl -s --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/
# hello from backend
```

Use it before every DNS cutover or certificate change: it tests the new server with the real name, without touching DNS or `/etc/hosts`.

**Practice:**

- [ ] Set up the lab nginx and get both `site A` and `site B` from the same IP by changing only `Host`
- [ ] Type an HTTP/1.1 request by hand with `nc` and label every line of the response
- [ ] Find the ALPN lines in `curl -v` and see the connection re-used for a second URL
- [ ] Look at your browser's developer tools (Network tab, "Protocol" column) on three big sites and note which use `h2` and `h3`

---

## 2. Methods and Status Codes

| Method | Meaning | Safe to retry? |
| :--- | :--- | :--- |
| `GET`, `HEAD` | Read (`HEAD`: headers only) | Yes |
| `PUT`, `DELETE` | Replace, remove | Yes (idempotent) |
| `POST` | Create or "do something" | No, unless the API uses idempotency keys |
| `PATCH` | Change part of a resource | Depends on the API |
| `OPTIONS` | Ask what is allowed (used by browsers for CORS) | Yes |

Status codes, with the question an operator should ask for each:

| Code | Meaning | Who usually produced it? |
| :--- | :--- | :--- |
| `200`, `201`, `204` | Success | The application |
| `301`, `308` / `302`, `307` | Moved permanently / temporarily (`307`/`308` keep the method and body) | Proxy or application; check the `Location` header |
| `304` | Not modified: use your cached copy (section 4) | Web server or CDN |
| `400` | Malformed request | Application, or a proxy that dislikes a header |
| `401` / `403` | Not authenticated / not allowed | Application, auth proxy, WAF |
| `404` | No such path | Application, or a proxy with no matching route |
| `413` | Body too large | Often the proxy (`client_max_body_size` in nginx) |
| `429` | Rate limited | API gateway, CDN, or application |
| `499` | Client closed the connection (nginx only) | The client gave up: look for slow backends |
| `500` | Application crashed | The application: read its logs |
| `502` | Bad gateway: proxy got no valid answer from the backend | Proxy: backend down, refused, or reset the connection |
| `503` | Unavailable: no healthy backend, or overload | Proxy or application |
| `504` | Gateway timeout: backend too slow | Proxy: compare its timeout with the backend's response time |

> [!tip] 5xx from the proxy or from the app?
> A `502`, `503` or `504` usually comes from the **proxy in front**, which means the application may never have seen the request. Check the proxy's error log and its view of backend health before you look at the application. The `Server:` header and the error page's style often tell you which layer answered.

---

## 3. Connections: HTTP/1.1, HTTP/2, HTTP/3

```bash
curl -sv --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 \
  https://app.lab.test:8443/ https://app.lab.test:8443/ 2>&1 |
  grep -E '^\* (Connected|ALPN|SSL connection|using HTTP|Re-using)|^> GET|^< HTTP'
```

```text
* Connected to app.lab.test (127.0.0.1) port 8443
* ALPN: curl offers h2,http/1.1
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384 / X25519 / id-ecPublicKey
* ALPN: server accepted h2
* using HTTP/2
> GET / HTTP/2
< HTTP/2 200
* Re-using existing connection with host app.lab.test
> GET / HTTP/2
< HTTP/2 200
```

What you are seeing:

- **ALPN** (Application-Layer Protocol Negotiation) is how client and server agree on HTTP/2 inside the TLS handshake. Browsers only use HTTP/2 over TLS.
- **Re-using existing connection**: the second request skipped DNS, TCP and TLS entirely. That reuse (**keep-alive**) is the single biggest latency saving in HTTP.

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
| :--- | :--- | :--- | :--- |
| Transport | TCP | TCP | **QUIC** over UDP (port 443/udp) |
| Format | Text | Binary frames, compressed headers (HPACK) | Binary frames, QPACK |
| Requests per connection at once | One (browsers open about 6 connections per host) | Many, multiplexed as streams | Many, as independent streams |
| Head-of-line blocking | Per connection | One lost TCP packet stalls **all** streams | A lost packet stalls only its own stream |
| Encryption | Optional | Required in practice | Always (TLS 1.3 built in) |
| Typical use | Backends, simple tools, health checks | Browsers and gRPC; common between services | Browsers and mobile clients to CDNs and large sites |

Force a version to compare:

```bash
curl -s -o /dev/null -w '%{http_version} %{http_code}\n' --http1.1 \
  --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/
# 1.1 200
curl --version | grep -o HTTP3 || echo "this curl has no HTTP/3 support"
```

Ubuntu 24.04's `curl` is built without HTTP/3; newer builds (and Fedora's) support `--http3`. A server advertises HTTP/3 with an `Alt-Svc: h3=":443"` response header, and the browser switches to QUIC on a later request.

> [!note] What HTTP/3 means for operators
> QUIC runs over **UDP 443**. Firewalls and security groups that only open TCP 443 silently push clients back to HTTP/2, which works but hides the problem. Load balancers must support QUIC to terminate it. And `tcpdump` shows only encrypted UDP: even the stream structure is encrypted, so debugging moves to server-side logs and `qlog` traces.

**gRPC** runs on HTTP/2 with long-lived connections. One consequence worth remembering: an L4 load balancer spreads **connections**, not requests, so all of a client's gRPC calls can end up on one backend ([[Load Balancing, Health Checks & CDNs]]).

---

## 4. Caching Headers

Caching decides whether a request reaches your servers at all. The server says what may be cached; browsers, proxies and CDNs obey:

```bash
curl -sI --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/ |
  grep -iE 'cache-control|etag|last-modified'
# last-modified: Tue, 15 Dec 2026 13:25:06 GMT
# etag: "6b213fb2-13"
# cache-control: public, max-age=60
```

| `Cache-Control` value | Meaning |
| :--- | :--- |
| `max-age=60` | Fresh for 60 seconds; reuse without asking |
| `s-maxage=600` | Same, but only for shared caches (CDN, proxy) |
| `public` / `private` | Any cache may store it / only the user's browser |
| `no-cache` | Store it, but **revalidate** every time before use |
| `no-store` | Never store it (personal or sensitive data) |
| `immutable` | Will never change (for file names with a content hash, such as `app.3f9a1c.js`) |

When a cached copy is stale, the client **revalidates** with the `ETag` (a version tag) it got last time. If nothing changed, the answer is a body-less `304`:

```bash
ETAG=$(curl -sI --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/ |
  awk 'tolower($1)=="etag:" {print $2}' | tr -d '\r')
curl -s -o /dev/null -w '%{http_code} %{size_download} bytes\n' -H "If-None-Match: $ETAG" \
  --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/
# 304 0 bytes
```

Edit `/srv/lab/index.html` and run it again: the ETag changes and you get `200` with the new body.

> [!danger] Caching personal pages
> A `Cache-Control: public` on a page that contains a user's data lets a CDN serve one user's page to another. Responses that depend on cookies or authorization should be `private` or `no-store`. The `Vary` header (for example `Vary: Accept-Encoding`) tells caches which request headers change the response.

**Practice:**

- [ ] Use `--resolve` to fetch `https://app.lab.test:8443/` with certificate verification on
- [ ] Compare `--http1.1` with the default, and check whether your `curl` supports `--http3`
- [ ] Get a `304` with `If-None-Match`, then change the file and get a `200`
- [ ] Change `Cache-Control` to `no-store`, reload nginx and see the header change

---

## 5. Headers Proxies Add

When a request passes through a load balancer or reverse proxy, the backend sees the **proxy's** IP as the client. Proxies add headers so the original information survives:

| Header | Carries |
| :--- | :--- |
| `X-Forwarded-For: 203.0.113.9, 10.0.0.5` | Client IP, then each proxy's IP appended |
| `X-Forwarded-Proto: https` | The scheme the client used (the backend may only see plain HTTP) |
| `X-Forwarded-Host` | The original `Host` |
| `Forwarded: for=203.0.113.9;proto=https` | The standard (RFC 7239) form of all three; less common in practice |
| `Via: 1.1 proxy1` | Which proxies handled it |
| `X-Request-ID` / `traceparent` | An ID to follow one request through every log ([[D12 - Observability]]) |

> [!warning] Anyone can send `X-Forwarded-For`
> A client can put any IP it likes in `X-Forwarded-For`. Only trust the entries added by **your own** proxies: configure the application or the web server with the list of trusted proxy addresses (nginx `set_real_ip_from` plus `real_ip_header`), and take the rightmost untrusted address. Rate limits or allow-lists based on the leftmost value can be bypassed with one header.

Other headers worth recognising in an incident: `Strict-Transport-Security` (HSTS: browsers refuse plain HTTP for this domain from now on), `Location` (redirect target), `Retry-After` (with `429`/`503`), `Content-Encoding: gzip`/`br`, `Set-Cookie` (look for the `Secure`, `HttpOnly` and `SameSite` attributes).

---

## 6. What You Will Stumble Upon at Work

- **Redirect loops** (`ERR_TOO_MANY_REDIRECTS`): TLS ends at the load balancer, the backend sees plain HTTP and redirects to HTTPS, forever. Fix: the backend must trust `X-Forwarded-Proto`.
- **`502` after a deploy**: the proxy's keep-alive connection to the backend was closed by the backend at the same moment it was reused. Make the backend's idle timeout **longer** than the proxy's.
- **`413 Request Entity Too Large`** on uploads, from the proxy's body size limit, while the application allows more.
- **A CDN serving old content after a release**: long `max-age` on file names that do not change. Use content hashes in file names, or purge the CDN.
- **Every log line shows the load balancer's IP** as the client: the real IP is in `X-Forwarded-For` and the web server is not configured to use it.
- **HTTP/3 working for some users only**: UDP 443 blocked somewhere on their path; the browser falls back to HTTP/2.

---

## Self-Check Questions

> [!question]- 1. How does one IP address serve many HTTPS sites with different certificates?
> The client sends the host name twice: in the TLS handshake (SNI), so the server can pick the right certificate, and in the HTTP `Host` header, so the server can pick the right site.

> [!question]- 2. A user gets `504` from your site. Where do you look first?
> At the proxy or load balancer in front: `504` means it timed out waiting for the backend. Compare the proxy's timeout with how long the backend took (backend logs, slow queries).

> [!question]- 3. What problem does HTTP/2 solve, and what problem does HTTP/3 solve that HTTP/2 cannot?
> HTTP/2 multiplexes many requests over one TCP connection instead of one request at a time. But one lost TCP packet stalls every stream on that connection. HTTP/3 runs over QUIC on UDP, where a lost packet only stalls its own stream.

> [!question]- 4. What does `Cache-Control: no-cache` mean, and how does it differ from `no-store`?
> `no-cache` allows storing the response but requires revalidation with the server before each use (often answered with a cheap `304`). `no-store` forbids storing it at all.

> [!question]- 5. Why must you not trust the leftmost `X-Forwarded-For` address?
> The client can send any value in that header. Only addresses appended by your own trusted proxies are reliable, so take the rightmost address that was not added by a trusted proxy.

> [!question]- 6. What does `curl --resolve app.example.com:443:10.0.0.5` let you test?
> The server at `10.0.0.5` exactly as real clients will reach it after a DNS change, with the right `Host` header and SNI, without changing DNS or `/etc/hosts`.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Full request and response | `curl -v URL` |
| Headers only | `curl -sI URL` |
| Set Host / test before DNS | `-H "Host: name"` / `--resolve name:443:IP` |
| Force a version | `--http1.1`, `--http2`, `--http3` |
| Status and version only | `curl -s -o /dev/null -w '%{http_version} %{http_code}\n' URL` |
| Conditional request | `-H 'If-None-Match: "etag"'` |
| Follow redirects | `curl -sIL URL` |
| Raw HTTP by hand | `printf 'GET / HTTP/1.1\r\nHost: x\r\n\r\n' \| nc host 80` |
| Which certificate for this name | `openssl s_client -connect IP:443 -servername NAME` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[HTTP Clients & File Transfers]] (`curl` options), [[TCP-IP Stack]], [[TLS Certificates]]
- **Next:** [[DNS for Services & Service Discovery]]
- **Related:** [[Load Balancing, Health Checks & CDNs]] (proxy headers, connection reuse), [[Debugging a Request Hop by Hop]], [[REST APIs & CLI Tools in Python]] (the client side)
- **Where this leads:** [[D04 - Web Servers and Reverse Proxies]] (configuring all of this in nginx), [[D09 - Kubernetes]] (Ingress, probes)
