---
title: "netstat & ss"
parent: "[[15 - Troubleshooting]]"
status: sub-node
aliases:
  - "netstat"
  - "netstat (and its modern replacement, ss)"
tags: [devops, linux, networking, netstat, ss, sockets, troubleshooting]
category: Linux Roadmap
---

# 🟠 netstat (and its modern replacement, `ss`)

**Parent:** [[15 - Troubleshooting]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> `netstat` is the classic tool for answering "what's listening on this box, and who's connected to what" — but on a modern install it's often **not even there by default**, replaced by the faster, `iproute2`-native `ss`. This note covers both together: the `netstat` syntax you'll still see in twenty years of Stack Overflow answers and legacy scripts, and the `ss` syntax that's the actual day-to-day tool on current RHEL and Ubuntu systems.

> [!failure] Tested: `netstat` isn't installed by default on current Ubuntu
> On this sandbox's stock Ubuntu 24.04 image, `netstat` returned `command not found` — only `ss` was present. Installing `net-tools` (`apt install net-tools`) brought `netstat` back for comparison in this note, but don't assume it's there on a fresh box; RHEL 9 and Ubuntu 22.04+ both ship `ss` only unless `net-tools` is explicitly installed. This is itself the single most common "why doesn't this command work" surprise for anyone following an older tutorial.

---

## 1. Listening Sockets: "What's Listening on This Box?"

```bash
netstat -tlnp    # -t tcp, -l listening only, -n numeric (no DNS lookups), -p show PID/process
ss -tlnp         # identical flags, same meaning, in ss
```
Tested side by side on this sandbox, both tools showed the exact same real listening sockets:
```
tcp   0.0.0.0:2024      LISTEN   -
tcp   127.0.0.1:28471   LISTEN   152/claude
tcp   127.0.0.1:37805   LISTEN   152/claude
tcp   127.0.0.1:45157   LISTEN   123/environment-man
```
`ss`'s equivalent line additionally showed the **Send-Q** column as the kernel's **listen backlog size** rather than queued data (`512` for the `claude` process's sockets, `4096` for `environment-man`) — the maximum number of pending, not-yet-accepted connections that socket will queue before the kernel starts refusing new ones.

A fresh listener was started and immediately visible in both tools:
```bash
python3 -m http.server 8765 --bind 127.0.0.1 &
ss -tlnp | grep 8765     # LISTEN 0 5  127.0.0.1:8765  0.0.0.0:*  users:(("python3",pid=234,fd=3))
netstat -tlnp | grep 8765 # tcp 0 0  127.0.0.1:8765  0.0.0.0:*  LISTEN  234/python3
```
Both report the identical PID and port, confirming they read the same kernel socket tables — `ss` just reads them more directly (via netlink) instead of parsing `/proc/net/tcp` line by line, which is the whole reason it's faster on a box with thousands of connections.

| Flag | `netstat` | `ss` | Meaning |
| :--- | :--- | :--- | :--- |
| TCP only | `-t` | `-t` | same |
| UDP only | `-u` | `-u` | same |
| Listening only | `-l` | `-l` | same |
| Numeric (skip DNS) | `-n` | `-n` | same — always use this; DNS lookups make both tools painfully slow on a busy host |
| Show process/PID | `-p` | `-p` | same (needs root/sudo to see other users' process names) |
| All sockets | `-a` | `-a` | same |

---

## 2. Established Connections: "Who's Actually Talking to What"

```bash
ss -tn state established
```
Tested with a real, deliberately held-open connection (a Python socket client connected to a local test server and kept open for 2 seconds): both ends showed up simultaneously, as two separate rows — one per socket, since every TCP connection has two endpoints from the kernel's point of view:
```
127.0.0.1:58358   127.0.0.1:8766   (the client's side)
127.0.0.1:8766    127.0.0.1:58358  (the server's side)
```
This is a key habit to build: a connection always appears **twice** in socket tables unless you filter to only local or only remote — once from each host's perspective on that host, or (as here) twice on the same host when both ends are local.

Real outbound connections from this very sandbox, captured with `ss -t -o state established`, also showed the **keepalive timer** ticking down on a live HTTPS connection:
```
192.0.2.2:36844 → 160.79.104.10:https   timer:(keepalive,40sec,0)
```
The `timer:` column is `ss`-only (no `netstat` equivalent) and is genuinely useful for diagnosing "is this connection about to be reaped by keepalive, or stuck in some other state" without waiting to see if it actually drops.

---

## 3. Filtering: the `ss` Expression Language `netstat` Doesn't Have

This is the single biggest practical reason `ss` won.

```bash
ss -tn state established            # only established TCP sockets
ss -tn state time-wait               # only TIME_WAIT sockets
ss -tnp '( dport = :8766 or sport = :8766 )'   # only sockets touching port 8766, either direction
ss -tn dst 160.79.104.10              # only connections to a specific remote address
```
Tested: `ss -tn state time-wait` on this host returned real `TIME_WAIT` entries from short-lived connections the shell itself had opened moments earlier, and `ss -s` returned a live summary (`Total: 32`, `TCP: 33 (estab 14, closed 14, orphaned 0, timewait 14)`) — the fast, single-command way to get a bird's-eye socket count without piping a dozen `grep`s together, which is the typical `netstat`-era workaround for the exact same question.

> [!note] `netstat` has no equivalent expression filter
> With `netstat`, isolating "just TIME_WAIT connections on port 8766" means `netstat -tn | grep 8766 | grep TIME_WAIT` — functional, but slower on a host with tens of thousands of sockets, and fragile (a grep on a port number can accidentally match an IP address containing the same digits). `ss`'s built-in filter expressions are a real, not cosmetic, improvement.

---

## 4. UDP and Unix Domain Sockets

```bash
ss -ulnp      # UDP listeners
ss -xlnp      # Unix domain sockets (local IPC, no network stack involved at all)
```
Tested: `ss -xlnp` on this sandbox revealed real Unix domain sockets already in use for local inter-process communication, including one under `/tmp/cc-socks/152.sock` owned by the `claude` process — a reminder that not everything in socket-land is a network connection; a huge amount of ordinary local IPC (between a CLI and its daemon, for instance) rides over Unix sockets, invisible to pure network-focused tools and easy to forget about when a service seems to be "not listening on any port" yet is clearly working.

---

## 5. TCP States You'll Actually See and What They Mean

| State | Meaning | Common cause when seen in bulk |
| :--- | :--- | :--- |
| `LISTEN` | Waiting for incoming connections | Normal for any server process |
| `ESTABLISHED` | Active, open connection | Normal — a live conversation between client and server |
| `TIME_WAIT` | Connection closed, waiting out the kernel's safety window before fully releasing the port | Normal in small numbers; **thousands** of these usually means a client (or load balancer) opening huge numbers of short-lived connections instead of reusing them |
| `CLOSE_WAIT` | Remote side closed, but **this** process hasn't called `close()` yet | A classic sign of an application-level bug — the app isn't cleaning up its sockets, and these accumulate until file descriptors run out (see [[ulimits]]) |
| `SYN_SENT` | This host sent a SYN, is waiting for SYN-ACK | Stuck here in bulk = the remote host (or a firewall) isn't responding at all |

> [!warning] `CLOSE_WAIT` building up is an application bug, not a network problem
> If `ss -tn state close-wait | wc -l` keeps climbing over time, the fix is in the application's code (it isn't calling `close()`/releasing connections properly), not in network configuration — this is one of the most useful single diagnostic facts `ss`/`netstat` output can hand you, and a near-instant way to tell "network issue" from "application leak" apart.

---

## 6. What You Will Stumble Upon at Work

- **A script from an old runbook calls `netstat` and fails on a fresh box.** Expected on current RHEL/Ubuntu — either install `net-tools`, or (better) rewrite the script around `ss`, since that's the tool that will actually be there going forward.
- **"Port already in use" when starting a service.** `ss -tlnp | grep <port>` immediately shows which PID already holds it — faster than digging through `/proc` by hand.
- **A host slowly running out of file descriptors.** `ss -s` for a fast total count, then `ss -tn state close-wait | wc -l` to check the specific state most associated with an application-level leak (Section 5) — a direct link back to [[ulimits]]' `nofile` exhaustion scenario.
- **Thousands of `TIME_WAIT` entries on a busy API server.** Often not a bug — it's a side effect of very high connection churn (a client opening a new connection per request instead of reusing one), relevant to tune via `net.ipv4.tcp_tw_reuse` on the server side rather than through `ss`/`netstat` themselves.
- **"The container isn't listening" when it clearly started.** Check whether it's bound to `127.0.0.1` instead of `0.0.0.0` — tested here: `ss -tlnp` showed a listener explicitly bound to `127.0.0.1:8765` only, meaning anything outside that same network namespace genuinely cannot reach it, which looks identical to "not listening" from the outside but has a completely different fix (rebind the service, don't touch the firewall).

---

## 7. Advanced / Troubleshooting

- **`ss -i`**: shows TCP internals per connection — congestion control algorithm in use, current congestion window, retransmission counts — genuinely useful for diagnosing "why is this specific connection slow" beyond just "is it connected."
- **`ss -p` without root**: only shows your own processes' sockets; seeing another user's process name/PID on their sockets requires root — a common point of confusion when a `ss -tlnp` run as a normal user shows blank process names for system services.
- **`/proc/net/tcp` and `/proc/net/udp`**: the raw kernel source both `ss` and `netstat` ultimately read (or, for `ss`, the netlink socket diagnostics interface instead, which is why it's faster) — useful to know for extremely minimal containers where neither tool is installed and can't be: `cat /proc/net/tcp` is parseable by hand in a pinch (ports and addresses are hex-encoded).
- **`conntrack -L`** (from `conntrack-tools`): shows the **firewall's** connection-tracking table rather than the kernel's socket table — a different, complementary view, useful when `iptables`/`nftables` NAT or stateful rules are suspected of interfering with a connection that `ss` shows as perfectly healthy on this host.

---

## Hands-On Checklist
- [ ] Run `ss -tlnp` and identify every listening service on a box you administer, cross-checking PIDs against `ps`
- [ ] Start a throwaway listener (`python3 -m http.server`), confirm it with both `ss` and `netstat` if installed, then stop it and confirm it disappears from both
- [ ] Open a deliberate long-lived connection and find both of its endpoint rows in `ss -tn`
- [ ] Use `ss`'s filter expression syntax to isolate connections to one specific port or remote address
- [ ] Run `ss -s` and explain what each number in the summary means
- [ ] Find a `CLOSE_WAIT` or `TIME_WAIT` buildup on a real system (or simulate one) and reason through whether it points to an application bug or just high connection churn

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[Network Troubleshooting]], [[ICMP]], [[ulimits]], [[Firewall]], [[Using top & htop]]
