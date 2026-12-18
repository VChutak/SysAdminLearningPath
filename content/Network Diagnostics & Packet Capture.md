---
title: "Network Diagnostics & Packet Capture"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "Network Diagnostics & Packet Capture (ss, ping, mtr, nc, tcpdump, ethtool)"
  - "Network Diagnostics Packet Capture"
tags: [devops, linux, rhcsa, linux-plus, ss, tcpdump, mtr, traceroute, nc, troubleshooting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Network Diagnostics & Packet Capture (`ss`, `ping`, `mtr`, `nc`, `tcpdump`, `ethtool`)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+ + Incident Triage)
> When an application reports *"Connection refused"*, *"Connection timed out"*, or intermittent 502 errors, disciplined SREs never guess. They walk systematically **bottom-up through the OSI layers**: **Physical/Link (`ethtool` / `ip link`) → Network/Routing (`ping` / `mtr`) → Transport/Sockets (`ss` / `nc`) → Wire Packet Capture (`tcpdump`)**. The symptom-driven playbooks that use these tools live in [[Network Troubleshooting]].

> [!abstract] What you will be able to do after this note
> - Pick the right tool for each layer and read its output
> - Answer **"is something listening, on which address, owned by which process?"** with `ss`
> - Test **reachability** with `ping`, `mtr`, `nc` and Bash's `/dev/tcp`
> - Capture packets safely with `tcpdump` and recognise a healthy handshake, a refusal and a silent drop
> - Avoid the classic errors: misreading ICMP loss, unreliable UDP tests, huge or sensitive captures, wrong interface

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Listening services and ports (`ss -tulpn`), connectivity checks, firewall/SELinux port issues. `tcpdump` itself is not a typical exam task |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: Network troubleshooting: `ping`, `traceroute`/`mtr`, `ss`/`netstat`, `nc`, `tcpdump`, `ethtool`, `nmap`, `dig` |
> | **LPIC-1 (v5.0)** | **109.3** Basic network troubleshooting. Topics: `ip`, `ping`, `traceroute`, `tracepath`, `ss`/`netstat`, `nc` |
> | **LFCS** | Networking: Monitor and troubleshoot networking |

> [!warning] Exam tip
> Know the difference: **refused** (an answer came back: reset), **timed out** (no answer), **unreachable** (no route or ICMP error). And know `ss -tulpn` by heart: **t**cp, **u**dp, **l**istening, **p**rocess, **n**umeric.

---

## 0. Set Up a Practice Area

Install the tools (names differ between families):
```bash
# RHEL
sudo dnf install -y iproute iputils nmap-ncat tcpdump mtr bind-utils ethtool
# Ubuntu
sudo apt update && sudo apt install -y iproute2 iputils-ping netcat-openbsd tcpdump mtr-tiny dnsutils ethtool
```
Create something to look at: a tiny local web server and a closed port, so you can see "open" vs "refused" without touching production:
```bash
mkdir -p ~/lab-net && cd ~/lab-net && echo hello > index.html
python3 -m http.server 18080 --bind 127.0.0.1 &       # listener on loopback only
sleep 1
ss -tlnp | grep 18080                                  # you should see 127.0.0.1:18080 and python3
curl -s http://127.0.0.1:18080/ | head -1              # 'hello'-ish page works
curl -sv --connect-timeout 2 http://127.0.0.1:18081/ 2>&1 | grep -i refused    # nothing on 18081: connection refused
# stop the server when finished:  kill %1
```
**Rule for packet capture:** capture only on systems you own or are authorised to inspect, and treat `.pcap` files as **sensitive** (they can contain passwords, tokens and personal data).

---

## 1. Bottom-Up OSI Network Triage Ladder

> [!model] Mental model: each tool answers one question at one layer
> Network tools are not interchangeable: `ip link` and `ethtool` answer "is the link up?", `ping` and `mtr` "can packets reach the host?", `ss` "is anything listening, owned by which process?", `nc` and `curl` "does the port answer?", and `tcpdump` is the final word on "did the packet actually arrive or leave?". Pick the tool by the question, and work upward from the lowest layer that might be broken.

| OSI Layer | Question to answer | Modern Linux tool | Failure signature & root cause |
| :--- | :--- | :--- | :--- |
| **Layer 1 / 2** (Physical & Link) | Is the NIC carrier up, free of RX/TX errors, and resolving the gateway's MAC? | `ip -s -c link show eth0`<br>`sudo ethtool eth0`<br>`ip -c neigh show` | `NO-CARRIER` / `Link detected: no` (cable, switch port, VLAN); rising `errors`/`dropped` (duplex mismatch, bad cable, ring buffer overflow); gateway `FAILED` |
| **Layer 3** (IP & Routing) | Can packets reach the gateway and the destination without loss or loops? | `ip route get <DEST_IP>`<br>`ping -c 4 <DEST_IP>`<br>`mtr -n -r -c 20 <DEST_IP>` | `Network is unreachable` (no route); loss starting at hop N and continuing to the end (drop at that hop or after it); TTL exceeded (loop) |
| **Layer 4** (TCP / UDP & Sockets) | Is the daemon listening on the right IP and port, and does the TCP handshake complete? | `sudo ss -tulpn`<br>`ss -s`<br>`nc -zv -w 3 <HOST> <PORT>` | **`Connection refused`** (a reset came back: no listener, or a firewall REJECT); **`timed out`** (SYN dropped silently by a firewall/security group, or no return path) |
| **Layers 2-7** (Wire capture) | What actually crosses the NIC: SYNs, resets, retransmissions, DNS answers, HTTP/TLS? | `sudo tcpdump -nn -i any ...`<br>`openssl s_client -connect ...` | `[S]` repeated with no `[S.]` (drop); `[R.]` straight after `[S]` (refusal); TLS alert; malformed or truncated HTTP |

The ladder is a **method**, not a ritual: start at the layer where the symptom points, and go down if that layer is fine. Also remember **DNS** ("is it a name problem?"): `getent hosts NAME` and `dig NAME` before you blame the network ([[DNS & Name Resolution]]).

> [!warning] Watch out
> - `tcpdump` is a cross-layer tool: it sees frames, IP, TCP/UDP **and** payload, not just one layer.
> - "Connection refused means the firewall is open" is not always true: a firewall rule with `REJECT --reject-with tcp-reset` also produces a refusal. Confirm on the server with `ss` and the firewall rules.

---

## 2. Deep-Dive Socket Analysis with `ss` (Replaces Legacy `netstat`)

**`ss`** (*socket statistics*) queries the kernel directly over netlink (`inet_diag`) instead of parsing `/proc/net/*`, so it stays fast on servers with tens or hundreds of thousands of connections where `netstat` can take very long.

```bash
# 1. Summary counts of all sockets by state (ESTABLISHED, TIME-WAIT, SYN-RECV, CLOSE-WAIT):
ss -s

# 2. List all listening TCP/UDP sockets with owning PID & process name:
sudo ss -tulpn

# 3. Filter by state or port with ss's own filter language (no 'grep' needed):
ss -tn state established '( dport = :443 or sport = :443 )'
ss -tn state close-wait          # many CLOSE-WAIT = the application is not closing sockets (bug/leak)
ss -tn state time-wait | wc -l   # many TIME-WAIT = lots of short-lived connections (normal up to a point)

# 4. TCP internals per socket: RTT, cwnd, retransmissions (-i = internal TCP info):
ss -ti dst 10.0.10.25
```
**Reading `ss -tulpn` (Listening sockets):**

| Local address column | Meaning |
| :--- | :--- |
| `127.0.0.1:8080` | **Only the host itself** can connect (loopback). A remote client gets *refused* |
| `0.0.0.0:8080` | All IPv4 addresses on the host |
| `[::]:8080` or `*:8080` | All IPv6 addresses (and often IPv4 too, depending on `bindv6only`) |
| `10.0.10.5:8080` | Only that interface address |
| `127.0.0.53%lo:53` | `systemd-resolved` stub on Ubuntu |

Useful options: `-4`/`-6`, `-t` TCP, `-u` UDP, `-x` UNIX sockets, `-l` listening only, `-a` all, `-o` timers, `-e` extended (UID, inode), `-m` memory. Examples: `ss -tlnp 'sport = :22'`, `ss -tn dst 10.0.10.0/24`, `ss -tnp state established | awk '{print $5}' | cut -d: -f1 | sort | uniq -c | sort -nr | head` (clients by connection count).

> [!note] The `-p` option needs root to show other users' processes
> Without `sudo` the process column is empty for processes you do not own. On RHEL, a service that is running but not listening on the expected port can also be an **SELinux** problem (`semanage port -l`, `ausearch -m avc -ts recent`).

Other tools you will meet: `netstat -tulpn` (net-tools, legacy), `lsof -i :8080` (which process has the port), `fuser -n tcp 8080`, and `ss -K` (kill a socket, needs kernel support).

---

## 3. Path Tracing & Port Probing (`ping`, `mtr`, `nc`)

### `ping` and `traceroute` basics
```bash
ping -c 4 10.0.10.1                 # four probes, then stop (always use -c in scripts)
ping -c 3 -I eth1 10.0.20.1         # force the source interface
ping -c 3 -M do -s 1472 8.8.8.8     # Don't-Fragment test for path MTU (1472 + 28 = 1500)
ping -c 3 -6 2001:4860:4860::8888   # IPv6
traceroute -n 8.8.8.8               # or: tracepath 8.8.8.8  (needs no root)
```
Many networks **block or rate-limit ICMP**, so a failed `ping` does not prove the host is down: test the actual service port as well.

### `mtr` (My Traceroute: combines traceroute and ping)
`mtr` continuously probes every hop and reports **loss %**, **Last/Avg/Best/Worst RTT** and **jitter (`StDev`)**:
```bash
# Non-interactive 30-packet report (-r), numeric (-n): paste into incident tickets
mtr -n -r -c 30 8.8.8.8

# TCP SYN probes to port 443 (-T -P 443) when ICMP is filtered (needs root):
sudo mtr -n -r -c 20 -T -P 443 api.example.com
```
*How to read it:* loss **at one hop only**, with `0%` at the following hops, is usually that router **rate-limiting its own ICMP replies**, not real packet loss. Loss that **starts at hop N and continues to the destination** is real. High latency that starts at a hop and stays high is a slow link there.

### `nc` (netcat) and `/dev/tcp` port probing
```bash
# TCP reachability with a 3 s timeout (-z = scan without sending data, -v = verbose, -w 3 = timeout):
nc -zv -w 3 10.0.10.25 5432

# UDP "test" (-u). UNRELIABLE: no reply is treated as "open" because UDP has no handshake
nc -zuv -w 3 10.0.10.2 53

# Pure Bash TCP check when nc/nmap are not installed (minimal containers). Bash only, not sh/dash:
timeout 3 bash -c '</dev/tcp/10.0.10.25/5432' && echo "PORT OPEN" || echo "PORT CLOSED/FILTERED"
```
**Distinguish the three outcomes** (tested in the lab above):
```bash
timeout 3 bash -c '</dev/tcp/127.0.0.1/18080'; echo $?     # 0   -> OPEN (handshake completed)
timeout 3 bash -c '</dev/tcp/127.0.0.1/18081'; echo $?     # 1   -> "Connection refused" printed (RST: nothing listening)
# an unreachable/filtered host: no message, exit status 124 after the timeout -> silently dropped
```
`nc` exists in two flavours: **`ncat`** (package `nmap-ncat`, RHEL) and **OpenBSD `nc`** (Ubuntu). Common options are the same; some differ (`-k`, `-l -p` vs `-l`). Quick listener/test pair: `nc -l 9000` on one host and `echo hi | nc HOST 9000` on another proves the path **and** the firewall for that port. For UDP and service detection use `nmap -sU -p 53 HOST` / `nmap -sV -p 22,80 HOST` on hosts you are allowed to scan.

---

> [!lab] Lab `port-probe`: Probe a host's ports and path MTU
> A host sits at `10.50.0.2`, behind a router. In `/root/answers/probe.txt` write three lines: its open TCP ports between 8000 and 8100 (lowest first, separated by spaces), the path MTU to it, and the largest payload `ping -M do -s` gets through.
>
> ```bash
> lab setup port-probe
> lab shell
> lab check port-probe
> ```
>
> - [ ] Lab `port-probe` passed

## 4. Packet Capture & Wire Forensics with `tcpdump`

Always pass **`-nn`** (no DNS or port-name lookups: faster, and shows real numbers). Use **`-i any`** to capture on all interfaces (`eth0`, `lo`, `docker0`, CNI interfaces) at once, or name the interface to see the real Ethernet headers. Run as root (`sudo`).

```bash
# 1. Live TCP traffic on port 443 across all interfaces:
sudo tcpdump -nn -i any port 443

# 2. Traffic between two hosts on port 5432:
sudo tcpdump -nn -i eth0 host 10.0.10.25 and port 5432

# 3. ONLY TCP SYN, FIN and RST packets (failed handshakes, resets):
sudo tcpdump -nn -i any 'tcp[tcpflags] & (tcp-syn|tcp-fin|tcp-rst) != 0 and port 8080'

# 4. ASCII payload of plaintext HTTP on loopback (debugging internal APIs):
sudo tcpdump -nn -A -i lo port 8080

# 5. Write to a file, rotate by size, keep 5 files (-C is in MILLIONS of bytes, -W = number of files):
sudo tcpdump -nn -i any -C 100 -W 5 -w /tmp/incident-capture.pcap port 443

# 6. Read and filter an existing capture offline (-r):
tcpdump -nn -r /tmp/incident-capture.pcap 'tcp[tcpflags] & tcp-rst != 0'
```
More options you will use:
```bash
sudo tcpdump -nn -i eth0 -c 20 icmp                     # stop after 20 packets; watch ping
sudo tcpdump -nn -i any 'udp port 53'                   # DNS queries and answers (see what the resolver really sends)
sudo tcpdump -nn -i any 'host 10.0.10.25 and not port 22'    # exclude your own SSH session
sudo tcpdump -nn -i any 'tcp[13] == 2'                  # SYN only; equivalent to tcp-syn without ACK
sudo tcpdump -nn -tttt -i any port 80                   # human-readable timestamps (-ttt = delta between packets)
sudo tcpdump -nn -i any -w - port 443 | tshark -r - ... # pipe to tshark/Wireshark CLI (needs tshark installed)
```
> [!warning] Watch out
> - `-C 100` means **100 million bytes per file**, not 100 MiB; `-W 5` keeps a ring of five files. Without `-W`, files fill the disk.
> - `-s 0` (full packets) is only needed on old tcpdump versions; the default snap length is now 262144 bytes. It is harmless to keep.
> - On **Ubuntu**, an AppArmor profile limits where `tcpdump` may write; a `Permission denied` when writing to some directories means: write under your home directory, or adjust the profile. `tcpdump` also drops privileges to the `tcpdump` user after opening the NIC (`-Z root` changes that).

### Reading `tcpdump` TCP Flag Shorthand
- **`Flags [S]`:** `SYN` (client starts the handshake)
- **`Flags [S.]`:** `SYN-ACK` (server accepts)
- **`Flags [.]`:** `ACK`
- **`Flags [P.]`:** `PSH-ACK` (data pushed)
- **`Flags [F.]`:** `FIN-ACK` (graceful close)
- **`Flags [R]` / `[R.]`:** `RST` (abrupt reset: refused port, firewall reject, crashed process, or a middlebox)

### What the three important stories look like
```
Healthy:   10.0.0.5.51234 > 10.0.0.9.443: Flags [S]    ...
           10.0.0.9.443 > 10.0.0.5.51234: Flags [S.]   ...
           10.0.0.5.51234 > 10.0.0.9.443: Flags [.]    ...      (3-way handshake done)
Refused:   ... Flags [S]   then immediately   ... Flags [R.]    (a reset from the server: nothing listening, or REJECT)
Dropped:   ... Flags [S]  ... [S] (1 s later) ... [S] (3 s) ... [S] (7 s)   (retransmitted SYNs, never an answer)
```
Retransmission timing (1 s, then 2 s, 4 s ... between tries) is a clue that you are looking at a TCP connect attempt that is **not answered**.

> [!danger] Capture hygiene
> - Always limit captures: **filter, `-c` count, `timeout 60 tcpdump ...`, or file rotation**. A busy 10 GbE link can fill a disk in minutes.
> - **Do not capture on the interface that carries your SSH session without excluding it** (`not port 22`) or you create a feedback loop of output.
> - Captures may contain **credentials, cookies and personal data**; store them securely, share only what is needed, and delete them after the incident. TLS traffic is encrypted, but metadata (IPs, SNI, timing) is visible.

---

## 5. Link Layer: `ethtool` and Interface Counters

```bash
sudo ethtool eth0                    # link detected, speed, duplex, auto-negotiation
sudo ethtool -i eth0                 # driver, firmware version, bus address
sudo ethtool -S eth0 | grep -Ei 'err|drop|miss|discard'     # NIC hardware counters (names vary by driver)
sudo ethtool -g eth0                 # ring buffer sizes (raise with -G rx 4096 if drops under load)
ip -s -c link show eth0              # kernel counters: RX/TX errors, dropped, overrun
```
`Speed: 100Mb/s` or `Duplex: Half` on a gigabit link points to a cable or negotiation problem. Rising `rx dropped` under load often means the ring buffer or the application cannot keep up. Virtual NICs (`virtio`, cloud `ena`/`gve`) expose fewer counters.

---

## 6. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package names | `iproute`, `iputils`, `nmap-ncat`, `tcpdump`, `mtr`, `bind-utils` | `iproute2`, `iputils-ping`, `netcat-openbsd`, `tcpdump`, `mtr-tiny`, `dnsutils` |
| `nc` flavour | `ncat` (nmap) | OpenBSD `nc` |
| Default firewall | `firewalld` (zones) | `ufw` (usually inactive) |
| Mandatory access control | **SELinux** may block a daemon from binding/connecting to non-standard ports | **AppArmor** profiles (e.g. `tcpdump`) |
| Resolver | NetworkManager-written `resolv.conf` | `systemd-resolved` stub (`127.0.0.53`) |
| Where to see denied packets | `journalctl -k`, `nft` counters/logging | `journalctl -k`, `ufw` log in `/var/log/ufw.log` |
| `ping` without root | Works (capabilities / ping group) | Works |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **The service listens on `127.0.0.1` only:** works locally with `curl localhost`, refused from other hosts. Check `ss -tlnp`.
2. **Firewall zones, cloud security groups and NACLs** drop packets silently and look like timeouts. A packet capture on both ends shows where packets stop.
3. **ICMP blocked:** `ping` fails but the service works; or `ping` works while TCP fails. Test the real protocol.
4. **UDP tests lie:** `nc -zu` reports success without a reply. Test with a real client (`dig @server`, `chronyc`, `snmpwalk`) or capture traffic.
5. **Asymmetric routing and reverse-path filtering:** SYN arrives on `eth0`, the reply leaves via `eth1` and is dropped (`net.ipv4.conf.*.rp_filter`). `tcpdump` on the server shows the SYN and the SYN-ACK, but the client never sees it.
6. **Containers/Kubernetes:** a capture on the host with `-i any` sees pod and bridge traffic; to look inside a container's network namespace use `nsenter -t PID -n tcpdump ...` or `ip netns exec` ([[VPN & Overlay Networking]]).
7. **NAT and load balancers:** the client IP you see is the proxy's; `X-Forwarded-For` or the PROXY protocol carries the real one.
8. **Time-wait floods and ephemeral port exhaustion** on proxies and API clients ([[Network Troubleshooting]]).
9. **MTU problems:** small packets work, big ones hang; use `ping -M do -s` and compare MTU on every hop.
10. **DNS is the first suspect:** many "network" outages are resolver or DNS timeouts (see `dig +trace`, `resolvectl query`).
11. **Missing tools in minimal containers:** use `/dev/tcp`, `curl -v`, or a debug sidecar (`nicolaka/netshoot`).
12. **Capture files grow huge or contain secrets** (Section 4). Rotate and clean up.
13. **Offloads confuse captures:** with TSO/GRO enabled `tcpdump` may show packets larger than the MTU or wrong checksums on the sender. This is normal; do not chase it.
14. **Clock differences:** compare logs and captures from several hosts only after checking time sync (`chronyc tracking`).

---

## 8. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `netstat -tulpn`, `ifconfig`, `arp -a`, `route -n` | `ss -tulpn`, `ip a`, `ip neigh`, `ip route` | `net-tools` is deprecated and slower on busy systems |
| `traceroute` + `ping` separately | `mtr -rwn` | Per-hop statistics over time |
| `telnet host port` to test a port | `nc -zv`, `/dev/tcp`, `curl -v telnet://` | `telnet` is often not installed and is insecure |
| `nmap` everywhere | `ss`/`nc` for your own hosts; `nmap` only with authorisation | Scanning can trigger security alerts |
| Copy a `.pcap` and open it in desktop Wireshark | `tcpdump -w` on the server, then Wireshark/`tshark` on your workstation | Keeps servers lean |
| Ad-hoc troubleshooting only | Metrics and tracing: Prometheus node exporter (`node_network_*`), `blackbox_exporter`, eBPF tools (`bpftrace`, `tcpretrans`, `ss -ti`) | Detect and trend problems before users report them |
| Always-on mirror/TAP appliances | Cloud VPC traffic mirroring and flow logs | Same visibility in cloud networks |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Forgetting `-nn` and waiting on DNS lookups, or `-i any` when you needed a specific interface.
> 2. Running `ss -tulpn` without `sudo` and wondering why the process column is empty.
> 3. Treating a failed `ping` as "host down".
> 4. Reading loss at one `mtr` hop as a real outage.
> 5. Trusting `nc -zu` for UDP.
> 6. Capturing without a filter or count and filling `/tmp`.
> 7. Capturing on the wrong side (client vs server) so you cannot tell whether the packet left or arrived.
> 8. Assuming `Connection refused` means the firewall is open.
> 9. Testing from your laptop only: the path from the **application server** is what matters.
> 10. Leaving `.pcap` files with secrets on shared servers.

---

## 10. Hands-On Certification Checklist

- [ ] Run `ss -s`, `sudo ss -tulpn` and `ss -ti` and explain the output (states, addresses, process)
- [ ] Start the lab web server on `127.0.0.1:18080`, show it is reachable locally but **refused** from another host; rebind it to `0.0.0.0` and retry
- [ ] Run `mtr -n -r -c 10 1.1.1.1` and interpret loss/latency; repeat with TCP mode (`-T -P 443`)
- [ ] Test TCP reachability with `nc -zv -w 3` and with Bash `/dev/tcp`; produce all three outcomes (open, refused, timeout) and note the exit codes
- [ ] Capture with `sudo tcpdump -nn -i any -w /tmp/test.pcap port 18080` while running `curl`, then inspect the handshake flags (`[S]`, `[S.]`, `[.]`) offline with `tcpdump -nn -r /tmp/test.pcap`
- [ ] Capture DNS traffic (`udp port 53`) while running `dig example.com` and identify query and response
- [ ] Add a firewall rule that **drops** and one that **rejects** a port; compare client behaviour and the packet capture
- [ ] Read `ethtool eth0` and `ip -s link show eth0`: link speed, duplex, errors
- [ ] Use `lsof -i :PORT` and `ss -tlnp` to identify which process owns a port

---

## 11. Self-Check Questions

> [!question]- 1. What do `-t -u -l -p -n` mean in `ss -tulpn`?
> TCP, UDP, listening only, show process, numeric ports and addresses.

> [!question]- 2. A service shows `127.0.0.1:8080` in `ss`. Why do remote clients get "Connection refused"?
> It only listens on loopback; remote SYNs reach the host but no socket listens on the external address, so the kernel answers with a reset.

> [!question]- 3. How does a timeout look in `tcpdump` compared to a refusal?
> Timeout: repeated `[S]` with no reply. Refusal: `[S]` immediately followed by `[R.]` from the server.

> [!question]- 4. Why is loss at a single `mtr` hop often harmless?
> Routers rate-limit ICMP replies addressed to themselves; if later hops show `0%`, traffic is passing fine.

> [!question]- 5. Why is `nc -zu host 53` unreliable?
> UDP has no handshake; with no reply `nc` assumes open. Use a real DNS query or capture packets.

> [!question]- 6. Which `ss` filter lists established connections to port 443?
> `ss -tn state established '( dport = :443 or sport = :443 )'`.

> [!question]- 7. What does a growing number of `CLOSE-WAIT` sockets usually indicate?
> The local application is not closing sockets after the peer closed (bug or leak).

> [!question]- 8. What does `-nn` do in `tcpdump`?
> No name resolution for hosts and ports: faster, with numeric output.

> [!question]- 9. How do you check a path MTU of 1500 with `ping`?
> `ping -c 3 -M do -s 1472 HOST` (1472 data + 8 ICMP + 20 IP = 1500).

> [!question]- 10. How do you test a TCP port when `nc` is not installed?
> `timeout 3 bash -c '</dev/tcp/HOST/PORT'` and check the exit status.

---

## 12. Advanced (Read After You're Comfortable With Sections 1-11)

> [!info] This section is optional for now
> Kernel counters, capture filters, namespaces and eBPF.

### A1. Kernel TCP counters
```bash
nstat -az | grep -E 'TcpRetransSegs|TcpExtListenOverflows|TcpExtListenDrops|TcpExtTCPTimeouts'
ss -ti dst 10.0.10.25                   # per-connection rtt, retrans, cwnd
cat /proc/net/snmp /proc/net/netstat    # raw counters
```
`nstat -az` shows all counters since boot (including zeros); `nstat` alone shows changes since the last run, which is what you want while reproducing a problem.

### A2. BPF capture filters you will reuse
```bash
'tcp[tcpflags] & tcp-syn != 0 and tcp[tcpflags] & tcp-ack == 0'    # new connection attempts
'icmp[icmptype] == icmp-echoreply'                                   # ping answers
'ip6'                                                                # IPv6 only
'vlan and host 10.0.0.1'                                             # 802.1Q tagged traffic
'greater 1400'                                                       # large packets (MTU investigation)
```

### A3. Capture inside a container or namespace
```bash
sudo nsenter -t "$(podman inspect -f '{{.State.Pid}}' web1)" -n tcpdump -nn -i any port 8080
sudo ip netns exec ns-demo tcpdump -nn -i any
```
Both work because a container is a network namespace ([[VPN & Overlay Networking]], [[Podman]]).

### A4. Modern observability
For recurring problems prefer **continuous measurement** to ad-hoc capture: `node_exporter` NIC and TCP metrics, **blackbox_exporter** probes, `bpftrace`/`bcc` tools (`tcpretrans`, `tcpconnect`, `tcplife`), service meshes with per-request telemetry, and cloud flow logs. Use `tcpdump` for the final proof.

### A5. Decrypting TLS for analysis (when you control the endpoint)
Set `SSLKEYLOGFILE` in the client (curl, Chrome, Firefox) and load the key log into Wireshark to decrypt a capture. Never do this with production secrets on shared machines.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Listening sockets + process | `sudo ss -tulpn` |
| Socket summary | `ss -s` |
| Who connects to port 443 | `ss -tn state established '( sport = :443 )'` |
| TCP internals | `ss -ti dst IP` |
| Which process owns a port | `sudo lsof -i :PORT` |
| Routing decision | `ip route get IP` |
| Reachability | `ping -c 4 IP` · `mtr -n -r -c 20 IP` · `mtr -T -P 443 -n -r IP` |
| Port test | `nc -zv -w 3 HOST PORT` · `timeout 3 bash -c '</dev/tcp/HOST/PORT'` |
| Link status | `sudo ethtool eth0` · `ip -s -c link show eth0` |
| Capture to file | `sudo tcpdump -nn -i any -w /tmp/x.pcap port 443` |
| Read capture | `tcpdump -nn -r x.pcap 'tcp[tcpflags] & tcp-rst != 0'` |
| Only resets | `tcpdump -nn -i any 'tcp[tcpflags] & tcp-rst != 0'` |
| Path MTU | `ping -c3 -M do -s 1472 HOST` |
| DNS check | `dig +short NAME` · `getent hosts NAME` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[Services Running]], [[15 - Troubleshooting]], [[06 - Server Review]]
