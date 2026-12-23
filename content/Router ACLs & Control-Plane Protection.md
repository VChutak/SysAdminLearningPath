---
title: "Router ACLs & Control-Plane Protection"
parent: "[[N03 - Network Device Security]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "access control list"
  - "ACL"
  - "extended ACL"
  - "wildcard mask"
  - "control plane"
  - "implicit deny"
tags: [networking, security, acl, nftables, router]
category: Networking Roadmap
verified: 2026-12-23
---

# Router ACLs & Control-Plane Protection

**Parent:** [[N03 - Network Device Security]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> A router forwards anything it has a route for. An access control list (ACL) is the list of rules that decides which of those packets may pass, and a second list decides who may talk to the router itself. ACLs are the oldest security control in networking and the first thing you will read in a switch or router config. You will write one on a Linux router, find a rule-order bug with counters, and protect the router's own SSH and SNMP.

> [!abstract] What you will be able to do after this note
> - Explain how an ACL is evaluated: top to bottom, first match wins, implicit deny at the end
> - Read standard and extended Cisco ACLs, including wildcard masks
> - Write the same policy in nftables, and find a shadowed rule with counters
> - Decide where an ACL goes (which interface, which direction) and add anti-spoofing
> - Protect the control plane: who may reach the router's own SSH, SNMP and management services

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Security Fundamentals: configure and verify access control lists |
> | **CompTIA Network+ (N10-009)** | 4.0 Network security: ACLs, segmentation |
> | **CompTIA Security+ (SY0-701)** | 3.2 secure infrastructure: firewalls and ACLs |

---

## 1. How an ACL Is Read

> [!model] Mental model: a bouncer with a numbered list
> The bouncer reads the list from the top for every guest and acts on the first line that fits. If nothing fits, the guest stays outside: the list ends with an invisible "everyone else: no".

Three rules decide what any ACL does:

- **Top to bottom, first match wins.** Later rules are never read for a packet that already matched
- **Implicit deny.** A packet that matches nothing is dropped. Cisco does not show this rule; in nftables you write it as the chain's `policy drop`
- **Order is the policy.** A broad rule above a narrow one makes the narrow one useless (a *shadowed* rule)

ACLs on routers are usually **stateless**: each packet is judged alone, so you must allow the replies too (Cisco's `established` keyword, or a reflexive ACL). Firewalls and nftables track connections (`ct state established,related accept`), so one rule for the request is enough. [[Firewall & Packet Filtering]] covers stateful filtering on Linux hosts; here the router filters traffic between networks.

**Practice:**
- [ ] Explain why "first match wins" makes rule order part of the policy
- [ ] Explain what a stateless ACL must allow that a stateful one does not

---

## 2. Cisco ACLs and Wildcard Masks

> [!model] Mental model: a wildcard mask is a "don't care" stencil
> A 0 bit means "this bit must match", a 1 bit means "anything goes here". It is the subnet mask turned inside out.

**Standard ACLs** (numbers 1-99, or named) match only the source address. **Extended ACLs** (100-199, or named) match protocol, source, destination and ports:

```text
ip access-list extended USERS-IN
 10 permit tcp 10.20.10.0 0.0.0.255 host 10.20.20.10 eq 80
 20 deny   ip  10.20.10.0 0.0.0.255 10.20.20.0 0.0.0.255 log
 30 permit udp 10.20.10.0 0.0.0.255 any eq 53
!  (implicit) deny ip any any
interface GigabitEthernet0/1
 ip access-group USERS-IN in
```

| Wildcard | Matches | Same as |
| :--- | :--- | :--- |
| `0.0.0.0` | exactly one address | `host 10.20.20.10` |
| `0.0.0.255` | any last octet | a /24 |
| `0.0.3.255` | a /22 | subnet mask 255.255.252.0 |
| `255.255.255.255` | anything | `any` |

The sequence numbers (10, 20, 30) let you insert a rule later (`15 permit ...`) without retyping the list. `show access-lists` prints a match count per line, the Cisco version of the nftables counters below.

Try the rules on packets. The evaluator below reads a Cisco IOS ACL top to bottom like the router does: for each line it says why the packet did or did not match, marks shadowed lines, and shows the wildcard check bit by bit. Start with the samples, then type your own lines and packets.

```explore acl
```

**Practice:**
- [ ] Write the wildcard mask for 10.20.8.0/21 and for a single host
- [ ] Translate rule 20 above into plain English

---

## 3. Writing the Policy, and a Bug the Counters Find

> [!model] Mental model: a counter on every line
> Counters turn the list into evidence. A rule that should match and shows zero is either shadowed or wrong.

The policy for r1 in `lab/netsec/`: users may use the web server, management may reach everything, nothing else crosses into the server network.

```bash
./up.sh
./reach.sh                 # no ACL: everything is open
./acl.sh v1 && ./reach.sh  # the first attempt
./acl.sh show              # the rules with counters
```

`acl-v1` blocks the web server too. The counters show why: the rule "users may not reach the server network" sits above "users to the web server", matches first, and the web rule has **0 packets**. `acl-v2` puts the narrow permit above the broad deny. Always test an ACL with a matrix of expected results, not with one ping: a rule change can open or close things you did not think of.

Two other details of `acl-v2`:

- **Anti-spoofing**: packets arriving from the users LAN with a source address that is not in the users LAN are dropped. A real host never sends them; spoofed traffic and misconfigured devices do. On Cisco this is often `ip verify unicast source reachable-via rx` (uRPF)
- **Placement**: Cisco's rule of thumb is extended ACLs close to the source (drop early), standard ACLs close to the destination (they only see the source, so placing them early blocks too much). Filtering inbound on the interface the traffic arrives on is the clearest to reason about

**Practice:**
- [ ] Run both versions and explain each difference in the two matrices
- [ ] Add a rule letting users reach the database only from h2's address, predict the matrix, then check it

---

## 4. The Control Plane: Protecting the Router Itself

> [!model] Mental model: the front desk and the manager's office
> The forward chain is the front desk: who may pass through the building. The input chain is the manager's office: who may come in and change things. Locking the desk does not lock the office.

With `acl-v1`, users could not reach the servers but could still reach **r1's own SSH**: the forward chain only sees traffic *through* the router. Traffic *to* the router (SSH, SNMP, the web interface, routing protocols) is the **control plane** and **management plane**, and an attacker who reaches it can change everything else.

`acl-v2` adds an input chain: DHCP from the users LAN (r1 is their DHCP server), SSH and SNMP only from the management network, rate-limited ping, everything else dropped. On Cisco the same ideas appear as:

- `access-class MGMT-ONLY in` on the vty lines (who may log in)
- an ACL on the SNMP community or SNMPv3 group
- **Control Plane Policing (CoPP)**: rate limits for traffic to the CPU, so a flood cannot starve routing protocols
- a **management VRF or VLAN**, so management interfaces are not even reachable from user networks

Firmware vulnerabilities in management interfaces (web UIs, VPN portals, SSH implementations) are among the most exploited bugs on the internet every year. An interface nobody can reach cannot be exploited, which is why this matters more than any single patch.

**Practice:**
- [ ] Show with `reach.sh` that h1 can no longer reach r1's SSH after `acl-v2`, and that mgmt still can
- [ ] Read the input chain's counters and explain which test produced each count

---

## 5. ACLs in Real Life

> [!model] Mental model: a list that only grows
> Rules are added in incidents and projects, and rarely removed. Five years later nobody knows why line 47 exists.

- **Comment every rule** with its reason and ticket (`remark` on Cisco, `comment` in nftables)
- **Review hit counts**: rules with zero hits for months are candidates for removal; a deny rule with many hits tells you who is trying something
- **Log denies selectively** (`log` on a deny line): the log is evidence, but logging every packet on a busy router harms the router
- **Version control**: keep ACLs in a repository and deploy them, so every change has an author and a reason ([[Management Plane, Logging & Flow Monitoring]])
- **Cloud equivalents**: AWS network ACLs are stateless and numbered, like router ACLs; security groups are stateful allow lists, like nftables with `ct state`

**Practice:**
- [ ] Find two rules in `acl-v2` you would challenge in a review, and write the question you would ask
- [ ] Compare an AWS network ACL with `acl-v2`: what is the same, what differs?

---

## 6. What You Will Stumble Upon at Work

- **"The firewall is blocking it"**: read the ACL with counters, find the line that matched, then decide; never add `permit any any` "to test"
- **Shadowed rules** after a hurried change: the new permit was added at the bottom, below a deny
- **Router management open to user VLANs**: common in small networks; one of the first findings in any network audit
- **Asymmetric routing with stateful filters**: the reply takes a different path, the second device never saw the request and drops it

---

## Read the Output

Real output from the `lab/netsec/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./acl.sh v1 && ./reach.sh`
> ```text
> h1    -> 10.20.20.10:80    web server   blocked
> h1    -> 10.20.20.10:22    server SSH   blocked
> h1    -> 10.20.20.10:5432  database     blocked
> h1    -> 10.20.10.1:22     r1 SSH       open
> mgmt  -> 10.20.20.10:22    server SSH   open
> mgmt  -> 10.20.20.10:5432  database     open
> mgmt  -> 10.20.99.1:22     r1 SSH       open
> ```
> > [!note]- What it means
> > Two problems in one matrix. The web server, which users are meant to reach, is blocked: a rule-order bug. And h1 can still reach r1's own SSH, because this ACL only filters traffic routed *through* r1, not traffic *to* it. The management network reaching everything is intended.

> [!output] `./acl.sh show` with acl-v1 loaded
> ```text
> chain forward {
> type filter hook forward priority filter; policy drop;
> ct state established,related counter packets 11 bytes 619 accept  # replies to allowed traffic
> iifname "mgmt" counter packets 2 bytes 120 accept  # 10 management network to anything
> iifname "users" ip daddr 10.20.20.0/24 counter packets 6 bytes 360 drop  # 20 users may not reach the server network
> iifname "users" ip daddr 10.20.20.10 tcp dport 80 counter packets 0 bytes 0 accept  # 30 users to the web server
> counter packets 0 bytes 0 drop  # 999 deny everything else
> }
> ```
> > [!note]- What it means
> > Rule 20 counted 6 packets (the SYNs of h1's three tests, each tried twice) and rule 30 counted none: every packet to the web server matched the broad deny first, so the web permit is shadowed. The fix is to put the narrow permit above the broad deny. A permit rule with zero hits is the clue to look for.

> [!output] `./acl.sh v2 && ./reach.sh`
> ```text
> h1    -> 10.20.20.10:80    web server   open
> h1    -> 10.20.20.10:22    server SSH   blocked
> h1    -> 10.20.20.10:5432  database     blocked
> h1    -> 10.20.10.1:22     r1 SSH       blocked
> mgmt  -> 10.20.20.10:22    server SSH   open
> mgmt  -> 10.20.20.10:5432  database     open
> mgmt  -> 10.20.99.1:22     r1 SSH       open
> ```
> > [!note]- What it means
> > The intended policy: users reach only the web server, and r1's SSH is now reachable only from management, thanks to the new input chain. Compare with the v1 matrix line by line: two changes, both intended. Checking the whole matrix after every change catches the change you did not intend.

> [!output] `./acl.sh show`: r1's input chain after the tests
> ```text
> chain input {
> type filter hook input priority filter; policy drop;
> ct state established,related counter packets 26 bytes 4970 accept  # replies to r1's own connections
> iif "lo" accept
> iifname "users" udp dport 67 counter packets 5 bytes 1640 accept  # DHCP requests from the users LAN
> iifname "mgmt" tcp dport 22 counter packets 2 bytes 120 accept  # SSH to r1 from management only
> iifname "mgmt" udp dport 161 counter packets 5 bytes 481 accept  # SNMP to r1 from management only
> icmp type echo-request limit rate 10/second burst 5 packets counter packets 6 bytes 504 accept  # ping, rate limited
> counter packets 5 bytes 300 drop  # 999 deny everything else to r1
> }
> ```
> > [!note]- What it means
> > The control-plane list, protecting r1 itself. DHCP requests from the PCs were allowed (r1 is their DHCP server), SSH and SNMP came only from management, and the final rule dropped 5 packets: SSH attempts to r1 from the users LAN. Without this chain, the router is reachable from every network it routes for.

---

## Self-Check Questions

> [!question]- 1. In what order are ACL rules evaluated, and what happens to a packet that matches none?
> Top to bottom, first match wins; a packet that matches nothing is dropped by the implicit deny.

> [!question]- 2. What is a shadowed rule, and how do counters reveal it?
> A rule that can never match because an earlier, broader rule catches its packets first; it shows zero hits while the broad rule counts.

> [!question]- 3. What does the wildcard mask 0.0.0.255 mean?
> The first three octets must match, the last octet can be anything: a /24.

> [!question]- 4. Standard and extended ACLs: what can each match, and where is each placed?
> Standard: source only, placed near the destination. Extended: protocol, source, destination and ports, placed near the source.

> [!question]- 5. Why must a stateless ACL allow replies explicitly?
> It judges each packet alone and does not know a reply belongs to an allowed connection.

> [!question]- 6. What is the difference between the forward and input chains on a Linux router?
> Forward filters traffic routed through the router; input filters traffic addressed to the router itself.

> [!question]- 7. What does anti-spoofing on an interface drop?
> Packets whose source address cannot legitimately come from that interface's network.

> [!question]- 8. Name three ways to protect a router's management plane.
> access-class on vty lines, ACLs on SNMP, a management VLAN or VRF, Control Plane Policing, SSH only.

> [!question]- 9. Why test an ACL change with a full matrix?
> A change can open or close paths you did not intend; one test only proves one path.

> [!question]- 10. Which AWS control behaves like a router ACL?
> Network ACLs: numbered and stateless. Security groups are stateful.

---

## Quick Cheat Sheet

| Goal | Cisco | nftables (lab) |
| :--- | :--- | :--- |
| Show rules with hits | `show access-lists` | `./acl.sh show` |
| Allow web from a subnet | `permit tcp 10.20.10.0 0.0.0.255 host 10.20.20.10 eq 80` | `iifname "users" ip daddr 10.20.20.10 tcp dport 80 accept` |
| Allow replies | `established`, reflexive ACL | `ct state established,related accept` |
| Implicit deny | (built in) | `policy drop` |
| Apply to an interface | `ip access-group NAME in` | `iifname "users" ...` in the forward chain |
| Who may log in | `access-class MGMT-ONLY in` on `line vty` | input chain: `iifname "mgmt" tcp dport 22 accept` |
| Anti-spoofing | `ip verify unicast source reachable-via rx` | `iifname "users" ip saddr != 10.20.10.0/24 drop` |
| Test the policy | | `./reach.sh` |

---

## Connections

- **Parent:** [[N03 - Network Device Security]]
- **Next:** [[Layer 2 Protections - DHCP Snooping, ARP Inspection & Port Security]]
- **Related:** [[Firewall & Packet Filtering]], [[VLANs & Trunks]], [[N05 - Reading Network Device Configs]]
