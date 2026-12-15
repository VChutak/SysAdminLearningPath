---
title: "Restore Networking After a Reboot"
type: runbook
tags: [runbook, networking, troubleshooting, rhcsa]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> The machine worked before the reboot and now has no network, no route or no name resolution. Find the layer that broke (link, address, route, DNS, firewall), fix it, and make the fix persistent so the next reboot does not break it again.

## Before you start

- [ ] Console access (you cannot SSH into a host with no network)
- [ ] The expected settings: IP/prefix, gateway, DNS servers, interface name
- [ ] Know the network stack: **RHEL** uses NetworkManager (`nmcli`); **Ubuntu Server** uses netplan (usually with systemd-networkd)

## Steps

### 1. Link and address

```bash
ip -br link          # UP or DOWN, and the interface names
ip -br addr          # which addresses each interface has
```

An interface with a different name than before (for example `ens3` became `enp1s0` after hardware or firmware changes) means the saved connection no longer matches it.

### 2. Route and DNS

```bash
ip route                         # is there a "default via ..." line?
ping -c 2 <gateway-ip>           # local network
ping -c 2 1.1.1.1                # beyond the gateway, no DNS needed
getent hosts example.com         # name resolution
```

Each step that fails points to its layer: no gateway reply = link/address, no `1.1.1.1` reply = route, no name = DNS.

### 3a. RHEL: check the NetworkManager connection

```bash
nmcli device status                       # is the device "connected" or "disconnected"?
nmcli connection show                     # which profiles exist and which are active
nmcli -f connection.autoconnect,connection.interface-name,ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns \
  connection show <profile>
```

Common fixes:

```bash
sudo nmcli connection modify <profile> connection.autoconnect yes        # did not come up at boot
sudo nmcli connection modify <profile> connection.interface-name enp1s0  # interface renamed
sudo nmcli connection modify <profile> ipv4.gateway 192.168.10.1 ipv4.dns 192.168.10.53
sudo nmcli connection up <profile>
```

Profiles live in `/etc/NetworkManager/system-connections/*.nmconnection`. NetworkManager ignores a keyfile that is not owned by root with mode `0600`:

```bash
sudo ls -l /etc/NetworkManager/system-connections/
sudo chmod 600 /etc/NetworkManager/system-connections/*.nmconnection && sudo nmcli connection reload
```

### 3b. Ubuntu: check netplan

```bash
sudo netplan get                 # the merged configuration
networkctl status                # what systemd-networkd applied
sudo journalctl -u systemd-networkd -b --no-pager | tail -20
```

Fix the YAML in `/etc/netplan/*.yaml` (indentation matters, files must be mode `0600`), then:

```bash
sudo netplan try                 # applies, rolls back after 120 s unless you confirm
sudo netplan apply
```

### 4. DNS details

```bash
resolvectl status                # Ubuntu, and RHEL hosts using systemd-resolved
cat /etc/resolv.conf             # RHEL: written by NetworkManager from ipv4.dns
```

### 5. Firewall

If the address and route are right but a service is unreachable, check whether a firewall rule was only added at runtime before the reboot:

```bash
sudo firewall-cmd --list-all     # RHEL
sudo ufw status verbose          # Ubuntu
```

## Verify

```bash
ip -br addr && ip route
getent hosts example.com
```

Then reboot once more and repeat these commands: the fix is only done if it survives a reboot.

## Roll back

```bash
nmcli connection show <profile> > /root/<profile>.before   # take this before changing anything
```

To undo, set the old values again with `nmcli connection modify`, or restore the `.nmconnection` / netplan file from your copy and reload.

## Pitfalls

- `ip addr add` and `ip route add` are not persistent; they vanish at reboot. Persistent settings go through `nmcli` or netplan.
- Editing `/etc/resolv.conf` by hand on RHEL: NetworkManager overwrites it. Set `ipv4.dns` on the profile.
- Old `ifcfg-*` files: deprecated on RHEL 9 and no longer read on RHEL 10. Migrate with `nmcli connection migrate`.
- `ipv4.method auto` on a network without DHCP: the interface comes up without an address.
- Two profiles for the same device: only one is active. Delete or disable the stale one.

## Related notes

- [[Network Configuration]]
- [[Network Troubleshooting]]
- [[DNS & Name Resolution]]
- [[IP Routing]]
- [[Firewall & Packet Filtering]]
