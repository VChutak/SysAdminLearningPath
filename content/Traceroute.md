---
title: "Traceroute"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: easy
tags: [devops, linux, networking, troubleshooting, traceroute, mtr, ttl]
category: Linux Roadmap
verified: 2026-12-15
---

# Traceroute

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node
> [[ICMP]] already explained *why* a decrementing TTL causes routers to reply with "Time to live exceeded" — that single mechanism is the entire basis for traceroute. This note is the practical, day-to-day tool built on top of it: reading its output, understanding its quirks and lies, and the modern `mtr` tool that largely replaces it in real troubleshooting.

> [!abstract] What you will be able to do after this note
> - Explain how increasing **TTL** values reveal each hop
> - Read `traceroute` output, including `* * *` hops, and avoid the common misreadings
> - Choose **UDP**, **ICMP** (`-I`) or **TCP** (`-T -p 443`) probes to get past firewalls
> - Use **`mtr`** reports to tell a silent router from real packet loss, and **`tracepath`** to find MTU problems
> - Recognise ECMP, NAT and rate-limiting effects in a trace

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested directly |
> | **CompTIA Linux+ (XK0-006)** | **5.3** Networking issues. Topics: `traceroute`, `mtr`, `tracepath`, reading hop-by-hop latency and loss |
> | **LPIC-1 (v5.0)** | **109.3** Basic network troubleshooting. Topics: `traceroute`, `traceroute6`, `tracepath`, `tracepath6` |
> | **LFCS** | Networking: Monitor and troubleshoot networking |

---

## 1. The Core Idea (One Paragraph, Since ICMP Already Did the Work)

> [!model] Mental model: TTL makes each router reveal itself
> Every IP packet has a TTL that each router lowers by one; a router that brings it to zero drops the packet and sends back "time exceeded" from its own address. `traceroute` sends probes with TTL 1, 2, 3 … so each hop in turn announces itself. A `* * *` line only means that hop did not answer probes; if later hops answer, nothing is lost there.

```flow
dir: right
title: How traceroute finds the hops
TTL=1 | first router replies: time exceeded
->
TTL=2 | second router replies
->
TTL=3 | third router replies
->
TTL=n | the target answers itself
```

Traceroute sends a sequence of probes with a deliberately increasing TTL — 1, then 2, then 3, and so on. The probe with TTL=1 dies at the very first router, which replies "Time to live exceeded" (ICMP Type 11) and reveals its own address. The probe with TTL=2 dies at the second router, revealing *its* address. This repeats, one hop further each round, until a probe finally reaches the real destination — which responds differently (a real answer, or "port unreachable") because it didn't need to decrement TTL to zero; it just processed the packet. Every single line of traceroute output is a side effect of a packet deliberately being killed one hop earlier than the last one.

---

## 2. Reading Real Output

```bash
traceroute 8.8.8.8
```
```
traceroute to 8.8.8.8 (8.8.8.8), 30 hops max, 60 byte packets
 1  192.168.1.1 (192.168.1.1)  1.142 ms  0.998 ms  0.951 ms
 2  10.20.0.1 (10.20.0.1)  4.203 ms  4.011 ms  3.998 ms
 3  * * *
 4  203.0.113.45 (203.0.113.45)  14.552 ms  14.201 ms  13.998 ms
 5  8.8.8.8 (google-public-dns-a.google.com)  18.332 ms  17.904 ms  18.110 ms
```

| Column | Meaning |
| :--- | :--- |
| Hop number | The TTL value used for that round of probes |
| Hostname (IP) | Reverse-DNS name (if any) and IP address of the router/host that replied |
| Three timings | Three separate probes are sent per hop by default; each timing is that probe's individual round-trip time — they can legitimately differ if packets took different paths (see Section 4) |
| `* * *` | No reply at all for any of the three probes at that hop |

> [!warning] `* * *` does not mean "the path is broken there"
> This is the single most common traceroute misreading. A hop showing `* * *` very often means that specific router is configured to **not generate ICMP TTL-exceeded replies**, or that it deprioritizes/rate-limits ICMP generation internally, or that an intervening firewall is dropping the ICMP reply on its way back. In the example above, hop 3 is silent, but hop 4 still replies — the path was never actually broken at hop 3; that router just chooses not to speak. The only way to be sure the path itself is broken is if the destination (the final line) is also never reached and hops keep failing all the way out to the hop-count limit.

---

## 3. How a Probe Actually Decides "Failure" — UDP, ICMP, or TCP

Different traceroute implementations send different kinds of probes, and this matters because each behaves differently against real firewalls:

```bash
traceroute 8.8.8.8                     # Linux default: UDP to a high, unlikely-to-be-listening port
traceroute -I 8.8.8.8                  # force ICMP Echo probes instead (what Windows tracert always uses)
traceroute -T -p 443 8.8.8.8           # force TCP SYN probes to a specific port
```
- **UDP (the traditional Linux default)**: sends to an arbitrarily high port (usually 33434 and upward) that's almost certainly closed. The *expected* final response is "port unreachable" (ICMP Type 3), which is how traceroute recognizes the destination was actually reached rather than just another intermediate hop.
- **ICMP** (`-I`, and what Windows' `tracert` does by default): sends ICMP Echo Requests directly, same as [[ping]]. More likely to be allowed through firewalls that specifically permit ping but block arbitrary UDP.
- **TCP** (`-T -p <port>`, needs root, like `-I`): sends real TCP SYN packets to a specific, genuinely-open port (80, 443). This is frequently the *only* variant that gets past a strict firewall, because many firewalls are configured to drop arbitrary unsolicited UDP/ICMP while still permitting outbound TCP to common web ports.

> [!tip] Day-to-day takeaway
> If a plain `traceroute` dies with `* * *` all the way to the end but the service is clearly reachable in a browser, that's a strong sign a firewall is blocking the probe type (usually UDP), not that the network path is actually broken. Re-running with `-T -p 443` against a web server is one of the most useful single troubleshooting substitutions a sysadmin makes in practice.

**Practice:**

- [ ] Run a plain `traceroute` to a real external host and identify which hops (if any) show `* * *`
- [ ] Re-run the same trace with `-I` and then `-T -p 443` and compare which succeeds further

---

## 4. The Multi-Path Lie: Why Hops Can Look Inconsistent or Backtrack

Because each of the three probes per hop can legitimately take a **different physical path** through a load-balanced network (ECMP — Equal-Cost Multi-Path routing, extremely common on real ISP and datacenter backbones), traceroute output can show:

- Wildly different latency between the three timings on the same line (different physical links, different congestion)
- A later hop appearing to have *lower* latency than an earlier one (the earlier hop's reply took a slower return path)
- Asymmetric-looking topology changes, or an address appearing that seems to belong to a different provider than its neighbors

None of this means the tool is broken or lying about the forward path — it means the underlying network genuinely load-balances per-flow or per-packet, and classic traceroute (one single logical "path") is a simplification of what's actually a collection of possible paths. This is a real, well-known limitation, not a sandbox artifact or tool bug when you encounter it in the field.

---

> [!lab] Lab `trace-read`: Read a traceroute
> `lab setup` saves a traceroute to a slow shop in `/root/trace.txt`. In `/root/answers/trace.txt` write three lines: how many hops away the destination is, the first hop behind the slow link (latency jumps there and stays high), and whether the hop showing `* * *` is losing your traffic (`yes` or `no`).
>
> ```bash
> lab setup trace-read
> lab shell
> lab check trace-read
> ```
>
> - [ ] Lab `trace-read` passed

**Practice:**

- [ ] Trace the same destination twice a few seconds apart and look for any hop whose address changes — evidence of ECMP multi-pathing

## 5. `tracepath`: No Root, and It Shows the MTU

```bash
tracepath -n 8.8.8.8     # UDP probes, runs as a normal user, reports "pmtu" per hop
tracepath -6 example.com  # IPv6 (also available as tracepath6 on some systems)
```
`tracepath` (from `iputils`, installed on RHEL with the base system; `iputils-tracepath` on Ubuntu) needs no root and reports the **path MTU** where it shrinks, which makes it the quick check for VPN and tunnel MTU problems. It has fewer options than `traceroute` (no ICMP or TCP probes).

---

## 6. `mtr` — The Modern Day-to-Day Replacement

In practice, most sysadmins reach for `mtr` ("My Traceroute") over classic `traceroute` for anything beyond a quick one-off, because it combines traceroute's hop-by-hop path discovery with ping's continuous statistics, refreshed live:

```bash
mtr 8.8.8.8          # interactive, continuously-updating live view
mtr -rwc 10 8.8.8.8  # report mode: run 10 cycles, then print a static summary and exit (scriptable/loggable)
mtr -T -P 443 -rwc 10 example.com   # TCP SYN probes to port 443, when UDP/ICMP probes are filtered
```
```
                                  My traceroute  [v0.95]
Host                              Loss%   Snt   Last   Avg  Best  Wrst StDev
 1. 192.168.1.1                    0.0%    10    1.1   1.0   0.9   1.3   0.1
 2. 10.20.0.1                      0.0%    10    4.2   4.1   3.9   4.5   0.2
 3. ???                          100.0%    10    0.0   0.0   0.0   0.0   0.0
 4. 203.0.113.45                   0.0%    10   14.6  14.3  14.0  15.1   0.4
 5. google-public-dns-a.google.com 0.0%    10   18.3  18.1  17.9  18.6   0.2
```
The crucial advantage over a single `traceroute` run: **loss percentage per hop, sampled over many packets instead of just three.** A hop showing `100.0%` loss but with later hops showing `0%` loss (exactly like hop 3 and hop 4 here) is the single clearest real-world confirmation of Section 2's warning — that router simply doesn't answer ICMP, it isn't dropping actual traffic, because packets are visibly still getting past it to reach hop 4 and the destination with low loss. A hop showing sustained loss **and every hop after it also showing that same or higher loss** is a much stronger signal of a genuine problem at or before that point in the path.

**Practice:**

- [ ] Run `mtr -rwc 20 <host>` and practice distinguishing "this one hop doesn't reply but later hops do" from genuine sustained loss

---

## 7. What You Will Actually Use This For, Day to Day

- **"Is it our network or the ISP's?"** — Trace from an affected host toward the destination; if hops inside your own infrastructure (your gateway, your known internal routers) are clean and loss/latency only appears once the path leaves your network, that's evidence pointing at the upstream provider, not your own config.
- **Confirming a VPN or routing change actually took effect.** After changing a static route or bringing a VPN tunnel up/down (see [[IP Routing]]), a trace that visibly changes its early hops (or starts going through a tunnel interface) is a quick, concrete confirmation that traffic is actually taking the new path, rather than trusting the routing table alone.
- **Distinguishing "slow DNS" from "slow network path."** If a hostname takes a long time to resolve before the trace even starts, that's a DNS problem, not a network-path problem — worth tracing by IP directly (skipping the resolution) to isolate which one is actually responsible.
- **Explaining to a user/ticket "why is the remote site slow"** — showing a trace with sudden latency jumping at one specific hop (and staying elevated at every hop after it) is often the clearest evidence to escalate to a network team or ISP, rather than a vague "it's slow" report.
- **Firewall troubleshooting** — reaching for `-T -p 443` (Section 3) when default UDP/ICMP traces die early is a genuinely common real fix, not just textbook trivia.

**Practice:**

- [ ] Deliberately add or remove a static route (see [[IP Routing]]) and confirm the change is visible in a fresh trace's early hops

---

## 8. Advanced / Troubleshooting

- **`traceroute6` / `mtr -6`**: IPv6 tracing works identically in concept, but relies on ICMPv6 rather than ICMP — see [[IPv6 Basics]]'s warning that blocking ICMPv6 wholesale (unlike IPv4) breaks more than just diagnostics, since NDP itself depends on it.
- **Path MTU discovery overlap**: [[ping]] already covered using `ping -M do -s <size>` to find where a path's MTU drops; some traceroute implementations support a `--mtu` flag to report the discovered MTU at each hop directly, combining both techniques in one pass.
- **`traceroute -n` / `mtr -n`**: skip reverse-DNS lookups entirely — often dramatically faster, and removes a whole class of "is this hop slow, or is DNS resolution of its PTR record slow" confusion from the results.
- **Source-based routing artifacts**: on a multi-homed host with [[IP Routing|policy routing]] rules, a trace can appear to leave via an unexpected interface entirely — worth checking `ip rule` and `ip route get <dest>` directly rather than assuming traceroute itself is behaving incorrectly.
- **Traceroute across NAT boundaries**: hops inside someone else's NAT'd private network (home routers, carrier-grade NAT) may show private RFC 1918 addresses that are meaningless outside that specific network — a legitimate dead end in the readable hop list, not a sign of a broken trace.
- **ICMP rate limiting masking real problems**: many routers deliberately rate-limit how many TTL-exceeded replies they generate per second (to avoid becoming an ICMP-generation DoS vector themselves) — at high trace frequency or from automated monitoring tools running constant traces, this can produce false-looking intermittent loss at a hop that isn't actually dropping real traffic, only throttling how fast it replies to diagnostic probes specifically.

---

## Self-Check Questions

> [!question]- 1. What makes each router reveal itself to traceroute?
> Each probe's TTL expires at that hop, and the router returns ICMP Time Exceeded from its own address.

> [!question]- 2. How does traceroute know it reached the destination with UDP probes?
> The destination answers with ICMP Port Unreachable, because the high UDP port is closed.

> [!question]- 3. Hop 3 shows `* * *` but hops 4 and 5 answer. Is hop 3 broken?
> No; it just doesn't send (or rate-limits) Time Exceeded replies. Traffic passes it.

> [!question]- 4. Which probe type gets through strict firewalls most often, and how do you use it?
> TCP SYN to an open port: `traceroute -T -p 443 HOST` (as root).

> [!question]- 5. What does Windows `tracert` use?
> ICMP Echo probes (same as `traceroute -I`).

> [!question]- 6. What does `mtr` add over `traceroute`?
> Continuous probing with per-hop loss and latency statistics.

> [!question]- 7. When does loss at a hop indicate a real problem in `mtr`?
> When that hop and all following hops, including the destination, show the loss.

> [!question]- 8. Which trace tool works without root and shows the path MTU?
> `tracepath`.

> [!question]- 9. Why can the three timings on one line differ a lot?
> Each probe can take a different equal-cost path (ECMP) or meet different queueing.

> [!question]- 10. Why use `-n`?
> It skips reverse-DNS lookups, which makes the trace faster and removes DNS delays from the picture.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Classic trace (UDP) | `traceroute -n HOST` |
| ICMP / TCP probes (root) | `traceroute -I HOST` · `traceroute -T -p 443 HOST` |
| IPv6 | `traceroute -6 HOST` · `tracepath -6 HOST` · `mtr -6 HOST` |
| No root, with path MTU | `tracepath -n HOST` |
| Live statistics | `mtr HOST` |
| Report for a ticket | `mtr -rwc 20 -n HOST` |
| TCP mode in mtr | `mtr -T -P 443 -rwc 10 HOST` |
| Install | `dnf install traceroute mtr` · `apt install traceroute mtr-tiny` |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[ICMP]], [[ping]], [[Packet Analysis]], [[netstat & ss|netstat]], [[IP Routing]], [[IPv6 Basics]]
