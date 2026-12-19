---
title: "Network Visibility & Packet Capture"
parent: "[[S04 - Network Security Monitoring]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Network security monitoring"
  - "SPAN port"
  - "Network tap"
  - "Flow logs"
  - "NetFlow"
  - "NSM lab"
tags: [security, network, nsm, tcpdump, monitoring]
category: Security Roadmap
verified: 2026-12-19
---

# Network Visibility & Packet Capture

**Parent:** [[S04 - Network Security Monitoring]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Endpoints can lie: malware hides processes and clears logs. The network is harder to fool, because every stolen byte and every command from the attacker has to cross it. Network security monitoring (NSM) is collecting that traffic, or summaries of it, in the right places and keeping it long enough to answer "what talked to what, when, and how much". This note covers where and what to collect, and sets up the lab used by the whole spine.

> [!abstract] What you will be able to do after this note
> - Choose between a SPAN port, a network tap, host capture, cloud traffic mirroring and flow logs for a given network
> - Compare full packet capture, protocol logs and flow records by what they answer, cost and keep
> - Capture evidence with `tcpdump` safely (ring buffers, filters, no name lookups) and summarise a capture with `capinfos` and `tshark`
> - Run the spine's lab and record a capture with an attack inside it

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.4 Security alerting and monitoring (data sources), 4.9 Data sources (packet captures, NetFlow) |
> | **CompTIA CySA+ (CS0-003)** | 1.1 System and network architecture concepts, 1.3 Tools (Wireshark, tcpdump) |
> | **Blue Team Level 1** | Network analysis domain |

---

## 1. Where to Collect

> [!model] Mental model: put the microphone where conversations cross
> A sensor only hears traffic that passes it. Traffic between the internet and your network crosses the firewall; traffic between two servers in the same rack may never leave the switch. Decide which conversations matter (internet egress, the data centre core, the DCs, the cloud VPCs), then place sensors where those conversations meet.

| Method | How it works | Good for | Watch out |
| :--- | :--- | :--- | :--- |
| **SPAN / port mirroring** | The switch copies packets from ports or VLANs to a monitor port | Quick, no new hardware | The switch drops copies under load; it can change timing; the mirror port can be oversubscribed |
| **Network tap** | A passive device in the cable copies every packet | Complete, reliable evidence; no switch config | Hardware cost; one tap per link |
| **Packet broker** | Aggregates taps and SPANs, filters and load-balances to several tools | Large networks | Cost and one more thing to run |
| **Host capture** | `tcpdump` or an agent on the machine itself | Cloud VMs, containers, one suspicious host | The host may be compromised; costs CPU |
| **Cloud traffic mirroring** | AWS VPC Traffic Mirroring, Azure virtual network TAP, Google Packet Mirroring | Full packets in the cloud | Per-hour cost, not every instance type supported |
| **Flow logs** | AWS VPC Flow Logs, Azure VNet flow logs, Google VPC Flow Logs; NetFlow or IPFIX from routers | Who talked to whom, everywhere, cheaply | No content; sampled on some devices |

Typical placements: **inside the firewall** at internet egress (sees real internal addresses before NAT), at the **data centre or cloud core**, in front of **domain controllers and critical servers**, and **between network zones** (users, servers, OT).

**East-west** traffic (inside the network, between machines) is where lateral movement happens. Most networks see only north-south traffic (in and out of the internet), which is why attackers moving from PC to server go unseen. See [[Firewall & Packet Filtering]] and [[VPC Networking on AWS]] for the network side.

**Practice:**
- [ ] Draw your homelab network and mark where a sensor would see internet traffic, and where it would see traffic between your VMs
- [ ] Find out whether your home router or switch supports port mirroring

---

## 2. What to Collect

> [!model] Mental model: three levels of detail
> **Full packet capture (PCAP)** keeps every byte: perfect evidence, huge storage. **Protocol logs** (Zeek, Suricata EVE) keep one line per connection, DNS query, HTTP request or TLS handshake: a few percent of the size, enough for most investigations. **Flow records** keep only addresses, ports, times and byte counts: tiny, cheap, kept for months. Real SOCs keep all three, for different lengths of time.

| Data | Answers | Size (rough, per 1 Gbit/s link) | Typical retention |
| :--- | :--- | :--- | :--- |
| Full PCAP | Exactly what was sent, file contents, payloads | About 10 TB a day at full load | Days, or only selected traffic |
| Zeek / Suricata logs | Which domain, which URL, which certificate, which file, which alert | A few percent of PCAP | 30 to 90 days or more |
| Flow (NetFlow, IPFIX, VPC flow logs) | Who talked to whom, when, how much | Far smaller again | Months to a year |

Storage arithmetic is worth doing once: 1 Gbit/s is 125 MB per second, 450 GB per hour, close to 11 TB per day at full load. That is why full capture usually covers a rolling window of a few days, or only specific hosts, and why logs and flows carry most investigations.

**Encryption** changed what full capture gives you: most traffic is TLS, so a PCAP shows the handshake but not the content. Metadata (who, when, how much, which server name, which client fingerprint) is still there, and it is often enough. See [[Encrypted Traffic Analysis]].

**Practice:**
- [ ] Work out how many days of full capture a 4 TB disk holds for a link averaging 200 Mbit/s
- [ ] Explain why a SOC would rather keep 90 days of Zeek logs than 3 days of PCAP

---

## 3. Capturing Evidence with tcpdump

> [!model] Mental model: record first, analyse later
> On a live incident, capture to a file and analyse it elsewhere. A file can be re-read, shared, filtered differently and kept as evidence; text on a terminal cannot. Filters reduce volume, but never filter away what you might need: when in doubt, capture more and filter when reading.

You met `tcpdump` and Wireshark for troubleshooting in [[Packet Analysis]]. For security capture, a few habits matter:

```bash
# capture everything on eth0 into 100 MB files, keeping the last 20 (a 2 GB ring)
sudo tcpdump -i eth0 -n -s 0 -C 100 -W 20 -w /var/capture/ring.pcap

# one file per hour, named by time
sudo tcpdump -i eth0 -n -s 0 -G 3600 -w '/var/capture/%Y%m%d-%H%M.pcap'

# only one suspicious host, and not your own SSH session
sudo tcpdump -i eth0 -n -s 0 -w host-07.pcap 'host 10.0.4.7 and not port 22'
```

| Option | Why |
| :--- | :--- |
| `-n` | No DNS lookups: faster, and no lookups that tip off an attacker watching their DNS server |
| `-s 0` | Whole packets (the default on modern versions, but be explicit) |
| `-w file` | Raw packets to a file, not text |
| `-C` / `-W` | Ring buffer by size and number of files |
| `-G` | Rotate by seconds |
| `-r file` | Read a capture back, with any filter |

BPF filters can look inside headers. Two from the lab below: DNS queries only (the QR bit in the DNS header is 0), and TCP packets with the SYN flag:

```bash
tcpdump -r out/lab.pcap -nn -c 3 'udp port 53 and udp[10] & 0x80 = 0'
tcpdump -r out/lab.pcap -nn -c 4 'tcp[tcpflags] & tcp-syn != 0 and host 172.28.0.53'
```

Summaries before you dive in:

```bash
capinfos out/lab.pcap                    # size, packets, duration
tshark -r out/lab.pcap -q -z conv,ip     # conversations by address pair, with bytes each way
tshark -r out/lab.pcap -q -z io,phs      # protocol hierarchy: what kinds of traffic
```

**Handle captures as evidence and as sensitive data**: they can contain passwords, personal data and session cookies. Record when and where you captured, hash the file (`sha256sum`), and store it with restricted access. Capture only with permission and within your organisation's rules.

**Practice:**
- [ ] Capture 30 seconds on your own machine while opening a website, then find your DNS query and the TLS handshake with `tcpdump -r`
- [ ] Write a ring buffer command that keeps 24 hourly files

---

## 4. The Lab for This Spine

> [!model] Mental model: a small network with an attack inside it
> To learn detection you need traffic where you know the truth. The lab is a Docker network where a victim machine browses a web shop while an attacker scans the network, runs a beacon, smuggles a file out through DNS and uploads an archive. A sensor records everything. You then find each step with the tools of this spine, and you can check your answers against the script.

The lab lives in the repository under `lab/nsm/`. You need Docker (Docker Desktop, or Docker Engine on Linux), `jq`, Python 3 and, for this note, `tcpdump`, `capinfos` and `tshark` (`sudo apt install tcpdump wireshark-common tshark` on Ubuntu).

| Machine | Address | Role |
| :--- | :--- | :--- |
| victim | 172.28.0.10 | Runs the scenario in `victim.sh` |
| web | 172.28.0.20 | The shop, HTTP and HTTPS, `www.shop.example` |
| dns | 172.28.0.53 | The lab's DNS server |
| c2 | 172.28.0.66 | The attacker's server, `update.cdn-check.example` |
| sensor | the victim's interface | `tcpdump` writing `out/lab.pcap`, like a tap in front of the victim |

```bash
cd lab/nsm
./run.sh            # records out/lab.pcap; takes about 4 minutes
```

The scenario, in `victim.sh`, mixes normal browsing with four attacker activities. Try to find them yourself before reading the scenario: the rest of the spine walks through each one with Zeek, Suricata, TLS metadata and hunting.

The traffic stays inside Docker's network on your computer. The containers run as root, so on Linux remove the output with `sudo rm -rf out` when you are done.

**Practice:**
- [ ] Run the lab and summarise the capture with `capinfos` and the two `tshark -z` commands
- [ ] From the conversation table alone, say which address you would look at first, and why

---

## 5. What You Will Stumble Upon at Work

- **"Do we even have packet capture?"** Often only firewall logs and maybe flow logs. Knowing what each can and cannot answer is the first step in any network investigation.
- **SPAN ports dropping packets** on busy links, so a capture looks like the attack "stopped": check the sensor's drop counters.
- **A sensor that only sees the internet edge**, so lateral movement is invisible.
- **Cloud VPC flow logs** as the only network data for cloud workloads; learn their fields (`srcaddr`, `dstaddr`, `dstport`, `bytes`, `action`).
- **Legal and privacy rules** about capturing employee traffic, especially in the EU: captures need a purpose, limited retention and access control.
- **Commercial NDR products** (Corelight, ExtraHop, Vectra, Darktrace) that run Zeek-like analysis and machine-learning detections on top of the same data.

---

## Read the Output

Real output from the lab capture. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `tshark -q -z conv,ip` on the capture. Which conversation stands out?
> ```text
>                                                |       <-      | |       ->      | |     Total     |    Relative    |   Duration   |
>                                                | Frames  Bytes | | Frames  Bytes | | Frames  Bytes |      Start     |              |
> 172.28.0.10          <-> 172.28.0.53              243 22 kB         243 23 kB         486 45 kB         4.604981000       235.7868
> 172.28.0.10          <-> 172.28.0.66              157 61 kB         208 3042 kB       365 3103 kB       4.605992000       235.7901
> 172.28.0.10          <-> 172.28.0.20              155 38 kB         159 17 kB         314 55 kB         4.606008000        18.1742
> ```
> The `->` columns count traffic from the left address to the right one. The victim (`.10`) sent **3042 kB to `.66`** and received only 61 kB back: data going out, not coming in, which is the shape of an upload or exfiltration. The conversation also lasts the whole capture (235 seconds), like something that keeps checking in. By contrast, the shop (`.20`) was used for 18 seconds and sent more than it received, like normal browsing. Start with `.66`.

> [!output] `tcpdump -nn 'tcp[tcpflags] & tcp-syn != 0 and host 172.28.0.53'`. What is this?
> ```text
> 11:29:54.049661 IP 172.28.0.10.63882 > 172.28.0.53.554: Flags [S], seq 1949181708, win 1024, options [mss 1460], length 0
> 11:29:54.049741 IP 172.28.0.10.63882 > 172.28.0.53.135: Flags [S], seq 1949181708, win 1024, options [mss 1460], length 0
> 11:29:54.049765 IP 172.28.0.10.63882 > 172.28.0.53.23: Flags [S], seq 1949181708, win 1024, options [mss 1460], length 0
> 11:29:54.049789 IP 172.28.0.10.63882 > 172.28.0.53.1723: Flags [S], seq 1949181708, win 1024, options [mss 1460], length 0
> ```
> A **SYN port scan**: SYN packets to many different ports (RTSP 554, RPC 135, Telnet 23, PPTP 1723) within microseconds. The details give away the tool: the same source port and the same sequence number on every packet, a window of 1024 and only the MSS option. A real operating system picks a new port and sequence number per connection and sends more options. This is Nmap's `-sS` scan, crafting raw packets.

> [!output] `capinfos` on the capture:
> ```text
> Number of packets:   1206
> File size:           3225 kB
> Data size:           3206 kB
> Capture duration:    240.396091 seconds
> Average packet size: 2658.81 bytes
> ```
> Four minutes, 1206 packets, 3.2 MB. The average packet size of 2658 bytes is larger than a normal Ethernet frame (1500 bytes): the capture was taken on the machine's own (virtual) interface, before segmentation offload split large TCP segments into wire-size packets, so the largest frames are 65,226 bytes. Sensors on a tap or SPAN see real wire-size packets of at most about 1500 bytes. One large transfer makes up almost all of the bytes.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a SPAN port and a network tap?
> A SPAN port is a switch copying traffic to a monitor port, which can drop packets under load; a tap is a passive device in the cable that copies every packet.

> [!question]- 2. What is east-west traffic, and why does it matter?
> Traffic between machines inside the network. Lateral movement happens there, and sensors at the internet edge do not see it.

> [!question]- 3. What does a flow record contain, and what does it not?
> Addresses, ports, protocol, times and byte and packet counts; no payload, no domain names, no URLs.

> [!question]- 4. Why keep protocol logs longer than full packet capture?
> They are a small fraction of the size and answer most questions (which domain, URL, certificate, file), so you can keep months instead of days.

> [!question]- 5. Roughly how much data does a fully loaded 1 Gbit/s link produce per day?
> About 11 TB (125 MB per second).

> [!question]- 6. Why use `-n` when capturing during an incident?
> No DNS lookups: faster, and no reverse lookups that an attacker could see on their own DNS server.

> [!question]- 7. What do `-C 100 -W 20` do together?
> A ring buffer of 20 files of 100 MB each; the oldest file is overwritten.

> [!question]- 8. Why capture inside the firewall rather than outside?
> Inside, you see the real internal addresses before NAT, so you can tell which machine did what.

> [!question]- 9. What still has value in a capture of TLS traffic?
> Timing, addresses, byte counts, the server name (SNI), the client fingerprint and, in TLS 1.2, the certificate.

> [!question]- 10. Why treat a capture file as sensitive?
> It can contain passwords, cookies and personal data, and it may be evidence, so it needs restricted access, a hash and a record of where it came from.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Ring buffer capture | `tcpdump -i eth0 -n -s 0 -C 100 -W 20 -w ring.pcap` |
| Hourly files | `tcpdump -i eth0 -n -G 3600 -w '%Y%m%d-%H%M.pcap'` |
| Read with a filter | `tcpdump -r file.pcap -nn 'host 10.0.0.5 and port 443'` |
| DNS queries only | `'udp port 53 and udp[10] & 0x80 = 0'` |
| SYN packets | `'tcp[tcpflags] & tcp-syn != 0'` |
| Capture summary | `capinfos file.pcap` |
| Conversations | `tshark -r file.pcap -q -z conv,ip` |
| Protocol mix | `tshark -r file.pcap -q -z io,phs` |
| 1 Gbit/s | 125 MB/s, about 11 TB a day |
| Lab | `cd lab/nsm && ./run.sh` |

---

## Connections

- **Parent:** [[S04 - Network Security Monitoring]]
- **Related:** [[Packet Analysis]], [[Firewall & Packet Filtering]], [[Zeek Network Logs]], [[VPC Networking on AWS]], [[Encrypted Traffic Analysis]]
