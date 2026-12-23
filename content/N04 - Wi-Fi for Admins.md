---
title: "N04 - Wi-Fi for Admins"
parent: "[[Networking Roadmap]]"
order: 304
status: core-concept
track: network
requires:
  - "[[N01 - Switching & VLANs]]"
tags: [networking, roadmap, wifi, 802.11, wpa3, 802.1x, roaming]
category: Networking Roadmap
verified: 2026-12-23
difficulty: medium
outcome: "Run office Wi-Fi that works and is safe: plan bands, channels and power, map SSIDs to VLANs and isolate guests across access points, choose between WPA2, WPA3 and 802.1X with certificates, and troubleshoot a failing connection step by step from a Linux client."
---

# N04 - Wi-Fi for Admins

**Parent:** [[Networking Roadmap]] | **Previous:** [[N03 - Network Device Security]] | **Next:** [[N05 - Reading Network Device Configs]]

> [!info] Core Spine Node (Networking track)
> In most small and mid-sized companies, the sysadmin also owns the Wi-Fi, and Wi-Fi produces more tickets than the wired network. This spine covers what an admin needs without becoming a radio engineer: how bands, channels and signal behave, how SSIDs, VLANs and access points fit together, how WPA3 and 802.1X keep the network closed, and how to find out why one device cannot connect.

> [!abstract] Spine node
> Four notes around one lab. `lab/wifi/` uses Linux's simulated radios (`mac80211_hwsim`) to build an office inside one Docker container: two access points running hostapd (2.4 and 5 GHz), three SSIDs bridged to staff, device and guest VLANs, and five devices running wpa_supplicant, among them a laptop with an EAP-TLS certificate, a phone with PEAP, two guest phones with WPA3-Personal and a WPA2-only printer. You read scans and regulatory domains, watch a DFS wait and a radar hit, find a gap in guest isolation, measure a roam with and without 802.11r, watch logins frame by frame, and solve four tickets from real offices. Nothing transmits: the radios exist only in the kernel. You need Docker, sudo and about 300 MB of disk.

## Before you start

Builds on (learn these first):

- [[N01 - Switching & VLANs]]: every SSID ends up in a VLAN on a trunk

Already in your notes:

- [[802.1X, RADIUS & Network Access Control]]: Wi-Fi Enterprise is 802.1X on a radio port
- [[TLS Certificates]]: EAP-TLS and server validation depend on them
- [[DHCP]] and [[Firewall & Packet Filtering]]: the address and the rules behind each SSID
- [[Network Troubleshooting]]: the general method this spine applies to Wi-Fi

## What this spine covers

| Topic | Where |
| :--- | :--- |
| 2.4, 5 and 6 GHz, non-overlapping channels, channel width, dBm and SNR, regulatory domains, DFS and radar, Wi-Fi 4 to 7, coverage and capacity planning | [[Radio Basics - Bands, Channels & Signal]] |
| SSIDs mapped to VLANs, controller and cloud-managed APs, CAPWAP, guest networks, client isolation within and across APs, roaming with 802.11r, k and v, mesh | [[SSIDs, VLANs & Roaming]] |
| WEP to WPA3, PSK and the 4-way handshake, SAE, protected management frames, transition mode, WPA3-Enterprise, EAP-TLS and PEAP, server certificate validation | [[WPA2, WPA3 & 802.1X on Wi-Fi]] |
| Six-step method, nmcli, iw, wpa_cli, journalctl and netsh, log lines and reason codes, four lab tickets, client-side causes | [[Wi-Fi Troubleshooting from Linux]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar log line, reason code or controller event
- Turning a floor plan and headcount into a first estimate of AP count and channel plan, to check against a survey
- Translating SSID settings between vendors (Meraki, UniFi, Aruba, Cisco)

Keep it safe:

- Do not paste passphrases, RADIUS secrets, certificates' private keys or the company's internal SSID names into a public tool
- An AI estimate is not a site survey: walls, people and neighbours decide coverage, and only measurement shows them

## Certifications

- Cisco CCNA (200-301): wireless principles (1.11), architectures and AP modes (2.6 to 2.9), WPA, WPA2 and WPA3 (5.9, 5.10)
- CompTIA Network+ (N10-009): wireless standards, security and troubleshooting
- CompTIA Security+ (SY0-701): wireless security settings
- CWNA (Certified Wireless Network Administrator) is the vendor-neutral Wi-Fi certification, if Wi-Fi becomes your speciality

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Radio Basics - Bands, Channels & Signal]]: How Wi-Fi uses the air, and what limits it
1. [[SSIDs, VLANs & Roaming]]: Many access points, one network, separated users
1. [[WPA2, WPA3 & 802.1X on Wi-Fi]]: Who may join, and why nobody can listen in
1. [[Wi-Fi Troubleshooting from Linux]]: Find the step a connection fails at

## Capstone task

> [!example] Scenario
> A 40-person company is moving into a new floor: two open-plan areas, a meeting room and a reception. Today they have one WPA2-Personal network whose passphrase every former employee knows, and the printer and visitors share it. Your manager wants a design and a proof in the lab before the move.

- [ ] A design: SSIDs and their security, VLANs and subnets, which devices go where, and the firewall rules between them, as a table
- [ ] A channel and power plan for ap1 and ap2 with your reasons (bands, width, DFS or not), and `./reg.sh` output for your country
- [ ] In the lab: every device connected, `./stations.sh` and `./isolate.sh` saved, guests isolated across both APs
- [ ] A roam measured with and without `./ft.sh on`, and a note on which company devices you would test before enabling 802.11r
- [ ] Captures of one Personal and one Enterprise login, with every frame type labelled
- [ ] All four tickets solved, each with a short ticket note: symptom, cause, evidence, fix, prevention
- [ ] A one-page migration plan from the old shared passphrase to the new design: order of changes, how devices get their certificates or profiles, and how you roll back

Done when another admin can rebuild your design from `./up.sh`, reproduce your isolation matrix and roam timings, and understand from your ticket notes how each fault was found.
