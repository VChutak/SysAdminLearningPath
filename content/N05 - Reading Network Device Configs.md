---
title: "N05 - Reading Network Device Configs"
parent: "[[Networking Roadmap]]"
order: 305
status: core-concept
track: network
requires:
  - "[[N02 - Routing Protocols]]"
  - "[[N03 - Network Device Security]]"
tags: [networking, roadmap, cisco, junos, mikrotik, pfsense, backup, drift, automation, ansible]
category: Networking Roadmap
verified: 2026-12-23
difficulty: hard
outcome: "Open a Cisco, Juniper, MikroTik or pfSense config you did not write and say what the device does, back up device configs into git and find drift against the intended config, and change many devices safely with Netmiko and Ansible, with a dry run first and a way back."
---

# N05 - Reading Network Device Configs

**Parent:** [[Networking Roadmap]] | **Previous:** [[N04 - Wi-Fi for Admins]]

> [!info] Core Spine Node (Networking track)
> Most network work a sysadmin does is not designing networks: it is opening a config someone else wrote and working out what it does, why something is blocked, or what changed since yesterday. This last spine of the Networking track covers reading configs on the four platforms you are most likely to inherit, keeping them in git and noticing when devices drift from what they should be, and changing many devices with scripts and playbooks instead of by hand.

> [!abstract] Spine node
> Four notes around one lab. `lab/netcfg/` has two parts in one Docker container. The first is a set of made-up configs for a branch office network: a Cisco IOS XE router and access switch, a Juniper SRX, a MikroTik router and a pfSense firewall, with small Python tools that turn each into tables and flat lists you can check. The second is two live FRRouting routers running OSPF between two LANs, reachable over SSH from the container, which plays the automation server. You back them up into git, make the kinds of by-hand changes that cause outages and find them by drift checks, and put them right with Netmiko and Ansible, dry run first. You need Docker and about 600 MB of disk.

## Before you start

Builds on (learn these first):

- [[N02 - Routing Protocols]]: the lab's routers run OSPF, and the configs route with OSPF and static routes
- [[N03 - Network Device Security]]: ACLs, management access and logging are half of every config

Already in your notes:

- [[N01 - Switching & VLANs]]: access ports, trunks and subinterfaces in every config
- [[Git for Sysadmins]]: config backups and intended configs live in git
- [[Ansible Basics]] and [[Python for Sysadmins]]: the automation tools of the last note
- [[Firewall & Packet Filtering]]: MikroTik's chains and pfSense's rules work like netfilter's

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Running and startup config, sections and indentation, a five-question reading order, subinterfaces and switchports, following ACL, NAT and VRF names, password types and scrubbing, ciscoconfparse2 | [[Cisco IOS Configs - Structure & Reading Order]] |
| JunOS hierarchy and `set` form, candidate config, `commit confirmed` and rollback, SRX zones and policies, MikroTik exports and firewall chains, pfSense and OPNsense `config.xml`, one idea in four syntaxes | [[JunOS, MikroTik & pfSense Configs]] |
| Why and how to back up configs, Oxidized and RANCID, reading and normalising diffs, intended config and drift, saved and unsaved changes, changes under change management | [[Config Backups, Diffs & Drift]] |
| The automation ladder, Netmiko scripts with before-and-after diffs, Ansible network modules and check mode, idempotency, resource modules, YANG, NETCONF and RESTCONF, safe automation habits | [[Network Automation - Netmiko, Ansible, NETCONF & RESTCONF]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar line or a whole section of a config from a platform you rarely see
- Translating a setting between vendors, as a first draft to check against the documentation
- Writing a first Netmiko script, playbook, TextFSM template or regular expression

Keep it safe:

- Scrub every config before pasting it anywhere outside the company: passwords, secrets, keys, SNMP communities, public addresses
- AI-written network config is often valid syntax with the wrong meaning. Run it with `--check` on a lab device first, and read every line before it touches a real one

## Certifications

- Cisco CCNA (200-301): NAT and ACLs on IOS (4.1, 5.6), and the whole automation and programmability domain (6.1 to 6.7)
- CompTIA Network+ (N10-009): configuration management and change management (3.1), infrastructure as code and drift (1.8)
- CompTIA Security+ (SY0-701): secure baselines, change management, automation and scripting
- Juniper JNCIA-Junos and Cisco CCNA Automation are the next steps if Juniper or automation becomes your speciality

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Cisco IOS Configs - Structure & Reading Order]]: Read a config you did not write, in an order that works
1. [[JunOS, MikroTik & pfSense Configs]]: The same ideas in three other shapes
1. [[Config Backups, Diffs & Drift]]: Know what changed, and what should be there
1. [[Network Automation - Netmiko, Ansible, NETCONF & RESTCONF]]: Change many devices without typing on each

## Capstone task

> [!example] Scenario
> You have just joined a company that bought two smaller firms. Nobody has a complete picture of the network: there are configs from four platforms in a shared folder, no backups in git, and the two core routers were "fixed by hand" during an outage last month. Your manager asks you to make the network understandable and keep it that way.

- [ ] A one-page summary of each of the five fixtures in `lab/netcfg/configs/`, answering the five questions of the reading order
- [ ] A findings list across all five configs: each with the file and line, the risk, and the fix as config lines for that platform
- [ ] The routers' configs backed up into git with `./backup.sh`, and a second backup after your changes, so the history shows them
- [ ] All three hand-changes found with `./drift.sh` and `./unsaved.sh`, each with a decision (put back, adopt or ask) and your reason
- [ ] The routers brought back to the intended config with Ansible: the `--check` output, the applied run, and a second run with `changed=0`
- [ ] One change of your own (for example a loopback address on r2, announced in OSPF) as a change file applied with `./change.py`, with `intended/` updated to match and `./drift.sh` clean
- [ ] A one-page plan for a real network: which backup tool, where the intended configs live, how often drift is checked, and who gets the alert

Done when another admin can run `./up.sh`, follow your notes to reproduce every finding and every fix, and see from the git history and the drift check that the routers match the intended configs.
