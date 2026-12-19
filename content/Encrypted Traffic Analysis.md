---
title: "Encrypted Traffic Analysis"
parent: "[[S04 - Network Security Monitoring]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "JA4"
  - "JA3"
  - "TLS fingerprinting"
  - "SNI"
  - "Encrypted Client Hello"
  - "TLS inspection"
  - "DNS over HTTPS"
tags: [security, network, nsm, tls, fingerprinting]
category: Security Roadmap
verified: 2026-12-19
---

# Encrypted Traffic Analysis

**Parent:** [[S04 - Network Security Monitoring]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Most traffic, malicious or not, is encrypted with TLS. You cannot read the content, but encryption does not hide everything: who connected, when, how often, how much, which server name was asked for, how the client builds its handshake, and (in older TLS) which certificate the server showed. This note covers what is still visible, how to fingerprint clients with JA4, what to look for in certificates, and what is taking that visibility away.

> [!abstract] What you will be able to do after this note
> - List what a sensor can and cannot see in TLS 1.2, TLS 1.3, QUIC and DNS over HTTPS
> - Extract the server name, versions and JA4 fingerprints from a capture with `tshark` and Zeek
> - Read a JA4 fingerprint and explain why it identifies a client program better than its User-Agent
> - Spot certificate red flags, and explain Encrypted Client Hello and TLS inspection with their trade-offs

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 1.4 Cryptographic solutions (TLS, certificates), 4.4 Monitoring |
> | **CompTIA CySA+ (CS0-003)** | 2.x Analysing network indicators |
> | **Blue Team Level 1** | Network analysis domain |

---

## 1. What Encryption Hides, and What It Does Not

> [!model] Mental model: a sealed envelope still has an address and a postmark
> TLS seals the letter, but the envelope is outside the seal: the addresses, the size, the time it was sent, and how often letters go to the same place. The ClientHello, the first message of every TLS connection, is also sent before encryption starts, so it shows the requested server name and the exact way the client program builds its handshake.

| Visible to a passive sensor | TLS 1.2 | TLS 1.3 | QUIC (HTTP/3) |
| :--- | :--- | :--- | :--- |
| Addresses, ports, timing, byte counts | Yes | Yes | Yes (UDP 443) |
| Server name (SNI) | Yes | Yes, unless Encrypted Client Hello | Yes, unless ECH |
| ClientHello contents (ciphers, extensions, ALPN) → JA4 | Yes | Yes | Yes (Zeek and recent tools decode it) |
| Server certificate | **Yes** | **No** (encrypted) | No |
| HTTP method, URL, headers, content | No | No | No |

See [[TLS Certificates]] for how the handshake and certificates work.

So in practice a defender working with encrypted traffic relies on:

- **Destination**: the server name and IP reputation, domain age, hosting.
- **Behaviour**: timing (beacons), volume (exfiltration), duration.
- **Client fingerprint**: which program made the connection, from its ClientHello.
- **Certificates**: when visible, or from the server directly, or from Certificate Transparency logs.

**Practice:**
- [ ] Explain why the lab's Zeek run produced `ssl.log` but no `x509.log`
- [ ] List three questions you can still answer about an HTTPS connection without decrypting it

---

## 2. Server Names, Versions and Certificates

> [!model] Mental model: the name it asked for, and the ID card it was shown
> The SNI is the name the client asked for; the certificate is the ID card the server presented. A mismatch, a home-made ID card or one issued yesterday are all worth a look.

Extract handshakes from the lab capture with `tshark` (from [[Network Visibility & Packet Capture]]):

```bash
cd lab/nsm
tshark -r out/lab.pcap -Y "tls.handshake.type==1" -T fields \
  -e ip.dst -e tls.handshake.extensions_server_name -e tls.handshake.ja4 | sort | uniq -c
jq -c '{ts: (.ts|todate[11:19]), server_name, version, cipher, established}' out/zeek/ssl.log | head -3
```

`tls.handshake.type==1` is the ClientHello; `==2` is the ServerHello.

**To see a certificate**, the handshake must be TLS 1.2 or earlier. You can make one in the lab: start a TLS 1.2-only server and a client in one container, capture on its loopback interface, and run Zeek on the result:

```bash
mkdir -p out/tls12
docker run --rm -v "$PWD/out/tls12:/t" -v "$PWD/out/certs:/c:ro" nicolaka/netshoot sh -c '
  tcpdump -i lo -n -s0 -U -w /t/tls12.pcap port 4443 2>/dev/null & sleep 1
  openssl s_server -quiet -accept 4443 -cert /c/c2.crt -key /c/c2.key -www -tls1_2 >/dev/null 2>&1 & sleep 1
  curl -sk --tls-max 1.2 --resolve update.cdn-check.example:4443:127.0.0.1 https://update.cdn-check.example:4443/ -o /dev/null
  sleep 1; kill %1 %2'
docker run --rm -v "$PWD/out/tls12:/t" -w /t zeek/zeek:lts zeek -C -r tls12.pcap LogAscii::use_json=T
jq -c '{subject: .["certificate.subject"], issuer: .["certificate.issuer"], not_before: (.["certificate.not_valid_before"]|todate), not_after: (.["certificate.not_valid_after"]|todate)}' out/tls12/x509.log
```

**Certificate red flags** (on their own each is weak; together they are strong):

| Flag | Why |
| :--- | :--- |
| Self-signed (subject equals issuer) | No authority vouched for it; normal for internal devices, unusual for internet services |
| Issued in the last days, short validity | Fresh attacker infrastructure; but Let's Encrypt certificates are 90 days or less for everyone, so age matters more than length |
| Default or empty fields (`CN=localhost`, `O=Internet Widgits Pty Ltd`, OpenSSL defaults) | Generated with a default command by a tool or person in a hurry |
| Name does not match the SNI | Wrong server, interception or a lazy setup |
| Lookalike names (`micros0ft-update.com`) on a free certificate | Phishing and C2 |
| Known malicious certificate hashes (abuse.ch SSL Blacklist) | Reused attacker infrastructure |

**Certificate Transparency (CT)** logs every publicly trusted certificate. Searching CT (for example at crt.sh) shows when a domain got its first certificate and which other names share it, without touching the attacker's server.

**Practice:**
- [ ] Run the TLS 1.2 commands and read the certificate fields
- [ ] Look up a domain you know on crt.sh and find its oldest certificate

---

## 3. Client Fingerprints: JA4

> [!model] Mental model: handwriting, not the signature at the bottom
> A program can put any User-Agent in its HTTP headers, but its TLS library builds the ClientHello in a fixed way: which TLS versions, which cipher suites, which extensions, which ALPN values. JA4 turns that into a short string. Malware written in Go or Python has a different handwriting from Chrome, even when it claims to be Chrome.

JA4 (by FoxIO) has three parts separated by underscores. Take the lab implant's fingerprint `t13d171100_ab0a1bf427ad_8e6e362c5eac`:

| Part | Value | Meaning |
| :--- | :--- | :--- |
| `t` | t | TCP (`q` = QUIC) |
| `13` | 13 | Highest TLS version offered: 1.3 |
| `d` | d | A domain name in the SNI (`i` = connected by IP, no SNI) |
| `17` | 17 | Number of cipher suites offered |
| `11` | 11 | Number of extensions |
| `00` | 00 | First and last character of the first ALPN value; `00` = no ALPN |
| `ab0a1bf427ad` | | Hash of the sorted cipher list |
| `8e6e362c5eac` | | Hash of the sorted extensions and signature algorithms |

Because JA4 sorts the lists before hashing, it is stable even when browsers shuffle their extension order, which broke the older **JA3** fingerprint (Chrome has done this since 2023). JA3 is still in many tools and threat feeds; JA4 is replacing it.

The **JA4+** family fingerprints other things the same way: JA4S (the server's reply), JA4H (HTTP client), JA4X (how a certificate was generated), JA4SSH, JA4T (TCP). JA4 itself is open source (BSD licence); the other JA4+ methods use a FoxIO licence that limits some commercial use.

Where you get JA4: Wireshark and `tshark` 4.2 and later (`tls.handshake.ja4`), Suricata (`ja4.hash` keyword, and in EVE when enabled), Zeek with the JA4 package, Arkime, and many commercial NDR and EDR products. The FoxIO JA4 database maps fingerprints to known applications.

**Using fingerprints well**: one fingerprint is shared by every program using the same library version (every Python script on that machine has the implant's fingerprint), so it identifies a **kind of client**, not malware. It is strongest as a combination: an unusual fingerprint, to a new domain, on a regular schedule.

**Practice:**
- [ ] Decode the lab's curl fingerprint `t13d3012h2_...`: how many ciphers and extensions, and which ALPN?
- [ ] Explain why a browser and a Python script on the same machine have different JA4 values

---

## 4. What Is Taking Visibility Away

> [!model] Mental model: every privacy improvement for users is less metadata for defenders
> Browsers and protocols keep encrypting more of the handshake and of DNS. That protects users from snooping networks, including hostile ones, and it also removes signals defenders relied on. The answer is not to block progress; it is to move visibility to the endpoints and the managed proxies you control.

| Change | What it hides | Defender response |
| :--- | :--- | :--- |
| **TLS 1.3** | The certificate | Fetch certificates actively, use CT logs, rely on SNI and JA4 |
| **Encrypted Client Hello (ECH)** | The real server name (the outer SNI shows a shared front, such as a CDN) | Endpoint and proxy visibility; enterprise browser policies can disable ECH on managed devices |
| **DNS over HTTPS (DoH) / DNS over TLS (DoT)** | DNS queries (they look like HTTPS to a resolver) | Run your own resolver, set managed browsers to use it, block known public DoH resolvers, alert on DoH from unexpected processes |
| **QUIC / HTTP/3** | Runs over UDP 443; many older tools did not parse it | Use tools that decode QUIC, or block UDP 443 so browsers fall back to TCP |
| **Certificate pinning in apps** | Breaks TLS inspection for those apps | Exempt them and monitor metadata |

**TLS inspection** (decryption at a forward proxy or next-generation firewall, using a company certificate trusted by managed devices) gives back full content for web traffic. Trade-offs: it breaks pinned apps and some protocols, it is a high-value target holding everyone's traffic, it needs legal and privacy review (banking, health and personal data are usually exempted, especially under EU rules), and it adds latency and cost. Most companies decrypt selectively.

**Practice:**
- [ ] Find whether your own browser has DNS over HTTPS enabled, and which resolver it uses
- [ ] List two categories of sites you would exempt from TLS inspection, and why

---

## 5. What You Will Stumble Upon at Work

- **"It's encrypted, we can't see anything"**: you still have the SNI, timing, volume and fingerprints, usually enough to decide whether to escalate.
- **Threat intelligence with JA3 hashes** (older feeds) and JA4 (newer ones); a match is a lead, not proof.
- **Proxies and NGFWs** (Zscaler, Palo Alto, Fortinet) as the main source of decrypted web logs in many companies.
- **Malware using real cloud services** (Microsoft Graph, Google Drive, Telegram, Discord) over TLS, so the SNI looks legitimate; volume, timing and the client fingerprint matter more.
- **Self-signed certificates on internal devices** (printers, iDRAC, switches): normal internally, so keep an allowlist.
- **Expired certificates** on your own services flagged by the same monitoring, which is a useful side benefit.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] ClientHellos in the capture, by destination, server name and JA4:
> ```text
>       4 172.28.0.20	www.shop.example	t13d3012h2_1d37bd780c83_882d495ac381
>      16 172.28.0.66	update.cdn-check.example	t13d171100_ab0a1bf427ad_8e6e362c5eac
> ```
> Two different client programs on the same machine. The shop traffic comes from a client offering 30 ciphers, 12 extensions and HTTP/2 (`h2`): curl here, and browsers look similar. The 16 connections to `update.cdn-check.example` come from a client offering 17 ciphers, 11 extensions and **no ALPN** (`00`), typical of a script or implant using a basic TLS library (here Python's `urllib`). Sixteen connections, one fingerprint, one domain, and no browser-like features: worth investigating.

> [!output] Zeek's ssl.log for the first three TLS connections:
> ```text
> {"ts":"11:29:35","server_name":"update.cdn-check.example","version":"TLSv13","cipher":"TLS_AES_256_GCM_SHA384","established":true}
> {"ts":"11:29:35","server_name":"www.shop.example","version":"TLSv13","cipher":"TLS_AES_256_GCM_SHA384","established":true}
> {"ts":"11:29:37","server_name":"www.shop.example","version":"TLSv13","cipher":"TLS_AES_256_GCM_SHA384","established":true}
> ```
> All TLS 1.3 with the same cipher, all established: nothing in the protocol separates the attacker's server from the shop. The **server name** is the only visible difference, and there is no `x509.log`, because TLS 1.3 encrypts the certificate. Here, the name, the timing (section 1 of [[Hunting C2, Tunnelling & Exfiltration]]) and the client fingerprint carry the investigation.

> [!output] The attacker's certificate, captured over TLS 1.2 (x509.log):
> ```text
> {"subject":"CN=update.cdn-check.example","issuer":"CN=update.cdn-check.example","not_before":"2026-12-19T11:29:28Z","not_after":"2027-01-18T11:29:28Z"}
> ```
> **Subject and issuer are the same**: a self-signed certificate that no authority vouched for. It became valid on 19 December 2026 at 11:29, minutes before the traffic in the capture, and is valid for only 30 days. A brand-new, short-lived, self-signed certificate on an internet-looking domain is a strong sign of hastily built attacker infrastructure; on an internal printer it would be normal.

---

## Self-Check Questions

> [!question]- 1. Why is the SNI visible even though TLS encrypts the traffic?
> It is in the ClientHello, which is sent before encryption is set up (unless Encrypted Client Hello is used).

> [!question]- 2. In which TLS version can a passive sensor see the server certificate?
> TLS 1.2 and earlier; TLS 1.3 encrypts it.

> [!question]- 3. What does JA4 fingerprint?
> How the client builds its TLS ClientHello: protocol, version, SNI presence, cipher and extension counts and lists, and ALPN.

> [!question]- 4. Why did JA3 become unreliable for browsers?
> Browsers (Chrome since 2023) randomise the order of TLS extensions, which changes the JA3 hash; JA4 sorts the lists first.

> [!question]- 5. What does `00` at the end of the first JA4 part mean?
> The client offered no ALPN value.

> [!question]- 6. Why is a JA4 match not proof of malware?
> Every program using the same TLS library and settings shares the fingerprint.

> [!question]- 7. What does Encrypted Client Hello hide?
> The real server name; the visible outer SNI shows only a shared front such as a CDN.

> [!question]- 8. How does DNS over HTTPS affect monitoring, and what can you do?
> DNS queries look like HTTPS to the resolver. Use your own resolver, configure managed browsers, block public DoH resolvers and alert on DoH from unexpected processes.

> [!question]- 9. Name three certificate red flags.
> Self-signed on an internet service, issued in the last few days, default field values, name mismatch with the SNI, lookalike domain names.

> [!question]- 10. Name two trade-offs of TLS inspection.
> It breaks pinned apps, creates a high-value target, needs privacy and legal review, and adds cost and latency.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| SNI and JA4 from a capture | `tshark -r f.pcap -Y "tls.handshake.type==1" -T fields -e tls.handshake.extensions_server_name -e tls.handshake.ja4` |
| JA3 / JA3S | `-e tls.handshake.ja3` (ClientHello), `-e tls.handshake.ja3s` (ServerHello) |
| TLS summary in Zeek | `jq -c '{server_name, version, established}' ssl.log` |
| Certificates in Zeek | `x509.log` (TLS 1.2 and earlier only) |
| JA4 first part | `t13d171100` = TCP, TLS 1.3, domain, 17 ciphers, 11 extensions, no ALPN |
| Suricata | `ja4.hash; content:"...";` |
| Certificate history | Certificate Transparency (crt.sh) |
| Hidden by TLS 1.3 | Certificate; by ECH: real SNI; by DoH: DNS queries |

---

## Connections

- **Parent:** [[S04 - Network Security Monitoring]]
- **Related:** [[TLS Certificates]], [[Suricata IDS & Rules]], [[Zeek Network Logs]], [[Hunting C2, Tunnelling & Exfiltration]], [[DNS & Name Resolution]]
