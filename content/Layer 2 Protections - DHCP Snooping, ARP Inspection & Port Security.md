---
title: "Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security"
parent: "[[N03 - Network Device Security]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "DHCP snooping"
  - "dynamic ARP inspection"
  - "DAI"
  - "port security"
  - "rogue DHCP server"
  - "IP source guard"
tags: [networking, security, layer2, dhcp, arp, switching]
category: Networking Roadmap
verified: 2026-12-23
---

# Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security

**Parent:** [[N03 - Network Device Security]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> DHCP and ARP were designed for networks where everyone tells the truth. Any device on a VLAN can answer a DHCP request or claim an IP address, and the switch forwards it. Most of the time the "liar" is not an attacker but a home router someone plugged in, or a printer with a typo in its settings, and the result is an outage. This note reproduces both mistakes on a Linux bridge, then turns on the three switch features that stop them.

> [!abstract] What you will be able to do after this note
> - Explain why DHCP and ARP trust whoever answers, and what goes wrong
> - Recognise a rogue DHCP server from a client's lease and the switch's counters
> - Explain trusted and untrusted ports and the DHCP snooping binding table
> - Explain how dynamic ARP inspection uses that table, and what breaks if the table is incomplete
> - Configure port security and know when 802.1X is the better answer

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Security Fundamentals: DHCP snooping, dynamic ARP inspection, port security |
> | **CompTIA Network+ (N10-009)** | 4.0 Network security: rogue DHCP, ARP spoofing, port security |
> | **CompTIA Security+ (SY0-701)** | 2.4 network attacks (on-path, ARP poisoning); 4.5 port security |

---

## 1. Why Layer 2 Trusts Everyone

> [!model] Mental model: an office where anyone can answer the phone
> A new employee asks "who hands out desk numbers?" and takes the first answer. Later someone shouts "I am the post room!" and everyone starts handing them their mail.

- **DHCP**: a new device broadcasts a DISCOVER; *every* DHCP server on the VLAN may reply, and the client usually takes the first offer. The offer sets its address, **default gateway** and **DNS server** ([[DHCP]])
- **ARP**: a host asks "who has 10.20.10.1?" and believes any reply. Hosts also accept *gratuitous* ARP, an unrequested "10.20.10.1 is at this MAC", which devices send when they take an address ([[Ethernet & ARP-RARP]])

The switch forwards all of it, because it only looks at MAC addresses. The same weakness serves on-path attacks (ARP spoofing to intercept traffic, a rogue DHCP server handing out the attacker as gateway), which is why the fixes are security features. In this lab, the culprits are ordinary mistakes.

**Practice:**
- [ ] List what a client gets from a DHCP offer and which of those values redirect its traffic
- [ ] Explain what a gratuitous ARP is and why hosts accept it

---

## 2. A Rogue DHCP Server and DHCP Snooping

> [!model] Mental model: only the reception desk hands out badges
> The switch decides which ports may *answer* DHCP. Everyone may ask; only the port towards the real server may reply.

In `lab/netsec/`, the company DHCP server on r1 answers after 2 seconds, as a central server behind a relay often does. Someone plugs a home router into a wall socket "for better Wi-Fi", and its DHCP server answers at once:

```bash
./n.sh homertr dnsmasq --conf-file=/lab/conf/dnsmasq-homertr.conf
./dhcp.sh h2               # h2 now has 192.168.0.180 and gateway 192.168.0.1
./l2.sh snooping on
./dhcp.sh h2               # back to 10.20.10.111 from 10.20.10.1
./l2.sh show
```

**DHCP snooping** marks ports as **trusted** (the uplink towards the real server, `p-r1` here) or **untrusted** (every access port). DHCP server messages (OFFER, ACK) arriving on an untrusted port are dropped. While doing this the switch builds the **binding table**: for each lease it sees, which MAC got which IP on which port and VLAN. That table is the base for the next two features.

On Cisco:

```text
ip dhcp snooping
ip dhcp snooping vlan 10
interface GigabitEthernet1/0/48
 ip dhcp snooping trust
```

Remember the trust on the uplink: snooping without it drops the *real* server's replies, and nobody gets an address.

**Practice:**
- [ ] Reproduce the rogue lease, then fix it with snooping, and read the counter on the rule
- [ ] Explain why h2 kept getting a 192.168.0.x address even though the real server also answered

---

## 3. A Duplicate Address and ARP Inspection

> [!model] Mental model: checking ID against the guest list
> Every "I am 10.20.10.1" announcement is checked against who was actually given that address. Claims that do not match the list are thrown away.

Someone sets the printer's static address to 10.20.10.1, the gateway, instead of 10.20.10.50. The printer announces it with a gratuitous ARP and answers ARP requests for it. h1 now sends its traffic for the outside world to the printer, which drops it:

```bash
./dup-ip.sh                # h1's gateway entry now points at the printer's MAC; the web server fails
./l2.sh dai on
./dup-ip.sh                # the false ARP is dropped at the switch; h1 keeps working
```

**Dynamic ARP inspection (DAI)** checks every ARP packet on untrusted ports against the binding table: the sender's IP and MAC must match a known pair. The gateway's real ARP comes from the trusted uplink; the printer's claim does not match its binding (10.20.10.50) and is dropped.

The table must be complete. Devices with **static addresses** (printers, servers, cameras) never appear in DHCP, so they need static bindings (`ip arp inspection filter` with an ARP ACL on Cisco; the lab adds the printer by hand). Turn on DAI before the table is complete and those devices lose the network: a classic outage of a security rollout. Roll out in **monitor mode** first where the platform supports it, or with logging, and check the drops.

A related feature, **IP Source Guard**, uses the same table to drop *IP* packets whose source address does not match the port's binding.

**Practice:**
- [ ] Run both `dup-ip.sh` cases and explain the two "h1 after" lines
- [ ] Remove the printer's static binding from `l2.sh`, turn on DAI and predict what happens to the printer

---

## 4. Port Security

> [!model] Mental model: a desk that only accepts its own laptop
> The port remembers which device belongs there. Anything else plugged in is ignored.

Port security limits which MAC addresses may send on a port, or how many. In the lab, `p-h1` is locked to h1's MAC; then someone unplugs h1 and plugs in their own laptop:

```bash
./swap-device.sh           # without port security the new device just works
./l2.sh portsec on
./swap-device.sh           # now it fails: the switch drops frames from the unknown MAC
./swap-device.sh back
```

On Cisco:

```text
interface GigabitEthernet1/0/1
 switchport port-security
 switchport port-security maximum 2
 switchport port-security mac-address sticky
 switchport port-security violation restrict
```

`sticky` learns the first MACs and saves them; `violation` decides what happens: `protect` (drop silently), `restrict` (drop and log, count), `shutdown` (put the port in err-disabled, the default, which needs an admin to recover). `maximum 2` allows a PC behind an IP phone.

Port security is simple but weak: MAC addresses are easy to change, and keeping lists of MACs per port does not scale. For real access control, use **802.1X** (next note), which asks *who* is connecting, not which MAC it claims. Port security is still useful against accidental loops and switches plugged into desk ports, together with **BPDU guard** (shut a port that receives Spanning Tree frames; [[Ethernet Switching & Spanning Tree]]).

**Practice:**
- [ ] Run the three `swap-device.sh` cases and read the switch table each time
- [ ] Decide which violation mode you would use on a reception desk port and why

---

## 5. Rolling These Out Safely

> [!model] Mental model: switch on the smoke detectors one room at a time
> Each feature drops traffic. Turn it on where you understand the traffic, watch what it drops, then widen.

- **Order**: DHCP snooping first (it builds the table), then DAI and IP Source Guard per VLAN, then port security or 802.1X on access ports
- **Trust only uplinks**: ports towards the DHCP server, other switches, and routers. Never user ports
- **Static devices**: list them and add bindings before DAI
- **Rate limits**: snooping and DAI inspect packets in the switch CPU; Cisco rate-limits untrusted ports (15 packets per second for ARP by default) and err-disables ports that exceed it
- **Logs**: send drops and violations to syslog; the first week's logs show every device you forgot
- **Wireless and virtual**: Wi-Fi controllers and hypervisor virtual switches have the same features (often called "DHCP guard", "ARP guard" or "MAC spoofing protection"); Hyper-V and VMware port settings are worth checking too

**Practice:**
- [ ] Write a rollout plan for a 48-port switch with PCs, two printers and an IP phone per desk
- [ ] Find where your hypervisor (or cloud) stops a VM from spoofing its MAC or IP

---

## 6. What You Will Stumble Upon at Work

- **"Half the floor has 192.168.0.x addresses"**: a home router plugged in; find its port from the switch MAC table, then turn on DHCP snooping
- **"The printer works, but everyone else lost the internet"**: a duplicate gateway address; `arp -a` on a PC shows the gateway with the wrong MAC
- **Err-disabled ports** after someone connected a small switch to a desk port
- **A DAI rollout that took the cameras offline**: static addresses with no bindings

---

## Read the Output

Real output from the `lab/netsec/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./dhcp.sh h2` with the home router plugged in
> ```text
> DHCPOFFER of 192.168.0.180 from 192.168.0.1
> DHCPACK of 192.168.0.180 from 192.168.0.1 (xid=0xa9d8f302)
> bound to 192.168.0.180 -- renewal in 21095 seconds.
> eth0@if5         UP             192.168.0.180/24
> default via 192.168.0.1 dev eth0
> ```
> > [!note]- What it means
> > h2 took the first offer, from the home router (192.168.0.1), not the company server (10.20.10.1). It is now in the wrong subnet with the wrong gateway and DNS server, so it cannot reach anything in the company. The 12-hour lease (renewal after about 5.9 hours) is typical of a home router. Every new device on this VLAN is affected until the rogue server is removed or blocked.

> [!output] `./l2.sh show` after DHCP snooping and ARP inspection
> ```text
> == rules
> iifname != "p-r1" udp sport 67 udp dport 68 counter packets 5 bytes 1640 drop  # dhcp-snooping: server reply on an untrusted port
> iifname != "p-r1" arp saddr ip . arp saddr ether != @bindings counter packets 8 bytes 224 drop  # arp-inspection: sender does not match a binding
> == bindings
> 10.20.10.110 . 02:00:00:00:00:11
> 10.20.10.111 . 02:00:00:00:00:12
> 10.20.10.50 . 02:00:00:00:00:50
> ```
> > [!note]- What it means
> > Snooping dropped 5 DHCP server messages that arrived on untrusted ports (the home router's offers and acks); only p-r1, the uplink to the real server, may send them. ARP inspection dropped 8 ARP packets whose sender IP and MAC did not match a binding: the printer claiming 10.20.10.1. The binding table holds the two DHCP leases and the printer's static address, added by hand.

> [!output] `./dup-ip.sh` without, then with, ARP inspection
> ```text
> h1 before: 10.20.10.1 dev eth0 lladdr 02:00:00:00:00:01 REACHABLE
> h1 after:  10.20.10.1 dev eth0 lladdr 02:00:00:00:00:50 STALE
> h1 -> web server: fails
> h1 before: 10.20.10.1 dev eth0 lladdr 02:00:00:00:00:01 REACHABLE
> h1 after:  10.20.10.1 dev eth0 lladdr 02:00:00:00:00:01 REACHABLE
> h1 -> web server: works
> ```
> > [!note]- What it means
> > Without DAI, the printer's gratuitous ARP replaced the gateway's MAC (…:01) with the printer's (…:50) in h1's ARP cache, so h1 sent all off-subnet traffic to a printer, and the web server stopped working. With DAI, the switch dropped the false ARP, h1's cache kept the real gateway, and nothing broke. An outage caused by a typo, prevented by a security feature.

> [!output] `./swap-device.sh` with port security on p-h1
> ```text
> device 02:00:00:00:00:99 on p-h1 -> gateway: fails
> switch table for p-h1:
>   02:00:00:00:00:11 master br0 static
> ```
> > [!note]- What it means
> > A device with a new MAC was plugged into h1's port and could not reach the gateway: the locked port only forwards frames from the MAC in its table, h1's, entered as static. Without the lock, the new device worked at once and its MAC appeared in the table. The same test with a changed MAC on the *allowed* device would pass, which is why 802.1X is the stronger control.

---

## Self-Check Questions

> [!question]- 1. Why can any device on a VLAN act as a DHCP server?
> DHCP has no authentication; clients take the first offer, and the switch forwards it.

> [!question]- 2. What does DHCP snooping drop, and which ports are trusted?
> DHCP server messages on untrusted ports; only uplinks towards the real DHCP server (and between switches) are trusted.

> [!question]- 3. What is the DHCP snooping binding table and what uses it?
> MAC, IP, port and VLAN of each lease the switch saw; DAI and IP Source Guard use it.

> [!question]- 4. What happens if you turn on snooping but forget to trust the uplink?
> The real server's replies are dropped and clients get no address.

> [!question]- 5. What does dynamic ARP inspection check?
> That the sender IP and MAC in each ARP packet on an untrusted port match a binding.

> [!question]- 6. Why do statically addressed devices break when DAI is turned on?
> They have no DHCP binding, so their ARP is dropped unless static bindings are added.

> [!question]- 7. What are the three port-security violation modes?
> protect (drop), restrict (drop, log and count), shutdown (err-disable the port).

> [!question]- 8. Why is port security weaker than 802.1X?
> MAC addresses are easy to change and lists do not scale; 802.1X authenticates the user or device.

> [!question]- 9. What does BPDU guard protect against?
> Switches plugged into access ports causing loops or topology changes; it shuts the port on receiving a BPDU.

> [!question]- 10. In what order would you roll out these features?
> DHCP snooping, then DAI and IP Source Guard per VLAN, then port security or 802.1X on access ports.

---

## Quick Cheat Sheet

| Goal | Cisco | Lab |
| :--- | :--- | :--- |
| DHCP snooping | `ip dhcp snooping`, `ip dhcp snooping vlan 10` | `./l2.sh snooping on` |
| Trust the uplink | `ip dhcp snooping trust` on the uplink | `iifname != "p-r1"` in the rule |
| Binding table | `show ip dhcp snooping binding` | `./l2.sh show` |
| ARP inspection | `ip arp inspection vlan 10`, `ip arp inspection trust` | `./l2.sh dai on` |
| Port security | `switchport port-security`, `maximum`, `violation restrict` | `./l2.sh portsec on` |
| Recover an err-disabled port | `shutdown`, `no shutdown` (or errdisable recovery) | |
| Find a device's port | `show mac address-table address MAC` | `./n.sh sw bridge fdb show` |
| Get a new lease | | `./dhcp.sh h2` |

---

## Connections

- **Parent:** [[N03 - Network Device Security]]
- **Previous:** [[Router ACLs & Control-Plane Protection]]
- **Next:** [[802.1X, RADIUS & Network Access Control]]
- **Related:** [[DHCP]], [[Ethernet & ARP-RARP]], [[Ethernet Switching & Spanning Tree]], [[VLANs & Trunks]]
