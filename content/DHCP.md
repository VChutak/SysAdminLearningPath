---
title: "DHCP"
parent: "[[13 - Networking]]"
status: sub-node
aliases:
  - "DHCP (Dynamic Host Configuration Protocol)"
tags: [devops, linux, networking, dhcp, ip-addressing, dhclient]
category: Linux Roadmap
---

# DHCP (Dynamic Host Configuration Protocol)

**Parent:** [[13 - Networking]] | **Master Index:** [[Linux Roadmap]]

> [!info] Sub-Node
> DHCP is how most machines get an IP address, default gateway, and DNS servers **without** a human typing them in. Every "my laptop just works on any network I plug it into" moment is DHCP running in the background. A sysadmin needs to understand it from both sides: as the **client** (what happens when a Linux box boots and asks for an address) and, less often but just as importantly, as the **server/relay** administrator troubleshooting why a client *isn't* getting one.

> [!note] This sandbox's own network is NOT DHCP-assigned
> Checked directly: `ip addr show eth0` reports `inet 192.0.2.2/24 ... valid_lft forever preferred_lft forever`. A real DHCP lease always has a **finite** `valid_lft` (it expires and must be renewed) — `forever` here is the signature of a statically assigned address, configured directly by the sandbox's orchestration layer rather than negotiated over the network. This is flagged up front because it explains why Section 1's live DHCP test (below) has no server to talk to.

---

## 1. The DORA Process: Discover, Offer, Request, Acknowledge

```bash
apt install isc-dhcp-client   # the dhclient tool, not installed by default on this image
dhclient -v eth0               # request a lease on eth0, verbosely
```

> [!warning] `dhclient` is legacy
> ISC ended maintenance of ISC DHCP (client `dhclient` and server `dhcpd`) in 2022. On current systems the DHCP client is built into the network manager:
> - **RHEL 9/10**: NetworkManager's internal client. RHEL 10 no longer ships `dhcp-client` or the ISC `dhcp-server`; the DHCP server is **Kea** (`kea` package, `/etc/kea/kea-dhcp4.conf`).
> - **Ubuntu**: `systemd-networkd` (servers) or NetworkManager (desktops). Recent Ubuntu releases are dropping `isc-dhcp-client` from default installs.
>
> To renew a lease on RHEL use `nmcli connection up NAME` (or `nmcli device reapply DEV`) and read the lease with `nmcli -f DHCP4 device show DEV`. `dhclient` is still handy for a lab capture like the one below.
Tested: running `dhclient -v eth0` in this sandbox produced exactly the client-side half of the process, repeating because nothing on this network answers:
```
DHCPDISCOVER on eth0 to 255.255.255.255 port 67 interval 3 (xid=0x6356d129)
DHCPDISCOVER on eth0 to 255.255.255.255 port 67 interval 7 (xid=0x6356d129)
```
Capturing this with `tcpdump -i eth0 -n port 67 or port 68 -v` while it ran showed the actual packet on the wire:
```
0.0.0.0.68 > 255.255.255.255.67: BOOTP/DHCP, Request from 02:fc:00:00:00:01, ..., xid 0x6356d129
  Client-Ethernet-Address 02:fc:00:00:00:01
  Vendor-rfc1048 Extensions
    Magic Cookie 0x63825363
    DHCP-Message (53), length 1: Discover
    Hostname (12), length 2: "vm"
    Parameter-Request (55), length 13:
      Subnet-Mask (1), BR (28), Time-Zone (2), Default-Gateway (3)
      Domain-Name (15), Domain-Name-Server (6), ... Hostname (12) ...
```
This single real packet demonstrates almost everything worth knowing about a DHCPDISCOVER: it's sent **from** `0.0.0.0` (the client has no address yet — that's the whole problem being solved) **to** the limited broadcast address `255.255.255.255`, since the client has no idea yet who or where the DHCP server is; the client's MAC address is embedded directly in the payload (`Client-Ethernet-Address`) because that's the only identity it has; and the **Parameter Request List** is the client explicitly asking for more than just an address — subnet mask, default gateway, DNS servers, NTP servers, all in one exchange.

The full process has four phases, traditionally remembered as **DORA**:

| Step | Direction | Purpose |
| :--- | :--- | :--- |
| **D**iscover | Client → broadcast | "Is there a DHCP server anywhere on this network?" (tested above) |
| **O**ffer | Server → client (or broadcast) | "Yes — here's an address you can have, plus lease terms" |
| **R**equest | Client → broadcast | "I accept that specific offer" (broadcast, not unicast, so any *other* DHCP servers that also made offers know to withdraw theirs) |
| **A**cknowledge | Server → client | "Confirmed, the lease is yours" — now the client actually configures the address |

> [!note] Why DHCPREQUEST is broadcast too, not sent directly to the chosen server
> On a network with more than one DHCP server (common in larger environments, sometimes accidentally in smaller ones — see Section 5), a client might receive multiple competing Offers. Broadcasting the Request, naming which server's offer it accepted, lets **every** DHCP server on the segment see the decision — the ones not chosen release the address they'd tentatively reserved back into their own pool.

---

## 2. What a Lease Actually Contains

A DHCP lease is never just an IP address. The Parameter Request List seen in Section 1's capture is the client asking for exactly this bundle:

| Field | Typical content |
| :--- | :--- |
| IP address | e.g. `192.168.1.147` |
| Subnet mask | e.g. `255.255.255.0` |
| Default gateway | e.g. `192.168.1.1` |
| DNS servers | one or more resolver addresses |
| Lease time | how long before renewal is required |
| Domain name | the local DNS search domain, if configured |

```bash
cat /var/lib/dhcp/dhclient.leases    # ISC dhclient's own lease record on a system where one was obtained
```
On a host with a real, successful lease, this file records the granted address plus exactly when it was obtained and when it expires — the practical place to check "when does this lease actually run out" without waiting for a failure.

---

## 3. Lease Lifetime: T1, T2, and Renewal

A lease isn't permanent — it's a time-boxed loan of an address, and the client is responsible for renewing it before it expires:

| Timer | When it fires (of the lease duration) | What happens |
| :--- | :--- | :--- |
| **T1** | 50% elapsed | Client tries to **renew** — unicasts a DHCPREQUEST straight back to the *same* server that issued the lease |
| **T2** | 87.5% elapsed | If T1's renewal got no response, client **rebinds** — broadcasts instead, willing to accept a renewal from *any* DHCP server, not just the original |
| **Expiry** | 100% elapsed | If rebinding also failed, the address is given up entirely and the client starts over from DHCPDISCOVER |

This is why a DHCP server going down for a few minutes is usually invisible to clients — most leases are hours or days long, so T1 renewal attempts are infrequent, and clients happily keep using their already-assigned address right up until an actual renewal attempt is needed.

---

## 4. Relay Agents: DHCP Across Subnets

DHCPDISCOVER is a broadcast, and broadcasts don't cross routers/subnets by default. So how does a client on VLAN 20 reach a DHCP server that lives on VLAN 10? A **DHCP relay agent** — usually the router or switch itself — listens for DHCP broadcasts on its local segment and forwards them as **unicast** to a configured DHCP server address on another subnet, then relays the response back. This is why a router or switch config with a `ip helper-address` (Cisco terminology) or `dhcp-relay` directive is normal and necessary in any network with more than one subnet needing DHCP — without it, only clients on the same physical segment as the DHCP server itself could ever get a lease.

---

## 5. What You Will Stumble Upon at Work

- **"The new laptop can't get on the network" with everything else working fine.** Check `ip addr show` for an address in the `169.254.0.0/16` range — that's **APIPA** (link-local, self-assigned), meaning DHCP was tried and got no answer at all, not a configuration problem on the host itself. The fix is almost always upstream: DHCP server down, exhausted address pool, or a VLAN/relay misconfiguration, not anything on the laptop.
- **A rogue DHCP server on the network.** Someone plugs in a cheap home router backwards, and its own DHCP server starts handing out conflicting addresses to the whole office segment. Symptoms are bizarre and inconsistent (some devices fine, others getting wrong gateways) because it's a race between the legitimate server and the rogue one for whoever answers DISCOVER first. `tcpdump port 67 or port 68` on a span port, looking for Offers from an unexpected server address, is the standard way to catch this red-handed.
- **An exhausted DHCP pool.** All addresses in the configured range are currently leased (often to devices that disconnected without releasing properly) — new clients get stuck in endless DISCOVER retries exactly like this sandbox's test. The fix is shortening lease times, expanding the pool, or manually clearing stale leases, not restarting the client indefinitely.
- **A server that should have a stable address getting a different one after a reboot.** Almost always means it's on dynamic DHCP rather than a **DHCP reservation** (a static mapping of MAC → always-the-same-IP, configured on the DHCP server, not the client) — the correct fix for anything that needs a predictable address without manually hand-configuring static networking on the host itself.
- **Containers and DHCP.** Most container runtimes don't use DHCP for the container's own internal address at all — Docker's default bridge network assigns addresses from its own internal pool directly; DHCP only comes into play for whatever host the containers are actually running on.

---

## 6. Advanced / Troubleshooting

- **`dhclient -r`**: explicitly releases a held lease (sends a DHCPRELEASE), politely returning the address to the pool — good practice before taking a host down for extended maintenance so its address becomes available for reuse sooner.
- **Static DHCP vs. a genuinely static IP**: a **DHCP reservation** still goes through the DORA process every time (the client doesn't know it's getting the same address every time — it's the server's pool configuration guaranteeing it), while a true static IP configuration on the host bypasses DHCP entirely. The practical difference: a DHCP reservation is managed centrally from the server side and visible/auditable there; a true static config lives only on the individual host and is invisible to anyone looking at the DHCP server's configuration.
- **Option 82 (Relay Agent Information)**: relay agents can inject extra information (like which physical switch port a request came in on) into the DHCP packet before forwarding it — used in larger environments to tie specific leases to specific physical locations for security or auditing, well beyond "just get an address."
- **IPv6 and DHCPv6 vs. SLAAC**: IPv6 hosts often self-configure addresses entirely via **SLAAC** (Stateless Address Autoconfiguration, using router advertisements) without any DHCP server at all — DHCPv6 still exists for environments that need centrally managed addressing or extra options (like DNS servers) that SLAAC alone doesn't carry, so "does this network use DHCP" is a more nuanced question on IPv6 than it ever was on IPv4.
- **systemd-networkd and NetworkManager as DHCP clients**: `dhclient` is the classic standalone ISC tool, but most modern distributions' own network management daemons (`systemd-networkd`, `NetworkManager`) have their own built-in DHCP client implementations and don't necessarily shell out to `dhclient` at all — `nmcli device show <iface>` or `networkctl status <iface>` are the modern ways to check lease details on a system using those instead.

---

## Hands-On Checklist
- [ ] Capture a real DHCP handshake end to end on a network with a working DHCP server (a home router is usually enough) and identify all four DORA phases
- [ ] Find and read your own system's current lease file or equivalent (`networkctl status` / `nmcli device show`) and note its actual expiry time
- [ ] Deliberately run `dhclient -r` then `dhclient -v` on an interface and watch a full fresh lease negotiation happen
- [ ] Set up a DHCP reservation for one device on a home router/lab environment and confirm it gets the same address across multiple reboots
- [ ] Find and read your router's or lab DHCP server's configured lease time and pool range

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[Network Configuration]], [[Packet Analysis]], [[ICMP]], [[Network Troubleshooting]]
