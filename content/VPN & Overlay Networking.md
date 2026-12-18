---
title: "VPN & Overlay Networking"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "VPN & Overlay Networking (WireGuard, IPsec, VXLAN, Network Namespaces & Container CNI)"
  - "VPN Overlay Networking"
tags: [devops, linux, linux-plus, vpn, wireguard, ipsec, vxlan, overlay, namespaces, cni, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# VPN & Overlay Networking (`WireGuard`, `IPsec`, `VXLAN`, Network Namespaces & Container CNI)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Production Architecture Philosophy
> Modern cloud and container networking runs on **encrypted Layer-3 tunnels (`WireGuard`, `IPsec`)** and **Layer-2-over-Layer-3 encapsulation overlays (`VXLAN`, `Geneve`)** built into the Linux kernel. Understanding **Linux network namespaces (`ip netns`)**, **`veth` pairs**, **Linux bridges**, **`WireGuard` (`wg0`)** and **`VXLAN`** demystifies corporate site-to-site VPNs, [[Containers|Docker]] bridge networks, and [[Kubernetes Basics|Kubernetes]] CNI plugins (`Calico`, `Cilium`, `Flannel`).

> [!abstract] What you will be able to do after this note
> - Explain what a **VPN** and an **overlay** are, and pick between **WireGuard, IPsec and OpenVPN**
> - Build a working **WireGuard** tunnel (keys, server, client, firewall, routing/NAT) and troubleshoot it
> - Create and inspect **network namespaces** and **veth pairs**: the building blocks of every container
> - Understand **VXLAN** encapsulation and the **MTU overhead** trap
> - Recognise these devices on Docker/Podman/Kubernetes hosts (`docker0`, `cni0`, `veth*`, `vxlan.1`, `cilium_*`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective. Container networking on top of namespaces ([[Podman]]) left the RHCSA with RHEL 10 and is now tested in EX188 |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **3.5** Cryptography. Topics: Network concepts: tunnelling and VPN, bridges, VLANs, namespaces, container networking. Check the current objectives for exact wording |
> | **LPIC-1 (v5.0)** | **110.3** Securing data with encryption. Topics: SSH port forwarding and tunnels only; VPNs are not in the objectives |
> | **LFCS** | Networking: Configure the OpenSSH server and client; Networking: Configure bridge and bonding devices |
> | **DevOps / cloud roles** | Very relevant: site-to-site VPNs, Kubernetes networking, zero-trust overlays |

> [!warning] Exam tip
> Remember the roles: **VPN = encrypt/authenticate and route between networks**; **overlay (VXLAN/Geneve) = carry Layer-2 segments across a Layer-3 network** (often **without encryption**); **namespace = isolation of the network stack**; **veth = virtual cable between two namespaces**; **bridge = virtual switch**.

---

## 0. Set Up a Practice Area

- You need **root** (or `sudo`) and a Linux machine or VM. Namespaces, veth pairs and WireGuard **do not need extra hardware**.
- **Use a VM or a disposable cloud instance.** Do not experiment with forwarding, NAT or routes on a production host or a laptop that you work from.
- For the WireGuard lab you can use **two namespaces on one machine** (no second computer needed, Section 2.5), or two small VMs.
```bash
# Tools
sudo dnf install -y iproute wireguard-tools tcpdump nftables       # RHEL (wireguard-tools from EPEL on some releases)
sudo apt update && sudo apt install -y iproute2 wireguard tcpdump nftables      # Ubuntu
ip -V ; wg --version ; uname -r                                    # kernel 5.6+ includes WireGuard
sudo modprobe wireguard && lsmod | grep wireguard                  # is the kernel module available?
```
> [!note] Support status
> **Ubuntu** and **Debian** ship WireGuard in the kernel and tools in the main repositories. On **RHEL-family** systems check the support status for your release: availability and Red Hat support differ (the tools may come from EPEL, and support may be limited), so for compliance-driven RHEL environments **IPsec (Libreswan)** is the supported VPN. Containers and Kubernetes nodes usually run on Ubuntu or a cloud image where WireGuard is available.

---

## 1. Modern Linux VPNs: `WireGuard` vs. `IPsec` vs. `OpenVPN`

> [!model] Mental model: a tunnel is a packet inside another packet
> A VPN or overlay takes a whole inner packet (with private addresses), wraps it, usually encrypted, inside an outer UDP packet addressed between the two real endpoints, and unwraps it on the other side. The networks in between only see the outer packet. The wrapper costs bytes, so the inner MTU must be smaller than the outer one, which is the source of the classic "small requests work, large ones hang" bug.

```flow
dir: right
title: A packet through a WireGuard tunnel
inner packet | 10.8.0.2 to 10.8.0.1
-> wg0 encrypts
outer UDP packet | 198.51.100.7 to 203.0.113.5:51820
-> peer decrypts
inner packet delivered | 10.8.0.1
```

| VPN technology | Architecture & kernel integration | Strengths and typical use |
| :--- | :--- | :--- |
| **`WireGuard`** *(modern, simple)* | **In-kernel module** (upstream since **Linux 5.6**), exposed as a normal interface (`wg0`); UDP; very small codebase (~4,000 lines of core code) | Modern fixed cryptography (`ChaCha20-Poly1305`, `Curve25519`, `BLAKE2s`); **roams across IP changes**; high throughput; simple configuration; used by **Tailscale**, **NetBird**, and **Cilium** pod-to-pod encryption |
| **`IPsec`** (`Libreswan`, `strongSwan`) | Kernel **XFRM** framework plus a userspace **IKEv2** daemon | **Interoperability standard** for site-to-site VPNs with hardware firewalls and cloud gateways (AWS Site-to-Site VPN, Azure VPN Gateway, Cisco, Palo Alto, Fortinet). **Libreswan** is the Red Hat-supported implementation; strongSwan is common on Ubuntu |
| **`OpenVPN`** *(mature, userspace)* | Userspace daemon using a TUN/TAP device; TLS-based; UDP or **TCP/443** | Very flexible and widely deployed for remote-access VPNs and awkward firewalls; lower single-core throughput than kernel-based options |

**Choosing:** WireGuard for simple, fast, Linux-to-Linux or mesh/overlay designs; **IPsec** when you must interoperate with a cloud or hardware VPN gateway or satisfy a compliance rule; OpenVPN when you need TCP/443 traversal or existing tooling. **Tailscale/NetBird/ZeroTier** add key distribution, NAT traversal and ACLs on top of WireGuard-like tunnels.

---

## 2. Hands-On `WireGuard` Setup (`wg` & `wg-quick`)

### How WireGuard thinks
- Each peer has a **private key** and a **public key**. You exchange **public keys only**.
- **Cryptokey routing (`AllowedIPs`)**: for each peer, `AllowedIPs` is both a **routing table** ("send packets for these addresses to this peer") and an **ACL** ("accept packets from this peer only if the inner source address is in this list").
- There is no "connected" state and no daemon: a handshake happens when there is traffic. `wg show` displays `latest handshake`.

### Step 1: Generate keys (on each peer)
```bash
sudo mkdir -p /etc/wireguard && sudo chmod 700 /etc/wireguard
umask 077                                             # so the key file is never created world-readable
wg genkey | sudo tee /etc/wireguard/private.key | wg pubkey | sudo tee /etc/wireguard/public.key
sudo cat /etc/wireguard/public.key                    # this one you may share
```
> [!warning] Create keys with a private umask
> Running `chmod 600` *after* creating the key leaves a short window where the private key may be readable. Set `umask 077` first (and keep `/etc/wireguard` at `0700`).

### Step 2: Server configuration (`/etc/wireguard/wg0.conf`, mode `0600`)
```ini
[Interface]
Address = 10.100.0.1/24
ListenPort = 51820
PrivateKey = <SERVER_PRIVATE_KEY>
# Optional: only if this host forwards/NATs traffic for its peers (see "Routing and NAT" below)
# PostUp   = ...
# PostDown = ...

[Peer]
# Engineer laptop or remote branch gateway
PublicKey = <CLIENT_PUBLIC_KEY>
AllowedIPs = 10.100.0.2/32, 192.168.50.0/24     # the peer's tunnel IP and any LAN behind it
```

### Step 2b: Client configuration (the other side needs a matching file)
```ini
[Interface]
Address = 10.100.0.2/24
PrivateKey = <CLIENT_PRIVATE_KEY>
# DNS = 10.100.0.1                               # optional: set DNS while the tunnel is up (wg-quick)

[Peer]
PublicKey = <SERVER_PUBLIC_KEY>
Endpoint = vpn.example.com:51820                 # public IP/name and UDP port of the server
AllowedIPs = 10.100.0.0/24                       # split tunnel: only VPN subnet; use 0.0.0.0/0, ::/0 for a full tunnel
PersistentKeepalive = 25                         # on the peer BEHIND NAT, so the NAT mapping stays open
```
> [!warning] Watch out
> - `PersistentKeepalive` belongs on the side that **sits behind NAT** (usually the client/laptop), because that side sends the keepalive packets to keep the NAT mapping alive.
> - A working tunnel needs a config on **both** ends.

### Step 3: Bring it up, enable at boot, open the firewall
```bash
sudo wg-quick up wg0                              # creates wg0, assigns the address, adds routes
sudo systemctl enable --now wg-quick@wg0          # start now and at every boot (uses /etc/wireguard/wg0.conf)
sudo wg show                                      # peers, endpoint, allowed IPs, latest handshake, transfer
ip -br a show wg0 ; ip route | grep wg0

# Firewall: allow UDP 51820 on the server
sudo firewall-cmd --permanent --add-port=51820/udp && sudo firewall-cmd --reload     # RHEL (firewalld)
sudo ufw allow 51820/udp                                                              # Ubuntu (ufw)
# Cloud: also open UDP 51820 in the security group / NSG / firewall
```
**Troubleshooting with `wg show`:**

| What you see | Meaning and next step |
| :--- | :--- |
| Peer listed but **no `latest handshake`** | UDP packets are not arriving or keys are wrong: check the endpoint, **UDP 51820** in firewall and security group, public keys on both sides (`tcpdump -nn -i any udp port 51820`) |
| Handshake OK, **transfer: received 0 B** | The peer's `AllowedIPs` or routes do not match the traffic you send |
| Handshake OK but ping fails | Missing route, host firewall on `wg0`, IP forwarding not enabled for LAN-to-LAN traffic, or MTU |
| Handshake older than ~2-3 minutes with traffic | Peer or path lost; with NAT, set `PersistentKeepalive` |
| Large downloads hang, small pings work | MTU too large for the underlay; lower `MTU` in `[Interface]` (Section 4) |

### Routing and NAT (when the server forwards traffic for peers)
```bash
echo 'net.ipv4.ip_forward = 1' | sudo tee /etc/sysctl.d/90-wg-forward.conf && sudo sysctl --system   # persistent forwarding
```
If peers reach the internet or the server's LAN through this host, add masquerade (NAT) with its **own** nftables table (so it can be removed cleanly):
```ini
PostUp   = nft add table ip wgnat; nft add chain ip wgnat post '{ type nat hook postrouting priority 100 ; }'; nft add rule ip wgnat post oifname "eth0" masquerade
PostDown = nft delete table ip wgnat
```
> [!warning] Watch out
> - `nft add rule ip nat postrouting ...` only works if table `nat` and chain `postrouting` **already exist**, and `nft delete rule ...` needs a rule **handle**. That's why the example creates a dedicated table in `PostUp` and deletes it as a whole in `PostDown`.
> - `sysctl -w` in `PostUp` is not persistent; `/etc/sysctl.d/` is the reliable place.
> - On firewalld systems, prefer `firewall-cmd --add-masquerade` (and a trusted zone for `wg0`) over raw nft rules, so the two tools do not fight.

### 2.5 Lab without a second machine: two WireGuard peers in namespaces
```bash
sudo ip netns add wg-a ; sudo ip netns add wg-b
sudo ip link add veth-a type veth peer name veth-b
sudo ip link set veth-a netns wg-a ; sudo ip link set veth-b netns wg-b
sudo ip -n wg-a addr add 192.0.2.1/24 dev veth-a ; sudo ip -n wg-a link set veth-a up ; sudo ip -n wg-a link set lo up
sudo ip -n wg-b addr add 192.0.2.2/24 dev veth-b ; sudo ip -n wg-b link set veth-b up ; sudo ip -n wg-b link set lo up
# Keys
A_PRIV=$(wg genkey); A_PUB=$(echo "$A_PRIV" | wg pubkey); B_PRIV=$(wg genkey); B_PUB=$(echo "$B_PRIV" | wg pubkey)
# wg0 on each side
sudo ip -n wg-a link add wg0 type wireguard ; sudo ip -n wg-b link add wg0 type wireguard
sudo ip netns exec wg-a wg set wg0 private-key <(echo "$A_PRIV") listen-port 51820 peer "$B_PUB" allowed-ips 10.100.0.2/32 endpoint 192.0.2.2:51820
sudo ip netns exec wg-b wg set wg0 private-key <(echo "$B_PRIV") listen-port 51820 peer "$A_PUB" allowed-ips 10.100.0.1/32 endpoint 192.0.2.1:51820
sudo ip -n wg-a addr add 10.100.0.1/24 dev wg0 ; sudo ip -n wg-a link set wg0 up
sudo ip -n wg-b addr add 10.100.0.2/24 dev wg0 ; sudo ip -n wg-b link set wg0 up
sudo ip netns exec wg-a ping -c 2 10.100.0.2         # travels encrypted inside UDP over veth-a/veth-b
sudo ip netns exec wg-a wg show                      # handshake and transfer counters
sudo ip netns del wg-a ; sudo ip netns del wg-b      # clean up
```
(Everything above uses documentation address space and exists only until you delete the namespaces.)

### Other ways to manage WireGuard
- **NetworkManager:** `nmcli connection import type wireguard file /etc/wireguard/wg0.conf` (handy on RHEL-family desktops/servers that use NetworkManager).
- **systemd-networkd / Netplan** (Ubuntu): `.netdev` and `.network` files or Netplan `tunnels:` entries.
- **Automation:** Ansible, cloud-init, or a mesh manager (Tailscale, NetBird, `wg-easy`, `Netmaker`) to avoid hand-copying keys.

### 2.6 Mesh VPNs in practice: Tailscale, Headscale and NetBird

Plain WireGuard is fast and simple, but **you** distribute keys, track endpoints and open UDP ports. A **mesh VPN** adds a **coordination server** (control plane) that hands out keys, tells peers how to reach each other, punches through NAT, and enforces access rules. Traffic still flows **directly between peers** over WireGuard (data plane); when a direct path is impossible it goes through an encrypted relay (Tailscale's DERP servers). This is how many teams now reach servers and home labs **without opening SSH to the internet** and often without a bastion (see [[SSH & Tunneling]], Section 4.2).

| Option | Control server | Good for |
| :--- | :--- | :--- |
| **Plain WireGuard** | None (you manage keys and endpoints) | Few fixed peers, site-to-site, full control |
| **Tailscale** | Hosted by Tailscale (free tier for personal use) | Fastest start, SSO login, ACLs, Tailscale SSH, subnet routers, exit nodes |
| **Headscale** | Self-hosted open-source implementation of Tailscale's control server; uses the normal Tailscale clients | Tailscale's model without a third-party control plane |
| **NetBird** | Hosted or self-hosted (open source) | Self-hosted mesh with a web UI, SSO and access policies |
| **ZeroTier** | Hosted or self-hosted controller | Layer-2-style virtual networks |

**Tailscale on a RHEL 10 or Ubuntu server:**
```bash
curl -fsSL https://tailscale.com/install.sh | sh        # official script: adds the package repo for your distro and installs
# (or add the repo yourself from pkgs.tailscale.com and use dnf/apt, which is better for config management)
sudo systemctl enable --now tailscaled

sudo tailscale up                                        # interactive: prints a login URL (a person's SSO account)
# Servers: join non-interactively with an auth key created in the admin console, as a TAGGED device
sudo tailscale up --auth-key=tskey-auth-XXXX --advertise-tags=tag:server

tailscale status                 # peers, their 100.x.y.z addresses, direct or relayed
tailscale ip -4                  # this node's tailnet address
tailscale ping web1              # path check: direct, or via DERP relay
tailscale netcheck               # NAT type, UDP reachability, nearest relays
ssh admin@web1                   # MagicDNS names work once enabled (web1.<tailnet>.ts.net)
```

**Reach a whole private subnet through one node (subnet router)**, e.g. cloud hosts that cannot run the agent:
```bash
# On the router node: allow forwarding, then advertise the route
printf 'net.ipv4.ip_forward = 1\nnet.ipv6.conf.all.forwarding = 1\n' | sudo tee /etc/sysctl.d/99-tailscale.conf
sudo sysctl -p /etc/sysctl.d/99-tailscale.conf
sudo tailscale set --advertise-routes=10.0.20.0/24
# Approve the route in the admin console. Linux clients must opt in:
sudo tailscale set --accept-routes
```
An **exit node** (`--advertise-exit-node` on the server, `tailscale set --exit-node=NAME` on a client) sends all of a client's internet traffic through that server, like a classic full-tunnel VPN.

**Access rules live in one policy file** (HuJSON, edited in the admin console or kept in Git and applied by CI). Deny by default, then allow by group and tag:
```json
{
  "groups":    { "group:admins": ["alice@example.com", "bob@example.com"] },
  "tagOwners": { "tag:server": ["group:admins"] },
  "acls": [
    { "action": "accept", "src": ["group:admins"], "dst": ["tag:server:22,443"] }
  ],
  "ssh": [
    { "action": "check", "src": ["group:admins"], "dst": ["tag:server"], "users": ["autogroup:nonroot", "root"] }
  ]
}
```
The `ssh` block is **Tailscale SSH** (`sudo tailscale set --ssh` on the server): the agent authenticates the SSH session by tailnet identity and policy, so there are no `authorized_keys` to distribute; `check` asks the person to re-authenticate with SSO periodically.

**Close the public SSH port once the mesh works** (RHEL, firewalld). Do this from a console or over the tailnet, and test a new session before removing the old rule:
```bash
sudo firewall-cmd --permanent --new-zone=tailnet
sudo firewall-cmd --permanent --zone=tailnet --add-interface=tailscale0
sudo firewall-cmd --permanent --zone=tailnet --add-service=ssh
sudo firewall-cmd --reload
ssh admin@web1                                           # over the tailnet: must work
sudo firewall-cmd --permanent --zone=public --remove-service=ssh && sudo firewall-cmd --reload
```
Also remove port 22 from the cloud security group. Tailscale needs only **outbound** UDP (41641 preferred) and HTTPS; no inbound port.

**Self-hosted alternatives use the same ideas:**
```bash
# Headscale: point the normal Tailscale client at your own control server
sudo tailscale up --login-server https://headscale.example.com --auth-key <pre-auth key from the headscale CLI>
# NetBird: join with a setup key (add --management-url for a self-hosted server)
sudo netbird up --setup-key <KEY>
netbird status
```

> [!warning] Operating a mesh VPN safely
> - **Tag servers** and join them with auth keys; untagged devices belong to the person who logged in and stop working when that person leaves. Device keys of people's devices **expire** (re-login); tagged devices do not by default.
> - **Default deny**: write ACLs from the start; a fresh tailnet allows everything between devices.
> - **Trust**: the coordination server sees metadata (who is connected, endpoints), not your traffic. Tailscale's *Tailnet Lock* or a self-hosted Headscale/NetBird removes the need to trust the vendor to hand out keys.
> - **Overlapping ranges**: advertised subnets must not clash with local networks (`10.0.0.0/24` at home and in the cloud).

> [!note] Not run in this sandbox
> Tailscale, Headscale and NetBird need their coordination servers, which this sandbox cannot reach, so these commands follow the official documentation but were not executed here. The firewalld commands are standard (see [[Firewall]]). Try the section on two VMs or a VM plus your laptop.

---

## 3. IPsec in Practice (Site-to-Site with Libreswan / strongSwan)

IPsec has two phases: **IKE** (UDP **500**, and UDP **4500** for NAT traversal) authenticates the peers and negotiates keys; **ESP** (IP protocol 50, or UDP 4500 when NAT-T is used) carries the encrypted traffic. A site-to-site tunnel joins two **subnets** through two gateways.
```bash
# RHEL (Libreswan)
sudo dnf install -y libreswan && sudo systemctl enable --now ipsec
sudo ipsec status ; sudo ipsec trafficstatus          # is the tunnel up? bytes passing?
sudo journalctl -u ipsec -n 50
# Ubuntu (strongSwan)
sudo apt install -y strongswan && sudo systemctl enable --now strongswan-starter    # service name varies by release
sudo ipsec statusall
```
**Troubleshooting:** both ends must agree on **IKE version, proposals (encryption/hash/DH), pre-shared key or certificates, and the subnets (traffic selectors)**. Open **UDP 500/4500** and allow **ESP**; with NAT use NAT-T. Cloud VPN gateways publish their own required settings and often provide a ready-made config for Libreswan/strongSwan.

---

## 4. Linux Network Namespaces (`ip netns`), `veth` Pairs, Bridges & `VXLAN` Overlays

Every container in [[Containers|Docker]] and [[Podman]] and every Pod in [[Kubernetes Basics|Kubernetes]] is an isolated **network namespace** with its own interfaces, routing table, firewall rules and loopback. It is wired to the host by a **`veth` pair** (a virtual Ethernet cable with two ends), usually plugged into a **Linux bridge** (a virtual switch).

```
  ┌─────────────────────────────────┐      ┌──────────────────────────────────┐
  │  Container / Pod netns (app)    │      │  Host root network namespace     │
  │                                 │      │                                  │
  │   eth0 (10.244.1.15/24) ◄───────┼──────┼──► veth8a91b ──► [ cni0 bridge ] │
  │   default via 10.244.1.1        │ veth │                     │            │
  └─────────────────────────────────┘ pair └─────────────────────┼────────────┘
                                                                 ▼
                                                      [ vxlan.1 / wg0 tunnel ]
                                                                 │
                                                                 ▼
                                                       Physical NIC (eth0)
```

### Hands-On Network Namespace Lab
```bash
# 1. Create an isolated network namespace and a veth cable connecting it to the host:
sudo ip netns add ns-demo
sudo ip link add veth-host type veth peer name veth-ns
sudo ip link set veth-ns netns ns-demo

# 2. Assign IPs and bring interfaces UP on both ends (172.30.0.0/24 is a private lab range):
sudo ip addr add 172.30.0.1/24 dev veth-host && sudo ip link set veth-host up
sudo ip netns exec ns-demo ip link set lo up
sudo ip netns exec ns-demo ip addr add 172.30.0.2/24 dev veth-ns
sudo ip netns exec ns-demo ip link set veth-ns up

# 3. Test across the virtual wire, look inside the namespace, clean up:
ping -c 2 172.30.0.2
sudo ip netns exec ns-demo ip -br a ; sudo ip netns exec ns-demo ip route
sudo ip netns exec ns-demo ss -tlnp          # sockets inside the namespace
sudo ip netns delete ns-demo                 # deleting the namespace also removes the veth pair
```
**Give the namespace internet access (what Docker does):** put the host end of the veth in a bridge, add a default route inside the namespace (`ip netns exec ns-demo ip route add default via 172.30.0.1`), enable forwarding (`net.ipv4.ip_forward=1`) and masquerade traffic leaving the host. Docker/Podman automate exactly this with `docker0`/`cni-podman0` or `podman1` and NAT rules.

### Looking at real containers
```bash
lsns -t net                                            # all network namespaces and the processes in them
sudo ip netns list                                     # only namespaces created with 'ip netns' (named under /run/netns)
PID=$(podman inspect -f '{{.State.Pid}}' web1)         # (docker inspect -f '{{.State.Pid}}' web1)
sudo nsenter -t "$PID" -n ip -br a                     # run host tools INSIDE the container's network namespace
sudo nsenter -t "$PID" -n tcpdump -nn -i any           # capture inside the namespace
ip -d link show type veth ; bridge link ; bridge fdb show      # veth pairs, bridge ports, MAC table
```
Docker/Podman hide their namespaces from `ip netns list` (they are not under `/run/netns`); use `lsns -t net` or `nsenter -t PID -n`.

### Overlay Encapsulation & the MTU Overhead Trap (`VXLAN` / `WireGuard` / `Geneve`)
- **`VXLAN` (UDP port `4789`):** wraps Layer-2 Ethernet frames inside UDP packets (about **50 bytes** of outer headers), so pods or VMs on different hosts and subnets behave as if on one flat LAN. Identified by a **VNI** (VXLAN Network Identifier). VXLAN itself is **not encrypted**.
- **`Geneve`** (UDP 6081) is the more flexible successor used by OVN/Open vSwitch and some cloud networks.
- **`WireGuard`** adds **60 bytes** over an IPv4 underlay and **80 bytes** over IPv6. The default tunnel MTU of **1420** is chosen for the IPv6 case; with an IPv4-only underlay and a 1500-byte NIC, **1440** would fit.
- **The fragmentation / PMTU blackhole:** if the physical MTU is **1500**, the inner payload of VXLAN is only **1450**, of WireGuard **1420**. If an intermediate device drops ICMP "fragmentation needed", small packets (ping, DNS) succeed while large ones (TLS, downloads, `scp`) hang. Set the overlay interface **MTU** accordingly (`ip link set dev vxlan0 mtu 1450`, or `MTU = 1420` in `wg0.conf`) or enable MSS clamping. Test with `ping -M do -s 1392` over a 1420-MTU tunnel (1420 - 28 = 1392) and troubleshoot with [[Network Troubleshooting]].

### Minimal point-to-point VXLAN (two hosts or two VMs)
```bash
# Host A (192.0.2.11)                                              # Host B (192.0.2.12): swap the addresses
sudo ip link add vxlan100 type vxlan id 100 dstport 4789 local 192.0.2.11 remote 192.0.2.12 dev eth0
sudo ip addr add 10.77.0.1/24 dev vxlan100                         # use 10.77.0.2/24 on Host B
sudo ip link set vxlan100 mtu 1450 up
ip -d link show vxlan100 ; ping -c 2 10.77.0.2
sudo tcpdump -nn -i eth0 udp port 4789                             # see the outer UDP packets (inner frame inside)
```
Allow **UDP 4789** between the hosts in firewalls and cloud security groups. Kubernetes CNIs (Flannel `vxlan.1`, Calico VXLAN mode, Cilium) create and manage these devices for you and program the forwarding tables automatically.

---

## 5. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| WireGuard | Kernel module present on current releases; tools may come from EPEL; **check support status** | In kernel; `apt install wireguard` |
| Supported IPsec stack | **Libreswan** (`ipsec` service) | **strongSwan** (also Libreswan available) |
| VPN via NetworkManager | `nmcli connection import type wireguard ...`, IPsec via NM plugins | Netplan `tunnels`, NetworkManager plugins on desktops |
| Firewall | `firewalld` (`--add-port=51820/udp`, `--add-masquerade`) | `ufw allow 51820/udp`; NAT via `/etc/ufw/before.rules` or nft |
| Containers | **Podman** (rootless networking with `pasta`/`slirp4netns`, `netavark` bridges), SELinux contexts | Docker or Podman; AppArmor |
| Namespace tools | `ip netns`, `nsenter`, `lsns` (util-linux) | same |
| Overlay in K8s | CNI chosen per distribution (OpenShift: OVN-Kubernetes, Geneve) | Calico/Cilium/Flannel common (VXLAN, WireGuard options) |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **"VPN is up but nothing works":** missing routes, `AllowedIPs` mismatch, forwarding off, a firewall on `wg0`, or overlapping subnets (home LAN `192.168.1.0/24` vs the office `192.168.1.0/24`). Plan address space (no overlaps) early.
2. **Overlapping CIDRs** between VPC, on-prem, VPN pool and Kubernetes pod/service ranges. Document and reserve ranges (IPAM).
3. **MTU and fragmentation** (Section 4): the number-one overlay/VPN problem.
4. **Split vs full tunnel:** `AllowedIPs = 0.0.0.0/0` routes **all** traffic (and may lock out SSH if your SSH path then goes through the tunnel); test with a console available and keep a route to your management network.
5. **DNS over VPN:** laptops use the wrong resolver, internal names do not resolve, or leak outside. Set `DNS=`/split DNS on the client.
6. **NAT and idle timeouts** break tunnels silently: `PersistentKeepalive = 25` on the NAT'd peer, and check cloud NAT timeouts.
7. **Key management:** private keys in Git or chat logs. Treat them as secrets; rotate when people leave; use a mesh/ACL product for large fleets.
8. **IPsec mismatches** (proposal, lifetime, selectors, PSK) produce vague errors; compare both ends' logs line by line.
9. **Hidden namespaces:** `ip netns list` shows nothing for Docker/Podman containers. Use `lsns -t net` and `nsenter`.
10. **Kernel versions/modules** in minimal or older kernels (no `wireguard`, no `vxlan`); check `modprobe` and `uname -r`.
11. **Overlay performance:** encapsulation costs CPU and MTU; checksum/GRO offloads and NIC support (`vxlan` offload) matter on busy nodes.
12. **Security:** VXLAN and plain GRE are **unencrypted**; use WireGuard/IPsec or CNI encryption for pod traffic crossing untrusted networks; restrict UDP 4789 to node addresses.
13. **Cloud-native alternatives:** managed VPN gateways, Transit Gateway, VPC peering, PrivateLink and zero-trust access (Tailscale, Cloudflare Tunnel, Teleport) often replace hand-built VPNs.
14. **SSH tunnels** (`ssh -L/-R/-D`) are a quick ad-hoc "VPN" for a single port ([[SSH & Tunneling]]); they are not a replacement for a routed VPN.

---

## 7. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `pptp`/`l2tp` VPNs, old `openvpn` configs with weak ciphers | WireGuard or IPsec IKEv2 with modern algorithms | PPTP is broken; older settings are weak |
| Hand-copied WireGuard keys | Mesh/ACL products (Tailscale, NetBird), config management, short-lived credentials | Scale and revocation |
| One big flat network + VPN to everything | Zero-trust access, per-service ACLs, segmentation | Limits blast radius |
| `brctl`, `vconfig`, `ifconfig` | `ip link`, `bridge`, `ip -d link` | Maintained tools |
| `iptables` NAT hooks in `PostUp` | `nftables` or `firewalld` with proper tables | Cleaner, atomic |
| Docker `--link` and default bridge only | User-defined networks, Podman `netavark`, Kubernetes services/CNI | DNS names, isolation |
| Flannel host-gw/VXLAN without encryption | Cilium/Calico with **WireGuard** encryption where required | Pod traffic confidentiality |
| Static routes everywhere for site-to-site | BGP (FRR, cloud routers) | Dynamic, scalable |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Sharing the **private** key instead of the public key, or committing it to a repository.
> 2. Setting `AllowedIPs = 0.0.0.0/0` on a server peer by accident (it steals all routing).
> 3. Forgetting to open **UDP 51820** (or 500/4500, 4789) in both host and cloud firewalls.
> 4. Forgetting IP forwarding (`net.ipv4.ip_forward`) on the gateway, or using non-persistent `sysctl -w`.
> 5. Not matching `AllowedIPs` and routes: "handshake works, no traffic".
> 6. Ignoring MTU, then debugging "random hangs" for days.
> 7. Overlapping subnets on the two sides of a VPN.
> 8. Putting `PersistentKeepalive` on the wrong side (or not at all) behind NAT.
> 9. Cleaning up namespaces by deleting only one veth end, or leaving lab devices on a shared host.
> 10. Assuming overlays (VXLAN) are encrypted.
> 11. Editing `wg0.conf` while the interface is up and expecting live changes (`wg syncconf wg0 <(wg-quick strip wg0)` applies them without dropping the tunnel).

---

## 9. Hands-On Certification Checklist

- [ ] Generate a WireGuard key pair safely (`umask 077`; `wg genkey | tee ... | wg pubkey`) and inspect `sudo wg show` (or `ip -d link show type wireguard`)
- [ ] Build the two-namespace WireGuard lab (Section 2.5) and show the handshake and transfer counters
- [ ] Configure a server and client pair, open UDP 51820 (`firewall-cmd`/`ufw`), enable `wg-quick@wg0`, reboot, and verify the tunnel returns
- [ ] Enable persistent IP forwarding and a NAT rule for a peer to reach the internet through the server; then remove it cleanly
- [ ] Build the `ip netns` + `veth` lab above, inspect `sudo ip netns exec ns-demo ip route`, and clean up the namespace
- [ ] Run `lsns -t net` and `ip -d link show` on a Docker/Podman or Kubernetes host and identify `bridge`, `veth`, and `vxlan` devices
- [ ] Use `nsenter -t PID -n ip a` to look inside a running container
- [ ] Create a VXLAN between two VMs, observe UDP 4789 with `tcpdump`, then provoke and fix an MTU problem with `ping -M do -s`
- [ ] Describe in a few sentences when you would choose WireGuard, IPsec or OpenVPN
- [ ] Join two machines to a tailnet (Tailscale free tier or your own Headscale), SSH between them by MagicDNS name, then close public SSH with firewalld and prove access still works over `tailscale0`
- [ ] Write a policy that lets only `group:admins` reach `tag:server` on port 22, and test that another user is refused
- [ ] Turn one node into a subnet router for a private network and reach a host behind it from another device

---

## 10. Self-Check Questions

> [!question]- 1. What does `AllowedIPs` do in WireGuard?
> It is the peer's routing table (where to send packets) and an ACL (which inner source addresses are accepted from that peer).

> [!question]- 2. Which WireGuard side needs `PersistentKeepalive`, and why?
> The peer behind NAT, to keep the NAT mapping open so the other side can reach it.

> [!question]- 3. What does a WireGuard peer without a `latest handshake` usually mean?
> UDP packets are not getting through or the keys/endpoint are wrong. Check firewall/security group for UDP 51820 and the public keys.

> [!question]- 4. Which VPN would you use to connect to an AWS Site-to-Site VPN?
> IPsec (IKEv2), e.g. Libreswan or strongSwan.

> [!question]- 5. What is a network namespace and what connects it to the host?
> An isolated network stack (interfaces, routes, firewall rules); a `veth` pair connects it to the host, often via a bridge.

> [!question]- 6. Why does `ip netns list` not show Docker containers?
> Docker/Podman do not create named namespaces under `/run/netns`; use `lsns -t net` or `nsenter -t PID -n`.

> [!question]- 7. What is the MTU for VXLAN and WireGuard overlays on a 1500-byte network?
> About 1450 for VXLAN (50 bytes overhead) and 1420 (default) for WireGuard (60-80 bytes overhead).

> [!question]- 8. Small pings work but big transfers hang over a tunnel. What do you suspect and test?
> MTU/PMTUD blackhole; test with `ping -M do -s` sizes and fix tunnel MTU or MSS clamping.

> [!question]- 9. Is VXLAN encrypted?
> No. It only encapsulates; add WireGuard/IPsec or CNI encryption for confidentiality.

> [!question]- 10. Why must you set `net.ipv4.ip_forward=1` on a VPN gateway?
> Otherwise the kernel will not route packets between the tunnel and other interfaces.


> [!question]- 11. In a mesh VPN such as Tailscale, what does the coordination server do, and where does your traffic actually flow?
> It distributes keys, peer addresses and access policy, and helps with NAT traversal (control plane). Traffic flows directly between peers over WireGuard (data plane), or through an encrypted relay (DERP) when no direct path exists.

> [!question]- 12. Why should servers join a tailnet with a tagged auth key rather than a person's login?
> A tagged device belongs to the organisation, not to the person who logged in, so it keeps working when that person leaves; ACLs can target the tag; and its key does not expire like a person's device key.

> [!question]- 13. What is a subnet router, and what must be configured on the router host for it to work?
> A tailnet node that advertises a private subnet so other devices can reach hosts without the agent. The host needs IP forwarding enabled (`net.ipv4.ip_forward = 1`), the route advertised (`tailscale set --advertise-routes=CIDR`) and approved, and Linux clients must use `--accept-routes`.
---

## 11. Advanced (Read After You're Comfortable With Sections 1-10)

> [!info] This section is optional for now
> Policy routing, mesh designs, CNIs and observability.

### A1. WireGuard operations
```bash
sudo wg syncconf wg0 <(sudo wg-quick strip wg0)       # apply config changes without bouncing the tunnel
sudo wg set wg0 peer <PUBKEY> remove                   # remove a peer live
sudo wg show wg0 latest-handshakes ; sudo wg show wg0 transfer
sudo wg genpsk                                         # optional pre-shared key (extra post-quantum-resistance layer): PresharedKey in [Peer]
```
Use `Table = off` and your own routes (or `FwMark`/policy routing) for advanced designs; `Endpoint` roaming works automatically for the peer that moves.

### A2. Hub-and-spoke vs full mesh
Hub-and-spoke: all clients peer with a server (simple, hub is a bottleneck and a single point of failure). Full mesh: every node peers with every node (O(n²) peers: generate configs automatically or use Tailscale/NetBird/Netmaker). Kubernetes CNIs build this mesh for node-to-node WireGuard encryption.

### A3. Container and Kubernetes networking details
- **Docker/Podman bridge:** `docker0` / Podman `netavark` bridges; `ip -d link show type bridge`; NAT via nftables/iptables; published ports use DNAT rules.
- **Rootless Podman** uses user-space networking (`pasta`, `slirp4netns`) instead of a bridge: lower performance, no real container IP on the host.
- **Kubernetes CNI:** Flannel (VXLAN/host-gw), Calico (BGP, VXLAN, IPIP, eBPF), Cilium (eBPF, optional WireGuard encryption, Geneve/VXLAN). Check which with `kubectl -n kube-system get pods` and the node's `ip -d link`. See [[16 - Containerization]].
- **Service meshes and mTLS** encrypt at the application layer instead of the network layer.

### A4. Policy routing with fwmark (full-tunnel without locking yourself out)
```bash
# Route only traffic from a specific user/app through the tunnel; leave SSH and management alone
sudo ip rule add fwmark 0x1 table 100
sudo ip route add default dev wg0 table 100
sudo nft add rule inet filter output meta skuid 1001 meta mark set 0x1      # requires an existing 'inet filter' table
```

### A5. Observability and security
Monitor handshakes (`wg show` exporter / `prometheus-wireguard-exporter`), IPsec SA status, interface errors and MTU drops. Restrict UDP 51820/500/4500/4789 to known sources, log denied packets, rotate keys, and put the tunnel interface in its own firewalld zone / nft chain.

### A6. Other tunnels you will meet
GRE/IPIP (simple unencrypted tunnels, often with IPsec), **MACsec** (Layer-2 encryption), **SSH tunnels**, **OpenVPN** (TUN/TAP), **L2TP/IPsec** (legacy clients), **Open vSwitch** (programmable switch used by OVN/OpenStack/OpenShift), **BGP/EVPN** for large VXLAN fabrics.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Make WireGuard keys | `umask 077; wg genkey \| tee priv \| wg pubkey > pub` |
| Bring up / enable | `wg-quick up wg0` · `systemctl enable --now wg-quick@wg0` |
| Status | `sudo wg show` · `ip -d link show type wireguard` |
| Open firewall | `firewall-cmd --permanent --add-port=51820/udp` · `ufw allow 51820/udp` |
| Persistent forwarding | `/etc/sysctl.d/90-forward.conf`: `net.ipv4.ip_forward = 1` |
| New namespace | `ip netns add NAME` · `ip netns exec NAME CMD` · `ip netns del NAME` |
| veth pair | `ip link add A type veth peer name B` · `ip link set B netns NAME` |
| List net namespaces | `lsns -t net` · `ip netns list` |
| Enter a container's network | `nsenter -t PID -n ip a` |
| VXLAN device | `ip link add vxlan100 type vxlan id 100 dstport 4789 remote IP dev eth0` |
| Show overlay/bridge devices | `ip -d link show` · `bridge link` |
| Test path MTU | `ping -c3 -M do -s 1392 PEER` (tunnel MTU 1420) |
| IPsec status | `ipsec status` · `ipsec trafficstatus` / `ipsec statusall` |
| Ports to open | WireGuard UDP 51820 · IPsec UDP 500/4500 + ESP · VXLAN UDP 4789 · Geneve UDP 6081 |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]], [[16 - Containerization]]
