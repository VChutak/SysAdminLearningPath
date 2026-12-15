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
