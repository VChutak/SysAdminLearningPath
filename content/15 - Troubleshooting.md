---
title: "15 - Troubleshooting"
parent: "[[Linux Roadmap]]"
order: 15
status: core-concept
tags: [devops, linux, troubleshooting, icmp, ping, traceroute, ss, netstat, tcpdump, packet-analysis]
category: Linux Roadmap
outcome: "Troubleshoot methodically from the bottom up: isolate whether a problem is the network, the service, the disk or the application, and prove it."
---

# 15 - Troubleshooting

**Parent:** [[Linux Roadmap]] | **Previous:** [[17 - Shell Programming|14 - Shell Programming]] | **Next:** [[16 - Containerization]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> When an application reports *"Connection timed out"* or *"Connection refused"*, systematic bottom-up network and system troubleshooting isolates whether the fault is local socket binding, DNS resolution, a [[Firewall]] drop, asymmetric routing, or a slow backend service—without guesswork.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[ICMP]]: Explain what ICMP is for, and why it carries no application data
1. [[ping]]: Read `ping` output, especially **`mdev`** and loss, and draw the right conclusion
1. [[Traceroute]]: Explain how increasing **TTL** values reveal each hop
1. [[netstat & ss]]: List **listening** sockets with their processes (`ss -tulpn`) and read the columns
1. [[Packet Analysis]]: Capture traffic with **`tcpdump`** and read TCP flags (`[S]`, `[S.]`, `[.]`, `[P.]`, `[F.]`, `[R]`) to follow a handshake
1. [[Network Troubleshooting]]: Start from the **error message** and choose the right runbook
1. [[Network Diagnostics & Packet Capture]]: Pick the right tool for each layer and read its output
1. [[Using top & htop]]: Read the **header of `top`** line by line: uptime, load average, task states, CPU buckets, memory and swap
1. [[Diagnosing System Issues]]: Run the 60-second triage in order and say what each command rules in or out

## 1. Layer-by-Layer Network Troubleshooting Workflow

Test connectivity methodically from **Layer 3 (IP/ICMP) → Path Routing → Layer 4 (TCP/UDP Sockets) → Layer 7 (Packet Capture)**:

### 1. ICMP & `ping` (Layer 3 Reachability & Packet Loss)
```bash
# Send 5 ICMP Echo Requests with 0.2s interval to verify basic IP reachability & RTT latency
ping -c 5 -i 0.2 10.0.2.15

# Test Path MTU Discovery (PMTU) — critical for diagnosing VPN / Overlay / VXLAN blackholes!
ping -M do -s 1472 10.0.2.15
```
*(Note: Many cloud Security Groups and load balancers block ICMP (`ping`), so a failed `ping` does not always mean TCP port `443` is down—always follow up with a TCP check like `nc -zv <host> 443` or `curl`!)*

### 2. `traceroute` & `mtr` (Hop-by-Hop Path & Latency Diagnostics)
```bash
# Trace network hops using TCP SYN packets (-T) on port 443 (bypasses ICMP-blocking firewalls!)
sudo traceroute -T -p 443 api.example.com

# Continuous live ping + traceroute combined (best tool for spotting intermittent hop packet loss)
mtr -rwzbc 50 api.example.com
```

### 3. `ss` & `netstat` (Local Sockets, Ports & TCP Connection States)
Modern Linux replaces legacy `netstat` (from `net-tools`) with **`ss`** (*Socket Statistics* from `iproute2`), which reads kernel socket tables directly and runs orders of magnitude faster on busy servers:

```bash
# List all listening (-l) TCP (-t) and UDP (-u) ports with numeric addresses (-n) & process PIDs (-p)
sudo ss -tulpn

# Summarize total TCP sockets by state (ESTABLISHED, TIME-WAIT, SYN-RECV, CLOSE-WAIT)
ss -s

# Inspect active TCP connections on port 443 along with timer & congestion metrics
ss -tin dst :443
```

| TCP State Anomaly | What It Tells You Immediately |
| :--- | :--- |
| **Hundreds of `SYN-RECV`** | Possible SYN flood attack or asymmetric routing / firewall dropping return ACKs |
| **Thousands of `CLOSE-WAIT`** | **Application bug:** remote client closed the connection, but your local app forgot to close its socket file descriptor! |
| **Thousands of `TIME-WAIT`** | High connection churn without HTTP `Keep-Alive` connection pooling (may exhaust ephemeral ports) |

---

## 2. Packet Analysis (`tcpdump` & Wireshark)

When logs and metrics disagree on whether a request ever reached the server—or which side reset (`RST`) a TLS handshake—capture live packets on the wire with **`tcpdump`**:

```bash
# Capture HTTP/HTTPS packets on eth0 for a specific host (-n disables slow DNS lookups)
sudo tcpdump -i eth0 -nn host 10.0.2.15 and port 443

# Capture ASCII/Hex payload (-A) of unencrypted internal HTTP traffic on loopback
sudo tcpdump -i lo -nn -A port 8080

# Write full raw packets (-s 0) to a .pcap file to inspect visually in Wireshark locally!
sudo tcpdump -i any -s 0 -nn port 5432 -w /tmp/db-capture.pcap
```

### Reading `tcpdump` TCP Flags at a Glance
- **`[S]` (`SYN`):** Connection initiation packet
- **`[S.]` (`SYN-ACK`):** Target server accepted connection (port is open!)
- **`[R.]` (`RST-ACK`):** Target actively rejected connection (`Connection refused` — nothing listening on that port)
- *(Repeated `[S]` with zero `[S.]` replies)*: Packet silently dropped by [[Firewall]], Security Group, or blackhole route (`Connection timed out`)

---

## 3. Hands-On Checklist
- [ ] Run `sudo ss -tulpn` and `ss -s` to audit every listening port and TCP state summary on a Linux host
- [ ] Use `mtr` or `sudo traceroute -T -p 443` to trace the network path to an external endpoint
- [ ] Capture traffic with `sudo tcpdump -i any -nn port 80 -w /tmp/test.pcap` while running `curl`, then inspect the three-way handshake (`[S]`, `[S.]`, `[.]`)

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[17 - Shell Programming|14 - Shell Programming]] | **Next:** [[16 - Containerization]]
- **Related Notes:** [[13 - Networking]], [[Firewall]], [[DNS & Name Resolution|DNS]], [[SSH & Tunneling|SSH]], [[06 - Server Review]]
