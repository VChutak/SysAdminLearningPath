---
title: "Subnetting"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: hard
tags: [devops, linux, networking, subnetting, cidr, ip-addressing, vlsm]
category: Linux Roadmap
verified: 2026-12-15
---

# Subnetting

**Parent:** [[13 - Networking]]

> [!info] Sub-Node
> Subnetting is arguably the single topic novices find most intimidating in all of networking — and it's tested directly on LPIC-1 (109.1) and CompTIA-style exams, while the RHCSA and LFCS expect you to pick and configure the right prefix without help, because it comes up constantly in real work: sizing a VLAN, troubleshooting "why can't these two hosts talk to each other," reading a firewall rule, configuring [[DHCP]]'s address pool. The good news: it's pure arithmetic once the mental model clicks, and this note is built to make that click happen, not just hand you a table to memorize.

> [!abstract] What you will be able to do after this note
> - Explain the **network/host split** that a mask or CIDR prefix describes
> - Turn any prefix into a **mask**, **block size**, **network**, **broadcast** and **usable range** by hand
> - Check your answers with **`ipcalc`** (Ubuntu and RHEL versions differ) or Python's `ipaddress`
> - Plan a small **VLSM** layout without overlaps, and know the special `/30` and `/31` cases
> - Use subnet math to troubleshoot wrong masks, oversized firewall rules and broadcast domains

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Configure IPv4 and IPv6 addresses: the right prefix length in `ipv4.addresses` (`192.0.2.10/24`); no VLSM arithmetic |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration. Topics: CIDR notation, subnet masks, network and broadcast addresses, VLSM |
> | **LPIC-1 (v5.0)** | **109.1** Fundamentals of internet protocols. Topics: network masks and CIDR, network and broadcast addresses, private versus public ranges |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution |

---

## 1. The Mental Model First, Before Any Math

Before any formula: an IP address is really **two parts glued together** — a **network** part (which subnet a host belongs to) and a **host** part (which specific device within that subnet). The **subnet mask** (or its shorthand, the **CIDR prefix**, the `/24` in `192.168.1.0/24`) is simply a statement of *where the dividing line falls* between those two parts. Everything else in this note — netmasks, broadcast addresses, usable ranges — is just consequences of deciding where that line goes.

```
192 . 168 .  1  . 10     ← the address
255 . 255 . 255 .  0      ← the mask: 1s mark the "network" bits, 0s mark the "host" bits
-----------------------
NETWORK NETWORK NETWORK | HOST
```
A `/24` means "the first 24 bits (three full octets) are the network part, the remaining 8 bits are up for grabs as host addresses." That's the entire concept. A `/29`, covered in depth below, just moves that line further into the last octet, leaving fewer host bits and therefore fewer usable addresses.

Try it: type an address with a prefix, or drag the slider, and watch the dividing line move through the bits.

```explore cidr
```

---

## 2. The Cheatsheet: Reading It in 3 Steps

The following grid is the fast, practical reference — the same one tested and verified against Python's `ipaddress` module and the real `ipcalc` tool below, confirmed accurate.

|**Group Size**|**128**|**64**|**32**|**16**|**8**|**4**|**2**|**1**|
|---|---|---|---|---|---|---|---|---|
|**Mask Value**|**128**|**192**|**224**|**240**|**248**|**252**|**254**|**255**|
|**1st Octet** (`?.0.0.0`)|`/1`|`/2`|`/3`|`/4`|`/5`|`/6`|`/7`|`/8`|
|**2nd Octet** (`255.?.0.0`)|`/9`|`/10`|`/11`|`/12`|`/13`|`/14`|`/15`|`/16`|
|**3rd Octet** (`255.255.?.0`)|`/17`|`/18`|`/19`|`/20`|`/21`|`/22`|`/23`|`/24`|
|**4th Octet** (`255.255.255.?`)|`/25`|`/26`|`/27`|`/28`|`/29`|`/30`|`/31`|`/32`|

**How to read it:**
1. **Find your CIDR prefix** in the grid (e.g. `/20` is in the **3rd Octet row**).
2. **Look straight up to the top rows:** Mask Value `240` → full mask is `255.255.240.0`; Group Size `16` → the step size (how far apart each subnet's network address is) in the 3rd octet is `16`.
3. **Fill the surrounding octets:** any octet **to the left** of your active octet = `255`; any octet **to the right** = `0`.

---

## 3. Worked Example, Step by Step: `10.5.5.75/29`

**Step 1 — find the mask.** `/29` is in the **4th Octet** row. Straight above it: Mask Value **248**, Group Size **8**. Every octet left of the 4th is `255`, so the subnet mask is `255.255.255.248`.

**Step 2 — calculate the 7 values**, using the IP's active octet (`75`) and the Group Size (`8`):

| # | Value | How to get it | Result |
| :-- | :--- | :--- | :--- |
| 1 | Subnet Mask | From Step 1 | `255.255.255.248` |
| 2 | Total IPs | The Group Size itself | `8` |
| 3 | Usable IPs | Group Size − 2 (network + broadcast reserved) | `6` |
| 4 | Network ID | The highest multiple of the Group Size that's ≤ 75 (multiples of 8: 0, 8, 16, ..., 64, **72**, 80) | `10.5.5.72` |
| 5 | First Usable IP | Network ID + 1 | `10.5.5.73` |
| 6 | Broadcast Address | Next multiple (`80`) minus 1 | `10.5.5.79` |
| 7 | Last Usable IP | Broadcast − 1 | `10.5.5.78` |

**Verified two independent ways:**
```bash
python3 -c "
import ipaddress
net = ipaddress.ip_network('10.5.5.75/29', strict=False)
print(net.network_address, net.broadcast_address, list(net.hosts())[0], list(net.hosts())[-1])
"
# → 10.5.5.72 10.5.5.79 10.5.5.73 10.5.5.78
```
```bash
ipcalc 10.5.5.75/29
```
```
Network:   10.5.5.72/29         00001010.00000101.00000101.01001 000
HostMin:   10.5.5.73            00001010.00000101.00000101.01001 001
HostMax:   10.5.5.78            00001010.00000101.00000101.01001 110
Broadcast: 10.5.5.79            00001010.00000101.00000101.01001 111
Hosts/Net: 6
```
Both tools agree exactly with the by-hand cheatsheet calculation — tested, not assumed. The output above is Ubuntu's `ipcalc` (a Perl tool, package `ipcalc`). **RHEL's `ipcalc` is a different program** with plain output (no binary column) and script-friendly options: `ipcalc -n -b 10.5.5.75/29` prints `NETWORK=10.5.5.72` and `BROADCAST=10.5.5.79`. The binary column on the right is worth staring at for a moment: the mask's 1s/0s boundary (the extra space in `01001 000`) is **exactly** where the network/host split happens, visually confirming the mental model from Section 1.

**Practice:**

- [ ] Pick three different CIDR prefixes and calculate network ID, broadcast, and usable range for each, verifying every one with `ipcalc` or Python's `ipaddress` module

---

## 4. A Second Worked Example: `/20`

To build the pattern-matching skill rather than memorizing one example, here's a shorter walkthrough for a prefix in a different octet:

1. **Find CIDR prefix:** `/20` is in the **3rd Octet** row.
2. **Look up:** Mask Value `240` → full mask `255.255.240.0`. Group Size `16` → step size in the 3rd octet is `16`.
3. **Fill the octets:** octet to the left (2nd) = `255`; octet to the right (4th) = `0`.

```bash
ipcalc 192.168.0.0/20
```
Verified: `Netmask: 255.255.240.0`, `Hosts/Net: 4094` (a `/20` has 4096 total addresses, minus the network and broadcast addresses = 4094 usable) — confirmed with Python's `ipaddress.ip_network('192.168.0.0/20')` reporting `num_addresses: 4096` as well.

---

## 5. The Full Reference Table, Pre-Calculated

All verified live with `ipcalc` against the same base network, so the Group Size → netmask → host-count relationship is directly checkable:

| CIDR | Subnet Mask | Group Size / Block | Usable Hosts |
| :--- | :--- | :--- | :--- |
| `/24` | `255.255.255.0` | 256 | 254 |
| `/25` | `255.255.255.128` | 128 | 126 |
| `/26` | `255.255.255.192` | 64 | 62 |
| `/27` | `255.255.255.224` | 32 | 30 |
| `/28` | `255.255.255.240` | 16 | 14 |
| `/29` | `255.255.255.248` | 8 | 6 |
| `/30` | `255.255.255.252` | 4 | 2 |

> [!note] Why `/30` and `/31` matter specially
> A `/30` gives exactly 2 usable addresses — the minimum useful size for a point-to-point link (router-to-router, two endpoints, nothing else). RFC 3021 additionally defines `/31` as a special case for point-to-point links **with no network or broadcast address reserved at all** — both of its two addresses are usable, which looks like it breaks the "minus 2" rule above on purpose, specifically because a two-host link has no need for a broadcast address in the first place.

---

> [!lab] Lab `subnet-calc`: Work out a subnet by hand
> `lab setup` gives you an address with a prefix (different every time). Work it out on paper first, then write in `/root/answers/subnet.txt`, one per line: network address, broadcast address, first usable host, last usable host, number of usable hosts.
>
> ```bash
> lab setup subnet-calc
> lab shell
> lab check subnet-calc
> ```
>
> - [ ] Lab `subnet-calc` passed

**Practice:**

- [ ] Work through the `/29` example by hand with pen and paper before checking it against `ipcalc`
- [ ] Design a small VLSM plan: given a `/24` block, carve out one `/26`, two `/28`s, and a `/30` without any overlap

## 6. VLSM: Variable-Length Subnet Masking

Real networks almost never use one subnet size for everything — a 500-person office floor and a 2-device point-to-point WAN link have wildly different address needs, and using a `/24` for both would waste 250+ addresses on the WAN link. **VLSM** is simply the practice of subnetting a block **more than once**, at different prefix lengths, to size each piece to its actual need:

```
Start with:     10.0.0.0/22      (1024 addresses total)
Split into:
  10.0.0.0/24    → 254 hosts  (Office floor A)
  10.0.1.0/24    → 254 hosts  (Office floor B)
  10.0.2.0/26    → 62 hosts   (Server room)
  10.0.2.64/30   → 2 hosts    (WAN link to branch office)
  10.0.2.68/30   → 2 hosts    (WAN link to second branch office)
  ...remaining space still available for future growth
```
The practical skill VLSM requires isn't new math — it's doing Section 3's single-subnet calculation **repeatedly**, carefully tracking which address ranges are already claimed so nothing overlaps. This kind of multi-step allocation problem is popular on knowledge exams such as Linux+ and Network+, because it proves you understand the concept rather than having memorized one canned answer. The hands-on exams (RHCSA, LFCS) only need the single-subnet calculation: the right prefix in an address you configure.

---

## 7. Seeing It on a Real Host

```bash
ip addr show eth0
ip route
```
Tested on a lab host:
```
inet 192.0.2.2/24 brd 192.0.2.255 scope global eth0
192.0.2.0/24 dev eth0 proto kernel scope link src 192.0.2.2
```
```bash
ipcalc 192.0.2.2/24
```
```
Network:   192.0.2.0/24
HostMin:   192.0.2.1
HostMax:   192.0.2.254
Broadcast: 192.0.2.255
Hosts/Net: 254
```
This confirms the kernel's own route table agrees exactly with the subnet math: everything in `192.0.2.0/24` is treated as directly reachable on the local link (`scope link`), and anything outside that range has to go via the default gateway instead — subnetting isn't just an abstract exercise, it's the literal boundary the kernel uses every single packet to decide "can I reach this directly, or do I need to ask a router."

```bash
ping -c 1 192.0.2.1      # the gateway, inside the same /24
ping -c 1 192.0.2.99      # a different, unused address, still inside the same /24
```
Tested: pinging `192.0.2.1` (the gateway) succeeded instantly; pinging `192.0.2.99` (also inside the subnet, but with no host actually there) timed out with 100% loss. Both addresses are in-subnet by the math — the difference in outcome has nothing to do with subnetting and everything to do with whether a host actually exists at that address. A classic novice confusion is assuming an address being "in range" means it will respond; subnetting only describes where an address *belongs*, never whether anything is actually listening there.

**Practice:**

- [ ] Run `ip addr show` and `ip route` on a real host and explain, from the subnet mask alone, which addresses it considers "local" vs. needing the gateway

---

## 8. What You Will Stumble Upon at Work

- **"These two servers are on the same network but can't talk to each other."** Check their masks match, not just that their addresses look similar — a host configured with the wrong mask can believe it's on a different subnet than it actually is, silently routing traffic through a gateway that a correctly-configured neighbor would reach directly.
- **Sizing a new VLAN or DHCP pool.** The exact reverse of Section 3's calculation: given "we need room for ~40 hosts," work out the smallest subnet that fits ("usable hosts" from Section 5 shows a `/26` gives 62 — enough, with headroom for growth — while a `/27`'s 30 would already be too tight).
- **A "broadcast storm" or unexpectedly large blast radius for ARP/broadcast traffic.** Larger subnets (a `/16`, say) mean every broadcast reaches thousands of hosts — a common reason to deliberately subnet a large flat network into smaller pieces purely for broadcast-domain containment, independent of host-count need.
- **Firewall rules written against the wrong-size subnet.** A rule meant to cover one `/28` (16 addresses) accidentally written as the containing `/24` (256 addresses) silently over-permits far more of the network than intended — always double-check the prefix length in a firewall rule, not just the base address.
- **Confusing a subnet's broadcast address with a "device" that doesn't respond.** The broadcast address (`.79` in Section 3's example) is reserved and isn't meant to be pinged as a single host — getting no reply from it is expected, not a fault.

---

## 9. Advanced / Troubleshooting

- **Supernetting / route summarization**: the inverse of subnetting — combining several contiguous smaller subnets into one larger advertised route (e.g., four `/24`s summarized as a single `/22`) to keep routing tables smaller. Same math as subnetting, run in reverse.
- **IPv6 "subnetting" is conceptually simpler but practically different**: IPv6's address space is so large that subnetting is almost always done on **nibble boundaries** (every 4 bits, i.e., every hex digit) rather than needing byte-by-byte VLSM-style optimization — a `/64` per subnet is the near-universal convention regardless of actual host count, since IPv6 address space scarcity simply isn't a real constraint the way IPv4's is.
- **CIDR vs. classful addressing (Class A/B/C)**: `ipcalc`'s own output in this note still labels addresses "Class A/Class C" out of historical convention, but classful addressing (fixed /8, /16, /24 boundaries) was obsoleted by CIDR decades ago — any mask length is valid anywhere today, which is the entire reason VLSM is possible at all.
- **`sipcalc`**: an alternative to `ipcalc` with stronger native IPv6 support — worth knowing both tool names exist, since availability differs slightly across distributions.
- **Subnet zero and the all-ones subnet**: older networking guidance warned against using the first (`.0`) and last (all-ones) subnets of a block when subnetting further — modern equipment handles both without issue, but recognize the terminology if it appears in older documentation or legacy exam material.

**Practice:**

- [ ] Deliberately misconfigure a test host's subnet mask (too large or too small) and observe the resulting connectivity breakage

---

## Self-Check Questions

> [!question]- 1. What does the prefix in `192.168.1.10/24` describe?
> How many leading bits are the network part: here the first 24 bits, leaving 8 host bits.

> [!question]- 2. What is the mask for `/20`?
> `255.255.240.0`.

> [!question]- 3. How many usable hosts does a `/27` have?
> 30 (32 addresses minus network and broadcast).

> [!question]- 4. For `10.5.5.75/29`, give the network, broadcast and usable range.
> Network `10.5.5.72`, broadcast `10.5.5.79`, usable `10.5.5.73`–`10.5.5.78`.

> [!question]- 5. What is the smallest subnet for 40 hosts?
> A `/26` (62 usable); a `/27` has only 30.

> [!question]- 6. Why is a `/31` allowed to use both of its addresses?
> RFC 3021 defines `/31` for point-to-point links, which need no network or broadcast address.

> [!question]- 7. Two hosts have addresses in the same range but can't talk directly. What do you check?
> That both have the same prefix length; a wrong mask makes a host think the other is on another network.

> [!question]- 8. What is VLSM?
> Splitting an address block into subnets of different sizes to match each network's needs without overlap.

> [!question]- 9. Which private IPv4 ranges exist?
> `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` (RFC 1918).

> [!question]- 10. What is route summarisation?
> Advertising several contiguous subnets as one larger prefix, e.g. four `/24`s as one `/22`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Calculate a subnet (Ubuntu) | `ipcalc 10.5.5.75/29` |
| Network and broadcast (RHEL) | `ipcalc -n -b 10.5.5.75/29` |
| Calculate with Python | `python3 -c "import ipaddress; n=ipaddress.ip_network('10.5.5.75/29', strict=False); print(n, n.broadcast_address)"` |
| Show your address and prefix | `ip -br addr` |
| Show connected networks | `ip route show proto kernel` |
| Set an address with prefix (RHEL) | `nmcli con mod NAME ipv4.addresses 192.0.2.10/24 ipv4.method manual` |

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[TCP/IP Stack]], [[DHCP]], [[Network Configuration]], [[Firewall]], [[ping]]
