---
title: "Management Plane, Logging & Flow Monitoring"
parent: "[[N03 - Network Device Security]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "management plane"
  - "SNMPv3"
  - "NetFlow"
  - "IPFIX"
  - "network device hardening"
  - "TACACS+"
  - "config backup"
tags: [networking, security, snmp, syslog, netflow, aaa, hardening]
category: Networking Roadmap
verified: 2026-12-23
---

# Management Plane, Logging & Flow Monitoring

**Parent:** [[N03 - Network Device Security]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Switches and routers are servers with a special job, and they get the same attacks: default passwords, clear-text protocols, unpatched web interfaces, and nobody reading their logs. This note hardens how devices are managed (accounts, SSH, SNMP), makes them report what happens (syslog, flows), and keeps their configuration safe (backups with history). You will audit a neglected switch config, watch an SNMP community cross the network in clear text, and find a port sweep in flow records.

> [!abstract] What you will be able to do after this note
> - Audit a device config for the common management-plane weaknesses, and fix each one
> - Explain AAA with TACACS+ or RADIUS, and why a break-glass local account remains
> - Replace SNMPv2c with SNMPv3 and show the difference in a capture
> - Send device logs to a central collector and read them
> - Read NetFlow records, spot a port sweep, and back up configs with history

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Security Fundamentals: device access, SSH; IP Services: SNMP, syslog, NTP |
> | **CompTIA Network+ (N10-009)** | 3.0 Network operations: SNMP, syslog, flow data; 4.0 hardening |
> | **CompTIA Security+ (SY0-701)** | 4.1 hardening network devices; 4.4 monitoring with NetFlow and SNMP |

---

## 1. Auditing a Device Configuration

> [!model] Mental model: a checklist for a house you inherited
> Before anything else, walk through and note every unlocked door, every spare key, every smoke alarm without a battery.

`lab/netsec/configs/edge-sw01.cfg` is a Cisco-style config of a switch nobody touched since it was installed. The audit reads it:

```bash
python3 audit-config.py configs/edge-sw01.cfg            # 18 findings
python3 audit-config.py configs/edge-sw01-hardened.cfg   # 0 findings
```

The findings group into the usual families:

- **Credentials**: `enable password` (stored readable) instead of `enable secret`; a type 7 password, which is an encoding anyone reverses in seconds. Use `algorithm-type scrypt secret` (type 9)
- **Clear-text management**: telnet on the vty lines, plain HTTP. SSH version 2 only; turn off the web UI unless you need it
- **Who may log in**: no `access-class` on the vty lines, so any network that reaches the switch can try
- **SNMP**: communities `public` and `private`, one of them read-write
- **Visibility**: no remote syslog, no NTP, no AAA accounting: if something happens, there is no record
- **Access layer**: no DHCP snooping or ARP inspection, access ports without 802.1X or port security, a trunk carrying every VLAN

Compare the two files side by side: the hardened one is longer, and every added line answers one finding. In real networks this audit is done by tools (Nipper, Batfish, vendor compliance checks, or CIS benchmarks for Cisco IOS), and reading configs from many vendors is the subject of [[N05 - Reading Network Device Configs]].

**Practice:**
- [ ] Run both audits and map every finding to the line in the hardened file that fixes it
- [ ] Add a check to `audit-config.py` for unused ports that are not shut down, and test it

---

## 2. Accounts: AAA, TACACS+ and Break-Glass

> [!model] Mental model: personal keys and one sealed spare
> Everyone gets their own key, every door logs whose key opened it, and one spare sits in a sealed envelope for the day the key system fails.

**AAA** means authentication (who are you), authorisation (what may you do), accounting (what did you do). On network devices it runs against a central server:

- **TACACS+** (Cisco ISE, `tac_plus`, other servers): TCP, encrypts the whole packet, and authorises **each command**: a junior engineer may run `show` commands, not `configure terminal`. Command accounting records every command with the user's name. The usual choice for device administration
- **RADIUS**: UDP, encrypts only the password, authorisation per session. The usual choice for network access (802.1X, VPN), sometimes used for device logins too

Keep one **local break-glass account** with a long random secret stored in your password vault, used only when the AAA servers are unreachable (`aaa authentication login default group tacacs+ local`). Alert on every use of it. Same principle as [[Sudoers & PAM]]: named accounts, least privilege, and a record of who did what.

**Practice:**
- [ ] Explain why per-command authorisation matters for a team of five network engineers
- [ ] Write the rule for when the break-glass account may be used, and how its use is detected

---

## 3. SNMP: v2c Versus v3

> [!model] Mental model: a postcard versus a sealed letter
> SNMPv2c is a postcard with the password written on it. SNMPv3 is a sealed, signed letter.

SNMP lets monitoring systems read counters and status from devices ([[20 - Monitoring & Observability]]). In the lab, r1 starts like many devices ship: v2c, community `public`.

```bash
./snmp.sh v2c          # sysDescr, sysName, sysLocation
./snmp.sh sniff v2c    # the request on the wire: "public" is readable
./snmp.sh harden       # v3 only: user monitor, SHA-512 auth, AES encryption
./snmp.sh v2c          # Timeout: v2c no longer answers
./snmp.sh v3
./snmp.sh sniff v3     # user name visible, everything else encrypted
```

Two lessons. The community string *is* the password, and it crosses the network in clear text on every poll. And the reply to `public` included **sysDescr**, the exact kernel version: anyone who can reach UDP 161 learns what to look up in vulnerability databases. Default communities are among the first things scanners try.

Hardening: **SNMPv3 with `authPriv`** (authentication and encryption), read-only views, an ACL so only the monitoring servers can poll, and no write access (`RW`) unless a tool truly needs it. SNMP traps (device-initiated alerts) and informs should use v3 too.

**Practice:**
- [ ] Run the six commands and explain each result
- [ ] Find which part of the v3 packet is still readable, and why the agent needs it

---

## 4. Syslog and Flows: Making Devices Report

> [!model] Mental model: the diary and the itemised phone bill
> Syslog is the device's diary: what happened to it. Flow records are the phone bill: who talked to whom, when, how much, but not what was said.

**Syslog**: r1 sends its log lines over UDP 514 to the collector on the management network, which keeps one file per device:

```bash
./n.sh sw cat /var/log/netdev/10.20.99.1.log
```

You see DHCP leases, SSH connections and failed logins from r1, with the sender's address. On Cisco: `logging host 10.20.99.10`, `logging trap informational`, `service timestamps log datetime msec`, and NTP so the times line up with everything else. Forward the collector into the SIEM ([[Centralized Logging]], [[SIEM Architecture & Log Pipelines]]). Syslog over UDP is unencrypted and can be lost; use TCP with TLS where devices support it.

**Flows** (NetFlow v5/v9, IPFIX, sFlow): the device summarises each conversation (source, destination, ports, protocol, packets, bytes, TCP flags) and exports the record. In the lab, `pmacctd` on r1 exports NetFlow v9 for the users LAN to `nfcapd` on the collector:

```bash
./flows.sh                                          # every flow
./flows.sh talkers                                  # sources ranked by number of flows
./flows.sh 'src host 10.20.10.110 and not dst port 80'
```

Flows are how you answer "who talked to this server last Tuesday?" without packet captures, and they show patterns: one source with many short flows to many ports is a sweep, one host sending gigabytes out at night is worth a question. They complement full NSM tools like Zeek ([[Zeek Network Logs]]): less detail, but available from devices you already own, on every link.

**Practice:**
- [ ] Generate a failed SSH login to r1 from mgmt and find it in the collector's file
- [ ] Use `./flows.sh talkers` and the filter to find which host tried many ports, and which ports answered

---

## 5. Configuration Backups and Change Control

> [!model] Mental model: a photo of every room, every night
> If a device dies, or someone changed something at 3 a.m., yesterday's photo tells you exactly what it looked like and what moved.

```bash
./backup.sh            # first backup
./snmp.sh harden
./backup.sh            # a change: committed
./backup.sh            # nothing changed: nothing committed
./backup.sh diff       # what the last change was
```

`backup.sh` saves r1's running configuration into a git repository and commits only when it changed, as **Oxidized** or **RANCID** do for hundreds of devices. Two details matter: volatile output (counters, uptime, timestamps) is stripped, or every backup looks like a change (the script uses `nft -s`); and backups contain **secrets** (hashes, SNMP and RADIUS keys), so the repository needs the same protection as a password vault.

The diff is also a detection: an unexpected change to an ACL or an account at night is an incident until proven otherwise. Teams that manage devices with Ansible or another automation tool push configs from git instead of typing them, so the repository is the source of truth and the backup proves nobody changed the device by hand ([[19 - Automation & Config Management]]).

Keep **firmware** current too. Edge devices (VPN gateways, firewalls, routers with web interfaces) were the most exploited initial access route in recent years, and vendors release fixes through advisories you must track ([[S08 - Vulnerability Management]]).

**Practice:**
- [ ] Change the ACL with `./acl.sh v1`, take a backup and read the diff
- [ ] Explain why a backup repository must be protected like a password vault

---

## 6. What You Will Stumble Upon at Work

- **Switches with `public` and telnet** in small companies and on old equipment; the audit above is a strong first week project
- **Monitoring that breaks** when SNMPv2c is turned off: change the monitoring credentials first, then the devices
- **"Who changed the firewall?"**: answered by TACACS+ command accounting, syslog and the config diff, if they exist
- **Expired support contracts** that stop firmware updates; an end-of-life device is a risk to record and replace

---

## Read the Output

Real output from the `lab/netsec/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 audit-config.py configs/edge-sw01.cfg` (first findings)
> ```text
> == edge-sw01.cfg: 18 findings
> [HIGH] line 8: enable password instead of enable secret
>        why: stored in clear text or a reversible form
>        fix: enable algorithm-type scrypt secret ...
> [HIGH] line 9: local user with a type 7 password
>        why: type 7 is an encoding, reversible by anyone in seconds
>        fix: username NAME algorithm-type scrypt secret ...
> [HIGH] line 35: SNMP community 'public'
>        why: a default community, sent in clear text, readable by any scanner
>        fix: SNMPv3 with auth and priv, limited by an ACL
> ```
> > [!note]- What it means
> > Three of 18 findings, each with the line it came from. Two are about stored credentials: anyone who gets a copy of this config (a backup, a support ticket, a pasted snippet) can read the enable password and decode the type 7 one. The third is the SNMP default. High findings first: these give control of the switch; the medium and low ones remove visibility and access-layer protection.

> [!output] `./snmp.sh sniff v2c`
> ```text
> 06:02:37.037526 IP 10.20.99.10.38482 > 10.20.99.1.161:  GetRequest(56)  .1.3.6.1.2.1.1.1.0 .1.3.6.1.2.1.1.5.0 .1.3.6.1.2.1.1.6.0
> 	0x0000:  4500 0063 79f2 4000 4011 e664 0a14 630a  E..cy.@.@..d..c.
> 	0x0010:  0a14 6301 9652 00a1 004f da93 3045 0201  ..c..R...O..0E..
> 	0x0020:  0104 0670 7562 6c69 63a0 3802 044a a1a3  ...public.8..J..
> 	0x0030:  8102 0100 0201 0030 2a30 0c06 082b 0601  .......0*0...+..
> ```
> > [!note]- What it means
> > The monitoring station's SNMPv2c request, captured on the path. The right-hand column shows the community string `public` in plain text (bytes 70 75 62 6c 69 63), followed by the OIDs it asked for. Anyone who can capture traffic on this link learns the community, and with a read-write community that would mean control of the device. The v3 capture of the same request shows only the user name "monitor" and encrypted bytes.

> [!output] `./flows.sh 'src host 10.20.10.110 and not dst port 80'` (excerpt)
> ```text
> 2026-12-23 06:02:50.749 TCP       10.20.10.110:39618 ->      10.20.20.10:20    ......S.        1       60
> 2026-12-23 06:02:51.752 TCP       10.20.10.110:48492 ->      10.20.20.10:21    ......S.        1       60
> 2026-12-23 06:02:52.755 TCP       10.20.10.110:39940 ->      10.20.20.10:22    ......S.        1       60
> 2026-12-23 06:02:53.758 TCP       10.20.10.110:41704 ->      10.20.20.10:23    ......S.        1       60
> 2026-12-23 06:02:54.761 TCP       10.20.10.110:34970 ->      10.20.20.10:24    ......S.        1       60
> 2026-12-23 06:02:55.764 TCP       10.20.10.110:58298 ->      10.20.20.10:25    ......S.        1       60
> ```
> > [!note]- What it means
> > h1 tried port after port on the server, one per second: each flow is a single SYN (flags `S` only, 1 packet, 60 bytes) with no reply, because r1's ACL dropped them. The flows were exported from the users interface, so they show attempts the ACL blocked too. A sequence of one-packet SYN flows to consecutive ports is a port sweep; from a user's PC it deserves a question.

> [!output] `./backup.sh diff` after `./snmp.sh harden`
> ```text
> f28f06b r1 backup 2026-12-23T06:02Z
> diff --git a/r1/snmpd.conf b/r1/snmpd.conf
> index ce924d3..8cb2a70 100644
> --- a/r1/snmpd.conf
> +++ b/r1/snmpd.conf
> @@ -1,6 +1,9 @@
> -# SNMP on r1 as many devices ship it: v2c, community "public", reachable from anywhere.
> +# SNMP on r1, hardened: no v1/v2c communities; one SNMPv3 user that must
> +# authenticate (SHA-512) and encrypt (AES); read-only; the input ACL limits it
> +# to the management network.
>  agentAddress udp:161
> -rocommunity public default
> +createUser monitor SHA-512 "Lab-Snmp-Auth-21" AES "Lab-Snmp-Priv-22"
> +rouser monitor priv
> ```
> > [!note]- What it means
> > The backup caught exactly one change: the v2c community was removed and an SNMPv3 user added. A third backup a few seconds later committed nothing, because nothing changed (counters are stripped). Note what the diff exposes: the new SNMPv3 passphrases. Backups of device configs contain secrets and must be protected accordingly.

---

## Self-Check Questions

> [!question]- 1. Why is a type 7 password a finding?
> Type 7 is a reversible encoding; anyone with the config can decode it.

> [!question]- 2. What do the three A's of AAA stand for?
> Authentication, authorisation, accounting.

> [!question]- 3. TACACS+ or RADIUS for device administration, and why?
> TACACS+: full packet encryption, per-command authorisation and command accounting.

> [!question]- 4. Why keep a local break-glass account, and how is it controlled?
> To log in when AAA servers are unreachable; long random secret in a vault, use alerted and reviewed.

> [!question]- 5. What does an SNMPv2c capture reveal?
> The community string in clear text, and the requested values.

> [!question]- 6. What does `authPriv` mean in SNMPv3?
> Messages are authenticated and encrypted.

> [!question]- 7. Why does a syslog setup need NTP?
> So device timestamps can be correlated with other systems' logs.

> [!question]- 8. What does a flow record contain, and what does it not?
> Source, destination, ports, protocol, packets, bytes, flags and times; not the content.

> [!question]- 9. What does a port sweep look like in flow records?
> Many one-packet SYN flows from one source to many ports, often with no replies.

> [!question]- 10. Why strip counters and timestamps from config backups?
> Otherwise every backup looks like a change and real changes are lost in noise.

---

## Quick Cheat Sheet

| Goal | Cisco | Lab |
| :--- | :--- | :--- |
| Strong local secret | `username X algorithm-type scrypt secret ...` | |
| SSH only | `ip ssh version 2`, `transport input ssh` | |
| Limit who logs in | `access-class MGMT-ONLY in` | input chain in `acl-v2` |
| Central accounts | `aaa new-model`, `aaa authentication login default group tacacs+ local` | |
| SNMPv3 | `snmp-server group G v3 priv`, `snmp-server user U G v3 auth sha ... priv aes 128 ...` | `./snmp.sh harden` |
| Remote syslog | `logging host 10.20.99.10` | `/var/log/netdev/10.20.99.1.log` |
| Flow export | `flow exporter`, `flow monitor`, `ip flow monitor M input` | `./flows.sh` |
| Config history | `archive`, Oxidized, RANCID | `./backup.sh`, `./backup.sh diff` |
| Audit a config | Nipper, Batfish, CIS benchmark | `python3 audit-config.py FILE` |

---

## Connections

- **Parent:** [[N03 - Network Device Security]]
- **Previous:** [[802.1X, RADIUS & Network Access Control]]
- **Related:** [[N05 - Reading Network Device Configs]], [[Centralized Logging]], [[Zeek Network Logs]], [[20 - Monitoring & Observability]], [[S08 - Vulnerability Management]]
