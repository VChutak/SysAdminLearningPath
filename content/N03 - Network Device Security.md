---
title: "N03 - Network Device Security"
parent: "[[Networking Roadmap]]"
order: 303
status: core-concept
track: network
requires:
  - "[[N01 - Switching & VLANs]]"
  - "[[Firewall & Packet Filtering]]"
tags: [networking, roadmap, security, acl, 802.1x, radius, snmp, netflow]
category: Networking Roadmap
verified: 2026-12-23
difficulty: medium
outcome: "Protect a network from the inside: write and debug router ACLs and lock down the router itself, stop rogue DHCP servers and false ARP with switch features, authenticate devices with 802.1X and RADIUS, and manage network devices safely with AAA, SNMPv3, central syslog, flow records and config backups."
---

# N03 - Network Device Security

**Parent:** [[Networking Roadmap]] | **Previous:** [[N02 - Routing Protocols]] | **Next:** [[N04 - Wi-Fi for Admins]]

> [!info] Core Spine Node (Networking track)
> Firewalls at the edge are not enough: most outages and many intrusions start inside, at a desk socket, a printer, or a switch nobody has logged into for years. This spine covers who may cross between networks, who may plug in, how the devices themselves are managed, and how they tell you what is happening. It is the networking side of the security track, and the part of network administration that sysadmins in small companies most often own.

> [!abstract] Spine node
> Four notes around one lab. `lab/netsec/` builds a small company network inside one Docker container: a Linux bridge as the access switch, a Linux router (r1) with DHCP, ACLs, SNMP and flow export, two PCs, a printer, a server network and a management network with FreeRADIUS, a syslog collector and a NetFlow collector. You fix a rule-order bug in r1's ACL and protect its own SSH; reproduce a home router handing out addresses and a printer stealing the gateway's address, then stop both with DHCP snooping and ARP inspection; authenticate users and a printer with RADIUS; audit a neglected switch config, watch SNMPv2c leak its community, find a port sweep in flow records, and back up configs in git. Every fault is a mistake people really make; there are no attack tools. You need Docker and about 400 MB of disk.

## Before you start

Builds on (learn these first):

- [[N01 - Switching & VLANs]]: switches, VLANs and trunks are where these protections live
- [[Firewall & Packet Filtering]]: nftables on a host, here used on a router

Already in your notes:

- [[DHCP]] and [[Ethernet & ARP-RARP]]: the two protocols Layer 2 protections fix
- [[Central Login - LDAP, SSSD & Active Directory]]: the directory RADIUS checks against
- [[Centralized Logging]] and [[20 - Monitoring & Observability]]: where device logs and SNMP data end up
- [[S04 - Network Security Monitoring]]: the SOC's view of the same network

## What this spine covers

| Topic | Where |
| :--- | :--- |
| ACL evaluation and the implicit deny, standard and extended ACLs, wildcard masks, shadowed rules and counters, placement, anti-spoofing, control-plane protection, cloud equivalents | [[Router ACLs & Control-Plane Protection]] |
| Why DHCP and ARP trust everyone, rogue DHCP servers, DHCP snooping and the binding table, dynamic ARP inspection, IP Source Guard, port security, BPDU guard, safe rollout | [[Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security]] |
| Supplicant, authenticator and server, RADIUS packets and attributes, BlastRADIUS, dynamic VLANs, CoA and NAC, MAC Authentication Bypass, EAP-TLS and PEAP | [[802.1X, RADIUS & Network Access Control]] |
| Auditing device configs, AAA with TACACS+, break-glass accounts, SNMPv2c against v3, syslog to a collector, NetFlow and port sweeps, config backups and firmware | [[Management Plane, Logging & Flow Monitoring]] |

## Using AI here

Where it helps:

- Translating an ACL between Cisco, nftables, JunOS or a cloud network ACL, and explaining a long ACL line by line
- Reviewing a switch config against a hardening checklist like the one in `audit-config.py`
- Explaining a RADIUS debug log (`freeradius -X`) or an unfamiliar flow pattern

Keep it safe:

- Device configs contain password hashes, SNMP communities, RADIUS and TACACS+ keys and your whole addressing plan: remove them before pasting anything
- Check every AI-written ACL with a reachability matrix like `reach.sh` before it goes near a production device; a wrong line can cut off a site, including your own management access

## Certifications

- Cisco CCNA (200-301): Security Fundamentals domain (ACLs, port security, DHCP snooping, DAI, AAA, 802.1X) and IP Services (SNMP, syslog, NTP)
- CompTIA Network+ (N10-009) and Security+ (SY0-701): network hardening, NAC, monitoring
- Vendor NAC and RADIUS products (Cisco ISE, Aruba ClearPass) have their own courses; FreeRADIUS teaches the concepts they share

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Router ACLs & Control-Plane Protection]]: Decide what crosses between networks, and who may reach the router
1. [[Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security]]: Stop wrong DHCP and ARP answers at the switch
1. [[802.1X, RADIUS & Network Access Control]]: Ask who is connecting before a port opens
1. [[Management Plane, Logging & Flow Monitoring]]: Manage devices safely and make them report

## Capstone task

> [!example] Scenario
> You have joined a 60-person company as its first sysadmin. The network works, but nobody has looked at its security since it was installed. Your manager wants a plan and a proof of concept in the lab before anything changes on the real switches.

- [ ] An ACL for r1 that adds a printer network (10.20.30.0/24, a new interface on r1): users may print, printers may reach nothing but the print server port on srv, management reaches everything; proven with an extended `reach.sh` matrix, every expected result written down before the test
- [ ] A rule in the ACL with zero hits after your tests, found from the counters, and either removed or explained
- [ ] DHCP snooping and ARP inspection enabled in `l2.sh`, the home router and the duplicate-address faults reproduced and blocked, and the binding table extended for a second static device
- [ ] A contractor user in RADIUS that lands in its own VLAN, and a list of every MAB device with the VLAN and the ACL each one gets
- [ ] `audit-config.py` extended with two checks of your own (for example unused ports not shut down, missing `exec-timeout`), tested against both configs
- [ ] SNMP moved to v3 without losing monitoring: show the v2c and v3 captures, and the backup diff of the change
- [ ] A port sweep from h2 found in the flow records, and the syslog lines that r1 sent during your work
- [ ] A one-page rollout plan for the real network: order of changes, what is done in monitor mode first, how you avoid locking yourself out, and how you roll back

Done when another admin can follow your plan in the lab from `./up.sh` and end with the same reachability matrix, the same audit result and no device that lost its network by accident.
