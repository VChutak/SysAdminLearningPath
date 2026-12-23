---
title: "VLANs & Trunks"
parent: "[[N01 - Switching & VLANs]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "VLAN"
  - "VLANs"
  - "802.1Q"
  - "trunk port"
  - "native VLAN"
  - "VLAN hopping"
tags: [networking, switching, vlan, layer2]
category: Networking Roadmap
verified: 2026-12-22
---

# VLANs & Trunks

**Parent:** [[N01 - Switching & VLANs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> A VLAN (virtual LAN) splits one physical switch into several separate networks. Staff, guests, phones, printers and servers share the same switches and cables but cannot reach each other unless a router or firewall lets them. Almost every company network is built from VLANs, and "which VLAN is this port in?" is a daily question.

> [!abstract] What you will be able to do after this note
> - Explain what a VLAN separates and why companies use them
> - Configure access and trunk ports, on a Linux bridge and in Cisco syntax
> - Read 802.1Q tags in `tcpdump -e` and write capture filters that see tagged traffic
> - Route between VLANs (router on a stick, Layer 3 switch) and put a Linux host on several VLANs
> - Explain VLAN hopping and the settings that stop it

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Network Access: VLANs, trunks, native VLAN, inter-VLAN routing |
> | **CompTIA Network+ (N10-009)** | VLANs, 802.1Q, network segmentation |

---

## 1. What a VLAN Is

> [!model] Mental model: coloured stickers on switch ports
> Give every port a colour. Frames only travel between ports of the same colour, as if each colour had its own switch. A broadcast from a red port never reaches a blue port. To get from red to blue, traffic must leave through a router, where you can filter it.

Each VLAN is a separate broadcast domain and usually a separate IP subnet:

| VLAN | Name | Subnet |
| :--- | :--- | :--- |
| 10 | Staff | 10.10.0.0/24 |
| 20 | Phones | 10.20.0.0/24 |
| 30 | Guests | 10.30.0.0/24 |
| 99 | Management | 10.99.0.0/24 |

Why companies use them:

- **Security**: guests and IoT devices cannot reach staff PCs or servers without passing a firewall. This is network segmentation, required by most security standards (PCI DSS, ISO 27001, NIS2 guidance).
- **Smaller broadcast domains**: fewer ARP and DHCP broadcasts per host.
- **Flexibility**: a person moves desks and keeps their network by changing one port's VLAN, not recabling.

VLAN IDs run from 1 to 4094. VLAN 1 is the default on every port of a new switch.

**Practice:**
- [ ] Draw the VLAN plan for a small office with staff, printers, phones, guests and a server room, and give each VLAN a subnet
- [ ] Write down which VLANs should be able to reach which, and what would enforce it

---

## 2. Access Ports and Trunk Ports

> [!model] Mental model: local streets and a motorway with lane markings
> An access port is a local street: it belongs to one VLAN and the device on it never knows VLANs exist. A trunk is a motorway between switches that carries many VLANs at once; each frame wears a tag saying which lane it is in.

- **Access port**: one VLAN, frames untagged. The switch adds the tag when the frame enters and removes it when it leaves. PCs, printers and most servers sit on access ports.
- **Trunk port**: many VLANs, frames tagged with **802.1Q**. Used between switches, toward routers and firewalls, and to hypervisors that host VMs in several VLANs.

The **802.1Q tag** is 4 bytes inserted after the source MAC: the TPID `0x8100` (which `tcpdump` shows as `ethertype 802.1Q`), then 3 bits of priority (PCP, used for QoS), 1 bit DEI and a 12-bit VLAN ID. The same ARP request from `h1`, first on its access port, then on the trunk:

```text
02:00:00:00:10:01 > ff:ff:ff:ff:ff:ff, ethertype ARP (0x0806), length 42: Request who-has 10.10.0.3 tell 10.10.0.1, length 28
02:00:00:00:10:01 > ff:ff:ff:ff:ff:ff, ethertype 802.1Q (0x8100), length 46: vlan 10, p 0, ethertype ARP (0x0806), Request who-has 10.10.0.3 tell 10.10.0.1, length 28
```

Four bytes longer, with `vlan 10` added. (These frames were built with Scapy by `lab/netlab/frames/mkvlan.py` and decoded by `tcpdump`, so you can read them without a switch.)

The **native VLAN** is the one VLAN a trunk carries untagged (VLAN 1 unless changed). Both ends must agree, or frames leak between VLANs; Cisco logs `%CDP-4-NATIVE_VLAN_MISMATCH`.

In the lab, `sudo ./switching.sh vlan` turns on VLAN filtering on the Linux bridges:

```bash
ip link set sw1 type bridge vlan_filtering 1
bridge vlan add dev sw1-h1 vid 10 pvid untagged   # access port in VLAN 10
bridge vlan del dev sw1-h1 vid 1                  # and not in the default VLAN
bridge vlan add dev sw1-p2 vid 10-20              # trunk: VLANs 10 to 20, tagged
bridge vlan show
```

`pvid` means untagged frames arriving on the port go into that VLAN; `untagged` means frames leave the port without a tag.

The Cisco equivalent:

```text
interface GigabitEthernet1/0/5
 switchport mode access
 switchport access vlan 10
interface GigabitEthernet1/0/48
 switchport mode trunk
 switchport trunk allowed vlan 10,20,30,99
 switchport trunk native vlan 999
 switchport nonegotiate
```

Follow a frame yourself. The tracer below has two switches, a trunk between them and a router on a stick. Start with the scenarios, then change ports in the table: remove a VLAN from the allowed list, make the native VLANs differ, move a PC to another VLAN, and see where the frame is tagged, untagged or dropped.

```explore vlantrace
```

**Practice:**
- [ ] On your Fedora laptop, run `sudo ./switching.sh up`, then `vlan`, and show that `h1` reaches `h3` (both VLAN 10) but not `h2` (VLAN 20)
- [ ] Read `bridge vlan show` and mark each port as access or trunk

---

## 3. Seeing VLANs in Captures

> [!model] Mental model: a filter that reads the envelope, not the letter inside
> A capture filter like `arp` looks at the EtherType right after the MAC addresses. In a tagged frame that position holds `0x8100`, the tag. The ARP is one layer further in, so the plain filter never sees it.

Capture on a trunk or a hypervisor uplink and tagged frames are common. `tcpdump -e` shows the link-layer header, including the tag:

```bash
tcpdump -enn -i eth1                 # -e: MAC addresses and VLAN tags
tcpdump -enn -i eth1 'vlan 10'       # only frames tagged VLAN 10
tcpdump -nn  -i eth1 'vlan and arp'  # ARP inside any VLAN tag
```

Every `vlan` keyword in a filter moves the rest of the filter past one tag. `arp` alone finds only untagged ARP; `vlan and arp` finds ARP inside a tag; `vlan and vlan 10` matches frames whose *second* tag is 10.

Often the tag is not there at all: most network cards and drivers strip it on receive (VLAN offload), and a capture on a VLAN sub-interface like `eth0.10` shows untagged frames. To see tags, capture on the parent interface, or a SPAN or mirror port on the switch.

**Practice:**
- [ ] Generate the example frames (`python3 frames/mkvlan.py /tmp/v.pcap`) and run each filter above against them with `tcpdump -enn -r /tmp/v.pcap`
- [ ] Predict which frames `'vlan 20'` matches, then check

---

## 4. Routing Between VLANs and VLANs on Linux

> [!model] Mental model: separate buildings with one gatehouse
> VLANs are separate buildings. People pass between them only through the gatehouse, the router or firewall, where rules decide who may go where.

Three common designs:

- **Router on a stick**: one trunk to a router or firewall, with a sub-interface per VLAN acting as each VLAN's gateway. Simple and common in small offices (pfSense, OPNsense, MikroTik, a Linux box).
- **Layer 3 switch**: the switch routes between VLANs itself using SVIs (switch virtual interfaces, `interface Vlan10` on Cisco). Fast; filtering needs ACLs on the switch.
- **Firewall as gateway** for sensitive VLANs: the switch sends guest and IoT traffic to the firewall, which enforces policy and logs it.

A Linux router on a stick, or a server that must sit in two VLANs, uses VLAN sub-interfaces:

```bash
# iproute2 (temporary)
ip link add link eth1 name eth1.10 type vlan id 10
ip addr add 10.10.0.1/24 dev eth1.10
ip link set eth1.10 up
sysctl -w net.ipv4.ip_forward=1        # to route between them

# NetworkManager on Fedora/RHEL (persistent)
nmcli con add type vlan con-name vlan10 dev eth1 id 10 ipv4.method manual ipv4.addresses 10.10.0.1/24
```

Hypervisors do the same at scale: a Proxmox or libvirt host's uplink is a trunk, each VM's virtual NIC joins a VLAN on a VLAN-aware bridge. In the cloud, VLANs become VPC subnets and security groups: [[VPC Networking on AWS]].

**Practice:**
- [ ] On a Fedora VM, create `eth0.30` with `nmcli`, then show it with `ip -d link show eth0.30` and find the VLAN ID in the output
- [ ] Draw where filtering happens in each of the three designs above

---

## 5. VLAN Hopping and Other Mistakes

> [!model] Mental model: a forged sticker
> VLANs are only as strong as the switch configuration. If a host can put its own tag on a frame, or talk a port into becoming a trunk, the coloured stickers mean nothing.

Two classic attacks, both stopped by configuration:

- **Switch spoofing**: Cisco ports default to negotiating a trunk with DTP (Dynamic Trunking Protocol). An attacker's laptop pretends to be a switch, gets a trunk and reaches every VLAN. Fix: `switchport mode access` and `switchport nonegotiate` on every user port.
- **Double tagging**: the attacker, on an access port in the trunk's native VLAN, sends a frame with two tags:

  ```text
  02:00:00:00:66:66 > 02:00:00:00:10:03, ethertype 802.1Q (0x8100), length 50: vlan 1, p 0, ethertype 802.1Q (0x8100), vlan 10, p 0, ethertype IPv4 (0x0800), 10.66.0.6 > 10.10.0.3: ICMP echo request, id 0, seq 0, length 8
  ```

  The first switch removes the outer tag (VLAN 1, the native VLAN, goes untagged on the trunk) and sends the frame on. The next switch sees the inner tag, VLAN 10, and delivers it into VLAN 10. One-way only, since replies cannot return, but enough for some attacks. Fix: make the native VLAN an unused VLAN that no access port is in (999 above), or tag the native VLAN too (`vlan dot1q tag native`).

Other habits that matter:

- Do not use VLAN 1 for anything; move unused ports into a "parking" VLAN and shut them down.
- Allow on each trunk only the VLANs it needs (`switchport trunk allowed vlan`).
- Keep switch management in its own VLAN, reachable only from admin machines.
- Remember a VLAN is not a firewall: VLANs separate, the router or firewall between them decides what is allowed.

**Practice:**
- [ ] Explain, using the double-tagged frame above, why the attack needs the attacker to be in the native VLAN
- [ ] List the five interface lines you would put on every user port of a Cisco switch, with one sentence each

---

## 6. What You Will Stumble Upon at Work

- **Tickets like "new PC has no network"**: the port is in the wrong VLAN, or still in VLAN 1. Check with `show interfaces status` or the switch's web UI.
- **A VLAN missing from a trunk**: hosts in one building cannot reach the gateway. `show interfaces trunk` lists the VLANs each trunk allows and forwards.
- **IP phones with a PC behind them**: the switch port has a data VLAN (untagged, for the PC) and a voice VLAN (tagged, for the phone), learned by the phone through LLDP-MED or CDP.
- **Hypervisor uplinks** that must be trunks: a new VM VLAN works only after the network team adds it to the trunk.
- **Wi-Fi SSIDs mapped to VLANs**: staff SSID to VLAN 10, guest SSID to VLAN 30; see [[N04 - Wi-Fi for Admins]].
- **Captures without tags** because the NIC stripped them: capture on a SPAN port or the parent interface.
- **Microsegmentation** in data centres and clouds, which goes beyond VLANs: policies per workload instead of per subnet.

---

## Read the Output

Real `tcpdump` output from the example frames in `lab/netlab/frames/mkvlan.py`. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Two frames from the same host:
> ```text
> 02:00:00:00:10:01 > ff:ff:ff:ff:ff:ff, ethertype ARP (0x0806), length 42: Request who-has 10.10.0.3 tell 10.10.0.1
> 02:00:00:00:10:01 > ff:ff:ff:ff:ff:ff, ethertype 802.1Q (0x8100), length 46: vlan 10, p 0, ethertype ARP (0x0806), Request who-has 10.10.0.3 tell 10.10.0.1
> ```
> > [!note]- What it means
> > The same ARP request: first as it leaves `h1` on its access port (untagged), then on a trunk between switches, where the switch has added an 802.1Q tag for VLAN 10. The frame grew by exactly 4 bytes, the size of the tag. `p 0` is priority 0, ordinary traffic.

> [!output] A frame on a trunk:
> ```text
> 02:00:00:00:10:02 > 02:00:00:00:10:03, ethertype 802.1Q (0x8100), length 46: vlan 20, p 5, ethertype IPv4 (0x0800), 10.20.0.2 > 10.20.0.9: ICMP echo request
> ```
> > [!note]- What it means
> > VLAN 20 with priority 5. The 3-bit PCP field in the tag carries the frame's class of service; 5 is conventionally used for voice, so switches queue it ahead of ordinary data. Priority only exists in tagged frames, which is one reason IP phones use a tagged voice VLAN.

> [!output] The same capture file, read with two filters:
> ```text
> $ tcpdump -nn -r vlan.pcap 'arp'
> ARP, Request who-has 10.10.0.3 tell 10.10.0.1, length 28
> $ tcpdump -nn -r vlan.pcap 'vlan and arp'
> ARP, Request who-has 10.10.0.3 tell 10.10.0.1, length 28
> ```
> > [!note]- What it means
> > The file holds two ARP requests, one untagged and one tagged, but each filter matches only one of them. `arp` checks the EtherType directly after the MAC addresses, which in a tagged frame is `0x8100`. `vlan and arp` skips one tag first, so it matches only the tagged one. On a trunk, `arp` alone misses every ARP in a VLAN.

> [!output] A frame with two tags:
> ```text
> 02:00:00:00:66:66 > 02:00:00:00:10:03, ethertype 802.1Q (0x8100), length 50: vlan 1, p 0, ethertype 802.1Q (0x8100), vlan 10, p 0, ethertype IPv4 (0x0800), 10.66.0.6 > 10.10.0.3: ICMP echo request
> ```
> > [!note]- What it means
> > A double-tagged frame, the VLAN-hopping trick. The outer tag is VLAN 1, the default native VLAN: the first switch strips it and sends the frame untagged across the trunk. The next switch then reads the inner tag, VLAN 10, and delivers a frame from an attacker outside VLAN 10 to `10.10.0.3` inside it. A native VLAN no host uses, or tagging the native VLAN, stops it. Ordinary access ports should never receive tagged frames at all.

---

## Self-Check Questions

> [!question]- 1. What does a VLAN separate?
> Broadcast domains: hosts in different VLANs cannot exchange frames directly and need a router or firewall to talk, even on the same switch.

> [!question]- 2. What is the difference between an access port and a trunk port?
> An access port carries one VLAN untagged, for an end device. A trunk carries many VLANs, each frame tagged with 802.1Q, between switches, routers, firewalls and hypervisors.

> [!question]- 3. What is in an 802.1Q tag?
> TPID 0x8100, 3 bits of priority (PCP), 1 bit DEI and a 12-bit VLAN ID: 4 bytes after the source MAC.

> [!question]- 4. What is the native VLAN?
> The VLAN a trunk carries untagged. Both ends must agree on it.

> [!question]- 5. Why might `tcpdump arp` show nothing on a trunk full of ARP traffic?
> The ARP frames are tagged; the filter sees EtherType 0x8100. Use `vlan and arp`.

> [!question]- 6. Why might a capture show no VLAN tags at all on a tagged link?
> The NIC or driver strips tags on receive (VLAN offload), or you captured on a VLAN sub-interface. Capture on the parent interface or a mirror port.

> [!question]- 7. Name two ways to route between VLANs.
> Router on a stick (one trunk, a sub-interface per VLAN) and a Layer 3 switch with SVIs. A firewall can act as the router on a stick to enforce policy.

> [!question]- 8. How does switch spoofing work and what stops it?
> The attacker negotiates a trunk with DTP and reaches every VLAN. `switchport mode access` and `switchport nonegotiate` on user ports stop it.

> [!question]- 9. Why does double tagging work only in one direction?
> The attacker's frame reaches the target VLAN, but the reply is tagged for the target VLAN and is never delivered back to the attacker's VLAN.

> [!question]- 10. Is a VLAN a security boundary?
> It separates traffic, but security comes from the router or firewall between VLANs and from correct switch configuration. A misconfigured switch lets traffic cross.

---

## Quick Cheat Sheet

| Goal | Linux | Cisco IOS |
| :--- | :--- | :--- |
| VLAN-aware bridge | `ip link set br0 type bridge vlan_filtering 1` | default |
| Access port | `bridge vlan add dev P vid 10 pvid untagged` | `switchport mode access`, `switchport access vlan 10` |
| Trunk | `bridge vlan add dev P vid 10-20` | `switchport mode trunk`, `switchport trunk allowed vlan 10,20` |
| Show VLANs | `bridge vlan show` | `show vlan brief`, `show interfaces trunk` |
| Host VLAN interface | `ip link add link eth0 name eth0.10 type vlan id 10` | `interface Gi0/0.10`, `encapsulation dot1Q 10` |
| Persistent on Fedora | `nmcli con add type vlan dev eth0 id 10 ...` | |
| Capture tags | `tcpdump -enn -i eth0 'vlan 10'` | `monitor session 1 source interface ...` |
| Stop trunk negotiation | | `switchport nonegotiate` |

---

## Connections

- **Parent:** [[N01 - Switching & VLANs]]
- **Previous:** [[Ethernet Switching & Spanning Tree]]
- **Related:** [[Network Configuration]], [[Network Diagnostics & Packet Capture]], [[VPC Networking on AWS]], [[Firewall & Packet Filtering]]
