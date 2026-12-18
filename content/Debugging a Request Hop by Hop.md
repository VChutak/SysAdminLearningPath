---
title: "Debugging a Request Hop by Hop"
parent: "[[D03 - Networking for DevOps]]"
order: 6
status: sub-node
difficulty: medium
aliases:
  - "Request debugging"
  - "Hop-by-hop troubleshooting"
  - "curl timings"
tags: [devops, networking, troubleshooting, curl, dig, openssl, tcpdump, mtr, runbook]
category: DevOps Roadmap
verified: 2026-12-15
---

# Debugging a Request Hop by Hop

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> "The site is down" or "the API is slow" is never one problem. A request passes through name resolution, routing, a TCP connection, a TLS handshake, one or more proxies and the application, and fails at exactly one of those steps. This note is the method that ties the D03 spine together: test each hop in order, with the one tool that answers that hop's question, and let `curl`'s exit code and timings tell you where to look. [[Network Diagnostics & Packet Capture]] is the tool reference; this is the procedure.

> [!abstract] What you will be able to do after this note
> - Walk a failing request through its hops in order: DNS, route, TCP, TLS, proxy, application
> - Map a `curl` error code to the hop that failed
> - Read `curl -w` timings to find where a slow request spends its time
> - Bypass DNS, a load balancer or a CDN to test one layer in isolation (`--resolve`, `--connect-to`, direct backend calls)
> - Confirm with a packet capture what actually happened on the wire
> - Write up findings as a short, evidence-based incident note

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **5.3** Networking issues: name resolution, connectivity, firewall and service troubleshooting |
> | **LFCS** | Networking: Monitor and troubleshoot networking |
> | **RHCSA** | Network troubleshooting appears in every task that involves a service |
> | **DevOps and platform roles** | The first 15 minutes of most incidents |

---

## 0. Set Up a Practice Area

Use the labs from the earlier notes of this spine, still running:

- nginx from [[HTTP in Depth for Operators]] (ports 8080 and 8443) with `ca.crt`
- HAProxy with three backends from [[Load Balancing, Health Checks & CDNs]] (port 8000)
- The `unbound` servers from [[DNS for Services & Service Discovery]] (ports 5353 and 5354)

```bash
sudo apt install -y tcpdump mtr-tiny bind9-dnsutils
unset http_proxy https_proxy        # see the proxy warning in the HTTP note
```

---

## 1. The Hops, in Order

> [!model] Mental model: a request is a chain, and the first broken link explains the rest
> Each hop depends on every hop before it: no address means no route, no TCP connection means no TLS, and so on up to the application. So the first hop that fails is the cause, and everything after it is only a symptom. Work left to right and stop at the first "no".

```flow
title: The hops of one HTTPS request
DNS | name to IP
->
Route | path to the IP
->
TCP | port accepts
->
TLS | valid certificate
->
Proxy / LB | healthy backends
->
Application | correct answer
```

| Hop | Question | One tool that answers it | Typical failure |
| :--- | :--- | :--- | :--- |
| 1. DNS | Does the name resolve, to the **right** address, from **this** client's resolver? | `dig @resolver name`, `getent hosts name` | `NXDOMAIN`, stale cached address, split-horizon answer |
| 2. Route | Can packets reach that address? | `ip route get IP`, `mtr -n IP` | No route, VPN not connected, asymmetric routing |
| 3. TCP | Is something accepting connections on the port? | `nc -vz host port`, `curl -v` | Refused (nothing listening, or rejected), timeout (dropped by a firewall or security group) |
| 4. TLS | Does the handshake succeed with a certificate that matches? | `openssl s_client -connect host:443 -servername name` | Expired, wrong name, missing intermediate, protocol mismatch, mTLS required |
| 5. Proxy / LB | Does the front layer answer, and does it see healthy backends? | `curl -sv`, the proxy's stats and error log | `502`, `503`, `504` |
| 6. Application | Does the backend itself answer correctly? | `curl` directly to the backend, application logs | `500`, wrong content, slow queries |

Go **in order**, and stop at the first hop that fails: everything after it is a symptom. Skipping ahead is how people spend an hour reading application logs for a request that never got past DNS.

**Practice:**

- [ ] Ask a colleague (or yourself, later) to break one hop of the lab secretly; find it with this note's order and write the one-line-per-hop summary

---

## 2. Let `curl` Tell You the Hop

One `curl -sS` call tests every hop at once, and its exit code says which one broke:

| Exit code and message | Hop | Next step |
| :--- | :--- | :--- |
| `(6) Could not resolve host` | DNS | `dig` with the resolver the client uses |
| `(7) Failed to connect ... Couldn't connect to server` | TCP: refused | Is the service running and listening on that address (`ss -ltnp`)? Firewall `REJECT`? |
| `(28) Connection timed out after N milliseconds` | Route or TCP: dropped | Firewall or security group `DROP`, wrong IP, routing; `mtr` and `tcpdump` |
| `(35) SSL connect error` | TLS handshake | `openssl s_client`; protocol or cipher mismatch, client certificate required |
| `(60) SSL certificate problem: unable to get local issuer certificate` | TLS trust | Missing intermediate on the server, or a private CA the client does not trust |
| `(60) no alternative certificate subject name matches target host name` | TLS name | Wrong certificate for this name (SNI, wrong virtual host, wrong IP) |
| `(52) Empty reply from server` / `(56) Recv failure` | Connection dropped mid-request | Proxy or backend crashed or reset the connection |
| Exit `0`, but status `5xx` | Proxy or application | Section 4 |

Reproduce them in the lab:

```bash
curl -sS --max-time 2 http://127.0.0.1:1/
# curl: (7) Failed to connect to 127.0.0.1 port 1 after 0 ms: Couldn't connect to server
curl -sS http://nonexistent.lab.test/
# curl: (6) Could not resolve host: nonexistent.lab.test
curl -sS -o /dev/null https://127.0.0.1:8443/
# curl: (60) SSL certificate problem: unable to get local issuer certificate
curl -sS -o /dev/null --cacert ca.crt --resolve wrong.lab.test:8443:127.0.0.1 https://wrong.lab.test:8443/
# curl: (60) SSL: no alternative certificate subject name matches target host name 'wrong.lab.test'
```

(The first `60` is because the lab CA is not in the system trust store: exactly what a client sees when a server sends no intermediate certificate.)

> [!tip] Refused or timed out?
> **Refused** is fast and means a host answered "nothing here": the service is down, listening on another address (`127.0.0.1` instead of `0.0.0.0`), or a firewall rejected it. **Timed out** means nothing answered at all: a firewall or security group dropped the packets, the IP is wrong, or the route goes nowhere. The two lead to different places, so always note which one you got.

**Practice:**

- [ ] Produce curl exit codes 6, 7 and 60 (both kinds) in the lab and name the hop for each
- [ ] Block port 8080 with an nftables `drop` rule, then with a `reject` rule; compare what `curl` and `tcpdump` show; remove the rules

---

## 3. Where Does the Time Go?

For "it is slow", ask `curl` for the timing of each phase:

```bash
curl -s -o /dev/null --cacert ca.crt --resolve app.lab.test:8443:127.0.0.1 \
  -w 'dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total}\n' \
  https://app.lab.test:8443/
# dns=0.000014 connect=0.000212 tls=0.002991 ttfb=0.003239 total=0.003266
```

The values are **cumulative** seconds from the start, so subtract:

| Phase | Calculation | Large means |
| :--- | :--- | :--- |
| DNS | `time_namelookup` | Slow or unreachable resolver; Kubernetes `ndots` search path ([[DNS for Services & Service Discovery]]) |
| TCP connect | `time_connect - time_namelookup` | Network distance (about one round trip), packet loss, SYN backlog full |
| TLS | `time_appconnect - time_connect` | Distance (handshake round trips), slow certificate checks (OCSP), CPU on the server |
| Server think time | `time_starttransfer - time_appconnect` | **The backend and everything behind it**: application, database, upstream APIs |
| Transfer | `time_total - time_starttransfer` | Large response, slow link, small TCP window |

Most "slow site" reports end in the server think time. If DNS, connect and TLS are small, the network is not the problem, and the next step is the application's own metrics and traces ([[D12 - Observability]]).

Run the same command several times, and from more than one place (your laptop, a server in the same network, a monitoring probe). A problem seen from one location only points to the path, not the service.

**Practice:**

- [ ] Measure the `curl -w` phases against the lab and against two public websites; compute each phase

---

## 4. Bypass Layers to Find the Broken One

Each layer in front of the application can be skipped, to test what is behind it:

| To test | Skip | Command |
| :--- | :--- | :--- |
| A server before or instead of DNS | DNS | `curl --resolve name:443:IP https://name/` |
| One specific backend behind a load balancer, with the real name | DNS and the LB choice | `curl --connect-to name:443:backend-ip:8443 https://name/` |
| The origin behind a CDN | The CDN | `--resolve` to the origin's IP (if the origin allows you) |
| The application behind a proxy | The proxy | `curl` the backend port directly, from the proxy host |
| Inside a container or pod | Everything outside | `kubectl exec ... -- curl -sv localhost:8080/healthz`, or `nsenter -t PID -n curl ...` |

```bash
# --connect-to: keep the URL (Host header and SNI) but connect somewhere else
curl -s -o /dev/null --connect-to app.lab.test:443:127.0.0.1:8443 --cacert ca.crt \
  -w '%{http_code} via %{remote_ip}:%{remote_port}\n' https://app.lab.test/
# 200 via 127.0.0.1:8443
```

Work from the outside in, or from the inside out, but compare **two adjacent layers**: if the backend answers directly and fails through the proxy, the problem is the proxy, its configuration, or the path between them.

For `5xx` from a proxy, check its view first:

```bash
echo "show stat" | socat stdio ~/lab-lb/haproxy.sock | cut -d, -f1,2,18 | grep '^app'   # backends UP/DOWN
sudo tail -n 20 /var/log/nginx/error.log      # "connect() failed (111: Connection refused) while connecting to upstream"
```

**Practice:**

- [ ] Stop nginx and compare the error from `curl` with the error through HAProxy pointing at it
- [ ] Use `--connect-to` to send a request for `app.lab.test` to a specific port while keeping the name

---

## 5. Look at the Wire

When the tools disagree, or you need proof for another team, capture the packets. One request against the lab nginx:

```bash
sudo tcpdump -i lo -nn -c 10 'tcp port 8080' &
curl -s -H "Host: a.lab.test" 127.0.0.1:8080/ >/dev/null
```

```text
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [S], seq 4228775338, ...        <- SYN
IP 127.0.0.1.8080 > 127.0.0.1.60508: Flags [S.], seq 2992876580, ack ...   <- SYN-ACK: port open
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [.], ack 1, ...                 <- handshake done
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [P.], seq 1:74, ...             <- request (73 bytes)
IP 127.0.0.1.8080 > 127.0.0.1.60508: Flags [.], ack 74, ...
IP 127.0.0.1.8080 > 127.0.0.1.60508: Flags [P.], seq 1:164, ...            <- response (163 bytes)
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [.], ack 164, ...
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [F.], ...                       <- client closes
IP 127.0.0.1.8080 > 127.0.0.1.60508: Flags [F.], ...
IP 127.0.0.1.60508 > 127.0.0.1.8080: Flags [.], ...
```

The patterns to recognise (more in [[Network Diagnostics & Packet Capture]]):

| You see | Meaning |
| :--- | :--- |
| `[S]` repeated, no answer | Packets dropped on the way or at the target: firewall, security group, routing |
| `[S]` then `[R.]` | Port closed or actively rejected |
| Handshake, request, then `[R]` from the server | Application or proxy reset the connection |
| Handshake, then nothing for a long time | The server accepted but is not answering: a hung application |
| Small packets pass, large ones disappear | MTU problem (overlays, VPNs) |

Capture on **both** ends when you can: if the client sends a SYN and the server never sees it, the problem is in between, and you have the evidence to show the network team.

For the path itself, `mtr -n -r -c 20 IP` shows loss and latency per hop. Loss at one hop that does **not** continue to later hops is usually just a router that deprioritises answering `mtr`, not real loss.

**Practice:**

- [ ] Capture one request with `tcpdump` and label every packet

---

## 6. Write It Down

A short, factual note saves the next person (and your future self) the same hour. Keep it to what you observed:

```text
Symptom:   https://shop.example.com returns 502 for ~30% of requests since 14:05 UTC.
DNS:       OK. shop.example.com -> lb-1234.elb.amazonaws.com -> 3 IPs, from office and from 1.1.1.1.
TCP/TLS:   OK. Handshake 40 ms, certificate valid until 2027-02-10, chain complete.
Proxy:     ALB target group: 2 of 3 targets healthy; i-0abc failing health check since 14:04.
Backend:   curl to i-0abc:8080/healthz -> connection refused. Service crashed: OOM kill at 14:04 (dmesg).
Cause:     Memory limit too low after release 2.14.0. Fix: rolled back at 14:31; errors stopped 14:33.
Follow-up: Raise limit, add memory alert, review why one target down gave 502 instead of retrying.
```

One line per hop, each with the evidence. It doubles as the timeline for the post-incident review ([[D14 - Reliability and Incident Response]]).

---

## 7. What You Will Stumble Upon at Work

- **"It works for me"**: different resolver (VPN, split horizon), different path (office vs home), different cached certificate chain, or a CDN edge with a different cached copy. Always ask where the person is testing from.
- **The service listens only on `127.0.0.1`**, so it works on the host and is refused from anywhere else. `ss -ltnp` shows the bound address.
- **A security group or cloud firewall** dropping packets: the symptom is a timeout, and nothing appears in the host's own firewall logs.
- **`curl` works, the application does not**: the application uses a proxy setting (`HTTPS_PROXY`), its own CA bundle, its own DNS cache, or IPv6 first while `curl` used IPv4 (`curl -4` / `-6` to compare).
- **Intermittent failures**: one bad backend of several, one bad resolver of two, one AZ or node. Repeat the request 20 times and count, or check per-backend status.
- **Time-based failures**: expired certificates, clock skew breaking TLS or tokens (`timedatectl`), cron-driven load.

---

## Self-Check Questions

> [!question]- 1. In what order do you test the hops of a failing request, and why that order?
> DNS, route, TCP, TLS, proxy, application. Each hop depends on the ones before it, so the first failing hop is the cause and everything after it is a symptom.

> [!question]- 2. `curl` fails with exit code 7 for one user and 28 for another. What is the difference?
> Exit 7 means the connection was refused quickly: a host answered that nothing accepts connections there (service down, wrong bind address, reject rule). Exit 28 is a timeout: nothing answered, typically a firewall dropping packets, a wrong IP or a routing problem.

> [!question]- 3. `curl -w` shows `connect=0.002 tls=0.010 ttfb=2.400`. Where is the problem?
> Not in the network or TLS: about 2.39 seconds pass between the end of the handshake and the first byte of the response, which is the server's processing time. Look at the application, its database and its upstream calls.

> [!question]- 4. How do you test one specific backend behind a load balancer while sending the real host name?
> `curl --connect-to name:443:BACKEND_IP:PORT https://name/` (or `--resolve name:PORT:IP`), which keeps the `Host` header and SNI but connects to the address you choose.

> [!question]- 5. In a capture, the client sends `[S]` three times and gets no reply. What does that tell you?
> The SYN packets are not answered at all: they are dropped by a firewall or security group, sent to a wrong or unreachable address, or lost on the path. A closed port would answer with a reset (`[R.]`).

> [!question]- 6. Why compare two adjacent layers rather than testing only end to end?
> An end-to-end test only shows that something is wrong. Testing the backend directly and then through the proxy shows exactly which layer, or which link between two layers, introduces the failure.

---

## Quick Cheat Sheet

| Hop | Command |
| :--- | :--- |
| DNS | `dig @RESOLVER +short NAME`, `getent hosts NAME` |
| Route | `ip route get IP`, `mtr -n -r -c 20 IP` |
| TCP | `nc -vz HOST PORT`, `ss -ltnp` (on the server) |
| TLS | `openssl s_client -connect HOST:443 -servername NAME` |
| Everything at once | `curl -sSv https://NAME/` (exit code = failed hop) |
| Timings | `curl -s -o /dev/null -w 'dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total}\n' URL` |
| Skip DNS | `curl --resolve NAME:443:IP https://NAME/` |
| Pick the backend | `curl --connect-to NAME:443:IP:PORT https://NAME/` |
| IPv4 vs IPv6 | `curl -4 ...` / `curl -6 ...` |
| Packets | `tcpdump -i any -nn 'host IP and port PORT'` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[Network Diagnostics & Packet Capture]] (the tools), [[Network Troubleshooting]], all earlier notes of this spine
- **Related:** [[HTTP in Depth for Operators]], [[DNS for Services & Service Discovery]], [[TLS Automation, ACME & mTLS]], [[Load Balancing, Health Checks & CDNs]], [[Container Networking, Service Meshes & Zero Trust]]
- **Where this leads:** [[D12 - Observability]] (metrics and traces for the "server think time"), [[D14 - Reliability and Incident Response]] (incident notes and timelines)
