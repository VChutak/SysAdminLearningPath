---
title: "N03 - Network Device Security"
parent: "[[Networking Roadmap]]"
order: 303
status: core-concept
track: network
planned: true
requires:
  - "[[N01 - Switching & VLANs]]"
  - "[[Firewall & Packet Filtering]]"
tags: [networking, roadmap, planned]
category: Networking Roadmap
verified: 2026-12-22
---

# N03 - Network Device Security

**Parent:** [[Networking Roadmap]] | **Previous:** [[N02 - Routing Protocols]] | **Next:** [[N04 - Wi-Fi for Admins]]

> [!info] Planned spine
> Protect the network from the inside: who can plug in, what they can reach, and how the devices themselves are managed.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[N01 - Switching & VLANs]]
- [[Firewall & Packet Filtering]]

## What this spine will cover

- Access control lists on routers and switches: standard, extended, order of evaluation, the implicit deny
- Port security, DHCP snooping, Dynamic ARP Inspection and IP Source Guard
- 802.1X with RADIUS (FreeRADIUS lab), MAB for printers, and network access control
- Management plane: SSH only, AAA with TACACS+ or RADIUS, a management VLAN, config backups (Oxidized, RANCID)
- Logging and monitoring network devices: syslog, SNMPv3, NetFlow and IPFIX
