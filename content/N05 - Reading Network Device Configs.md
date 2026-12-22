---
title: "N05 - Reading Network Device Configs"
parent: "[[Networking Roadmap]]"
order: 305
status: core-concept
track: network
planned: true
requires:
  - "[[N02 - Routing Protocols]]"
  - "[[N03 - Network Device Security]]"
tags: [networking, roadmap, planned]
category: Networking Roadmap
verified: 2026-12-22
---

# N05 - Reading Network Device Configs

**Parent:** [[Networking Roadmap]] | **Previous:** [[N04 - Wi-Fi for Admins]]

> [!info] Planned spine
> Open a Cisco, Juniper, MikroTik or pfSense configuration you did not write and understand what it does.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[N02 - Routing Protocols]]
- [[N03 - Network Device Security]]

## What this spine will cover

- Cisco IOS structure: interfaces, `switchport`, routing, ACLs, `show running-config` sections
- JunOS hierarchy and `set` commands, MikroTik RouterOS, pfSense and OPNsense
- Diffing configs and finding drift, backups in Git
- Automating devices: Ansible network modules, NETCONF and RESTCONF, Netmiko
