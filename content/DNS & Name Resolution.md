---
title: "DNS & Name Resolution"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: hard
aliases:
  - "DNS"
  - "DNS  Name Resolution"
  - "DNS Resolution"
tags: [devops, linux, rhcsa, linux-plus, dns, systemd-resolved, resolvectl, dig, nsswitch, resolv-conf, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# DNS & Name Resolution (`/etc/nsswitch.conf`, `/etc/hosts`, `systemd-resolved`, `dig` & Split-DNS)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production SRE)
> *"It's always DNS."* Roughly half of all production service-discovery, TLS certificate, and Kubernetes inter-pod outages stem from misconfigured name resolution, stale negative DNS caches, or `ndots:5` search-domain amplification. Mastering the Linux **NSS lookup chain (`/etc/nsswitch.conf` → `/etc/hosts` → `systemd-resolved` / `/etc/resolv.conf`)** and **`dig` / `resolvectl`** lets you pinpoint any DNS failure in seconds.
>
> The senior-SRE layer is **understanding that "DNS" is at least five different things on a Linux host**, and the failure modes do not look alike. There is `getaddrinfo(3)` in glibc, which is what *every application actually calls*. There is the NSS chain that `getaddrinfo` walks (`nsswitch.conf`), which is where `/etc/hosts` wins over DNS and where a corporate LDAP directory can resolve a name that DNS has never heard of. There is the stub resolver (`systemd-resolved`, `dnsmasq`, `unbound`, or the plain `resolv.conf`), which decides *which* upstream servers are queried and *in what order*. There is the recursive resolver upstream (the ISP's, the cloud provider's, or the corporate one), which is where `NXDOMAIN` and `SERVFAIL` actually originate. And there is the authoritative server, which is where the *fact* of a name lives, and which you almost never touch. A DNS ticket is the art of determining **which of the five is lying**, and every command in this note is a discriminator that eliminates one or more of the five. `dig +short` tells you the *answer*; `dig @<server>` tells you *which server gave it*; `resolvectl query` tells you *what the OS would return*; `resolvectl status` tells you *what the OS would ask*; and `getent hosts` tells you *what the application sees*, which is the only one that matters for "the app cannot resolve the name." **The rest of this note is the mapping between those five layers and the tools that separate them.**

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Configure hostname resolution**: `/etc/hosts`, DNS servers and search domains in the NetworkManager profile (`ipv4.dns`, `ipv4.dns-search`), `hostnamectl`, checking with `getent hosts` and `dig` |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: Name resolution: `nsswitch.conf`, `resolv.conf`, `systemd-resolved`, `dig`/`host`/`nslookup` |
> | **LPIC-1 (v5.0)** | **109.4** Configure client side DNS. Topics: `/etc/hosts`, `/etc/resolv.conf`, `/etc/nsswitch.conf`, `host`, `dig`, `getent`, systemd-resolved |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution; Networking: Monitor and troubleshoot networking |

---

## 1. The Linux Hostname Resolution Order (`/etc/nsswitch.conf`)

> [!model] Mental model: ask locally first, then ask someone who knows
> A program never talks to DNS directly; it asks the C library, which walks a list of sources in `nsswitch.conf` and stops at the first answer. Only when local sources have nothing does the question leave the machine, usually through a local cache (`systemd-resolved` on `127.0.0.53`) to a recursive resolver that does the real legwork. That is why `/etc/hosts` can "override DNS", and why `dig` (which skips `/etc/hosts`) and `getent hosts` (which does not) can disagree.

```flow
title: Where getaddrinfo("db.internal") looks
application | getaddrinfo()
-> glibc reads nsswitch.conf
files: /etc/hosts | first answer wins
-> no match
dns or resolve | systemd-resolved cache, or nameserver in resolv.conf
-> cache miss
recursive resolver | asks root, TLD, then the authoritative server
```

Whenever any Linux application calls `getaddrinfo("db.internal")`, `glibc` consults **`/etc/nsswitch.conf`** first:

```conf
# /etc/nsswitch.conf
hosts:      files dns myhostname
```
1. **`files` (`/etc/hosts`):** Checked **first** by default! Static local IP-to-hostname overrides live here (used for bootstrap cluster nodes, local testing, and blocking domains).
2. **`dns` (`/etc/resolv.conf` / `systemd-resolved`):** Queried if no match exists in `/etc/hosts`.
3. **`myhostname`:** Resolves the local machine's own hostname (`hostnamectl`) even if the network is completely disconnected.

### What `getaddrinfo` Actually Walks
The `hosts:` line in `nsswitch.conf` is a **list of sources**, evaluated **left to right**, and the first source that returns an answer wins. Each source is a shared library (an NSS module) that glibc `dlopen`s at runtime:

| Source token | NSS module | What it consults |
| :--- | :--- | :--- |
| `files` | `libnss_files.so` | `/etc/hosts` (and `/etc/networks` for network names) |
| `dns` | `libnss_dns.so` | The resolver configured by `/etc/resolv.conf`, unless `systemd-resolved` has taken over that file |
| `myhostname` | `libnss_myhostname.so` (systemd) | The local hostname and its addresses, resolved locally without touching the network |
| `mymachines` | `libnss_mymachines.so` (systemd) | Names of local systemd-nspawn containers |
| `resolve` | `libnss_resolve.so` (systemd) | `systemd-resolved` via its D-Bus API — the modern replacement for `dns` when systemd-resolved is the resolver |
| `ldap` | `libnss_ldap.so` (SSSD) | An LDAP directory (rare for `hosts:`, common for `passwd:`/`group:`) |
| `sss` | `libnss_sss.so` (SSSD) | The SSSD daemon, which fronts LDAP/AD/FreeIPA for users *and* can be configured for hosts |
| `wins` | `libnss_wins.so` (Samba) | A Windows NBNS/WINS server (legacy, rarely relevant today) |

Real defaults differ more than most guides admit:

```conf
# Ubuntu 24.04 server / container (checked: libnss-resolve is not installed)
hosts:      files dns
# Ubuntu desktop (avahi installed)
hosts:      files mdns4_minimal [NOTFOUND=return] dns
# RHEL 9/10 (generated by authselect)
hosts:      files dns myhostname
# Fedora workstation (nss-resolve in use)
hosts:      files myhostname mdns4_minimal [NOTFOUND=return] resolve [!UNAVAIL=return] dns
```

Ubuntu still sends queries through `systemd-resolved`, but via the classic `dns` module talking to the `127.0.0.53` stub in `/etc/resolv.conf`, not through `resolve`. The Fedora line is the full form; three things about it are non-obvious:

- **`mdns4_minimal`** is a `.local` multicast-DNS source. It is *only* for names ending in `.local` (the mDNS convention), and the `[NOTFOUND=return]` condition means "if it returns not-found, stop the chain and do not ask DNS." This is how `.local` names are prevented from leaking to public DNS, which was a real problem before mDNS existed.
- **`resolve`** is the systemd-resolved source. The `[!UNAVAIL=return]` condition means "if systemd-resolved is *unavailable* (the D-Bus service is down), stop and return the failure rather than falling through to `dns`." That is deliberate: if `systemd-resolved` has crashed, you want a clear failure (and a diagnostic), not a silent fall-through to `resolv.conf` which may or may not be configured.
- **`dns`** is still there at the end, so a host whose `resolve` source is unavailable for some reason can still fall back. And **`myhostname`** is last, so the local hostname always resolves.

The lesson: **the order in `nsswitch.conf` and the `[CONDITION=action]` brackets are policy**, not decoration. A host that "cannot resolve `db.internal` even though `dig` returns an answer" is very often a host whose `nsswitch.conf` has `resolve` with a condition that stops the chain early, or whose `mdns4_minimal` grabbed the `.local` suffix before DNS was asked.

### The `[CONDITION=action]` Bracket Syntax
The bracket syntax is glibc's per-source condition language, and it is rarely explained in tutorials. The general form is `[CONDITION=ACTION]` after a source name:

| Condition | Triggers when the source returned... | Common action |
| :--- | :--- | :--- |
| `SUCCESS` | A successful answer | `return` (the default — success stops the chain) |
| `NOTFOUND` | "No such name" (a valid answer of "none") | `continue` or `return` |
| `UNAVAIL` | The source is unavailable (e.g., network down, D-Bus closed) | `continue` or `return` |
| `TRYAGAIN` | A temporary failure (SERVFAIL, timeout) | `continue` or `return` |

The *action* can be one of:

- **`return`** — stop the chain and return whatever the source returned (success or failure).
- **`continue`** — continue to the next source, but **remember the failure** and use it if a later source does not succeed.
- **`merge`** — combine the results with the next source.

The default action for `SUCCESS` is `return`; the default for `NOTFOUND`, `UNAVAIL`, and `TRYAGAIN` is `continue`. The brackets exist to change those defaults. The `[NOTFOUND=return]` after `mdns4_minimal` is saying "if mDNS returns not-found, do not fall through to DNS" — which is the `.local` isolation policy. The `[!UNAVAIL=return]` after `resolve` is saying "if systemd-resolved is unavailable, do not fall through to the `dns` source either" — which is the "make the failure visible" policy.

### Debugging the NSS Chain: `getent` and `strace`
The single most useful command for "what does the application see" is `getent hosts`:

```bash
getent hosts db.internal
# 10.0.10.25      db-primary.prod.internal db-primary

getent ahosts db.internal          # same query, but returns the full getaddrinfo() output
getent ahostsv4 db.internal        # A-only
getent ahostsv6 db.internal        # AAAA-only
```

`getent` calls the same `getaddrinfo` the application calls, through the same `nsswitch.conf` chain. If `getent hosts <name>` returns an answer but `dig <name>` does not, the answer is coming from `/etc/hosts`, from `mdns`, or from a source other than DNS. If `getent` returns nothing but `dig` does, the NSS chain is not reaching the `dns` source (a condition in the bracket syntax, or `resolve` failing).

For the full trail, `strace` on the application's `getaddrinfo` call shows which NSS modules it opened and in what order:

```bash
strace -f -e trace=openat,connect -s 200 <command> 2>&1 | grep -E 'libnss|/etc/hosts|resolv|connect.*:53'
```

The `openat("libnss_*.so")` lines are the NSS modules glibc loaded; the `connect(...:53)` lines are the resolver queries to upstream servers. Both together show the full chain — the modules loaded (which tells you which sources are configured) and the connections made (which tells you which sources actually answered).

### `/etc/hosts` Format, and the Failure Modes That Come From It
```text
127.0.0.1   localhost localhost.localdomain
::1         localhost localhost.localdomain
10.0.10.25  db-primary.prod.internal db-primary
```

The format is `<address> <canonical-name> [aliases...]`, whitespace-separated, one entry per line, `#` starts a comment. The failure modes:

- **Missing `localhost` entry** — an app that does `connect("localhost", ...)` fails, because `localhost` is not a DNS name (well, it is, but it is not resolvable on every network), and `getaddrinfo("localhost")` returns nothing. The `127.0.0.1 localhost` and `::1 localhost` lines are **required** by the FHS and by every daemon that assumes them.
- **`127.0.1.1`** — Debian/Ubuntu put the hostname on `127.0.1.1` (a loopback address on the 127.0.0.0/8 network) rather than `127.0.0.1`, so that the host can resolve its own hostname to a loopback address even when the network is down. This is why `hostname -i` on Ubuntu often returns `127.0.1.1` and not the real IP.
- **Stale entries that shadow real DNS** — a host with `10.0.10.25 db-primary` in `/etc/hosts` will never see a DNS change to that name, because `files` is first in the chain. This is the *intended* behavior (an admin override), and it is also the source of "we changed the DNS record and the host still resolves to the old IP" — the answer is `getent hosts <name>` showing the `/etc/hosts` value, and the fix is to remove the line.
- **Trailing dots and case** — `db-primary.prod.internal.` (with a trailing dot) is a *fully-qualified* name, and `getaddrinfo` will not append search domains to it. `db-primary.prod.internal` (no trailing dot) is *partially-qualified*, and the resolver may append search domains. In `/etc/hosts`, the distinction does not matter (the entry is matched as a string), but in the resolver it does (see §2).

### Blocking Domains via `/etc/hosts`
The "block a domain" pattern is a legitimate use of `/etc/hosts`, and it is what ad-blockers do:

```text
0.0.0.0  ads.example.com tracker.example.com
```

`getaddrinfo("ads.example.com")` returns `0.0.0.0`, which routes the connection to "nowhere" (the kernel rejects `connect` to `0.0.0.0` with `ENETUNREACH` on Linux, which the application sees as a network error). The `0.0.0.0` form is more effective than `127.0.0.1` (which routes to the local host, where a service *might* be listening) — the "null route" is `0.0.0.0`, not `127.0.0.1`. Modern hosts often use `0.0.0.0` for this reason.

---

> [!lab] Lab `dns-hosts`: Point a name at an address locally
> Make `app.internal` resolve to `10.20.30.40` on this machine only. Then compare `getent hosts app.internal` with `dig app.internal`, and write in `/root/answers/dns.txt` the tool that ignores `/etc/hosts`.
>
> ```bash
> lab setup dns-hosts
> lab shell
> lab check dns-hosts
> ```
>
> - [ ] Lab `dns-hosts` passed

## 2. Modern `systemd-resolved` & `/etc/resolv.conf` (`127.0.0.53`)

On modern Ubuntu (`18.04+`) and Fedora (33+), **`systemd-resolved`** runs a local caching & Split-DNS stub resolver listening on **`127.0.0.53:53`**, and `/etc/resolv.conf` is a symlink pointing to `/run/systemd/resolve/stub-resolv.conf`.

> [!warning] RHEL and Debian do not use it by default
> RHEL 9 and 10 do not run `systemd-resolved` (it is in the separate `systemd-resolved` package). `/etc/resolv.conf` there is a regular file headed `# Generated by NetworkManager`, so `resolvectl` fails and DNS is set in the connection profile with `nmcli`. Debian 12 likewise leaves `resolv.conf` to DHCP/ifupdown unless you install `systemd-resolved`.

```bash
# 1. Inspect global and per-interface DNS servers, search domains & DNSSEC status:
resolvectl status

# 2. Query DNS through the exact OS resolver stack (honors /etc/hosts, split-DNS & cache!):
resolvectl query api.internal.example.com

# 3. Flush the local systemd-resolved DNS cache immediately after updating DNS records:
sudo resolvectl flush-caches

# 4. View DNS cache hit/miss statistics:
resolvectl statistics
```

### The Five Things `/etc/resolv.conf` Can Be
`/etc/resolv.conf` is one of the most re-written files on a Linux host, and what it actually is depends on what wrote it last. The candidates you will meet:

| Written by | Resulting `/etc/resolv.conf` | How to recognize |
| :--- | :--- | :--- |
| **`systemd-resolved`** (the modern default) | Symlink to `/run/systemd/resolve/stub-resolv.conf` (or `/run/systemd/resolve/resolv.conf` for "no stub") | `readlink -f /etc/resolv.conf` shows `/run/systemd/resolve/...` |
| **`NetworkManager`** (classic mode) | A regular file with `# Generated by NetworkManager` at the top | `head /etc/resolv.conf` shows the header |
| **`netplan`** (Ubuntu server) | A symlink to `/run/systemd/resolve/stub-resolv.conf` (netplan drives resolved) | `readlink -f` shows the same as systemd-resolved |
| **`dhclient` / `dhcpcd`** (older DHCP clients) | A regular file with `# Generated by dhclient` (or no header at all) | `ps` shows `dhclient` or `dhcpcd` |
| **The admin** (manual edit) | A regular file | Any edit is overwritten at the next network event |

The **"anything I put here is overwritten"** rule is the one that costs the most time. Every one of the writers above will re-write the file on the next network event: a DHCP lease renewal, a VPN up/down, a `systemctl restart NetworkManager`, a WiFi switch, a `netplan apply`. A manual edit is a fix that lasts until the next network event — which for a laptop can be minutes.

The correct way to set a DNS server depends on the writer:

```bash
# NetworkManager (persistent, per connection):
nmcli connection modify "Wired connection 1" ipv4.dns "10.0.0.2 1.1.1.1"
nmcli connection modify "Wired connection 1" ipv4.ignore-auto-dns yes
nmcli connection up "Wired connection 1"

# netplan (persistent, declarative — /etc/netplan/*.yaml):
# network:
#   version: 2
#   ethernets:
#     ens5:
#       dhcp4: true
#       nameservers:
#         addresses: [10.0.0.2, 1.1.1.1]
#         search: [prod.internal]
# netplan apply

# systemd-resolved (global, when the interface DNS is not enough — /etc/systemd/resolved.conf.d/*.conf):
# [Resolve]
# DNS=10.0.0.2 1.1.1.1
# Domains=~.          # catch-all; every name goes to these servers
# systemctl restart systemd-resolved
```

The `nmcli` form is per-connection (good — a VPN's DNS does not leak into the office WiFi). The netplan form is the Ubuntu server standard. The `resolved.conf` form is the global fallback (used when an interface has no DNS or for a catch-all server).

### `/etc/resolv.conf` Directives, Precisely
The file format is small and the details matter:

```conf
nameserver 10.0.0.2          # Primary upstream DNS server (Linux queries top-down; max 3 nameservers!)
nameserver 1.1.1.1           # Secondary fallback DNS server
search prod.internal svc.cluster.local   # Appended to short single-label hostnames (e.g., 'curl redis')
options timeout:2 attempts:2 ndots:2     # Failover in 2s instead of default 5s!
```

Each directive:

- **`nameserver <ip>`** — an upstream server. The glibc resolver queries them **in order**, not in parallel, and **stops at the first that returns a non-`SERVFAIL`/non-`REFUSED` answer**. The limit is **3 servers** (the resolver truncates to the first 3 lines). This is why "the secondary DNS works" is often a lie: if the primary is *up* but returns `NXDOMAIN`, the resolver takes that as the answer and never tries the secondary.
- **`search <domain> [<domain>...]`** — the search list. For a bare name (`redis`), the resolver appends each search domain in order and queries the resulting FQDN. The result is cached. This is why `curl redis` works when `search svc.cluster.local` is set — the resolver tries `redis.svc.cluster.local` (and matches).
- **`domain <domain>`** — the older, single-domain form. One search domain only. `search` supersedes it.
- **`options ndots:N`** — the "dots threshold." A name with **fewer than N dots** gets the search list applied *before* being queried as-is; a name with N or more dots is queried as-is first, then the search list. The default is `ndots:1` on most systems; Kubernetes sets `ndots:5`, which is the source of the amplification trap in §4.1.
- **`options timeout:N`** — how long to wait for a response from each nameserver before trying the next. The default is `5` seconds. On a network with a dead primary, the resolver waits 5 seconds per query, per server, before moving on — which is why an unreachable primary DNS is catastrophic for latency (every new name costs 5+ seconds).
- **`options attempts:N`** — how many times to query each nameserver before giving up. The default is `2`. Doubling `timeout × attempts` for the primary is the "how long does a query take when the primary is down" number.
- **`options rotate`** — round-robin across the nameservers instead of always starting at the first. Useful for load balancing DNS across two servers; rarely used because DNS is cheap and the "always first, fall back" policy is more predictable.

The **resolver's algorithm**, in plain English: for a name `x.y.z`, count the dots. If the count is `< ndots`, try each search domain first (`x.y.z.search1`, `x.y.z.search2`, ...). If none match, try `x.y.z.` (the FQDN, with a trailing dot). If the dot count is `>= ndots`, reverse the order: try `x.y.z.` first, then the search domains. Every result is cached with its TTL, and negative results (`NXDOMAIN`) are cached **briefly** (the SOA's minimum, or a system-configured negative TTL, typically 30–300 seconds).

### `systemd-resolved` in Detail
`systemd-resolved` is a local stub resolver + cache + split-DNS router. Its architecture:

- It listens on **`127.0.0.53:53`** (the stub) — every `getaddrinfo` from an application goes here, not to the upstream servers directly.
- It listens on **`127.0.0.54:53`** (the "default" stub) on some versions — a rarely-used alternate for tests.
- It maintains a **per-link** set of upstream DNS servers and per-link search domains, discovered from DHCP, from NetworkManager, from netplan, or from `resolved.conf`.
- It applies **split-DNS routing**: a query for `corp.internal` goes to the `wg0` link's DNS servers; a query for `api.example.com` goes to the default link's servers. The routing is by *search domain*, not by destination IP.
- It caches positive and negative answers with the TTLs from the records (and a negative TTL for `NXDOMAIN`).
- It does DNSSEC validation (if `DNSSEC=yes` in `resolved.conf`, or `allow-downgrade` for a softer mode).

The **`resolvectl` family**, precisely:

| Command | What it does |
| :--- | :--- |
| `resolvectl status` | Per-link DNS servers, search domains, DNSSEC setting, and the current routing table. **The most useful single command on a systemd-resolved host.** |
| `resolvectl query <name>` | The OS-level query — goes through the *entire* NSS chain, including `/etc/hosts`, mDNS, and split-DNS routing. Returns what the application would get. |
| `resolvectl flush-caches` | Clear the local cache. **The fix for "I changed the DNS record and the host has the old one."** |
| `resolvectl statistics` | Cache hits/misses, upstream queries, DNSSEC validation outcomes. |
| `resolvectl dns <link>` | The per-link DNS servers (also visible in `status`). |
| `resolvectl domain <link>` | The per-link search domains / routing domains (the `~corp.internal` form means "this link is authoritative for that domain, route those queries here"). |
| `resolvectl revert <link>` | Reset a link's DNS config to the DHCP-provided defaults. |
| `resolvectl query --legend=no <name>` | A quieter query output for scripts. |
| `resolvectl monitor` | Live stream of DNS traffic through resolved — **the `tcpdump` of systemd-resolved**, showing every query and its answer, in real time. Excellent for split-DNS debugging. |

The `resolvectl monitor` in particular is worth knowing for incident response: it shows, in real time, which *upstream server* each query was sent to, and which returned the answer. A split-DNS failure that `dig` cannot reproduce (because `dig` bypasses resolved) is visible in `resolvectl monitor` immediately.

### When `systemd-resolved` Is Not the Resolver
Not every host runs systemd-resolved. The alternatives, and how to detect them:

- **`dnsmasq`** — the classic caching resolver for routers and small networks. Listens on `127.0.0.1:53` (or an interface), often with `/etc/dnsmasq.d/` config. `ps -ef | grep dnsmasq`, `ss -tulpn | grep :53`.
- **`unbound`** — a validating recursive resolver. Common on BSD-style setups and on hosts that want DNSSEC without a forwarder. `ps -ef | grep unbound`, `unbound-control status`.
- **`bind` (`named`)** — a full DNS server. Common on hosts that *are* the authoritative server or a caching recursive resolver for a network. `ps -ef | grep named`, `rndc status`.
- **`nscd`** — the pre-systemd caching daemon. Caches `passwd`, `group`, and `hosts`. On systems without systemd-resolved, `nscd` may be the cache. `systemctl status nscd`, `nscd -g`.
- **`sssd`** — SSSD caches the `hosts` source in some configurations. `systemctl status sssd`, `sss_cache -H` clears the host cache.
- **No resolver at all** — `/etc/resolv.conf` is the full picture, and every application queries the upstream servers directly. Rare on modern systems but still the case on minimal containers.

The **check** that identifies which one is running:

```bash
# Who is listening on port 53 locally?
sudo ss -tulpn 'sport = :53'
# If it is 127.0.0.53:53 → systemd-resolved
# If it is 127.0.0.1:53 → dnsmasq, unbound, or named
# If nothing → no local resolver; apps query upstream directly

# What does /etc/resolv.conf say?
readlink -f /etc/resolv.conf

# Is systemd-resolved the active manager?
systemctl is-active systemd-resolved
resolvectl status 2>/dev/null | head
```

The "the fix is `resolvectl flush-caches`" advice only applies to a systemd-resolved host. On a dnsmasq host the equivalent is `systemctl restart dnsmasq` (or `kill -HUP` the dnsmasq PID); on an unbound host it is `unbound-control flush_zone`; on a host with no local resolver there is nothing to flush (the negative cache is in the *upstream* recursive resolver, which is not yours to flush).

---

## 3. Master `dig` Diagnostics (Replacing Legacy `nslookup` & `host`)

**`dig`** (from `bind-utils` on RHEL or `dnsutils`/`bind9-dnsutils` on Debian/Ubuntu) is the gold standard DNS troubleshooting tool:

```bash
# 1. Clean single-line answer (+short) for A, AAAA, CNAME, MX, TXT, NS, or PTR records:
dig +short api.example.com A
dig +short api.example.com AAAA
dig +short example.com MX
dig +short example.com TXT

# 2. Reverse DNS lookup (-x): Map an IP address back to its PTR hostname:
dig +short -x 8.8.8.8
# Output: dns.google.

# 3. Query a SPECIFIC DNS server directly (@server) — bypasses local cache & tests internal vs. public DNS!
dig @10.0.0.2 db-primary.prod.internal +short
dig @8.8.8.8 example.com +noall +answer +stats

# 4. Trace full iterative delegation from Root (.) -> TLD (.com) -> Authoritative Nameservers (+trace):
dig +trace example.com
```

### Reading `dig` Output, Field by Field
The full (non-`+short`) output of `dig` is dense but each section answers a specific question:

```
; <<>> DiG 9.18.28 <<>> api.example.com A
;; global options: +cmd
;; Got answer:
;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 12345
;; flags: qr rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1

;; OPT PSEUDOSECTION:
; EDNS: version: 0, flags:; udp: 1232

;; QUESTION SECTION:
;api.example.com.               IN      A

;; ANSWER SECTION:
api.example.com.        300     IN      A       203.0.113.42

;; Query time: 12 msec
;; SERVER: 127.0.0.53#53(127.0.0.53) (UDP)
;; WHEN: Wed Nov 26 14:02:11 EET 2026
;; MSG SIZE  rcvd: 60
```

The four sections:

- **The header** (`->>HEADER<<-`) — the **RCODE** (`status:`) and the **flags**. The flags are the diagnostic:
  - **`qr`** — "query response" (always set in a response).
  - **`rd`** — "recursion desired" (the client asked the server to recurse).
  - **`ra`** — "recursion available" (the server says it can recurse).
  - **`aa`** — "authoritative answer" (the server *is* the authority for the zone — set only on responses from the authoritative server, never from a recursive resolver's cache).
  - **`tc`** — "truncated" (the answer did not fit in the UDP packet; the client should retry over TCP).
  - **`ad`** — "authentic data" (the response passed DNSSEC validation).
  - **`cd`** — "checking disabled" (the client asked the server *not* to validate DNSSEC).
- **The `QUESTION SECTION`** — the query that was actually sent. The trailing dot on the name (`api.example.com.`) is the FQDN form, and it is what the resolver sent. If you typed `api.example.com` and `dig` shows `api.example.com.` with a search domain appended, the resolver applied the `search` list.
- **The `ANSWER SECTION`** — the records. Each has a **name**, a **TTL** (in seconds, the remaining cache lifetime — not the original TTL), a **class** (`IN`), a **type** (`A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, `SOA`, ...), and the **RDATA** (the value).
- **The footer** — the **`SERVER:`** line (which server answered — this is what `@server` and `systemd-resolved` change), **`Query time`**, **`WHEN`**, and **`MSG SIZE`**.

The **`SERVER:`** line is the single most useful line for "which resolver gave me this answer." `SERVER: 127.0.0.53#53(127.0.0.53)` means systemd-resolved answered. `SERVER: 8.8.8.8#53(8.8.8.8)` means Google's resolver answered. `SERVER: 10.0.0.2#53(10.0.0.2)` means the corporate resolver answered. The `(127.0.0.53)` in parentheses is the "server" as parsed from the response, and the `127.0.0.53` outside is the address `dig` actually connected to — they are the same on a direct query, but on a host with a stub resolver they can be the same too (the stub answers by proxy, so `dig` sees `127.0.0.53` both as the connect target and as the reported server).

### The `dig` Flags You Will Actually Use
`dig` has ~100 flags; the ones that matter in triage:

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| `+short` | Print only the RDATA of the ANSWER section | Quick answers; **not** for diagnostics (it hides the RCODE) |
| `+noall +answer` | Suppress everything except the ANSWER section | A middle ground — you see the records, not the header |
| `+noall +answer +stats` | ANSWER + footer, no header | Good for scripts that want timing/server but not the flags |
| `+nocmd` | Suppress the `;; <<>> DiG ...` invocation line | Cleaner output |
| `+nocomments` | Suppress the `;;` comment lines | Cleaner output |
| `+multiline` | Print each record with its fields on separate lines | Readable SOA/DNSKEY records |
| `+trace` | Follow the delegation chain from the root | "Why is the record not resolving" |
| `+norecurse` | Set `RD=0`; the server does not recurse | Test the server's own zone, not its cache |
| `+dnssec` | Set the `DO` bit; the response includes `RRSIG` records | Verify DNSSEC |
| `+tcp` | Force TCP (the default is UDP with a 512-byte (or EDNS 4096) limit; a truncated answer gets `TC=1`) | If the answer is truncated (`TC` flag set) |
| `+keepopen` | Keep the TCP connection open for multiple queries | Rare |
| `+retry=N` | Retry N times on timeout | Slow upstreams |
| `+time=X` | Timeout in seconds | Testing a flaky upstream |
| `+bufsize=N` | EDNS0 buffer size | Rare |
| `+noidnout` / `+idnout` | Toggle IDN (internationalized domain name) display | Rare |

The `+short` vs. `+noall +answer` distinction: `+short` shows **only** the answer RDATA and hides the RCODE — so a `SERVFAIL` prints *nothing*, which is a common "the command is broken" misreading. `+noall +answer` shows the ANSWER section but still hides the header; `+noall +answer +stats` adds the footer; a plain `dig` shows everything. For diagnosis, **plain `dig`** is the correct default; for scripting, `+short` is fine *after* you have confirmed the answer with a plain query.

### The RCODEs That Explain Failures
| DNS RCODE Status | Exact Meaning & Root Cause |
| :--- | :--- |
| **`NOERROR`** | Query succeeded cleanly (note: an empty `ANSWER: 0` with `NOERROR` means the domain exists, e.g., has `MX` records, *but has no record of the specific type you queried*!) |
| **`NXDOMAIN`** | **Non-Existent Domain:** Authoritative nameserver confirmed the hostname does **not** exist anywhere in that zone (typo or deleted DNS record) |
| **`SERVFAIL`** | Upstream recursive resolver failed to reach authoritative nameservers, or **DNSSEC signature validation failed**! |
| **`REFUSED`** | Target DNS server explicitly rejected your query (ACL restriction or querying a non-recursive server) |
| **`NOTIMP`** | The server does not implement the query type (very rare — a broken server or a query type it does not handle) |
| **`FORMERR`** | The query was malformed (very rare — a bug in the client or a middlebox mangling the packet) |

The **`NOERROR` with empty `ANSWER`** case is the one that catches people: `dig example.com AAAA +short` returning nothing is *not* the same as `NXDOMAIN`. `NOERROR` with no answer means the name exists but has no AAAA record (a `v4-only` service); `NXDOMAIN` means the name does not exist at all (a typo). The former is fine for a v4-only client; the latter is a deployment bug. **Always check the RCODE before concluding "the name does not exist."** The habit: `dig <name>` plain (not `+short`), look at `status:` in the header.

The **`SERVFAIL` with a CNAME loop** case: a `SERVFAIL` from a recursive resolver is often a CNAME loop (a record points to a name that points back to it), or a DNSSEC validation failure, or an unreachable authoritative server. The `dig` output shows what it can; the full chain is visible only with `dig +trace <name>` (which bypasses the recursive resolver and follows the delegation manually).

The **`REFUSED`** case is specific: it means the server is alive, reachable, and *chose* not to answer. The causes are an ACL (the server only answers to specific client IPs) or a query for a zone the server does not serve (a non-recursive server asked about a name it does not host). The `dig @<server> <name> +norecurse` (with `RD=0`) is the diagnostic: if `+norecurse` returns an answer but the default `+recurse` returns `REFUSED`, the server is authoritative-only and you asked it to recurse.

### `dig +trace`: the Delegation Walk
`dig +trace <name>` follows the DNS delegation from the root servers down to the authoritative server for the zone, showing each step:

```bash
dig +trace api.example.com
```

The output is:

1. **Root servers** (`.`) — the query goes to one of the 13 root server clusters. The root returns a referral to the **TLD servers** for `.com` (the `NS` records for `.com`).
2. **TLD servers** (`.com`) — the query goes to one of the `.com` servers. They return a referral to the **authoritative servers** for `example.com` (the `NS` records for `example.com`).
3. **Authoritative servers** (`example.com`) — the query goes to one of `example.com`'s nameservers. They return the `A` record for `api.example.com`.

The `+trace` output is the ground truth of **what the public DNS actually says**, independent of any resolver's cache. It is the answer to:

- **"The recursive resolver returns `SERVFAIL` but the zone looks fine"** — `+trace` shows whether the delegation itself is broken (the TLD does not point to the right nameservers, or the authoritative server does not respond).
- **"The record was changed 10 minutes ago and the resolver still has the old one"** — `+trace` shows the *current* authoritative answer, which proves the change propagated; the stale answer is in the resolver's cache, and the fix is to wait for the TTL, not to change the record again.
- **"The record does not resolve from this network but does from another"** — `+trace` works from *any* network (it queries the root servers directly), so the difference is the recursive resolver, not the zone.

`dig +trace` is slower (a handful of round trips) and it does not use the local resolver's cache, which is exactly why it is the correct tool for "the *authoritative* answer" — and why it is the wrong tool for "what would my application see" (that is `getent` or `resolvectl query`).

### The Reverse Lookup (`-x`), and Why PTR Records Are Fragile
`dig -x 8.8.8.8 +short` returns `dns.google.` — the PTR record for `8.8.8.8` (which is `8.8.8.8.in-addr.arpa` in DNS terms). The mechanics: the IPv4 address is reversed, `.in-addr.arpa` is appended, and the PTR record for that name is queried (in the `8.8.8.in-addr.arpa` zone, delegated from `in-addr.arpa`). IPv6 uses `.ip6.arpa` with each hex nibble reversed.

The **fragility** is the part worth knowing: PTR records are *optional*, *often missing*, and *not authoritative* for anything. A missing PTR is normal and does not break forward resolution. A *wrong* PTR (a PTR that points to a name unrelated to the IP) is a common source of "the mail server rejects us" or "SSH is slow because of `UseDNS`" (see [[SSH & Tunneling]]). The reverse zone is often managed by a different team than the forward zone, so a change to an IP is not always accompanied by a PTR change — and the failure mode is "the IP works, the name resolves, but the reverse lookup returns something else."

The **checks**:

```bash
dig +short -x 203.0.113.42           # what does the reverse say?
dig +short 203.0.113.42.in-addr.arpa PTR
dig +short -x 2001:db8::1            # IPv6
dig +short -x 1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa PTR
```

The `PTR` for `8.8.8.8` is `dns.google.` — Google set it. The `PTR` for many cloud IPs is a generic `ec2-x-x-x-x.compute-1.amazonaws.com.` or nothing. **A missing PTR is not a bug; a wrong PTR is.** When a service complains about reverse lookups (mail, SSH `UseDNS`, some auth systems), the fix is to add the PTR to the reverse zone, not to disable the check.

### `dig` vs. `nslookup` vs. `host` — the Comparisons
All three are in the `bind-utils`/`dnsutils` package (or the equivalent), and all three query DNS. The differences:

| Tool | Output | Best for | Weakness |
| :--- | :--- | :--- | :--- |
| **`dig`** | Full, sectioned, with flags and timing | Diagnostics; scripting (`+short`); any serious work | Verbose by default (mitigate with `+noall +answer`) |
| **`nslookup`** | Short, "Server: / Address: / Name: / Address:" | Interactive; the `nslookup` shell for ad-hoc queries | **Deprecated** (BIND 9.16+ removed it from the default install; Debian/Ubuntu ship it separately); does not show the flags or the RCODE clearly; the "answer" it shows can be the cached one without indication |
| **`host`** | One-line summary per query | A quick "does this resolve" check; `host -t MX example.com` | Does not show the flags; less information than `dig` |

The **exam vs. production** distinction from the scope: **CompTIA Linux+ and some RHCSA materials still test `nslookup` and `host`**, so learn them — `host -t mx example.com`, `host -t txt example.com`, `nslookup example.com 8.8.8.8` (the second argument is the server). In production, `dig` is the default because it exposes the RCODE, the flags, the `SERVER:` line, the `Query time`, and the `+trace` walk. A `nslookup` that returns an answer does not tell you *which server* answered or *whether it was authoritative* — the two facts that matter for "is the answer stale, or is it correct."

### `drill` (ldns) and `kdig` (Knot) — the Alternatives Worth Knowing
Two `dig` alternatives exist for hosts that do not have `bind-utils`:

- **`drill`** (from `ldns`) — a `dig`-compatible tool, common on BSDs, Alpine, and some minimal images. The syntax is compatible for the basic queries; the output is similar.
- **`kdig`** (from Knot DNS) — a `dig` alternative with some extra flags (e.g., `+tls` for DNS-over-TLS, `+https` for DoH). Useful for testing encrypted DNS transports.

The reason to know them: a minimal Alpine container often has `drill` and not `dig`, and a `dnf install bind-utils` in a scratch container is a 30-second wait you do not want. The one-liner that works anywhere is `getent hosts <name>` for "does the OS resolve it," and `drill <name>` or `dig <name>` for "what does DNS say."

---

## 4. Production Traps You Will Stumble Upon at Work

1. **The Kubernetes `ndots:5` DNS Amplification Storm:**
   - Inside [[Kubernetes Basics|Kubernetes]] Pods, `/etc/resolv.conf` sets **`options ndots:5`** so short service names (`orders-db`) resolve inside the cluster. Consequently, any external domain with fewer than 5 dots (`api.stripe.com` has only 2 dots!) triggers **4 failed `NXDOMAIN` search-domain queries** (`api.stripe.com.default.svc.cluster.local`, `.svc.cluster.local`, `.cluster.local`, `.ec2.internal`) *before* querying `api.stripe.com.`! Adding a trailing dot (`api.stripe.com.`) or lowering `ndots:2` eliminates 80% of CoreDNS load.
2. **Legacy `nslookup` & `host` vs. `dig`:**
   - Both `nslookup` and `host` are still tested on **CompTIA Linux+** (`host -t mx example.com`, `nslookup example.com 8.8.8.8`), so know them for exams, but always rely on **`dig`** in production because `dig` exposes exact `TTL`, `RCODE` flags (`aa`, `rd`, `ra`), and DNSSEC `RRSIG` records.
3. **VPN Split-DNS Failures:**
   - When connected to a corporate WireGuard/OpenVPN tunnel, if public domains resolve while `*.corp.internal` returns `NXDOMAIN`, `systemd-resolved` is sending internal queries to your home router instead of the VPN DNS interface—verify per-link routing domains with **`resolvectl domain`**.

### More Traps Worth Knowing
4. **A `/etc/resolv.conf` that keeps reverting after every reboot.** The writer (NetworkManager, netplan, systemd-resolved, dhclient) re-generates the file on the next network event. The fix is to configure DNS *through the writer* (see §2), not by editing the file. The diagnostic is `readlink -f /etc/resolv.conf` (symlink to `/run/systemd/resolve/stub-resolv.conf` = systemd-resolved; regular file with a `# Generated by` header = the header names the writer; symlink to `/run/NetworkManager/resolv.conf` = NetworkManager).

5. **The VPN that "works" for `curl` but not for `ping`.** `curl` uses `getaddrinfo` (the full NSS chain), `ping` uses `getaddrinfo` too, but `ping` from a shell inside a container or a `sudo` shell may use a different `$HOME` and a different `resolv.conf` (a container's `resolv.conf` is `/etc/resolv.conf` in *its* mount namespace, not the host's — see [[Containers]] §1). The diagnostic is `resolvectl query <name>` vs. `dig <name>` vs. `getent hosts <name>` run from *the same shell the app runs in* — the discrepancy is the answer, not the DNS server.

6. **A `nameserver` that is down but reachable (`SERVFAIL`, not `NXDOMAIN`, from the primary).** The glibc resolver tries the primary first, and a `SERVFAIL` from the primary is **not** a "try the next server" — it is a definitive answer, and the resolver returns it to the application. A primary that is up but broken (its own recursion is broken, its own upstream is down) produces `SERVFAIL` on every query, and the secondary is never tried. The fix is to fix the primary, or to swap the order in `resolv.conf`, or to use a local resolver (systemd-resolved, dnsmasq, unbound) that has its own fallback logic. The diagnostic is `dig @<primary> <name>` showing `SERVFAIL` and `dig @<secondary> <name>` showing the answer.

7. **Stale negative caches (the "it works now but not 5 minutes ago" pattern).** A `NXDOMAIN` is cached for the SOA's minimum negative TTL (typically 30–300 seconds, sometimes much longer). A record added 2 minutes ago still returns `NXDOMAIN` from the local cache — the record is correct, the cache is stale. The fix is `resolvectl flush-caches` (on systemd-resolved), `systemctl restart dnsmasq`, or waiting for the TTL. The `dig <name>` shows the *authoritative* answer (with `+trace` showing the true record); the `getent hosts <name>` shows the cached one. The cache is the second-layer answer, and `resolvectl statistics` shows the hit/miss counts that prove the cache is the culprit.

8. **The `search` domain applied to a name you meant as an FQDN.** `curl api.example.com` with `search prod.internal svc.cluster.local` in `/etc/resolv.conf` — if `api.example.com` has more than `ndots` dots, it is queried as-is; if it has fewer, the search domains are appended first. `api.example.com.prod.internal` and `api.example.com.svc.cluster.local` are queried *first*, and only when those fail is `api.example.com.` tried. On a busy network this adds latency and, in Kubernetes, produces the amplification storm in §4.1. The fix is the **trailing dot** (`curl api.example.com.`) — the FQDN form bypasses the search list entirely. The `dig api.example.com` (no trailing dot) shows the search domains in the `QUESTION SECTION` if `ndots` triggered them; the trailing-dot form shows just `api.example.com.`

9. **`dig +short` returning nothing for a `SERVFAIL`.** Covered in §3: `+short` hides the RCODE, so a `SERVFAIL` prints nothing and the operator concludes "the record does not exist." The fix is to run `dig` plain and read the `status:` line. The `NOERROR`-with-empty-answer case is even more misleading: the name exists, the record type does not, and the correct interpretation is "the service is not available over this protocol" (a v4-only service asked for AAAA), not "the service does not exist."

10. **The `localhost` that does not resolve.** A minimal container or a stripped-down image may not have `127.0.0.1 localhost` in `/etc/hosts` (the image's `/etc/hosts` is generated by the runtime, and the runtime's generation may be incomplete). The application's `connect("localhost", ...)` fails, but `127.0.0.1` works. The fix is to add the entry (or to fix the image, or to use `127.0.0.1` in the app's config). The `getent hosts localhost` is the diagnostic; the absence is a real bug, because the FHS requires the line.

11. **`/etc/hosts` shadowing a DNS change on a host you forgot about.** Covered in §1: `files` is first in the NSS chain, and an old `10.0.10.25 db-primary` line in `/etc/hosts` wins over every DNS change. The diagnostic is `getent hosts <name>` showing the `/etc/hosts` IP while `dig <name>` shows the DNS IP — the two disagree, and the `/etc/hosts` is the one the application sees. The fix is to remove the line, or to accept that the host intentionally overrides DNS.

12. **`systemd-resolved` and the `~.` routing domain.** In `resolvectl domain <link>`, a domain prefixed with `~` is a *routing* domain (do not append it as a search suffix, but route queries for it to this link). `~.` (a tilde and a dot) is "route *everything* to this link" — the catch-all. A VPN that sets `~.` will route all DNS through the tunnel, which is sometimes desired (a full-tunnel VPN) and sometimes a surprise (a split-tunnel VPN that was supposed to only handle `corp.internal`). The `resolvectl domain` shows the current routing; the `resolvectl query <name>` shows which link answers. The fix is `resolvectl domain <link> ~corp.internal` (specific, not catch-all) or a VPN config that sets the domains explicitly.

13. **The VPN DNS leak.** A laptop on a VPN that still resolves `*.corp.internal` through the home router's DNS is a *DNS leak*. The symptom: `resolvectl query corp.internal` returns an answer, but `resolvectl status` shows the VPN link has no `corp.internal` domain, and the home router *does* answer (because the home router has its own `*.corp.internal` route for a different environment, or the corp's split-DNS was not set up). The `resolvectl monitor` shows the query going to the home router. The fix is the VPN's DNS config (`resolvectl domain <vpn-link> ~corp.internal ~internal`), not a manual edit.

14. **DNSSEC validation failures that look like `SERVFAIL`.** A `SERVFAIL` from a DNSSEC-validating resolver (systemd-resolved with `DNSSEC=yes`, unbound, BIND) can mean "the signature is broken" — the zone's DNSSEC chain is misconfigured, or the record was tampered with. The `dig +dnssec <name>` shows the `RRSIG` records (or the absence of them, which is itself diagnostic); the `resolvectl statistics` shows DNSSEC validation outcomes; the `journalctl -u systemd-resolved` shows the specific validation failure. The "just disable DNSSEC" fix (`DNSSEC=allow-downgrade` or `no` in `resolved.conf`) is the wrong response to a validation failure — it hides a real problem. The correct response is to fix the zone's DNSSEC, or to report the broken zone to its maintainer.

15. **The `dig @server` that uses the *system's* `resolv.conf` for the `@server` address.** `dig @8.8.8.8 example.com` queries `8.8.8.8` directly — except when `8.8.8.8` is itself a name (it is not), or when `dig` is configured to use a different default server via `DIG_OPTIONS` (rare). The `@` form is direct; the `SERVER:` line confirms. A `dig @internal-resolver` that resolves via `files` to an internal IP is the intended behavior. The `DIG_OPTIONS` env var is the only thing that changes the default.

16. **`dig` from a container using the host's `/etc/resolv.conf`.** A container's `/etc/resolv.conf` is the container's own (in its mount namespace), and it is generated by the container runtime (Docker/containerd/Podman). On Docker, it points at `127.0.0.11` (the embedded DNS server) on user-defined networks, and at the host's `/etc/resolv.conf` content on the default bridge. `dig` inside the container uses the *container's* `resolv.conf`, not the host's — the `dig @8.8.8.8` form is the only way to bypass the container's resolver. The diagnostic for "the container cannot resolve `db.internal`" is `resolvectl query` on the *host* (which works) vs. `getent hosts` in the *container* (which does not) — the container's resolver is the problem, not the host's.

17. **`host -t any` returning nothing.** The `ANY` query type was deprecated (RFC 8482) as a security measure, and many resolvers return an empty answer or `NOTIMP` for it. The correct form is the specific type: `host -t a`, `host -t mx`, `host -t txt`, `host -t ns`, `host -t soa`. The `+any`/`ANY` form on `dig` is similarly deprecated on modern resolvers.

18. **The `systemd-resolved` cache that survives `flush-caches` because the answer is in `/etc/hosts`.** `resolvectl flush-caches` clears the DNS cache, but `/etc/hosts` is not a cache — it is a file the NSS chain reads first. A stale `/etc/hosts` entry is not flushed by `flush-caches`, and the `getent hosts` continues to return it. The fix is to edit `/etc/hosts`, not to flush the cache. The two are different layers, and the "I flushed the cache and it still does not work" ticket is very often the `/etc/hosts` line the operator added six months ago and forgot.

19. **The `mdns4_minimal` module blocking a `.local` domain.** A host with the default Ubuntu `nsswitch.conf` will *not* resolve `printer.local` via DNS — the `mdns4_minimal` source catches it (via mDNS), and the `[NOTFOUND=return]` condition means DNS is never asked. If the `.local` domain is actually a DNS zone (some networks use `.local` as a real zone despite the mDNS convention), the fix is to remove `mdns4_minimal` from `nsswitch.conf` (or to add the specific `.local` zone to the DNS source with `dns [!UNAVAIL=return]`). The `getent hosts printer.local` showing an mDNS answer while `dig printer.local` shows a DNS answer is the diagnostic.

20. **The `resolvectl query` that returns both the `/etc/hosts` answer and the DNS answer, with the wrong one first.** `resolvectl query` shows all the answers from all the sources, in NSS order. A host with both an `/etc/hosts` entry and a DNS record shows two answers, and the `/etc/hosts` answer is the one the application gets (because `files` is first). The `resolvectl query --legend=no <name>` shows them without the legend; the `getent hosts <name>` shows the effective answer (the first one). The `resolvectl query` is the "show me all the answers, in order" tool; the `getent` is the "show me what the application gets" tool. Knowing which is which is the diagnostic.

---

## 5. Hands-On Certification Checklist
- [ ] Inspect `/etc/nsswitch.conf`, `/etc/hosts`, and `/etc/resolv.conf`, and test overriding a hostname locally in `/etc/hosts`
- [ ] Run `resolvectl status`, query a domain with `resolvectl query`, and flush the local cache with `sudo resolvectl flush-caches`
- [ ] Practice `dig +short`, `dig @8.8.8.8`, `dig -x <IP>` (reverse PTR), `dig +trace`, and compare against `host` and `nslookup`
- [ ] Run `readlink -f /etc/resolv.conf` on Ubuntu, Debian, and RHEL hosts; explain what each writer (systemd-resolved, NetworkManager, dhclient) produces and how to change DNS persistently for each
- [ ] Run `getent hosts localhost` and `cat /etc/hosts | head`; explain why the `127.0.0.1 localhost` line is required, and what breaks when it is missing
- [ ] Add a temporary `10.0.10.25 db-primary` entry to `/etc/hosts`, run `getent hosts db-primary` and `dig db-primary` — observe the disagreement, then remove the line and confirm both agree
- [ ] Run `dig example.com A` (plain) and identify the RCODE, the flags (`aa`, `rd`, `ra`), the `SERVER:` line, the TTL, and the `Query time`
- [ ] Run `dig example.com AAAA +short`; if it returns nothing, run plain `dig example.com AAAA` and explain the difference between `NOERROR` with empty `ANSWER` and `NXDOMAIN`
- [ ] Run `dig +trace example.com` and identify the root servers, the TLD referral, and the authoritative server; explain why this bypasses the local resolver
- [ ] Run `dig -x 8.8.8.8 +short` and `dig 8.8.8.8.in-addr.arpa PTR`; explain why PTR records are optional and not authoritative for forward resolution
- [ ] On a systemd-resolved host, run `resolvectl monitor` in one terminal and `dig example.com` in another; explain the difference between what `resolvectl monitor` sees and what `dig` does (the stub resolver vs. the direct query)
- [ ] Run `resolvectl domain` and `resolvectl dns` on a host with a VPN; identify the per-link routing domains and the per-link DNS servers
- [ ] Run `dig @8.8.8.8 example.com +norecurse` and `dig @8.8.8.8 example.com` (default recurses); explain the `REFUSED` vs. `NOERROR` difference and what it tells you about the server
- [ ] Trigger a `SERVFAIL` (point `dig @<a non-recursive server> <a name it does not host>`) and read the RCODE; then run `dig +trace <name>` and explain why `+trace` succeeds where the recursive query failed
- [ ] Trigger a `NXDOMAIN` (query a name that definitely does not exist, like `this-does-not-exist-1234567890.example.com`), and read the RCODE; explain why a `NXDOMAIN` is a real answer and not a failure
- [ ] Run `getent ahosts example.com` and `getent hosts example.com`; explain the difference in output (the `ahosts` form is `getaddrinfo`-style, with the full set of addresses and the socket type)
- [ ] Run `strace -e trace=openat -s 200 <command>` on a command that resolves a name; identify which `libnss_*.so` modules were opened, and explain what each one does
- [ ] On a host with `nsswitch.conf` containing `mdns4_minimal`, query a `.local` name with `getent hosts <name>.local` and `dig <name>.local`; explain why the two disagree (mDNS vs. DNS) and what `[NOTFOUND=return]` is doing
- [ ] Set `options ndots:5` in a test `/etc/resolv.conf` and `options search example.com`, query a 2-dot name (`api.stripe.com`) and observe the search-domain queries in `dig`'s `QUESTION SECTION`; then query `api.stripe.com.` (trailing dot) and confirm the search list is bypassed
- [ ] On a host with `systemd-resolved` and DNSSEC enabled (`DNSSEC=yes`), query a DNSSEC-signed name (`dig +dnssec cloudflare.com`) and identify the `RRSIG` records; query a deliberately broken-DNSSEC name (if you have one) and identify the `SERVFAIL`
- [ ] Check `/etc/resolv.conf` on a container (`docker run --rm alpine cat /etc/resolv.conf`) and on the host; explain why they differ (the container runtime generates its own) and why `dig @8.8.8.8` inside the container is the only way to bypass the container's resolver
- [ ] On a Kubernetes pod (or a local Kubernetes with `kind`/`minikube`), `cat /etc/resolv.conf` and identify `ndots:5` and the `search` line; explain why `curl api.example.com` without a trailing dot generates 4 `NXDOMAIN` queries before the real one
- [ ] Run `host -t mx example.com`, `host -t txt example.com`, `host -t ns example.com`, and `nslookup example.com 8.8.8.8`; explain why these are exam-relevant but not production-relevant (compared to `dig`)
- [ ] Add a temporary `0.0.0.0` entry for a domain in `/etc/hosts`, `curl` it, observe the failure mode (`ENETUNREACH` for `0.0.0.0` vs. `ECONNREFUSED` for `127.0.0.1`), and explain which "null route" is the safe one
- [ ] On a host with `systemd-resolved`, run `resolvectl statistics` before and after a batch of queries; explain the cache hit/miss counters and what a 0% hit rate means (the cache is not being used, or every query is unique)
- [ ] Run `dig +short <name>` and `dig <name>` (plain) for the same `SERVFAIL` name; observe that `+short` prints nothing, and explain why `+short` is the wrong tool for "is this name broken"

---

## Self-Check

> [!question]- `getent hosts db01` returns an address but `dig db01` returns NXDOMAIN. Why?
> The answer comes from a non-DNS source in `nsswitch.conf`, usually `/etc/hosts`. `dig` queries DNS servers directly and ignores `nsswitch.conf`.

> [!question]- On RHEL 10, how do you set DNS servers and a search domain so they survive a reboot?
> `nmcli connection modify NAME ipv4.dns "10.0.0.2 10.0.0.3" ipv4.dns-search example.com`, then `nmcli connection up NAME`. Editing `/etc/resolv.conf` is overwritten by NetworkManager.

> [!question]- What does `127.0.0.53` in `/etc/resolv.conf` tell you?
> `systemd-resolved` is the resolver; `/etc/resolv.conf` points at its local stub. Use `resolvectl status` to see the real upstream servers.

> [!question]- What is the difference between NXDOMAIN and NOERROR with an empty answer?
> NXDOMAIN: the name does not exist at all. NOERROR with no answer: the name exists but has no record of the requested type (for example no AAAA).

> [!question]- Which package provides `dig` on RHEL?
> `bind-utils` (`dnsutils` / `bind9-dnsutils` on Debian and Ubuntu).

> [!question]- What does `hosts: files dns myhostname` in `/etc/nsswitch.conf` mean?
> Look a name up in `/etc/hosts` first, then in DNS, then let systemd's `myhostname` module answer for the machine's own name. The first source that succeeds wins.

> [!question]- Why can `getent hosts NAME` and `dig NAME` disagree, and which one matches what applications see?
> `getent` follows the whole NSS chain (`/etc/hosts`, DNS, mDNS, SSSD); `dig` asks a DNS server directly and ignores everything else. Applications use the NSS chain, so `getent` (or `resolvectl query`) shows what they get.

> [!question]- How do you find out who manages `/etc/resolv.conf` on a host?
> `ls -l /etc/resolv.conf` / `readlink -f`: a symlink to `/run/systemd/resolve/...` means systemd-resolved; a `# Generated by NetworkManager` header means NetworkManager. Hand edits are overwritten either way.

> [!question]- You changed a DNS record, but one host still gets the old address. What do you check and clear?
> The record's TTL (the old answer may be cached legitimately), then the local cache: `resolvectl flush-caches` on systemd-resolved hosts, and any application-level cache.

> [!question]- What does `dig +trace NAME` show, and when is it useful?
> The whole delegation path from the root servers through the TLD to the authoritative servers, ignoring caches. It shows where a broken delegation or a stale record lives.

> [!question]- How do you ask a specific server, and get just the answer?
> `dig @10.0.0.2 NAME +short`. Add a type such as `MX`, `TXT` or `AAAA`, or `-x IP` for a reverse lookup.

> [!question]- What does `~corp.internal` in `resolvectl domain` output mean?
> A routing domain: queries for `corp.internal` go to that link's DNS servers (split DNS, e.g. over a VPN), but the domain is not added to short names as a search suffix.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| What the system resolves | `getent hosts NAME` / `getent ahosts NAME` |
| Source order | `grep ^hosts /etc/nsswitch.conf` |
| Static entry | `echo "10.0.10.60 db01.example.com db01" >> /etc/hosts` |
| DNS on RHEL | `nmcli con mod NAME ipv4.dns "D1 D2" ipv4.dns-search DOMAIN` then `nmcli con up NAME` |
| Who wrote resolv.conf | `readlink -f /etc/resolv.conf`; `head -1 /etc/resolv.conf` |
| resolved status / flush | `resolvectl status` / `resolvectl flush-caches` |
| Query DNS only | `dig NAME`, `dig +short NAME`, `dig @SERVER NAME` |
| Reverse lookup | `dig -x IP` |
| Follow delegation | `dig +trace NAME` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[Kubernetes Basics|Kubernetes]], [[06 - Server Review]], [[15 - Troubleshooting]]
