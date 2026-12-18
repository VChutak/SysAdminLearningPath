---
title: "Rate Limiting, Caching & Compression"
parent: "[[D04 - Web Servers and Reverse Proxies]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "nginx rate limiting"
  - "proxy_cache"
  - "Microcaching"
  - "gzip and brotli"
tags: [devops, nginx, rate-limiting, caching, compression, performance]
category: DevOps Roadmap
verified: 2026-12-15
---

# Rate Limiting, Caching & Compression

**Parent:** [[D04 - Web Servers and Reverse Proxies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A reverse proxy protects and speeds up the applications behind it. Rate limiting keeps one client from using up the backend. Caching answers repeated requests without asking the backend at all, and can keep a site up while the backend is down. Compression makes responses smaller on the wire. Each is a few lines of nginx, and each has a way to go wrong that you should see in the lab first.

> [!abstract] What you will be able to do after this note
> - Limit requests per client with `limit_req` and connections with `limit_conn`, and choose `burst` and `nodelay`
> - Return `429 Too Many Requests` and find limited requests in the logs
> - Cache backend responses with `proxy_cache`, see hits and misses, and serve stale content while the backend is down
> - Know which responses must never be cached
> - Turn on gzip and brotli for text, and know what not to compress

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** troubleshooting network and service issues |
> | **LFCS** | Networking: Implement reverse proxies and load balancers |
> | **DevOps and platform roles** | Protecting APIs from abuse, absorbing traffic spikes, cutting bandwidth costs |

---

## 0. Set Up a Practice Area

Use the backends and nginx from [[nginx Configuration in Depth]]: two `echo.py` backends on ports 9001 and 9002, upstream `app`. One more server block, `/etc/nginx/conf.d/perf.conf`, listens on 127.0.0.1:8082. The sections below fill it in.

```bash
sudo mkdir -p /var/cache/nginx
sudo apt install libnginx-mod-http-brotli-filter   # Debian/Ubuntu package for brotli
```

---

## 1. Rate Limiting with `limit_req`

> [!model] Mental model: a leaky bucket per client
> nginx's `limit_req` imagines a bucket per client that drains at the allowed rate. Each request adds a drop; `burst` is how many extra drops the bucket can hold, and a request that would overflow it is rejected (with 503 unless you set `limit_req_status 429`). Without `nodelay`, burst requests are queued and released at the rate; with it, they pass at once while still using up the bucket.

```nginx
# http context (conf.d files are included inside http)
limit_req_zone  $binary_remote_addr zone=perip:10m rate=5r/s;
limit_conn_zone $binary_remote_addr zone=conns:10m;

server {
    listen 127.0.0.1:8082;
    server_name perf.lab.test;

    location /api/ {
        limit_req zone=perip burst=10 nodelay;
        limit_req_status 429;
        limit_conn conns 20;
        limit_conn_status 429;
        proxy_pass http://app/;
    }
}
```

| Part | Meaning |
| :--- | :--- |
| `$binary_remote_addr` | The key: one counter per client IP (binary form takes less memory) |
| `zone=perip:10m` | Shared memory for the counters; 10 MB holds about 160,000 IPs |
| `rate=5r/s` | Allowed average: one request every 200 ms |
| `burst=10` | Up to 10 extra requests may queue above the rate |
| `nodelay` | Serve the burst at once instead of spacing it out; requests beyond it are rejected |
| `limit_req_status 429` | The default is `503`, which looks like an outage in dashboards |
| `limit_conn conns 20` | At most 20 open connections per IP |

nginx uses a **leaky bucket**: requests drain at the rate; the bucket holds `burst` more. Test it:

```bash
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
for i in $(seq 20); do curl -s -o /dev/null -w '%{http_code}\n' -H Host:perf.lab.test 127.0.0.1:8082/api/x; done | sort | uniq -c
#      11 200
#       9 429
sleep 1; curl -s -o /dev/null -w '%{http_code}\n' -H Host:perf.lab.test 127.0.0.1:8082/api/x
# 200
```

1 request at the rate plus 10 burst pass; the rest get 429. A second later there is room again. The error log records each rejection:

```text
[error] ... limiting requests, excess: 10.920 by zone "perip", client: 127.0.0.1, request: "GET /api/x HTTP/1.1"
```

Things to get right:

- **The key behind a load balancer.** If nginx sits behind another proxy or a CDN, every request comes from the proxy's IP and all users share one limit. Set the real client IP first with `set_real_ip_from <proxy range>; real_ip_header X-Forwarded-For;` (only for proxies you trust), see [[HTTP in Depth for Operators]].
- **Other keys.** An API key (`$http_x_api_key`) or a logged-in user is fairer than an IP when many users share an office NAT.
- **Exceptions.** Use a `geo` block to give monitoring or internal ranges an empty key; empty keys are not limited.
- **Try `limit_req_dry_run on;`** first in production: it logs what would be rejected without rejecting anything.
- **Per-node limits.** Each nginx counts on its own; three proxies behind a load balancer allow three times the rate. Global limits need a shared store (Envoy's rate-limit service, an API gateway, the CDN).

**Practice:**

- [ ] Add `limit_req` with `burst=10 nodelay` and count `200` and `429` over 20 rapid requests
- [ ] Remove `nodelay` and time the same 20 requests: what changed?
- [ ] Find the `limiting requests` lines in the error log

---

## 2. Caching with `proxy_cache`

```nginx
# http context
proxy_cache_path /var/cache/nginx/lab levels=1:2 keys_zone=labcache:10m
                 max_size=1g inactive=10m use_temp_path=off;

    # inside the server block
    location /cached/ {
        proxy_cache labcache;
        proxy_cache_valid 200 30s;
        proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
        proxy_cache_background_update on;
        proxy_cache_lock on;
        add_header X-Cache-Status $upstream_cache_status always;
        proxy_pass http://app/;
    }
```

| Directive | Meaning |
| :--- | :--- |
| `proxy_cache_path` | Where cached responses are stored on disk; `keys_zone` holds the keys in memory (1 MB is about 8,000 keys); `max_size` caps the disk; `inactive` removes entries nobody asked for |
| `proxy_cache_valid 200 30s` | Keep `200` responses for 30 s, unless the backend sends its own `Cache-Control` or `Expires` (those win) |
| `proxy_cache_use_stale` | If the backend fails, serve the expired copy instead of an error |
| `proxy_cache_background_update` | Serve the stale copy at once and refresh in the background |
| `proxy_cache_lock` | When many clients miss the same key at once, only one request goes to the backend (no "thundering herd") |
| `$upstream_cache_status` | `MISS`, `HIT`, `EXPIRED`, `STALE`, `UPDATING`, `BYPASS` |

The cache key is `$scheme$proxy_host$request_uri` by default. Change it with `proxy_cache_key` if, for example, the response depends on a header.

### Watch it work

```bash
c() { curl -s -o /dev/null -w "%{http_code} " -D - -H Host:perf.lab.test "127.0.0.1:8082$1" | grep -i x-cache; }
c /cached/a     # x-cache-status: MISS
c /cached/a     # x-cache-status: HIT

# stop both backends, then:
c /cached/a     # x-cache-status: HIT     (still fresh, the backend is not asked)
c /cached/b     # 502, never cached
sleep 31
c /cached/a     # x-cache-status: STALE   (expired, backend down, still 200)
```

This is the reason to cache even "dynamic" pages: a short cache plus `use_stale` turns a backend outage into slightly old pages instead of errors.

### Microcaching

Cache dynamic pages for **1 second**: `proxy_cache_valid 200 1s;` with `proxy_cache_lock on`. Under heavy load, a page requested 500 times a second reaches the backend once a second. Users see data at most a second old. It suits public pages such as news, product lists and status pages.

### What must not be cached

| Case | How to protect |
| :--- | :--- |
| Personal pages (account, cart) | `proxy_cache_bypass $cookie_session; proxy_no_cache $cookie_session;` |
| Responses that set cookies | nginx already refuses to cache responses with `Set-Cookie` unless you tell it to ignore that header; never do so for personal data |
| `POST` and other writes | Only `GET` and `HEAD` are cached by default (`proxy_cache_methods`) |
| `Authorization` requests | Bypass on `$http_authorization` |
| Errors | Do not set `proxy_cache_valid any ...` carelessly: a cached 500 stays broken until it expires |

A cache that serves one user's page to another is a data leak, not a performance bug. When the application can send correct `Cache-Control` headers (`private`, `no-store`, `max-age`), let it decide.

### Clearing the cache

Open-source nginx has no purge command. Options: wait for expiry; delete the files under the cache path (`sudo find /var/cache/nginx/lab -type f -delete`); or use cache-busting URLs (`app.3f9a2c.js`) so new versions get new keys. CDNs ([[Load Balancing, Health Checks & CDNs]]) offer purge APIs.

**Practice:**

- [ ] Add `proxy_cache` and see `MISS`, `HIT`, then `STALE` with the backends stopped
- [ ] Make a location that bypasses the cache when a `session` cookie is present, and test with `curl -b session=1`
- [ ] Look at the files under `/var/cache/nginx/lab` and find the key line inside one with `head -c 400`

---

## 3. Compression

```nginx
    gzip on;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/json application/javascript image/svg+xml;
    gzip_vary on;
    gzip_proxied any;

    brotli on;
    brotli_comp_level 5;
    brotli_types text/plain text/css application/json application/javascript image/svg+xml;
```

```bash
for enc in identity gzip br; do
  printf '%-9s' $enc
  curl -s -H Host:perf.lab.test -H "Accept-Encoding: $enc" 127.0.0.1:8082/api/big | wc -c
done
# identity 50000
# gzip     253
# br       12
```

The test body is 50 kB of one repeated character, so the numbers are extreme; real HTML or JSON typically shrinks by 70 to 90 percent, with brotli about 15 to 20 percent smaller than gzip.

| Setting | Why |
| :--- | :--- |
| `gzip_types` | `text/html` is always included; list the other text types. Do **not** add JPEG, PNG, video, zip or woff2: they are already compressed |
| `gzip_comp_level 5` | Levels above 5 or 6 cost much more CPU for little gain |
| `gzip_min_length` | Tiny responses can grow when compressed |
| `gzip_vary on` | Adds `Vary: Accept-Encoding` so caches keep compressed and plain copies apart |
| `gzip_proxied any` | nginx does not compress proxied responses by default; this turns it on |
| `gzip_static on` / `brotli_static on` | Serve `.gz` / `.br` files precompressed at build time: best ratio, no CPU per request |

> [!warning] Compression and secrets
> Compressing a response that contains both a secret (a CSRF token) and text the attacker controls can leak the secret through response sizes (the BREACH attack). Mitigations live in the application (per-request token masking); know the risk when compressing sensitive HTML.

**Practice:**

- [ ] Compare sizes with `Accept-Encoding: identity`, `gzip` and `br` on a real HTML page

---

## 4. What You Will Stumble Upon at Work

- **"Users get 503 at busy times"** and the logs show `limiting requests`: the limit uses the default status and was set too low for users behind one NAT. Set 429, raise the burst, change the key.
- **A limit that does nothing** because the key is the load balancer's IP: every user shares one bucket, or the limit is too high to matter.
- **Stale pages after a deploy**: assets cached without versioned names. Use hashed file names and long cache times; give HTML short ones.
- **A cache leak**: a personal page served to the wrong user. Bypass on session cookies, and audit what the application sends in `Cache-Control`.
- **Cache disk full**: `max_size` not set. nginx's cache manager process keeps it under the limit when set.
- **CPU jumps after enabling compression at level 9.** Drop to 4 to 6, or precompress static files.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] 20 requests were sent at once to a location with `limit_req zone=perip burst=10 nodelay`. Read the result.
> ```text
>      11 200
>       9 429
> ```
> One request at the base rate plus the 10-request burst were served immediately (`nodelay`); the remaining 9 were rejected with the status set by `limit_req_status 429`. A second later the bucket had drained enough to accept requests again.

> [!output] The backend is down, yet this response is 200. Why, and is that good?
> ```text
> HTTP/1.1 200 OK
> x-cache-status: STALE
> ```
> The cached copy had expired, the backend failed, and `proxy_cache_use_stale error timeout ...` told nginx to serve the expired copy instead of an error. For public pages that is the point: an outage shows slightly old content instead of 502. It must never be allowed for personal pages.

---

## Self-Check Questions

> [!question]- 1. With `rate=5r/s burst=10 nodelay`, 20 requests arrive at once. How many succeed, and what do the others get?
> About 11: one at the rate plus ten from the burst. The others are rejected with the status from `limit_req_status` (`503` by default, `429` if set).

> [!question]- 2. Why might a rate limit treat all users as one client?
> nginx is behind another proxy or load balancer, so `$remote_addr` is always that proxy's address. Restore the client address with the `realip` module for trusted proxies, or use another key.

> [!question]- 3. What do `proxy_cache_use_stale` and `proxy_cache_lock` each protect against?
> `use_stale` serves an expired copy when the backend errors or times out, so an outage shows old content instead of errors. `lock` lets only one request per key fetch from the backend on a miss, so a popular expired page does not send a flood of identical requests.

> [!question]- 4. What is microcaching and when is it safe?
> Caching dynamic responses for about one second. It is safe for content that is the same for every user and where data one second old is acceptable; never for personal pages.

> [!question]- 5. Why not add `image/jpeg` to `gzip_types`?
> JPEG is already compressed. Gzipping it costs CPU and saves almost nothing, sometimes making it bigger.

> [!question]- 6. Why does `gzip_vary on` matter?
> It adds `Vary: Accept-Encoding`, so caches and CDNs store compressed and uncompressed copies separately and do not send gzip to a client that cannot read it.

---

## Quick Cheat Sheet

| Task | Directive |
| :--- | :--- |
| Define a rate | `limit_req_zone $binary_remote_addr zone=perip:10m rate=5r/s;` |
| Apply it | `limit_req zone=perip burst=10 nodelay; limit_req_status 429;` |
| Test a limit safely | `limit_req_dry_run on;` |
| Limit connections | `limit_conn_zone ... zone=conns:10m;` + `limit_conn conns 20;` |
| Define a cache | `proxy_cache_path /var/cache/nginx/x keys_zone=c:10m max_size=1g inactive=10m;` |
| Use it | `proxy_cache c; proxy_cache_valid 200 30s;` |
| Survive outages | `proxy_cache_use_stale error timeout http_502 http_503 http_504;` |
| See cache result | `add_header X-Cache-Status $upstream_cache_status always;` |
| Skip cache | `proxy_cache_bypass $cookie_session; proxy_no_cache $cookie_session;` |
| Compression | `gzip on; gzip_types ...; gzip_vary on; gzip_proxied any;` |

---

## Connections

- **Parent:** [[D04 - Web Servers and Reverse Proxies]]
- **Before this:** [[nginx Configuration in Depth]], [[TLS Termination & Security Headers]]
- **Next:** [[Caddy, HAProxy & Envoy]]
- **Related:** [[HTTP in Depth for Operators]] (`Cache-Control`, `Vary`), [[Load Balancing, Health Checks & CDNs]] (caching at the edge)
- **Where this leads:** [[Access Logs & Zero-Downtime Reloads]] (measuring the effect), [[D12 - Observability]] (dashboards for 429s and cache hit ratio)
