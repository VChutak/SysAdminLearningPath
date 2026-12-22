# Networking lab

Two labs for the Networking mini track. Both run in Docker on your Fedora laptop and
touch nothing outside their own containers.

## Routing: OSPF and BGP with FRRouting

Four routers. r1, r2 and r3 run OSPF in area 0; r1 also speaks eBGP to r4, an
internet provider in AS 65002 that sends a default route, its own prefix and one
prefix r1 must filter out.

```bash
./up.sh                         # start, remove Docker's default routes, wait for convergence
./v.sh r2 'show ip route'       # any FRRouting command on any router
./v.sh r1 'show ip ospf neighbor' 'show bgp summary'
docker compose exec r2 traceroute -I -n -s 192.168.2.1 203.0.113.1
docker network disconnect netlab_n12 netlab-r1-1   # cut the r1-r2 link
docker compose exec r3 vtysh                       # interactive CLI, `conf t` to change things
docker compose down             # stop and remove
```

Notes:

- The networks use Docker's `routed` gateway mode so packets keep their real
  addresses between routers. In that mode Docker lets ICMP through but filters
  other traffic, so use `ping` and `traceroute -I` (ICMP), not UDP traceroute.
- OSPF waits one dead interval (40 s) before it elects a designated router, so
  the first start takes about a minute. `up.sh` waits for it.
- Config files are in `frr/`. Change one and run `docker compose restart rN`,
  or change the running router with `vtysh` (lost on restart).

## Switching: Spanning Tree and VLANs with Linux bridges

Three switches in a triangle (a loop) with STP, one host on each.

```bash
sudo ./switching.sh up          # build it; wait ~10 s for STP
sudo ./switching.sh show        # port states, root path, MAC tables, VLANs
sudo ./switching.sh h1 ping -c3 10.10.0.3
sudo ./switching.sh sw ip link set sw1-p3 down   # cut a link, watch a blocked port open
sudo ./switching.sh vlan        # put h1 and h3 in VLAN 10, h2 in VLAN 20, trunks between switches
sudo ./switching.sh down
```

`vlan` needs a kernel with bridge VLAN filtering, which Fedora has. The Linux bridge
runs classic 802.1D STP, so recovery takes two forward delays (8 s here, 30 s with
default timers); real switches run RSTP and recover in about a second.

`frames/mkvlan.py` writes four example frames (untagged, 802.1Q, priority-tagged
and double-tagged) to a pcap file for reading with `tcpdump -enn -r`.
