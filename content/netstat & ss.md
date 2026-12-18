---
title: "netstat & ss"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: medium
aliases:
  - "netstat"
  - "netstat (and its modern replacement, ss)"
tags: [devops, linux, networking, netstat, ss, sockets, troubleshooting]
category: Linux Roadmap
verified: 2026-12-15
---

# netstat (and its modern replacement, `ss`)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node
> `netstat` is the classic tool for answering "what's listening on this box, and who's connected to what" — but on a modern install it's often **not even there by default**, replaced by the faster, `iproute2`-native `ss`. This note covers both together: the `netstat` syntax you'll still see in twenty years of Stack Overflow answers and legacy scripts, and the `ss` syntax that's the actual day-to-day tool on current RHEL and Ubuntu systems.

> [!abstract] What you will be able to do after this note
> - List **listening** sockets with their processes (`ss -tulpn`) and read the columns
> - Inspect **established** connections, timers and TCP internals with `ss -o` and `ss -i`
> - Filter with the **`ss` expression language** (`state`, `sport`, `dport`, `dst`)
> - Translate legacy **`netstat`** commands into `ss`
> - Read TCP **states** (LISTEN, ESTABLISHED, TIME_WAIT, CLOSE_WAIT, SYN_SENT) and what a buildup of each means

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective, but needed to check that services you configured listen on the right port (for example after changing the SSH or web server port with SELinux and firewalld) |
> | **CompTIA Linux+ (XK0-006)** | **5.3** Networking issues; **1.4** Network services and configuration. Topics: `ss`, `netstat`, listening ports, connection states |
> | **LPIC-1 (v5.0)** | **109.3** Basic network troubleshooting; **110.1** Perform security administration tasks. Topics: `ss`, `netstat`, finding open ports |
> | **LFCS** | Networking: Monitor and troubleshoot networking; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!failure] Tested: `netstat` isn't installed by default on current Ubuntu
> On a stock Ubuntu 24.04 container image, `netstat` returned `command not found` — only `ss` was present. Installing `net-tools` (`apt install net-tools`) brought `netstat` back for comparison in this note, but don't assume it's there on a fresh box; RHEL 9 and Ubuntu 22.04+ both ship `ss` only unless `net-tools` is explicitly installed. This is itself the single most common "why doesn't this command work" surprise for anyone following an older tutorial.

---

## 1. Listening Sockets: "What's Listening on This Box?"

> [!model] Mental model: a socket is two endpoints and a state
> Every connection is identified by its protocol, local address and port, and remote address and port; a listening socket has only the local half. `ss` lists them with their **state**, and the states tell a story: many `TIME_WAIT` is normal after short connections, a pile of `CLOSE_WAIT` means a program is not closing its sockets, and `SYN-SENT` that never changes means the other side never answered.

```bash
netstat -tlnp    # -t tcp, -l listening only, -n numeric (no DNS lookups), -p show PID/process
ss -tlnp         # identical flags, same meaning, in ss
```
Typical `ss -tlnp` output on a small web server (run as root, so every process name is visible):
```
State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process
LISTEN 0      128          0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=812,fd=3))
LISTEN 0      511          0.0.0.0:80         0.0.0.0:*    users:(("nginx",pid=1201,fd=6))
LISTEN 0      4096       127.0.0.1:631        0.0.0.0:*    users:(("cupsd",pid=905,fd=7))
LISTEN 0      128             [::]:22            [::]:*    users:(("sshd",pid=812,fd=4))
```
Read it as: SSH on every IPv4 and IPv6 address, the web server on every IPv4 address, CUPS only on localhost. For a **listening** socket, `ss` shows the **Send-Q** column as the kernel's **listen backlog size** rather than queued data (`128`, `511`, `4096` above) — the maximum number of pending, not-yet-accepted connections that socket will queue before the kernel starts refusing new ones; **Recv-Q** is how many are waiting right now.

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

**Practice:**

- [ ] Run `ss -tlnp` and identify every listening service on a box you administer, cross-checking PIDs against `ps`
- [ ] Start a throwaway listener (`python3 -m http.server`), confirm it with both `ss` and `netstat` if installed, then stop it and confirm it disappears from both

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

Real outbound connections from a lab host, captured with `ss -t -o state established`, also showed the **keepalive timer** ticking down on a live HTTPS connection:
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

**Practice:**

- [ ] Use `ss`'s filter expression syntax to isolate connections to one specific port or remote address
- [ ] Run `ss -s` and explain what each number in the summary means

---

## 4. UDP and Unix Domain Sockets

```bash
ss -ulnp      # UDP listeners
ss -xlnp      # Unix domain sockets (local IPC, no network stack involved at all)
```
Tested: `ss -xlnp` lists the Unix domain sockets in use for local inter-process communication, such as `/run/systemd/journal/stdout`, `/run/dbus/system_bus_socket` or `/run/cups/cups.sock` — a reminder that not everything in socket-land is a network connection; a huge amount of ordinary local IPC (between a CLI and its daemon, for instance) rides over Unix sockets, invisible to pure network-focused tools and easy to forget about when a service seems to be "not listening on any port" yet is clearly working.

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

> [!lab] Lab `ss-who`: Who is connected to what?
> Three services run: `job-queue`, `sync-agent` and `beacon`. In `/root/answers/sockets.txt` write, one per line: the TCP port job-queue listens on, the PID of that listener, how many established connections sync-agent holds to it (count connections, not rows), and the UDP port beacon listens on.
>
> ```bash
> lab setup ss-who
> lab shell
> lab check ss-who
> ```
>
> - [ ] Lab `ss-who` passed

**Practice:**

- [ ] Open a deliberate long-lived connection and find both of its endpoint rows in `ss -tn`
- [ ] Find a `CLOSE_WAIT` or `TIME_WAIT` buildup on a real system (or simulate one) and reason through whether it points to an application bug or just high connection churn

## 6. What You Will Stumble Upon at Work

- **A script from an old runbook calls `netstat` and fails on a fresh box.** Expected on current RHEL/Ubuntu — either install `net-tools`, or (better) rewrite the script around `ss`, since that's the tool that will actually be there going forward.
- **"Port already in use" when starting a service.** `ss -tlnp 'sport = :80'` (or `ss -tlnp | grep :80`) immediately shows which PID already holds it; `lsof -i :80` and `fuser -v 80/tcp` answer the same question.
- **A host slowly running out of file descriptors.** `ss -s` for a fast total count, then `ss -tn state close-wait | wc -l` to check the specific state most associated with an application-level leak (Section 5) — a direct link back to [[ulimits]]' `nofile` exhaustion scenario.
- **Thousands of `TIME_WAIT` entries on a busy API server.** Often not a bug — `TIME_WAIT` stays on whichever side closed the connection first, and high connection churn (a new connection per request) produces lots of them. The real fix is connection reuse (HTTP keep-alive, connection pools). `net.ipv4.tcp_tw_reuse` only helps the side that **opens** connections (clients, proxies, load balancers running out of source ports); the default `2` enables it for loopback only. Don't use the long-removed `tcp_tw_recycle` from old guides.
- **"The container isn't listening" when it clearly started.** Check whether it's bound to `127.0.0.1` instead of `0.0.0.0` — tested here: `ss -tlnp` showed a listener explicitly bound to `127.0.0.1:8765` only, meaning anything outside that same network namespace genuinely cannot reach it, which looks identical to "not listening" from the outside but has a completely different fix (rebind the service, don't touch the firewall).

---

## 7. Advanced / Troubleshooting

- **`ss -i`**: shows TCP internals per connection — congestion control algorithm in use, current congestion window, retransmission counts — genuinely useful for diagnosing "why is this specific connection slow" beyond just "is it connected."
- **`ss -p` without root**: only shows your own processes' sockets; seeing another user's process name/PID on their sockets requires root — a common point of confusion when a `ss -tlnp` run as a normal user shows blank process names for system services.
- **`/proc/net/tcp` and `/proc/net/udp`**: the raw kernel source both `ss` and `netstat` ultimately read (or, for `ss`, the netlink socket diagnostics interface instead, which is why it's faster) — useful to know for extremely minimal containers where neither tool is installed and can't be: `cat /proc/net/tcp` is parseable by hand in a pinch (ports and addresses are hex-encoded).
- **`conntrack -L`** (from `conntrack-tools`): shows the **firewall's** connection-tracking table rather than the kernel's socket table — a different, complementary view, useful when `iptables`/`nftables` NAT or stateful rules are suspected of interfering with a connection that `ss` shows as perfectly healthy on this host.

---

## Self-Check Questions

> [!question]- 1. Which command lists all listening TCP and UDP sockets with process names, numerically?
> `ss -tulpn` (as root to see every process).

> [!question]- 2. Why use `-n`?
> It skips DNS and service-name lookups, which are slow and can hang on a busy or broken host.

> [!question]- 3. Which package provides `netstat`, and is it installed by default?
> `net-tools`; not on minimal current RHEL or Ubuntu installs.

> [!question]- 4. Why is `ss` faster than `netstat`?
> It queries the kernel over netlink instead of parsing `/proc/net/*` text files.

> [!question]- 5. A service listens on `127.0.0.1:8080`. Can other hosts reach it?
> No; it only accepts connections on the loopback interface. Bind it to `0.0.0.0` or a specific address.

> [!question]- 6. Show only established connections to port 443.
> `ss -tn state established '( dport = :443 )'`.

> [!question]- 7. What does a growing number of `CLOSE_WAIT` sockets indicate?
> The local application isn't closing connections the peer already closed: an application bug that can exhaust file descriptors.

> [!question]- 8. What causes many `TIME_WAIT` sockets, and what's the proper fix?
> Many short-lived connections closed by this side; reuse connections (keep-alive, pooling).

> [!question]- 9. What does Send-Q mean for a LISTEN socket in `ss`?
> The configured listen backlog: how many not-yet-accepted connections can queue.

> [!question]- 10. Which tool shows the firewall's connection-tracking table instead of sockets?
> `conntrack -L` (from `conntrack-tools`).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Listening TCP/UDP with processes | `ss -tulpn` · legacy `netstat -tulpn` |
| Who uses port 80 | `ss -tlnp 'sport = :80'` · `lsof -i :80` · `fuser -v 80/tcp` |
| Established connections | `ss -tn state established` |
| By remote address | `ss -tn dst 10.0.0.5` |
| Counts per state | `ss -s` |
| Timers / TCP internals | `ss -tno` · `ss -tni` |
| Unix sockets | `ss -xlp` |
| Routing table (netstat style) | `ip route` · legacy `netstat -rn` |
| Interface stats (netstat style) | `ip -s link` · legacy `netstat -i` |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[Network Troubleshooting]], [[Services Running]], [[Packet Analysis]], [[ICMP]], [[ulimits]], [[Firewall]], [[TCP/IP Stack]]
