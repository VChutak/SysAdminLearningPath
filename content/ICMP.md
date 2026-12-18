---
title: "ICMP"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "ICMP (Internet Control Message Protocol)"
tags: [devops, linux, networking, icmp, ping, traceroute, firewall]
category: Linux Roadmap
verified: 2026-12-15
---

# ICMP (Internet Control Message Protocol)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node
> **ICMP** is not a protocol for carrying application data — no sysadmin "connects to a server over ICMP." It's the Internet layer's **error-reporting and diagnostic channel**: a router tells you a destination is unreachable, a packet's TTL expired, or simply answers "yes, I'm here" via `ping`. Understanding ICMP well means understanding two things at once: what `ping`/`traceroute` actually do on the wire, and why a security team blocking ICMP "for safety" is one of the most common and most overrated hardening decisions a sysadmin will have to push back on or explain.

> [!abstract] What you will be able to do after this note
> - Explain what ICMP is for, and why it carries no application data
> - Name the ICMP types you meet daily (0, 3, 5, 8, 11) and read a Destination Unreachable sub-code
> - Explain how **TTL** and *Time Exceeded* make `traceroute` work
> - Tune ICMP behaviour with `sysctl`, and compare firewall **DROP** and **REJECT** for ICMP
> - Argue why blocking all ICMP (and especially ICMPv6) breaks Path MTU Discovery and IPv6

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested directly; `ping` is the first check after configuring networking and firewalld |
> | **CompTIA Linux+ (XK0-006)** | **5.3** Networking issues. Topics: ICMP message types, `ping`, TTL and traceroute, ICMP and firewalls |
> | **LPIC-1 (v5.0)** | **109.1** Fundamentals of internet protocols; **109.3** Basic network troubleshooting. Topics: ICMP, `ping`, `ping6`, `traceroute`, `tracepath` |
> | **LFCS** | Networking: Monitor and troubleshoot networking |

---

## 1. `ping`: Echo Request / Echo Reply, Nothing More

> [!model] Mental model: the network's error reports
> ICMP carries no application data; it is how routers and hosts report on IP itself: "echo reply" (I am here), "destination unreachable" (no route, port closed, needs fragmentation), "time exceeded" (TTL ran out). `ping` and `traceroute` are built on these messages, and Path MTU Discovery depends on them, which is why blocking all ICMP breaks things in subtle ways.

```bash
ping -c 3 127.0.0.1
```
Tested: pinging localhost returned three replies with real round-trip times (`0.016`–`0.034 ms`), `ttl=64`, zero packet loss. Under the hood, `ping` sends an **ICMP Type 8 (Echo Request)** and is listening for an **ICMP Type 0 (Echo Reply)** — that's the entire protocol exchange. No ports, no connection state, no handshake — which is exactly why `ping` succeeding tells you nothing about whether an actual **application** (a web server, a database) on that host is reachable; it only proves the kernel's networking stack answered an ICMP echo.

> [!warning] "Ping works, so the network's fine" is a trap
> A host can answer `ping` while its web server, database, or SSH daemon is completely down — ICMP operates below any application. Conversely, a host can have its application fully working while `ping` is deliberately blocked (Section 5). Never use ping success/failure as the sole signal for "is the service up."

**Practice:**

- [ ] Ping localhost and an external host, and explain in your own words why one might succeed and the other return a different result

---

## 2. TTL and "Time to Live Exceeded": How `traceroute` Actually Works

Every IP packet carries a **TTL (Time To Live)** field — not a timer, but a **hop counter**. Each router that forwards the packet decrements it by 1; when a router decrements it to 0, that router **drops the packet** and sends back an **ICMP Type 11 (Time Exceeded)** message to the sender instead of silently discarding it.

```bash
ping -c 2 -t 1 8.8.8.8
```
Tested: sending pings with TTL deliberately capped at 1 produced `From 192.0.2.1 icmp_seq=1 Time to live exceeded` for both packets — the very first hop (the gateway) decremented the TTL to 0 and sent back exactly that ICMP error, identifying itself (`192.0.2.1`) in the process.

This is the entire trick behind `traceroute`/`tracepath`/`mtr`: send a packet with **TTL=1**, note which router replies "Time Exceeded" and from what address, then **TTL=2**, then **TTL=3**, and so on — building up the path to a destination one hop at a time, purely from the ICMP error replies routers send back along the way. A traceroute showing `* * *` for a hop doesn't necessarily mean that hop is down — it commonly means that specific router is configured not to send Time Exceeded replies (see Section 5), while hops after it still respond fine.

```bash
traceroute 8.8.8.8      # classic tool, uses UDP probes by default on Linux (ICMP with -I)
mtr 8.8.8.8              # combines traceroute + continuous ping per hop, live-updating
tracepath 8.8.8.8        # no root required, no packet-loss column but shows MTU per hop
```

> [!note] Installing the tools
> Minimal installs often have only `ping`. Install the others with `dnf install traceroute mtr` (RHEL; `tracepath` comes with `iputils`) or `apt install traceroute mtr-tiny iputils-tracepath` (Ubuntu). The TTL mechanism they use is the one shown above with `ping -t 1`. See [[Traceroute]] for the details.

**Practice:**

- [ ] Deliberately cap TTL (`ping -t 1`) and observe the "Time to live exceeded" response from the first hop
- [ ] Install and run `traceroute`/`mtr` against a real external destination and map each hop's ICMP replies

---

## 3. The Message Types That Actually Matter Day to Day

| ICMP Type | Name | What it tells you |
| :--- | :--- | :--- |
| 0 | Echo Reply | "I'm here" — the `ping` response |
| 8 | Echo Request | The `ping` request itself |
| 3 | Destination Unreachable | A sub-code further says *why*: port unreachable, host unreachable, network unreachable, or administratively prohibited (firewall) |
| 11 | Time Exceeded | TTL hit 0 — the basis for traceroute (Section 2) |
| 5 | Redirect | "Use a different gateway for this destination" — rare on modern networks, often disabled for security |

Tested on a network whose egress filter rejects outbound ICMP: pinging `8.8.8.8` returned `From 21.4.93.187 icmp_seq=1 Destination Port Unreachable` — a live **Type 3** message from a filtering device, rather than a real Echo Reply. This is itself a perfect real-world example of why Type 3's sub-code matters: "destination unreachable" is not one error, it's a family of them, and the sub-code is what actually tells you whether the problem is a dead host, a closed port, a routing gap, or a firewall rule (Section 5).

---

## 4. ICMP Behavior Is Tunable via `sysctl`

```bash
sysctl -a 2>/dev/null | grep -i icmp
```
Tested; the relevant knobs on this host:

| sysctl | Tested value | Effect |
| :--- | :--- | :--- |
| `net.ipv4.icmp_echo_ignore_all` | `0` | `1` makes the kernel silently drop **all** incoming ping requests, host-wide |
| `net.ipv4.icmp_echo_ignore_broadcasts` | `1` | Prevents responding to broadcast pings — this is the fix for the old "Smurf attack" amplification technique, on by default for good reason |
| `net.ipv4.icmp_ratelimit` | `1000` | Milliseconds between ICMP error messages the kernel is willing to send — throttles the kernel's own outgoing error replies |
| `net.ipv4.icmp_msgs_per_sec` | `1000` | A second, complementary rate limit (packets per second rather than ms-interval) |

```bash
sysctl -w net.ipv4.icmp_echo_ignore_all=1
ping -c 2 127.0.0.1    # times out — no reply, not even to yourself
sysctl -w net.ipv4.icmp_echo_ignore_all=0
ping -c 1 127.0.0.1    # immediately works again
```
Tested exactly this sequence: with the sysctl set to `1`, even a loopback ping to `127.0.0.1` **timed out completely** (exit code 124, no reply at all) — proving this setting operates at the kernel level, before any firewall or routing is even consulted. Setting it back to `0` restored normal ping instantly.

---

> [!lab] Lab `icmp-ignore`: Make this host ignore ping
> Make the kernel ignore every echo request, loopback included, and keep it that way after a reboot (a file in `/etc/sysctl.d/`). Then write in `/root/answers/icmp.txt`, one per line, the ICMP type numbers of an echo request, an echo reply and a time exceeded message.
>
> ```bash
> lab setup icmp-ignore
> lab shell
> lab check icmp-ignore
> ```
>
> - [ ] Lab `icmp-ignore` passed

**Practice:**

- [ ] Toggle `net.ipv4.icmp_echo_ignore_all` and confirm even loopback ping stops responding
- [ ] Use `sysctl -a | grep icmp` to inventory every ICMP-related tunable on a system you administer

## 5. Firewall Rules: `DROP` vs. `REJECT`, and Why It Matters

The examples use `iptables` for brevity. On RHEL 9/10 the firewall is nftables (managed by firewalld); the nftables equivalent is shown after the results.

```bash
# DROP: silent — the sender gets nothing, has to wait for its own timeout
iptables -A OUTPUT -p icmp --icmp-type echo-request -d 127.0.0.1 -j DROP
ping -c 2 127.0.0.1    # hangs until ping's own timeout

# REJECT: the firewall itself sends back an explicit ICMP error
iptables -A OUTPUT -p icmp --icmp-type echo-request -d 127.0.0.1 -j REJECT --reject-with icmp-host-prohibited
ping -c 1 127.0.0.1    # fails immediately with an explicit error
```
Both tested back to back on the same host:
- With the **`DROP`** rule in place, `ping` simply hung with no output at all until it hit its own timeout (exit code 124) — the classic "network just silently eats it" symptom.
- With the **`REJECT`** rule instead, `ping` failed **immediately** with `From 127.0.0.1 icmp_seq=1 Destination Host Prohibited` and `ping: sendmsg: Operation not permitted` (exit code 1) — a real, distinct ICMP error (Type 3, code 10 — "Host Administratively Prohibited") sent straight back. `--reject-with icmp-admin-prohibited` sends code 13 ("Communication Administratively Prohibited"), which `ping` prints as `Packet filtered`.

The same test with **nftables** (tested; remove the lab table afterwards):
```bash
nft add table inet lab
nft add chain inet lab out '{ type filter hook output priority 0; }'
nft add rule inet lab out ip daddr 127.0.0.1 icmp type echo-request reject with icmp admin-prohibited
ping -c1 127.0.0.1         # From 127.0.0.1 icmp_seq=1 Packet filtered  (immediate failure)
nft flush chain inet lab out
nft add rule inet lab out ip daddr 127.0.0.1 icmp type echo-request drop
ping -c1 -W2 127.0.0.1     # no output, 100% packet loss after the timeout
nft delete table inet lab
```
With **firewalld** you don't write rules by hand: `firewall-cmd --add-icmp-block=echo-request` blocks incoming pings in the zone (rejected, not dropped), and `firewall-cmd --get-icmptypes` lists the names it knows. See [[Firewall]].

> [!failure] This distinction is exactly what "stealth" firewall settings trade off
> `DROP` is sometimes chosen to make a host look like it doesn't exist at all ("stealthing" a port or host) — but it comes at a real operational cost: every legitimate client and monitoring tool now has to **wait out a full timeout** instead of getting an instant, actionable error, which is why DROP-everywhere policies make outages take longer to diagnose and legitimate automation slower, not just attackers.

**Practice:**

- [ ] Write a `DROP` rule for ICMP (nftables or iptables) and observe the silent timeout, then replace it with a `REJECT` rule and observe the immediate explicit error

---

## 6. What You Will Stumble Upon at Work

- **"Ping works but the app doesn't."** Expected and explained by Section 1 — ICMP success says nothing about the application layer. Check the actual service port (`curl`, `nc -zv host port`) instead.
- **A security scan or compliance checklist item says "block ICMP."** Push back with the specifics: blindly blocking **all** ICMP also breaks Path MTU Discovery (which relies on ICMP "Fragmentation Needed" messages), making large packets silently vanish instead of being fragmented — a notoriously hard bug to diagnose ("works for small requests, hangs on big ones"). The actual security-relevant recommendation is almost always "rate-limit and don't respond to broadcast pings" (already the Linux default, Section 4), not "drop everything."
- **A traceroute showing `* * *` partway through, then resuming.** Normal — a transit router configured not to send Time Exceeded replies, not necessarily a routing problem, as long as the hops after it keep responding and the destination is eventually reached.
- **A host unreachable from one network but reachable from another.** Compare the specific ICMP Type 3 sub-code if you can see one (host unreachable vs. network unreachable vs. administratively prohibited) — each points to a different place to look (local routing table, upstream routing, or a specific firewall rule).
- **Containers or pods that can't ping each other by default.** Many container network policies (Kubernetes `NetworkPolicy`, Docker's default bridge rules) only explicitly open TCP/UDP ports and leave ICMP unaddressed — check whether ICMP is allowed separately before assuming the policy itself is broken.

---

## 7. Advanced / Troubleshooting

- **Path MTU Discovery (PMTUD)**: relies entirely on ICMP Type 3, code 4 ("Fragmentation Needed and DF set"). If a firewall between two hosts drops **all** ICMP, large packets sent with the "Don't Fragment" bit silently vanish instead of triggering a size-down — the textbook "SSH works, HTTP small pages work, but large file transfers or TLS handshakes hang" bug. Often discovered via VPNs/tunnels, where the effective MTU is smaller than it "should" be.
- **ICMPv6 is not optional like ICMPv4.** IPv6 relies on ICMPv6 for core functions IPv4 handles elsewhere — Neighbor Discovery Protocol (replacing ARP) and router advertisement both ride on ICMPv6. Blocking ICMPv6 wholesale, a mistake sometimes copy-pasted from IPv4 firewall habits, can break basic IPv6 connectivity entirely, not just diagnostics.
- **`nf_conntrack_icmp_timeout`**: this host's conntrack tracks ICMP "connections" too (30-second default, confirmed via `sysctl`), which matters when debugging stateful firewall behavior for ICMP specifically, not just TCP/UDP.
- **Asymmetric ICMP blocking**: a surprisingly common real-world bug is a firewall that allows **outbound** ping but blocks the **inbound** Echo Reply (or vice versa) at a different point in the path — always check both directions, and remember a `DROP` vs `REJECT` choice can differ per-direction too.

---

## Self-Check Questions

> [!question]- 1. Which ICMP types does `ping` use?
> Type 8 Echo Request and Type 0 Echo Reply.

> [!question]- 2. Why doesn't a successful `ping` prove a web service is up?
> ICMP is answered by the kernel; it says nothing about whether the application port answers.

> [!question]- 3. What does TTL count, and what happens when it reaches 0?
> Router hops; the router drops the packet and returns ICMP Type 11 Time Exceeded.

> [!question]- 4. How does `traceroute` discover each hop?
> It sends probes with TTL 1, 2, 3, ... and records which router returns Time Exceeded for each.

> [!question]- 5. What does `* * *` on one traceroute hop usually mean?
> That router doesn't send Time Exceeded replies (or rate-limits them); it's not a failure if later hops answer.

> [!question]- 6. What is the practical difference between DROP and REJECT?
> DROP is silent and the sender waits for a timeout; REJECT returns an immediate ICMP error.

> [!question]- 7. Which sysctl makes a host ignore all pings?
> `net.ipv4.icmp_echo_ignore_all=1`.

> [!question]- 8. Why does blocking all ICMP break large transfers?
> Path MTU Discovery needs ICMP Type 3 code 4 (Fragmentation Needed); without it, oversized packets silently disappear.

> [!question]- 9. Why must ICMPv6 never be blocked wholesale?
> IPv6 Neighbor Discovery and Router Advertisements run over ICMPv6; blocking it breaks basic connectivity.

> [!question]- 10. What does ICMP Type 3 tell you, and why do the codes matter?
> Destination Unreachable; the code tells you whether it's the network, host, port or a firewall (administratively prohibited).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Ping N times | `ping -c 3 HOST` |
| Ping with TTL 1 | `ping -c 2 -t 1 HOST` |
| Trace the path | `traceroute HOST` · `traceroute -I HOST` (ICMP) · `tracepath HOST` · `mtr HOST` |
| Ignore all pings | `sysctl -w net.ipv4.icmp_echo_ignore_all=1` |
| List ICMP tunables | `sysctl -a \| grep icmp` |
| Block pings with firewalld | `firewall-cmd --add-icmp-block=echo-request` |
| Reject with nftables | `nft add rule inet T C icmp type echo-request reject with icmp admin-prohibited` |
| Watch ICMP | `tcpdump -n -i eth0 icmp` |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[ping]], [[Traceroute]], [[Packet Analysis]], [[Network Troubleshooting]], [[Firewall]], [[Firewall & Packet Filtering]], [[TCP/IP Stack]]
