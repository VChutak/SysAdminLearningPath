---
title: "DNS for Services & Service Discovery"
parent: "[[D03 - Networking for DevOps]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "DNS TTL"
  - "Split-horizon DNS"
  - "Service discovery"
  - "SRV records"
tags: [devops, networking, dns, ttl, split-horizon, service-discovery, unbound]
category: DevOps Roadmap
verified: 2026-12-15
---

# DNS for Services & Service Discovery

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[DNS & Name Resolution]] covered DNS from one Linux host's point of view: `nsswitch.conf`, `systemd-resolved`, reading `dig`. This note looks at DNS as the **operator of a service**: which records to publish, how TTLs decide how fast a change reaches users, how to plan a migration around them, how the same name can answer differently inside and outside the network, and how services find each other (Kubernetes, Consul, cloud DNS). You run your own authoritative server and caching resolver with `unbound` to watch it happen.

> [!abstract] What you will be able to do after this note
> - Choose the right record type: `A`/`AAAA`, `CNAME`, `ALIAS`/apex records, `SRV`, `TXT`, `CAA`
> - Explain authoritative servers, recursive resolvers and caches, and read the `aa` flag
> - Predict how long a change takes to reach clients from the TTL, including negative caching
> - Plan a DNS cutover: lower the TTL in advance, change, verify, raise it again
> - Set up split-horizon DNS and explain when it helps and how it hurts
> - Describe service discovery in Kubernetes, Consul and cloud DNS, and the limits of DNS-based load balancing and failover

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues (name resolution) |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution |
> | **CKA** | Services and networking: CoreDNS and Service DNS names |
> | **DevOps and platform roles** | Every migration, failover and certificate issuance touches DNS |

---

## 0. Set Up a Practice Area

`unbound` can act as a small authoritative server for a lab zone, and a second copy as a caching resolver in front of it:

```bash
sudo apt install -y unbound bind9-dnsutils      # RHEL: sudo dnf install unbound bind-utils
sudo systemctl disable --now unbound            # we run our own copies on other ports
mkdir -p ~/lab-dns && cd ~/lab-dns
```

`auth.conf`, the "authoritative" server for `lab.test` on port 5353:

```text
server:
  interface: 127.0.0.1@5353
  access-control: 127.0.0.0/8 allow
  access-control-view: 127.0.0.2/32 internal
  do-daemonize: no
  username: ""
  chroot: ""
  pidfile: ""
  local-zone: "lab.test." static
  local-data: "lab.test. 3600 IN SOA ns1.lab.test. admin.lab.test. 1 3600 600 86400 60"
  local-data: "web1.lab.test. 300 IN A 10.0.0.11"
  local-data: "web2.lab.test. 300 IN A 10.0.0.12"
  local-data: "app.lab.test. 60 IN A 10.0.0.11"
  local-data: "app.lab.test. 60 IN A 10.0.0.12"
  local-data: "www.lab.test. 300 IN CNAME app.lab.test."
  local-data: "_https._tcp.app.lab.test. 60 IN SRV 10 50 443 web1.lab.test."
  local-data: "_https._tcp.app.lab.test. 60 IN SRV 10 50 443 web2.lab.test."
  local-data: 'lab.test. 300 IN TXT "v=spf1 -all"'
  local-data: 'lab.test. 3600 IN CAA 0 issue "letsencrypt.org"'
view:
  name: "internal"
  view-first: yes
  local-zone: "app.lab.test." static
  local-data: "app.lab.test. 60 IN A 192.168.50.10"
```

`cache.conf`, a caching resolver on port 5354 that forwards `lab.test` to the server above:

```text
server:
  interface: 127.0.0.1@5354
  access-control: 127.0.0.0/8 allow
  do-daemonize: no
  username: ""
  chroot: ""
  pidfile: ""
  do-not-query-localhost: no
  domain-insecure: "lab.test."
  local-zone: "test." nodefault
forward-zone:
  name: "lab.test."
  forward-addr: 127.0.0.1@5353
```

```bash
unbound-checkconf auth.conf && unbound-checkconf cache.conf
unbound -c auth.conf & unbound -c cache.conf &
dig @127.0.0.1 -p 5353 +short app.lab.test
```

(`.test` is reserved for testing, so unbound refuses it by default; `local-zone: "test." nodefault` lifts that in the lab. A real authoritative server is BIND, Knot, NSD, PowerDNS, or a cloud service such as Route 53; the records and behaviour are the same.)

---

## 1. Who Answers: Authoritative, Recursive, Cache

> [!model] Mental model: answers are cached, and the TTL says for how long
> The authoritative server holds the truth; recursive resolvers fetch it for clients and **cache** each answer for its TTL. A change therefore reaches a client only when the cached copy it sees expires, which can be up to one full TTL later (and "this name does not exist" is cached too). That is why a cutover starts days early with lowering the TTL, not on the day with changing the record.

| Role | Job | Examples |
| :--- | :--- | :--- |
| **Authoritative server** | Holds the zone; the source of truth for its names | Route 53, Cloudflare DNS, BIND, the lab's `auth.conf` |
| **Recursive resolver** | Finds answers for clients by asking root, TLD and authoritative servers, then **caches** them | Your ISP's resolver, `1.1.1.1`, `8.8.8.8`, the company resolver, the lab's `cache.conf` |
| **Stub resolver** | The client library on each host; asks a recursive resolver | glibc, `systemd-resolved` |

```bash
dig @127.0.0.1 -p 5353 web1.lab.test | grep '^;; flags'    # flags: qr aa rd ra   <- aa: authoritative
dig @127.0.0.1 -p 5354 web1.lab.test | grep '^;; flags'    # flags: qr rd ra      <- from a cache
```

The `aa` (authoritative answer) flag tells you whether you are talking to the source or to a copy. When users see different answers, ask the authoritative server directly first: if it is right, the problem is caches and TTLs.

**Practice:**

- [ ] Run both `unbound` copies and compare the `aa` flag in their answers

---

## 2. Records an Operator Publishes

```bash
D="dig @127.0.0.1 -p 5353"
$D +short app.lab.test                 # two A records: clients pick one
$D +noall +answer www.lab.test         # www.lab.test. 300 IN CNAME app.lab.test.
$D +short SRV _https._tcp.app.lab.test # 10 50 443 web1.lab.test.  (priority weight port target)
$D +short TXT lab.test                 # "v=spf1 -all"
$D +short CAA lab.test                 # 0 issue "letsencrypt.org"
```

| Record | Use | Watch out for |
| :--- | :--- | :--- |
| `A` / `AAAA` | Name to IPv4 / IPv6 address | Several records give crude round-robin; clients often stick to the first |
| `CNAME` | Name is an alias of another name | Not allowed at the zone apex (`example.com` itself) or next to other records with the same name |
| `ALIAS` / `ANAME` / Route 53 alias | Provider-specific "CNAME at the apex": the server resolves the target and returns `A` records | Not a standard record type; works only inside that provider |
| `SRV` | Service location: priority, weight, port, host | Used by SIP, XMPP, LDAP/Kerberos (Active Directory), Consul, Kubernetes; browsers do **not** use SRV |
| `HTTPS` / `SVCB` | Newer: tells clients the HTTP versions (including HTTP/3) and addresses before they connect | Supported by current browsers; check your DNS provider |
| `TXT` | Free text: SPF, DKIM, DMARC, domain ownership proofs, ACME `DNS-01` challenges | Long values split into several strings |
| `CAA` | Which certificate authorities may issue for this domain | A wrong CAA makes certificate issuance fail ([[TLS Automation, ACME & mTLS]]) |
| `MX` | Mail servers for the domain | See [[MTA Basics]] |
| `NS` / `SOA` | Delegation, and the zone's own settings (serial, negative TTL) | The SOA's last field is the **negative caching** time |

> [!tip] Load balancers have names, not addresses
> Cloud load balancers change their IPs. Point at them with a `CNAME` (or the provider's alias record at the apex), never by copying the IPs into `A` records.

**Practice:**

- [ ] Query every record type in the lab zone and explain each field of the `SRV` answer

---

## 3. TTLs: How Fast Does a Change Arrive?

Every record carries a TTL (time to live) in seconds. A resolver may reuse the answer for that long without asking again. Ask the caching resolver twice, a few seconds apart:

```bash
dig @127.0.0.1 -p 5354 +noall +answer web1.lab.test   # web1.lab.test. 300 IN A 10.0.0.11
sleep 3
dig @127.0.0.1 -p 5354 +noall +answer web1.lab.test   # web1.lab.test. 297 IN A 10.0.0.11
```

The cache counts down. If you change `web1` now, clients behind this resolver get the old address for up to 297 more seconds. **The TTL that matters for a change is the one that was published before the change.**

**Negative answers are cached too.** A name that did not exist when someone asked stays "not existing" for the SOA's negative TTL (its last field, 60 seconds in the lab):

```bash
dig @127.0.0.1 -p 5354 +noall +authority nope.lab.test   # ... SOA ... 60
sleep 2
dig @127.0.0.1 -p 5354 +noall +authority nope.lab.test   # ... SOA ... 58
```

Creating a record right after a health check or a curious engineer asked for it means waiting out that negative TTL.

### A DNS cutover, step by step

| When | Step |
| :--- | :--- |
| At least one old TTL before | Lower the TTL (for example from 3600 to 60). Wait for the **old** TTL to expire everywhere |
| Before the change | Test the new target with the real name: `curl --resolve name:443:NEW_IP https://name/` ([[HTTP in Depth for Operators]]) |
| Change | Update the record. Keep the old server running |
| After | Watch traffic move: access logs on both sides. Check several resolvers: `dig @1.1.1.1`, `dig @8.8.8.8`, your company resolver |
| Hours to days later | Raise the TTL again. Switch the old server off only when its traffic has stopped |

Some clients ignore TTLs: long-running Java processes with old DNS cache settings, connection pools that resolve once and reuse the connection for days, and devices with their own caches. That is why the old server stays up until its logs go quiet.

| TTL | Typical use |
| :--- | :--- |
| 30 to 60 s | Records you may need to change during an incident, failover targets |
| 300 s | A sensible default for service names |
| 3600 to 86400 s | Stable records: `MX`, `NS`, `CAA`, verification `TXT` |

Low TTLs cost more queries and make you depend more on the DNS provider being up; they are not free.

**Practice:**

- [ ] Watch a TTL count down through the caching resolver, then watch a negative answer count down
- [ ] Change `web1`'s address, restart the authoritative copy, and see how long the cache keeps the old address

---

## 4. Split-Horizon DNS

The same name gives different answers depending on who asks: internal clients get a private address, the internet gets the public one. The lab has a view for clients coming from `127.0.0.2`:

```bash
dig @127.0.0.1 -p 5353 +short app.lab.test                 # outside: 10.0.0.11, 10.0.0.12
dig @127.0.0.1 -p 5353 -b 127.0.0.2 +short app.lab.test    # inside:  192.168.50.10
dig @127.0.0.1 -p 5353 -b 127.0.0.2 +short web1.lab.test   # other names: same as outside
```

`-b` sets the source address of the query, which is how the server decides. In the cloud, the same idea is a **private hosted zone** (Route 53, Azure Private DNS, Cloud DNS private zones) attached to a VPC.

| Good for | Costs |
| :--- | :--- |
| Internal traffic stays internal (no hairpin through the public load balancer) | Two copies of the truth that drift apart |
| Internal-only names never appear publicly | "Works from the office, not from home" (and the reverse) incidents |
| | VPN users get the internal or external answer depending on which resolver their laptop uses |

When debugging a split-horizon name, always say **which resolver** you asked: `dig @resolver name`, never just `dig name`.

**Practice:**

- [ ] Write down a cutover plan for moving `app.lab.test` to a new address, with times based on its TTL
- [ ] Use `-b 127.0.0.2` to see the split-horizon answer, then add a second internal-only name

---

## 5. Service Discovery

In dynamic systems, instances come and go every minute. **Service discovery** answers "where are the healthy instances of service X right now?" DNS is the most common interface to it, because every program already speaks DNS.

| System | How a client finds a service | Notes |
| :--- | :--- | :--- |
| **Kubernetes** | `my-svc.my-namespace.svc.cluster.local`, answered by CoreDNS | A normal Service name returns one stable **virtual IP**; a *headless* Service (`clusterIP: None`) returns the pod IPs directly; SRV records exist for named ports |
| **Consul** | `web.service.consul`, or its HTTP API | Only **healthy** instances are returned; health checks are part of the registration |
| **Cloud DNS** | Private zones, AWS Cloud Map | Instances register through the API or automatically |
| **Static** | A config file or a load balancer address | Simple and often good enough |

> [!example] The Kubernetes search path
> Inside a pod, `/etc/resolv.conf` contains `search my-namespace.svc.cluster.local svc.cluster.local cluster.local` and `options ndots:5`. A lookup of `api.example.com` (two dots, fewer than five) is first tried with each search suffix, so one external lookup can become several queries. Write external names with a trailing dot (`api.example.com.`) in performance-sensitive code, or lower `ndots` in the pod's `dnsConfig`.

### DNS-based load balancing and failover: the limits

Returning several `A` records, or a provider's "health-checked" or "latency-based" routing (Route 53 routing policies, Cloudflare load balancing, GeoDNS), spreads users across regions and can remove a dead one. But:

- Removal takes effect only as caches expire: a 60 s TTL means **at least** a minute of errors for some clients, usually more.
- Clients choose among several addresses however they like; many always take the first.
- DNS cannot see load or per-request errors.

Use DNS to choose a **region or site**, and a real load balancer ([[Load Balancing, Health Checks & CDNs]]) to choose an **instance**.

**Practice:**

- [ ] On any Kubernetes cluster (kind or minikube is fine): run `cat /etc/resolv.conf` inside a pod and resolve a Service name with `nslookup` or `dig`

---

## 6. What You Will Stumble Upon at Work

- **"I changed DNS an hour ago and it still points to the old server"**: the old TTL was 86400. Check with `dig @authoritative` (correct) and `dig @1.1.1.1` (cached), and wait, or lower TTLs earlier next time.
- **A `CNAME` at the apex** rejected by the DNS provider; use its alias record.
- **Certificate issuance failing** because a `CAA` record allows only another CA.
- **Kubernetes pods slow on every external call**: the `ndots:5` search path multiplying queries, sometimes with UDP packet loss on top.
- **A name that works with `dig` but not in the application**: the app uses `/etc/hosts`, `nsswitch.conf`, or its own cached answer ([[DNS & Name Resolution]]); test with `getent hosts name`.
- **Dangling records**: a `CNAME` that still points at a deleted cloud resource can be taken over by someone who creates a resource with the same name (**subdomain takeover**). Delete DNS records when you delete what they point to.

---

## Self-Check Questions

> [!question]- 1. What does the `aa` flag in a `dig` answer tell you?
> The answer came from an authoritative server for the zone, not from a cache. Comparing an authoritative answer with a cached one tells you whether a wrong answer is a stale cache or a wrong record.

> [!question]- 2. You lower a record's TTL from 86400 to 60 and immediately change the address. How long can clients still get the old address?
> Up to a day: resolvers that cached the record before the TTL change keep it for the old 86400 seconds. Lower the TTL at least one old TTL before the change.

> [!question]- 3. Why can you not put a `CNAME` on `example.com` itself, and what do DNS providers offer instead?
> The apex must have `SOA` and `NS` records, and a `CNAME` cannot coexist with other records of the same name. Providers offer non-standard alias records (`ALIAS`, `ANAME`, Route 53 alias) that resolve the target server-side and return `A`/`AAAA` records.

> [!question]- 4. What is negative caching, and where is its duration set?
> Resolvers cache "this name does not exist" (`NXDOMAIN`) answers. The duration comes from the zone's SOA record (its last field, limited by the SOA's own TTL).

> [!question]- 5. Name one benefit and one risk of split-horizon DNS.
> Benefit: internal clients reach services over private addresses and internal names stay private. Risk: two versions of the zone drift apart, and answers depend on which resolver a client uses, causing "works here, fails there" incidents.

> [!question]- 6. Why is DNS a poor tool for fast failover between instances?
> Changes reach clients only after cached answers expire, clients choose among multiple addresses unpredictably, and DNS knows nothing about load or request errors. Use it to pick a region, and a load balancer with health checks to pick an instance.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Ask a specific server | `dig @SERVER name` |
| Just the answer / answer with TTL | `dig +short name` / `dig +noall +answer name` |
| A record type | `dig name MX` (`TXT`, `CAA`, `SRV`, `AAAA`, `HTTPS`) |
| Authoritative servers of a zone | `dig +short NS example.com` |
| Ask from another source address | `dig -b ADDR @SERVER name` |
| Follow the delegation | `dig +trace name` |
| What the system (nsswitch) resolves | `getent hosts name` |
| Compare public resolvers | `for s in 1.1.1.1 8.8.8.8 9.9.9.9; do dig @$s +short name; done` |
| Kubernetes Service name | `SERVICE.NAMESPACE.svc.cluster.local` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[DNS & Name Resolution]] (the host side and `dig` basics), [[HTTP in Depth for Operators]]
- **Next:** [[TLS Automation, ACME & mTLS]]
- **Related:** [[Load Balancing, Health Checks & CDNs]], [[Container Networking, Service Meshes & Zero Trust]], [[MTA Basics]] (MX, SPF, DKIM)
- **Where this leads:** [[D09 - Kubernetes]] (CoreDNS, Services), [[D11 - A Cloud Provider (AWS)]] (Route 53, private hosted zones), [[D14 - Reliability and Incident Response]] (DNS failover in runbooks)
