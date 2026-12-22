---
title: "BGP for Sysadmins"
parent: "[[N02 - Routing Protocols]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "BGP"
  - "Border Gateway Protocol"
  - "eBGP"
  - "autonomous system"
tags: [networking, routing, bgp, frrouting]
category: Networking Roadmap
verified: 2026-12-22
---

# BGP for Sysadmins

**Parent:** [[N02 - Routing Protocols]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> BGP (Border Gateway Protocol) is how networks run by different organisations exchange routes: it is the routing protocol of the internet. A sysadmin meets it when the company connects to two internet providers, links its network to AWS, Azure or Google Cloud, runs MetalLB or Calico in Kubernetes, or reads about an outage caused by a "route leak". You do not need to be a carrier engineer, but you need to read a BGP table and know what a filter does.

> [!abstract] What you will be able to do after this note
> - Explain autonomous systems, eBGP and iBGP, and why BGP is policy, not shortest path
> - Bring up an eBGP session with FRRouting and read `show bgp summary`
> - Read the BGP table: next hop, AS path, origin, best path
> - Filter what you accept from and announce to a provider, and prove the filters work
> - Diagnose a session that will not come up, and explain RPKI and route leaks

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Not an exam topic; useful background for the routing domain |
> | **CompTIA Network+ (N10-009)** | Routing protocols: BGP |
> | **Cisco CCNP Enterprise (ENARSI)** | BGP in depth |

---

## 1. Autonomous Systems and Policy

> [!model] Mental model: countries and their border agreements
> Each organisation's network is a country with its own internal roads (OSPF). BGP is the set of border agreements: which countries we tell about our cities, which of their cities we accept, and which border crossing we prefer. Each country decides by its own policy, not by the shortest road.

- An **autonomous system** (AS) is a network under one administration with one routing policy, identified by an **AS number** (ASN). Public ASNs are assigned by RIRs (RIPE NCC in Europe); `64512–65534` and `4200000000–4294967294` are private, like the lab's 65001 and 65002.
- **eBGP** runs between different ASes (you and your provider). **iBGP** runs inside one AS to carry external routes between your own border routers.
- A BGP route is a **prefix** plus **attributes**. The most visible is the **AS path**: the list of ASes the announcement passed through. A router rejects routes whose AS path contains its own ASN, which prevents loops between ASes.
- BGP chooses routes by policy (preference values you set) before it looks at path length. It is slow by design: stable over fast.

The lab: r1 is your edge router in AS 65001; r4 is your provider in AS 65002. r4 sends a default route and its own network `203.0.113.0/24`, and also `198.51.100.0/24`, which r1 must not accept.

**Practice:**
- [ ] Read `frr/r1.conf` and `frr/r4.conf` and draw who announces what to whom
- [ ] Look up your own provider's ASN with `whois -h whois.radb.net <your public IP>` or on bgp.tools, and the ASN of a large cloud provider

---

## 2. Sessions

> [!model] Mental model: a phone call that stays open
> Two BGP routers open a TCP connection on port 179, introduce themselves (who they are, which AS), exchange their full tables once, then only send changes and a "still here" every 60 seconds. Hang up, and every route learned on that call is withdrawn.

Unlike OSPF, BGP neighbours are configured explicitly, by address and AS:

```text
router bgp 65001
 bgp router-id 1.1.1.1
 neighbor 10.0.14.2 remote-as 65002
 neighbor 10.0.14.2 description provider-r4
```

Session states: Idle, Connect, Active (trying to connect), OpenSent, OpenConfirm, **Established**. In `show bgp summary`, an Established session shows a **number** of prefixes received in the State/PfxRcd column; anything else shows the state name.

```text
Neighbor        V         AS   MsgRcvd   MsgSent   TblVer  InQ OutQ  Up/Down State/PfxRcd   PfxSnt Desc
10.0.14.2       4      65002        13         9        0    0    0 00:00:28            2        1 provider-r4
```

Up 28 seconds, 2 prefixes accepted, 1 sent. Keepalives every 60 s, hold time 180 s by default: without BFD, a silently dead provider is noticed only after three minutes.

FRRouting has a safety default worth knowing: since version 7.4, eBGP sessions accept and send **nothing** until you apply a policy (RFC 8212). The lab turns this off with `no bgp ebgp-requires-policy` and then applies prefix lists; in production, keep the default and always write filters.

**Practice:**
- [ ] Run `./v.sh r1 'show bgp summary'` and `./v.sh r1 'show bgp neighbors 10.0.14.2'`: find the hold time, the keepalive interval and how long the session has been up
- [ ] Capture the session with `tcpdump` in r1's network namespace (`docker run --rm --net container:netlab-r1-1 nicolaka/netshoot tcpdump -ni to-r4 tcp port 179`) and spot a KEEPALIVE

---

## 3. The BGP Table and Best Path

> [!model] Mental model: a shortlist with a tie-breaking rulebook
> For each prefix, BGP keeps every offer it received and picks one with a fixed list of rules, applied in order until one route remains.

r1's BGP table:

```text
   Network          Next Hop            Metric LocPrf Weight Path
*> 0.0.0.0/0        10.0.14.2                0             0 65002 i
*> 192.168.0.0/16   0.0.0.0                  0         32768 i
*> 203.0.113.0/24   10.0.14.2                0             0 65002 i
```

- `*` valid, `>` best (installed). **Next Hop** `0.0.0.0` means "originated by me".
- **Path** `65002 i`: learned from AS 65002, origin IGP (`i`, from a `network` statement).
- **Weight** 32768 marks local routes (Cisco and FRRouting only, never sent to peers).

The best-path order, simplified: highest **weight**, highest **local preference** (your outbound policy, shared inside your AS), locally originated, shortest **AS path**, lowest origin, lowest **MED** (a hint from the neighbour about its preferred entrance), eBGP over iBGP, lowest IGP cost to the next hop, then tie-breakers. The two levers a company uses:

- **Outbound traffic**: set `local-preference` higher on routes from the preferred provider.
- **Inbound traffic**: make the backup path look worse by **AS path prepending** (adding your own ASN several times to announcements toward the backup provider).

r1 announces `192.168.0.0/16` as a summary of its LANs, with a static route to `Null0` so the prefix exists even when a LAN is down. This is the standard pattern: announce stable aggregates, never every small subnet. (In real life, providers accept only public address space you hold; private ranges like this are for the lab.)

**Practice:**
- [ ] Run `./v.sh r4 'show bgp ipv4 unicast'` and explain the AS path of `192.168.0.0/16` from r4's side
- [ ] Add `neighbor 10.0.14.1 route-map PREPEND out` on r4 with a route map that prepends 65002 twice, and see the AS path on r1 grow

---

## 4. Filters: What You Accept and What You Announce

> [!model] Mental model: customs at the border in both directions
> Outgoing: only your own goods leave, so you never pass on routes you learned from someone else. Incoming: only what you expect to receive comes in, so a provider's mistake does not become yours.

Every eBGP session needs filters in **both** directions. r1's prefix lists:

```text
ip prefix-list TO-PROVIDER seq 10 permit 192.168.0.0/16
ip prefix-list FROM-PROVIDER seq 10 permit 0.0.0.0/0
ip prefix-list FROM-PROVIDER seq 20 permit 203.0.113.0/24
router bgp 65001
 address-family ipv4 unicast
  neighbor 10.0.14.2 soft-reconfiguration inbound
  neighbor 10.0.14.2 prefix-list FROM-PROVIDER in
  neighbor 10.0.14.2 prefix-list TO-PROVIDER out
```

A prefix list matches exact prefixes unless you add `le` or `ge` (`permit 10.0.0.0/8 le 24` matches anything inside 10/8 up to /24), and ends with an implicit deny. `soft-reconfiguration inbound` keeps a copy of what the neighbour sent before filtering, so you can see what the filter dropped:

```text
$ show bgp ipv4 unicast neighbors 10.0.14.2 received-routes
   Network          Next Hop            Metric LocPrf Weight Path
*> 0.0.0.0/0        10.0.14.2                0             0 65002 i
*> 192.168.0.0/16   10.0.14.2                              0 65002 65001 i
*> 198.51.100.0/24  10.0.14.2                0             0 65002 i
*> 203.0.113.0/24   10.0.14.2                0             0 65002 i

Total number of prefixes 4 (2 filtered)
```

Four received, two filtered: the unwanted `198.51.100.0/24`, and r1's own prefix reflected back with `65001` in its path (BGP's loop prevention would have dropped that one anyway).

Why this matters beyond the lab: **route leaks** happen when a network announces routes it learned from one provider to another, making itself a transit path for traffic it cannot carry. Outages at Cloudflare, Google and others have come from leaks and wrong announcements by networks that did not filter. **RPKI** lets holders of address space sign which AS may originate it (ROAs); routers that do **route origin validation** drop invalid announcements. Most large providers drop RPKI-invalid routes today, so creating ROAs for your own prefixes is a basic duty if your company holds address space. MANRS lists the filtering practices networks are expected to follow.

**Practice:**
- [ ] Remove the inbound prefix list on r1 (`no neighbor 10.0.14.2 prefix-list FROM-PROVIDER in`), run `clear bgp ipv4 unicast 10.0.14.2 soft in`, and show that `198.51.100.0/24` is now in r1's BGP table; check r2 too (`show ip route 198.51.100.0/24`) and explain why it is not there (r1 only advertises a default route into OSPF); then put the filter back
- [ ] Write a prefix list that accepts only a default route and explain what r1 would lose

---

## 5. When the Session Will Not Come Up

> [!model] Mental model: a call that keeps failing for a reason someone wrote down
> BGP tells you why it hung up. The last reset reason and the notification code name the problem.

In the lab, configure r4 to expect the wrong AS for its customer (`neighbor 10.0.14.1 remote-as 65010`). r1:

```text
Neighbor        V         AS   MsgRcvd   MsgSent   TblVer  InQ OutQ  Up/Down State/PfxRcd   PfxSnt Desc
10.0.14.2       4      65002        17        10        0    0    0 00:00:20         Idle        0 provider-r4
  BGP state = Idle
  Last reset 00:00:20,  Notification received (OPEN Message Error/Bad Peer AS)
```

The session died, the default route was withdrawn, and r2 and r3 lost their way to the internet through OSPF too. A checklist for sessions that will not establish:

| State or message | Likely cause |
| :--- | :--- |
| `Active` or `Connect` for a long time | No TCP: wrong neighbour address, firewall blocking TCP 179, no route to the peer, or the peer does not have you configured |
| `Bad Peer AS` | `remote-as` wrong on one side |
| `Hold Timer Expired` | Keepalives lost: congestion, MTU problems on the path, overloaded router |
| Established but 0 prefixes | Filters drop everything, the peer sends nothing, or FRRouting's `ebgp-requires-policy` with no policy |
| Established, prefixes received, no traffic | Route not best (check local preference) or next hop unreachable |
| MD5 authentication errors in the kernel log | Password mismatch (TCP MD5 signatures) |

**Practice:**
- [ ] Recreate the wrong-AS failure on r4, read the reset reason on both routers, then fix it
- [ ] Block TCP 179 on r4 with `docker compose exec r4 iptables -A INPUT -p tcp --dport 179 -j DROP` and record which state r1 shows after the hold time; then remove the rule (`iptables -D` with the same arguments) and compare with shutting the neighbour on r4 (`neighbor 10.0.14.1 shutdown`)

---

## 6. What You Will Stumble Upon at Work

- **Two internet providers** for a head office: eBGP to both, local preference for the main one, prepending toward the backup, provider-assigned or own address space.
- **Cloud connectivity**: AWS Site-to-Site VPN and Direct Connect, Azure ExpressRoute and VPN Gateway, Google Cloud Router all exchange routes with you over BGP. A misconfigured filter is a common cause of "the VPN is up but nothing works".
- **Kubernetes**: MetalLB in BGP mode and Calico announce service and pod addresses to the physical routers.
- **Data centres**: BGP is often the only protocol in leaf-spine fabrics (RFC 7938), including on Linux servers with FRRouting.
- **Looking glasses and bgp.tools**: public tools to see how the internet reaches your prefixes; the first place to look when a customer in another country cannot reach you.
- **Outage reports** mentioning route leaks or hijacks; now you can read them.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `show bgp summary` on r1:
> ```text
> Neighbor        V         AS   MsgRcvd   MsgSent   TblVer  InQ OutQ  Up/Down State/PfxRcd   PfxSnt Desc
> 10.0.14.2       4      65002        13         9        0    0    0 00:00:28            2        1 provider-r4
> ```
> > [!note]- What it means
> > One eBGP neighbour in AS 65002, up for 28 seconds. The State/PfxRcd column holds a number, so the session is Established: 2 prefixes were accepted after filtering, 1 is being announced. Empty InQ and OutQ mean no messages waiting. If that column showed `Active` or `Idle`, the session would be down.

> [!output] r1's BGP table:
> ```text
>    Network          Next Hop            Metric LocPrf Weight Path
> *> 0.0.0.0/0        10.0.14.2                0             0 65002 i
> *> 192.168.0.0/16   0.0.0.0                  0         32768 i
> *> 203.0.113.0/24   10.0.14.2                0             0 65002 i
> ```
> > [!note]- What it means
> > Two routes from the provider (next hop `10.0.14.2`, AS path `65002`) and one r1 originates itself (next hop `0.0.0.0`, empty AS path, weight 32768). All are valid and best. The default route sends everything without a more specific route to the provider; r1 then advertises it into OSPF for r2 and r3.

> [!output] What the provider sent, before filtering:
> ```text
> *> 0.0.0.0/0        10.0.14.2                0             0 65002 i
> *> 192.168.0.0/16   10.0.14.2                              0 65002 65001 i
> *> 198.51.100.0/24  10.0.14.2                0             0 65002 i
> *> 203.0.113.0/24   10.0.14.2                0             0 65002 i
>
> Total number of prefixes 4 (2 filtered)
> ```
> > [!note]- What it means
> > The provider sent four prefixes. `198.51.100.0/24` is not in the inbound prefix list, so it was dropped. `192.168.0.0/16` is r1's own announcement coming back: its AS path contains 65001, so BGP loop prevention rejects it as well as the filter. Only the default route and `203.0.113.0/24` entered the table, exactly what the policy allows.

> [!output] r1 after a change on the provider's side:
> ```text
> 10.0.14.2       4      65002        17        10        0    0    0 00:00:20         Idle        0 provider-r4
>   BGP state = Idle
>   Last reset 00:00:20,  Notification received (OPEN Message Error/Bad Peer AS)
> ```
> > [!note]- What it means
> > The provider's router now expects a different AS number from r1 than 65001, so it rejects r1's OPEN message and sends a notification. The session is down (`Idle`), r1 has withdrawn the default route, and the whole network has lost internet access. The fix is on the side whose `remote-as` is wrong; the notification tells you which check failed.

---

## Self-Check Questions

> [!question]- 1. What is an autonomous system?
> A network under one administration with one routing policy, identified by an AS number.

> [!question]- 2. What is the difference between eBGP and iBGP?
> eBGP runs between different ASes; iBGP runs between routers of the same AS to carry external routes internally.

> [!question]- 3. What does BGP run over, and how often does it send keepalives by default?
> TCP port 179; keepalives every 60 seconds with a 180-second hold time.

> [!question]- 4. How does BGP prevent loops between ASes?
> A router rejects any route whose AS path already contains its own ASN.

> [!question]- 5. In `show bgp summary`, how do you know a session is up?
> The State/PfxRcd column shows a number of prefixes instead of a state name such as Active or Idle.

> [!question]- 6. Which attribute do you set to prefer one provider for outbound traffic?
> Local preference: higher wins, and it is shared inside your AS.

> [!question]- 7. How can you make inbound traffic prefer one provider?
> Prepend your ASN several times to announcements toward the backup provider, so that path looks longer.

> [!question]- 8. Why must every eBGP session have filters in both directions?
> Outbound filters stop you leaking routes you learned from others; inbound filters stop a neighbour's mistake from entering your network.

> [!question]- 9. What does RPKI route origin validation do?
> It checks a route's origin AS against signed records (ROAs) and drops announcements from an AS not authorised to originate the prefix.

> [!question]- 10. A session shows `Bad Peer AS`. Where is the problem?
> A `remote-as` statement on one side does not match the other side's real AS number.

---

## Quick Cheat Sheet

| Goal | FRRouting (`vtysh`) | Cisco IOS |
| :--- | :--- | :--- |
| Sessions | `show bgp summary` | `show ip bgp summary` |
| Table | `show bgp ipv4 unicast` | `show ip bgp` |
| One neighbour | `show bgp neighbors 10.0.14.2` | `show ip bgp neighbors 10.0.14.2` |
| Received before filters | `... neighbors X received-routes` (needs soft-reconfiguration) | same |
| Sent | `... neighbors X advertised-routes` | same |
| Neighbour | `neighbor 10.0.14.2 remote-as 65002` | same |
| Announce | `network 192.168.0.0/16` plus a matching route | same, with `mask` |
| Filter | `neighbor X prefix-list NAME in\|out` | same |
| Re-apply policy | `clear bgp ipv4 unicast X soft in` | `clear ip bgp X soft in` |
| Defaults | TCP 179, keepalive 60 s, hold 180 s, eBGP AD 20, iBGP AD 200 | |

---

## Connections

- **Parent:** [[N02 - Routing Protocols]]
- **Previous:** [[OSPF in Practice]]
- **Related:** [[IP Routing]], [[VPC Networking on AWS]], [[VPN & Overlay Networking]], [[D03 - Networking for DevOps]]
