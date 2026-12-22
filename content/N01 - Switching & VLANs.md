---
title: "N01 - Switching & VLANs"
parent: "[[Networking Roadmap]]"
order: 301
status: core-concept
track: network
requires:
  - "[[13 - Networking]]"
tags: [networking, roadmap, switching, vlan, stp]
category: Networking Roadmap
verified: 2026-12-22
difficulty: medium
outcome: "Explain how a switch learns and forwards frames, why loops need Spanning Tree and how it picks the blocked port, split a network with VLANs and trunks, and build and break all of it with Linux bridges."
---

# N01 - Switching & VLANs

**Parent:** [[Networking Roadmap]] | **Next:** [[N02 - Routing Protocols]]

> [!info] Core Spine Node (Networking track)
> Layer 2: the part of the network that moves Ethernet frames inside a building. Every office has switches, most have VLANs, and a switching loop or a wrong VLAN on a port is one of the most common reasons "the network is down".

> [!abstract] Spine node
> Two notes around one lab. `lab/netlab/switching.sh` builds three Linux-bridge switches wired in a triangle, turns on Spanning Tree and puts a host on each switch. You watch the switches elect a root, block one port to break the loop, learn MAC addresses, and open the blocked port when you cut a link (9 lost pings with fast timers, 30 s or more with the defaults). Then you split the hosts into VLANs, read 802.1Q tags in `tcpdump`, and see why a double-tagged frame is a security problem. You need Docker and `sudo`.

## Before you start

Builds on (learn these first):

- [[13 - Networking]]

Already in your notes:

- [[Network Configuration]]: bridges, bonds and VLAN interfaces on a Linux host
- [[Ethernet & ARP-RARP]]: frames, MAC addresses and ARP

## What this spine covers

| Topic | Where |
| :--- | :--- |
| MAC learning and flooding, the MAC table, broadcast domains, why loops melt networks, STP root election, port roles and states, RSTP, PortFast, BPDU guard | [[Ethernet Switching & Spanning Tree]] |
| VLANs, access and trunk ports, 802.1Q tags, the native VLAN, inter-VLAN routing, VLANs on Linux hosts, VLAN hopping and how to stop it | [[VLANs & Trunks]] |

## Using AI here

Where it helps:

- Translating between Cisco, Juniper, MikroTik and Linux syntax for the same switch setting
- Explaining an unfamiliar line in a switch configuration someone sent you

Keep it safe:

- Switch configs contain management addresses, SNMP communities and sometimes password hashes: remove them before pasting anything
- AI mixes up vendors and versions; check every command in the vendor's own documentation before running it on a production switch, where one wrong `switchport` line can cut off a whole floor

## Certifications

- Cisco CCNA (200-301): Network Access domain
- CompTIA Network+ (N10-009)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Ethernet Switching & Spanning Tree]]: How a switch learns and forwards, and how Spanning Tree stops loops
1. [[VLANs & Trunks]]: Split one switch into many networks and carry them between switches

## Capstone task

> [!example] Scenario
> A small office has one switch per floor, three floors, and the floors are cabled in a ring "for redundancy". Staff, guests and IP phones share one flat network. They want guests separated, phones prioritised, and the ring to stop causing outages.

- [ ] The switching lab rebuilt with four switches in a ring and two hosts per switch
- [ ] The root bridge chosen on purpose (set a lower priority on the switch you want), with the blocked port predicted before you check it
- [ ] A link cut and restored, with the number of lost pings measured, then measured again after you lower `forward_delay`, and a sentence on why real switches use RSTP
- [ ] Three VLANs (staff 10, phones 20, guests 30) with access ports for the hosts and trunks between switches; pings inside a VLAN work and pings across VLANs fail
- [ ] A Linux host with a VLAN interface on a trunk (`ip link add ... type vlan`) reaching VLAN 30, and a `tcpdump -e` capture showing the tag
- [ ] A one-page design: which VLAN on which port, the native VLAN choice, and three switch security settings you would turn on, with the reason for each

Done when someone else can run your script, see the root and blocked port you predicted, and see guests unable to reach staff.
