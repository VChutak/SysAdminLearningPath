---
title: "SSIDs, VLANs & Roaming"
parent: "[[N04 - Wi-Fi for Admins]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "SSID to VLAN"
  - "guest Wi-Fi"
  - "client isolation"
  - "802.11r"
  - "fast roaming"
  - "wireless controller"
tags: [networking, wifi, vlan, roaming, guest]
category: Networking Roadmap
verified: 2026-12-23
---

# SSIDs, VLANs & Roaming

**Parent:** [[N04 - Wi-Fi for Admins]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> An office Wi-Fi is a few SSIDs, each one a door into a VLAN, broadcast by many access points that behave like one network. This note covers how SSIDs map to VLANs, how guest networks are kept away from everything else, how APs are managed (controller, cloud, standalone), and how devices move between APs without dropping calls. In the lab you will find a gap in guest isolation that many real networks have, and measure a roam with and without 802.11r.

> [!abstract] What you will be able to do after this note
> - Design SSIDs for staff, devices and guests, each in its own VLAN
> - Explain controller-based, cloud-managed and standalone APs, and CAPWAP
> - Isolate guests from each other and from internal networks, across all APs
> - Explain how roaming works and what 802.11r, k and v add
> - Read an AP's station list

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 2.6 wireless architectures and AP modes, 2.7 WLC connections, 2.9 WLAN configuration |
> | **CompTIA Network+ (N10-009)** | 2.3 wireless: SSID, BSSID, roaming, guest networks |
> | **CompTIA Security+ (SY0-701)** | 3.2 segmentation, 4.1 wireless hardening |

---

## 1. SSIDs Are Doors Into VLANs

> [!model] Mental model: three doors in the same wall
> One AP, three doors with different locks. Each door opens into a different corridor (VLAN), and the corridors meet only at the reception desk (the gateway's firewall).

An AP is a bridge between radio and cable. Each SSID is tagged into a VLAN on the AP's uplink, which is a trunk port on the switch ([[VLANs & Trunks]]). In the lab:

| SSID | Security | VLAN | Subnet | For |
| :--- | :--- | :--- | :--- | :--- |
| Corp | WPA3-Enterprise (802.1X) | 10 | 10.30.10.0/24 | staff laptops and phones |
| Office-Devices | WPA2-Personal | 30 | 10.30.30.0/24 | printers and devices that cannot do 802.1X |
| Guest | WPA3-Personal (SAE) | 50 | 10.30.50.0/24 | visitors, internet only |

Keep the number of SSIDs small, three or four at most: every SSID sends its own beacons about ten times a second, and with too many SSIDs the beacons alone eat a noticeable part of the airtime. Use 802.1X with dynamic VLANs ([[802.1X, RADIUS & Network Access Control]]) to put different staff groups in different VLANs on one SSID, instead of an SSID per department.

`./stations.sh` shows the APs' view: which device is on which SSID, its signal and how long it has been connected. `./isolate.sh` tests who can reach whom.

**Practice:**
- [ ] Run `./stations.sh` and `./isolate.sh`, and explain each line of the isolation matrix
- [ ] Read `conf/hostapd-ap1.conf` and find the line that maps each SSID to its bridge

---

## 2. Managing Many APs

> [!model] Mental model: one orchestra, one conductor
> Twenty musicians playing their own tempo is noise. A conductor (controller) keeps channels, power and settings in step.

| Model | How it works | Examples |
| :--- | :--- | :--- |
| **Controller-based** | Lightweight APs build a CAPWAP tunnel to a wireless LAN controller (WLC), which pushes config, picks channels and power, and often carries client traffic | Cisco Catalyst 9800, Aruba Mobility Controller |
| **Cloud-managed** | APs are configured from a vendor cloud portal; client traffic goes straight to the local switch | Cisco Meraki, Aruba Central, Juniper Mist, UniFi |
| **Standalone (autonomous)** | Each AP configured by itself | home routers, a single small-office AP |

With a controller, APs in **local mode** tunnel client traffic to the controller (central firewalling, but the controller becomes a bottleneck); in **FlexConnect** or local switching, traffic leaves the AP into the local VLAN. CCNA expects you to know CAPWAP (UDP 5246 control, 5247 data) and these modes. The common tasks are the same everywhere: SSIDs, VLANs, RF profiles (channels, power, width), firmware updates and the event log.

Manage APs like any other network device ([[Management Plane, Logging & Flow Monitoring]]): management VLAN, no default passwords, syslog, firmware tracking. A cloud portal adds one more admin account to protect with MFA.

---

## 3. Guest Networks and Client Isolation

> [!model] Mental model: hotel rooms on one corridor
> Guests share the corridor to the exit, but cannot open each other's rooms, and the staff wing is locked.

Two separate protections:

1. **Guests away from internal networks**: the gateway's firewall drops traffic from the guest VLAN to the internal VLANs (in the lab, the `inet wlan` nftables table: guests reach only the gateway and, in real life, the internet)
2. **Guests away from each other** (client isolation): one infected visitor laptop should not scan the others. hostapd's `ap_isolate=1` stops traffic between clients **on the same AP**

The second one has a gap, shown in the lab: move guest2 to ap1 (`./roam.sh guest2 ap1`) while guest1 stays on ap2, and `./isolate.sh` says guest1 reaches guest2 again. The frames left ap2 on the wired side, crossed the guest VLAN's bridge and came back through ap1, and neither AP saw two of its own clients talking. Real fixes are controller-wide isolation, or **private VLAN / port isolation** on the switch. The lab does the latter: `./guest-isolation.sh on` sets the bridge ports of both Guest SSIDs to `isolated`, so they can talk to the gateway but not to each other.

Also for guest networks:

- A **captive portal** (terms of use, or vouchers) for accountability; a changing passphrase for the guest SSID, shown at reception
- **Rate limits** per client, so one visitor's downloads do not fill the office line
- DNS filtering, and no access to management interfaces (the input chain in the lab drops guest traffic to the gateway itself, except DHCP and ping)

**Practice:**
- [ ] Reproduce the cross-AP gap and close it with `./guest-isolation.sh on`
- [ ] Check the counter on the guest drop rule with `./n.sh office nft list table inet wlan` after a test

---

## 4. Roaming: Moving Between APs

> [!model] Mental model: changing lanes at speed
> The car decides when to change lanes, not the road. A good road tells it which lanes are free and lets it change without stopping at a toll booth.

The **client decides** when to roam, usually when the signal from its AP falls below a threshold and a better AP is heard. A roam is a new association with the next AP; with WPA2/WPA3-Enterprise and nothing else, it includes a **full 802.1X login**, which can take hundreds of milliseconds and more with a remote RADIUS server. A voice call notices anything over about 150 ms.

The three helpers, all configured on the APs:

- **802.11r (Fast BSS Transition, FT)**: APs in one mobility domain share key material, so the roaming client skips the 802.1X exchange and the 4-way handshake becomes part of the reassociation
- **802.11k (neighbour reports)**: the AP tells the client which neighbours exist, so it scans fewer channels
- **802.11v (BSS transition management)**: the AP can suggest that a client moves, for load balancing or before maintenance

In the lab, `./roam.sh alice ap1` moves alice from ap2 to ap1. Run it once as is, then `./ft.sh on`, `./join.sh alice` and roam again: the EAP lines disappear from the log. Some old devices fail to connect when an SSID offers FT; vendors handle this with "adaptive" or mixed modes, and testing your device fleet before turning it on is part of the job.

**Sticky clients** stay on a distant AP at -80 dBm while a better one is next to them. Fixes: lower AP power, 802.11v suggestions, and as a last resort minimum-RSSI settings that disconnect weak clients.

**Practice:**
- [ ] Roam alice with fast roaming off and on, and compare the log lines and the handover time
- [ ] Roam guest2 (SAE) and explain why its roam is quicker than alice's full 802.1X roam

---

## 5. Mesh and Wired Backhaul

> [!model] Mental model: relay runners
> Every extra runner passes the baton, and every pass costs time.

APs should be cabled to the switch, ideally with PoE (one cable for data and power; Wi-Fi 6 and 7 APs often need 802.3at or 802.3bt). **Mesh** APs relay traffic wirelessly to an AP that has a cable; every hop uses airtime twice and adds latency. Mesh is a fix for places where a cable is impossible, not a design.

---

## 6. What You Will Stumble Upon at Work

- **Guest SSID bridged to the staff VLAN** by mistake after a change: visitors get internal addresses; test the matrix after every change
- **Too many SSIDs** from years of "just add one for this project"
- **Calls dropping while walking** through the building: roaming, and whether 802.11r is on and supported
- **An AP that lost its controller** after a network change and keeps old config, or stops serving clients, depending on the vendor

---

## Read the Output

Real output from the `lab/wifi/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./stations.sh`
> ```text
> AP/SSID              DEVICE    SIGNAL   CONNECTED  AUTHORIZED
> ap1/Office-Devices   printer   -30 dBm  20 s       yes
> ap2/Corp             alice     -27 dBm  67 s       yes
> ap2/Corp             bob       -27 dBm  55 s       yes
> ap2/Guest            guest1    -27 dBm  43 s       yes
> ap2/Guest            guest2    -27 dBm  31 s       yes
> ```
> > [!note]- What it means
> > The access points' view. Four of five devices are on ap2, the 5 GHz AP; only the printer is on ap1, because its SSID exists only there. "Authorized yes" means the device finished its login and key exchange; a device stuck at "no" is associated but failed authentication. In a real network this is where you notice one AP carrying most clients while its neighbour is idle.

> [!output] `./isolate.sh` after `./roam.sh guest2 ap1`
> ```text
> guest1  -> gw50     10.30.50.1      reaches   gateway, for DHCP and the internet
> guest1  -> guest2   10.30.50.107    reaches   another guest (client isolation)
> guest1  -> alice    10.30.10.119    blocked   staff VLAN (gateway firewall)
> guest1  -> printer  10.30.30.120    blocked   devices VLAN (gateway firewall)
> alice   -> printer  10.30.30.120    reaches   staff may print
> alice   -> bob      10.30.10.132    reaches   staff to staff
> ```
> > [!note]- What it means
> > With both guests on ap2, guest1 could not reach guest2. After guest2 roamed to ap1, it can: client isolation on each AP only stops traffic between that AP's own clients, and these frames crossed the wired guest VLAN between the two APs. The VLAN firewall still works (staff and devices are blocked). `./guest-isolation.sh on` isolates the guest bridge ports, and the second line goes back to blocked.

> [!output] `./roam.sh alice ap1` with fast roaming off
> ```text
> 1798017339.907849: wlan2: SME: Trying to authenticate with 02:00:00:00:00:00 (SSID='Corp' freq=2412 MHz)
> 1798017340.087633: wlan2: Trying to associate with 02:00:00:00:00:00 (SSID='Corp' freq=2412 MHz)
> 1798017340.126160: wlan2: Associated with 02:00:00:00:00:00
> 1798017340.162259: wlan2: CTRL-EVENT-EAP-STARTED EAP authentication started
> 1798017340.586029: wlan2: CTRL-EVENT-EAP-SUCCESS EAP authentication completed successfully
> 1798017340.638829: wlan2: WPA: Key negotiation completed with 02:00:00:00:00:00 [PTK=CCMP GTK=CCMP]
> 1798017340.639856: wlan2: CTRL-EVENT-CONNECTED - Connection to 02:00:00:00:00:00 completed
> handover: 732 ms from the first frame to the new AP to connected
> ```
> > [!note]- What it means
> > alice moved from ap2 to ap1 and did a full EAP-TLS login on the way: EAP started at .162 and succeeded at .586, over 400 ms of the 732 ms handover, even with the authentication server in the same box. A voice call would drop audio. The timestamps are seconds since 1970 with microseconds, which makes subtracting easy.

> [!output] `./roam.sh alice ap1` with `./ft.sh on`
> ```text
> 1798017358.144055: wlan2: SME: Trying to authenticate with 02:00:00:00:00:00 (SSID='Corp' freq=2412 MHz)
> 1798017358.372686: wlan2: Trying to associate with 02:00:00:00:00:00 (SSID='Corp' freq=2412 MHz)
> 1798017358.408384: wlan2: Associated with 02:00:00:00:00:00
> 1798017358.409220: wlan2: WPA: Key negotiation completed with 02:00:00:00:00:00 [PTK=CCMP GTK=CCMP]
> 1798017358.409892: wlan2: CTRL-EVENT-CONNECTED - Connection to 02:00:00:00:00:00 completed
> handover: 266 ms from the first frame to the new AP to connected
> ```
> > [!note]- What it means
> > The same roam with 802.11r: no EAP lines at all, and the keys were ready less than a millisecond after the association. ap1 got alice's key material from ap2 (same mobility domain) during the FT authentication step, which is where most of the remaining time went. Roaming back to ap2 afterwards took 108 ms. With a RADIUS server across a WAN link, the difference is far larger than in the lab.

---

## Self-Check Questions

> [!question]- 1. What is the difference between an SSID and a BSSID?
> The SSID is the network name; a BSSID is one AP radio's MAC address for that SSID.

> [!question]- 2. Why keep the number of SSIDs small?
> Each SSID sends its own beacons, which use airtime on every channel.

> [!question]- 3. How do several SSIDs reach different VLANs?
> Each SSID is tagged into its own VLAN on the AP's trunk uplink.

> [!question]- 4. What is CAPWAP?
> The tunnel protocol between lightweight APs and a wireless LAN controller (UDP 5246 and 5247).

> [!question]- 5. Why does `ap_isolate` alone not isolate guests on different APs?
> It works only inside one AP; traffic between APs crosses the wired VLAN.

> [!question]- 6. How can you isolate guests across APs?
> Controller-wide isolation, or private VLANs or isolated ports on the switch.

> [!question]- 7. Who decides when a client roams?
> The client.

> [!question]- 8. What does 802.11r change during a roam?
> The client skips the full 802.1X login; keys come from the mobility domain.

> [!question]- 9. What do 802.11k and 802.11v do?
> k: the AP reports neighbour APs; v: the AP can suggest that a client moves.

> [!question]- 10. Why is mesh a last resort?
> Each wireless hop uses airtime again and adds latency.

---

## Quick Cheat Sheet

| Goal | Where | Lab |
| :--- | :--- | :--- |
| SSID to VLAN | AP or controller SSID profile; trunk on the switch port | `bridge=` lines in `conf/hostapd-ap1.conf` |
| Who is on which AP | Controller client list | `./stations.sh` |
| Guest isolation on one AP | Client isolation, peer-to-peer blocking | `ap_isolate=1` |
| Guest isolation across APs | Controller isolation, private VLAN, isolated ports | `./guest-isolation.sh on` |
| Guest to internal | Firewall on the gateway | `./isolate.sh` |
| Fast roaming | 802.11r, mobility domain | `./ft.sh on`, `./roam.sh DEVICE ap1` |

---

## Connections

- **Parent:** [[N04 - Wi-Fi for Admins]]
- **Previous:** [[Radio Basics - Bands, Channels & Signal]]
- **Next:** [[WPA2, WPA3 & 802.1X on Wi-Fi]]
- **Related:** [[VLANs & Trunks]], [[Firewall & Packet Filtering]], [[Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security]]
