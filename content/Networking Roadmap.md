---
title: "Networking Roadmap"
parent: "[[Linux Roadmap]]"
status: index
track: network
tags: [networking, roadmap, index]
category: Networking Roadmap
verified: 2026-12-22
---


> [!info] A mini track
> The network side of the job: switches, VLANs, routing protocols, network device security, Wi-Fi and reading device configs. [[13 - Networking]] taught how a Linux host takes part in a network; this track is about the network itself. It is short and optional, and **it is not part of your study plan or calendar**: read it when job adverts near you ask for networking, or when you want to understand what the network team is talking about. All five spines, [[N01 - Switching & VLANs]] to [[N05 - Reading Network Device Configs]], are written.

## How this track works

- **Linux networking first.** Every spine here builds on [[13 - Networking]]: addressing, routing tables, ARP and `tcpdump` are assumed.
- **Outside the plan.** Notes here never move your calendar, milestones or daily plan. Progress you mark is still saved and shown on this tab.
- **Real labs, no Cisco licence.** Linux bridges stand in for switches and FRRouting or a Linux router for routers; the labs live in `lab/netlab/`, `lab/netsec/`, `lab/wifi/` (simulated radios) and `lab/netcfg/` (config fixtures and automation) and run in Docker. FRRouting's CLI is close to Cisco IOS, and each note has a table that maps the commands.
- **For CCNA, if you need it.** The track covers the CCNA topics [[13 - Networking]] does not. It is not a full CCNA course: if adverts ask for the certificate, add a dedicated course and Cisco Packet Tracer.

## The spines and what they build on

| Networking spine | Builds on |
|---|---|
| [[N01 - Switching & VLANs]] | [[13 - Networking]] |
| [[N02 - Routing Protocols]] | [[N01 - Switching & VLANs]], [[IP Routing]] |
| [[N03 - Network Device Security]] | [[N01 - Switching & VLANs]], [[Firewall & Packet Filtering]] |
| [[N04 - Wi-Fi for Admins]] | [[N01 - Switching & VLANs]] |
| [[N05 - Reading Network Device Configs]] | [[N02 - Routing Protocols]], [[N03 - Network Device Security]] |

## Who needs this

- **Sysadmins in small companies**, where the sysadmin also runs the switches, the firewall and the Wi-Fi.
- **SOC analysts**, who read firewall and switch logs and must know what a VLAN, a trunk or a BGP session is.
- **Cloud and DevOps engineers**, whose VPCs, route tables and VPN gateways use the same ideas: AWS Transit Gateway and Direct Connect speak BGP.
