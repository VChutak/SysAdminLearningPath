---
title: "Ethernet & ARP/RARP"
parent: "[[13 - Networking]]"
status: sub-node
aliases:
  - "Ethernet and ARP"
tags: [devops, linux, networking, ethernet, arp, rarp, link-layer, mac-address]
category: Linux Roadmap
---

# 🟠 Ethernet & ARP/RARP

**Parent:** [[13 - Networking]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> [[TCP/IP Stack]] named the **Link layer** as the one layer most sysadmin work never touches directly — this note is exactly that layer, made concrete. Every single IP packet, no matter how carefully [[Subnetting]] and [[IP Routing]] worked out where it should go, still has to physically cross one Ethernet segment at a time, and that requires a completely different kind of address: not an IP address, but a **MAC address** — and a completely different protocol to translate between the two. That protocol is **ARP**, and it's one of the most fundamental, constantly-running, and rarely-noticed processes on any network.

---

## 1. Two Addresses, Two Jobs

| | IP address | MAC address |
| :--- | :--- | :--- |
| Assigned by | Configuration ([[DHCP]] or static) — software | Burned into the network card at manufacture — hardware |
| Scope | Globally meaningful — routable across the entire Internet | Only meaningful on the local Ethernet segment — never routed |
| Changes when | A host moves networks, gets a new lease | Essentially never (though it *can* be spoofed/changed in software — see Section 5) |
| Format | `192.0.2.2` | `02:fc:00:00:00:01` (6 bytes, hex) |

```bash
ip link show eth0
```
Tested:
```
link/ether 02:fc:00:00:00:01 brd ff:ff:ff:ff:ff:ff
```
Every Ethernet frame on the wire is addressed using these MAC addresses, not IP addresses at all — `IP routing`, covered in [[IP Routing]], decides *which IP address* a packet should go to next; ARP's entire job is answering the much narrower question "and what MAC address does that IP address correspond to, right here, on this one physical segment."

---

## 2. ARP: Watching the Actual Request/Reply Happen

```bash
ip neigh show    # the kernel's ARP cache -- which MACs it currently believes map to which local IPs
```
To see ARP resolution happen live rather than just reading an already-populated cache, the existing cache entry for the gateway was deleted and a fresh resolution was forced and captured:
```bash
ip neigh del 192.0.2.1 dev eth0
tcpdump -i eth0 -n -e arp &
ping -c 1 192.0.2.1
```
Tested — the capture showed the **entire** ARP exchange, both packets:
```
02:fc:00:00:00:01 > ff:ff:ff:ff:ff:ff, ethertype ARP: Request who-has 192.0.2.1 tell 192.0.2.2
02:fc:00:00:00:05 > 02:fc:00:00:00:01, ethertype ARP: Reply 192.0.2.1 is-at 02:fc:00:00:00:05
```
This is ARP's complete protocol, visible in two lines: the **Request** is sent to the Ethernet broadcast address `ff:ff:ff:ff:ff:ff` (because the sender, by definition, doesn't yet know which specific MAC to address it to — that's the whole problem being solved), asking "who has this IP, tell me." Every device on the segment receives the broadcast, but only the one actually holding that IP address sends back a **Reply** — this time a normal unicast frame, directly to the requester's own MAC address, saying "that IP is at this MAC."

Immediately after this exchange, `ip neigh show` confirmed the cache was repopulated:
```
192.0.2.1 dev eth0 lladdr 02:fc:00:00:00:05 REACHABLE
```

---

## 3. ARP Cache States

The word after the MAC address in `ip neigh show` (`REACHABLE`, seen above; `DELAY`, seen on this same entry before it was deliberately refreshed) is the entry's current confidence state, not just decoration:

| State | Meaning |
| :--- | :--- |
| `REACHABLE` | Recently confirmed working — the kernel is confident this mapping is correct right now |
| `STALE` | Hasn't been used recently; the kernel will re-verify before relying on it again, but hasn't invalidated it yet |
| `DELAY` | A re-verification probe is about to be sent but hasn't gone out yet |
| `PROBE` | Actively sending a unicast request to re-confirm this specific entry |
| `FAILED` | Resolution attempted and got no reply — the address is currently believed unreachable |
| `PERMANENT` | Manually configured (via `ip neigh add`), never expires on its own, never re-verified automatically |

Tested: the gateway's entry naturally showed `DELAY` before being deliberately forced to refresh, then `REACHABLE` immediately after a successful new Request/Reply cycle — proof the kernel ages out and re-verifies these entries continuously in the background, not just on first contact.

---

## 4. `arping`: ARP's Own Diagnostic Tool

```bash
arping -c 3 -I eth0 192.0.2.1
```
Tested:
```
Unicast reply from 192.0.2.1 [02:FC:00:00:00:05]  0.712ms
Unicast reply from 192.0.2.1 [02:FC:00:00:00:05]  0.751ms
Unicast reply from 192.0.2.1 [02:FC:00:00:00:05]  0.774ms
Sent 3 probes (1 broadcast(s))
Received 3 response(s)
```
`arping` is `ping`'s Link-layer counterpart — it tests reachability using ARP requests directly, entirely bypassing IP routing and ICMP. This matters specifically because it can confirm "is this device physically present and responding on this Ethernet segment" even in situations where ICMP itself is being filtered (see [[ICMP]] Section 5) — a genuinely different, lower-level reachability check than `ping` provides.

```bash
arping -c 1 -U -I eth0 192.0.2.2    # -U: send a GRATUITOUS ARP
```
Tested: a gratuitous ARP announcement was sent (`Sent 1 probes (1 broadcast(s))`, `Received 0 response(s)` — correctly expected, since this is an unsolicited announcement, not a question awaiting an answer). A **gratuitous ARP** is a host proactively announcing "this IP is at this MAC" without anyone having asked — used in exactly two important real scenarios: a host announcing its own address right after boot or after an address change (so every other device's ARP cache updates immediately, without waiting for a stale entry to expire naturally), and failover/clustering software (like `keepalived`) announcing that a virtual IP has just moved to a different physical host, so the whole segment's ARP caches redirect to the new owner within milliseconds instead of waiting out a cache timeout.

---

## 5. RARP: The (Mostly Historical) Reverse

ARP answers "I have an IP, what's the MAC?" **RARP (Reverse ARP)** answers the opposite question: "I know my own MAC address, but what IP should I use?" — a protocol designed for the era of diskless workstations that needed to learn their own IP address from the network at boot, before any local configuration was possible at all.

```bash
apt install rarpd
rarp -h
```
Tested — both the `rarp` client tool and the `rarpd` server daemon installed cleanly and are still packaged on current Ubuntu, confirming the protocol's tooling technically still exists:
```
Usage: rarp -a                              list entries in cache.
       rarp -d <hostname>                   delete entry from cache.
       rarp [<HW>] -s <hostname> <hwaddr>   add entry to cache.
       rarp -f                              add entries from /etc/ethers.
       rarp -V                              display program version.
```

> [!failure] RARP is effectively obsolete — know it for the exam, not for production
> RARP had serious limitations even in its day: it could only hand out an IP address, nothing else (no subnet mask, no gateway, no DNS server), and required a RARP server configured on **every single physical segment** that needed it, since RARP requests (like ARP requests) don't cross routers. [[DHCP]] solved all of these problems simultaneously and completely superseded RARP decades ago. This sandbox has no second host available to actually exchange a real RARP request/reply (unlike Section 2's live ARP capture), and in honest practice, you are extremely unlikely to ever encounter a live RARP exchange on a modern network — it's covered here because Linux+ and similar foundational certifications still test the concept and the Request/Reply naming, as the direct historical predecessor to DHCP.

---

## 6. What You Will Stumble Upon at Work

- **A device "unreachable" that was working five minutes ago, on the same local subnet.** Check `ip neigh show` for a `FAILED` entry before assuming anything IP-level is wrong — it might simply mean the device's network card is physically down, disconnected, or the device itself is powered off, all of which show up at the ARP layer before any IP-layer symptom would.
- **Replacing a server's network card (or restoring a VM from a snapshot) and losing connectivity intermittently afterward.** The new hardware has a **different MAC address**; other devices' ARP caches still hold the old mapping until it naturally expires (or a gratuitous ARP forces the update) — a classic, confusing "it works... now it doesn't... now it does again" symptom entirely explained by stale ARP cache entries elsewhere on the network, not anything wrong with the replaced device itself.
- **A failover/clustering setup where traffic doesn't follow a virtual IP to the new active node fast enough.** Exactly Section 4's gratuitous ARP use case — confirm the failover software is actually sending one, since without it, every other device on the segment keeps sending traffic to the old (now-inactive) node's MAC address until their caches time out on their own.
- **ARP spoofing / cache poisoning as a real attack technique.** Because ARP has no built-in authentication at all — any device can claim to be any IP address via a crafted Reply — a malicious host on the same segment can poison other devices' ARP caches to intercept their traffic (a textbook man-in-the-middle). This is exactly why switches increasingly support **Dynamic ARP Inspection** and similar protections on managed enterprise network gear.
- **"Why does this only break on the local network, never across the VPN/WAN link."** ARP (and RARP) traffic never crosses a router by design — this is a strong signal that whatever's broken is a Link-layer, same-segment-only issue, not a routing or firewall problem further up the stack.

---

## 7. Advanced / Troubleshooting

- **`ip -s link show <iface>`**: per-interface RX/TX packet and error counters — tested on this host (`RX: 121 packets, 0 errors`, `TX: 127 packets, 0 errors`) — the first place to check for a genuine physical/driver-level problem (rising error or dropped-packet counts) underneath everything ARP and IP are doing.
- **Proxy ARP**: a router configured to answer ARP requests *on behalf of* another host (often one on a different subnet) — used in some VPN and bridging configurations to make a remote host appear to be on the local segment without actually being physically present there.
- **`/etc/ethers`**: a static file mapping MAC addresses to hostnames, usable to pre-populate the ARP cache with permanent entries (`rarp -f`, or the equivalent for ARP) — rarely used today outside very specific legacy or high-security environments that want to disable dynamic ARP learning entirely.
- **Static ARP entries for security-sensitive segments**: `ip neigh add <ip> lladdr <mac> dev <iface> nud permanent` pins a mapping permanently, immune to spoofing via a forged Reply — a real (if operationally heavy) mitigation for ARP spoofing on small, fixed-topology segments where every device's MAC is known in advance.
- **IPv6 has no ARP at all**: it's entirely replaced by **NDP** (Neighbor Discovery Protocol), which does the same job but rides on ICMPv6 instead of its own separate EtherType — already flagged in [[ICMP]] Section 7 as the reason blocking ICMPv6 wholesale is far more dangerous than blocking ICMPv4.

---

## Hands-On Checklist
- [ ] Read your own host's ARP cache with `ip neigh show` and identify at least one entry in each of two different states
- [ ] Delete a cache entry, then capture the Request/Reply exchange that repopulates it with `tcpdump -e arp`
- [ ] Run `arping` against a device on your local network and compare its output to a regular `ping` against the same device
- [ ] Explain, in your own words, why a gratuitous ARP is sent and what problem it solves
- [ ] Look up why RARP was replaced by DHCP and list at least two specific limitations RARP had that DHCP solved
- [ ] Check `ip -s link show` on an interface and identify what a rising error or dropped-packet counter would indicate

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[TCP/IP Stack]], [[IP Routing]], [[Subnetting]], [[DHCP]], [[ICMP]], [[Packet Analysis]]
