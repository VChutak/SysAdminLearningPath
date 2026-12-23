---
title: "Cisco IOS Configs - Structure & Reading Order"
parent: "[[N05 - Reading Network Device Configs]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "show running-config"
  - "IOS config"
  - "running config"
  - "startup config"
  - "Cisco config"
  - "ciscoconfparse"
tags: [networking, cisco, ios, config, acl, switchport]
category: Networking Roadmap
verified: 2026-12-23
---

# Cisco IOS Configs - Structure & Reading Order

**Parent:** [[N05 - Reading Network Device Configs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Sooner or later someone sends you a 400-line `show running-config` and asks "is this right?" or "why can't the printers reach the file server?". You did not write it, the person who did has left, and the device is in a branch office three hours away. This note gives you an order to read an IOS config in, shows how its pieces refer to each other, and uses a small Python tool to turn a config into tables you can check. The lab's fixtures are a made-up branch router and access switch.

> [!abstract] What you will be able to do after this note
> - Explain how an IOS config is laid out: global lines, sections, indentation
> - Tell the running config from the startup config, and save correctly
> - Read a config in a fixed order and summarise what the device does
> - Follow a name (an ACL, a VRF, a NAT list) from where it is defined to where it is used
> - Recognise the password types in a config, and remove secrets before sharing one
> - Parse a config with ciscoconfparse2 to answer questions about many devices at once

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 2.1 and 2.2 VLANs and trunks, 3.x IP routing, 4.1 NAT, 4.8 SSH access, 5.3 local passwords, 5.6 ACLs |
> | **CompTIA Network+ (N10-009)** | 3.1 configuration management (production and backup configs), 5.5 device configuration commands |
> | **CompTIA Security+ (SY0-701)** | 4.1 secure baselines and hardening of network devices |

---

## 1. How an IOS Config Is Laid Out

> [!model] Mental model: a building's directory board
> The top lines say what the building is called and its house rules. Below that, one block per room (each interface), then the routing, then the lists that say who may go where (ACLs), then the doors for staff only (management). An indented line belongs to the block above it, like a room number under a floor.

`show running-config` prints the config the device is using right now, in a fixed order that IOS chooses, not the order someone typed it. Three rules explain almost every line:

- A line at the left margin is a **global** setting (`hostname branch-rtr01`) or the start of a **section** (`interface GigabitEthernet0/0/1.10`, `router ospf 1`, `line vty 0 4`).
- A line indented by one space belongs to the section above it. Some sections have sub-sections, indented again (`address-family ipv4` under `vrf definition MGMT`).
- `!` is only a separator. It carries no meaning, and IOS adds it where it likes.

Defaults are not shown. An interface without `shutdown` is enabled; one without `switchport mode` on a switch is in dynamic mode (DTP, a bad default for access ports). To see defaults too: `show running-config all`, which is long.

There are two configs:

| | Where | Changes when |
| :--- | :--- | :--- |
| **running-config** | RAM | immediately, with every command in `configure terminal` |
| **startup-config** | NVRAM (flash) | only when you save: `copy running-config startup-config` or `write memory` |

A change you did not save is gone after a reload or a power cut. That is sometimes useful ("reload in 10" before a risky change, so the device comes back with its old config if you lock yourself out), and often a nasty surprise months later. `show archive config differences nvram:startup-config system:running-config` shows what is not saved yet. On IOS XE, also see `show archive` and `configure replace`, which swaps the whole running config for a saved one and works out the commands itself.

Narrowing the output on the device:

```text
show running-config | section ^interface GigabitEthernet0/0/1    # one block with its children
show running-config | include ^interface|description           # lines that match
show running-config | begin ^router ospf                       # from the first match on
show running-config interface GigabitEthernet0/0/1.20         # one interface
```

The lab does the same on files: `ios-query.py FILE section REGEX` prints each block whose first line matches, with the line numbers of the file:

```text
$ python3 ios-query.py configs/branch-rtr01.ios section '^router ospf'
  85  router ospf 1
  86   router-id 10.255.20.1
  87   passive-interface default
  88   no passive-interface Tunnel0
  89   network 10.20.10.0 0.0.0.255 area 20
  90   network 10.20.20.0 0.0.0.255 area 20
  91   network 172.16.0.0 0.0.0.3 area 0
```

`passive-interface default` with one `no passive-interface` is the safe pattern from [[OSPF in Practice]]: OSPF hellos go only over the tunnel to HQ, and the LANs are announced without anyone on them being able to form a neighbour.

**Practice:**
- [ ] Open `lab/netcfg/configs/branch-rtr01.ios` and mark each line as global, section start or child
- [ ] List the sections of the file in order, one line each
- [ ] Write down what you would lose if this router rebooted right after someone ran `configure terminal` changes without saving

---

## 2. A Reading Order That Works

> [!model] Mental model: who, where, how it routes, who may pass, who may manage
> Five questions, always in this order. When you can answer all five in a sentence each, you understand the device well enough to work on it.

Do not read top to bottom. Read in this order, making notes:

| # | Question | Look at |
| :--- | :--- | :--- |
| 1 | What is it? | `hostname`, `version`, model in `show version`, `vrf definition` |
| 2 | What is it connected to? | `interface` blocks: description, address or switchport, `shutdown` |
| 3 | How does it route? | `ip route`, `router ospf`, `router bgp`, `ip route vrf`, redistribution |
| 4 | What may pass? | `ip access-list`, `ip access-group`, `ip nat`, zone-based firewall, `crypto` and `tunnel` |
| 5 | Who may manage it, and where does it report? | `aaa`, `username`, `line vty`, `access-class`, `snmp-server`, `logging`, `ntp` |

For the lab's branch router, the five answers are:

1. **branch-rtr01**, IOS XE 17.9, with a separate routing table (VRF) **MGMT** for management traffic.
2. A WAN link to the ISP (198.51.100.10/29), a trunk to the switch carrying three VLANs as subinterfaces (users 10, printers 20, management 99 in the MGMT VRF), an IPsec tunnel to HQ, and a spare port that is shut.
3. A default route to the ISP, OSPF over the tunnel to HQ (area 0) with the two LANs in area 20, and a separate default route in the MGMT VRF.
4. Users and printers are NATed to the WAN address; WAN-IN lets in only the VPN, replies and pings; PRINTERS-IN limits printers to DHCP and one file server.
5. Logins go to TACACS+ first, with a local `breakglass` account if TACACS+ is unreachable; SSH only, from two management subnets; logs to 10.10.99.20, time from 10.10.99.123, both over the MGMT VRF.

That paragraph is what a colleague needs before touching the router. Writing it is also how you find problems: if a question has no answer (no `logging host`, no `ntp server`), that is a finding.

`ios-query.py FILE interfaces` answers question 2 as a table (see the first output card below), which is quicker than scrolling, and the same command works on fifty configs in a loop.

**Practice:**
- [ ] Answer the five questions for `configs/branch-sw01.ios` in one sentence each
- [ ] Run `python3 ios-query.py configs/branch-rtr01.ios interfaces` and compare it with your own notes on the interfaces
- [ ] Find one question the switch config cannot answer, and say why that matters

---

## 3. Interfaces, Subinterfaces and Switchports

> [!model] Mental model: a routed port is a door with an address; a switchport is a corridor with a colour
> A router interface (or subinterface) has an IP address: traffic stops there to be routed. A switchport has a VLAN: traffic of that colour flows through, and the switch has no address in it.

On the **router**, one physical port carries all VLANs as tagged frames, and each VLAN is a subinterface:

```text
interface GigabitEthernet0/0/1.20
 description PRINTERS
 encapsulation dot1Q 20          # frames tagged 20 belong here
 ip address 10.20.20.1 255.255.255.0
 ip access-group PRINTERS-IN in  # filter traffic arriving from the printers
 ip nat inside
```

The subinterface number (`.20`) is only a name; `encapsulation dot1Q 20` is what matters. They usually match, and when they do not, someone will misread it during an outage. The physical port (`Gi0/0/1`) has `no ip address`: it carries the tags, nothing more. This is "router on a stick" from [[VLANs & Trunks]].

On the **switch**, the same VLANs are switchports:

```text
interface GigabitEthernet1/0/3
 description printer 2nd floor
 switchport access vlan 20
 switchport mode access          # never a trunk, whatever the other end asks
 spanning-tree portfast          # an end device: no 30-second wait for STP

interface GigabitEthernet1/0/48
 description uplink to branch-rtr01 Gi0/0/1
 switchport trunk allowed vlan 10,20,99
 switchport mode trunk
 ip dhcp snooping trust          # DHCP answers may come from here (the router)
 ip arp inspection trust
```

What to check on every switchport:

- **Access ports**: `switchport mode access` set explicitly, the right VLAN, portfast, no port in VLAN 1. Unused ports shut and in a parking VLAN (here 666).
- **Trunks**: an `allowed vlan` list, not "all"; the native VLAN agreed on both ends (a mismatch leaks frames between VLANs); trust for DHCP snooping and ARP inspection only towards the router ([[Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security]]).
- **Descriptions** on every port that is up: the cable label, the device or the desk. "desk 2.05 - moved to 3rd floor" on a shut port is good practice; an up port without a description is a port nobody can identify at 2 AM.
- **`interface Vlan99`** is the switch's own management address (an SVI), and `ip default-gateway` is the switch's route for its own traffic. A layer 2 switch does not route user traffic.

A port in the wrong VLAN is the most common config fault in offices, and it looks perfect on its own: the line `switchport access vlan 1` on Gi1/0/6 is valid. Only comparing it with the other ports, or with the floor plan, shows it is wrong.

**Practice:**
- [ ] For each subinterface on the router, find the matching VLAN on the switch, and the switch ports in it
- [ ] Find the port on the switch that would let a device in the meeting room land in the wrong network, and write the fix as config lines
- [ ] Explain why the AP's trunk (Gi1/0/47) has native VLAN 99

---

## 4. Following Names: ACLs, NAT and VRFs

> [!model] Mental model: footnotes
> A name in a config is a footnote: `ip access-group WAN-IN in` says "see WAN-IN", and the list itself is somewhere else in the file. Reading a config is following footnotes both ways: from the use to the definition, and from the definition to every use.

IOS defines many things once and refers to them by name: ACLs, route maps, prefix lists, VRFs, crypto profiles, class maps. The two directions find different problems:

- **Use without definition**: `ip access-group PRINTER-IN in` when the list is called PRINTERS-IN. IOS accepts it, and an undefined ACL applied to an interface permits everything. The filter you think is there is not.
- **Definition without use**: an ACL nobody applies. Harmless for traffic, but someone may "fix" it believing it is live, and it adds noise for every reader.

`ios-query.py FILE acls` builds both directions in one table: each ACL, its type, how many entries, and every place it is used (an interface and direction, a `line vty`, a NAT rule). An entry "NOT USED" in that column is a question for whoever owns the device.

Reading an extended ACL entry, left to right: sequence number, permit or deny, protocol, source, destination, port:

```text
ip access-list extended PRINTERS-IN
 10 permit udp 10.20.20.0 0.0.0.255 any eq bootps                 # DHCP requests
 20 permit tcp 10.20.20.0 0.0.0.255 host 10.10.20.30 eq 445       # SMB to one file server
 30 deny ip any any log                                           # everything else, logged
```

First match wins, and every ACL ends with an invisible `deny ip any any` ([[Router ACLs & Control-Plane Protection]]). The explicit deny on line 30 adds only `log`, so you see what the printers try that they may not. An ACL applied `in` on the printers' subinterface filters traffic coming from the printers, before it is routed; `out` would filter traffic going towards them.

**NAT** in IOS has three parts in three places: `ip nat inside` and `ip nat outside` on the interfaces, an ACL saying which sources are translated (`NAT-INSIDE`), and the rule that joins them (`ip nat inside source list NAT-INSIDE interface Gi0/0/0 overload`, port address translation to the WAN address). The management VLAN is not in NAT-INSIDE, so management traffic never leaves through the ISP.

**VRFs** split the router into separate routing tables. `vrf forwarding MGMT` on Gi0/0/1.99 moves that subinterface into the MGMT table; `ip route vrf MGMT` and `logging host ... vrf MGMT` use it. Note that `vrf forwarding` removes the IP address from an interface when you type it, which is why it always appears above `ip address` in a config. A ping from the router to the syslog server fails unless you say `ping vrf MGMT 10.10.99.20`; colleagues lose hours to that.

**Practice:**
- [ ] Run `ios-query.py configs/branch-rtr01.ios acls`, and for each ACL say in one sentence what it protects
- [ ] Explain what WAN-IN line 35 (`established`) is for, and what breaks if you remove it
- [ ] Find every line that mentions the MGMT VRF and draw the management path from a laptop at HQ to the switch

---

## 5. Secrets in Configs, and Scrubbing Before Sharing

> [!model] Mental model: some locks are real and some are stickers
> A type 9 secret is a real lock: a slow hash you cannot reverse. A type 7 password is a sticker that says "locked": anyone can peel it off with a free tool in a second.

Password and key lines tell you what type of storage the device uses:

| You see | What it is | Safe? |
| :--- | :--- | :--- |
| `password 0 Summer2024` or `password Summer2024` | plain text | no |
| `password 7 0822455D0A16` | Vigenère-style scrambling (`service password-encryption`) | no: reversible in seconds |
| `secret 5 $1$...` | MD5 crypt | weak today |
| `secret 8 $8$...` | PBKDF2-SHA256 | yes |
| `secret 9 $9$...` | scrypt | yes, preferred |

`service password-encryption` only turns plain passwords into type 7: it hides them from someone looking over your shoulder, nothing more. Use `algorithm-type scrypt secret` for local users and enable, as the lab router does. SNMP v3 keys, TACACS+ and RADIUS keys (`key 7 ...`), pre-shared keys for VPNs (`crypto isakmp key`, `pre-shared-key`) and routing protocol keys are secrets too, and many of them can only be stored reversibly.

Every config you copy out of a device is therefore a sensitive file. Before you put it into a ticket, a chat, an AI tool or a public forum:

- Remove or replace every `password`, `secret`, `key`, `community`, `pre-shared-key` and certificate block
- Replace public addresses and the company's domain if the file leaves the company
- Keep the structure: the person helping you needs the lines, not the values

`ios-query.py FILE check` flags password lines with weak storage among its other checks. The lab router passes; a real inherited config often does not.

**Practice:**
- [ ] List every line in `configs/branch-rtr01.ios` that you would scrub before sharing it outside the company, and why
- [ ] Explain why changing `enable password` to `enable secret` is not enough if the old line is still in the backup history
- [ ] Run `ios-query.py configs/branch-sw01.ios check` and explain each finding

---

## 6. What You Will Stumble Upon at Work

- **A config from a ticket attachment** with no device to log in to: read it in the five-question order, and write your summary before you answer anything
- **Two hundred switch configs** and the question "which ports are still in VLAN 1?": that is a ten-line script with ciscoconfparse2, not an afternoon of scrolling
- **An ACL applied with a typo**, so nothing is filtered: follow every name both ways
- **"It worked until the reboot"**: a change in the running config that was never saved, or a saved change that was never tested
- **Type 7 passwords in a backup** that has been in a shared drive for years: assume they are known, and change them

---

## Read the Output

Real output from the `lab/netcfg/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 ios-query.py configs/branch-rtr01.ios interfaces`
> ```text
> INTERFACE                STATE  ROLE    VLAN / ADDRESS             DESCRIPTION
> GigabitEthernet0/0/0     up     routed  198.51.100.10/29           WAN - ISP circuit 8812-4471
> GigabitEthernet0/0/1     up     -                                  trunk to branch-sw01 Gi1/0/48
> GigabitEthernet0/0/1.10  up     routed  10.20.10.1/24              USERS
> GigabitEthernet0/0/1.20  up     routed  10.20.20.1/24              PRINTERS
> GigabitEthernet0/0/1.99  up     routed  10.20.99.1/24 vrf MGMT     MGMT
> GigabitEthernet0/0/2     down   -                                  spare
> Tunnel0                  up     routed  172.16.0.2/30              IPsec to HQ
> ```
> > [!note]- What it means
> > The router's connections at a glance. Gi0/0/1 has no address because it only carries tags: its three subinterfaces are the VLANs, and the management one is in its own routing table (VRF MGMT). The WAN is a /29: six usable addresses, of which .9 is the ISP's gateway (the default route points there) and .10 is this router. "down" here means the config says `shutdown`, not that a cable is unplugged: this is a file, not the live device. On the router, `show ip interface brief` gives the live state.

> [!output] `python3 ios-query.py configs/branch-rtr01.ios acls`
> ```text
> ACL            TYPE      ENTRIES  USED BY
> NAT-INSIDE     standard  2        NAT source list
> VTY-MGMT       standard  2        line vty 0 4 in
> PRINTERS-IN    extended  3        interface GigabitEthernet0/0/1.20 in
> WAN-IN         extended  6        interface GigabitEthernet0/0/0 in
> ```
> > [!note]- What it means
> > Every ACL and every place it is used. None is "NOT USED", so nothing here is dead config. One list decides which addresses are NATed, one decides who may SSH to the router, and two filter traffic arriving on an interface. Standard ACLs match only the source, which is all NAT and vty filtering need; extended ACLs match protocol, source, destination and port. Note that no ACL filters the users' VLAN: users may go anywhere, which is a decision someone should have written down.

> [!output] `python3 ios-query.py configs/branch-sw01.ios interfaces`
> ```text
> INTERFACE                STATE  ROLE    VLAN / ADDRESS             DESCRIPTION
> GigabitEthernet1/0/3     up     access  vlan 20                    printer 2nd floor
> GigabitEthernet1/0/4     up     access  vlan 10                    -
> GigabitEthernet1/0/5     down   access  vlan 666                   desk 2.05 - moved to 3rd floor
> GigabitEthernet1/0/6     up     access  vlan 1                     meeting room
> GigabitEthernet1/0/47    up     trunk   allowed 10,20,99           AP-2F-01
> GigabitEthernet1/0/48    up     trunk   allowed 10,20,99           uplink to branch-rtr01 Gi0/0/1
> ```
> > [!note]- What it means
> > Part of the switch's port table. Gi1/0/5 was handled well: shut, parked in an unused VLAN, and labelled. Gi1/0/6 is the problem: an enabled port in VLAN 1, which has no subinterface on the router, so a device plugged in there gets no DHCP address and no gateway. Gi1/0/4 works but nobody knows what is plugged into it. Both trunks carry only the three VLANs in use.

> [!output] `python3 ios-query.py configs/branch-sw01.ios check`
> ```text
> line  42: GigabitEthernet1/0/4: up, but no description
> line  52: GigabitEthernet1/0/6: access port in VLAN 1 (the default VLAN)
> missing : no remote syslog (logging host)
> missing : no NTP server
> 4 findings
> ```
> > [!note]- What it means
> > Two findings on ports, with the line numbers to open in an editor, and two things missing from the whole file. The router logs to a syslog server and takes its time from NTP, but the switch does neither: its logs stay in a small buffer that is lost on reboot, with timestamps from a clock nobody set. When a port flaps at night, there is no record of it. Fix: copy the router's `logging host` and `ntp server` lines, using the management VLAN.

---

## Self-Check Questions

> [!question]- 1. What is the difference between the running config and the startup config?
> The running config is in RAM and used now; the startup config is saved in NVRAM and loaded at boot.

> [!question]- 2. How do you save the running config?
> `copy running-config startup-config`, or `write memory`.

> [!question]- 3. What does an indented line in an IOS config mean?
> It belongs to the section above it, for example an interface.

> [!question]- 4. Name the five questions of the reading order.
> What is it, what is it connected to, how does it route, what may pass, who may manage it and where does it report.

> [!question]- 5. What does `encapsulation dot1Q 20` on a subinterface do?
> It makes the subinterface handle frames tagged with VLAN 20.

> [!question]- 6. What happens when an interface uses an ACL name that is not defined?
> Nothing is filtered: an undefined ACL permits everything.

> [!question]- 7. Why is a type 7 password not safe?
> It is reversible scrambling, decoded in seconds by free tools.

> [!question]- 8. Which password type should you use for local accounts?
> Type 9 (scrypt), or type 8 (PBKDF2).

> [!question]- 9. Why might `ping 10.10.99.20` fail from a router that logs to that address?
> The syslog server is reached through a VRF; use `ping vrf MGMT 10.10.99.20`.

> [!question]- 10. What should you remove from a config before sharing it?
> Passwords, secrets, keys, SNMP communities, pre-shared keys, and public addresses if it leaves the company.

---

## Quick Cheat Sheet

| Goal | On the device | Lab (on a file) |
| :--- | :--- | :--- |
| One section | `show running-config \| section REGEX` | `ios-query.py FILE section REGEX` |
| Interfaces as a table | `show ip interface brief`, `show interfaces status` | `ios-query.py FILE interfaces` |
| ACLs and where they are used | `show ip access-lists`, `show ip interface` | `ios-query.py FILE acls` |
| Common gaps | (no single command) | `ios-query.py FILE check` |
| Unsaved changes | `show archive config differences` | (see [[Config Backups, Diffs & Drift]]) |
| Save | `copy running-config startup-config` | |

---

## Connections

- **Parent:** [[N05 - Reading Network Device Configs]]
- **Next:** [[JunOS, MikroTik & pfSense Configs]]
- **Related:** [[VLANs & Trunks]], [[OSPF in Practice]], [[Router ACLs & Control-Plane Protection]], [[Management Plane, Logging & Flow Monitoring]], [[Python for Sysadmins]]
