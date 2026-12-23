---
title: "Reconnaissance & Scanning From Both Sides"
parent: "[[S13 - Offensive Basics for Defenders]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "reconnaissance"
  - "port scanning"
  - "SYN scan"
  - "detecting scans"
  - "OSINT"
tags: [security, offensive, reconnaissance, nmap, scanning, detection]
category: Security Roadmap
verified: 2026-12-23
---

# Reconnaissance & Scanning From Both Sides

**Parent:** [[S13 - Offensive Basics for Defenders]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Every attack starts by finding out what is there. This note runs the classic first steps against your own lab host, then looks at them from the target's side: what the packets show, what the services wrote to their logs, and what nobody saw at all. You already used nmap for inventory in [[Asset Discovery & Vulnerability Scanning]]; here the point is how reconnaissance looks to the defender and what it gives the attacker.

> [!abstract] What you will be able to do after this note
> - Explain passive and active reconnaissance, and what your organisation leaks without being scanned
> - Run and read SYN, connect and version scans against a lab host, within scope
> - Recognise a half-open SYN scan in a packet capture, and know why services never log it
> - Read the traces a version scan leaves in application logs
> - Decide what to detect and what to reduce: noise you cannot stop versus exposure you can

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.4 indicators of malicious activity; 4.3 vulnerability scanning and reconnaissance |
> | **CompTIA CySA+ (CS0-003)** | 1.2 network indicators (scans) |
> | **eJPT** | Host and network reconnaissance |

---

## 1. Passive Reconnaissance: What You Leak Anyway

> [!model] Mental model: casing the building from the street
> Before anyone touches a door handle, they can read the signs, count the cameras and note when the guard changes shift. None of that shows up in your logs.

Passive reconnaissance collects information without sending anything to your systems:

- **DNS and certificates**: Certificate Transparency logs (crt.sh) list every public TLS certificate, and with it host names such as `vpn.`, `jira.`, `test-old.`
- **Internet-wide scan engines**: Shodan, Censys and similar have already scanned your addresses and keep the banners and versions
- **People and jobs**: LinkedIn shows names and roles for phishing; job adverts reveal the technology stack ("experience with FortiGate and Citrix")
- **Code and leaks**: public repositories with configuration, keys, internal host names ([[Signed Commits & Secret Scanning]]); breach data with reused passwords

You cannot detect passive reconnaissance, so you **reduce what it finds**: inventory your public footprint the same way (search your own domains in CT logs and Shodan), remove old hosts, and keep management interfaces off the internet. Doing this regularly is called attack surface management.

**Practice:**
- [ ] Look up a domain you own (or your school's) on crt.sh and list host names that surprise you
- [ ] Write down three things a job advert from your target employer reveals about its technology

---

## 2. Active Scanning: The Lab

> [!model] Mental model: knocking on every door
> A port scan knocks on each door and notes which ones answer. A version scan opens the doors that answered and asks who is there.

From the scanner container, within the scope enforced by `scan.sh` ([[Engagements, Scope & Test Types]]):

```bash
./capture.sh start
./scan.sh 10.88.0.10 -sS -p- --open      # SYN scan of all 65,535 TCP ports
./capture.sh stop
python3 scanview.py                      # the target's view of it
```

- **`-sS` SYN ("half-open") scan**: sends a SYN; a SYN-ACK means open, a RST means closed; the scanner never completes the handshake (its kernel sends RST). Needs raw-socket privileges; the default for root.
- **`-sT` connect scan**: completes every handshake through the normal socket API. No privileges needed, more visible.
- **`-sV` version detection**: connects to open ports and matches what they say against fingerprints.
- **`-sU` UDP scan**: slow and unreliable, but finds DNS, SNMP and other UDP services that TCP scans miss.

On the lab network, a full SYN scan of web01 took under a second and found two open ports: 22 (SSH) and 80 (HTTP). On the internet, scanners like masscan cover all IPv4 addresses in minutes: **every** public address is scanned many times a day.

**Practice:**
- [ ] Run the SYN scan and the version scan in the lab and save both outputs
- [ ] Run `./scan.sh 10.88.0.10 -sT -p 22,80` and compare the packet view with the SYN scan's

---

## 3. What the Target Sees

> [!model] Mental model: the doorbell camera versus the guest book
> The camera (packet capture, firewall logs) sees everyone who knocks. The guest book (application logs) only records those who came in and spoke.

`scanview.py` reads the capture taken on web01's interface:

- **65,537 packets in 0.6 seconds** from one source, SYNs to 65,535 distinct ports, 65,533 RSTs back (closed), 2 SYN-ACKs (open)
- After each SYN-ACK, the source sent a **RST, not an ACK**: the signature of a half-open scan
- **sshd logged nothing**: the handshake never completed, so the SSH server never saw a client

The version scan is the opposite: few packets, but completed connections, so the services wrote it down:

- sshd: `Connection closed by 10.88.0.5 port 46694` (a client connected, read the banner, and left)
- nginx: requests for `/nmaplowercheck1798002913`, `/HNAP1`, `/evox/about`, `POST /sdk`, with the user agent `Nmap Scripting Engine`

The last point is a lesson in scope rules: `-sV` uses NSE scripts from the "version" category internally, so a "no `--script`" rule did not stop scripts from running. Know your tools before you write rules about them.

**Practice:**
- [ ] Run `python3 scanview.py --logs` after a version scan and find the nmap fingerprint in nginx's log
- [ ] Explain why a SYN scan can be invisible to every application log and still be detected

---

## 4. Detecting and Reducing Scans

> [!model] Mental model: weather, not burglary
> Internet scanning is weather: constant, and mostly not about you. A scan from *inside* your network is a burglar already in the building.

What to detect:

- **External scans of your public addresses**: expected noise. Count them, block abusive sources at the edge if you like, but do not page anyone. What matters is what the scans find
- **Internal scans** (one host touching many ports or many hosts): high value, because a workstation scanning the server network is often a compromised machine or an intruder exploring. Detect with NSM (Zeek's scan detection, Suricata thresholds, [[Suricata IDS & Rules]]), firewall logs, or EDR network events
- **Scanner fingerprints** in web logs: nmap, Nikto, sqlmap and nuclei leave recognisable user agents and paths ([[Web Attacks in Logs & the OWASP Top 10]]); real attackers change them, lazy ones do not

What to reduce, because attackers use it:

- **Open ports**: every listening service is attack surface; close or firewall what is not needed ([[Firewall & Packet Filtering]])
- **Banners**: the version scan read `OpenSSH 9.6p1 Ubuntu 3ubuntu13.20` and `nginx 1.24.0 (Ubuntu)`, enough to look up known vulnerabilities. Hiding versions (`server_tokens off` in nginx) slows lazy attackers; **patching** is what actually helps
- **Management interfaces**: SSH, RDP, admin panels and VPN portals belong behind a VPN or an allowlist, not on the open internet

**Practice:**
- [ ] Write a detection idea for "one internal host connects to more than 100 ports on another host within a minute": which log source, which threshold
- [ ] Set `server_tokens off;` on web01's nginx, reload, and run the version scan again: what changed, what did not?

---

## 5. Reconnaissance Inside: Enumeration

> [!model] Mental model: the burglar reads the floor plan
> Once inside, an attacker does not scan blindly; they ask the systems, which answer politely.

After the first foothold, reconnaissance moves inside: `id`, `uname -a`, `cat /etc/passwd`, `ip addr`, `ss -tlnp`, `sudo -l` on Linux; `whoami /all`, `net group "Domain Admins" /domain`, BloodHound-style queries against Active Directory ([[AD Attack Paths]]). These commands are ordinary, which is why they are hard to alert on: administrators run them all day. The [[Purple Teaming & Detection Testing]] note measures this directly: discovery tests ran, and no rule fired. Defenders handle enumeration with:

- **Correlation**: many discovery commands from one session in a short time, especially from a web server's user or a new account
- **Context**: who runs `net group /domain` from a finance laptop?
- **Hunting** rather than alerting ([[Threat Hunting Method & Living off the Land]])
- **Deception**: honey accounts and canary tokens that nobody legitimate touches

**Practice:**
- [ ] List five Linux discovery commands and decide for each whether alerting on it alone would be useful
- [ ] Describe a honey account and the single alert that makes it valuable

---

## 6. What You Will Stumble Upon at Work

- **Firewall dashboards full of blocked scans**: normal; the question is what is *allowed* through
- **External attack surface reports** from vendors or your own Shodan searches: old test servers, forgotten VPN portals, exposed admin panels
- **Vulnerability scanner traffic** that looks like an attack: deconflict with the scanning schedule ([[S08 - Vulnerability Management]])
- **An internal host scanning**: often a misconfigured monitoring tool, sometimes an intruder; investigate every time

---

## Read the Output

Real output from the `lab/purple/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./scan.sh 10.88.0.10 -sS -p- --open`
> ```text
> Nmap scan report for web01.purple-lab (10.88.0.10)
> Host is up (0.0000060s latency).
> Not shown: 65533 closed tcp ports (reset)
> PORT   STATE SERVICE
> 22/tcp open  ssh
> 80/tcp open  http
> # Nmap done at Wed Dec 23 05:14:58 2026 -- 1 IP address (1 host up) scanned in 0.85 seconds
> ```
> > [!note]- What it means
> > All 65,535 TCP ports in under a second: 65,533 answered with a reset (closed), two are open. The SERVICE column is only nmap's guess from the port number (22 is usually SSH); it has not talked to the services yet. From an attacker's view this is the shortlist; from yours, it is the exposure: two services, each needing a reason to exist and a patch level.

> [!output] `python3 scanview.py` after the SYN scan
> ```text
> source 10.88.0.5: 65537 packets to 10.88.0.10 in 0.6 s
>   SYN probes to 65535 distinct ports
>   answered SYN-ACK (open): 22, 80
>   answered RST (closed): 65533 ports
>   source reset after SYN-ACK: 2 times; plain ACKs: 0
>   pattern: half-open SYN scan: the source never completes a handshake it does not need
> ```
> > [!note]- What it means
> > The target's view: one source touching every port in 0.6 seconds is unmistakably a scan. The key detail is "reset after SYN-ACK: 2, plain ACKs: 0": for the two open ports the scanner answered the server's SYN-ACK with RST instead of completing the handshake. That is why sshd logged nothing: no connection ever reached it. Only a network view (capture, firewall, NSM) sees this scan.

> [!output] `./scan.sh 10.88.0.10 -sV -p 22,80`
> ```text
> PORT   STATE SERVICE VERSION
> 22/tcp open  ssh     OpenSSH 9.6p1 Ubuntu 3ubuntu13.20 (Ubuntu Linux; protocol 2.0)
> 80/tcp open  http    nginx 1.24.0 (Ubuntu)
> Service Info: OS: Linux; CPE: cpe:/o:linux:linux_kernel
> ```
> > [!note]- What it means
> > The version scan talked to both services. SSH announces its exact Ubuntu package revision in its banner; nginx announced its version in the HTTP Server header. With these an attacker looks up known vulnerabilities in minutes, and so should you, with a vulnerability scanner and your patch status. Hiding banners slows lazy attackers; only patching removes the risk.

> [!output] `python3 scanview.py --logs` after the version scan (excerpt)
> ```text
> 2026-12-23T05:15:07+00:00 web01 sshd[842]: Connection closed by 10.88.0.5 port 46694
> 10.88.0.5 - - [23/Dec/2026:05:15:13 +0000] "GET /nmaplowercheck1798002913 HTTP/1.1" 404 162 "-" "Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)"
> 10.88.0.5 - - [23/Dec/2026:05:15:13 +0000] "POST /sdk HTTP/1.1" 404 162 "-" "Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)"
> 10.88.0.5 - - [23/Dec/2026:05:15:13 +0000] "GET /HNAP1 HTTP/1.1" 404 162 "-" "Mozilla/5.0 (compatible; Nmap Scripting Engine; https://nmap.org/book/nse.html)"
> ```
> > [!note]- What it means
> > This time the services noticed. sshd recorded a client that connected and left without logging in (it read the banner). nginx recorded probes for paths no real visitor asks for, with nmap's own user agent: NSE scripts that `-sV` ran although the engagement forbade `--script`. These are easy detections for unsophisticated scanning, and a lesson that tools do more than their options suggest.

---

## Self-Check Questions

> [!question]- 1. What is passive reconnaissance, and how do you defend against it?
> Collecting information without touching your systems (CT logs, Shodan, LinkedIn, code leaks); you cannot detect it, so you reduce and monitor your public footprint.

> [!question]- 2. How does a SYN scan decide that a port is open or closed?
> SYN-ACK in reply means open, RST means closed; no reply usually means filtered.

> [!question]- 3. Why did sshd log nothing during the SYN scan?
> The scanner answered the SYN-ACK with RST, so no connection reached the application.

> [!question]- 4. What does a connect scan (`-sT`) do differently, and when is it used?
> It completes full handshakes through normal sockets; used without raw-socket privileges, and it is more visible in logs.

> [!question]- 5. Why did a version scan show up in nginx's log despite "no --script" in scope?
> `-sV` runs NSE version-category scripts internally.

> [!question]- 6. Which matters more to alert on, an external scan or an internal one, and why?
> Internal: external scans are constant noise; an internal scan often means a compromised host or intruder.

> [!question]- 7. Does hiding banners fix a vulnerable version?
> No; it slows lazy attackers, but patching removes the risk.

> [!question]- 8. Why are internal discovery commands hard to alert on?
> Administrators use them constantly; detection needs correlation, context, hunting or deception.

> [!question]- 9. Name three sources that see network scans.
> Packet capture, firewall logs, NSM tools such as Zeek or Suricata, EDR network events.

> [!question]- 10. What is attack surface management?
> Regularly inventorying and reducing what you expose publicly, using the same sources attackers use.

---

## Quick Cheat Sheet

| Goal | Command or rule |
| :--- | :--- |
| Host discovery | `nmap -sn RANGE` |
| SYN scan, all ports | `nmap -sS -p- --open HOST` |
| Connect scan | `nmap -sT -p PORTS HOST` |
| Versions | `nmap -sV -p PORTS HOST` |
| Capture on the target | `./capture.sh start` / `stop` |
| Target's packet view | `python3 scanview.py` |
| What services logged | `python3 scanview.py --logs` |
| Half-open signature | RST from the scanner after SYN-ACK |
| Reduce exposure | Close ports, VPN for management, patch, `server_tokens off` |

---

## Connections

- **Parent:** [[S13 - Offensive Basics for Defenders]]
- **Previous:** [[Engagements, Scope & Test Types]]
- **Next:** [[Privilege Escalation Paths & How to Close Them]]
- **Related:** [[Asset Discovery & Vulnerability Scanning]], [[Suricata IDS & Rules]], [[Network Visibility & Packet Capture]], [[Firewall & Packet Filtering]], [[AD Attack Paths]], [[Web Attacks in Logs & the OWASP Top 10]]
