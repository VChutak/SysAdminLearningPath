---
title: "TLS Termination & Security Headers"
parent: "[[D04 - Web Servers and Reverse Proxies]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "HSTS"
  - "nginx TLS configuration"
  - "Security headers"
  - "TLS termination"
tags: [devops, nginx, tls, hsts, security-headers, csp, hardening]
category: DevOps Roadmap
verified: 2026-12-15
---

# TLS Termination & Security Headers

**Parent:** [[D04 - Web Servers and Reverse Proxies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The reverse proxy is where TLS usually ends and where the browser-facing security policy is set. A good TLS configuration is short and boring: modern protocols, a standard cipher list, a redirect from HTTP, and HSTS. Security headers then tell browsers what the site may do. This note builds both in nginx, checks them with `curl` and `openssl`, and shows the `add_header` trap that silently removes every security header from part of a site.

> [!abstract] What you will be able to do after this note
> - Decide where TLS terminates (edge, proxy, application) and whether to re-encrypt to the backend
> - Write an nginx TLS configuration from the Mozilla guidelines and explain each line
> - Redirect HTTP to HTTPS correctly, and turn on HSTS without locking yourself out
> - Set the main security headers (`Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, frame protection) and know what each prevents
> - Avoid the `add_header` inheritance trap
> - Check protocols, ciphers and headers from the command line and with scanners

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **3.5** Cryptography (TLS, certificates); **1.4** web services |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |
> | **CKS** | TLS for ingress; hardening of exposed endpoints |
> | **DevOps and platform roles** | Every public endpoint gets scanned by security teams and customers |

---

## 0. Set Up a Practice Area

Use nginx from [[nginx Configuration in Depth]] and the lab CA, certificate and key from [[HTTP in Depth for Operators]]:

```bash
sudo mkdir -p /etc/nginx/lab-tls
sudo cp ~/lab-http/ca.crt ~/lab-http/app.crt ~/lab-http/app.key /etc/nginx/lab-tls/
sudo chmod 600 /etc/nginx/lab-tls/app.key      # the private key: readable by root only
```

The nginx master process runs as root and reads the key before dropping privileges, so the workers never need access to it.

---

## 1. Where Does TLS End?

> [!model] Mental model: TLS protects the hop where it ends, and no further
> Encryption covers the connection up to the point where TLS is **terminated**. If the proxy terminates it, the hop from proxy to backend is plain unless you re-encrypt. Decide deliberately where each hop ends, then let the edge add the security headers browsers act on (HSTS, CSP, frame and content-type protection), remembering that a header added at one level can silently remove those inherited from above.

| Pattern | How | Use when |
| :--- | :--- | :--- |
| **Terminate at the proxy** | Proxy decrypts, talks plain HTTP to backends on a private network | Most setups; backends simple; proxy can route by path and header |
| **Terminate and re-encrypt** | Proxy decrypts, then opens a new TLS connection to the backend | Untrusted networks between proxy and backend, compliance (PCI DSS, zero trust) |
| **Pass through** | Proxy forwards encrypted bytes (L4, routed by SNI), backend terminates | The backend must hold the key, or needs the client certificate itself |
| **Terminate at the edge** (CDN, cloud LB) | The edge decrypts; then re-encrypt to the origin | Public sites behind a CDN; always encrypt the edge-to-origin leg too |

When TLS ends before the application, the application sees plain HTTP. It must learn the original scheme from `X-Forwarded-Proto` ([[HTTP in Depth for Operators]]), or it will build `http://` links and redirect forever.

---

## 2. The TLS Server Block

`/etc/nginx/conf.d/tls.conf`:

```nginx
server {
    listen 127.0.0.1:8081;
    server_name app.lab.test;
    return 301 https://$host:8443$request_uri;   # port only because the lab is not on 443
}

server {
    listen 127.0.0.1:8443 ssl http2;
    server_name app.lab.test;

    ssl_certificate     /etc/nginx/lab-tls/app.crt;   # in production: the full chain
    ssl_certificate_key /etc/nginx/lab-tls/app.key;

    # Mozilla "intermediate" profile, shortened
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
    ssl_prefer_server_ciphers off;
    ssl_session_timeout 1d;
    ssl_session_cache shared:TLS:10m;
    ssl_session_tickets off;

    add_header Strict-Transport-Security "max-age=63072000" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Content-Security-Policy "default-src 'self'; frame-ancestors 'none'" always;
    server_tokens off;

    location / { root /srv/lab; }
}
```

| Line | Why |
| :--- | :--- |
| `ssl_certificate` | Must contain the server certificate **followed by the intermediates** (`fullchain.pem` from certbot), or non-browser clients fail ([[TLS Automation, ACME & mTLS]]) |
| `ssl_protocols TLSv1.2 TLSv1.3` | TLS 1.0 and 1.1 are deprecated (RFC 8996); TLS 1.3 only is fine if you have no old clients |
| `ssl_ciphers` | Only forward-secret AEAD ciphers for TLS 1.2. TLS 1.3 ciphers are not set here; they are all good |
| `ssl_prefer_server_ciphers off` | Every listed cipher is strong, so let the client pick what is fastest for it (ChaCha20 on phones) |
| `ssl_session_cache` | Lets returning clients skip part of the handshake; shared between workers |
| `ssl_session_tickets off` | Tickets reuse a key that rarely rotates; turning them off keeps forward secrecy |
| `server_tokens off` | `Server: nginx` without a version number |

> [!tip] Do not invent cipher lists
> Generate the configuration from the **Mozilla SSL Configuration Generator** (ssl-config.mozilla.org) for your server and OpenSSL versions, choosing the "intermediate" profile unless you know all clients are modern. Hand-written or AI-written cipher lists are the usual source of weak or broken settings.

What about OCSP stapling (`ssl_stapling on`)? Let's Encrypt stopped running OCSP in 2025, and browsers rely on other revocation methods, so stapling does nothing for those certificates. Keep it only if your CA still provides OCSP; the Mozilla generator includes it when relevant.

```bash
sudo nginx -t && sudo systemctl reload nginx
echo | openssl s_client -connect 127.0.0.1:8443 -servername app.lab.test -tls1_3 2>&1 | grep '^New,'
# New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
echo | openssl s_client -connect 127.0.0.1:8443 -servername app.lab.test -tls1_2 2>&1 | grep '^New,'
# New, TLSv1.2, Cipher is ECDHE-ECDSA-AES256-GCM-SHA384
```

To confirm TLS 1.0 and 1.1 are **refused by the server**, `openssl s_client -tls1` is not enough: OpenSSL 3 on a current distribution refuses them on the client side too ("no protocols available"). Use a scanner that carries its own old-protocol support: **testssl.sh** (`git clone --depth 1 https://github.com/testssl/testssl.sh` then `./testssl.sh host:443`), `nmap --script ssl-enum-ciphers -p 443 host`, or for public sites the Qualys SSL Labs test.

**Practice:**

- [ ] Write the TLS server block and the redirect; reload and check both with `curl`
- [ ] Connect with `-tls1_2` and `-tls1_3` and note the cipher each time
- [ ] Run testssl.sh against the lab port and read its protocol and cipher sections
- [ ] Generate a configuration with the Mozilla generator for your nginx and OpenSSL versions and compare it with this note

---

## 3. HTTP to HTTPS

```bash
curl -sI -H Host:app.lab.test 127.0.0.1:8081/docs/?x=1 | grep -iE '^HTTP|location'
# HTTP/1.1 301 Moved Permanently
# Location: https://app.lab.test:8443/docs/?x=1
```

- Use `$request_uri` (path **and** query string), so deep links survive the redirect.
- `301` is cached by browsers for a long time; use `302` while you test, `301` (or `308`) once it is right.
- Keep port 80 open and redirecting: closing it makes `http://` links fail instead of upgrading.
- For ACME `HTTP-01` challenges, the redirect is fine: Let's Encrypt follows it. Some setups exempt `/.well-known/acme-challenge/` anyway, so a broken HTTPS block cannot block renewal.

### HSTS

`Strict-Transport-Security: max-age=63072000` tells the browser: for the next two years, never use plain HTTP for this host; upgrade every request yourself, and refuse to let the user click through certificate errors.

| Option | Effect |
| :--- | :--- |
| `max-age=N` | How long the browser remembers (seconds) |
| `includeSubDomains` | Also every subdomain: only if **all** of them have working HTTPS |
| `preload` | Allows submission to the browser **preload list** (hstspreload.org), built into browsers: hard to undo |

Roll it out in steps: `max-age=300` for a day, then a week, then two years; add `includeSubDomains` after checking every subdomain (including the forgotten intranet ones). A mistake with a long `max-age` cannot be recalled: every browser that saw it keeps refusing plain HTTP until it expires.

---

## 4. Security Headers

```bash
curl -sI --cacert ~/lab-http/ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/ |
  grep -viE 'date|etag|last-mod|content-length|accept-ranges'
# HTTP/2 200
# server: nginx
# content-type: text/html
# strict-transport-security: max-age=63072000
# x-content-type-options: nosniff
# referrer-policy: strict-origin-when-cross-origin
# content-security-policy: default-src 'self'; frame-ancestors 'none'
```

| Header | Prevents |
| :--- | :--- |
| `Content-Security-Policy` | Cross-site scripting: scripts, styles, images and frames only from listed sources. `frame-ancestors 'none'` stops other sites from framing yours (clickjacking) |
| `X-Content-Type-Options: nosniff` | Browsers guessing a file's type and running an upload as script |
| `Referrer-Policy: strict-origin-when-cross-origin` | Full URLs (with tokens or IDs in them) leaking to other sites |
| `X-Frame-Options: DENY` | Clickjacking in old browsers; `frame-ancestors` replaces it |
| `Permissions-Policy: camera=(), geolocation=()` | Embedded content using device features |
| `Strict-Transport-Security` | Downgrade to plain HTTP (section 3) |

`Content-Security-Policy` is the powerful one and the one that breaks pages: a strict policy blocks inline scripts and third-party analytics. Start with `Content-Security-Policy-Report-Only` (same syntax, only reports violations in the browser console or to a `report-to` endpoint), fix what it reports, then enforce. CSP is ideally set by the application, which knows its own pages; the proxy is a fallback.

The `always` parameter adds the header to error responses (`404`, `500`) too. Without it, nginx adds headers only to `200`, `201`, `204`, `206`, `301`, `302`, `303`, `304`, `307` and `308`.

**Practice:**

- [ ] Add a `Content-Security-Policy-Report-Only` header to a page that uses an inline script, open it in a browser and read the console report
- [ ] Check the headers of three websites you use (`curl -sI`) and rate them against the table in section 4

---

## 5. The `add_header` Trap

Add a `Cache-Control` header to one location:

```nginx
    location /docs/ { root /srv/lab; add_header Cache-Control "no-store"; }
```

```bash
curl -sI --cacert ~/lab-http/ca.crt --resolve app.lab.test:8443:127.0.0.1 https://app.lab.test:8443/docs/ |
  grep -iE '^HTTP|strict|cache-control|nosniff'
# HTTP/2 200
# cache-control: no-store
```

Every security header is gone from `/docs/`. `add_header` directives are inherited from the `server` level **only if the location has no `add_header` of its own**; one `add_header` in a location replaces the entire inherited list. The same rule applies to `proxy_set_header`.

| Fix | How |
| :--- | :--- |
| Repeat them | Put the security headers in a file and `include` it in the server **and** in every location that adds headers |
| nginx 1.27.4 and later | `add_header_inherit merge;` makes lower levels add to the inherited list |
| Set them elsewhere | In the application, or at the CDN or load balancer |

Always test headers on several paths, including error pages, not just `/`.

**Practice:**

- [ ] Reproduce the `add_header` trap, then fix it with an `include` file
- [ ] Remove `always` and request a missing page: which headers disappear?

---

## 6. What You Will Stumble Upon at Work

- **A scanner report** listing TLS 1.0, weak ciphers or missing headers: regenerate from the Mozilla profile, reload, rescan.
- **Redirect loops** after enabling HTTPS at a load balancer: the backend sees HTTP and redirects again. Trust `X-Forwarded-Proto`.
- **HSTS with `includeSubDomains`** breaking an internal HTTP-only tool on a subdomain. Only a new certificate on that tool fixes it; browsers will not forget.
- **Mixed content** warnings: an HTTPS page loading `http://` scripts or images. Fix the links; CSP `upgrade-insecure-requests` helps meanwhile.
- **A CSP that broke the payment page** because the provider's script domain was not listed. Use report-only mode first.
- **Private keys readable by everyone** (`-rw-r--r--`) or copied into a container image. Keys belong to root with mode `600`, or in a secrets store ([[D13 - Secrets and Supply-Chain Security]]).

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] This is the response for /docs/ on a site whose server block sets HSTS, nosniff and CSP. What is wrong?
> ```text
> HTTP/2 200
> cache-control: no-store
> ```
> All security headers are missing. The `/docs/` location has its own `add_header Cache-Control`, and one `add_header` in a location replaces the whole list inherited from the server block. Repeat the security headers there (an `include` file), or use `add_header_inherit merge` on nginx 1.27.4 and later.

> [!output] Does this prove the server refuses TLS 1.0?
> ```text
> $ openssl s_client -connect 127.0.0.1:8443 -tls1
> ... no protocols available
> ```
> No. "no protocols available" comes from the local OpenSSL, which refuses TLS 1.0 at its default security level before contacting the server. Test with a scanner that has its own old-protocol support: testssl.sh or `nmap --script ssl-enum-ciphers`.

---

## Self-Check Questions

> [!question]- 1. Why must `ssl_certificate` contain the intermediate certificates?
> Clients need the full chain from the server certificate up to a root they trust. Browsers sometimes fill a missing intermediate from cache; `curl`, Java, mobile apps and other servers do not, and fail with an untrusted-issuer error.

> [!question]- 2. What does HSTS do, and why roll it out with a short `max-age` first?
> It makes browsers use HTTPS only for the host for `max-age` seconds, and forbids clicking through certificate errors. A mistake (a subdomain without HTTPS) cannot be withdrawn until the stored `max-age` expires, so start short and increase it.

> [!question]- 3. Why can `openssl s_client -tls1` not prove that a server rejects TLS 1.0?
> Current OpenSSL builds refuse TLS 1.0 and 1.1 on the client side at the default security level, so the connection fails whatever the server supports. Use a scanner like testssl.sh or nmap's `ssl-enum-ciphers`.

> [!question]- 4. A location adds `Cache-Control` with `add_header`, and the security headers vanish there. Why?
> nginx inherits `add_header` from the enclosing level only when the current level has no `add_header` of its own. The location's single `add_header` replaces the whole inherited list.

> [!question]- 5. What is the purpose of `Content-Security-Policy`, and how do you introduce it safely?
> It limits where scripts, styles, frames and other content may load from, which blocks most cross-site scripting and framing attacks. Introduce it as `Content-Security-Policy-Report-Only`, fix the reported violations, then enforce it.

> [!question]- 6. When would you re-encrypt traffic from the proxy to the backend?
> When the network between them is not trusted (shared or cloud networks, across data centres), or when policy requires encryption everywhere (compliance, zero trust).

---

## Quick Cheat Sheet

| Task | Directive or command |
| :--- | :--- |
| TLS listener | `listen 443 ssl;` (+ `http2 on;` on nginx 1.25.1 and later) |
| Certificate and key | `ssl_certificate fullchain.pem; ssl_certificate_key privkey.pem;` |
| Protocols | `ssl_protocols TLSv1.2 TLSv1.3;` |
| Redirect | `return 301 https://$host$request_uri;` |
| HSTS | `add_header Strict-Transport-Security "max-age=63072000" always;` |
| Hide version | `server_tokens off;` |
| Check a protocol | `openssl s_client -connect H:443 -servername H -tls1_3` |
| Full TLS scan | `./testssl.sh host:443` |
| Headers on a path | `curl -sI https://host/path` |
| Re-encrypt to backend | `proxy_pass https://backend; proxy_ssl_verify on; proxy_ssl_trusted_certificate ca.crt;` |

---

## Connections

- **Parent:** [[D04 - Web Servers and Reverse Proxies]]
- **Before this:** [[nginx Configuration in Depth]], [[TLS Certificates]], [[TLS Automation, ACME & mTLS]]
- **Next:** [[Rate Limiting, Caching & Compression]]
- **Related:** [[HTTP in Depth for Operators]] (HSTS, proxy headers), [[Caddy, HAProxy & Envoy]] (Caddy does most of this by default)
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]] (key storage), [[D09 - Kubernetes]] (TLS on Ingress)
