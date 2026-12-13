---
title: "ICMP"
parent: "[[15 - Troubleshooting]]"
status: sub-node
aliases:
  - "ICMP (Internet Control Message Protocol)"
tags: [devops, linux, networking, icmp, ping, traceroute, firewall]
category: Linux Roadmap
---

# 🟠 ICMP (Internet Control Message Protocol)

**Parent:** [[15 - Troubleshooting]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> **ICMP** is not a protocol for carrying application data — no sysadmin "connects to a server over ICMP." It's the Internet layer's **error-reporting and diagnostic channel**: a router tells you a destination is unreachable, a packet's TTL expired, or simply answers "yes, I'm here" via `ping`. Understanding ICMP well means understanding two things at once: what `ping`/`traceroute` actually do on the wire, and why a security team blocking ICMP "for safety" is one of the most common and most overrated hardening decisions a sysadmin will have to push back on or explain.

---

## 1. `ping`: Echo Request / Echo Reply, Nothing More

```bash
ping -c 3 127.0.0.1
```
Tested: pinging localhost returned three replies with real round-trip times (`0.016`–`0.034 ms`), `ttl=64`, zero packet loss. Under the hood, `ping` sends an **ICMP Type 8 (Echo Request)** and is listening for an **ICMP Type 0 (Echo Reply)** — that's the entire protocol exchange. No ports, no connection state, no handshake — which is exactly why `ping` succeeding tells you nothing about whether an actual **application** (a web server, a database) on that host is reachable; it only proves the kernel's networking stack answered an ICMP echo.

> [!warning] "Ping works, so the network's fine" is a trap
> A host can answer `ping` while its web server, database, or SSH daemon is completely down — ICMP operates below any application. Conversely, a host can have its application fully working while `ping` is deliberately blocked (Section 5). Never use ping success/failure as the sole signal for "is the service up."

---

## 2. TTL and "Time to Live Exceeded": How `traceroute` Actually Works

Every IP packet carries a **TTL (Time To Live)** field — not a timer, but a **hop counter**. Each router that forwards the packet decrements it by 1; when a router decrements it to 0, that router **drops the packet** and sends back an **ICMP Type 11 (Time Exceeded)** message to the sender instead of silently discarding it.

```bash
ping -c 2 -t 1 8.8.8.8
```
Tested: sending pings with TTL deliberately capped at 1 produced `From 192.0.2.1 icmp_seq=1 Time to live exceeded` for both packets — the very first hop out from this sandbox decremented the TTL to 0 and sent back exactly that ICMP error, identifying itself (`192.0.2.1`) in the process.

This is the entire trick behind `traceroute`/`tracepath`/`mtr`: send a packet with **TTL=1**, note which router replies "Time Exceeded" and from what address, then **TTL=2**, then **TTL=3**, and so on — building up the path to a destination one hop at a time, purely from the ICMP error replies routers send back along the way. A traceroute showing `* * *` for a hop doesn't necessarily mean that hop is down — it commonly means that specific router is configured not to send Time Exceeded replies (see Section 5), while hops after it still respond fine.

```bash
traceroute 8.8.8.8      # classic tool, uses UDP probes by default on Linux (ICMP with -I)
mtr 8.8.8.8              # combines traceroute + continuous ping per hop, live-updating
tracepath 8.8.8.8        # no root required, no packet-loss column but shows MTU per hop
```

> [!note] Not independently tested here
> Neither `traceroute` nor `mtr` is installed in this sandbox (only `ping` is present) — the TTL-exceeded mechanism above was verified directly with `ping -t 1`, which exercises the exact same ICMP behavior these tools are built on. Install with `dnf install traceroute` / `apt install traceroute mtr-tiny` on a real host to use the full tools.

---

## 3. The Message Types That Actually Matter Day to Day

| ICMP Type | Name | What it tells you |
| :--- | :--- | :--- |
| 0 | Echo Reply | "I'm here" — the `ping` response |
| 8 | Echo Request | The `ping` request itself |
| 3 | Destination Unreachable | A sub-code further says *why*: port unreachable, host unreachable, network unreachable, or administratively prohibited (firewall) |
| 11 | Time Exceeded | TTL hit 0 — the basis for traceroute (Section 2) |
| 5 | Redirect | "Use a different gateway for this destination" — rare on modern networks, often disabled for security |

Tested directly in this sandbox: pinging an external address (`8.8.8.8`) through the environment's egress proxy returned `From 21.4.93.187 icmp_seq=1 Destination Port Unreachable` — a live **Type 3** message, sub-code "port unreachable," rather than a real Echo Reply. This is itself a perfect real-world example of why Type 3's sub-code matters: "destination unreachable" is not one error, it's a family of them, and the sub-code is what actually tells you whether the problem is a dead host, a closed port, a routing gap, or a firewall rule (Section 5).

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

## 5. Firewall Rules: `DROP` vs. `REJECT`, and Why It Matters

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
- With the **`REJECT`** rule instead, `ping` failed **immediately** with `From 127.0.0.1 icmp_seq=1 Destination Host Prohibited` and `ping: sendmsg: Operation not permitted` (exit code 1) — a real, distinct ICMP error (Type 3, code 10 — "Communication Administratively Prohibited") sent straight back.

> [!failure] This distinction is exactly what "stealth" firewall settings trade off
> `DROP` is sometimes chosen to make a host look like it doesn't exist at all ("stealthing" a port or host) — but it comes at a real operational cost: every legitimate client and monitoring tool now has to **wait out a full timeout** instead of getting an instant, actionable error, which is why DROP-everywhere policies make outages take longer to diagnose and legitimate automation slower, not just attackers.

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

## Hands-On Checklist
- [ ] Ping localhost and an external host, and explain in your own words why one might succeed and the other return a different result
- [ ] Deliberately cap TTL (`ping -t 1`) and observe the "Time to live exceeded" response from the first hop
- [ ] Install and run `traceroute`/`mtr` against a real external destination and map each hop's ICMP replies
- [ ] Toggle `net.ipv4.icmp_echo_ignore_all` and confirm even loopback ping stops responding
- [ ] Write an `iptables` `DROP` rule for ICMP and observe the silent timeout, then replace it with a `REJECT` rule and observe the immediate explicit error
- [ ] Use `sysctl -a | grep icmp` to inventory every ICMP-related tunable on a system you administer

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[Network Troubleshooting]], [[Firewall]], [[Using top & htop]], [[Analyzing Disk Performance]]
