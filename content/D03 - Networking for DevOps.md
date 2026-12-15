---
title: "D03 - Networking for DevOps"
parent: "[[DevOps Roadmap]]"
order: 103
status: core-concept
track: devops
requires:
  - "[[13 - Networking]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Follow a request from DNS through TLS, load balancers and proxies to the service, and debug where it breaks, hop by hop."
---

# D03 - Networking for DevOps

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D02 - Programming for Ops]] | **Next:** [[D04 - Web Servers and Reverse Proxies]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> Distributed systems fail at the network. This spine takes the Linux networking spine up a layer: how requests travel from a user through DNS, load balancers and proxies to a service, and how to debug every hop.

> [!abstract] Spine node
> [[13 - Networking]] taught one host's networking: addresses, routes, DNS resolution, firewalls, `curl`, `ss`, `tcpdump`. The six notes below follow a request through a real service, each with a local lab: the HTTP protocol itself, DNS as the operator of a zone, certificates issued and renewed automatically and mutual TLS, load balancers with health checks and draining, the Linux plumbing under containers and Kubernetes Services, and finally a step-by-step method for debugging any failing request.

## Before you start

Builds on (learn these first):

- [[13 - Networking]]

Already in your notes (each of these links back here under *Where this leads*):

- [[TCP/IP Stack]]
- [[DNS & Name Resolution]]
- [[Subnetting]]
- [[IP Routing]]
- [[TLS Certificates]]
- [[HTTP Clients & File Transfers]]
- [[Firewall & Packet Filtering]]
- [[VPN & Overlay Networking]]
- [[Network Diagnostics & Packet Capture]]
- [[netstat & ss]]
- [[Traceroute]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| HTTP/1.1, HTTP/2 and HTTP/3 (QUIC), `Host` and SNI, status codes, keep-alive, caching headers, proxy headers | [[HTTP in Depth for Operators]] |
| Record types, authoritative vs cached answers, TTLs and cutovers, negative caching, split horizon, service discovery | [[DNS for Services & Service Discovery]] |
| ACME and its challenges, issuing and renewing against a local CA, shrinking lifetimes, internal CAs, mTLS, expiry monitoring | [[TLS Automation, ACME & mTLS]] |
| L4 vs L7, algorithms, health checks, draining, client IP behind a balancer, CDNs, anycast and edge caching | [[Load Balancing, Health Checks & CDNs]] |
| Namespaces, veth and bridges, a Service VIP with DNAT, the hairpin problem, CNI, service meshes, zero-trust access | [[Container Networking, Service Meshes & Zero Trust]] |
| Testing each hop in order, curl exit codes and timings, bypassing layers, packet capture, writing it up | [[Debugging a Request Hop by Hop]] |
| The Linux tools themselves: `dig`, `ss`, `mtr`, `tcpdump`, nftables, WireGuard, VXLAN | [[Network Diagnostics & Packet Capture]], [[DNS & Name Resolution]], [[VPN & Overlay Networking]] |

## Using AI here

Where it helps:

- Explaining `tcpdump`, `dig` or `curl -v` output you paste in
- Writing capture filters and `ss`/`nft` commands from a plain description
- Walking a request hop by hop when you are stuck

Keep it safe:

- Verify every claim with a real command; models get protocol details and defaults wrong
- Strip internal IPs, hostnames and tokens from captures before sharing them

## Certifications

- Part of CKA and cloud associate exams

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[HTTP in Depth for Operators]]: Read a raw HTTP request and response, and name what each header line does
1. [[DNS for Services & Service Discovery]]: Choose the right record type: `A`/`AAAA`, `CNAME`, `ALIAS`/apex records, `SRV`, `TXT`, `CAA`
1. [[TLS Automation, ACME & mTLS]]: Explain the ACME flow and choose between the `HTTP-01`, `DNS-01` and `TLS-ALPN-01` challenges
1. [[Load Balancing, Health Checks & CDNs]]: Explain the difference between L4 and L7 load balancing and when each is used
1. [[Container Networking, Service Meshes & Zero Trust]]: Explain how a container gets its own IP address: namespace, veth pair, bridge, default route, NAT
1. [[Debugging a Request Hop by Hop]]: Walk a failing request through its hops in order: DNS, route, TCP, TLS, proxy, application

## Capstone task

> [!example] Scenario
> Build a small production-shaped service on one VM, then break it the way real systems break and fix it with the method from this spine.

- [ ] Run three backends behind HAProxy with HTTP health checks, `option forwardfor`, and nginx in front terminating TLS with HTTP/2
- [ ] Serve `shop.lab.test` from your own DNS server with a 60-second TTL, and a split-horizon answer for an "internal" source address
- [ ] Get the TLS certificate for `shop.lab.test` from Pebble with an ACME client, and schedule renewal with a systemd timer that reloads nginx
- [ ] Protect an `/admin` location (or a separate port) with mutual TLS, using a client certificate from your lab CA
- [ ] Add a cron or timer job that alerts (writes to the journal is fine) when any certificate expires within 21 days
- [ ] Drain one backend, "deploy" it (restart it), and bring it back while a `while true; do curl ...; done` loop shows no errors
- [ ] Break five things, one at a time, and for each record the `curl` exit code or status, the hop, and the proof: a wrong DNS record, a stopped backend, all backends failing health, an expired or wrong-name certificate, and an nftables `drop` rule on the TLS port

Done when the zero-error drain works, and you have a one-line-per-hop write-up (see [[Debugging a Request Hop by Hop]]) for each of the five failures.

### Check it

Download [verify-d03.sh](/labs/verify-d03.sh) and read it before running it. It only sends probes (DNS, TLS and HTTP requests). Run it on the lab machine:

```bash
SITE=shop.lab.test DNS=127.0.0.1 INTERNAL_SRC=10.0.0.5 CA=~/lab/ca.crt \
  CLIENT_CERT=~/lab/admin.crt CLIENT_KEY=~/lab/admin.key bash verify-d03.sh
WATCH=60 bash verify-d03.sh      # then drain a backend while it runs
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d03 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
