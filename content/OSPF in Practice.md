---
title: "OSPF in Practice"
parent: "[[N02 - Routing Protocols]]"
order: 1
status: sub-node
difficulty: hard
aliases:
  - "OSPF"
  - "Open Shortest Path First"
  - "link-state routing"
  - "FRRouting"
tags: [networking, routing, ospf, frrouting]
category: Networking Roadmap
verified: 2026-12-22
---

# OSPF in Practice

**Parent:** [[N02 - Routing Protocols]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> OSPF (Open Shortest Path First) is the routing protocol inside most company networks: routers discover their neighbours, share a map of every link, and each computes the shortest path to every network. When a link fails, they recompute in seconds. It is an open standard, so Cisco, Juniper, MikroTik, pfSense and Linux (FRRouting) all speak it.

> [!abstract] What you will be able to do after this note
> - Explain why dynamic routing exists, and administrative distance
> - Explain link-state routing: neighbours, the link-state database, SPF and cost
> - Run OSPF on FRRouting and read the neighbour table, the database and OSPF routes
> - Measure failover when a link breaks
> - Find why an adjacency will not form: area, timers, MTU, subnet, passive interfaces

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | IP Connectivity: single-area OSPFv2, neighbour adjacencies, DR and BDR, router ID |
> | **CompTIA Network+ (N10-009)** | Routing technologies and dynamic routing protocols |

---

## 1. Why Dynamic Routing

> [!model] Mental model: hand-drawn maps against a satnav
> Static routes are directions written on paper: fine for one route, useless when a road closes. A routing protocol is a satnav that hears about every road from its neighbours and recalculates when one closes.

[[IP Routing]] covered static routes: correct, simple, and silent when a link dies. With three sites and two paths between each, keeping static routes right by hand becomes impossible. Dynamic protocols fall into families:

- **Distance vector** (RIP): each router tells neighbours "I can reach X in N hops". Simple, slow to converge, mostly gone.
- **Link state** (OSPF, IS-IS): each router floods a description of its own links to all routers; every router holds the same map and computes paths itself.
- **Path vector** (BGP): routes carry the list of networks (autonomous systems) they passed through; used between organisations. See [[BGP for Sysadmins]].

When several sources offer a route to the same prefix, the router prefers the lowest **administrative distance**: connected 0, static 1, eBGP 20, OSPF 110, RIP 120, iBGP 200. That is why a static route quietly overrides OSPF, and why the routing table shows `[110/20]`: distance 110, metric 20.

**Practice:**
- [ ] Start the lab with `./up.sh` and run `./v.sh r2 'show ip route'`: find a connected route, an OSPF route and the `[distance/metric]` of each
- [ ] Explain why OSPF lists `10.0.12.0/24` on r2 but does not install it (no `>*`)

---

## 2. Neighbours and the Link-State Database

> [!model] Mental model: everyone holds the same map
> Each router draws its own corner of the map ("I am connected to these links at these costs") and hands a copy to every other router. Once all copies have arrived, every router holds an identical map and finds the shortest roads from where it stands.

OSPF in steps:

1. **Hello** packets every 10 s on each OSPF interface (multicast `224.0.0.5`) find neighbours. If no hello arrives for the **dead interval** (40 s), the neighbour is gone.
2. Neighbours that agree on area, subnet, timers, authentication and MTU become **adjacent**, passing through the states Down, Init, 2-Way, ExStart, Exchange, Loading and **Full**.
3. Each router floods **LSAs** (link-state advertisements) describing its links. Together they form the **LSDB**, identical on every router in an area.
4. Each router runs **SPF** (Dijkstra's shortest path first) over the LSDB and installs the best routes.

On a shared segment like Ethernet, routers elect a **DR** (designated router) and **BDR** (backup) so that each router syncs with two routers instead of all others. The highest priority wins, then the highest router ID. The `/DR` in `Full/DR` is the neighbour's role, not yours.

r1's neighbour table in the lab:

```text
Neighbor ID     Pri State           Up Time         Dead Time Address         Interface
2.2.2.2           1 Full/DR         52.409s           32.592s 10.0.12.2       to-r2:10.0.12.1
3.3.3.3           1 Full/DR         47.409s           32.737s 10.0.13.3       to-r3:10.0.13.1
```

The **router ID** (here set to `1.1.1.1` and so on in `frr/rN.conf`) identifies each router in the LSDB. Set it by hand; otherwise it is taken from an interface address and can change.

**Practice:**
- [ ] Run `./v.sh r1 'show ip ospf database'` and match each Router LSA to a router; count the Net LSAs and explain why there is one per link
- [ ] Watch the states during startup: `docker compose restart r2`, then run `./v.sh r1 'show ip ospf neighbor'` every few seconds

---

## 3. Cost, Areas and Passive Interfaces

> [!model] Mental model: road lengths you can set yourself
> Each link has a cost and SPF adds them up. Change a link's cost and you move traffic without touching a single route.

**Cost** is reference bandwidth divided by interface bandwidth. Cisco's default reference is 100 Mbit/s, so every link of 100 Mbit/s or faster costs 1, which is why `auto-cost reference-bandwidth 100000` is a standard first line on Cisco routers. FRRouting defaults to 100 Gbit/s; the lab's links report 10 Gbit/s, so each costs 10. In the lab, the r2–r3 link is set to cost 50 (`ip ospf cost 50` in `frr/r2.conf` and `r3.conf`), so r2 reaches r3's LAN through r1 (10 + 10 + 10 = 30) instead of directly (50 + 10 = 60):

```text
O>* 192.168.1.0/24 [110/20] via 10.0.12.1, to-r1, weight 1, 00:00:48
O   192.168.2.0/24 [110/10] is directly connected, lan, weight 1, 00:01:38
O>* 192.168.3.0/24 [110/30] via 10.0.12.1, to-r1, weight 1, 00:00:42
```

**Areas** split a large OSPF network so that detail stays local: area 0 (backbone) in the middle, other areas attached through area border routers, which summarise. A single area 0 is fine up to a few dozen routers; the lab uses one area.

**Passive interfaces** have their network advertised but send no hellos. Put every LAN interface in passive mode: nobody on the user LAN should become an OSPF neighbour, and a rogue router there could inject routes. In FRRouting: `ip ospf passive` under the interface.

r1 also has `default-information originate`: it advertises a default route into OSPF because it has one from its provider (BGP). That is how r2 and r3 learn the way to the internet.

Before you change a cost in the lab, try it here. The path chooser runs SPF the way every router does: it makes the closest router final, updates its neighbours' distances, and repeats. Start with the lab triangle, then take a link down, switch the reference bandwidth, and give a link a manual cost.

```explore ospf
```

**Practice:**
- [ ] Predict r2's path to `192.168.3.0/24`, confirm with `docker compose exec r2 traceroute -I -n -s 192.168.2.1 192.168.3.1`, then remove the cost on r2 with `./v.sh r2 'conf t' 'interface to-r3' 'no ip ospf cost'` and trace again
- [ ] Check which interfaces are passive with `./v.sh r1 'show ip ospf interface'`

---

## 4. When a Link Fails

> [!model] Mental model: a road closure announced to everyone
> The router next to the broken link redraws its corner of the map and sends the new copy out at once. Everyone reruns the shortest-path calculation; nobody waits for a timer.

Cut the r1–r2 link in the lab:

```bash
docker network disconnect netlab_n12 netlab-r1-1
```

r1 loses its interface immediately and floods new LSAs. r2 had a new path in about 10 seconds:

```text
O>* 10.0.13.0/24 [110/60] via 10.0.23.3, to-r3, weight 1, 00:00:00
O>* 192.168.1.0/24 [110/70] via 10.0.23.3, to-r3, weight 1, 00:00:00
O>* 192.168.3.0/24 [110/60] via 10.0.23.3, to-r3, weight 1, 00:00:00
```

```text
traceroute to 192.168.1.1 (192.168.1.1) from 192.168.2.1, 30 hops max, 46 byte packets
 1  10.0.23.3  0.006 ms  0.001 ms  0.008 ms
 2  192.168.1.1  0.003 ms  0.001 ms  0.002 ms
```

Failover is fast when the router sees its interface go down. It is slow when the link fails "silently", for example through a media converter or a provider's network that stays up: then the neighbour waits for the 40-second dead interval. **BFD** (Bidirectional Forwarding Detection) sends tiny packets every few hundred milliseconds and tells OSPF within a second; it is the standard fix.

**Practice:**
- [ ] Run a continuous ping from r2 to `192.168.1.1` (`ping -O -I 192.168.2.1`), cut the link, and count lost replies
- [ ] Restore the lab with `docker compose down && ./up.sh` (reconnecting by hand gives the interface a new name that the config does not know)

---

## 5. When Neighbours Will Not Talk

> [!model] Mental model: a handshake with a checklist
> Two routers compare a list before shaking hands: same area, same subnet, same hello and dead timers, same authentication, same MTU, different router IDs. One mismatch and the handshake never finishes.

Most OSPF trouble is an adjacency that never reaches Full. In the lab, change r3's hello interval toward r1:

```bash
./v.sh r3 'conf t' 'interface to-r1' 'ip ospf hello-interval 5'
```

FRRouting changes the dead interval with it (to four times hello, 20 s). Forty seconds later r1 has lost r3, and with hello debugging on (`debug ospf packet hello recv`, logged to a file with `log file /tmp/frr.log debugging`) r1 says why:

```text
OSPF: [GTEK4-085WD][EC 134217741] Packet 3.3.3.3 [Hello:RECV]: RouterDeadInterval mismatch (expected 40, but received 20).
```

| Symptom | Likely cause |
| :--- | :--- |
| No neighbour at all | Interface passive, no `network` statement for that subnet, different subnet or area, ACL or firewall blocking protocol 89 |
| Stuck in Init | Hellos arrive one way only |
| Stuck in ExStart or Exchange | MTU mismatch (very common with VPN tunnels and VLAN sub-interfaces) |
| Neighbour flaps every 40 s | Hellos lost: congestion, or a unicast-only network |
| Full, but routes missing | Network not advertised, filtered, or a better route from another source (lower distance) |

The first commands for any OSPF problem: `show ip ospf neighbor`, `show ip ospf interface`, `show ip route ospf`, then the logs.

**Practice:**
- [ ] Break the adjacency with the hello timer, find the cause from the output, and fix it with `no ip ospf hello-interval`
- [ ] Lower the MTU on one side of the r1–r3 link with `docker compose exec r3 ip link set to-r1 mtu 1400`, wait a minute and describe the state r1's neighbour gets stuck in (OSPF reads the MTU from the kernel)

---

## 6. What You Will Stumble Upon at Work

- **OSPF between site routers or firewalls** over VPN tunnels: MTU and hello timers are the usual problems ([[VPN & Overlay Networking]]).
- **OSPF on Linux**: FRRouting on load balancers, routers and Kubernetes nodes; BIRD is the other common daemon.
- **Route redistribution** between OSPF, static routes and BGP: powerful and the cause of many loops; always filter what you redistribute.
- **Change windows for cost changes**: a cost change moves real traffic, sometimes onto a slower link.
- **Monitoring adjacencies**: an adjacency that drops at night may be a link that flaps. Alert on neighbour changes via syslog or SNMP traps.
- **IS-IS** in large provider and data-centre networks: another link-state protocol with the same ideas and different packets.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `show ip ospf neighbor` on r1:
> ```text
> Neighbor ID     Pri State           Up Time         Dead Time Address         Interface
> 2.2.2.2           1 Full/DR         52.409s           32.592s 10.0.12.2       to-r2:10.0.12.1
> 3.3.3.3           1 Full/DR         47.409s           32.737s 10.0.13.3       to-r3:10.0.13.1
> ```
> > [!note]- What it means
> > r1 has two fully adjacent neighbours, identified by router ID, each on its own link. On both links the neighbour is the designated router (`/DR`), so r1 is the BDR there. Dead Time counts down from 40 and resets with each hello every 10 s; a value that drops below 30 means hellos are being lost.

> [!output] Part of r2's routing table:
> ```text
> O   10.0.23.0/24 [110/50] is directly connected, to-r3, weight 1, 00:00:57
> C>* 10.0.23.0/24 is directly connected, to-r3, 00:01:38
> O>* 192.168.3.0/24 [110/30] via 10.0.12.1, to-r1, weight 1, 00:00:42
> ```
> > [!note]- What it means
> > OSPF knows `10.0.23.0/24` but the connected route wins (distance 0 beats 110), so only `C>*` is installed. r3's LAN is reached via r1 at cost 30, not over the direct r2–r3 link, because that link's cost is set to 50. `>` marks the selected route, `*` that it is in the kernel's forwarding table.

> [!output] r2's OSPF routes 10 seconds after the r1–r2 link was cut:
> ```text
> O>* 10.0.13.0/24 [110/60] via 10.0.23.3, to-r3, weight 1, 00:00:00
> O>* 192.168.1.0/24 [110/70] via 10.0.23.3, to-r3, weight 1, 00:00:00
> O>* 192.168.3.0/24 [110/60] via 10.0.23.3, to-r3, weight 1, 00:00:00
> ```
> > [!note]- What it means
> > Every route now goes through r3 over the expensive link: costs rose from 20 and 30 to 60 and 70, and the age is zero because SPF just ran. The network healed without anyone touching a route. The higher cost is not a problem; it was the backup path all along.

> [!output] r3's interface toward r1, and a line from r1's log:
> ```text
>   Timer intervals configured, Hello 5s, Dead 20s, Wait 20s, Retransmit 5
>   Neighbor Count is 0, Adjacent neighbor count is 0
> OSPF: [GTEK4-085WD][EC 134217741] Packet 3.3.3.3 [Hello:RECV]: RouterDeadInterval mismatch (expected 40, but received 20).
> ```
> > [!note]- What it means
> > Someone changed the hello interval on r3, which also set its dead interval to 20 s. r1 still uses 10 and 40. OSPF requires both to match, so r1 drops r3's hellos and the adjacency is gone. Traffic still flows via r2 if that path is up, which is how such mistakes go unnoticed until the other link fails too.

---

## Self-Check Questions

> [!question]- 1. What is administrative distance, and which wins: OSPF or a static route?
> The trust level of a route source, lowest wins. Static (1) beats OSPF (110).

> [!question]- 2. How does a link-state protocol differ from distance vector?
> Every router floods a description of its own links, holds the full map (LSDB) and computes paths itself, instead of trusting neighbours' summaries.

> [!question]- 3. What must match for two OSPF routers to become neighbours?
> Area, subnet and mask, hello and dead timers, authentication, MTU (for Full) and area type, and the router IDs must differ.

> [!question]- 4. What are the DR and BDR for?
> On a shared segment, routers sync only with the DR and BDR instead of every other router, which cuts flooding.

> [!question]- 5. How is OSPF cost calculated, and why change the reference bandwidth?
> Reference bandwidth divided by interface bandwidth. With Cisco's default of 100 Mbit/s, all fast links cost 1 and OSPF cannot tell them apart.

> [!question]- 6. Why make LAN interfaces passive?
> They still advertise the subnet but send no hellos, so no device on the LAN can become a neighbour and inject routes.

> [!question]- 7. Why can failover take 40 seconds even though SPF is fast?
> If the interface stays up while the path is broken, the neighbour is only declared dead after the dead interval. BFD detects it in under a second.

> [!question]- 8. An adjacency is stuck in ExStart. What do you check first?
> The MTU on both ends.

> [!question]- 9. What does `default-information originate` do on r1?
> It advertises a default route into OSPF, because r1 has one (from BGP), so the other routers learn the way out.

> [!question]- 10. Why set the router ID by hand?
> Otherwise it comes from an interface address and can change after a reboot or an address change, confusing the LSDB and logs.

---

## Quick Cheat Sheet

| Goal | FRRouting (`vtysh`) | Cisco IOS |
| :--- | :--- | :--- |
| Neighbours | `show ip ospf neighbor` | same |
| Interfaces, timers, cost | `show ip ospf interface` | same |
| Database | `show ip ospf database` | same |
| OSPF routes | `show ip route ospf` | `show ip route ospf` |
| Enable on networks | `router ospf`, `network 10.0.12.0/24 area 0` | `router ospf 1`, `network 10.0.12.0 0.0.0.255 area 0` |
| Router ID | `ospf router-id 1.1.1.1` | `router-id 1.1.1.1` |
| Cost | `ip ospf cost 50` (interface) | same |
| Passive | `ip ospf passive` (interface) | `passive-interface Gi0/1` |
| Default route | `default-information originate` | same |
| Debug hellos | `debug ospf packet hello recv` | `debug ip ospf hello` |
| Defaults | hello 10 s, dead 40 s, AD 110, multicast 224.0.0.5, IP protocol 89 | |

---

## Connections

- **Parent:** [[N02 - Routing Protocols]]
- **Next:** [[BGP for Sysadmins]]
- **Related:** [[IP Routing]], [[VPN & Overlay Networking]], [[Network Diagnostics & Packet Capture]]
