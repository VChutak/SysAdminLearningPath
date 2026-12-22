---
title: "N02 - Routing Protocols"
parent: "[[Networking Roadmap]]"
order: 302
status: core-concept
track: network
requires:
  - "[[N01 - Switching & VLANs]]"
  - "[[IP Routing]]"
tags: [networking, roadmap, routing, ospf, bgp, frrouting]
category: Networking Roadmap
verified: 2026-12-22
difficulty: hard
outcome: "Run OSPF inside a network and BGP to a provider with FRRouting, read neighbour tables, link-state databases and BGP tables, filter what you accept and announce, and find the cause when an adjacency or session will not come up."
---

# N02 - Routing Protocols

**Parent:** [[Networking Roadmap]] | **Previous:** [[N01 - Switching & VLANs]] | **Next:** [[N03 - Network Device Security]]

> [!info] Core Spine Node (Networking track)
> Static routes do not scale and do not heal. Routing protocols let routers tell each other which networks they can reach and find a new path when a link fails. OSPF runs inside most company networks; BGP connects companies to the internet and to cloud providers, and runs the internet itself.

> [!abstract] Spine node
> Two notes around one lab. `lab/netlab/` runs four FRRouting routers in Docker: three in an OSPF triangle with a LAN each, and an internet provider connected by eBGP that sends a default route, its own prefix and one prefix you must refuse. You read the OSPF database, watch r2 reroute 10 seconds after a link is cut, break an adjacency with mismatched timers and find it in the log, filter BGP routes in both directions, and break the BGP session with a wrong AS number. You need Docker and about 500 MB of memory.

## Before you start

Builds on (learn these first):

- [[N01 - Switching & VLANs]]
- [[IP Routing]]

Already in your notes:

- [[Network Diagnostics & Packet Capture]]
- [[VPN & Overlay Networking]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Static against dynamic routing, administrative distance, link-state routing, neighbours and adjacency states, DR and BDR, the LSDB, cost, areas, passive interfaces, failover, troubleshooting adjacencies | [[OSPF in Practice]] |
| Autonomous systems, eBGP and iBGP, sessions and states, the BGP table and path attributes, best-path selection, prefix filters in and out, default routes from a provider, RPKI and route leaks, BGP in the cloud | [[BGP for Sysadmins]] |

## Using AI here

Where it helps:

- Explaining a routing table, an OSPF database or a BGP path in plain words
- Converting configuration between FRRouting, Cisco IOS, JunOS and MikroTik

Keep it safe:

- Routing configs reveal your addressing plan, peers and sometimes MD5 passwords: remove them before pasting
- A wrong prefix filter announced to a provider can take a company, or part of the internet, offline. Never apply AI-written BGP configuration without reading every line and testing it in a lab like this one first

## Certifications

- Cisco CCNA (200-301): IP Connectivity domain (single-area OSPFv2)
- CompTIA Network+ (N10-009)
- BGP is CCNP level; this spine covers what a sysadmin or cloud engineer needs to read and run it

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[OSPF in Practice]]: Run a link-state protocol inside a network and keep it healthy
1. [[BGP for Sysadmins]]: Connect to a provider, control what you accept and announce, and read the BGP table

## Capstone task

> [!example] Scenario
> A company with three sites wants its site routers to find each other automatically and survive a link failure. The head office also gets a second internet provider, and the company wants traffic to use the first provider unless it fails.

- [ ] The lab extended with a fourth internal router and a second provider router (AS 65003) connected to r3, both added to `compose.yaml` and `frr/`
- [ ] OSPF on all internal routers with passive LAN interfaces, router IDs set by hand, and costs chosen so that one link is preferred; the path predicted, then confirmed with `traceroute -I`
- [ ] A link cut while a ping runs, the reconvergence time measured, then improved with BFD or shorter timers and measured again
- [ ] eBGP to both providers, each with prefix lists in and out, and `local-preference` making provider 1 preferred for outbound traffic; the BGP table shown before and after
- [ ] Provider 1's session shut down, traffic moving to provider 2, then back
- [ ] Three faults introduced and found from the outputs alone: an OSPF MTU or timer mismatch, a missing `network` statement, and a BGP filter that drops the default route
- [ ] A short runbook: the five commands you run first when "the WAN is down", and what each output tells you

Done when someone else can run `./up.sh`, see the preferred paths you predicted, cut any single link and still reach every LAN and the internet.
