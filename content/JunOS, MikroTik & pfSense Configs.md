---
title: "JunOS, MikroTik & pfSense Configs"
parent: "[[N05 - Reading Network Device Configs]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "JunOS"
  - "display set"
  - "commit confirmed"
  - "RouterOS"
  - "MikroTik export"
  - "pfSense config.xml"
  - "OPNsense"
  - "SRX security policies"
tags: [networking, juniper, junos, mikrotik, routeros, pfsense, opnsense, firewall]
category: Networking Roadmap
verified: 2026-12-23
---

# JunOS, MikroTik & pfSense Configs

**Parent:** [[N05 - Reading Network Device Configs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Cisco is common, but not everywhere. A company that grew by buying other companies may have a Juniper firewall at one branch, a MikroTik router at another and a pfSense box in the server room. Each stores its config in a different shape: a tree of braces, a list of commands per menu, an XML file. The ideas inside are the same five questions from [[Cisco IOS Configs - Structure & Reading Order]]. This note shows how to read each format, and the lab turns all three into flat lists and tables you can grep and compare.

> [!abstract] What you will be able to do after this note
> - Read a JunOS config in both formats: the hierarchy and `set` commands
> - Explain JunOS's candidate config, `commit`, `commit confirmed` and `rollback`
> - Read an SRX's zones, security policies and NAT
> - Read a MikroTik `/export`, including firewall chains and rule order
> - Read the firewall rules of a pfSense or OPNsense `config.xml`
> - Translate a setting between Cisco, Juniper, MikroTik and pfSense

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 4.1 NAT, 5.6 ACLs (the same ideas on other platforms) |
> | **CompTIA Network+ (N10-009)** | 2.1 routing, 3.1 configuration management, 4.3 firewall rules and zones |
> | **CompTIA Security+ (SY0-701)** | 3.2 firewall types and zones, 4.5 firewall rules |
> | **Juniper JNCIA-Junos** | the CLI, configuration basics, commit and rollback |

---

## 1. JunOS: a Tree, and Its Flat Form

> [!model] Mental model: folders and full paths
> The hierarchical config is a folder tree: `system` contains `services`, which contains `ssh`. `set` commands are the same tree written as full paths, one file per line: `set system services ssh root-login deny`. Both describe exactly the same config.

A JunOS config is a tree of braces. Each `{` opens a level, each `;` ends a setting:

```text
system {
    host-name branch-fw01;
    services {
        ssh {
            root-login deny;
        }
        netconf {
            ssh;
        }
    }
}
```

On the device, `show configuration | display set` prints the same config as `set` commands, one per setting, with the full path. That flat form is what you want for most work: it can be grepped, every line stands on its own, and you can paste lines from one device into another. The lab's `junos2set.py` does the conversion on a file (see the first output card).

Where to look on an SRX (Juniper's firewall), in the reading order:

| Question | JunOS path |
| :--- | :--- |
| What is it? | `system host-name`, `show version` |
| Connected to what? | `interfaces`: each port has `unit`s (logical interfaces, like Cisco subinterfaces); `ge-0/0/1.10` is unit 10 of port ge-0/0/1 |
| How does it route? | `routing-options static`, `protocols ospf`, `routing-instances` (Juniper's VRFs) |
| What may pass? | `security zones`, `security policies`, `security nat` |
| Who may manage? | `system login`, `system services`, `host-inbound-traffic`, `system syslog`, `system ntp` |

Secrets show as `encrypted-password "$6$..."` with a `## SECRET-DATA` comment: a SHA-512 crypt hash for local users. Keys for RADIUS and VPNs are stored as `$9$...`, which is reversible like Cisco's type 7. Scrub both before sharing.

**Practice:**
- [ ] Run `python3 junos2set.py configs/branch-fw01.junos | grep interfaces` and draw the firewall's ports and units
- [ ] Find the one line that allows NETCONF, and say from which network it can be reached
- [ ] Write the set command that would add a second NTP server

---

## 2. JunOS Commits: Nothing Happens Until You Say So

> [!model] Mental model: a draft and a publish button
> In Cisco IOS every line you type is live at once. In JunOS you edit a draft (the candidate config), look at it, and press publish (`commit`). Fifty earlier versions are kept, and you can go back to any of them.

```text
configure                                  # edit the candidate
set interfaces ge-0/0/1 unit 20 vlan-id 20
show | compare                             # what differs from the active config
commit check                               # is it valid?
commit confirmed 5                         # apply, and roll back in 5 minutes unless confirmed
commit                                     # confirm (within the 5 minutes)
rollback 1                                 # load the previous version into the candidate
show system commit                         # who committed what, when
```

`commit confirmed` is the most useful command in network work. If the change cuts off your own access, you cannot type `commit` to confirm, and after five minutes the device puts the old config back by itself. On Cisco IOS the nearest equivalent is `reload in 10` before the change and `reload cancel` after it, which restarts the whole device if you lose access. MikroTik has Safe Mode (Ctrl+X in the terminal): if your session drops, the changes made in it are undone.

`show | compare` prints a diff in JunOS's own format, which you will also see in automation tools:

```text
[edit interfaces ge-0/0/1]
+    unit 20 {
+        vlan-id 20;
+    }
```

**Practice:**
- [ ] Explain in two sentences why `commit confirmed` is safer than typing a change and hoping
- [ ] Write the IOS and MikroTik ways to protect yourself from the same mistake
- [ ] Find in your notes on [[Git for Sysadmins]] which git commands do what `show | compare` and `rollback 1` do

---

## 3. SRX Zones and Policies

> [!model] Mental model: rooms and the doors between them
> A zone is a room (a group of interfaces). A policy is a door rule between two rooms, in one direction: from trust to untrust. Traffic between two rooms with no policy has no door: it is dropped.

Zone-based firewalls (SRX, Palo Alto, Fortinet, Cisco's ZBFW, and in spirit pfSense too) work differently from interface ACLs:

- Interfaces go into **zones** (`trust`, `untrust`, `dmz`).
- **Policies** are written per pair of zones and direction (`from-zone trust to-zone untrust`), evaluated top to bottom, first match wins, with a deny at the end.
- Policies are **stateful**: allowing trust to untrust also lets the replies back in. No "established" line is needed, unlike a Cisco ACL.
- **Host-inbound traffic** is separate: it says which services the firewall itself answers on each zone or interface (SSH, ping, IKE for VPNs, DHCP). This is the SRX's control-plane protection ([[Router ACLs & Control-Plane Protection]]).

In the lab's SRX, users may browse and resolve names, everything else to the internet is denied and logged, management (SSH and NETCONF) is accepted only on the MGMT unit, and the untrust side answers only IKE. Source NAT translates the users' subnet to the WAN interface's address.

Policies use **applications** (`junos-https`, `junos-dns-udp`) rather than port numbers: names for protocol and port combinations. `show configuration applications` lists custom ones; `show security policies hit-count` shows which policies are matching traffic, the SRX equivalent of ACL counters.

**Practice:**
- [ ] Explain why the deny-rest policy has `log session-init`, and what you would learn from those logs
- [ ] A user says SSH to an outside server fails. Which policy decides, and what would you change?
- [ ] Name the line that would let anyone on the internet SSH to the firewall if someone added it, and where it would go

---

## 4. MikroTik RouterOS: Menus and Ordered Rules

> [!model] Mental model: settings grouped by the menu they live in
> A RouterOS export is the device's menus written out: each `/ip firewall filter` header opens a menu, and the `add` lines under it are the entries in that menu, in order. Paste the file into an empty router and you get the same router.

`/export` (or `/export compact`, the default on RouterOS 7) prints only what differs from the defaults. `/export show-sensitive` includes passwords and keys; without it they are left out, which makes plain `/export` safer to share.

```text
/interface vlan
add interface=bridge-lan name=vlan10-users vlan-id=10
/ip address
add address=10.40.10.1/24 interface=vlan10-users network=10.40.10.0
/ip firewall filter
add action=accept chain=input connection-state=established,related comment="input: replies"
add action=drop chain=input comment="input: drop the rest"
```

The firewall has the same chains as Linux netfilter, because RouterOS is Linux underneath ([[Firewall & Packet Filtering]]):

- **input**: traffic to the router itself (SSH, Winbox, DNS from the router)
- **forward**: traffic through the router, between LANs or to the internet
- **output**: traffic from the router

Rules are evaluated in order within each chain. Order matters more than anything else in a MikroTik config: a drop rule above an accept rule hides it. The lab's `rsc-firewall.py` numbers the rules per chain, which is how `/ip firewall filter print` shows them on the device.

Things to check in every RouterOS export:

- `/ip service`: telnet, ftp, www and api disabled, Winbox and SSH limited to management addresses. Exposed Winbox has been the entry point of several mass compromises of MikroTik routers.
- The input chain ends with a drop, and the forward chain ends with a drop
- `/interface list` used for WAN and LAN, so rules do not depend on port names
- `fasttrack-connection`: speeds up established traffic by skipping the rest of the firewall for it, including queues and some logging

**Practice:**
- [ ] Run `python3 rsc-firewall.py configs/branch-gw02.rsc` and explain each input rule
- [ ] Say what would happen if rule 3 of the input chain moved to position 0
- [ ] List which services the router answers on its WAN port, and how you can tell

---

## 5. pfSense and OPNsense: an XML File and a Web UI

> [!model] Mental model: the web UI writes the file
> Nobody types a pfSense config. The web UI writes every change into one XML file, `/conf/config.xml`, and keeps the previous versions. Reading that file is reading the UI's pages, without clicking.

pfSense and OPNsense (a fork with a different UI and release cycle) are FreeBSD firewalls with the pf packet filter. Their config is one XML file with a section per page of the UI: `<interfaces>`, `<filter>` (firewall rules), `<nat>`, `<openvpn>`, `<dhcpd>`, `<system>`. Diagnostics, Backup & Restore downloads it; Diagnostics, Configuration History (pfSense) or System, Configuration, History (OPNsense) shows and compares earlier versions.

How firewall rules work on these platforms:

- Rules belong to the interface where traffic **arrives**: a rule on USERS filters traffic coming from the users' network, as with a Cisco ACL applied `in`.
- On each interface, first match wins; with no match, traffic is blocked (default deny). The LAN has an "allow LAN to any" rule out of the box, which most admins tighten.
- `<network>lan</network>` means "LAN net" (the subnet), `<network>wanip</network>` means "WAN address" (the firewall itself). `pfsense-rules.py` translates these to the names the UI shows.
- Rules are stateful, like an SRX: replies are allowed automatically.
- A `<descr>` with a date, a ticket number or the word "temporary" is the first place to look for forgotten exceptions.

The XML also holds secrets: user password hashes, VPN keys, certificates and their private keys (base64 in `<prv>`). Treat a `config.xml` like a password vault, and encrypt backups (the backup page has an option to).

**Practice:**
- [ ] Run `python3 pfsense-rules.py configs/branch-fw03.xml` and explain what the cameras may reach
- [ ] Find the rule that should not be there any more, and write what you would ask before removing it
- [ ] Explain why rule 1 is not needed for users to reach DNS, given rule 2

---

## 6. One Idea, Four Syntaxes

When you move between vendors, translate the idea, not the words:

| Idea | Cisco IOS | JunOS | MikroTik RouterOS | pfSense / OPNsense |
| :--- | :--- | :--- | :--- | :--- |
| Name | `hostname` | `set system host-name` | `/system identity set name=` | System, General Setup |
| VLAN interface | `interface Gi0/1.10`, `encapsulation dot1Q 10` | `unit 10 vlan-id 10` | `/interface vlan add vlan-id=10` | Interfaces, VLANs |
| Static route | `ip route` | `set routing-options static route` | `/ip route add` | System, Routing |
| Filter | ACL with `ip access-group` | security policy between zones | `/ip firewall filter` chains | rules per interface |
| Source NAT | `ip nat inside source ... overload` | `security nat source rule-set` | `/ip firewall nat action=masquerade` | Firewall, NAT, Outbound (automatic) |
| Save | `copy run start` | `commit` | automatic | automatic |
| Undo a bad change | `reload in`, `configure replace` | `commit confirmed`, `rollback` | Safe Mode | config history |
| Show the config | `show running-config` | `show configuration \| display set` | `/export` | Backup & Restore, config.xml |

The same list behaves differently on each platform: pfSense passes replies through its state table, RouterOS accepts what no rule matched, nftables does what the chain policy says. The tester below shows one rule list as all three, and checks it against a matrix of seven packets with the expected result for each. Move rules up and down, delete the final drop, switch platforms, and watch which packets change.

```explore fwrules
```

**Practice:**
- [ ] Fill in the table for one more idea: "allow SSH to the device only from the management network"
- [ ] Compare the default for traffic between two networks with no rule on each platform

---

## 7. What You Will Stumble Upon at Work

- **A pfSense box nobody has logged in to for years**, with a "temporary" WAN rule from the installation: read the rules before anything else
- **A MikroTik with Winbox open to the internet**: limit `/ip service` to management addresses, update RouterOS, and change the passwords
- **A JunOS change half typed and never committed**: `show | compare` tells you; `rollback 0` throws the draft away
- **"Can you make the Juniper do what the Cisco does?"**: write the idea as a sentence first, then each platform's lines

---

## Read the Output

Real output from the `lab/netcfg/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 junos2set.py configs/branch-fw01.junos` (part)
> ```text
> set interfaces ge-0/0/1 vlan-tagging
> set interfaces ge-0/0/1 unit 10 description USERS
> set interfaces ge-0/0/1 unit 10 vlan-id 10
> set interfaces ge-0/0/1 unit 10 family inet address 10.30.10.1/24
> set security zones security-zone untrust interfaces ge-0/0/0.0 host-inbound-traffic system-services ike
> set security zones security-zone trust interfaces ge-0/0/1.99 host-inbound-traffic system-services ssh
> set security zones security-zone trust interfaces ge-0/0/1.99 host-inbound-traffic system-services netconf
> ```
> > [!note]- What it means
> > The same config as the brace tree, one setting per line with its full path. Unit 10 of ge-0/0/1 is the users' VLAN: the JunOS version of a Cisco subinterface, and it is in the trust zone. The firewall itself answers only IKE (VPN key exchange) on the internet side, and SSH and NETCONF only on the management unit. With this form, `grep host-inbound` shows everything the firewall answers on in one go.

> [!output] `python3 junos2set.py configs/branch-fw01.junos | grep 'security policies'`
> ```text
> set security policies from-zone trust to-zone untrust policy allow-web match source-address any
> set security policies from-zone trust to-zone untrust policy allow-web match destination-address any
> set security policies from-zone trust to-zone untrust policy allow-web match application junos-http
> set security policies from-zone trust to-zone untrust policy allow-web match application junos-https
> set security policies from-zone trust to-zone untrust policy allow-web match application junos-dns-udp
> set security policies from-zone trust to-zone untrust policy allow-web then permit
> set security policies from-zone trust to-zone untrust policy deny-rest then deny
> set security policies from-zone trust to-zone untrust policy deny-rest then log session-init
> ```
> > [!note]- What it means
> > Two policies from trust to untrust, evaluated in this order. The first lets anyone in trust use web and DNS (over UDP only) to anywhere; the second denies the rest and logs each attempt. Replies need no policy, because SRX policies are stateful. DNS over TCP, which large answers and DNSSEC need, is not allowed: a subtle fault that shows up as random name resolution failures.

> [!output] `python3 rsc-firewall.py configs/branch-gw02.rsc`
> ```text
> CHAIN    #   ACTION               MATCH
> input    0   accept               connection-state=established,related
> input    1   accept               in-interface=vlan99-mgmt protocol=tcp dst-port=22
> input    2   accept               protocol=icmp
> input    3   drop                 (everything)
> forward  0   fasttrack-connection connection-state=established,related hw-offload=yes
> forward  1   accept               connection-state=established,related
> forward  2   drop                 connection-state=invalid
> forward  3   accept               in-interface-list=LAN out-interface-list=WAN
> forward  4   drop                 (everything)
> ```
> > [!note]- What it means
> > A MikroTik firewall built the recommended way. To the router itself: replies, SSH from the management VLAN, and ping; everything else dropped. Through the router: established traffic is fast-tracked, invalid packets dropped, LANs may reach the internet, nothing else, so the users' and management VLANs cannot reach each other through it. Rule numbers count per chain, as on the device, and moving the drop to the top of a chain would cut off everything, including your own session.

> [!output] `python3 pfsense-rules.py configs/branch-fw03.xml`
> ```text
> #   IFACE    ACTION PROTO    SOURCE         DESTINATION          LOG  DESCRIPTION
> 1   USERS    pass   tcp/udp  USERS net      10.10.20.53:53       -    USERS to HQ DNS
> 2   USERS    pass   any      USERS net      any                  -    USERS to anywhere
> 3   CAMERAS  pass   tcp      CAMERAS net    10.10.20.40:554      -    CAMERAS to HQ video recorder (RTSP)
> 4   CAMERAS  block  any      CAMERAS net    any                  yes  CAMERAS nowhere else
> 5   WAN      pass   tcp      any            WAN addr:443         -    temporary: vendor access to web GUI - remove after go-live
> (no match on an interface: blocked by the default deny)
> ```
> > [!note]- What it means
> > The firewall's rules, grouped by the interface where traffic arrives. Cameras may send video to one recorder and nothing else, and attempts are logged: a good pattern for devices that should never talk to the internet. Rule 5 is the problem: anyone on the internet can reach the firewall's own web interface, left from the installation. Rule 1 is redundant, since rule 2 allows the same traffic anyway: it documents intent, and becomes useful once someone tightens rule 2.

---

## Self-Check Questions

> [!question]- 1. What does `show configuration | display set` do on JunOS?
> It prints the config as `set` commands, one setting per line with its full path.

> [!question]- 2. What is the candidate config?
> The draft you edit in JunOS configure mode; it changes nothing until you commit.

> [!question]- 3. What does `commit confirmed 5` do?
> Applies the change and rolls it back after 5 minutes unless you commit again to confirm it.

> [!question]- 4. What is a JunOS unit?
> A logical interface on a port, like a Cisco subinterface, for example ge-0/0/1.10.

> [!question]- 5. Why does an SRX need no "established" rule for replies?
> Security policies are stateful: replies to allowed sessions are allowed automatically.

> [!question]- 6. What is host-inbound traffic on an SRX?
> The services the firewall itself answers on a zone or interface, such as SSH or IKE.

> [!question]- 7. What are the input and forward chains on MikroTik?
> input is traffic to the router itself; forward is traffic through the router.

> [!question]- 8. Why is plain `/export` safer to share than `/export show-sensitive`?
> Without show-sensitive, passwords and keys are left out.

> [!question]- 9. On which interface does a pfSense rule go?
> The interface where the traffic arrives.

> [!question]- 10. What sensitive data does a pfSense `config.xml` contain?
> Password hashes, VPN keys, and certificates with their private keys.

---

## Quick Cheat Sheet

| Platform | Show the config | Flat or table form in the lab |
| :--- | :--- | :--- |
| JunOS | `show configuration`, `\| display set`, `show \| compare` | `junos2set.py FILE` |
| MikroTik | `/export`, `/ip firewall filter print` | `rsc-firewall.py FILE` |
| pfSense, OPNsense | Diagnostics, Backup & Restore; config history | `pfsense-rules.py FILE` |
| Safe change | `commit confirmed`, MikroTik Safe Mode, IOS `reload in` | |

---

## Connections

- **Parent:** [[N05 - Reading Network Device Configs]]
- **Previous:** [[Cisco IOS Configs - Structure & Reading Order]]
- **Next:** [[Config Backups, Diffs & Drift]]
- **Related:** [[Firewall & Packet Filtering]], [[Router ACLs & Control-Plane Protection]], [[VPN & Overlay Networking]]
