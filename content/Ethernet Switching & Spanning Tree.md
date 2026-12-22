---
title: "Ethernet Switching & Spanning Tree"
parent: "[[N01 - Switching & VLANs]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Spanning Tree"
  - "STP"
  - "RSTP"
  - "MAC address table"
  - "switching loop"
tags: [networking, switching, stp, layer2]
category: Networking Roadmap
verified: 2026-12-22
---

# Ethernet Switching & Spanning Tree

**Parent:** [[N01 - Switching & VLANs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> A switch connects the devices in a building and decides, frame by frame, which port each Ethernet frame goes out of. It learns this by itself. Connect two switches twice "for redundancy" and frames circle forever unless the switches run Spanning Tree, which turns off just enough ports to leave one path between any two points.

> [!abstract] What you will be able to do after this note
> - Explain MAC learning, flooding and aging, and read a MAC address table
> - Explain why a Layer 2 loop takes a network down within seconds
> - Predict the root bridge and the blocked port in a small topology, then check it
> - Read STP port states and measure how long recovery takes after a link fails
> - Name the switch features that protect STP: PortFast, BPDU guard, root guard

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | Network Access: switching, Rapid PVST+, PortFast, BPDU guard |
> | **CompTIA Network+ (N10-009)** | Switching technologies and features |

---

## 1. How a Switch Learns

> [!model] Mental model: a receptionist who learns the floor plan
> A new receptionist knows no one. When a letter arrives from Anna through the east door, they note "Anna: east door". A letter for Anna then goes only east. A letter for someone they have not seen yet is copied to every door. They forget names they have not seen for five minutes.

Every frame carries a source and a destination MAC address. For each frame the switch:

1. **Learns**: writes "source MAC is on the port this arrived on" into its MAC table (also called the CAM table or forwarding database).
2. **Forwards**: if the destination is in the table, sends the frame out of that one port.
3. **Floods**: if the destination is unknown, or is the broadcast address `ff:ff:ff:ff:ff:ff`, sends it out of every port except the one it came in on.
4. **Ages**: removes entries not seen for a while, 300 seconds by default on Cisco and on Linux bridges.

The MAC table of `sw1` in the lab after the hosts have pinged each other:

```text
02:00:00:00:10:02 dev sw1-p2 master sw1
02:00:00:00:10:03 dev sw1-p3 master sw1
02:00:00:00:10:01 dev sw1-h1 master sw1
```

`h1` is directly on port `sw1-h1`; `h2` and `h3` are somewhere behind the ports to `sw2` and `sw3`. A switch never knows the whole path, only the next port.

All devices that receive each other's broadcasts form one **broadcast domain**. A switch does not split broadcast domains; a router or a VLAN does.

**Practice:**
- [ ] Start the lab (`sudo ./switching.sh up`), let the hosts ping each other, and read every switch's MAC table with `sudo ./switching.sh show`
- [ ] Wait five minutes without traffic and read the tables again: which entries are gone?

---

## 2. Why Loops Are Deadly

> [!model] Mental model: an echo in a canyon that never fades
> Ethernet frames have no time-to-live. IP packets do (the TTL drops at each router), but a broadcast frame in a loop of switches is copied at every switch and circles forever, multiplying.

Connect three switches in a triangle with nothing to stop loops and send one ARP broadcast. `sw1` floods it to `sw2` and `sw3`; each floods it on to the other; both copies come back to `sw1`, which floods them again. Within seconds:

- **Broadcast storm**: links fill with copies of the same frames, CPUs on switches and hosts hit 100%.
- **MAC table flapping**: the same source MAC arrives on different ports every millisecond, so the table keeps changing and unicast frames go the wrong way.
- **Duplicate frames**: hosts receive the same frame several times.

The usual cause is not bad design but someone plugging both ends of a cable into the same desk switch, or a cheap unmanaged switch under a desk connected twice.

**Practice:**
- [ ] Look at the lab topology in `switching.sh`: list the three paths between `h1` and `h3` there would be without STP
- [ ] Explain in two sentences why an IP routing loop eventually stops a packet and an Ethernet loop does not

---

## 3. Spanning Tree: One Path, Chosen Automatically

> [!model] Mental model: a family tree with one ancestor
> The switches pick one root. Every other switch keeps exactly one way up toward the root, its cheapest. On each link, one side is responsible for forwarding. Every port that is neither the way up nor responsible for a link is blocked. A tree has no loops.

Spanning Tree Protocol (STP, IEEE 802.1D) works with small messages called BPDUs (Bridge Protocol Data Units), sent every 2 seconds:

1. **Elect the root bridge**: the switch with the lowest **bridge ID**, which is a priority (default 32768) followed by the switch's MAC address. With equal priorities, the lowest MAC wins, which is usually the oldest switch. Always set the priority on purpose.
2. **Each other switch picks its root port**: the port with the lowest total cost to the root. Cost depends on link speed (Cisco: 4 for 1 Gbit/s, 2 for 10 Gbit/s; the Linux bridge uses its own values).
3. **Each link gets one designated port**: the side closer to the root forwards for that link.
4. **Everything else blocks**: it still listens to BPDUs but forwards no frames.

In the lab, `sw1` has the lowest MAC (`02:00:00:00:00:01`), so it is root. Port states after convergence:

```text
5: sw2-p1@sw1-p2: master sw2 state forwarding
6: sw1-p2@sw2-p1: master sw1 state forwarding
7: sw3-p2@sw2-p3: master sw3 state blocking
8: sw2-p3@sw3-p2: master sw2 state forwarding
9: sw3-p1@sw1-p3: master sw3 state forwarding
10: sw1-p3@sw3-p1: master sw1 state forwarding
```

`sw2` and `sw3` both have a cost of 2 to the root. On the `sw2`–`sw3` link the tie goes to the lower bridge ID, `sw2`, which makes its port designated; `sw3`'s end blocks. The path from `h2` to `h3` now goes through the root.

**Port states** in classic STP: blocking, listening (15 s), learning (15 s), forwarding, and disabled (link down). A port that starts forwarding first spends one forward delay in each of listening and learning: 30 seconds with default timers, up to 50 seconds when a switch must first wait for old information to expire (max age, 20 s).

**Practice:**
- [ ] Predict the root and the blocked port, then confirm with `sudo ./switching.sh show`
- [ ] Make `sw3` the root with `sudo ./switching.sh sw ip link set sw3 type bridge priority 4096`, wait 10 s and predict, then check, the new blocked port

---

## 4. When a Link Fails

> [!model] Mental model: a detour sign that takes time to put up
> The blocked port is the spare road. When the main road closes, the spare cannot open at once: classic STP makes it listen and learn first, so that a mistake does not create a loop.

Cutting the `sw1`–`sw3` link in the lab (`ip link set sw1-p3 down`), with forward delay set to 4 seconds:

```text
t+2s state listening
t+4s state learning
t+6s state learning
t+8s state learning
t+10s state forwarding
```

A ping every second from `h1` to `h3` lost 9 replies. With default timers the same test loses about 30. Two more things happen:

- On a topology change, switches shorten their MAC aging to the forward delay so stale entries pointing at the dead link disappear quickly.
- Hosts may keep a failed ARP entry for a few seconds after the path returns, so the first pings can fail even when every port is forwarding.

**RSTP** (Rapid Spanning Tree, 802.1w, now part of 802.1D-2004 and 802.1Q) replaces the timers with a handshake between neighbouring switches, keeps a pre-computed **alternate port** ready, and recovers in about a second. Cisco runs it per VLAN as Rapid PVST+; MSTP (802.1s) groups many VLANs into a few trees. Every modern switch should run RSTP or MSTP. The Linux kernel bridge only does classic STP; the `mstpd` daemon adds RSTP and MSTP.

**Practice:**
- [ ] Cut the `sw1`–`sw3` link while `h1` pings `h3` with `ping -O`, count the lost replies, then bring the link back with `ip link set sw1-p3 up`
- [ ] Rebuild with `forward_delay 1500` (15 s) in `switching.sh` and measure again

---

## 5. Protecting Spanning Tree

> [!model] Mental model: front-door rules
> Ports where people plug in laptops should never hear from another switch. If they do, something is wrong: a loop, a home router, or an attacker claiming to be the root.

| Feature (Cisco name) | What it does | Where |
| :--- | :--- | :--- |
| **PortFast** (edge port) | Skips listening and learning: the port forwards at once | Ports to PCs, printers, servers |
| **BPDU guard** | Shuts the port down if a BPDU arrives | Every PortFast port |
| **Root guard** | Blocks the port if a better root is announced through it | Ports toward switches that must never become root |
| **Loop guard** | Stops a blocked port from forwarding when BPDUs stop arriving (one-way link) | Uplinks between switches |
| **Storm control** | Drops broadcast traffic above a limit | Access ports |

Without PortFast, a PC waits 30 s for its port after boot and DHCP may time out. Without BPDU guard, anyone can plug in a device that sends BPDUs with priority 0, become root and draw traffic through it (a man-in-the-middle at Layer 2).

On a Linux bridge, the equivalents are `bridge link set dev PORT guard on` and `root_block on`.

**Practice:**
- [ ] Write the Cisco interface commands for an access port with PortFast and BPDU guard (`spanning-tree portfast`, `spanning-tree bpduguard enable`), then the Linux bridge equivalent for `sw1-h1`
- [ ] Explain why BPDU guard belongs on every port a user can reach

---

## 6. What You Will Stumble Upon at Work

- **"The network is slow everywhere" at 9:05** after someone connected a desk switch twice: a loop without STP on that switch. Look for MAC flapping messages in the core switch log (`%SW_MATM-4-MACFLAP_NOTIF` on Cisco).
- **A port in `err-disabled`** state: BPDU guard or port security shut it. Find out why before you re-enable it.
- **PCs that get no DHCP address after boot** but do after unplugging and replugging: the port is missing PortFast.
- **Unmanaged switches** under desks and in meeting rooms: no STP, no VLANs, no logs. Inventory and replace them.
- **Mixed STP modes** between vendors (Cisco Rapid PVST+ and another vendor's MSTP): they interoperate through the common spanning tree, but the root and blocked ports may surprise you.
- **Data centres without STP**: leaf-spine designs route at every switch (Layer 3 to the rack) or use MLAG and EVPN-VXLAN, so Spanning Tree only protects the edges.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `bridge fdb show br sw2` after the hosts pinged each other:
> ```text
> 02:00:00:00:10:03 dev sw2-p1 master sw2
> 02:00:00:00:10:01 dev sw2-p1 master sw2
> 02:00:00:00:10:02 dev sw2-h2 master sw2
> ```
> > [!note]- What it means
> > `sw2` reaches `h1` and `h3` through the same port, the one toward `sw1`. `h3`'s switch is a direct neighbour of `sw2`, but the `sw2`–`sw3` link is blocked by Spanning Tree, so frames go through the root. The MAC table always shows the path STP allows, not the shortest cable.

> [!output] Root information for each switch (`ip -d link show`):
> ```text
> 2: sw1 root_port 0 root_path_cost 0
> 3: sw2 root_port 1 root_path_cost 2
> 4: sw3 root_port 2 root_path_cost 2
> ```
> > [!note]- What it means
> > `sw1` is the root: it has no root port and a cost of 0. `sw2` and `sw3` each reach the root over one link with cost 2. Root port numbers are port IDs on each switch, not interface names. Equal costs on `sw2` and `sw3` mean the tie on their shared link is broken by bridge ID.

> [!output] The blocked port, every 2 seconds after the `sw1`–`sw3` link went down:
> ```text
> t+2s state listening
> t+4s state learning
> t+6s state learning
> t+8s state learning
> t+10s state forwarding
> ```
> > [!note]- What it means
> > The port did not jump to forwarding. Classic STP made it listen, then learn MAC addresses, each for one forward delay (4 s here), so about 8–10 seconds without a path. With default timers (15 s each) it would be 30 seconds. RSTP would move the alternate port to forwarding in about a second.

> [!output] Port states after the link failure:
> ```text
> 7: sw3-p2@sw2-p3: master sw3 state forwarding
> 8: sw2-p3@sw3-p2: master sw2 state forwarding
> 9: sw3-p1@sw1-p3: master sw3 state disabled
> 10: sw1-p3@sw3-p1: master sw1 state disabled
> ```
> > [!note]- What it means
> > The `sw1`–`sw3` link is down, so both ends are `disabled`. The former blocked port `sw3-p2` now forwards and is `sw3`'s new root port: `sw3` reaches the root through `sw2` at cost 4. Still exactly one path between every pair of switches, and no loop.

---

## Self-Check Questions

> [!question]- 1. What three things does a switch do with every frame it receives?
> It learns the source MAC on the incoming port, forwards to the known port for the destination MAC, or floods to all other ports if the destination is unknown or broadcast.

> [!question]- 2. Why does a Layer 2 loop not fade out on its own?
> Ethernet frames have no TTL. Broadcasts are flooded at every switch, so copies circle and multiply until the loop is broken.

> [!question]- 3. How is the root bridge chosen?
> Lowest bridge ID: priority first (default 32768), then the lowest MAC address. Set the priority on the switch you want as root.

> [!question]- 4. What is a root port, and what is a designated port?
> The root port is a switch's lowest-cost port toward the root. The designated port is the one port on each link that forwards for that link, the side closer to the root.

> [!question]- 5. Why does classic STP take 30 to 50 seconds to recover?
> A port passes through listening and learning, one forward delay (15 s) each, and may first wait for max age (20 s) for old information to expire.

> [!question]- 6. What does RSTP change?
> Neighbours negotiate directly instead of waiting on timers, and an alternate port is ready in advance, so recovery takes about a second.

> [!question]- 7. What is PortFast for, and what must go with it?
> It puts an edge port into forwarding at once, so PCs get DHCP quickly. BPDU guard must go with it, so a switch plugged into that port shuts the port instead of creating a loop.

> [!question]- 8. How can an attacker abuse Spanning Tree?
> By sending BPDUs with a better bridge ID to become root and draw traffic through their device. BPDU guard and root guard prevent it.

> [!question]- 9. Why do MAC tables shorten aging after a topology change?
> So entries that point at a port that no longer leads to the destination expire within seconds, not five minutes.

> [!question]- 10. Why is a blocked port still useful?
> It keeps receiving BPDUs and is the spare path: when the active path fails, it moves to forwarding.

---

## Quick Cheat Sheet

| Goal | Linux bridge | Cisco IOS |
| :--- | :--- | :--- |
| MAC table | `bridge fdb show br sw1` | `show mac address-table` |
| STP state | `bridge link`, `ip -d link show sw1` | `show spanning-tree` |
| Turn on STP | `ip link set sw1 type bridge stp_state 1` | on by default |
| Root priority | `ip link set sw1 type bridge priority 4096` | `spanning-tree vlan 1 priority 4096` |
| Edge port | `bridge link set dev P guard on` | `spanning-tree portfast`, `spanning-tree bpduguard enable` |
| Aging time | `ip link set sw1 type bridge ageing_time 30000` (centiseconds) | `mac address-table aging-time 300` |
| Default timers | hello 2 s, forward delay 15 s, max age 20 s | same |

---

## Connections

- **Parent:** [[N01 - Switching & VLANs]]
- **Next:** [[VLANs & Trunks]]
- **Related:** [[Ethernet & ARP-RARP]], [[Network Configuration]], [[Network Diagnostics & Packet Capture]]
