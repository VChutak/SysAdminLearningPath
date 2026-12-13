---
title: "Packet Analysis"
parent: "[[15 - Troubleshooting]]"
status: sub-node
aliases:
  - "Packet Analysis (tcpdump)"
  - "tcpdump"
tags: [devops, linux, networking, tcpdump, packet-analysis, troubleshooting, pcap]
category: Linux Roadmap
---

# 🟠 Packet Analysis (tcpdump)

**Parent:** [[15 - Troubleshooting]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> [[netstat & ss|netstat]] tells you **which** connections exist. [[ping]] and [[ICMP]] tell you whether a host is reachable at all. **Packet analysis** is the next level down: actually seeing the bytes crossing the wire — the TCP handshake, the HTTP headers, the DNS query — rather than inferring what happened from state tables and summaries. `tcpdump` is the standard command-line tool for this; it's also exactly what a GUI tool like Wireshark is built on top of, reading the exact same capture format.

> [!note] Not installed by default
> Tested on this sandbox's stock Ubuntu 24.04 image: `tcpdump` was **not present** and had to be installed (`apt install tcpdump`) before any capture could be taken. It requires root (or the `CAP_NET_RAW` capability) to actually capture traffic — a normal unprivileged user gets a permissions error, not empty output.

---

## 1. A Complete, Real Capture: Watching an HTTP Request Happen

```bash
tcpdump -i lo -n -c 10 'port 8777'
```
Tested: a capture was started on the loopback interface, filtered to port 8777, while a throwaway HTTP server and a single `curl` request ran against it. The entire exchange was captured and is worth reading line by line, because it's the TCP three-way handshake plus an HTTP transaction laid completely bare:

```
15:28:08.015447 IP 127.0.0.1.38272 > 127.0.0.1.8777: Flags [S],   seq 2746415386, ...        ← client SYN
15:28:08.015461 IP 127.0.0.1.8777 > 127.0.0.1.38272: Flags [S.],  seq 3767340658, ack ...1387 ← server SYN-ACK
15:28:08.015471 IP 127.0.0.1.38272 > 127.0.0.1.8777: Flags [.],   ack 1, ...                  ← client ACK (handshake done)
15:28:08.015958 IP 127.0.0.1.38272 > 127.0.0.1.8777: Flags [P.],  seq 1:78, ..., length 77    ← client sends the HTTP request (77 bytes)
15:28:08.015964 IP 127.0.0.1.8777 > 127.0.0.1.38272: Flags [.],   ack 78, ...                 ← server ACKs the request
15:28:08.019194 IP 127.0.0.1.8777 > 127.0.0.1.38272: Flags [P.],  seq 1:158, ..., length 157  ← server sends HTTP headers (157 bytes)
15:28:08.019231 IP 127.0.0.1.8777 > 127.0.0.1.38272: Flags [P.],  seq 158:7790, ..., length 7632 ← server sends the body (7632 bytes)
15:28:08.019261 IP 127.0.0.1.8777 > 127.0.0.1.38272: Flags [F.],  seq 7790, ...               ← server closes its side (FIN)
```

| Flag in output | TCP flag | What it means |
| :--- | :--- | :--- |
| `[S]` | SYN | "I want to open a connection" |
| `[S.]` | SYN-ACK | "Acknowledged, I want to too" |
| `[.]` | ACK | A plain acknowledgment, no data |
| `[P.]` | PSH-ACK | "Here's actual data, push it to the application immediately" |
| `[F.]` | FIN-ACK | "I'm done sending, closing my side" |
| `[R]` | RST | Abrupt reset — connection refused or forcibly torn down |

This single capture **is** the three-way handshake ([[Network Troubleshooting]] and [[netstat & ss|netstat]] both reference it) actually happening, byte-visible, rather than inferred from a `ss` state column.

---

## 2. Saving and Replaying Captures: `-w` and `-r`

```bash
tcpdump -i lo -n -w /tmp/capture.pcap 'port 8778'   # capture to a file instead of the terminal
tcpdump -r /tmp/capture.pcap -n                       # read it back later, as many times as needed
```
Tested: a capture was written to `/tmp/capture.pcap`, confirmed as a genuine `pcap capture file` via the `file` command, and read back with `-r` producing identical output to the live capture. This is the standard workflow for any capture you intend to study carefully, hand to a colleague, or open in Wireshark — `-w` captures fast with minimal processing overhead, and analysis happens afterward, offline, as many times as needed, without re-running the problem to reproduce it.

> [!note] Why capture to a file instead of just watching the terminal
> A live terminal capture scrolls past and is gone. A saved `.pcap` file can be filtered, re-filtered, and inspected with different flags after the fact — exactly the discipline that separates "I saw something weird once" from an actual reproducible finding you can show someone else.

---

## 3. Seeing Payload Data: `-A` and `-X`

```bash
tcpdump -r /tmp/capture.pcap -n -A    # ASCII payload view
```
Tested on the same saved HTTP capture — the plaintext HTTP request was fully visible:
```
GET / HTTP/1.1
Host: 127.0.0.1:8778
User-Agent: curl/8.5.0
Accept: */*
```

> [!failure] This is the single best "why HTTPS matters" demonstration
> Anyone can capture this with zero special access on a shared network segment — the `Host`, `User-Agent`, and (on a real login form) **unencrypted credentials and session cookies** are all sitting in plain ASCII in the packet payload. This is the concrete, hands-on reason TLS exists; showing a trainee this exact output is far more persuasive than any abstract explanation.

```bash
tcpdump -r /tmp/capture.pcap -n -X -c 1   # hex + ASCII side by side, for the first packet only
```
Tested: `-X` showed the same SYN packet from Section 1 as a raw hex/ASCII dump — useful when you need to inspect something `-A`'s plain-ASCII view garbles (binary protocols, TLS handshakes before encryption kicks in, non-printable bytes) or when you're learning to read raw IP/TCP headers byte-for-byte rather than trusting tcpdump's own decode.

---

## 4. Filter Expressions (BPF Syntax)

```bash
tcpdump -n 'tcp[tcpflags] & tcp-syn != 0'   # only SYN packets — i.e., only new connection attempts
tcpdump -n 'src port 8778'                   # only traffic originating FROM port 8778
tcpdump -n 'host 192.168.1.50 and port 443'  # combine conditions
tcpdump -n 'not port 22'                     # exclude SSH traffic (common when watching your own session)
```
Tested: filtering a saved capture down to just SYN packets (`tcp[tcpflags] & tcp-syn != 0`) correctly isolated only the two handshake-opening packets out of the full capture — proof the filter expression language (**BPF**, Berkeley Packet Filter syntax) works the same whether applied live (`-i`) or to a saved file (`-r`).

| Filter | Matches |
| :--- | :--- |
| `host <ip>` | Traffic to or from a specific address |
| `src host <ip>` / `dst host <ip>` | Only as source / only as destination |
| `port <n>` | Traffic on a specific port, either direction |
| `tcp` / `udp` / `icmp` | Only that protocol |
| `and`, `or`, `not` | Combine filters |

> [!warning] Filter on the capture side, not after the fact, on a busy host
> A capture filter (what you pass to `tcpdump` directly) discards non-matching packets before they're even written — essential on a busy production host where capturing *everything* can itself cause performance problems or fill a disk fast. Capturing broadly and filtering afterward with `-r` and a display filter is fine for a quiet test box, but on a loaded server, filter at capture time.

---

## 5. DNS: a Second Real, Worked Example

```bash
tcpdump -i any -n port 53
```
Tested: capturing on `any` interface while a DNS lookup ran produced a clean query/response pair:
```
192.0.2.2.47513 > 8.8.8.8.53: 22027+ AAAA? google.com. (28)
8.8.8.8.53 > 192.0.2.2.47513: 22027 NXDomain 0/0/0 (28)
192.0.2.2.55361 > 8.8.8.8.53: 5055+ A? google.com. (28)
8.8.8.8.53 > 192.0.2.2.55361: 5055 NXDomain 0/0/0 (28)
```
The matching transaction ID (`22027`, then `5055`) between each query and its reply is exactly how you pair a request to its response in a busy capture with many simultaneous lookups — tcpdump even decodes it for you here rather than leaving you to match raw hex IDs by hand. The `NXDomain` result reflects this sandbox's own restricted DNS/network path (its outbound access is proxied and limited), not a problem with the capture itself — the capture correctly shows exactly what happened on the wire, which is the whole point: `tcpdump` never lies about what it saw, even when the answer it saw is "this didn't resolve."

> [!note] `-i any` uses a different link-layer format
> Tested: capturing on `any` (every interface at once) switched tcpdump's reported link-type to `LINUX_SLL2` ("Linux cooked capture v2") instead of `EN10MB` (Ethernet) — a Linux-specific pseudo-protocol that lets one capture span multiple interfaces, visible directly in the `In`/`Out` direction markers tcpdump added to each line. Capturing on a single named interface (`-i eth0`) instead gives a normal Ethernet-framed capture.

---

## 6. What You Will Stumble Upon at Work

- **"The app says it can't connect, but `ping` works."** A quick `tcpdump` on the relevant port while reproducing the issue shows definitively whether a SYN ever even leaves the host, whether it gets a SYN-ACK back, or whether a RST comes back immediately (the last usually means something is actively refusing the connection — like nothing listening on that port, or a firewall `REJECT` rule).
- **Intermittent failures that are hard to reproduce on demand.** Run a capture with `-w` in the background for an extended period (with a tight filter, per Section 4's warning) and let it catch the failure whenever it next occurs, rather than trying to time a live capture by hand.
- **A load balancer or proxy "losing" requests.** Capturing on both sides of the proxy simultaneously (two terminals, two hosts) and comparing the two pcap files by timestamp is the standard way to prove exactly where a request stops showing up.
- **Being handed someone else's `.pcap` file to diagnose.** `tcpdump -r file.pcap -n` works identically on any valid capture regardless of which tool wrote it (Wireshark, `tshark`, another `tcpdump`) — the format is a shared standard, not tool-specific.
- **A security review asking "could this exposed service leak credentials."** A real capture against a plaintext protocol (Section 3) is the fastest, most concrete way to answer that question — better than reading the protocol's RFC and reasoning about it abstractly.

---

## 7. Advanced / Troubleshooting

- **`tcpdump` vs. Wireshark/`tshark`**: identical capture engine and file format underneath; `tcpdump` is the right tool for a remote server with no GUI (capture with `tcpdump -w`, copy the file back, open it in Wireshark locally for deep visual analysis) while Wireshark's GUI is unmatched for following a single TCP stream's full reassembled conversation (`Follow > TCP Stream`) or analyzing complex multi-flow captures visually.
- **Snapshot length (`-s`)**: by default, captures the full packet; `-s 96` (or similar) captures only the first N bytes of each packet — enough for headers, not payload — useful for a long-running capture where disk space for a full payload capture isn't practical, at the cost of losing Section 3's payload-inspection ability.
- **Capturing on a specific interface vs. `any`**: `-i any` (Section 5) is convenient for not having to guess which interface matters, but loses full Ethernet framing detail (`LINUX_SLL2` instead of `EN10MB`) — for the most complete low-level capture, target the specific interface by name.
- **Rotating capture files on a long-running tap**: `-w capture.pcap -C 100 -W 10` writes 100 MB files, rotating through 10 of them, so a multi-day capture doesn't silently fill the disk — essential for any capture left running unattended.
- **Reading a capture non-interactively in scripts**: `tcpdump -r file.pcap -n -tt` (`-tt` gives Unix epoch timestamps instead of wall-clock) is the standard way to feed capture data into further automated processing.

---

## Hands-On Checklist
- [ ] Capture a real HTTP request end to end and identify each TCP flag (`[S]`, `[S.]`, `[P.]`, `[F.]`) in the output
- [ ] Save a capture to a `.pcap` file with `-w`, then read it back with `-r` and confirm it matches
- [ ] Use `-A` on an unencrypted HTTP capture and locate the plaintext headers — then try the same against an HTTPS capture and confirm the payload is unreadable
- [ ] Write a BPF filter expression that isolates only SYN packets, and a second that isolates only traffic to/from one specific port
- [ ] Capture a DNS lookup and match a query to its response by transaction ID
- [ ] Deliberately connect to a closed port and capture the resulting RST packet

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[netstat & ss|netstat]], [[ping]], [[ICMP]], [[Network Troubleshooting]], [[Firewall]]
