---
title: "IPv6 Basics"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "IPv6"
tags: [devops, linux, networking, ipv6, slaac, ndp, subnetting]
category: Linux Roadmap
verified: 2026-12-15
---

# IPv6 Basics

**Parent:** [[13 - Networking]]

> [!info] Sub-Node
> Everything in [[Subnetting]], [[IP Routing]], and [[DHCP]] was covered in IPv4 terms, since that's still what most day-to-day work actually touches. But IPv6 isn't optional knowledge anymore — it's increasingly the default on cloud providers, mobile networks, and modern Linux distributions, and several concepts already covered in this vault work meaningfully differently under IPv6. This note focuses specifically on **what's different**, rather than re-deriving networking fundamentals already covered elsewhere.

> [!abstract] What you will be able to do after this note
> - Read and **compress** IPv6 addresses and recognise the special ranges (`::1`, `fe80::/10`, `fc00::/7`, `2000::/3`)
> - Explain why every subnet is a **/64**, and how **SLAAC**, **DHCPv6** and **link-local** addresses work
> - Explain **NDP** as the replacement for ARP and why ICMPv6 must not be blocked
> - Test dual-stack services with `-4`/`-6`
> - Configure a **static IPv6 address** persistently with `nmcli` (exam form)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Configure IPv4 and IPv6 addresses**: a static IPv6 address, prefix and gateway in a NetworkManager profile that survives reboot (section 7.1) |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration. Topics: IPv6 addressing, SLAAC/DHCPv6, `ip -6`, link-local scope |
> | **LPIC-1 (v5.0)** | **109.1** Fundamentals of internet protocols. Topics: IPv6 addressing, prefixes, link-local scope, differences from IPv4 |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution |

---

## 1. Why IPv6 Exists, in One Sentence

> [!model] Mental model: the same ideas, with room to spare
> IPv6 keeps the IPv4 ideas (addresses, prefixes, routes) and removes the scarcity. Every LAN is a `/64`, so you never squeeze subnets; hosts usually **build their own address** from the router's advertised prefix (SLAAC); every interface always has a `fe80::` link-local address; and ARP is replaced by Neighbour Discovery over ICMPv6, which is why blocking ICMPv6 breaks the network.

IPv4 has roughly 4.3 billion addresses total — a number that sounded enormous in the 1980s and has been effectively exhausted for years, worked around only through NAT (covered in [[IP Routing]]/[[Firewall]] context) and careful conservation. IPv6 uses 128-bit addresses instead of IPv4's 32-bit ones, providing a number of possible addresses so large that address scarcity, the single biggest practical constraint shaping IPv4 network design, simply stops being a real concern.

---

## 2. Address Format: Reading IPv6 Addresses Correctly

```
2001:0db8:0000:0000:0000:ff00:0042:8329
```
Eight groups of four hex digits, separated by colons — compare IPv4's four decimal octets separated by dots. Two shorthand rules make these addresses far shorter in practice:

**Rule 1 — leading zeros in each group can be dropped:**
```
2001:0db8:0000:0000:0000:ff00:0042:8329
→ 2001:db8:0:0:0:ff00:42:8329
```

**Rule 2 — exactly one run of consecutive all-zero groups can be collapsed to `::`:**
```
2001:db8:0:0:0:ff00:42:8329
→ 2001:db8::ff00:42:8329
```

> [!warning] `::` can only be used ONCE in an address
> If an address had two separate runs of zero groups, using `::` for both would make the address ambiguous — there'd be no way to know how many zero groups belong to each run. This is exactly why the rule is "collapse the **longest** single run, and only one," and it's a detail worth getting right, since a malformed address with two `::` instances is simply invalid, not just unconventional. The canonical text form (RFC 5952) also uses lowercase hex and doesn't use `::` for a single zero group: `2001:db8:0:1:1:1:1:1`, not `2001:db8::1:1:1:1:1`.

**Common special addresses worth recognizing on sight:**

| Address | Meaning |
| :--- | :--- |
| `::1` | Loopback — IPv6's equivalent of `127.0.0.1` |
| `::` | The unspecified address (all zeros) — IPv6's equivalent of `0.0.0.0` |
| `fe80::/10` | **Link-local** — automatically assigned to every interface, never routed beyond the local segment (Section 5) |
| `fc00::/7` | **Unique Local Addresses (ULA)** — IPv6's rough equivalent of IPv4's private ranges (`10.0.0.0/8`, etc.) |
| `2000::/3` | The current global unicast range — publicly routable addresses, roughly analogous to IPv4's public address space |

---

> [!lab] Lab `ipv6-compress`: Shorten IPv6 addresses correctly
> `lab setup` prints three full-length IPv6 addresses. Write their shortest correct forms to `/root/answers/ipv6.txt`, one per line, in the same order.
>
> ```bash
> lab setup ipv6-compress
> lab shell
> lab check ipv6-compress
> ```
>
> - [ ] Lab `ipv6-compress` passed

**Practice:**

- [ ] Practice compressing and expanding an IPv6 address by hand using both shorthand rules from Section 2

## 3. "Subnetting" in IPv6: Simpler, by Design

[[Subnetting]] covered IPv4's VLSM in detail — carefully carving blocks into `/26`s, `/28`s, `/30`s to avoid wasting scarce addresses. IPv6 largely sidesteps that entire exercise:

```bash
ipcalc 2001:db8::/32    # if ipcalc on your system supports IPv6 (or use sipcalc)
```
Since address scarcity isn't a real constraint, the near-universal convention is to assign every subnet a `/64` — regardless of how many actual hosts will ever be on it. A `/64` network alone contains **18 quintillion** addresses (2^64), so the careful byte-by-byte host-counting math from IPv4 subnetting is simply unnecessary at the subnet level; the real planning decision in IPv6 is how to carve up a larger allocation (often a `/48` or `/56` handed out by an ISP) into individual `/64` subnets for different VLANs or purposes, which is a much coarser, simpler exercise than IPv4 VLSM ever was.

> [!note] Why `/64` specifically, not some other size
> `/64` isn't an arbitrary convention — several IPv6 mechanisms, including SLAAC (Section 4) and certain privacy-extension and interface-identifier generation schemes, are specifically designed around a 64-bit host portion. Using a subnet size other than `/64` can silently break SLAAC and related automatic-configuration features, which is why "just use `/64` for every subnet" is standard, durable advice rather than an oversimplification.

---

## 4. SLAAC: How Most IPv6 Hosts Get an Address Without DHCP

[[DHCP]] covered DORA — Discover, Offer, Request, Acknowledge — as the standard way an IPv4 host gets an address. IPv6 hosts very often skip that process entirely via **SLAAC** (Stateless Address Autoconfiguration):

1. A router on the local segment periodically sends (or responds to a request for) a **Router Advertisement (RA)** — announcing the subnet prefix (almost always a `/64`) and basic configuration info.
2. A host receiving this RA combines the announced prefix with its own interface identifier (traditionally derived from its MAC address, though modern systems increasingly use randomly generated, privacy-preserving identifiers instead) to construct its own full IPv6 address — **entirely locally, no server round-trip required** for the address itself.
3. The host can start using that address immediately, having never actually requested anything from a central authority — "stateless," because no server anywhere is tracking which address was handed to which client, unlike DHCP's lease-based model.

```bash
sysctl net.ipv6.conf.all.use_tempaddr     # whether privacy extensions (randomized interface IDs) are enabled
ip -6 addr show                            # see both the "stable" and any temporary privacy addresses on an interface
```

> [!note] DHCPv6 still exists, for when SLAAC alone isn't enough
> SLAAC hands out an address and the default route, but it has no native mechanism for things like DNS server assignment in its most basic form (though RA extensions have partially addressed this over time) or precise, centrally-tracked address management. **DHCPv6** exists for environments that need that — centrally managed, auditable address assignment, or extra configuration options SLAAC doesn't carry — meaning "does this network use DHCP" is a more nuanced question under IPv6 than it ever was under IPv4, exactly as flagged in [[DHCP]] Section 6.

**Practice:**

- [ ] Explain, without looking it up, why `/64` is the standard subnet size in IPv6 rather than something smaller or larger

---

## 5. Link-Local Addresses: Every Interface Has One, Always

```bash
ip -6 addr show eth0
```
Every IPv6-capable interface automatically gets a `fe80::/10` **link-local** address the moment it comes up — with no router, no DHCP, no configuration at all required. This address is only ever usable for communication with other devices on the exact same physical segment, and is never forwarded by any router — conceptually similar to why [[Ethernet & ARP/RARP|Ethernet and ARP]] described ARP traffic as never crossing a router, except link-local addresses are a first-class, permanent part of every IPv6 interface's configuration rather than a background protocol detail.

This matters practically because a host can have **multiple IPv6 addresses on the same interface simultaneously** — a link-local address, one or more SLAAC/DHCPv6-assigned global addresses, and possibly a temporary privacy address too — all legitimately active at once, which looks unusual to anyone used to IPv4's typical "one interface, one address" mental model.

**Practice:**

- [ ] Run `ip -6 addr show` on a real host and identify the link-local, SLAAC, and (if present) temporary privacy addresses separately

---

## 6. NDP: IPv6's Replacement for ARP

[[Ethernet & ARP/RARP|Ethernet and ARP]] covered ARP in detail — the Request/Reply broadcast mechanism that resolves an IPv4 address to a MAC address. IPv6 has no ARP at all; it's entirely replaced by **NDP** (Neighbor Discovery Protocol), which rides on **ICMPv6** instead of its own separate EtherType.

| ARP (IPv4) | NDP (IPv6) |
| :--- | :--- |
| ARP Request (broadcast) | Neighbor Solicitation (ICMPv6, multicast rather than broadcast) |
| ARP Reply (unicast) | Neighbor Advertisement (ICMPv6) |
| No equivalent — DHCP handles this separately | Router Solicitation / Router Advertisement (also NDP, powers SLAAC — Section 4) |

```bash
ip -6 neigh show    # IPv6's equivalent of 'ip neigh show' for ARP -- same concept, different protocol underneath
```

> [!failure] This is exactly why blocking ICMPv6 wholesale is dangerous — already flagged in [[ICMP]]
> Since NDP (address resolution **and** router discovery) rides entirely on ICMPv6, a firewall rule that blocks all ICMPv6 "for security," copied habitually from IPv4 ICMP-blocking practices, can break basic IPv6 connectivity entirely — not just diagnostics, as blocking ICMPv4 might. This is one of the most consequential IPv4-habit-doesn't-transfer mistakes a sysadmin can make when a network first gains IPv6 connectivity.

**Practice:**

- [ ] Capture Router Advertisement and Neighbor Discovery traffic with `tcpdump -i <iface> icmp6` on a real IPv6-enabled network

---

## 7. Dual-Stack: Running IPv4 and IPv6 Side by Side

Almost no real network is "pure IPv6 only" today — the practical reality almost everywhere is **dual-stack**: both protocols configured and running simultaneously on the same hosts and interfaces.

```bash
ping -4 example.com     # force IPv4
ping -6 example.com     # force IPv6
curl -4 https://example.com
curl -6 https://example.com
```
A dual-stack host typically **prefers** IPv6 when both are available (per RFC 6724's address-selection rules), but a surprisingly common real bug is a service reachable correctly over one protocol while silently broken over the other — this looks exactly like generic "intermittent" flakiness unless each protocol is explicitly tested separately, exactly as flagged already in [[TCP/IP Stack]] Section 8.

---

### 7.1 Configuring a static IPv6 address persistently (RHEL, exam form)

```bash
sudo nmcli connection modify ens192 \
  ipv6.method manual \
  ipv6.addresses "2001:db8:10::50/64" \
  ipv6.gateway "2001:db8:10::1" \
  ipv6.dns "2001:db8:10::2"
sudo nmcli connection up ens192

ip -6 -br addr show ens192        # global address plus the fe80:: link-local, both expected
ip -6 route                       # default via 2001:db8:10::1
ping -6 -c2 2001:db8:10::1
```

- `ipv6.method` values: `auto` (SLAAC, plus DHCPv6 if the router asks), `dhcp` (DHCPv6 only), `manual`, `link-local`, `ignore`, `disabled`. Use `disabled` to turn IPv6 off on one connection instead of a global sysctl.
- A second address: `+ipv6.addresses "2001:db8:10::51/64"`.
- NetworkManager builds SLAAC interface IDs with `ipv6.addr-gen-mode stable-privacy` (RFC 7217) by default, so the address is stable per network but not derived from the MAC. Use `eui64` only when something requires MAC-based addresses.
- The same profile syntax was checked with `nmcli --offline` (see [[Network Configuration]]); it writes `address1=2001:db8:10::50/64,2001:db8:10::1` under `[ipv6]`.

**Practice:**

- [ ] Explicitly test a dual-stack service with both `-4` and `-6` flags and confirm whether it behaves identically over both protocols

---

## 8. What You Will Stumble Upon at Work

- **A host with far more IPv6 addresses listed than expected.** Normal, not a misconfiguration — a link-local address, a stable SLAAC address, and a temporary privacy address can all coexist on one interface simultaneously (Section 5); `ip -6 addr show` labeling one `temporary` and another not is the expected, intended behavior of privacy extensions, not a sign of duplication or error.
- **"The firewall blocks ICMP so we're more secure" applied blindly to IPv6.** Directly Section 6's warning — this single habit, carried over unexamined from IPv4 practice, is one of the most common ways a network's IPv6 connectivity breaks the moment someone "hardens" it.
- **A service works over IPv4 but times out over IPv6 (or the reverse).** Test each protocol explicitly (`-4`/`-6` flags, Section 7) before assuming the problem is general network flakiness — dual-stack failures are frequently protocol-specific, not universal.
- **An internal network using a /64 "feels wasteful."** It isn't, in any practical sense worth worrying about — Section 3 covers why the usual IPv4 instinct to carefully ration address space simply doesn't apply the same way here.
- **DNS configuration in a SLAAC-only environment seeming incomplete or inconsistent.** Confirm whether the network relies on RDNSS (an RA extension that can carry DNS server info) or still needs DHCPv6 specifically for DNS assignment — SLAAC alone, in its most basic form, doesn't guarantee DNS configuration the way DHCP always does under IPv4.

---

## 9. Advanced / Troubleshooting

- **NAT66/NPTv6**: IPv6 was designed partly to eliminate the *need* for NAT (since address scarcity, NAT's original justification, isn't a concern), but IPv6-specific prefix translation mechanisms do exist for specific use cases like multihoming — worth knowing the concept exists, distinct from and far less commonly needed than IPv4 NAT.
- **Privacy extensions in depth (RFC 4941)**: the randomly-generated temporary addresses mentioned in Section 4/5 rotate periodically specifically to prevent long-term tracking of a device across networks via a stable, MAC-address-derived interface identifier — a genuine privacy feature, not just cosmetic address churn.
- **IPv6 multicast replacing broadcast entirely**: IPv6 has no broadcast addresses at all (unlike IPv4's `255.255.255.255`) — every "send to everyone on the segment" operation, including NDP itself, uses specific multicast address ranges instead, a structural difference worth knowing when something that assumes IPv4-style broadcast behavior is ported to an IPv6 context.
- **Extension headers**: IPv6 moves optional header information (fragmentation details, security options) into a chain of extension headers after the fixed main header, rather than IPv4's variable-length options field — this flexibility is also a known source of middlebox/firewall compatibility issues, since some older network equipment doesn't correctly parse or pass through packets with certain extension headers present.
- **Firewalls must cover both protocols**: with the legacy tools, `iptables` rules do **not** apply to IPv6; `ip6tables` needs its own, parallel ruleset, and forgetting it is a frequent and consequential oversight. Current tools avoid the trap: an nftables table of family **`inet`** filters IPv4 and IPv6 with one ruleset, and **firewalld** (RHEL, optional on Ubuntu) applies each zone to both. Still check: `ufw` needs `IPV6=yes` in `/etc/default/ufw` (the default), and hand-written `ip`-family nftables tables cover IPv4 only.

**Practice:**

- [ ] Check that a host's firewall covers IPv6 as well as IPv4 (`nft list ruleset`: look for `inet` tables; or `firewall-cmd --list-all`), and test an allowed and a blocked port with `-6`

---

## Self-Check Questions

> [!question]- 1. Compress `2001:0db8:0000:0000:0000:ff00:0042:8329`.
> `2001:db8::ff00:42:8329`.

> [!question]- 2. Why can `::` appear only once in an address?
> Two `::` would make it impossible to know how many zero groups each one stands for.

> [!question]- 3. What are `::1`, `fe80::/10` and `fc00::/7`?
> Loopback; link-local; Unique Local Addresses (the private range).

> [!question]- 4. Why is every IPv6 subnet a /64?
> SLAAC and interface-ID generation assume a 64-bit host part; other sizes break autoconfiguration.

> [!question]- 5. How does a host get an address with SLAAC?
> It combines the /64 prefix from a Router Advertisement with an interface identifier it generates itself; no server tracks it.

> [!question]- 6. What does DHCPv6 add that basic SLAAC doesn't?
> Centrally managed, recorded address assignment and extra options such as DNS servers (RAs can carry DNS via RDNSS too).

> [!question]- 7. What replaces ARP in IPv6, and what does it run on?
> NDP (Neighbor Solicitation/Advertisement), carried in ICMPv6 multicast.

> [!question]- 8. Why can a host have several IPv6 addresses on one interface?
> Link-local, stable SLAAC or static, and temporary privacy addresses can all be active at once.

> [!question]- 9. How do you set a static IPv6 address persistently on RHEL?
> `nmcli con mod NAME ipv6.method manual ipv6.addresses ADDR/64 ipv6.gateway GW` then `nmcli con up NAME`.

> [!question]- 10. A service works with `curl -4` but hangs with `curl -6`. What does that tell you?
> The problem is specific to IPv6 (address, route, firewall or listener), not the service in general.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Show addresses / routes / neighbours | `ip -6 addr` · `ip -6 route` · `ip -6 neigh` |
| Force IPv4 or IPv6 | `ping -6 HOST` · `curl -6 URL` · `ping -4 HOST` |
| Static address (RHEL) | `nmcli con mod NAME ipv6.method manual ipv6.addresses 2001:db8:10::50/64 ipv6.gateway 2001:db8:10::1` |
| SLAAC / disable on one profile | `ipv6.method auto` · `ipv6.method disabled` |
| Privacy addresses | `sysctl net.ipv6.conf.all.use_tempaddr` |
| Watch RA and NDP | `tcpdump -n -i eth0 icmp6` |
| Calculate a prefix | `ipcalc 2001:db8::/48` (RHEL) · `sipcalc` |

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[Subnetting]], [[IP Routing]], [[DHCP]], [[ICMP]], [[Ethernet & ARP/RARP|Ethernet and ARP]], [[TCP/IP Stack]], [[Firewall]]
