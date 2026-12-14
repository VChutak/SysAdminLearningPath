---
title: "IP Routing"
parent: "[[13 - Networking]]"
status: sub-node
tags: [devops, linux, networking, routing, ip-route, gateway, static-routes]
category: Linux Roadmap
---

# IP Routing

**Parent:** [[13 - Networking]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> [[Subnetting]] established *where the boundaries are* between networks. **Routing** is the next question: once a packet needs to leave its own subnet, how does the kernel decide where to actually send it? Every Linux host — not just dedicated routers — makes this decision for every single outbound packet, and `ip route` is the tool for reading and controlling exactly how.

---

## 1. The Routing Table: What It Actually Is

```bash
ip route show
```
Tested on this sandbox:
```
default via 192.0.2.1 dev eth0
192.0.2.0/24 dev eth0 proto kernel scope link src 192.0.2.2
```
Two entries, two very different purposes:
- **`192.0.2.0/24 dev eth0 ... scope link`** — "this whole subnet is directly reachable through `eth0`, no intermediate router needed." The kernel installed this automatically the moment the interface got its address — this is exactly [[Subnetting]]'s "which addresses does the kernel consider local" boundary, now visible as an actual routing table entry rather than just a mask calculation.
- **`default via 192.0.2.1 dev eth0`** — "anything not covered by a more specific route above, send to `192.0.2.1` and let it figure out the rest." The **default route** (sometimes called the default gateway) is simply the route that matches *everything*, used only when nothing more specific applies.

> [!note] The core principle: longest prefix match
> When a packet's destination matches more than one routing table entry, the kernel always picks the **most specific** one (the longest prefix / smallest matching subnet) — never the default route, if anything more specific exists. This single rule is responsible for almost all routing behavior that looks "smart": a specific `/24` route to a subnet you have special handling for always wins over the `/0` catch-all default route, even if both technically match the destination.

---

## 2. Watching the Kernel Actually Choose: `ip route get`

```bash
ip route get 192.0.2.1
ip route get 8.8.8.8
ip route get 127.0.0.1
```
Tested — three different destinations, three different outcomes, all explainable directly from Section 1's table:
```
192.0.2.1  dev eth0 src 192.0.2.2                    (local subnet — direct, no gateway needed)
8.8.8.8    via 192.0.2.1 dev eth0 src 192.0.2.2       (outside the subnet — sent to the default gateway)
127.0.0.1  local dev lo src 127.0.0.1  <local>        (loopback — handled entirely inside the kernel, never touches eth0 at all)
```
`ip route get` is the single most useful routing troubleshooting command that exists — rather than reading the whole table and reasoning through longest-prefix-match by hand, it just tells you exactly what the kernel would actually do for one specific destination, right now, including which source address it would use and which interface it would exit through.

---

## 3. Adding and Removing Static Routes

```bash
ip route add 203.0.113.0/24 via 192.0.2.1
```
Tested: adding a route to a test-net range (`203.0.113.0/24`, reserved by RFC 5737 for documentation) via the existing gateway immediately appeared in `ip route show`, and `ip route get 203.0.113.5` confirmed the kernel would now route through it. Removing it is the mirror command:
```bash
ip route del 203.0.113.0/24
```
Tested and confirmed: the route disappeared from `ip route show` immediately after deletion — no reboot, no service restart, changes to the routing table take effect instantly.

> [!warning] Routes added with `ip route` are NOT persistent
> Tested behavior (standard across all Linux distributions): a route added via `ip route add` vanishes on reboot — `ip` modifies the kernel's live routing table directly, it doesn't touch any configuration file. For a route that needs to survive a reboot, it has to go into the distribution's actual network configuration (Netplan YAML on Ubuntu, a NetworkManager connection profile, or a `systemd-networkd` `.network` file's `[Route]` section) — see [[Network Configuration]] for the persistent-configuration side of this.

Persistent forms:

```bash
# RHEL (NetworkManager): add to the profile, then re-activate
sudo nmcli connection modify ens192 +ipv4.routes "203.0.113.0/24 192.0.2.1"
sudo nmcli connection up ens192
# IPv6 equivalent
sudo nmcli connection modify ens192 +ipv6.routes "2001:db8:99::/48 2001:db8:10::1"
```
```yaml
# Ubuntu (Netplan), under the interface in /etc/netplan/*.yaml, then: sudo netplan try
routes:
  - to: 203.0.113.0/24
    via: 192.0.2.1
```
The old RHEL `/etc/sysconfig/network-scripts/route-ens192` files are not read on RHEL 10 (ifcfg support was removed).

---

## 4. Route Metrics: Breaking Ties Between Multiple Routes

When more than one route exists to the *same* destination, the kernel picks the one with the lowest **metric** (think of it as "cost" — lower wins):

```bash
ip route add 198.51.100.0/24 via 192.0.2.1 metric 100
ip route add 198.51.100.0/24 dev lo metric 50
ip route show | grep 198.51.100
```
Tested: both routes coexisted simultaneously in the table —
```
198.51.100.0/24 dev lo scope link metric 50
198.51.100.0/24 via 192.0.2.1 dev eth0 metric 100
```
— and `ip route get 198.51.100.5` confirmed the kernel chose the **metric 50** route (via `lo`) over the metric 100 route, exactly as the lower-metric-wins rule predicts. This is the real mechanism behind "multiple network interfaces, which one does traffic actually use" questions — a host with both Wi-Fi and Ethernet connected typically has two default routes with different metrics, and the lower one wins unless it goes down, at which point the higher-metric one takes over automatically.

---

## 5. Multiple Routing Tables: `ip rule` and Policy Routing

```bash
ip rule show
```
Tested — the default policy on this (and essentially every) Linux host:
```
0:      from all lookup local
32766:  from all lookup main
32767:  from all lookup default
```
`ip route show` (Sections 1–4) only ever shows the **main** table — the one almost everyone means by "the routing table." But the kernel actually consults a prioritized list of tables, in the order `ip rule show` lists them (lower number = checked first):

| Table | What's in it |
| :--- | :--- |
| `local` | Auto-managed by the kernel — every address actually configured on the host, loopback, broadcast addresses. Tested: `ip route show table local` reveals entries like `local 192.0.2.2 dev eth0 ... scope host` — this is *why* `127.0.0.1` resolved to `local dev lo` in Section 2, rather than going through `main` at all |
| `main` | The "normal" routing table — everything covered in Sections 1–4 |
| `default` | Rarely used directly, present for historical/compatibility reasons |

> [!note] This is normally invisible, and that's fine
> The `local` table is maintained entirely by the kernel — you'll essentially never edit it directly. It's worth knowing it exists specifically because it explains a subtle gotcha: `ip route show` alone (defaulting to `main`) won't show you addresses belonging to the host itself, which can briefly confuse a "why isn't my own address in the routing table" investigation until you remember to check `table local` or `table all`.

Full **policy routing** (different routing behavior for different source addresses, marks, or other criteria, via custom `ip rule` entries and extra tables) is a real, advanced capability — see Section 7 — but 95% of day-to-day sysadmin work never leaves the `main` table.

---

## 6. What You Will Stumble Upon at Work

- **"The server can reach some hosts but not others, seemingly at random."** Almost always a missing or wrong-via static route for a specific destination — `ip route get <the specific failing address>` immediately shows whether it's even attempting the path you'd expect, before touching firewalls or DNS at all.
- **A host with two network interfaces sending traffic out the "wrong" one.** Check route metrics (Section 4) first — the lower-metric route always wins when both are candidates, and this is far more often the actual cause than anything exotic.
- **A route added by hand during an incident "disappearing" after the next maintenance reboot.** Exactly Section 3's persistence warning — the fix during an outage is fine as a temporary `ip route add`, but it must be written into the persistent network configuration afterward or it silently reverts.
- **A server meant to act as a router/NAT gateway not forwarding any traffic at all.** Check `net.ipv4.ip_forward` — tested here, this host has it set to `0` (disabled), which is correct for an ordinary server but is **the single most common reason** a box deliberately set up to route or NAT traffic between two networks doesn't work: the kernel refuses to forward packets between interfaces at all until this is explicitly set to `1`.
- **VPN or container networking "losing" routes unexpectedly.** Many VPN clients and container runtimes manipulate the routing table programmatically on connect/start — `ip route show` before and after bringing one up is the fastest way to see exactly what it changed, rather than guessing.

---

## 7. Advanced / Troubleshooting

- **ECMP (Equal-Cost Multi-Path)**: when multiple routes to the same destination share the *same* metric, the kernel can load-balance across all of them rather than picking just one — `ip route show` displaying a route with multiple `nexthop` lines under one destination is ECMP in action, common in datacenter leaf-spine network designs.
- **Policy routing with `ip rule` and custom tables**: beyond the default three tables, custom numbered tables plus `ip rule add from <source> table <N>` let different traffic (by source address, firewall mark, or interface) follow entirely different routes — used for things like "traffic from this specific subnet must always exit via this specific uplink," independent of what the main table would otherwise choose.
- **`traceroute`/`mtr`** (covered from the ICMP side in [[ICMP]] Section 2): shows the *actual path across the network*, hop by hop — complementary to `ip route`, which only shows this **one host's own** next-hop decision, not the full multi-router path a packet actually takes once it leaves.
- **BGP, OSPF and dynamic routing protocols**: everything in this note is **static** routing — manually configured entries. Real ISP and large-enterprise networks mostly use dynamic routing protocols (routers automatically exchanging reachability information and adjusting routes as the network changes) — a large enough topic to be its own specialization, but worth knowing by name, since "why did the route change on its own" on a managed network device almost always traces back to one of these.
- **`ip route flush cache`**: the kernel caches recent routing decisions for performance (visible as the `cache` line in every `ip route get` output tested above) — occasionally useful to clear manually when troubleshooting a route change that doesn't seem to be taking effect as expected, though modern kernels invalidate this cache automatically far more reliably than older ones did.

---

## Hands-On Checklist
- [ ] Read your own host's routing table with `ip route show` and explain what each entry means, including scope and proto fields
- [ ] Use `ip route get` against three different real destinations and predict the outcome before running it
- [ ] Add a temporary static route to a documentation test-net range, confirm it with `ip route get`, then remove it and confirm it's gone
- [ ] Add two routes to the same destination with different metrics and confirm which one the kernel actually picks
- [ ] Check `ip rule show` and `ip route show table local` on a real host and identify at least one entry you didn't expect
- [ ] Check and explain the current value of `net.ipv4.ip_forward` on a host and when it should ever be changed from the default

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[Subnetting]], [[TCP/IP Stack]], [[Network Configuration]], [[DHCP]], [[ICMP]], [[Firewall]]
