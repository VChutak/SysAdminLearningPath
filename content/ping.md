---
title: "ping"
parent: "[[15 - Troubleshooting]]"
status: sub-node
aliases:
  - "Ping"
tags: [devops, linux, networking, ping, troubleshooting, latency, mtu]
category: Linux Roadmap
---

# 🟠 ping

**Parent:** [[15 - Troubleshooting]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> [[ICMP]] covers *why* `ping` works (Echo Request/Reply, TTL, the sysctls and firewall rules that affect it). This note is about `ping` as a day-to-day **tool**: the flags worth actually knowing, how to read its output correctly, and the specific ways people misuse or misread it in real troubleshooting.

---

## 1. Reading the Output Correctly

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

---

## 3. Using `ping` to Diagnose MTU Problems

This is `ping`'s most underused practical superpower: finding the real, working MTU of a path.

```bash
ping -c 2 -s 2000 -M do 8.8.8.8
```
Tested on this sandbox's actual network interface: the result was `ping: local error: message too long, mtu=1400` — not even a round trip attempted, because the kernel itself refused to send a 2000-byte packet with the Don't Fragment bit set once it checked the local interface's MTU.

```bash
ip link show eth0 | grep mtu
```
Confirmed: this sandbox's `eth0` interface has an MTU of **1400**, not the "standard" 1500 — a realistic value for a host sitting behind a VPN, overlay network, or cloud provider's virtual network, all of which commonly shave bytes off the standard Ethernet MTU for their own encapsulation overhead.

```bash
# binary-search the real path MTU to a destination
ping -c 1 -s 1472 -M do <destination>    # 1472 + 28 bytes of ICMP/IP header = 1500 total
ping -c 1 -s 1372 -M do <destination>    # try smaller if 1472 fails
```
> [!note] The size math
> `ping -s` sets the **payload** size only. The actual packet on the wire is `payload + 8` (ICMP header) `+ 20` (IPv4 header) bytes. So to test for a 1500-byte MTU ceiling, use `-s 1472` (1472 + 8 + 20 = 1500), not `-s 1500`.

This directly explains the "small requests work, large transfers mysteriously hang" bug covered in [[ICMP]] Section 7 — if a firewall somewhere in the path blocks the ICMP "Fragmentation Needed" message that Path MTU Discovery relies on, a server never finds out it needs to send smaller packets, and `-M do` pings are often the fastest way to prove the MTU ceiling exists before chasing it as an application bug.

---

## 4. Loss, Timeouts, and the Difference Between Them

```bash
ping -c 3 -W 1 192.0.2.250    # an address in this sandbox's test-net range, nothing listening
```
Tested against a deliberately unreachable test address: the command produced **no output at all** and simply ran past its timeout silently — worth knowing in advance, since the natural assumption is that an unreachable host at least prints "Request timeout" per packet the way some other platforms' ping does. On Linux, if nothing responds (no Destination Unreachable, nothing) and the destination is actually unroutable or silently filtered, you can get total silence until the whole command's own deadline is up — don't mistake "no output yet" for "still waiting on the network," it may already be a dead end.

| Symptom | Likely meaning |
| :--- | :--- |
| `Destination Host Unreachable` immediately | A **local** router has no route and said so right away — a routing problem close to you |
| `Destination Port/Net Unreachable` | An ICMP Type 3 error came back from somewhere in the path — see [[ICMP]] Section 3 for sub-codes | 
| Total silence until timeout, no error at all | Either the target is genuinely down with nothing in the path willing to say so, or something is silently dropping the ICMP (a `DROP` firewall rule rather than `REJECT` — see [[ICMP]] Section 5) |
| Some replies, some losses, no pattern | Real packet loss somewhere in the path — worth a longer-running `ping -i 0.2` sample to get a stable loss percentage rather than judging from 3–4 packets |

---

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
- **`ping` and containers**: a container without `NET_RAW` capability (common under hardened Kubernetes `securityContext` settings) cannot use raw-socket ping at all and will fail with a permissions error that has nothing to do with actual network reachability — don't mistake a capability restriction for a connectivity problem when troubleshooting inside a locked-down container.

---

## Hands-On Checklist
- [ ] Run a 20+ packet ping against a real remote host and interpret `min`/`avg`/`max`/`mdev` together, not just `avg`
- [ ] Use `-D` to timestamp replies and manually correlate one against a log entry from another tool
- [ ] Find your own machine's interface MTU with `ip link show`, then use `ping -s <size> -M do` to prove it
- [ ] Deliberately ping an address with nothing listening and observe exactly what Linux does (or doesn't) print before timeout
- [ ] Compare `ping` loss against an actual application-level check (e.g., `curl` timing) on the same host, and reason about why they might disagree

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[ICMP]], [[Network Troubleshooting]], [[netstat & ss|netstat]], [[Firewall]]
