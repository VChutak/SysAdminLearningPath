---
title: "13 - Networking"
parent: "[[Linux Roadmap]]"
order: 13
status: core-concept
aliases:
  - "Networking"
  - "Networking Tools"
tags: [linux, networking, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Configure addresses, routes, DNS and firewalls, and test connectivity layer by layer with ip, ss, dig and curl."
---

# 13 - Networking

**Master Index:** [[Linux Roadmap]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!abstract] Spine node
> How a Linux host gets on the network and stays reachable: addresses and routes, name resolution, time, remote access, and the services that sit on top. The sub-nodes are listed below; this page gives the map and the RHCSA tasks.

## Where each topic lives

| Question | Note |
| :--- | :--- |
| How are layers, ports and protocols related? | [[TCP-IP Stack]], [[Ethernet & ARP-RARP]], [[Subnetting]], [[IPv6 Basics]] |
| How do I set a persistent IP, gateway, route, bond or VLAN? | [[Network Configuration]], [[IP Routing]] |
| Where does an address come from automatically? | [[DHCP]], [[IPv6 Basics]] (SLAAC) |
| Why does a name not resolve? | [[DNS & Name Resolution]] |
| Is the clock right, and what is this host called? | [[Time, Hostname & Locale]] |
| How do I log in and copy files securely? | [[SSH & Tunneling]], [[HTTP Clients & File Transfers]] |
| What is allowed in and out? | [[Firewall & Packet Filtering]], [[Firewall]] |
| Tunnels, overlays, web front ends | [[VPN & Overlay Networking]], [[Web Servers & Reverse Proxy]] |

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[TCP/IP Stack]]: Map the **OSI** and **TCP/IP** models and place real protocols and tools on each layer
1. [[Subnetting]]: Explain the **network/host split** that a mask or CIDR prefix describes
1. [[Ethernet & ARP/RARP]]: Tell **IP addresses** from **MAC addresses** and explain why each exists
1. [[DHCP]]: Explain the **DORA** exchange and why the client broadcasts from `0.0.0.0`
1. [[IP Routing]]: Read the routing table and explain **connected**, **static** and **default** routes
1. [[DNS & Name Resolution]]: | Exam | What's tested |
1. [[SSH & Tunneling]]: Create and deploy **Ed25519 keys**, and fix the **permission and SELinux problems** that silently break key login
1. [[Network Configuration]]: Tell **runtime** changes (`ip`) from **persistent** configuration (`nmcli`, Netplan, networkd files)
1. [[VPN & Overlay Networking]]: Explain what a **VPN** and an **overlay** are, and pick between **WireGuard, IPsec and OpenVPN**
1. [[Time, Hostname & Locale]]: Check and set the time, time zone, and whether the hardware clock uses UTC or local time, with **`timedatectl`**
1. [[Web Servers & Reverse Proxy]]: Explain the difference between a **web server** and a **reverse proxy**, and what TLS termination is
1. [[IPv6 Basics]]: Read and **compress** IPv6 addresses and recognise the special ranges (`::1`, `fe80::/10`, `fc00::/7`, `2000::/3`)
1. [[Firewall & Packet Filtering]]: Open services and ports in firewalld with `--permanent` + `--reload`, and explain runtime vs permanent
1. [[HTTP Clients & File Transfers]]: Debug a failing HTTPS request with `curl -v` and say whether DNS, TCP, TLS or HTTP failed

## Runtime versus persistent

`ip addr`, `ip route` and `resolvectl dns` change the running kernel only and are gone after a reboot. Persistent settings live in a NetworkManager profile (`nmcli`, RHEL and Fedora), Netplan YAML (Ubuntu server) or `systemd-networkd` files. Exams and production both judge the state after a reboot.

> [!example] RHCSA (RHEL 10) networking tasks, in exam form
> ```bash
> # Static IPv4 + IPv6, gateway, DNS, search domain on an existing profile
> nmcli con mod ens192 ipv4.method manual ipv4.addresses 192.168.1.20/24 \
>   ipv4.gateway 192.168.1.1 ipv4.dns 192.168.1.1 ipv4.dns-search lab.example.com \
>   ipv6.method manual ipv6.addresses 2001:db8:1::20/64 ipv6.gateway 2001:db8:1::1
> nmcli con up ens192
> # Hostname and local name resolution
> hostnamectl set-hostname server1.lab.example.com
> echo "192.168.1.30 server2.lab.example.com server2" >> /etc/hosts
> getent hosts server2
> # Time service client
> echo "server classroom.example.com iburst" >> /etc/chrony.conf
> systemctl enable --now chronyd; systemctl restart chronyd; chronyc sources
> # A network service that starts at boot and is reachable
> systemctl enable --now httpd; firewall-cmd --permanent --add-service=http; firewall-cmd --reload
> # Key-based SSH
> ssh-keygen -t ed25519; ssh-copy-id user@server2
> ```
> Check everything after a reboot: `ip -br a`, `ip r`, `ip -6 r`, `cat /etc/resolv.conf`, `hostnamectl`, `chronyc sources`, `systemctl is-enabled httpd`.

## Capstone task

> [!example] Scenario
> A new server needs a static address, a second DNS server and a hostname, and the change must survive a reboot. Then a web port must be reachable from the network.

Use a test VM with a console you can reach if the network breaks.

- [ ] Record the current state: `ip -br addr`, `ip route`, `resolvectl status` or `/etc/resolv.conf`, `hostnamectl`
- [ ] **RHEL:** set a static IPv4 address, gateway and two DNS servers with `nmcli con mod`, then `nmcli con up`. **Ubuntu:** do the same in a Netplan file and run `netplan try`
- [ ] Set the hostname with `hostnamectl set-hostname` and add it to `/etc/hosts`
- [ ] Add a second IPv4 address to the same interface, persistently
- [ ] Start a test web server (`python3 -m http.server 8080`) and open port 8080/tcp in firewalld or ufw, permanently
- [ ] From another host, check the port with `curl` and `ss -tlnp`; then reboot and check everything again

Done when the address, DNS, hostname and open port are all still correct after a reboot. If the network does not come back, follow [[Restore Networking After a Reboot]].
