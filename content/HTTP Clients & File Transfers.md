---
title: "HTTP Clients & File Transfers"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
aliases:
  - "File Transfer"
  - "File Transfers"
  - "HTTP Clients  File Transfers curl  wget  rsync  scp"
  - "HTTP Clients & File Transfers (curl, wget, rsync, scp & sftp)"
tags: [devops, linux, rhcsa, linux-plus, curl, wget, rsync, scp, sftp, http, tls, sysadmin]
category: Linux Roadmap
verified: 2026-12-15
---

# HTTP Clients & File Transfers (`curl`, `wget`, `rsync`, `scp` & `sftp`)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production APIs)
> Every DevOps engineer and Linux sysadmin lives in **`curl`**, **`wget`**, **`rsync`**, and **`scp`/`sftp`**—whether probing Kubernetes readiness endpoints, debugging TLS certificate chains and SNI headers, mirroring gigabytes of application data with delta compression (`rsync`), or transferring artifacts across SSH bastions.
>
> The senior-sysadmin layer is **understanding that each of these tools answers a different question**, and picking the wrong one is the source of the most time-wasted debugging in this area. `curl` is a **request builder and response inspector** — it is the tool that tells you *what the server actually said*, whether the TLS handshake succeeded, and which of the four layers (DNS, TCP, TLS, HTTP) is the one that failed. `wget` is a **download manager** — it is the tool that retries, resumes, and mirrors, and it is the only one of the four that finishes an ISO over a flaky coffee-shop Wi-Fi. `rsync` is a **state-differ** — it is the tool that sends only the blocks that changed, and it is the only correct tool for the "keep these two trees in sync" problem. `scp`/`sftp` are **SSH file-transfer shims** — they are the tool that works when `rsync` is not installed on the remote, and they are the wrong tool for anything that involves a directory tree, a resume, or a slow link. The second senior insight is that **every one of these tools has an exit code and an output format designed for scripts**, and the difference between the "I tested it interactively" version and the "it runs in CI" version is almost always the flags: `curl -fsSL` vs. `curl` (a `200` response is not the same as a successful command), `rsync -aHAX --numeric-ids` vs. `rsync -a` (the metadata that survives a transfer), `wget -c` vs. `wget` (whether a 4 GB download restarts from zero after a 3.9 GB failure). The rest of this note is about the four tools, the flags that make them scriptable, the failure modes that matter in production, and the traps that separate "the command worked" from "the command did what I meant."

> [!abstract] What you will be able to do after this note
> - Debug a failing HTTPS request with `curl -v` and say whether DNS, TCP, TLS or HTTP failed
> - Write script-safe `curl` calls (`-fsS`, `--max-time`, exit codes) and test a backend before a DNS cutover with `--resolve`
> - Download, resume and mirror with `wget`
> - Sync trees with `rsync` safely: trailing slash, `--dry-run`, `--delete`, `-aHAX` for backups
> - Copy files with `scp`/`sftp` and know why modern `scp` uses the SFTP protocol
> - Fix TLS trust errors properly instead of using `-k`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Securely transfer files between systems* (`scp`, `sftp`, `rsync` over SSH). `curl` is used to test web services you configured |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: `curl`, `wget`, `rsync`, `scp`, `sftp`, TLS certificates |
> | **LPIC-1 (v5.0)** | Not tested: HTTP clients and file-transfer tools are not in the 101/102 objectives (SSH keys and tunnels are **110.3**) |
> | **LFCS** | Essential Commands: Work with SSL certificates; Networking: Configure the OpenSSH server and client |

> [!warning] Exam tip
> On the RHCSA you copy files between the exam systems with `scp` or `rsync` over SSH. Remember `scp -P` (capital) for the port and `-r` for directories.

---

## 1. Mastering `curl` for HTTP/TLS Debugging & REST API Automation

> [!model] Mental model: curl -v narrates every layer of a request
> A download or API call passes through DNS, a TCP connection, a TLS handshake and finally HTTP. `curl -v` prints each stage as it happens (`Trying`, `Connected`, `SSL connection`, `> GET`, `< HTTP/2 200`), so the last line before an error tells you which layer failed. In scripts, the same stages map to `curl`'s exit codes, and `-f` turns HTTP errors into failures instead of silently saving an error page.

**`curl`** is a protocol swiss-army knife (`HTTP/1.1`, `HTTP/2`, `HTTP/3`, `HTTPS`, `SFTP`, `LDAP`, `Unix Domain Sockets`) that writes response bodies to `stdout` by default:

```bash
# 1. Inspect ONLY HTTP response headers (-I = HEAD request) and follow redirects (-L):
curl -IL https://example.com

# 2. Full TLS handshake + HTTP request/response header trace (-v) while discarding body (-o /dev/null):
curl -svo /dev/null https://api.example.com/healthz

# 3. CI/CD Fail-Fast Mode (-fsSL):
#    -f = exit non-zero (22) on HTTP 4xx/5xx errors! (CRITICAL: without -f, curl exits 0 on HTTP 500!)
#    -s = silent progress meter, -S = still print error message on failure, -L = follow 301/302 redirects
curl -fsSL https://get.docker.com -o install-docker.sh

# 4. Test a virtual host or TLS SNI against a SPECIFIC backend IP before updating public DNS (--resolve)!
curl -v --resolve "api.example.com:443:10.0.10.50" https://api.example.com/healthz

# 5. Send a JSON POST request with Bearer token authentication:
curl -fsSL -X POST "https://api.example.com/v1/deploys" \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"service":"orders-api","tag":"v2.14.0"}'

# 6. Query a local daemon listening ONLY on a Unix Domain Socket (--unix-socket — e.g., Docker Engine!):
curl --unix-socket /var/run/docker.sock http://localhost/containers/json | jq '.[].Names'

# 7. Measure exact DNS, TCP Connect, TLS Handshake & Time-to-First-Byte (TTFB) latency breakdown:
curl -s -o /dev/null -w "DNS: %{time_namelookup}s | Connect: %{time_connect}s | TLS: %{time_appconnect}s | TTFB: %{time_starttransfer}s | Total: %{time_total}s | HTTP: %{http_code}\n" https://example.com
```

### What `curl` Actually Does Under the Hood
`curl` is a *client library with a CLI on top*. The library (`libcurl`) is also what PHP's `curl_*` functions, Python's `pycurl` and many other bindings wrap (Python's `requests` and Go's `net/http` are separate implementations), and the CLI is the same library driven by flags. That is why the flags and the library options are usually one-to-one, and why a `curl` command that works is also the documentation for how to reproduce it in code.

The four-layer model that `curl -v` reveals, from the outside in:

```
*   Trying 10.0.10.50:443...                     ← DNS resolved to this IP, TCP connecting
* Connected to api.example.com (10.0.10.50) port 443   ← TCP connected
* ALPN: curl offers h2,http/1.1                  ← TLS ClientHello, ALPN negotiation
* TLSv1.3 (OUT), TLS handshake, Client hello (1)  ← TLS handshake starting
* TLSv1.3 (IN), TLS handshake, Server hello (2)   ← TLS handshake response
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384  ← negotiated cipher
* Server certificate:                            ← the server's certificate chain
*  subject: CN=api.example.com
*  start date: Nov 01 00:00:00 2026 GMT
*  expire date: Jan 30 23:59:59 2027 GMT
*  subjectAltName: host "api.example.com" matched cert's "api.example.com"
*  issuer: C=US; O=Let's Encrypt; CN=R11
*  SSL certificate verify ok.                    ← the chain validates
> GET /healthz HTTP/2                            ← the HTTP request
> Host: api.example.com
> user-agent: curl/8.5.0
> accept: */*
>
< HTTP/2 200                                    ← the HTTP response
< content-type: application/json
< content-length: 42
< date: Wed, 26 Nov 2026 14:02:11 GMT
```

Reading this output is the diagnostic skill. Each line answers a specific question:

- **`Trying 10.0.10.50:443`** — the DNS resolution and TCP connect. If the connection never reaches `Connected`, the problem is DNS (see [[DNS & Name Resolution]]) or TCP (a firewall, a route, a routing loop).
- **`TLSv1.3 ...`** lines — the TLS handshake. If it hangs at `Client hello` and times out, the server is not responding on 443 (a firewall, a wrong port). If it fails at `Server hello`, the server's TLS is broken or the protocol versions do not overlap (`--tlsv1.2 --tls-max 1.2` is the "test an older version" form).
- **`subject:` / `issuer:` / `expire date`** — the certificate. `SSL certificate verify ok` is the "the chain is valid" answer; `SSL certificate problem: unable to get local issuer certificate` is the "the CA is not in the local trust store" answer (a missing `ca-certificates` package, a self-signed cert); `SSL certificate problem: certificate has expired` is the "the cert expired" answer, which is *correct behavior* and not a bug in `curl`.
- **`subjectAltName: host ... matched cert's ...`** — SNI and hostname verification. A `subjectAltName` mismatch (`curl: (60) SSL: no alternative certificate subject name matches target host name`) is the "the cert is for a different name" answer, which is the most common TLS failure in a multi-tenant setup.
- **`> GET /healthz HTTP/2`** — the request as sent. `curl` takes both the SNI name and the `Host:` header from the URL's hostname; `--resolve` keeps both and changes only the IP, while `-H "Host: ..."` changes the header but not the SNI.
- **`< HTTP/2 200`** — the response status. The `-f` flag is the one that makes a non-2xx a failure; without `-f`, a `500` is a *successful* `curl` invocation (exit 0) with a `500` in the output.

### The `-f` Flag, and Why It Is the Most Important One
The single most common "curl-based script did not fail when it should have" bug is the missing `-f`:

```bash
# Wrong — exits 0 even if the server returns 500:
curl https://api.example.com/deploy -X POST -d '...'

# Right — exits 22 on HTTP 4xx/5xx:
curl -f https://api.example.com/deploy -X POST -d '...'
```

The `-f` (`--fail`) flag makes `curl` return exit code `22` (`CURLE_HTTP_RETURNED_ERROR`) for any HTTP response in the 400–599 range. Without it, `curl` returns `0` and the script proceeds to the next step as if the request succeeded, which is the "the deploy failed but the CI pipeline went green" bug.

The `-fsSL` combination that the scope recommends is the "safe default for scripts":

- **`-f`** — fail on HTTP error (the most important one).
- **`-s`** — silent (no progress meter, no error messages *unless* `-S` is also set).
- **`-S`** — show errors even with `-s` (the `--show-error` flag). Without it, `-s` swallows the error message, and the only signal is the exit code.
- **`-L`** — follow redirects (a `301`/`302` is not an error; `curl` follows it and returns the final status). Without `-L`, a redirect is a valid `3xx` response, and `-f` does *not* treat it as an error (which is a trap of its own — the "the download is 0 bytes" bug on a URL that 301's to HTTPS).

The other flags that matter in scripts:

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| **`-f` / `--fail`** | Exit non-zero on HTTP 4xx/5xx | Every script that cares about the HTTP status |
| **`-s` / `--silent`** | No progress meter or errors | Combined with `-S` |
| **`-S` / `--show-error`** | Show errors even with `-s` | With `-s` in scripts |
| **`-L` / `--location`** | Follow redirects | Any URL that may redirect |
| **`-o <file>`** | Write body to file | Downloading artifacts |
| **`-O`** | Write body to a file named after the URL | When the URL's basename is the desired filename |
| **`-w <format>`** | Write metadata after the body | Timing, status codes, response size |
| **`-D <file>`** | Write response headers to file | Debugging, capturing headers |
| **`-H <header>`** | Add request header | Auth, `Content-Type`, custom headers |
| **`-d <data>`** | Send request body (implies `POST`) | Form data (`-d 'a=1&b=2'`) or JSON (`-d @file`) |
| **`-F <field>`** | Send multipart form data | File uploads (`-F "file=@/path"`) |
| **`-X <method>`** | Override the HTTP method | `PUT`, `DELETE`, `PATCH` |
| **`-I` / `--head`** | Send `HEAD` instead of `GET` | Fetching headers only |
| **`--resolve <host:port:ip>`** | Force the connection to an IP for a given host/port | Testing before DNS cutover |
| **`--connect-to <host1:port1:host2:port2>`** | Connect to host2:port2 but treat it as host1:port1 | Like `--resolve`, but the target can be another hostname or port |
| **`--unix-socket <path>`** | Use a Unix domain socket instead of TCP | Docker, containerd, custom daemons |
| **`--insecure`** | Skip TLS verification | **Never in production** — a debug-only flag |
| **`-k`** | Same as `--insecure` | Same |
| **`--cacert <file>`** | Use a custom CA bundle | Self-signed CAs, internal CAs |
| **`--cert <file>` / `--key <file>`** | Client certificate and key | mTLS |
| **`-u <user:pass>`** | HTTP Basic auth | Legacy APIs |
| **`--netrc`** / **`-n`** | Use `~/.netrc` for credentials | Scripts that must not put secrets on the command line |
| **`--proxy <url>`** | Use an explicit proxy | Testing a proxy, overriding `HTTPS_PROXY` |
| **`--noproxy <hosts>`** | Bypass the proxy for specific hosts | Same as `NO_PROXY`, but per-invocation |
| **`--retry <n>`** | Retry transient failures | Flaky upstreams |
| **`--retry-delay <sec>`** | Delay between retries | Polite retries |
| **`--retry-max-time <sec>`** | Cap the total retry time | Bounded scripts |
| **`--max-time <sec>`** | Cap the whole request | **The single most important flag for scripts** — without it, a hung server hangs the script |
| **`--connect-timeout <sec>`** | Cap the TCP connect | Catching "the host is down" quickly |

The **`--max-time`** flag is the second-most-important one after `-f`: without it, a script that `curl`s a URL which is reachable but hangs (a slow upstream, a stalled TLS handshake, a service that accepts the connection and never responds) hangs forever. The CI job that has a timeout will eventually kill it, and the incident ticket is "the deploy step timed out" — the fix is `--max-time 30` (or whatever the request should take) on every `curl` in a script.

### `--resolve`: the DNS Cutover Test
The `--resolve` flag is the most under-used debugging flag in `curl`, and it answers the "is the new backend serving correctly before I switch DNS" question:

```bash
# The new backend is at 10.0.10.50, but DNS still points at the old one. Test the new one:
curl -v --resolve "api.example.com:443:10.0.10.50" https://api.example.com/healthz
```

What `--resolve` does: it tells `curl` "for this host:port pair, connect to this IP instead of doing DNS." The `Host:` header and the SNI value remain `api.example.com`, which is what the backend needs to serve the correct virtual host and the correct certificate. The `curl` does the TLS handshake against the *new* IP with the *correct* hostname, and the `-v` output shows the real certificate and the real HTTP response from the new backend.

The two related forms:

- **`--connect-to <host1:port1:host2:port2>`** — connect to `host2:port2` but treat it as `host1:port1`. Useful when both the host and the port are different (a staging service on a different port), and it works for any number of hosts.
- **`-H "Host: ..."`** — set the HTTP `Host:` header without changing the connection target. This does *not* change SNI (the TLS handshake still uses the connection target's name), so it is the *wrong* tool for a TLS virtual host test. `--resolve` is the right one.

The **`--resolve` in a script** form is the "pre-cutover verification":

```bash
# The new backend is at 10.0.10.50; verify it before the DNS change:
for endpoint in /healthz /api/version /api/config; do
  if curl -fsSL --max-time 5 --resolve "api.example.com:443:10.0.10.50" \
    "https://api.example.com${endpoint}" >/dev/null; then
    echo "OK   $endpoint"
  else
    echo "FAIL $endpoint (exit $?)"
  fi
done
```

A failure here is the "the new backend is not ready for the DNS cutover" signal, which is far cheaper to discover than after the cutover.

### `curl -w`: the Timing Breakdown
The `-w` (`--write-out`) flag prints a custom format after the transfer, with `%{variable}` placeholders. The timing variables are the ones that turn `curl` from a request tool into a performance diagnostic:

| Variable | Meaning | What a high value indicates |
| :--- | :--- | :--- |
| `%{time_namelookup}` | DNS resolution time | A slow DNS resolver, or a missing `--resolve` (see [[DNS & Name Resolution]]) |
| `%{time_connect}` | TCP connect time (from start) | Network latency, a slow SYN-ACK, a firewall dropping packets |
| `%{time_appconnect}` | TLS handshake time (from start) | A slow TLS handshake (large cert chain, slow key exchange, an old protocol) |
| `%{time_pretransfer}` | Time until the request is about to be sent | The difference from `time_appconnect` is the request-prep time |
| `%{time_starttransfer}` | Time until the first byte of the response (TTFB) | A slow application, a slow upstream, a slow database |
| `%{time_total}` | Total time | The sum of all the above |
| `%{http_code}` | The HTTP status code | The `-f` flag's exit-code source |
| `%{size_download}` | Bytes downloaded | A truncated response |
| `%{speed_download}` | Average download speed (B/s) | A throttled link |
| `%{ssl_verify_result}` | TLS verification result (`0` = ok) | A non-zero value is a TLS problem |
| `%{url_effective}` | The final URL after redirects | The `-L` target |
| `%{num_redirects}` | Number of redirects followed | A long or looping redirect chain |
| `%{remote_ip}` | The IP `curl` actually connected to | Confirming `--resolve` or `--connect-to` worked |

The "where is the latency" query, in one line:

```bash
curl -s -o /dev/null -w '%{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total}\n' https://example.com
```

The interpretation:

- **All five are similar** (e.g., `0.05 0.05 0.05 0.06 0.06`) — the server is fast, the response is fast, and the network is the only cost.
- **`time_namelookup` dominates** — the DNS resolver is slow; the `--resolve` form bypasses it, and the `systemd-resolved`/`dnsmasq` cache (see [[DNS & Name Resolution]] §2) is the fix.
- **`time_connect - time_namelookup` dominates** — the TCP connect is slow; the network path is the issue, and `mtr`/`ping` (see [[Network Diagnostics & Packet Capture]]) is the next tool.
- **`time_appconnect - time_connect` dominates** — the TLS handshake is slow; a large cert chain, a slow key exchange (an old ECDHE group), or a certificate-status (OCSP/CRL) delay.
- **`time_starttransfer - time_appconnect` dominates** — the *server* is slow to respond; the TLS is fine, the application is not. This is the "the app is the problem" signal, and `strace`/`perf` on the server (see [[Diagnosing System Issues]]) is the next step.
- **`time_total - time_starttransfer`** is the transfer time (body download); a large body is the answer, not a slow server.

The **`%{remote_ip}`** variable is the "did `--resolve` actually work" check, and the **`%{url_effective}`** is the "where did the redirects end up" answer.

### Authentication: Headers, Basic, Bearer, mTLS
`curl` supports every auth scheme the HTTP world uses, and the flags differ in how the credential is transmitted:

| Method | Flag | What it sends | When to use |
| :--- | :--- | :--- | :--- |
| **HTTP Basic** | `-u user:pass` or `--user user:pass` | `Authorization: Basic <base64(user:pass)>` | Legacy APIs; **the password is on the command line and in shell history** |
| **Bearer token** | `-H "Authorization: Bearer $TOKEN"` | `Authorization: Bearer <token>` | OAuth2, JWT, modern APIs |
| **API key header** | `-H "X-API-Key: $KEY"` (or whatever the vendor names it) | Custom header | Stripe-style APIs |
| **API key query** | `?api_key=$KEY` in the URL | Query parameter | **The credential is in the URL and every log** — use headers instead if possible |
| **Client certificate (mTLS)** | `--cert <cert.pem> --key <key.pem>` | TLS client certificate | Service-to-service auth, zero-trust |
| **Netrc** | `--netrc` or `-n` | Reads `~/.netrc` for `machine <host> login <u> password <p>` | Scripts that must not put secrets on the command line |
| **`.curlrc`** | `-K <configfile>` | Reads `curl` flags from a file | Complex, repeatable requests |
| **Kerberos / SPNEGO** | `--negotiate -u :` | Uses the Kerberos ticket cache | Corporate APIs behind a KDC |
| **AWS SigV4** | `--aws-sigv4 "aws:amz:us-east-1:s3" --user "$AWS_ACCESS_KEY_ID:$AWS_SECRET_ACCESS_KEY"` | A signed request | `curl` against S3 without `aws-cli` |
| **OAuth2 bearer (shortcut)** | `--oauth2-bearer <token>` | `Authorization: Bearer <token>` (a convenience wrapper) | Same as the `-H` form |

The **`-u user:pass`** is the "on the command line" form, and the `ps -ef` process list, the shell history, and the CI log all show the password. The **`--netrc`** form is the "not on the command line" alternative, and the **`--config`/`-K`** form (a config file with `user = "user:pass"`) is the "not on the command line and not in the URL" form. The **`-H "Authorization: Bearer $TOKEN"`** form is the modern one, and the `$TOKEN` should come from an environment variable (which is still visible in `/proc/<pid>/environ` to the same UID — see [[Environment Variables]] §4.1 — but that is a smaller leak than the command line).

The **mTLS** form is the "the client certificate is the credential" one, which is the modern service-mesh pattern:

```bash
curl -fsS --cert /etc/app/client.crt --key /etc/app/client.key https://internal-api.example.com/healthz
```

A missing or wrong mTLS certificate fails at the TLS layer with `SSL certificate problem` or `alert handshake failure`, and the `-v` output shows the server's view of the client cert (or the lack of one).

### Unix Domain Sockets: `--unix-socket`
The `--unix-socket` flag is the "talk to a daemon that is listening on a local socket, not a TCP port" form, and it is the "inspect Docker/containerd without `docker`/`crictl` installed" tool:

```bash
# The Docker API on the local socket, without the docker CLI:
curl --unix-socket /var/run/docker.sock http://localhost/containers/json | jq '.[].Names'

# The Podman API:
curl --unix-socket /run/user/$(id -u)/podman/podman.sock http://localhost/v4.0.0/libpod/info

# Not every socket speaks HTTP: containerd's socket is gRPC (use crictl/ctr) and systemd's are D-Bus (use busctl)
```

The `http://localhost/` part of the URL is a *dummy hostname* — the connection goes to the socket, not to a TCP port on `localhost`, and the `Host:` header is `localhost` because `curl` uses the URL. The daemon behind the socket ignores the `Host:` and routes on the path, which is why the API paths (`/containers/json`, `/v1/info`) work as they do with `curl` over TCP.

The security note: `--unix-socket` with a root-owned socket (`/var/run/docker.sock`) is root-equivalent, because the Docker API is root-equivalent. The `curl --unix-socket` form does not change that — it is the same power with a different tool (see [[Containers]] §5 for the `docker.sock` mount security discussion).

### HTTP/2, HTTP/3, and the Protocol Negotiation
`curl` supports HTTP/1.1, HTTP/2, and (since 7.66 with the right build) HTTP/3 over QUIC. The protocol is negotiated via ALPN in the TLS handshake, and the `curl -v` output shows which one won (`using HTTP/2`, `using HTTP/3`). The flags that matter:

- **`--http1.1`** — force HTTP/1.1. The "the server has a buggy HTTP/2 implementation" workaround.
- **`--http2`** — prefer HTTP/2 (negotiated via ALPN). The default on most builds.
- **`--http2-prior-knowledge`** — use HTTP/2 without ALPN (cleartext `h2c`, rare).
- **`--http3`** — prefer HTTP/3. Only on builds with HTTP/3 support (`curl --version` shows the protocols).

The "which protocol did I get" check is `curl -so /dev/null -w '%{http_version}\n' https://example.com` — `1.1`, `2`, or `3`. A `1.1` on a server that is supposed to be `2` is the "ALPN was not negotiated" answer, and the `-v` output is the trace that shows what the server offered.

### `curl`'s Exit Codes, Which Scripts Must Handle
`curl` has a specific exit code for each class of failure, and the "the script failed but I do not know why" bug is often "the script checked `$?` but only printed the code, and the code is a `curl`-specific number that is not documented in the shell's `errno` table":

| Code | `CURLE_*` name | Meaning |
| :--- | :--- | :--- |
| `0` | (success) | The transfer succeeded |
| `1` | `CURLE_UNSUPPORTED_PROTOCOL` | The protocol is not supported by this `curl` |
| `2` | `CURLE_FAILED_INIT` | Initialization failed (bad option) |
| `3` | `CURLE_URL_MALFORMAT` | The URL is malformed |
| `5` | `CURLE_COULDNT_RESOLVE_PROXY` | The proxy could not be resolved |
| `6` | `CURLE_COULDNT_RESOLVE_HOST` | DNS resolution failed |
| `7` | `CURLE_COULDNT_CONNECT` | TCP connect failed (connection refused, host unreachable, firewall drop) |
| `8` | `CURLE_WEIRD_SERVER_REPLY` | The server's reply was not HTTP |
| `9` | `CURLE_REMOTE_ACCESS_DENIED` | Access denied (FTP, not HTTP) |
| `18` | `CURLE_PARTIAL_FILE` | The download was truncated |
| `22` | `CURLE_HTTP_RETURNED_ERROR` | HTTP 4xx/5xx (this is the one `-f` produces) |
| `23` | `CURLE_WRITE_ERROR` | Write to the output file failed (disk full, permission) |
| `28` | `CURLE_OPERATION_TIMEDOUT` | `--max-time` or `--connect-timeout` expired |
| `35` | `CURLE_SSL_CONNECT_ERROR` | TLS handshake failed |
| `47` | `CURLE_TOO_MANY_REDIRECTS` | Redirect loop (default `--max-redirs` is 30 since curl 8.3, 50 before) |
| `51` | (obsolete) | Was the peer-verification error before curl 7.62; merged into `60`. Old scripts still test for it |
| `52` | `CURLE_GOT_NOTHING` | The server closed the connection with no reply |
| `56` | `CURLE_RECV_ERROR` | The receive failed (RST, connection reset) |
| `58` | `CURLE_SSL_CERTPROBLEM` | A local certificate problem (client cert, CA file) |
| `60` | `CURLE_PEER_FAILED_VERIFICATION` | Certificate validation failed (expired, wrong hostname, untrusted CA) — the most common TLS error |
| `77` | `CURLE_SSL_CACERT_BADFILE` | The `--cacert` file could not be read |

The `case` in a script that distinguishes the classes:

```bash
if curl -fsS --max-time 10 https://api.example.com/healthz >/dev/null; then
  echo "OK"
else
  rc=$?
  case $rc in
    6)  echo "FAIL: DNS resolution failed (check /etc/resolv.conf, see getent hosts)" ;;
    7)  echo "FAIL: TCP connect failed (check firewall, route, listener)" ;;
    22) echo "FAIL: HTTP 4xx/5xx (check the application and its logs)" ;;
    28) echo "FAIL: timeout (check --max-time, the server's latency)" ;;
    35|58|60|77) echo "FAIL: TLS ($rc) (check cert expiry, SNI, CA bundle)" ;;
    47) echo "FAIL: redirect loop (check the server's Location headers)" ;;
    *)  echo "FAIL: curl exit $rc" ;;
  esac
  exit 1
fi
```

### `curl` Config Files and the `-K` Form
For a repeated request with many flags, the `-K <file>` (or `--config <file>`) form reads the flags from a file, one per line, in the same format as the command line (without the leading `-`):

```bash
# /etc/curl/api.cfg
url = "https://api.example.com/v1/deploys"
fail
silent
show-error
max-time = 30
# note: ${VAR} is NOT expanded by curl's config parser (comments must be on their own line)
header = "Authorization: Bearer ${API_TOKEN}"
header = "Content-Type: application/json"
request = "POST"
data = "{\"service\":\"orders-api\",\"tag\":\"v2.14.0\"}"
```

```bash
curl -K /etc/curl/api.cfg
```

The **`${API_TOKEN}` is not expanded** by `curl`'s config parser — it sends the literal string. The shell expansion happens on the command line, not inside the config file, which means the config-file form needs the value inlined or a shell wrapper that `envsubst`s the file before `curl` reads it. The `envsubst < template.cfg > /tmp/rendered.cfg && curl -K /tmp/rendered.cfg` is the common pattern, and it makes the "the secret is in the config file" trade-off (a file that must be `0600` and cleaned up). curl 8.3 and later can do it natively: `variable = %API_TOKEN` imports the environment variable, and `expand-header = "Authorization: Bearer {{API_TOKEN}}"` uses it.

### `curl` and `NO_PROXY` in Production
The proxy environment variables from [[Environment Variables]] §3 apply to `curl`, and the `NO_PROXY` handling has two gotchas that matter for cloud hosts:

- **`169.254.169.254` must be in `NO_PROXY`.** The AWS/GCP/Azure metadata service is reachable only on the link-local address, and a proxy that routes it either blocks it (breaking the instance role) or logs it (leaking the IAM credentials the metadata service returns). The `curl http://169.254.169.254/latest/meta-data/iam/security-credentials/` on an EC2 instance behind a proxy is the diagnostic; a `403`/`timeout` is the "the proxy intercepted it" answer.
- **The lowercase and uppercase forms are different variables.** `curl` reads `http_proxy` **only in lowercase** (uppercase `HTTP_PROXY` is ignored on purpose, because CGI programs receive a client's `Proxy:` header as `HTTP_PROXY`), while `https_proxy`/`HTTPS_PROXY` and `no_proxy`/`NO_PROXY` work in either case. Other tools differ, so a host with the two forms set to different values has unpredictable egress. The `env | grep -i proxy` is the check; the "pick one form and stick to it" is the fix.

The `--noproxy '*'` form disables the proxy for a single invocation (useful for a one-off `curl` against an internal service on a host whose `HTTPS_PROXY` is set for the public internet):

```bash
curl --noproxy '*' -fsS http://internal-service:8080/healthz
```

### `curl --trace` and `--trace-ascii`
For the "I need to see *everything* including the raw bytes" case, `curl` has the trace flags:

- **`--trace <file>`** — the full trace, including binary data, to a file.
- **`--trace-ascii <file>`** — the trace in ASCII (the binary data is rendered as hex/`<...>`), which is the readable form.

The `-v` flag is the human summary (it collapses the body, which is what you usually want); the `--trace` is the "I need to see the exact bytes" form. The use case is a client-cert handshake failure, an HTTP/2 protocol error, or a "the server sees a different request than I think I sent" bug — the trace shows the actual bytes on the wire.

---

> [!lab] Lab `curl-debug`: Debug HTTP with curl
> A site listens on `localhost:8082`. In `/root/answers/http.txt` write four lines: the status code of `/old`, the full redirect target it sends, the status code of `/admin`, and the value of the `X-Lab-Version` header on `/api`.
>
> ```bash
> lab setup curl-debug
> lab shell
> lab check curl-debug
> ```
>
> - [ ] Lab `curl-debug` passed

## 2. `wget` for Recursive Downloads & Resumable Artifact Mirroring

While `curl` excels at REST APIs, headers, and pipes, **`wget`** shines at unattended file downloads, resuming interrupted ISO downloads, and recursive website mirroring:

```bash
# 1. Download a file cleanly and resume (-c = continue) if the network drops mid-transfer:
wget -c https://releases.ubuntu.com/24.04/ubuntu-24.04.1-live-server-amd64.iso

# 2. Save to a custom output filename (-O) quietly (-q):
wget -qO /tmp/node_exporter.tar.gz https://github.com/prometheus/node_exporter/releases/download/...

# 3. Mirror (-m) a remote HTTP repository directory locally without climbing to parent directories (-np):
wget -m -np -nH --cut-dirs=2 -P /srv/local-repo http://repo.internal/rhel9/x86_64/
```

### The Flags That Matter for Production Downloads
`wget` is a smaller tool than `curl` (fewer protocols, fewer features), and its flags are grouped by what they solve:

**Resume and retry (the "flaky network" group):**

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| **`-c` / `--continue`** | Resume a partial download | Every large download that might be interrupted |
| **`-t <n>` / `--tries=<n>`** | Number of attempts (`0` or `inf` = unlimited) | `-t 3` for a bounded download, `-t 0` for a critical artifact |
| **`-T <sec>` / `--timeout=<sec>`** | Network timeout (all operations) | Bounded waits |
| **`--connect-timeout=<sec>`** | Connect timeout only | Catching "the host is down" |
| **`--read-timeout=<sec>`** | Read timeout only | Catching "the host is slow" |
| **`--retry-connrefused`** | Retry on `ECONNREFUSED` | A server that is starting up |
| **`--retry-on-http-error=<codes>`** | Retry on specific HTTP codes | `--retry-on-http-error=503,429` for a rate-limited API |
| **`--waitretry=<sec>`** | Wait between retries (with a backoff from 1 to `<sec>`) | Polite retries |
| **`-w <sec>` / `--wait=<sec>`** | Wait between files in a recursive download | Polite mirroring |

**Quiet / output (the "scriptable" group):**

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| **`-q` / `--quiet`** | No progress meter, no errors | Scripts (combined with the exit code) |
| **`-O <file>`** | Save to a specific filename | Download to a known path |
| **`-nv` / `--no-verbose`** | Minimal output (errors + one line per file) | The "quiet but informative" middle ground |
| **`-o <file>` / `--output-file=<file>`** | Log to a file | Long-running downloads |
| **`-a <file>` / `--append-output=<file>`** | Append to a log file | Same |

**Recursive / mirror (the "wget-only" group):**

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| **`-m` / `--mirror`** | `-r -N -l inf --no-remove-listing` (recursive, timestamping, unlimited depth) | Mirroring a repository |
| **`-r` / `--recursive`** | Recurse into links | Same as `-m` without the timestamping |
| **`-l <depth>` / `--level=<depth>`** | Maximum recursion depth | Bounding the recursion (`-l 2` = two levels) |
| **`-np` / `--no-parent`** | Do not ascend to the parent directory | **Always use with `-r`** — without it, `wget` climbs from `/rhel9/x86_64/` to `/rhel9/` to `/` and mirrors the whole site |
| **`-nH` / `--no-host-directories`** | Do not create a `<host>/` prefix | The "the files should be in the target dir, not `target/repo.internal/`" fix |
| **`--cut-dirs=<n>`** | Strip `<n>` levels of remote directories from the local path | `--cut-dirs=2` on `/rhel9/x86_64/` drops `rhel9/x86_64/` and puts the files directly in `-P <dir>` |
| **`-P <dir>` / `--directory-prefix=<dir>`** | The local base directory | The "where the mirror goes" answer |
| **`-N` / `--timestamping`** | Only download if the remote is newer | Incremental mirroring |
| **`-A <exts>` / `--accept=<exts>`** | Only download matching extensions | `-A rpm` to mirror only RPMs |
| **`-R <exts>` / `--reject=<exts>`** | Skip matching extensions | `-R html` to skip the index pages |
| **`-D <doms>` / `--domains=<doms>`** | Only follow links to these domains | Bounding the recursion to one host |
| **`--spider`** | Check the link exists, do not download | A "does this URL 200" check |

The **`-np` and `--cut-dirs`** interaction is the one that makes `wget -m` usable on a repository. Without `-np`, `wget` follows the `../` links and mirrors the entire site. Without `--cut-dirs`, the local tree has the full remote path (`repo.internal/rhel9/x86_64/Packages/...`) instead of just the last component. With both, the mirror is the `-P <dir>` with the leaf files, which is what `yum`/`dnf` needs for a local repository.

### `wget -c` vs. `wget --continue`, and the Server's `Range` Support
`wget -c` works by sending `Range: bytes=<n>-` on the resumption, and the server must respond with `206 Partial Content` for the resume to work. A server that does not support `Range` (some legacy file servers, some dynamic download endpoints) responds with `200 OK` and the *full* file, and `wget` (because of `-c`) refuses to truncate the partial file — the message is `The server does not support continued downloads, which conflicts with '-c'. Refusing to truncate existing file`. (`The file is already fully retrieved; nothing to do` is different: the local file is already the full size.)

The diagnostic is the `wget -d` (debug) output, which shows the `Range` header and the server's `Accept-Ranges` response. `curl -C -` fails the same way (`HTTP server doesn't seem to support byte ranges. Cannot resume.`, exit 33). The fix is to delete the partial file and download again.

The **`--no-clobber` (`-nc`)** flag skips files that already exist locally. Without it, a plain `wget <url>` run twice saves `file`, then `file.1` (a recursive run overwrites instead). `-nc` cannot be combined with `-N`, so it does not go with `-m`: a mirror uses timestamping (`-N`) to skip files that have not changed on the server.

### `wget --spider` and the "Is This URL Reachable" Check
`wget --spider <url>` sends a `HEAD` request (or a `GET` with `Range: bytes=0-0`) and returns `0` if the URL is reachable and `8` if the server returned an error. It is the `curl -I` equivalent for "does this link exist," and it is the "the URL in the runbook is still valid" check:

```bash
wget --spider -q https://releases.ubuntu.com/24.04/ubuntu-24.04.1-live-server-amd64.iso && echo "URL OK" || echo "URL BROKEN"
```

The exit codes: `0` = OK, `8` = server error (`4xx`/`5xx`), `4` = network error, `5` = SSL error. The `--spider` does not download, which is what makes it cheap.

### When to Use `wget` vs. `curl`
The rule of thumb: **`curl` for APIs and headers, `wget` for files and mirrors.** More precisely:

- **`curl`** — when you need to see the HTTP response (headers, status, TLS trace), send a JSON body, use a custom method, use a non-HTTP protocol, or pipe the body to another program. It is the *debugging* and *API* tool.
- **`wget`** — when you need to resume, retry, mirror a directory tree, or download a large file unattended. It is the *download manager* tool.

The overlap (a simple file download) is the case where either works, and the choice is preference. The non-overlap is the case where the choice matters: `curl` does not resume unless given `-C -` (the `curl` form of `-c`), and `wget` does not do custom HTTP methods or JSON bodies well. The modern `curl -C - -O <url>` is the `curl` resume form, and `curl --fail --retry 3 -C - -O <url>` is the "resumable, retrying, fail-fast `curl`" — which is the `wget -c -t 3` equivalent. The two tools are more similar than their reputations suggest; the difference is which one's flag set matches the task.

---

## 3. Fast Delta Synchronization with `rsync` (Production Transfer Standard!)

**`rsync`** computes rolling block checksums and transfers **only the changed byte blocks** over SSH, preserving ownership, permissions, timestamps, and symlinks—making it orders of magnitude faster and safer than `scp` for multi-gigabyte directories:

```bash
# 1. Standard production archive sync (-a = archive: recursive + links + perms + times + group + owner,
#    -v = verbose, -z = compress in transit, -P = --partial + --progress):
rsync -avzP /srv/www/ deploy@10.0.10.50:/srv/www/

# 2. Mirror directories EXACTLY (--delete removes destination files deleted from source — ALWAYS --dry-run first!):
rsync -avzn --delete /srv/www/ deploy@10.0.10.50:/srv/www/   # '-n' = --dry-run preview!
rsync -avz --delete /srv/www/ deploy@10.0.10.50:/srv/www/

# 3. Sync through a bastion Jump Host using -e 'ssh -J':
rsync -avzP -e "ssh -J ops@203.0.113.10" /var/backups/db.sql.zst deploy@10.0.10.50:/mnt/restore/

# 4. Throttle bandwidth (--bwlimit=20000 = 20 MB/s) so bulk transfers don't saturate production NICs:
rsync -avzP --bwlimit=20000 /mnt/large-dataset/ deploy@10.0.10.50:/mnt/large-dataset/
```

> [!danger] The Famous `rsync` Trailing Slash (`/`) Rule!
> - `rsync -av /srv/www/ host:/srv/www/` **(WITH trailing slash):** Copies the **contents inside** `/srv/www/` directly into `/srv/www/`.
> - `rsync -av /srv/www host:/srv/www/` **(WITHOUT trailing slash):** Creates a nested `/srv/www/www/` directory on the destination!
> Always verify with **`-n` (`--dry-run`)** before running `--delete`!

### The Flags That Define "Full Fidelity"
The scope's `-avzP` is the "normal" sync, and the full-fidelity form for a *backup* (not just a copy) is `-aHAX`:

| Flag | What it preserves | Why `-a` is not enough |
| :--- | :--- | :--- |
| **`-a`** | Recursive, symlinks, permissions, times, group, owner, device nodes | The baseline |
| **`-H`** | **Hard links** | Without it, every hardlinked path becomes a full copy (a `node_modules` tree or a `git` object store can explode from MBs to GBs) |
| **`-A`** | **POSIX ACLs** | Without it, an ACL entry like `user:promtail:r-x` is silently dropped, and the service that needed it fails |
| **`-X`** | **Extended attributes** | Without it, `setcap` capabilities, SELinux contexts, and user xattrs are lost — a binary with `cap_net_bind_service` loses it and cannot bind port 80 |
| **`--numeric-ids`** | The raw UID/GID, no name mapping | For backups, the numeric IDs are the truth; the names are a host-local opinion (see [[Copying and Renaming]] §3) |
| **`-S` / `--sparse`** | Sparse file holes | A 20 GB sparse VM image copied without it becomes a 20 GB dense file (see [[Creating & Deleting Files / Dirs]] §1) |
| **`-c` / `--checksum`** | Content checksums instead of size+mtime | The "the file has the same size and mtime but different content" case |
| **`-x` / `--one-file-system`** | Do not cross mount points | Backing up `/` without it is a backup of `/proc`, `/sys`, and every container overlay (see [[Copying and Renaming]] §3) |

The `-aHAX` form is the *backup* form; `-avzP` is the *deploy* form. The difference: a deploy overwrites the destination with the new content, and the exact ACLs are usually fine to reset; a backup is *restoring* a state that existed, and the exact ACLs and capabilities are part of that state.

### The Delta Algorithm, and Why `-z` Is Not Always Faster
`rsync`'s speed comes from two things:

1. **The quick check** — size + mtime. If they match, the file is skipped without reading it. A tree that has not changed syncs in seconds (the `-a` form on an unchanged tree is essentially a `readdir` and a `stat`).
2. **The rolling checksum** — if the quick check says "changed," `rsync` computes a checksum of the *destination's* blocks and sends them to the source, which finds matching blocks and sends only the mismatched ones. This is the "delta transfer" that makes `rsync` fast over slow links.

The `-z` (compress) flag *compresses the data in transit*, which is a win on a slow link and a *loss* on a fast link (the CPU cost of compression exceeds the bandwidth saved). The rule: `-z` on a WAN or a consumer link, no `-z` on a LAN or localhost. On a 10 GbE link or a container-to-container transfer, `-z` is measurably slower than no `-z`. The `--compress-level=0` disables it explicitly.

The **`-W` / `--whole-file`** flag disables the delta algorithm and transfers the whole file. On a *local* copy (same host, same filesystem), `rsync` enables `-W` automatically because the block-checksum computation costs more than the copy. On a remote transfer, the delta is usually worth it for large files with small changes.

The **`--checksum` (`-c`)** flag changes the quick check from size+mtime to a full content checksum, which is slower (it reads every file on both sides) but correct when the mtime is unreliable. The classic use: a file whose mtime was preserved by a copy but whose content was edited afterwards (an in-place edit that did not update mtime, or a `touch -r`).

### `--delete`: the Mirror Flag, and Its Family
`--delete` makes `rsync` a *mirror* rather than a *copy*, and it is the flag with the most ways to go wrong:

- **`--delete`** — delete destination files not in the source.
- **`--delete-during`** / **`--delete-before`** / **`--delete-after`** / **`--delete-delay`** — when to delete during the transfer. `--delete-during` (the modern default) interleaves; `--delete-before` computes the full delete list first; `--delete-delay` is a compromise. The difference matters only for very large trees.
- **`--delete-excluded`** — delete destination files that match an `--exclude` pattern but are not in the source. The common mistake: `--exclude` means "do not transfer this," **not** "do not delete this," and without `--delete-excluded`, an excluded file on the destination survives. With it, the file is deleted. Both behaviors are useful; the bug is not knowing which you have.
- **`--prune-empty-dirs` / `-m`** — do not create directories that would end up empty (it prunes them from the transfer list; it does not delete existing ones). Useful when the source has directories that exist only for excluded files.

The **dry-run** is not optional: `rsync -avhn --delete src/ dst/` prints exactly what would be transferred and deleted, with no changes made. On a production mirror, the diff between the dry-run output and what you expect is the last chance to catch a wrong `src/` or a missing `--exclude`.

The **"empty source" failure** is the most dangerous. A source path that does not exist is safe: `rsync` reports `change_dir ... failed: No such file or directory`, skips deletion because of the I/O error, and exits 23. A source that exists but is **empty** is not: `rsync -av --delete /mnt/backup/ /srv/data/` run while `/mnt/backup` is not mounted sees an empty mount-point directory and **deletes everything in `/srv/data/`**, exiting 0. The guards are `--dry-run` first and a check that the source is mounted and not empty:

```bash
# The safe pattern:
mountpoint -q /mnt/backup || { echo "/mnt/backup is not mounted" >&2; exit 1; }
[ -n "$(ls -A "$SRC")" ] || { echo "source $SRC is empty" >&2; exit 1; }
rsync -avhn --delete "$SRC/" "$DST/"     # look at it, then run without -n
# --max-delete=100 is a further brake: rsync stops deleting after 100 files
```

### `-e 'ssh -J ...'` and the Bastion Case
`rsync` over SSH uses `ssh` as the transport, and the `-e` flag overrides the `ssh` command, which is how you get a bastion (`-J`), a non-default port (`-p`), a specific key (`-i`), or a specific `ssh_config` entry:

```bash
# Bastion:
rsync -avzP -e "ssh -J ops@203.0.113.10" /var/backups/db.sql.zst deploy@10.0.10.50:/mnt/restore/

# Non-default port:
rsync -avzP -e "ssh -p 2222" ./dist/ deploy@10.0.10.50:/srv/app/

# Specific key:
rsync -avzP -e "ssh -i ~/.ssh/deploy_ed25519" ./dist/ deploy@10.0.10.50:/srv/app/

# ssh_config alias (the cleanest form — the Host block in ~/.ssh/config holds user, port, key and jump host):
rsync -avzP ./dist/ prod-web-01:/srv/app/
```

The `-e` form is the "the flags go to `ssh`, not to `rsync`" answer, and the quoting matters: the `-e` argument is one string that `rsync` splits into words itself (no shell involved). It honours single and double quotes inside the string but not backslashes, so a value with a space needs inner quotes, and the `~/.ssh/config` alias form is the one that avoids all of this.

### `--bwlimit`, `--timeout`, and the "Don't Break Production" Flags
A backup `rsync` that saturates the WAN link at 2 a.m. is fine until the incident at 2:15 a.m. and the on-call engineer cannot SSH in. The throttling flags:

- **`--bwlimit=<rate>`** — cap the transfer rate. `--bwlimit=50m` is 50 MB/s (the `m` suffix is `rsync` 3.x); `--bwlimit=500` is 500 KiB/s (the older unit). The unit ambiguity has bitten people; check `rsync --version` and use the suffix.
- **`--timeout=<sec>`** — timeout for I/O (not for connect; the connect timeout is the `ssh -o ConnectTimeout=...`). The default is no timeout, which means a hung transfer hangs the script.
- **`--contimeout=<sec>`** — connect timeout, but only for `rsync://` daemon connections; over SSH use `-e "ssh -o ConnectTimeout=10"`.

The `--bwlimit` is the correct control for a shared link; the `--timeout` is the correct control for a flaky one. The two together are the "unattended transfer that does not hang and does not starve the link" form.

### `--link-dest`: the Hardlink Snapshot Pattern
Covered in [[Copying and Renaming]] §3, but worth a mention here because `rsync` is the tool:

```bash
rsync -aHAX --delete --link-dest=/backups/2026-11-25/ /data/ /backups/2026-11-26/
```

Each day's backup is a *full* directory tree, but the unchanged files are hardlinks to the previous day's copy, so the disk cost is the delta. The restore is a `cp -a` of any day's directory (they are all complete), and the deletion of an old day is a `rm -rf` of the directory (the hardlinked files stay as long as another day references them). This is the "poor man's time machine" that every sysadmin eventually builds.

### `--inplace` vs. the Temp-and-Rename Default
By default, `rsync` writes each file to a temporary file at the destination and `rename(2)`s it into place when complete — the atomic-replacement pattern from [[Copying and Renaming]] §1. `--inplace` writes directly into the destination file, which is not atomic (a disconnect leaves a half-written file) but avoids the temp file (lower disk space, better for huge files on slow storage). For production config and data, **do not use `--inplace`** — the temp-and-rename default is the correct behavior for 99% of cases, and the "the config file is half-written after a crash" bug is `--inplace`.

### `rsync` Exit Codes and the "23 Alert"
`rsync` has a documented exit-code space (see [[Copying and Renaming]] §3 for the table). The relevant ones for a backup script:

| Code | Meaning | Action |
| :--- | :--- | :--- |
| `0` | Success | Nothing |
| `23` | Partial transfer (some files could not be transferred) | Investigate if unexpected; often a permission issue or a file that vanished |
| `24` | Some files vanished during transfer | Usually benign for a live tree |
| `30` / `35` | Timeout | Retry |
| `1` | Syntax or usage error | Fix the command |

The "the backup alerts every night on exit 23" is the `--ignore-errors` candidate (do not do that — it hides real errors) or the "the backup user cannot read a file" (the real fix) or "the tree has a file that vanishes mid-run" (the `--ignore-missing-args` case). Exit 24 is genuinely benign on a live tree — a file was deleted during the run — so a backup script usually treats `0` and `24` as success (`[ $rc -eq 0 ] || [ $rc -eq 24 ]`) rather than adding `--ignore-errors`, which hides real errors.

The `--info=progress2` flag (instead of `-P`) shows a single overall progress line rather than per-file, which is what you want for a large tree. The `-P` is `--partial --progress`, which is the resumable per-file progress; `--info=progress2` is the "how far through the whole transfer" view. The two are complementary; `-P --info=progress2` is the "resumable and overall progress" form.

### The Modern `rsync` Alternatives: `rclone`, `restic`, `borg`
`rsync` is the standard for the "keep these two directories in sync" problem, and it is the wrong tool for the "back up to object storage" problem:

- **`rclone`** — the `rsync`-for-cloud-storage tool. It speaks S3, GCS, Azure Blob, Backblaze B2, Google Drive, Dropbox, and dozens more, with `rsync`-like sync semantics. The `rclone sync /data s3:mybucket/data` is the "back up to S3" answer, and it is the correct tool for the "the backup destination is object storage, not a filesystem" case.
- **`restic`** — the encrypted, deduplicated backup tool. It is not a sync tool; it is a *backup* tool with snapshots, retention policies, and content-addressed storage. The `restic backup /data` + `restic forget --keep-daily 7` + `restic prune` is the "backup with retention" answer, and it is the correct tool for the "I want 30 days of point-in-time backups" case.
- **`borg`** — the same idea as `restic` with a different design (local or SSH-reachable repo, `borg mount` for browsing). The "the backup repo is on a NAS" answer.

The `rsync --link-dest` pattern is the *poor man's* version of these tools, and it is correct when the destination is a POSIX filesystem and the retention is "a directory per day." The `restic`/`borg` form is correct when the destination is object storage, when encryption is needed, or when the retention is "daily, weekly, monthly, yearly."

---

## 4. `scp` & `sftp` (Modern OpenSSH SFTP Protocol Shift)

```bash
# Copy a single file to/from a remote server (note uppercase '-P' for custom SSH port, unlike lowercase '-p' in ssh!):
scp -P 2222 ./app-config.yaml deploy@10.0.10.50:/etc/orders-api/

# Copy a directory recursively (-r) through a Jump Host (-J):
scp -r -J ops@203.0.113.10 ./release-bundle/ deploy@10.0.10.50:/opt/releases/

# Interactive or batch SFTP session:
sftp deploy@10.0.10.50
```
*(Modern OpenSSH (`9.0+` upstream, backported to RHEL 9's 8.7, Ubuntu 22.10+) replaced the legacy `SCP/RCP` wire protocol under the hood of `scp` with the safer **SFTP** subsystem—meaning if a remote minimal container lacks `sftp-server`, pass legacy `-O` (`scp -O file host:/tmp/`).)*

### The `-P` vs. `-p` Trap, and the SSH Flags `scp` Inherits
`scp` has two port-related flags, and they are case-sensitive:

- **`-P <port>`** — the uppercase `P` is the SSH port.
- **`-p`** — the lowercase `p` is "preserve mode, access, and modification times" (the `scp` equivalent of `rsync -a`'s metadata preservation).

The `-P 2222` (port) is the one that matters in a non-default SSH setup; the `-p` (preserve) is the "the destination has the same mtime as the source" flag, which is needed for `make`-style workflows and is *not* the default. The "I copied the file and the timestamps are wrong" bug is the missing lowercase `-p`, and the "I used `-P` and the file did not preserve times" bug is the confusion between the two.

`scp` inherits the `ssh` flags via the `-o <option>` form:

```bash
scp -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/dev/null -P 2222 ./file deploy@10.0.10.50:/tmp/
scp -i ~/.ssh/deploy_ed25519 -J ops@203.0.113.10 ./file deploy@10.0.10.50:/tmp/
```

The `-o` form is the "pass this to `ssh`" flag, and it is how you set a `ConnectTimeout`, a `ProxyJump` (the `-J` form is the shorthand), a `ServerAliveInterval`, or a specific `IdentityFile` (the `-i` form is the shorthand). The "the `scp` hung and I cannot tell why" bug is the missing `-o ConnectTimeout=10`, and the "the `scp` hangs forever after the network dropped" bug is the missing `-o ServerAliveInterval=30` (which also keeps idle NAT and firewall state alive).

### The SFTP Protocol Shift (OpenSSH 9.0+)
The legacy SCP protocol (the one in `scp` before OpenSSH 9.0) is a **simple line-oriented protocol** on top of the SSH connection, and it has a documented class of path-injection vulnerabilities (a malicious server can cause the client to write files outside the requested path, via `..` in the filename). The modern `scp` (OpenSSH 9.0+) uses the **SFTP subsystem** by default — a structured binary protocol with proper error handling and no path-injection class — and the `-O` flag forces the legacy protocol for compatibility with old servers.

The consequences:

- **The default is now safe** (the SFTP protocol), and the `-O` form is the "the remote does not have `sftp-server`" workaround.
- **The remote must have an SFTP subsystem** (`/usr/lib/openssh/sftp-server` on Ubuntu, `/usr/libexec/openssh/sftp-server` on RHEL, or `internal-sftp`), which is enabled by `Subsystem sftp` in `/etc/ssh/sshd_config`. A minimal container that does not include `openssh-sftp-server` fails with `subsystem request failed on channel 0`, and the `-O` form (or installing the sftp server) is the fix.
- **The progress and error output changed** — the SFTP form reports differently, and a script that parsed the old `scp -v` output needs the new one.

### When `scp` Is the Right Tool, and When It Is Not
`scp` is the right tool for:

- **A single small file**, to or from a host where `rsync` is not installed.
- **A quick copy in a script** that does not need resume, delta, or exclude.
- **A host where `sftp` is the only transfer** (a restricted jump host, an appliance that only allows the SSH subsystem).

`scp` is the wrong tool for:

- **A directory tree** — `scp -r` follows symlinks (copies the *target* of a symlink, not the symlink), which duplicates shared files. A tree with a symlinked `node_modules` becomes a full copy on the destination, and a "small" `scp` takes hours. `rsync -a` preserves the symlinks, which is usually what you want.
- **A large file over a slow link** — `scp` has no delta, no resume, and no partial. A `scp` that fails at 3.9 GB of a 4 GB file restarts from zero. `rsync -P` resumes, and `rsync -z` compresses.
- **A tree with exclusions** — `scp` has no `--exclude`. `rsync --exclude` is the tool.
- **A mirror** — `scp` has no `--delete`. `rsync --delete` is the tool.

The "I used `scp` because it was shorter to type" is the "the deploy took 4 hours and duplicated 50 GB" bug, and the fix is the `rsync -avzP` form that is only 6 more characters.

### `sftp` Interactive and Batch
`sftp` is the interactive (and batch) file-transfer client for the SSH SFTP subsystem. The interactive form is the "I want to browse the remote" tool:

```bash
sftp deploy@10.0.10.50
# sftp> pwd
# Remote working directory: /home/deploy
# sftp> ls
# ...
# sftp> cd /srv/app
# sftp> lcd /tmp
# sftp> get app.log
# sftp> put new-config.yaml
# sftp> bye
```

The batch form is the "run a list of commands" tool, and it is the "scriptable SFTP" answer:

```bash
# The batch commands in a file:
cat > /tmp/sftp-batch <<'EOF'
cd /srv/app/releases
put ./release.tar.gz
get logs.tar.gz
bye
EOF

sftp -b /tmp/sftp-batch deploy@10.0.10.50
```

The `-b` (`--batchfile`) flag runs the commands from the file and exits at the end, which is the "no interactive prompt, no hang" form. The `-r` flag enables recursive `get`/`put`, and the `-P` flag is the port (same as `scp`). The `-C` flag enables compression (the `-z` equivalent).

### The SFTP Subsystem Configuration
The server-side `sftp` configuration, in `/etc/ssh/sshd_config`:

```ini
Subsystem sftp /usr/lib/openssh/sftp-server          # Ubuntu
Subsystem sftp /usr/libexec/openssh/sftp-server      # RHEL
# or, the internal-sftp (OpenSSH 4.9+, no separate process, works with ChrootDirectory):
Subsystem sftp internal-sftp
```

The `internal-sftp` is the "no external process" form, and it is required for the `ChrootDirectory` and `ForceCommand internal-sftp` options in a `Match` block — which is the "restricted SFTP-only user" setup:

```ini
Match User sftpuser
    ChrootDirectory /srv/sftp/%u
    ForceCommand internal-sftp
    AllowTcpForwarding no
    X11Forwarding no
    PasswordAuthentication yes
```

The `ForceCommand internal-sftp` makes every connection a SFTP session (no shell, no port forwarding), and the `ChrootDirectory` puts the user in `/srv/sftp/<user>/`. The `ChrootDirectory` path must be root-owned and not writable by the user (the `sshd` requirement), which is the "the chroot does not work" bug — the fix is `chown root:root /srv/sftp/<user>` and the user's writable subdirectory below it.

### The `scp`/`sftp` "SFTP-Only Appliance" Pattern
Some appliances (network devices, storage arrays) only implement the SFTP subsystem, and a `scp -O` (legacy) fails against them with `subsystem request failed`. The `sftp` form (or `scp` without `-O` on OpenSSH 9.0+) is the correct client for those. The "I have a script that uses `scp -O` and the new vendor appliance does not accept it" is this, and the fix is `sftp -b` (batch) or `scp` without `-O` on the new client.

---

## 5. TLS Verification, Certificate Debugging, and the "It Works with `-k`" Trap
The `-k` / `--insecure` flag in `curl`, the `--no-check-certificate` flag in `wget`, and the "accept any host key" behavior in `scp`/`sftp` (with `StrictHostKeyChecking=no`) are all the "I am skipping the verification step" flags. They are the debugging tools, and they are the "the security is now off" answer that the runbook should never contain.

The TLS verification failures and their fixes:

| Error | Cause | Fix |
| :--- | :--- | :--- |
| `SSL certificate problem: unable to get local issuer certificate` | The CA is not in the local trust store | Install or update the `ca-certificates` package (same name on both families), add an internal CA to the trust store, or pass `--cacert /path/to/ca.pem` |
| `SSL certificate problem: certificate has expired` | The cert is past its `notAfter` date | Renew the cert (this is *correct* behavior, not a bug) |
| `SSL certificate problem: self-signed certificate` | The cert is self-signed and not in the trust store | Add the cert to the trust store (`/usr/local/share/ca-certificates/` on Debian, `/etc/pki/ca-trust/source/anchors/` on RHEL, then `update-ca-certificates` / `update-ca-trust`) |
| `SSL: no alternative certificate subject name matches target host name` | The cert's SAN does not include the requested hostname | Get a cert with the right SAN (the SNI name must be in the cert) |
| `SSL: certificate subject name '...' does not match target host name '...'` | Same as above, older `curl` wording | Same |
| `wrong version number` (OpenSSL 3) / `SSL23_GET_SERVER_HELLO:unknown protocol` (old OpenSSL) | The port is not TLS (HTTP on 443, or a non-TLS service) | Check the URL scheme (`http://` vs. `https://`) and the port |
| `gnutls_handshake() failed: ...` | TLS handshake failure at the protocol/cipher level | Check the TLS versions and ciphers (`--tlsv1.2 --tls-max 1.2` to test an older version) |
| `sslv3 alert handshake failure` | The server rejected the handshake (no shared cipher/protocol) | Check the server's TLS config (some servers disable TLS 1.0/1.1 for good reason) |
| `error:0A000086:SSL routines::certificate verify failed` (OpenSSL 3.x wording) | The chain is invalid | The same as the `unable to get local issuer` case |

The **right fix for every one of them is to fix the certificate or the trust**, not to add `-k`. The `-k` is for the *testing* phase (a self-signed staging cert), and the "the script has `-k` in production" is a security finding, not a workaround.

The **`openssl s_client`** form is the diagnostic that shows the full chain, the protocol, the cipher, and the SNI in one command:

```bash
openssl s_client -connect api.example.com:443 -servername api.example.com -showcerts </dev/null
# The output shows the full certificate chain, the negotiated protocol/cipher, and any verification errors.
```

The `-servername` is the SNI value, which is the "the cert I am seeing is for a different hostname" check — without it, `openssl` gets the default cert (which on a shared IP is often the wrong one). The `-showcerts` prints every cert in the chain, which is the "is the intermediate included" check.

The **`curl --cacert`** form is the "use this CA bundle" override, and the `curl --capath` is the "use a directory of CAs" form. The `SSL_CERT_FILE` and `SSL_CERT_DIR` environment variables are the OpenSSL equivalents that many tools (including `curl`'s OpenSSL build) honor, which is the "set the CA for one invocation without a flag" answer.

The **`--insecure` in CI** is the "the CI job has `-k` because the internal CA was not trusted" bug, and the fix is the internal CA in the trust store (or `--cacert /etc/pki/internal-ca.pem`), not the `-k`. The "the `curl` works locally and fails in CI" is almost always the CA bundle (the local machine has the corporate CA, the CI runner does not).

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **The `curl` that exits 0 on an HTTP 500.** Covered in §1: without `-f`, `curl` returns the server's error body and exits 0, and the script proceeds as if the request succeeded. The `-fsSL` form (or `-f` alone) is the fix, and the "the deploy succeeded but the app is broken" is the missing `-f`.

2. **The `curl` that hangs forever on a slow upstream.** Covered in §1: without `--max-time`, `curl` waits for the server indefinitely, and a script that `curl`s a hung upstream hangs the whole pipeline. The `--max-time 30` (or whatever the request should take) is the fix, and the "the CI job timed out" is the missing `--max-time`.

3. **The `curl` that fails TLS in CI and works locally.** Covered in §5: the CI runner's CA bundle is missing the corporate/internal CA. The `curl -v` output shows `SSL certificate problem: unable to get local issuer certificate`, and the fix is the CA in the trust store or `--cacert`, not `-k`.

4. **The `curl --resolve` that does not test what you think it tests.** Covered in §1: `--resolve` changes the connection IP and the SNI name is still the hostname, but `-H "Host: ..."` does *not* change the SNI, so a TLS virtual-host test with `-H` alone fails at the certificate. The `--resolve` (and `--connect-to`) is the correct form; the `-H` is for HTTP-layer virtual hosts on a non-TLS connection.

5. **The `wget -c` that does not resume because the server does not support `Range`.** Covered in §2: the server returns `200 OK` with the full file, `wget -c` refuses to overwrite the partial, and the download stalls. The `wget -d` shows the `Range` and the server's response; the fix is `curl -C -` (which restarts on a `200`-in-response-to-`Range`) or deleting the partial.

6. **The `wget -m` that mirrors the entire site because `-np` was missing.** Covered in §2: without `-np`, `wget` follows `../` links and mirrors the parent directories all the way to `/`. The `-np` and `--cut-dirs` are the "this directory, not its parents" answer.

7. **The `rsync` that deletes the destination because the source was wrong.** Covered in §3: `rsync --delete` with an empty or non-existent source deletes everything on the destination. The `--dry-run` first and a source-existence check before the `--delete` are the guards, and the "the source was a typo" is the "the destination is empty" bug.

8. **The `rsync` that does not preserve hard links, ACLs, or capabilities.** Covered in §3: `-a` does not include `-H` (hard links), `-A` (ACLs), or `-X` (xattrs/capabilities). A backup restored from `rsync -a` is missing the exact metadata, and a binary with `cap_net_bind_service` cannot bind port 80 after the restore. The `-aHAX` form is the fix.

9. **The `rsync` trailing slash that nested the directory.** Covered in §3: `/srv/www` (no slash) creates `/srv/www/www` on the destination; `/srv/www/` (slash) copies the contents. The `--dry-run` shows the resulting paths, and the "the tree is doubled" bug is the missing slash.

10. **The `scp -r` that duplicated the symlinked `node_modules`.** Covered in §4: `scp -r` follows symlinks and copies the targets, so a `node_modules` with 200 packages is 200 copies. The `rsync -a` form preserves the symlinks, and the "the `scp` takes hours" is the `-r` following the links.

11. **The `scp` that restarted from zero at 3.9 GB.** Covered in §4: `scp` has no resume. The `rsync -P` (or `curl -C -`) is the resume form, and the "the 4 GB download failed and I have to start over" is the `scp` limitation.

12. **The `scp -O` that fails against a modern SFTP-only server.** Covered in §4: the legacy protocol (`-O`) is rejected by servers that only implement the SFTP subsystem. The `scp` without `-O` (the SFTP default on OpenSSH 9.0+) or `sftp -b` is the fix, and the "the appliance rejects the connection" is the protocol mismatch.

13. **The `rsync` that is slower than `scp` on a local transfer because of `-z`.** Covered in §3: `-z` is CPU-bound on a fast link, and on a localhost or 10 GbE transfer it is slower than no `-z`. The "the `rsync` is slow" bug is the `-z` on a LAN, and the fix is to drop it.

14. **The `curl --unix-socket` that returns 404 because the path is wrong.** Covered in §1: the `http://localhost/` is a dummy host, and the API path is what the daemon routes on. A `curl --unix-socket /var/run/docker.sock http://localhost/containers/json` works; `http://localhost/v1.43/containers/json` pins an API version; `http://localhost/version` returns the version information; a bare `http://localhost/` is a 404. The "the socket path is right but the response is 404" is the API path, not the socket.

15. **The `curl -u user:pass` that put the password in the shell history and the process list.** Covered in §1: the `-u` form is on the command line, and `ps -ef`, `history`, and the CI log all show it. The `--netrc`, `--config`, or `-H "Authorization: Bearer $TOKEN"` forms are the "not on the command line" answer.

16. **The `wget` (or `curl -o`) that saves an HTML page as a `.tar.gz`.** A download link that answers `200 OK` with a landing page, a login page or a mirror-selection page is saved under the name you gave. (On a real 404, `wget` saves nothing and exits 8 unless `--content-on-error` is set; `curl` without `-f` saves the error page.) `file <downloaded>` ("HTML document" instead of "gzip compressed data") and a published checksum (`sha256sum -c`) are the checks.

17. **The `rsync` over a bastion that hangs because `-J` is not supported by the installed `ssh`.** The `-J` (ProxyJump) is OpenSSH 7.3+; an older `ssh` (or a minimal client) does not have it, and `rsync -e "ssh -J ..."` fails with `unknown option -- J`. The `-o "ProxyCommand ssh -W %h:%p jump"` is the older form, and the "the bastion is the problem" is the `ssh -V` check.

18. **The `rsync` `--delete` that deleted files the backup was supposed to keep.** Covered in §3: `--delete` with an `--exclude` does not delete the excluded files on the destination (they survive), but a `--delete-excluded` does (they are deleted). The `--dry-run` shows which is happening, and the "the backup lost the excluded files" is the `--delete-excluded` that was added without realizing what it does.

19. **The `curl` `NO_PROXY` that sent the metadata service call through the proxy.** Covered in §1: the `169.254.169.254` must be in `NO_PROXY`, or the metadata call (and the IAM credentials it returns) goes through the proxy. The `curl -v http://169.254.169.254/latest/meta-data/` shows the proxy's IP as the connection target, and the fix is the `NO_PROXY` entry.

20. **The `rsync` `-e "ssh ..."` with a space in a value that broke the quoting.** `rsync` splits the `-e` string into words itself, honouring quotes but not backslashes, so a value with a space needs inner quotes that survive the outer shell too. The `~/.ssh/config` alias (with the flags in the config file) is the "no quoting" answer, and the "the `-e` did not apply" is the shell eating the quotes.

21. **The `scp` that preserves the *wrong* permissions because `-p` was not set.** Without `-p`, the destination file gets the local user's umask-derived permissions, not the source's. The `-p` (lowercase) is the preserve form, and the "the copied file is `0644` instead of `0600`" is the missing `-p`. The `rsync -a` is the "preserve everything" form.

22. **The `curl` that follows a redirect to a different domain and leaks the `Authorization` header.** `curl -L` follows redirects, and by default it strips the `Authorization` header on a cross-origin redirect (a `Location:` that changes the host or scheme). The `--location-trusted` flag disables the stripping, which is the "the auth header was not sent on the redirect" fix and the "the auth header leaked to a third party" risk. The default (strip) is the safe one; the `--location-trusted` is the "I trust the redirect target" decision.

23. **The `wget` that does not retry on a `503`.** Without `--retry-on-http-error=503`, `wget` treats a `503` as a terminal error and does not retry. The `--retry-on-http-error=503,429` (and the `--retry-connrefused` for the connection-level failures) is the "retry the transient failures" form, and the "the mirror failed on a rate-limited server" is the missing retry flag.

24. **The `rsync` `--info=progress2` that shows no progress in a non-interactive log.** The `--info=progress2` output is on stderr, and a CI log that captures only stdout shows nothing. The `2>&1` redirection (or `--log-file=`) is the "capture the progress" answer, and the "the long transfer had no progress" is the stream.

25. **The `curl` `-w '%{time_total}'` that shows a different total than the wall clock.** The `time_total` is the time from the start of the `curl` invocation to the end of the transfer, which does not include the shell's startup, the DNS cache hit (which is `0`), or the redirect chain's per-hop overhead (which is included in `time_total` but not in the `time_appconnect` of the final hop). The "the `curl` measured 2s but the request felt like 5s" is the redirect chain, the connection reuse (or lack of), or the TLS session resumption.

---

## 7. Hands-On Certification Checklist
- [ ] Use `curl -svo /dev/null` and `curl -w` timing variables to inspect TLS handshake versions and TTFB latency on an HTTPS endpoint
- [ ] Practice testing an unmigrated backend IP locally using `curl --resolve "myapp.internal:443:127.0.0.1"`
- [ ] Practice `rsync -avzn --delete` (dry-run first!) between two directories, verifying the trailing-slash `/` behavior
- [ ] Transfer a file using `scp` and `sftp` across SSH
- [ ] Run `curl -v https://example.com` and identify the four layers (DNS, TCP, TLS, HTTP) in the `-v` output; then `curl -v https://expired.badssl.com` and read the TLS failure message
- [ ] `curl -fsSL https://httpbin.org/status/500; echo "exit: $?"` and `curl -sSL https://httpbin.org/status/500; echo "exit: $?"` — the `-f` difference (the first exits 22, the second exits 0)
- [ ] `curl --max-time 2 https://httpbin.org/delay/10; echo "exit: $?"` — the `--max-time` exit 28, and the "the script would have hung" lesson
- [ ] `curl -s -o /dev/null -w '%{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total}\n' https://example.com` and `--resolve example.com:443:$(dig +short example.com | head -1)` — the DNS bypass and the timing breakdown
- [ ] `curl --unix-socket /var/run/docker.sock http://localhost/version | jq` (or `podman.sock`) — the Docker API without the Docker CLI
- [ ] `curl -X POST -H 'Content-Type: application/json' -d '{"a":1}' https://httpbin.org/post` and `curl -F 'file=@/etc/hosts' https://httpbin.org/post` — the JSON body and the multipart upload
- [ ] `curl -u user:pass https://httpbin.org/basic-auth/user/pass` and `curl --netrc https://httpbin.org/basic-auth/user/pass` (with a `~/.netrc`) — the credential on the command line vs. in a file
- [ ] `curl -H "Authorization: Bearer $TOKEN" -H "X-Custom: value" https://httpbin.org/headers` — the header form, and `curl --cert ... --key ... https://httpbin.org/...` — the mTLS form
- [ ] `wget -c https://example.com/big.iso` (interrupt with `Ctrl+C`, re-run, observe the resume) and `wget --spider -q <url>` (the `$?` is 0 for 200, 8 for 404)
- [ ] `wget -m -np -nH --cut-dirs=2 -P /tmp/mirror <some-repo-url>` and compare the resulting tree to what a naive `wget -r` produces — the `-np` and `--cut-dirs` differences
- [ ] `wget -qO- <url> | head` and `curl -fsSL <url> | head` — both stream, both respect `NO_PROXY`, both need `-f` for the failure case
- [ ] `rsync -avzP /srv/www/ deploy@host:/srv/www/` and `rsync -avzP /srv/www deploy@host:/srv/www/` — the trailing-slash difference, with `--dry-run` first
- [ ] `rsync -aHAX --numeric-ids --delete --link-dest=/backups/day1 /data/ /backups/day2/` — the hardlink snapshot, `du` to confirm the space savings, `find -samefile` to confirm the hardlinks
- [ ] `rsync -avzP -e "ssh -J ops@bastion" ./dist/ deploy@host:/srv/app/` — the bastion form, and `rsync -avzP -e "ssh -p 2222"` — the port form
- [ ] `rsync -avzP --bwlimit=10m` on a large local transfer and `iostat`/`ifstat` to confirm the rate limit; `rsync -avzP -n` on an unchanged tree and observe the speed (the quick check)
- [ ] `scp -P 2222 file deploy@host:/tmp/` and `scp -p file deploy@host:/tmp/` — the `-P` (port) and `-p` (preserve) difference, and `scp -r -J ops@bastion ./bundle deploy@host:/opt/` — the bastion form
- [ ] `sftp deploy@host` with `ls`, `cd`, `get`, `put`, `bye` interactively; `sftp -b <(echo 'put file'; echo 'get file') deploy@host` for the batch form
- [ ] `ssh-keygen -F host` and `ssh -o StrictHostKeyChecking=accept-new host 'true'` — the host-key verification, and `ssh -o StrictHostKeyChecking=no` as the "do not do this in production" demonstration
- [ ] `curl -k https://expired.badssl.com` and `curl https://expired.badssl.com` — the `-k` difference (the `-k` succeeds, the non-`-k` fails with exit 60), and the "the fix is the CA, not the `-k`" lesson
- [ ] `openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null` and read the chain, the protocol, the cipher, and the verification result
- [ ] `curl -v --resolve api.example.com:443:<staging-ip> https://api.example.com/healthz` before a DNS cutover, and the `curl -fsSL --max-time 5` loop that checks multiple endpoints — the pre-cutover verification
- [ ] `curl -C - -O <url>` (the `curl` resume) and `wget -c <url>` (the `wget` resume), compare on the same URL — the two tools' resume forms
- [ ] `curl -sSL -o /dev/null -w '%{http_code} %{url_effective} %{num_redirects} %{remote_ip}\n' https://<some-url-that-redirects>` — the redirect chain diagnostic
- [ ] `curl -fsSL -o /dev/null -w '%{http_version}\n' https://example.com` — the protocol (1.1, 2, or 3), and `curl --http1.1 -fsSL -o /dev/null -w '%{http_version}\n'` — the version pin
- [ ] `curl --trace-ascii /tmp/trace.txt https://example.com` and `head -50 /tmp/trace.txt` — the full-wire trace, and the `-v` summary for comparison
- [ ] `curl -K /etc/curl/my.cfg https://example.com` (with a config file that has `header = "X-Foo: bar"`) — the config-file form, and the `envsubst` wrapper for `${VAR}` expansion
- [ ] On a host behind a proxy: `env | grep -i proxy`, `curl -v https://example.com` (shows the proxy connection), `curl --noproxy '*' -v https://example.com` (bypasses the proxy), `NO_PROXY=example.com curl -v https://example.com` (per-host bypass)
- [ ] `curl -v http://169.254.169.254/latest/meta-data/` on an EC2 instance (the IAM credentials, if allowed) and the `NO_PROXY=169.254.169.254` fix; explain why the metadata call must bypass the proxy

---

## Self-Check Questions

> [!question]- 1. A script runs `curl https://api/deploy` and the server returns 500, but the script carries on. Why?
> Without `-f`, `curl` exits 0 on any HTTP response. `-f` makes 4xx/5xx exit 22.

> [!question]- 2. Which flag stops a `curl` in a script from hanging forever, and what exit code does it give?
> `--max-time <sec>` (and `--connect-timeout` for the connect). A timeout exits 28.

> [!question]- 3. How do you test the new backend 10.0.10.50 for `api.example.com` over HTTPS before changing DNS?
> `curl -v --resolve api.example.com:443:10.0.10.50 https://api.example.com/healthz`. SNI and `Host:` stay correct; only the IP changes.

> [!question]- 4. What does `curl` exit code 60 mean?
> The server certificate could not be verified: expired, wrong hostname, or a CA that is not trusted.

> [!question]- 5. How do you resume an interrupted download?
> `wget -c <url>` or `curl -C - -O <url>`. Both need the server to support `Range` requests.

> [!question]- 6. What is the difference between `rsync -a src dst/` and `rsync -a src/ dst/`?
> Without the trailing slash, `src` itself is copied into `dst/` (giving `dst/src/`). With it, only the contents of `src` are copied.

> [!question]- 7. Which `rsync` flags make a full-fidelity backup, and what does each add?
> `-aHAX`: `-H` hard links, `-A` ACLs, `-X` extended attributes (SELinux labels, capabilities); add `--numeric-ids` for backups.

> [!question]- 8. Why is `rsync --delete` with an unmounted source directory dangerous?
> The empty mount point looks like an empty source, so everything on the destination is deleted. Use `--dry-run` and check `mountpoint -q` first.

> [!question]- 9. How do you copy a file with `scp` to a server listening on port 2222?
> `scp -P 2222 file user@host:/path/` (capital `-P`; lowercase `-p` preserves times and modes).

> [!question]- 10. Where do you add an internal CA so `curl` trusts it on RHEL and on Ubuntu?
> RHEL: `/etc/pki/ca-trust/source/anchors/` then `update-ca-trust`. Ubuntu: `/usr/local/share/ca-certificates/` (`.crt` file) then `update-ca-certificates`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Headers only, follow redirects | `curl -IL <url>` |
| Verbose TLS and HTTP trace | `curl -svo /dev/null <url>` |
| Script-safe download | `curl -fsSL --max-time 30 -o file <url>` |
| Timing breakdown | `curl -so /dev/null -w '%{time_connect} %{time_appconnect} %{time_starttransfer}\n' <url>` |
| Test a backend before DNS cutover | `curl --resolve host:443:10.0.10.50 https://host/` |
| Resume a download | `wget -c <url>`; `curl -C - -O <url>` |
| Mirror one directory | `wget -m -np -nH --cut-dirs=2 -P <dir> <url>` |
| Sync a tree (preview first) | `rsync -avhn --delete src/ host:/dst/` then drop `-n` |
| Full-fidelity backup | `rsync -aHAX --numeric-ids src/ /backup/` |
| Copy to a non-default SSH port | `scp -P 2222 file user@host:/tmp/`; `rsync -e 'ssh -p 2222' ...` |
| Batch SFTP | `sftp -b batch.txt user@host` |
| Show a server's certificate chain | `openssl s_client -connect host:443 -servername host -showcerts </dev/null` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[VPN & Overlay Networking]]
- **Related Spine Notes:** [[Standard Streams, Pipes & tee]], [[05 - Text Processing]], [[15 - Troubleshooting]]
