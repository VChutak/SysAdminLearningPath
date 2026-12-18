---
title: "ping"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: easy
aliases:
  - "Ping"
tags: [devops, linux, networking, ping, troubleshooting, latency, mtu]
category: Linux Roadmap
verified: 2026-12-15
---

# ping

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node
> [[ICMP]] covers *why* `ping` works (Echo Request/Reply, TTL, the sysctls and firewall rules that affect it). This note is about `ping` as a day-to-day **tool**: the flags worth actually knowing, how to read its output correctly, and the specific ways people misuse or misread it in real troubleshooting.

> [!abstract] What you will be able to do after this note
> - Read `ping` output, especially **`mdev`** and loss, and draw the right conclusion
> - Use the flags that matter: `-c`, `-i`, `-W`, `-w`, `-s`, `-M do`, `-D`, `-q`, `-O`, `-4`/`-6`
> - Find a path's real **MTU** with `-M do -s` and the 28-byte header math
> - Tell "no route", "no ARP answer", "filtered" and "silently dropped" apart from the messages
> - Know when `ping` can't tell you anything (ICMP filtered, application down, no `NET_RAW`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested directly; the standard check after configuring addresses, routes and firewalld |
> | **CompTIA Linux+ (XK0-006)** | **5.3** Networking issues. Topics: `ping` options, latency and loss, MTU testing |
> | **LPIC-1 (v5.0)** | **109.3** Basic network troubleshooting. Topics: `ping`, `ping6` (`ping -6`) |
> | **LFCS** | Networking: Monitor and troubleshoot networking |

---

## 1. Reading the Output Correctly

> [!model] Mental model: one round trip of a tiny question
> `ping` sends an ICMP echo request and times the reply. It proves the host's IP stack answers and measures round-trip latency and loss along the path, nothing more: a server can answer ping while its web service is down, and a healthy server can ignore ping because a firewall drops ICMP. Read it as evidence about the path, not about the application.

```bash
ping -c 5 127.0.0.1
```
```
64 bytes from 127.0.0.1: icmp_seq=1 ttl=64 time=0.016 ms
...
--- 127.0.0.1 ping statistics ---
5 packets transmitted, 5 received, 0% packet loss, time 813ms
rtt min/avg/max/mdev = 0.030/0.044/0.057/0.008 ms
```
Tested directly. The summary line's four RTT numbers are each telling you something different, and conflating them is the most common misread of `ping` output:

| Value | What it actually tells you |
| :--- | :--- |
| `min` | Best-case latency — the network at its most favorable moment during the test |
| `avg` | Typical latency — usually the number people actually care about |
| `max` | Worst-case latency seen — a single spike can be a fluke (a GC pause, a momentary queue) or a real problem, `min`/`avg` alone won't tell you which |
| `mdev` | Mean deviation — how **consistent** the latency is. A low `mdev` with a high `avg` is a slow-but-stable link; a low `avg` with a high `mdev` is a link that's usually fine but occasionally spikes — a classic symptom of congestion or a flaky physical link, and a far more useful signal for troubleshooting than `avg` alone |

> [!warning] High `mdev` is often the real finding, not `avg`
> A link averaging 20ms with `mdev` of 1ms is healthy. A link averaging 20ms with `mdev` of 80ms is not — that average is hiding wild swings between near-instant and multi-hundred-millisecond replies, which is exactly the kind of intermittent problem users complain about ("it's fine, then it's slow, then it's fine again") while a single average-latency check looks unremarkable.

**Practice:**

- [ ] Run a 20+ packet ping against a real remote host and interpret `min`/`avg`/`max`/`mdev` together, not just `avg`

---

## 2. Flags Worth Actually Knowing

```bash
ping -D -c 2 127.0.0.1
```
Tested: `-D` prefixes every reply with a Unix epoch timestamp (`[1796649657.354326] 64 bytes from...`) — the right flag when you need to correlate ping replies against timestamped log entries from somewhere else, rather than eyeballing wall-clock time.

```bash
ping -q -c 3 127.0.0.1
```
Tested: `-q` (quiet) suppresses every per-packet line and prints **only** the final summary statistics — the right flag for scripting ("just tell me the packet loss percentage," not a wall of per-reply text).

| Flag | Tested behavior | When to reach for it |
| :--- | :--- | :--- |
| `-c <n>` | Stop after `n` replies (vs. running forever until Ctrl-C) | Always, in scripts or anything non-interactive |
| `-i <seconds>` | Interval between packets — tested at `0.1s`, completed 3 packets in 203ms instead of the default ~2s | Faster sampling when you need more data points quickly |
| `-W <seconds>` | How long to wait for a reply before considering it lost | Shortening this on a flaky link gives faster (if less certain) loss detection |
| `-s <bytes>` | Payload size — tested at 1500 bytes | Testing larger packet sizes, see Section 3 |
| `-M do\|dont\|want` | Path MTU Discovery mode — `do` sets the Don't Fragment bit | Deliberately testing MTU limits, see Section 3 |
| `-f` | Flood ping — fire as fast as replies come back (root only) | Rarely appropriate outside a deliberate, authorized load test — see the warning below |

> [!failure] `-f` (flood ping) is not a casual troubleshooting flag
> Tested here only against `127.0.0.1` specifically to avoid sending unsolicited traffic anywhere else: `ping -f -c 50 127.0.0.1` completed instantly with 0% loss, since loopback never drops packets. On a real remote target, flood ping is effectively a crude denial-of-service tool and can get you into real trouble on a network you don't fully control — never run it against a host or network you don't have explicit authorization to load-test.

**Practice:**

- [ ] Use `-D` to timestamp replies and manually correlate one against a log entry from another tool

---

## 3. Using `ping` to Diagnose MTU Problems

This is `ping`'s most underused practical superpower: finding the real, working MTU of a path.

```bash
ping -c 2 -s 2000 -M do 8.8.8.8
```
Tested on a lab host's network interface: the result was `ping: local error: message too long, mtu=1400` — not even a round trip attempted, because the kernel itself refused to send a 2000-byte packet with the Don't Fragment bit set once it checked the local interface's MTU.

```bash
ip link show eth0 | grep mtu
```
Confirmed: that host's `eth0` interface has an MTU of **1400**, not the "standard" 1500 — a realistic value for a host sitting behind a VPN, overlay network, or cloud provider's virtual network, all of which commonly shave bytes off the standard Ethernet MTU for their own encapsulation overhead.

```bash
# binary-search the real path MTU to a destination
ping -c 1 -s 1472 -M do <destination>    # 1472 + 28 bytes of ICMP/IP header = 1500 total
ping -c 1 -s 1372 -M do <destination>    # try smaller if 1472 fails
```
> [!note] The size math
> `ping -s` sets the **payload** size only. The actual packet on the wire is `payload + 8` (ICMP header) `+ 20` (IPv4 header) bytes. So to test for a 1500-byte MTU ceiling, use `-s 1472` (1472 + 8 + 20 = 1500), not `-s 1500`.

This directly explains the "small requests work, large transfers mysteriously hang" bug covered in [[ICMP]] Section 7 — if a firewall somewhere in the path blocks the ICMP "Fragmentation Needed" message that Path MTU Discovery relies on, a server never finds out it needs to send smaller packets, and `-M do` pings are often the fastest way to prove the MTU ceiling exists before chasing it as an application bug.

**Practice:**

- [ ] Find your own machine's interface MTU with `ip link show`, then use `ping -s <size> -M do` to prove it

---

## 4. Loss, Timeouts, and the Difference Between Them

```bash
ping -c 3 -W 1 192.0.2.250    # an unused address in the local test-net range, nothing listening
```
Tested against a deliberately unreachable test address: the command produced **no output at all** and simply ran past its timeout silently — worth knowing in advance, since the natural assumption is that an unreachable host at least prints "Request timeout" per packet the way some other platforms' ping does. On Linux, if nothing responds (no Destination Unreachable, nothing) and the destination is actually unroutable or silently filtered, you can get total silence until the whole command's own deadline is up — don't mistake "no output yet" for "still waiting on the network," it may already be a dead end. Add **`-O`** to print `no answer yet for icmp_seq=N` for each missing reply, and use **`-w SECONDS`** (a deadline for the whole run) rather than `-W` (the wait per reply) when a script must finish in fixed time.

| Symptom | Likely meaning |
| :--- | :--- |
| `ping: connect: Network is unreachable` or `No route to host` (printed by `ping` itself, before sending) | **Your own** routing table has no usable route: check `ip route` and the default gateway |
| `From <your own IP> ... Destination Host Unreachable` | The target (or your gateway) is on your local network but **didn't answer ARP**: it's down, unplugged, or the address is wrong |
| `From <a router's IP> ... Destination Host Unreachable` | That router couldn't deliver to the host on its own network |
| `Destination Port/Net Unreachable` | An ICMP Type 3 error came back from somewhere in the path — see [[ICMP]] Section 3 for sub-codes | 
| Total silence until timeout, no error at all | Either the target is genuinely down with nothing in the path willing to say so, or something is silently dropping the ICMP (a `DROP` firewall rule rather than `REJECT` — see [[ICMP]] Section 5) |
| Some replies, some losses, no pattern | Real packet loss somewhere in the path — worth a longer-running `ping -i 0.2` sample to get a stable loss percentage rather than judging from 3–4 packets |

---

> [!lab] Lab `ping-read`: Read ping output
> `lab setup` saves a ping to a slow API in `/root/ping.txt` (different every time). In `/root/answers/ping.txt` write three lines: the packet loss as a number, the average round-trip time as printed, and the `icmp_seq` numbers that got no reply, separated by spaces.
>
> ```bash
> lab setup ping-read
> lab shell
> lab check ping-read
> ```
>
> - [ ] Lab `ping-read` passed

**Practice:**

- [ ] Deliberately ping an address with nothing listening and observe exactly what Linux does (or doesn't) print before timeout

## 5. What You Will Stumble Upon at Work

- **"The network is slow" tickets with no other detail.** A sustained `ping -i 0.2 -c 50 <host>` and a look at `mdev`, not just `avg`, is a fast first triage step before escalating — distinguishes "consistently slow" from "occasionally spiking," which point to very different root causes.
- **A VPN or cloud instance where large file transfers hang but SSH feels fine.** Exactly the MTU scenario in Section 3 — test with `-M do` and a shrinking `-s` before assuming it's an application bug.
- **Confusing `ping` loss with real application-level packet loss.** `ping` loss tells you about ICMP specifically; a path that silently deprioritizes ICMP (common — routers often rate-limit or deprioritize ICMP compared to "real" traffic) can show ping loss on an otherwise perfectly healthy TCP path. Don't treat `ping` loss numbers as a direct proxy for application traffic loss without corroborating with something like `mtr` or an actual application-level check.
- **A one-off high `max` RTT value causing alarm.** A single outlier in an otherwise tight `min`/`avg`/`mdev` spread is usually noise (a momentary scheduling hiccup); it's the **pattern across a longer run**, not any single packet, that's diagnostically meaningful.
- **Someone running `ping -f` "just to test" against a production host or a host they don't own.** Explain the denial-of-service risk from Section 2 before it becomes an incident of its own.

---

## 6. Advanced / Troubleshooting

- **`ping` vs. `hping3`**: `hping3` can craft TCP/UDP probes, not just ICMP — useful when ICMP itself is filtered somewhere in the path but you still need to test reachability to a specific port.
- **`ping6` / `ping -6`**: IPv6 ping relies on ICMPv6, which (unlike ICMPv4) is not safely optional to block — see [[ICMP]] Section 7's note on Neighbor Discovery Protocol depending on it.
- **Interpreting `ipg`/`ewma` in flood-ping output**: tested here (`ipg/ewma 0.004/0.001 ms`) — `ipg` is the actual inter-packet gap achieved, `ewma` is an exponentially weighted moving average of RTT, both specific to `-f` flood mode and rarely needed outside dedicated load-testing.
- **Who may ping, and `ping` in containers**: `ping` needs either a raw socket (root, or the `cap_net_raw` file capability on the binary) or an unprivileged **ICMP datagram socket**, which the kernel allows for the groups in `net.ipv4.ping_group_range` (`sysctl net.ipv4.ping_group_range`; `1 0` means nobody). Current RHEL, Ubuntu and container runtimes open that range, so ping usually works as a normal user. In a hardened container that drops `NET_RAW` *and* has a closed range, ping fails with a permissions error that has nothing to do with network reachability: test with `curl` or `nc` instead.

**Practice:**

- [ ] Compare `ping` loss against an actual application-level check (e.g., `curl` timing) on the same host, and reason about why they might disagree

---

## Self-Check Questions

> [!question]- 1. Why should scripts always use `-c`?
> Without it, Linux `ping` runs forever until interrupted.

> [!question]- 2. What does a high `mdev` with a normal `avg` mean?
> Latency is inconsistent: usually fine with spikes, typical of congestion or a flaky link.

> [!question]- 3. Which payload size tests a 1500-byte MTU, and why?
> `-s 1472`: 1472 + 8 (ICMP header) + 20 (IPv4 header) = 1500.

> [!question]- 4. What does `-M do` do?
> Sets the Don't Fragment bit, so oversized packets fail instead of being fragmented.

> [!question]- 5. `ping` prints `Network is unreachable` immediately. Where is the problem?
> In your own routing table: there's no route (often no default gateway).

> [!question]- 6. `From 192.0.2.2 ... Destination Host Unreachable`, where 192.0.2.2 is your own address. What happened?
> ARP for the target on the local network got no answer: the host is down or the address is wrong.

> [!question]- 7. What is the difference between `-W` and `-w`?
> `-W` is how long to wait for each reply; `-w` is a deadline for the whole command.

> [!question]- 8. Ping to a host fails but `curl https://host` works. Is the network broken?
> No; ICMP is probably filtered. Test the real service, not ICMP.

> [!question]- 9. Why is `ping -f` dangerous?
> It floods the target as fast as possible and can act as a denial of service; root only, and only with authorization.

> [!question]- 10. How can a normal user ping without a setuid binary?
> Through unprivileged ICMP sockets allowed by `net.ipv4.ping_group_range`, or the `cap_net_raw` capability on `ping`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| N pings, then stop | `ping -c 5 HOST` |
| Fast sampling | `ping -i 0.2 -c 50 HOST` |
| Summary only | `ping -q -c 20 HOST` |
| Fixed total time | `ping -w 10 HOST` |
| Report missing replies | `ping -O HOST` |
| Timestamps | `ping -D HOST` |
| MTU test (1500) | `ping -c 2 -M do -s 1472 HOST` |
| IPv4 / IPv6 | `ping -4 HOST` · `ping -6 HOST` |
| Interface MTU | `ip link show eth0` |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[ICMP]], [[Network Troubleshooting]], [[netstat & ss|netstat]], [[Firewall]]
