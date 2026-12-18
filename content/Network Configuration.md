---
title: "Network Configuration"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
aliases:
  - "Network Configuration (iproute2, nmcli, Netplan, systemd-networkd, Bonding & VLANs)"
tags: [devops, linux, rhcsa, linux-plus, networking, nmcli, netplan, iproute2, vlan, bonding, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Network Configuration (`iproute2`, `nmcli`, `Netplan`, `systemd-networkd`, Bonding & VLANs)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production SRE)
> Persistent network configuration (static IPv4/IPv6 addresses, default gateways, DNS servers, hostnames, and secondary IP addresses) is a **core RHCSA (EX200) objective** and a daily DevOps skill. In modern Linux, legacy `net-tools` (`ifconfig`, `route`, `arp`) is obsolete and replaced by **`iproute2` (`ip`)** for live kernel inspection, and by **`NetworkManager` (`nmcli`)** (RHEL 8/9/10) or **`Netplan` / `systemd-networkd`** (Ubuntu/Debian) for persistence.

> [!abstract] What you will be able to do after this note
> - Tell **runtime** changes (`ip`) from **persistent** configuration (`nmcli`, Netplan, networkd files)
> - Configure a **static IP, gateway, DNS, search domain, secondary address, static route and hostname** on RHEL and on Ubuntu
> - Apply changes **without locking yourself out of an SSH session**
> - Build a **bond** (link aggregation) and an **802.1Q VLAN**
> - Find and read the files each tool generates, and avoid the classic conflicts (cloud-init, two tools fighting over one NIC)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Configure IPv4 and IPv6 addresses**, **configure hostname resolution**, **configure network services to start automatically**. Expect `nmcli` and `hostnamectl` tasks that must **survive a reboot** |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: Configure and troubleshoot networking: `ip`, `nmcli`, `netplan`, `hostnamectl`, routes, bonding, VLANs, `/etc/hosts`, `/etc/resolv.conf` |
> | **LPIC-1 (v5.0)** | **109.2** Persistent network configuration. Topics: `ip`, `nmcli`, `hostnamectl`, `/etc/hosts`, `/etc/network/interfaces` (Debian), NetworkManager |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution; Networking: Configure bridge and bonding devices; Networking: Configure static routing |

> [!warning] Exam tip
> The exam checks the **result after a reboot**, not what you typed. Always finish with `nmcli connection up NAME` (or `netplan apply`), then verify with `ip -br a`, `ip r`, `nmcli -g ipv4.method,ipv4.addresses connection show NAME` and, if you have time, a reboot.

---

## 0. Set Up a Practice Area

- **Best:** a VM (KVM/VirtualBox/cloud) with a **second NIC**, so you can experiment on `eth1` while SSH stays on `eth0`. A mistake on your only NIC means you need console access.
- **No console access?** Use a **dummy interface** (needs no hardware) for runtime experiments:
```bash
sudo ip link add dummy0 type dummy && sudo ip link set dummy0 up
sudo ip addr add 192.0.2.10/24 dev dummy0                 # 192.0.2.0/24 is a documentation range: safe for labs
ip -br addr show dummy0
sudo ip link del dummy0                                   # clean up
```
- **Before you change anything**, record the current state and who manages the NIC:
```bash
ip -br a ; ip r ; cat /etc/resolv.conf
nmcli device status 2>/dev/null          # RHEL: which profile controls which device?
networkctl 2>/dev/null                   # Ubuntu server: is systemd-networkd in charge?
ls /etc/netplan/ 2>/dev/null
```
Use documentation ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) or private ranges in labs and in notes you share.

---

## 1. Modern Live Kernel Networking: `iproute2` (`ip`)

> [!model] Mental model: ip changes the kernel now; a config tool makes it survive reboots
> The kernel holds the live network state: addresses, routes, links. `ip` edits that state directly, and every change is gone at the next reboot or when the network service reapplies its config. Persistent settings live in a **configuration tool**: NetworkManager (`nmcli`) on RHEL, Netplan on Ubuntu, which renders to systemd-networkd on servers. Use one tool per interface; two tools fighting over the same NIC is a classic outage.

```layers
title: Who owns network settings
what you edit | nmcli (RHEL) or /etc/netplan/*.yaml (Ubuntu)
the daemon that applies it | NetworkManager, or systemd-networkd behind Netplan
kernel state | addresses, routes, links: what ip shows and changes for now
```

Every modern Linux distribution talks to the kernel's Netlink networking stack through the **`ip`** suite (`ip link`, `ip addr`, `ip route`, `ip neigh`). **Everything here is runtime only: lost at reboot** (and sometimes lost when the network manager re-applies its profile).

### Layer 2: Network Interfaces & MAC Addresses (`ip link`)
```bash
# 1. List all NICs, operational state (UP/DOWN), MTU, MAC address & driver flags:
ip -br link show          # '-br' = compact brief table (invaluable on multi-NIC cloud/K8s hosts!)
ip -d link show eth0      # '-d' = detailed driver, VLAN ID, bridge, VXLAN, or bond slave metadata

# 2. Bring an interface UP or DOWN immediately (runtime only):
sudo ip link set dev eth0 up
sudo ip link set dev eth0 down          # NEVER on the NIC your SSH session uses

# 3. Change MTU (e.g., 9000-byte Jumbo Frames on internal VPC/storage networks):
sudo ip link set dev eth0 mtu 9000      # every device on the path (switch ports included) must support it
```

### Layer 3: IPv4 / IPv6 Addresses (`ip addr`)
```bash
# 1. Compact overview of every interface's UP/DOWN state and assigned IPv4/IPv6 CIDR addresses:
ip -br -c addr show       # '-c' color-codes UP (green), DOWN (red), and IP addresses
ip -4 -br a ; ip -6 -br a # only IPv4 / only IPv6

# 2. Add or remove a secondary IPv4 address temporarily in RAM:
sudo ip addr add 10.20.30.55/24 dev eth0
sudo ip addr del 10.20.30.55/24 dev eth0
```

### Layer 3: Kernel Routing Table & Policy Verification (`ip route`)
```bash
# 1. Display the routing table (default gateway, subnets, metrics, source IPs):
ip -c route show
# Example output:
# default via 10.0.1.1 dev eth0 proto dhcp src 10.0.1.42 metric 100
# 10.0.1.0/24 dev eth0 proto kernel scope link src 10.0.1.42 metric 100

# 2. Ask the kernel for its EXACT routing decision for a destination (chosen NIC, gateway, source IP):
ip route get 8.8.8.8
ip route get 10.244.2.15

# 3. Add or delete a static route temporarily in RAM:
sudo ip route add 192.168.50.0/24 via 10.0.1.254 dev eth0
sudo ip route del 192.168.50.0/24
```
The `proto` field tells you who created a route: `kernel` (automatic for a connected subnet), `dhcp`, `static`, `boot`, or a routing daemon.

### Layer 2/3 Neighbor Resolution (`ip neigh`, replaces `arp -n`)
```bash
# Inspect the ARP (IPv4) & NDP (IPv6) neighbor cache (REACHABLE, STALE, DELAY, FAILED, INCOMPLETE):
ip -c neigh show
# 'FAILED' or 'INCOMPLETE' for your default gateway proves a Layer-2 problem (wrong VLAN, switch port, security group, wrong subnet mask)
```
> [!warning] Watch out
> - `ip neigh` entries in `STALE` or `DELAY` are normal (the cache entry is just old); only `FAILED`/`INCOMPLETE` for a host that should answer indicates a problem.
> - On a remote host, `ip link set dev eth0 down` (or `nmcli connection down`) cuts your own session. Use it only from a console.

---

> [!lab] Lab `ip-runtime`: Give an interface an address and a route
> Bring up interface `lab0`, give it `192.168.77.10/24`, and route `10.99.0.0/16` through the gateway `192.168.77.1`. Runtime only (`ip`), no persistence.
>
> ```bash
> lab setup ip-runtime
> lab shell
> lab check ip-runtime
> ```
>
> - [ ] Lab `ip-runtime` passed

## 2. RHEL / Rocky / AlmaLinux Persistence: `NetworkManager` & `nmcli` (RHCSA Core!)

On RHEL 8/9/10, Rocky, AlmaLinux and Fedora, **`NetworkManager`** stores connection profiles as INI **keyfiles** in **`/etc/NetworkManager/system-connections/*.nmconnection`** (mode `0600`, owner `root`).

Key vocabulary:
- **Device** = the NIC (`ens192`, `eth1`). **Connection (profile)** = a saved configuration with a **name** (`System eth0`, `ens192`, `Wired connection 1`, or your own). One device can have several profiles; only one is active.
- `nmcli connection modify` **edits the saved profile only**. Nothing changes on the wire until you **activate** it.

### Complete `nmcli` Exam & Production Playbook
```bash
# 1. Inspect devices vs. connection profiles (the device name 'ens192' can differ from the profile name!):
nmcli device status
nmcli connection show                 # all profiles   (add --active for the active ones)
nmcli -p connection show "ens192"     # every setting of one profile, human readable

# 2. Configure an existing profile with a static IPv4, gateway, DNS, search domain and auto-connect:
sudo nmcli connection modify "ens192" \
  ipv4.method manual \
  ipv4.addresses "10.0.10.50/24" \
  ipv4.gateway "10.0.10.1" \
  ipv4.dns "10.0.10.2 1.1.1.1" \
  ipv4.dns-search "prod.internal" \
  connection.autoconnect yes

# 3. CRITICAL: apply the modified profile to the live interface:
sudo nmcli connection up "ens192"

# 4. Add a SECONDARY IP (+ipv4.addresses) or static route (+ipv4.routes) without overwriting existing ones:
sudo nmcli connection modify "ens192" +ipv4.addresses "10.0.10.51/24"
sudo nmcli connection modify "ens192" +ipv4.routes "172.16.0.0/16 10.0.10.254"
sudo nmcli connection up "ens192"
#    (use '-ipv4.addresses' / '-ipv4.routes' to remove one entry)

# 5. Create a brand-new connection profile from scratch (on a second NIC):
sudo nmcli connection add type ethernet con-name prod-nic ifname eth1 \
  ipv4.method manual ipv4.addresses 10.0.20.10/24 ipv4.gateway 10.0.20.1 ipv4.dns 10.0.20.2

# 6. Static IPv6 on the same profile (the exam asks for IPv4 AND IPv6):
sudo nmcli connection modify "ens192" \
  ipv6.method manual \
  ipv6.addresses "2001:db8:10::50/64" \
  ipv6.gateway "2001:db8:10::1" \
  ipv6.dns "2001:db8:10::2"
sudo nmcli connection up "ens192"
ip -6 -br a show ens192 ; ip -6 r

# 7. Set the system hostname persistently (writes /etc/hostname):
sudo hostnamectl set-hostname web-prod-01.internal.example.com
hostnamectl
```

> [!success] Tested
> The profile in steps 2 and 6 was generated with `nmcli --offline connection add ...` (NetworkManager 1.46, no daemon needed). The resulting keyfile has `[ipv4] address1=10.0.10.50/24,10.0.10.1`, `dns=10.0.10.2;1.1.1.1;`, `dns-search=prod.internal;`, `method=manual` and the matching `[ipv6]` block. `autoconnect=yes` is the default, so it is not written to the file. Without `ipv4.method manual`, the same command produced `method=auto` plus the static address: DHCP keeps running beside it.

### Network services that start at boot (RHCSA objective)

"Configure network services to start automatically at boot" means two things: the **connection** comes up by itself, and the **service** that listens on it is enabled.

```bash
nmcli -g connection.autoconnect connection show ens192      # yes
sudo nmcli connection modify ens192 connection.autoconnect yes
sudo systemctl enable --now httpd                           # start now AND at every boot
systemctl is-enabled httpd ; systemctl is-active httpd
sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload
```
A service that is `active` but `disabled` passes a quick check and fails the grader after the reboot. See [[09 - Service Management (systemd)]].
**More `nmcli` you will need:**
```bash
nmcli device show ens192                     # live values: IP4.ADDRESS, IP4.GATEWAY, IP4.DNS
nmcli -g ipv4.method,ipv4.addresses connection show ens192      # script-friendly output
sudo nmcli connection modify ens192 ipv4.ignore-auto-dns yes    # keep DHCP address but use your own DNS
sudo nmcli connection modify ens192 ipv4.never-default yes      # this NIC must NOT provide the default route
sudo nmcli connection modify ens192 ipv6.method auto            # IPv6 SLAAC/DHCPv6;  or manual + ipv6.addresses "2001:db8::10/64"
sudo nmcli connection modify ens192 802-3-ethernet.mtu 9000
sudo nmcli device reapply ens192             # re-apply a changed profile to a live device, less disruptive than down/up
sudo nmcli connection delete prod-nic
nmtui                                        # text menu (good for beginners, fine on the exam if you are fast with it)
nmcli connection edit ens192                 # interactive editor; 'save persistent' to keep
```

> [!danger] The #1 `nmcli` mistakes on the RHCSA & on live SSH sessions
> 1. Setting `ipv4.addresses` **without `ipv4.method manual`**: NetworkManager refuses ("connection ... ipv4.addresses require method manual") or, with `auto`, keeps DHCP active next to your static IP.
> 2. Setting an `ipv4.gateway` that is **not inside** the address's subnet.
> 3. **Running `nmcli connection down` over SSH** (you lock yourself out). Use `nmcli connection up NAME` or `nmcli device reapply DEV`, which re-apply the profile while keeping the device up. Even `up` can drop the session for a moment if the address changes: keep a console or a second NIC.
> 4. Editing a `.nmconnection` file by hand without `chmod 600` and `sudo nmcli connection reload`, then `nmcli connection up NAME`.
> 5. Typing the **device** name where a **profile** name is expected (they often differ).

> [!note] Profiles, reapply and ifcfg
> - Examples use the profile name `ens192` (what RHEL 9/10 installers and cloud images create). `System eth0` is the older ifcfg-style profile name, which you still meet on upgraded RHEL 7/8 hosts.
> - `nmcli connection up` re-activates the connection; `nmcli device reapply` is the gentler way to change a live device. Neither is a substitute for a console fallback.
> - RHEL 9 creates new profiles as **keyfiles** and only deprecates ifcfg (existing `ifcfg-*` still work through a compatibility plugin; `nmcli connection migrate` converts them). **RHEL 10 drops ifcfg support**.

### DNS and hostname resolution (RHCSA objective)
```bash
cat /etc/resolv.conf                       # on RHEL written by NetworkManager (do not edit by hand)
resolvectl status 2>/dev/null              # on Ubuntu (systemd-resolved)
getent hosts web01                         # what the SYSTEM resolver returns (uses /etc/nsswitch.conf order: files dns)
grep hosts /etc/nsswitch.conf
echo "10.0.10.60 db01.prod.internal db01" | sudo tee -a /etc/hosts      # static name resolution
```
More in [[DNS & Name Resolution]].

---

## 3. Ubuntu / Debian Persistence: `Netplan` & `systemd-networkd`

Ubuntu Server (18.04 and later) uses **Netplan** YAML in **`/etc/netplan/*.yaml`**. Netplan is only a **translator**: it generates configuration for a **renderer**, either **`systemd-networkd`** (servers, cloud, containers) or **`NetworkManager`** (desktops).

```yaml
# /etc/netplan/01-netcfg.yaml   (mode 0600, owner root:root; newer netplan warns if it is too open)
network:
  version: 2
  renderer: networkd
  ethernets:
    ens5:
      dhcp4: false
      addresses:
        - 10.0.10.50/24
        - 10.0.10.51/24            # secondary address
      routes:
        - to: default              # older releases (e.g. 20.04) may need:  gateway4: 10.0.10.1  (deprecated)
          via: 10.0.10.1
        - to: 172.16.0.0/16
          via: 10.0.10.254
      nameservers:
        search: [prod.internal]
        addresses: [10.0.10.2, 1.1.1.1]
```
- **YAML rules:** spaces only (no tabs), consistent indentation, lists with `-`. A single wrong space makes Netplan refuse the file.
- **Match by MAC** when interface names vary: `match: {macaddress: "52:54:00:aa:bb:cc"}` and `set-name: lan0`.
- **DHCP:** `dhcp4: true` (and `dhcp6: true`); `dhcp4-overrides: {use-dns: false}` ignores DHCP DNS.

### Safe Anti-Lockout Workflow (`netplan try`)
```bash
# 1. Parse/validate YAML and write the backend config, but do NOT apply:
sudo netplan generate

# 2. Apply with an automatic rollback (default 120 s): press ENTER to accept, or wait to revert:
sudo netplan try

# 3. Apply permanently without the safety net:
sudo netplan apply
```
Inspect results: `networkctl status ens5`, `ip -br a`, `ls /run/systemd/network/` (networkd output generated by Netplan), `sudo netplan get`.

> [!warning] cloud-init also writes Netplan
> On cloud images `/etc/netplan/50-cloud-init.yaml` is **regenerated** from cloud metadata at boot and your edits can disappear. To keep your own file, disable cloud-init's network handling:
> `echo 'network: {config: disabled}' | sudo tee /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg` and then maintain `/etc/netplan/` yourself. Also check for **two** YAML files that both configure the same NIC (they are merged in alphabetical order, the later one wins).

### Native `systemd-networkd` (what Netplan generates)
```ini
# /etc/systemd/network/10-lan.network      then:  sudo systemctl enable --now systemd-networkd ; networkctl reload
[Match]
Name=ens5
[Network]
Address=10.0.10.50/24
Gateway=10.0.10.1
DNS=10.0.10.2
Domains=prod.internal
```
Debian also still uses `ifupdown` (`/etc/network/interfaces`, `ifup`/`ifdown`) on older or minimal installs, and the **traditional `hostnamectl`** works the same everywhere.

---

## 4. Enterprise NIC Bonding & 802.1Q VLAN Tagging

Servers bond two NICs for redundancy and/or throughput, and carry several VLANs over one trunk port:

- **`mode=802.3ad` (4, LACP):** aggregates links and fails over fast; **requires an LACP port-channel on the switch** (two ports on the same switch or an MLAG pair).
- **`mode=active-backup` (1):** one NIC active, one standby; **no special switch configuration**; works across two independent switches.
- Others: `balance-alb`/`balance-tlb` (switch-independent load balancing), `balance-xor`, `broadcast`. `miimon=100` checks link state every 100 ms; `lacp_rate=fast` speeds LACP.
- **`team`** (teamd) was an older alternative; it is deprecated in RHEL 9 and removed in RHEL 10. Use **bonding**.

### Bond + VLAN with `nmcli` (RHEL)
```bash
sudo nmcli connection add type bond con-name bond0 ifname bond0 \
  bond.options "mode=802.3ad,miimon=100,lacp_rate=fast" ipv4.method disabled ipv6.method disabled
sudo nmcli connection add type ethernet con-name bond0-p1 ifname ens1f0 master bond0
sudo nmcli connection add type ethernet con-name bond0-p2 ifname ens1f1 master bond0
# Tag 802.1Q VLAN 200 on top of bond0 and give THE VLAN the IP address:
sudo nmcli connection add type vlan con-name bond0.200 dev bond0 id 200 \
  ipv4.method manual ipv4.addresses 10.200.0.15/24 ipv4.gateway 10.200.0.1
sudo nmcli connection up bond0 && sudo nmcli connection up bond0-p1 && sudo nmcli connection up bond0-p2 && sudo nmcli connection up bond0.200
cat /proc/net/bonding/bond0          # mode, MII status, LACP partner info, which slave is active
ip -d link show bond0.200            # shows 'vlan protocol 802.1Q id 200'
```
Notice `ipv4.method disabled` on `bond0`: with the default (`auto`) the bond would wait for DHCP on the untagged network and delay boot. If you only need a bond with an IP (no VLAN), put `ipv4.method manual` and the address on `bond0` instead.

### Same idea with Netplan (Ubuntu)
```yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    ens1f0: {}
    ens1f1: {}
  bonds:
    bond0:
      interfaces: [ens1f0, ens1f1]
      parameters: {mode: 802.3ad, mii-monitor-interval: 100, lacp-rate: fast}
  vlans:
    bond0.200:
      id: 200
      link: bond0
      addresses: [10.200.0.15/24]
      routes:
        - to: default
          via: 10.200.0.1
```

---

## 5. RHEL vs. Ubuntu Quick Reference

| Task | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Network service | `NetworkManager` | `systemd-networkd` (server) / `NetworkManager` (desktop) |
| Configuration tool | `nmcli`, `nmtui` | `netplan`, `networkctl`, `nmcli` on desktops |
| Config files | `/etc/NetworkManager/system-connections/*.nmconnection` | `/etc/netplan/*.yaml` → `/run/systemd/network/` |
| Legacy files | `/etc/sysconfig/network-scripts/ifcfg-*` (deprecated, gone in RHEL 10) | `/etc/network/interfaces` (Debian, older Ubuntu) |
| Apply changes | `nmcli connection up NAME` / `nmcli device reapply DEV` | `netplan try` then `netplan apply` |
| Reload files edited by hand | `nmcli connection reload` | `netplan generate` + `netplan apply` |
| DNS resolver | `resolv.conf` written by NetworkManager (or `systemd-resolved` if enabled) | `systemd-resolved` (stub `127.0.0.53`), `resolvectl` |
| Hostname | `hostnamectl set-hostname` | same (cloud images: also `preserve_hostname` in cloud-init) |
| Status commands | `nmcli device status`, `ip -br a` | `networkctl`, `ip -br a` |
| Firewall default | `firewalld` (see [[Firewall & Packet Filtering\|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]]) | `ufw` (inactive by default) |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **Runtime vs persistent:** a fix made with `ip addr add` "works" until the next reboot, then the outage returns. Always write the change into the profile/YAML too.
2. **Two managers, one NIC:** NetworkManager and `systemd-networkd`/`ifupdown`/`cloud-init` fighting over the same device. Check `nmcli device status` ("unmanaged"?) and `networkctl`.
3. **Cloud images:** the cloud provider's DHCP supplies address, routes and DNS; cloud-init regenerates the config (Section 3). Never "fix" a cloud NIC by hand without understanding that.
4. **Cutting your own branch:** changing the IP or gateway of the SSH interface remotely. Use `netplan try`, a console, `at now +5 minutes` rollback, or a second NIC.
5. **Wrong gateway/subnet mask:** the gateway must be inside the NIC's subnet; check with `ip route get GATEWAY_IP`.
6. **Multiple default gateways** on multi-homed servers cause asymmetric routing: replies leave through a different NIC and get dropped (reverse-path filtering). Use `ipv4.never-default`, metrics, or policy routing (Advanced).
7. **DNS config overwritten:** editing `/etc/resolv.conf` by hand is undone by NetworkManager/systemd-resolved. Set DNS in the profile/Netplan.
8. **Interface names changed** after hardware, firmware, or VM changes (`ens3` becomes `ens160`) so the old profile no longer matches. Match by MAC or `connection.interface-name`.
9. **MTU mismatches** (jumbo frames on one side only, overlays, VPNs): small packets work, large transfers hang. See [[Network Troubleshooting]].
10. **IPv6 surprises:** hosts get IPv6 from router advertisements automatically; firewalls and apps may be IPv4-only. Check `ip -6 a`, and disable only if you must (`ipv6.method disabled`).
11. **Bond looks "up" but is not working:** LACP not configured on the switch, wrong VLAN trunk, or one slave on the wrong switch. `cat /proc/net/bonding/bond0` shows the partner state.
12. **Firewall blocks "network" problems** that are not network problems; and SELinux/AppArmor can block services binding to custom ports.
13. **Hostname vs DNS name:** `hostnamectl` sets the local name; other machines only find it if DNS or `/etc/hosts` knows it.
14. **Time sync and DHCP leases:** DHCP-assigned configuration changes after lease renewal; use reservations for servers or static addressing.

---

## 7. Legacy vs. Modern Patterns

| Legacy artifact / trap | Modern replacement & reality |
| :--- | :--- |
| **`ifconfig`, `route`, `arp`, `netstat` (`net-tools`)** | Deprecated for 15+ years. `ifconfig` shows only labelled aliases (addresses added with `ip addr add` and no label are not listed) and can truncate long names. Use **`ip a`**, **`ip r`**, **`ip n`**, **`ss`**. |
| **`/etc/sysconfig/network-scripts/ifcfg-*`** | Deprecated in RHEL 9 (compatibility only), unsupported in RHEL 10. Use keyfiles through `nmcli`. Convert with `nmcli connection migrate`. |
| **`service network restart`** | Not available on modern RHEL; use `nmcli`. Restarting networking on a remote host is risky anyway. |
| **`/etc/network/interfaces` + `ifup`** | Netplan or networkd on Ubuntu; still seen on Debian and old servers. |
| **`/etc/resolv.conf` by hand** | Managed by NetworkManager or systemd-resolved. |
| **Predictable interface names (`ens3`, `enp0s31f6`, `eno1`)** | `systemd-udevd` names NICs by firmware/PCI location so names stay stable across reboots. `eth0` still appears on cloud/container images and when `net.ifnames=0` is used. |
| **`teamd` / team driver** | Use bonding. |
| **Static config on every host by hand** | DHCP reservations, cloud-init, Ansible (`community.general.nmcli`, `ansible.builtin.template` for Netplan), or Terraform for cloud networks. |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Using `ip addr add` and thinking it is saved.
> 2. Forgetting `ipv4.method manual`.
> 3. Forgetting to activate the profile after `nmcli connection modify`.
> 4. Mixing up **device** and **profile** names.
> 5. Tabs or bad indentation in Netplan YAML; skipping `netplan try` on remote hosts.
> 6. Leaving Netplan files readable by everyone (`chmod 600`).
> 7. Using `nmcli connection down` or `ip link set down` on the SSH interface.
> 8. Setting a gateway outside the subnet, or two default gateways.
> 9. Editing `/etc/resolv.conf` and being surprised when it is overwritten.
> 10. Not testing after a reboot.
> 11. Giving the IP to the **bond** when the VLAN on top of it should carry it (or the reverse), producing duplicate or unreachable addresses.

---

## 9. Hands-On Certification Checklist

- [ ] Practice `ip -br -c a`, `ip -c r`, `ip route get 8.8.8.8`, and `ip -c neigh` on a Linux host
- [ ] Add and remove a runtime address and route on a `dummy0` interface; confirm they disappear after a reboot
- [ ] Configure a static IPv4 address, **secondary IP** (`+ipv4.addresses`), default gateway, DNS servers, search domain and hostname with `nmcli` and `hostnamectl`; **reboot and verify persistence**
- [ ] Switch a profile between `ipv4.method auto` and `manual`; set `ipv4.ignore-auto-dns yes`
- [ ] Add a static route persistently with `+ipv4.routes` and confirm with `ip route`
- [ ] Write and test a Netplan YAML (`chmod 600`) using `sudo netplan try` on Ubuntu; add a second address and a route
- [ ] Inspect `/etc/NetworkManager/system-connections/` (RHEL) or `/run/systemd/network/` (Ubuntu) to see how declarative configuration translates to kernel state
- [ ] Build a bond with `active-backup` in a VM with two virtual NICs; unplug one NIC and watch `/proc/net/bonding/bond0`
- [ ] Add VLAN 200 on a NIC or bond and verify with `ip -d link show`
- [ ] Add a name to `/etc/hosts` and check it with `getent hosts NAME`

---

## 10. Self-Check Questions

> [!question]- 1. What is the difference between `nmcli connection modify` and `nmcli connection up`?
> `modify` edits the saved profile; `up` activates it on the device. Without `up` (or `device reapply`) the live interface keeps its old settings.

> [!question]- 2. Which setting must be `manual` for a static address, and what happens otherwise?
> `ipv4.method`. With `auto`, DHCP still runs (or nmcli refuses the address).

> [!question]- 3. Why is `ip addr add` not enough for production?
> It changes only the running kernel; the change is lost at reboot or when the manager reapplies its profile.

> [!question]- 4. What does `netplan try` do and why is it useful over SSH?
> It applies the configuration with an automatic rollback timer (default 120 s) unless you confirm, so a bad config does not lock you out.

> [!question]- 5. Where does NetworkManager store profiles and what permissions must they have?
> `/etc/NetworkManager/system-connections/*.nmconnection`, mode `0600`, owned by root.

> [!question]- 6. How do you add a second IP without removing the first with `nmcli`?
> `nmcli connection modify NAME +ipv4.addresses "10.0.10.51/24"`, then `nmcli connection up NAME`.

> [!question]- 7. Which bond mode needs switch support and which does not?
> `802.3ad` (LACP) needs a port-channel on the switch; `active-backup` does not.

> [!question]- 8. Which interface should carry the IP address in a bond-plus-VLAN design?
> The VLAN interface (`bond0.200`); the bond itself usually has IP disabled.

> [!question]- 9. Why can your Netplan edits vanish on a cloud VM?
> cloud-init regenerates `50-cloud-init.yaml` at boot; disable its network config or manage a separate file.

> [!question]- 10. How do you set the hostname persistently?
> `hostnamectl set-hostname NAME` (writes `/etc/hostname`).

---

## 11. Advanced (Read After You're Comfortable With Sections 1-10)

> [!info] This section is optional for now
> Policy routing, bridges, validation and automation.

### A1. Policy routing for multi-homed servers
When a host has two NICs in different subnets, replies can leave through the wrong one. Give each NIC its own routing table:
```bash
# Runtime example: traffic from 10.0.20.10 uses table 200 and gateway 10.0.20.1
sudo ip route add default via 10.0.20.1 dev eth1 table 200
sudo ip rule add from 10.0.20.10/32 table 200
ip rule show ; ip route show table 200
```
Persistently: NetworkManager `ipv4.routes "0.0.0.0/0 10.0.20.1 table=200"` and `ipv4.routing-rules "priority 100 from 10.0.20.10 table 200"`; Netplan has `routing-policy` and `table:` on routes.

### A2. Linux bridges (VMs, containers)
```bash
sudo nmcli connection add type bridge con-name br0 ifname br0 ipv4.method manual ipv4.addresses 10.0.10.50/24 ipv4.gateway 10.0.10.1
sudo nmcli connection add type ethernet con-name br0-port1 ifname ens192 master br0
sudo nmcli connection up br0     # do this from the console: the IP moves from ens192 to br0
```
Bridges underlie KVM/libvirt, [[Podman]] and Docker networking (see [[VPN & Overlay Networking]]).

### A3. Reverse-path filtering and forwarding
`net.ipv4.conf.all.rp_filter` (1 strict, 2 loose) drops packets whose return path would use another interface: a frequent cause of "works from one NIC only". Routers/gateways also need `net.ipv4.ip_forward=1` (persist in `/etc/sysctl.d/90-forward.conf`, `sudo sysctl --system`).

### A4. Check what NetworkManager will do before applying
`nmcli connection show NAME | grep -E 'ipv4|ipv6'`, `nmcli -f all device show`, and validate Netplan with `sudo netplan generate --debug`. Use `journalctl -u NetworkManager -b` / `journalctl -u systemd-networkd -b` for events.

### A5. Automation and modern infrastructure
- **Ansible:** `community.general.nmcli` (RHEL), a Jinja template for `/etc/netplan/*.yaml` plus a handler running `netplan apply`.
- **cloud-init network config v1/v2** (Netplan-like YAML) for VMs.
- **Containers/Kubernetes:** pod networking is created by CNI plugins, not by these tools (see [[16 - Containerization]]).

### A6. IPv6 essentials
Addresses `2001:db8::/32` (documentation), link-local `fe80::/10` (always present, needs `%ens192` scope in commands), SLAAC from router advertisements, `ip -6 route`, `ping -6`, `ipv6.method auto|manual|disabled`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Brief interface/IP view | `ip -br -c a` · `ip -br link` |
| Routes and decision | `ip -c r` · `ip route get 8.8.8.8` |
| Neighbors | `ip -c neigh` |
| Temp IP / route | `ip addr add IP/24 dev X` · `ip route add NET via GW` |
| NM status | `nmcli device status` · `nmcli connection show [--active]` |
| Static IPv4 | `nmcli con mod NAME ipv4.method manual ipv4.addresses A/24 ipv4.gateway G ipv4.dns "D1 D2"` |
| Apply | `nmcli con up NAME` · `nmcli device reapply DEV` |
| Add/remove address or route | `nmcli con mod NAME +ipv4.addresses X` · `-ipv4.routes Y` |
| New profile | `nmcli con add type ethernet con-name N ifname DEV ipv4.method manual ipv4.addresses A/24` |
| Reload hand-edited files | `nmcli connection reload` |
| Hostname | `hostnamectl set-hostname NAME` |
| Netplan safe apply | `netplan generate` · `netplan try` · `netplan apply` |
| Networkd status | `networkctl` · `networkctl status DEV` |
| Bond info | `cat /proc/net/bonding/bond0` |
| VLAN info | `ip -d link show bond0.200` |
| DNS status | `resolvectl status` · `getent hosts NAME` · `cat /etc/resolv.conf` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[16 - Containerization]]
