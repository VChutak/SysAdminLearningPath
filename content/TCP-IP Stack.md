---
title: "TCP/IP Stack"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
aliases:
  - "TCP-IP Stack"
tags: [devops, linux, networking, tcp-ip, osi, fundamentals, mtu, congestion-control]
category: Linux Roadmap
verified: 2026-12-15
---

# The TCP/IP Stack

**Parent:** [[13 - Networking]]

> [!info] Sub-Node
> Every other networking note in this vault — [[DHCP]], [[ICMP]], [[ping]], [[netstat & ss|netstat]], [[Packet Analysis]], [[Firewall]] — is really a close-up on one layer of this stack. This note is the map that shows where each of those pieces actually sits, so "why does a firewall rule and a DNS problem feel so different to debug" stops being mysterious: they're different layers, with different tools and different failure signatures, and most real troubleshooting is really a process of figuring out *which layer* is actually broken before reaching for a tool.

> [!abstract] What you will be able to do after this note
> - Map the **OSI** and **TCP/IP** models and place real protocols and tools on each layer
> - Describe **encapsulation** (segment, packet, frame) and what each header carries
> - Compare **TCP** and **UDP**, and explain MTU, Path MTU Discovery and congestion control
> - Recognise the **well-known ports** (22, 25, 53, 80, 443, ...)
> - Use the layers to decide **which tool** to reach for when something is broken

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested directly; the layer model is how you troubleshoot the networking and firewall tasks |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: TCP/IP and OSI layers, TCP versus UDP, common ports, MTU |
> | **LPIC-1 (v5.0)** | **109.1** Fundamentals of internet protocols. Topics: TCP, UDP and ICMP differences, well-known ports, MTU |
> | **LFCS** | Networking: Monitor and troubleshoot networking |

---

## 1. The Four (or Seven) Layers, and Why Two Models Exist

> [!model] Mental model: envelopes inside envelopes
> Data going out is wrapped once per layer, each wrapper adding the addresses that layer needs: TCP adds **ports** (which program), IP adds **IP addresses** (which host), Ethernet adds **MAC addresses** (which card on this wire). Each router unwraps only the outer Ethernet envelope, reads the IP header, and re-wraps it for the next link. Knowing which envelope a problem lives in tells you which tool to use.

```layers
title: One HTTP request on the wire (outermost envelope at the bottom)
HTTP data | GET /index.html
TCP segment | source and destination ports: 51514 to 443
IP packet | source and destination IP addresses
Ethernet frame | source and destination MACs: only valid on this link
```

Two models get taught, and they describe the same reality at different resolutions:

| OSI (7 layers, theoretical/teaching model) | TCP/IP (4 layers, what's actually implemented) | What lives here | Covered in this vault |
| :--- | :--- | :--- | :--- |
| 7 Application, 6 Presentation, 5 Session | **Application** | HTTP, DNS, SSH, TLS, DHCP | [[SSH & Tunneling]], [[DNS & Name Resolution]], [[DHCP]], [[HTTP Clients & File Transfers]] |
| 4 Transport | **Transport** | TCP, UDP — ports, reliability, flow control | [[netstat & ss\|netstat]], [[Packet Analysis]] |
| 3 Network | **Internet** | IP addressing, routing, ICMP | [[Subnetting]], [[IP Routing]], [[IPv6 Basics]], [[ICMP]], [[Network Configuration]] |
| 2 Data Link, 1 Physical | **Link** | Ethernet, MAC addresses, ARP, the actual cable/radio | [[Ethernet & ARP/RARP\|Ethernet & ARP]] |

> [!note] Why this matters practically, not just for an exam
> The OSI model's extra layers (Presentation, Session) rarely map to anything you'll actually configure directly on Linux — TLS, for instance, which "should" live at Presentation, is in practice just a library (OpenSSL, GnuTLS) that an application uses on top of a TCP connection. The **4-layer TCP/IP model is the one that matches real Linux tooling and real troubleshooting** — this note uses it from here on, because it's the one where "what layer is broken" has an actual, actionable answer.

---

## 2. Encapsulation: What Actually Happens to a Byte of Data

When an application sends data, each layer wraps it in its own header on the way down, and the receiving host unwraps one header per layer on the way up:

```
Application data (e.g. "GET / HTTP/1.1...")
        │  Transport layer wraps it:
        ▼
[ TCP header | Application data ]                    ← now called a "segment"
        │  Internet layer wraps it:
        ▼
[ IP header | TCP header | Application data ]         ← now called a "packet"
        │  Link layer wraps it:
        ▼
[ Ethernet header | IP header | TCP header | data ]   ← now called a "frame"
```
This is exactly what [[Packet Analysis]]'s real `tcpdump -X` hex dump showed: a captured packet is a literal nesting of headers, Ethernet on the outside, then IP, then TCP, then the raw application bytes — not an abstraction, an actual byte layout on the wire. Each layer's header carries exactly the information that layer is responsible for: the Ethernet header carries MAC addresses (Link layer's job — getting the frame across one physical hop), the IP header carries IP addresses (Internet layer's job — getting the packet across the whole route), the TCP header carries port numbers and sequence numbers (Transport layer's job — getting the byte stream reliably to the right application).

**Practice:**

- [ ] Capture a packet with `tcpdump -X` and manually identify the Ethernet, IP, and TCP headers by their byte offsets

---

## 3. Internet Layer: IP Addressing and the MTU Ceiling

The Internet layer's job is purely "get this packet from source IP to destination IP," hop by hop, with no guarantee of delivery and no concept of a "connection" at all — that reliability is deliberately pushed up to the Transport layer (Section 4).

```bash
ip addr show eth0       # this host's own address and the interface it's bound to
ip route                # how this host decides where to send packets it doesn't have a direct link to
```
Tested on a lab host: `eth0` carries `192.0.2.2/24`, and `ip route` shows `default via 192.0.2.1 dev eth0` — meaning any packet destined outside `192.0.2.0/24` gets handed to `192.0.2.1` (the default gateway) to figure out the next hop, exactly the "get it one hop closer, let the next router work out the rest" model that makes the whole global Internet route without any single device knowing the full path in advance.

The **MTU** (Maximum Transmission Unit) is this layer's hard ceiling on packet size, enforced at the Link layer underneath it. Already tested directly in [[ping]] Section 3: the lab host's `eth0` has an MTU of **1400** bytes (not the "standard" 1500), and `ping -s 2000 -M do` was refused locally with `message too long, mtu=1400` before a single byte reached the wire — the Internet layer (via Path MTU Discovery) and the application above it are supposed to cooperate to keep packets under this ceiling, and when that cooperation breaks (an ICMP "Fragmentation Needed" message gets blocked somewhere), you get the classic "small requests work, large ones hang" bug covered in [[ICMP]] Section 7.

**Practice:**

- [ ] Check your own system's MTU and congestion control algorithm, and explain what each one actually governs

---

## 4. Transport Layer: TCP vs. UDP, and What "Reliable" Actually Means

| | TCP | UDP |
| :--- | :--- | :--- |
| Connection | Yes — explicit handshake, explicit teardown | No — just fire packets |
| Reliability | Guaranteed delivery and ordering (retransmits lost data) | None — lost packets are just gone |
| Overhead | Higher (handshake, acknowledgments, sequence tracking) | Minimal |
| Typical use | HTTP, SSH, database connections — anything where losing data silently is unacceptable | DNS queries, video/voice streaming, anything where a late retransmit is worse than a dropped packet |

The three-way handshake already captured for real in [[Packet Analysis]] Section 1 (`[S]` → `[S.]` → `[.]`) **is** TCP doing its reliability setup work before a single byte of actual application data moves — establishing sequence numbers both sides will use to detect and recover from any packet that goes missing later in the conversation. [[netstat & ss|netstat]] Section 5's state table (`ESTABLISHED`, `TIME_WAIT`, `CLOSE_WAIT`) is the Transport layer's own internal bookkeeping for exactly this connection lifecycle, visible directly from the socket table.

```bash
sysctl net.ipv4.tcp_congestion_control
```
RHEL and Ubuntu default to **CUBIC**; the lab host used for these notes had been switched to **BBR** (`sysctl -w net.ipv4.tcp_congestion_control=bbr`, needs the `tcp_bbr` module; `net.ipv4.tcp_available_congestion_control` lists what's loaded). It's a detail worth knowing, since TCP's reliability guarantee (retransmit lost data) is a separate concern from its congestion-avoidance behavior (how aggressively to send, to avoid overwhelming the path) — the algorithm governing the latter has been actively evolving, and BBR vs. CUBIC genuinely changes throughput behavior under packet loss, not just a cosmetic kernel setting.

> [!warning] "UDP is unreliable" doesn't mean "UDP is broken when packets are missing"
> DNS, covered elsewhere in this vault, runs over UDP by design and already handles its own retries at the application layer — a missing DNS reply isn't a bug, it's the expected behavior of a protocol choosing to accept occasional loss in exchange for lower overhead and no handshake delay, then handling the rare miss itself rather than asking the Transport layer to guarantee delivery it doesn't need.

**Practice:**

- [ ] Explain, in your own words, why DNS runs over UDP but a file download runs over TCP

---

## 5. Link Layer: The One Layer Most Sysadmin Work Doesn't Touch Directly

The Link layer (Ethernet frames, MAC addresses, ARP resolving an IP to a MAC on the local segment) is almost always handled entirely by the kernel and the network driver without any sysadmin intervention — until something at this layer breaks, at which point it's often confusing precisely because it's normally invisible.

```bash
ip neigh show    # the ARP table: which MAC address this host currently believes corresponds to which local IP
```

> [!note] The details are in their own note
> [[Ethernet & ARP/RARP|Ethernet & ARP]] captures a real ARP request/reply, explains the neighbour-cache states and `arping`. The classic Link-layer failure mode is a stale or duplicate MAC-to-IP mapping (an address conflict): two devices claiming the same IP, confusing every other host's ARP cache.

---

## 6. Well-Known Ports Worth Knowing by Heart

Ports identify the application at the Transport layer. `/etc/services` maps names to numbers (`grep -w 443 /etc/services`). These come up constantly in firewall rules, `ss` output and exams (LPIC-1 109.1 lists them):

| Port | Protocol | Service | Port | Protocol | Service |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 20, 21 | TCP | FTP data, control | 139 | TCP | NetBIOS session (old SMB) |
| 22 | TCP | SSH | 143 | TCP | IMAP |
| 23 | TCP | Telnet (insecure) | 161, 162 | UDP | SNMP, SNMP traps |
| 25 | TCP | SMTP | 389 | TCP | LDAP |
| 53 | UDP and TCP | DNS | 443 | TCP (UDP for HTTP/3) | HTTPS |
| 67, 68 | UDP | DHCP server, client | 445 | TCP | SMB |
| 80 | TCP | HTTP | 465 | TCP | SMTP over TLS |
| 110 | TCP | POP3 | 514 | UDP (TCP) | syslog |
| 123 | UDP | NTP | 587 | TCP | Mail submission |
| 993 | TCP | IMAP over TLS | 995 | TCP | POP3 over TLS |
| 636 | TCP | LDAP over TLS | 2049 | TCP | NFS |

Ports below 1024 are **privileged**: only root (or a process with `CAP_NET_BIND_SERVICE`) may listen on them.

---

## 7. What You Will Stumble Upon at Work

- **"The network is broken" tickets that are actually layer-specific.** `ping` working (Internet layer reachable) but a specific application failing (Transport/Application layer issue) is an entirely different problem than `ping` itself failing — always establish which layer is actually failing before guessing at a fix. [[ping]] and [[netstat & ss|netstat]] together usually narrow this down in under a minute.
- **A VPN or overlay network changing the effective MTU.** Exactly the 1400-vs-1500 situation tested in Section 3 — VPN encapsulation overhead eats into the usable MTU, and anything that assumes a flat 1500 everywhere (some older hardcoded application configs do) breaks specifically over VPN links.
- **"It works on TCP but not UDP" (or vice versa) through a firewall or NAT device.** A classic Transport-layer-specific firewall misconfiguration — a rule written for TCP that someone assumed would "just also work" for UDP, when the two are entirely separate protocols requiring entirely separate firewall rules.
- **A networking issue that's actually a routing table problem, misdiagnosed as a firewall problem.** `ip route` showing a missing or wrong route is an Internet-layer problem; a firewall `DROP` rule is a policy decision layered on top of working routing — conflating the two wastes time chasing firewall rules when the real issue is that the packet never had a route to follow in the first place.
- **Congestion control algorithm mismatches on especially high-latency or lossy links (satellite, intercontinental).** Worth knowing BBR vs. CUBIC exists as a tunable at all — a default that's fine on a typical datacenter network can perform surprisingly differently on an unusual path, and `sysctl net.ipv4.tcp_congestion_control` is the first thing to check, not something most people think to look at.

---

## 8. Advanced / Troubleshooting

- **`ip -s link show <iface>`**: per-interface Link-layer statistics — RX/TX errors, dropped packets, collisions — the first place to look when suspecting a genuine physical/driver-level problem rather than anything happening further up the stack.
- **Jumbo frames**: some networks (particularly storage/SAN networks) deliberately raise MTU well above 1500 (to 9000, "jumbo frames") to reduce per-packet overhead for large transfers — but only where **every** device in the path supports it; a single device still capped at 1500 anywhere along the route silently breaks this, producing exactly the fragmentation/PMTUD symptoms covered in Section 3 and [[ICMP]].
- **Nagle's algorithm and `TCP_NODELAY`**: TCP by default buffers small writes briefly to combine them into fewer, larger packets (reducing overhead) — great for bulk transfer, actively harmful for latency-sensitive request/response patterns (like a terminal session), which is why interactive protocols like SSH explicitly disable this with the `TCP_NODELAY` socket option.
- **Dual-stack IPv4/IPv6 troubleshooting**: a host with both protocols configured may prefer one over the other in ways that aren't obvious, and a service reachable over IPv4 but silently failing over IPv6 (or vice versa) looks identical to "intermittent" failure unless you explicitly test both (`ping -4` / `ping -6`, `curl -4` / `curl -6`) separately.
- **`ethtool <iface>`**: shows and configures actual physical/driver-level settings (speed, duplex, link status) — the genuine Link-layer troubleshooting tool for "is this interface actually negotiating the speed it should be."

**Practice:**

- [ ] Draw the four-layer stack from memory and name one real tool from this vault that operates at each layer
- [ ] Deliberately cause a Transport-layer failure (connect to a closed port) and an Internet-layer failure (route to a nonexistent subnet) and compare how differently each one manifests

---

## Self-Check Questions

> [!question]- 1. Name the four TCP/IP layers from top to bottom.
> Application, Transport, Internet, Link.

> [!question]- 2. What is a segment, a packet and a frame?
> The unit at the Transport (TCP header), Internet (IP header) and Link (Ethernet header) layers.

> [!question]- 3. Which addresses live in the Ethernet, IP and TCP headers?
> MAC addresses, IP addresses, port numbers (plus sequence numbers in TCP).

> [!question]- 4. Give two differences between TCP and UDP.
> TCP is connection-oriented with guaranteed, ordered delivery; UDP is connectionless with no delivery guarantee and less overhead.

> [!question]- 5. Why does DNS normally use UDP?
> Queries are small and quick; the application retries itself, so a handshake would only add delay (it falls back to TCP for large answers).

> [!question]- 6. What is the MTU, and what is the common Ethernet value?
> The largest packet an interface sends without fragmentation; 1500 bytes.

> [!question]- 7. Which ports do SSH, SMTP, DNS, HTTP, HTTPS and NTP use?
> 22/TCP, 25/TCP, 53/UDP+TCP, 80/TCP, 443/TCP, 123/UDP.

> [!question]- 8. Who may listen on port 80?
> Root or a process with `CAP_NET_BIND_SERVICE`, because ports below 1024 are privileged.

> [!question]- 9. `ping` works but the web app doesn't respond. Which layers are fine, and where do you look?
> Link and Internet layers work; check the Transport/Application layer: is the port listening (`ss -tlnp`), is it allowed by the firewall.

> [!question]- 10. Where are port names mapped to numbers?
> In `/etc/services`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Addresses and MTU | `ip addr` · `ip link show eth0` |
| Routes | `ip route` |
| Neighbours (ARP/NDP) | `ip neigh` |
| Listening sockets | `ss -tulpn` |
| Port name lookup | `grep -w 443 /etc/services` |
| Congestion control | `sysctl net.ipv4.tcp_congestion_control` |
| Interface errors and link speed | `ip -s link show eth0` · `ethtool eth0` |
| See the headers | `tcpdump -n -e -X -c 1 -i eth0` |

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[DHCP]], [[ICMP]], [[ping]], [[netstat & ss|netstat]], [[Packet Analysis]], [[Network Configuration]], [[Firewall]]
