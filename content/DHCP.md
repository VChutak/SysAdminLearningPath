---
title: "DHCP"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "DHCP (Dynamic Host Configuration Protocol)"
tags: [devops, linux, networking, dhcp, ip-addressing, dhclient]
category: Linux Roadmap
verified: 2026-12-15
---

# DHCP (Dynamic Host Configuration Protocol)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node
> DHCP is how most machines get an IP address, default gateway, and DNS servers **without** a human typing them in. Every "my laptop just works on any network I plug it into" moment is DHCP running in the background. A sysadmin needs to understand it from both sides: as the **client** (what happens when a Linux box boots and asks for an address) and, less often but just as importantly, as the **server/relay** administrator troubleshooting why a client *isn't* getting one.

> [!abstract] What you will be able to do after this note
> - Explain the **DORA** exchange and why the client broadcasts from `0.0.0.0`
> - Read a lease (address, gateway, DNS, timers) with `nmcli` or `networkctl`, and tell a DHCP address from a static one
> - Explain **T1/T2** renewal and rebinding, and why a short DHCP outage is usually invisible
> - Explain **relay agents** and why DHCP doesn't cross routers on its own
> - Troubleshoot the classic failures: no answer, rogue server, exhausted pool, missing reservation

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Configure IPv4 and IPv6 addresses: choose DHCP (`ipv4.method auto`) or a static address (`ipv4.method manual`) in a NetworkManager profile |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: DHCP client behaviour, leases, DHCP failures |
> | **LPIC-1 (v5.0)** | **109.2** Persistent network configuration. Topics: DHCP versus static configuration with NetworkManager |
> | **LFCS** | Networking: Configure IPv4 and IPv6 networking and hostname resolution; Networking: Monitor and troubleshoot networking |

> [!note] Static or DHCP? Read `valid_lft`
> `ip addr show eth0` tells you whether an address came from DHCP. A DHCP lease has a **finite** `valid_lft` that counts down (e.g. `valid_lft 86137sec`) and the word `dynamic`; a statically configured address shows `valid_lft forever preferred_lft forever`. The capture in Section 1 was taken on a machine with a static address and no DHCP server on its network, which is why only the client's half of the exchange appears.

---

## 1. The DORA Process: Discover, Offer, Request, Acknowledge

> [!model] Mental model: a client with no address asks the whole room
> A new client has no IP address and does not know the server, so it **broadcasts** from `0.0.0.0` to everyone on the segment. A server offers an address, the client broadcasts which offer it accepts, and the server confirms. The result is a **lease**: an address plus gateway and DNS, valid for a limited time and renewed long before it runs out. Broadcasts stop at routers, which is why other subnets need a relay agent.

```flow
dir: right
title: DORA: how a client gets a lease
Discover | client broadcast
->
Offer | server proposes an IP
->
Request | client broadcast: I take it
->
Ack | server confirms the lease
```

```bash
apt install isc-dhcp-client   # the dhclient tool, not installed by default on this image
dhclient -v eth0               # request a lease on eth0, verbosely
```

> [!warning] `dhclient` is legacy
> ISC ended maintenance of ISC DHCP (client `dhclient` and server `dhcpd`) in 2022. On current systems the DHCP client is built into the network manager:
> - **RHEL 9/10**: NetworkManager's internal client. RHEL 10 no longer ships `dhcp-client` or the ISC `dhcp-server`; the DHCP server is **Kea** (`kea` package, `/etc/kea/kea-dhcp4.conf`).
> - **Ubuntu:** `systemd-networkd` (servers) or NetworkManager (desktops). Recent Ubuntu releases are dropping `isc-dhcp-client` from default installs.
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

**Practice:**

- [ ] Capture a real DHCP handshake end to end on a network with a working DHCP server (a home router is usually enough) and identify all four DORA phases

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
nmcli -f DHCP4 device show eth0             # NetworkManager (RHEL, Ubuntu desktop): every option the server sent
ls /var/lib/NetworkManager/*.lease          # NetworkManager's lease files
networkctl status eth0                      # systemd-networkd (Ubuntu Server): address, gateway, DNS from the lease
ls /run/systemd/netif/leases/               # systemd-networkd's lease files (named by interface index)
cat /var/lib/dhcp/dhclient.leases           # only where the legacy ISC dhclient obtained the lease
```
These records show the granted address and the lease timers: the practical place to check "when does this lease actually run out" without waiting for a failure.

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

**Practice:**

- [ ] Set up a DHCP reservation for one device on a home router/lab environment and confirm it gets the same address across multiple reboots

---

## 5. What You Will Stumble Upon at Work

- **"The new laptop can't get on the network" with everything else working fine.** On Linux, `ip addr show` then shows **no IPv4 address at all** on the interface (NetworkManager doesn't invent one by default), and `journalctl -u NetworkManager` shows the DHCP timeout. Windows and macOS instead self-assign an address in `169.254.0.0/16` (**APIPA**/link-local), so a `169.254.x.x` address on any machine means the same thing: DHCP was tried and got no answer. The fix is almost always upstream: DHCP server down, exhausted address pool, or a VLAN/relay misconfiguration, not anything on the laptop.
- **A rogue DHCP server on the network.** Someone plugs in a cheap home router backwards, and its own DHCP server starts handing out conflicting addresses to the whole office segment. Symptoms are bizarre and inconsistent (some devices fine, others getting wrong gateways) because it's a race between the legitimate server and the rogue one for whoever answers DISCOVER first. `tcpdump port 67 or port 68` on a span port, looking for Offers from an unexpected server address, is the standard way to catch this red-handed. The prevention is **DHCP snooping** on managed switches: only ports marked as trusted may send DHCP Offers.
- **An exhausted DHCP pool.** All addresses in the configured range are currently leased (often to devices that disconnected without releasing properly) — new clients get stuck in endless DISCOVER retries exactly like this sandbox's test. The fix is shortening lease times, expanding the pool, or manually clearing stale leases, not restarting the client indefinitely.
- **A server that should have a stable address getting a different one after a reboot.** Almost always means it's on dynamic DHCP rather than a **DHCP reservation** (a static mapping of MAC → always-the-same-IP, configured on the DHCP server, not the client) — the correct fix for anything that needs a predictable address without manually hand-configuring static networking on the host itself.
- **Containers and DHCP.** Most container runtimes don't use DHCP for the container's own internal address at all — Docker's default bridge network assigns addresses from its own internal pool directly; DHCP only comes into play for whatever host the containers are actually running on.

---

## 6. Advanced / Troubleshooting

- **Releasing and renewing**: `dhclient -r` (legacy) sends a DHCPRELEASE, returning the address to the pool. With the modern clients: `nmcli device disconnect DEV` then `nmcli device connect DEV` (NetworkManager), or `networkctl renew DEV` (systemd-networkd, renews without dropping the address).
- **Static DHCP vs. a genuinely static IP**: a **DHCP reservation** still goes through the DORA process every time (the client doesn't know it's getting the same address every time — it's the server's pool configuration guaranteeing it), while a true static IP configuration on the host bypasses DHCP entirely. The practical difference: a DHCP reservation is managed centrally from the server side and visible/auditable there; a true static config lives only on the individual host and is invisible to anyone looking at the DHCP server's configuration.
- **Option 82 (Relay Agent Information)**: relay agents can inject extra information (like which physical switch port a request came in on) into the DHCP packet before forwarding it — used in larger environments to tie specific leases to specific physical locations for security or auditing, well beyond "just get an address."
- **IPv6 and DHCPv6 vs. SLAAC**: IPv6 hosts often self-configure addresses entirely via **SLAAC** (Stateless Address Autoconfiguration, using router advertisements) without any DHCP server at all — DHCPv6 still exists for environments that need centrally managed addressing or extra options (like DNS servers) that SLAAC alone doesn't carry, so "does this network use DHCP" is a more nuanced question on IPv6 than it ever was on IPv4.
- **systemd-networkd and NetworkManager as DHCP clients**: `dhclient` is the classic standalone ISC tool, but most modern distributions' own network management daemons (`systemd-networkd`, `NetworkManager`) have their own built-in DHCP client implementations and don't necessarily shell out to `dhclient` at all — `nmcli device show <iface>` or `networkctl status <iface>` are the modern ways to check lease details on a system using those instead.

**Practice:**

- [ ] Find and read your own system's current lease file or equivalent (`networkctl status` / `nmcli device show`) and note its actual expiry time
- [ ] Force a fresh lease (`nmcli device disconnect`/`connect`, or `networkctl renew`) while `tcpdump -n port 67 or port 68` runs, and watch the negotiation
- [ ] Find and read your router's or lab DHCP server's configured lease time and pool range

---

## Self-Check Questions

> [!question]- 1. What are the four DORA messages?
> Discover, Offer, Request, Acknowledge.

> [!question]- 2. Why does a DHCPDISCOVER come from `0.0.0.0` and go to `255.255.255.255`?
> The client has no address yet and doesn't know where the server is, so it broadcasts from the unspecified address.

> [!question]- 3. Which UDP ports does DHCPv4 use?
> Server 67, client 68.

> [!question]- 4. Why is the DHCPREQUEST broadcast?
> So every server that made an offer sees which one was accepted and can release its tentative reservation.

> [!question]- 5. What happens at T1 and at T2?
> T1 (50% of the lease): the client renews by unicast with the original server. T2 (87.5%): it rebinds by broadcast, accepting any server.

> [!question]- 6. How can you tell from `ip addr` that an address came from DHCP?
> It is marked `dynamic` and has a finite, decreasing `valid_lft`; static addresses show `valid_lft forever`.

> [!question]- 7. Why do clients on another VLAN need a relay agent?
> DHCP discovery is a broadcast, and routers don't forward broadcasts; the relay forwards them as unicast to the server.

> [!question]- 8. What is a DHCP reservation, and where is it configured?
> A fixed MAC-to-IP mapping on the DHCP server; the client still uses DHCP but always gets the same address.

> [!question]- 9. A Windows PC shows `169.254.10.7`. What does that tell you?
> DHCP got no answer and the OS self-assigned a link-local (APIPA) address; look upstream at the server, pool, relay or VLAN.

> [!question]- 10. Which DHCP server replaces ISC dhcpd on RHEL 10?
> Kea (`kea` package, `/etc/kea/kea-dhcp4.conf`).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Show the lease (NetworkManager) | `nmcli -f DHCP4 device show eth0` |
| Show the lease (systemd-networkd) | `networkctl status eth0` |
| Use DHCP for a profile | `nmcli con mod NAME ipv4.method auto && nmcli con up NAME` |
| Renew | `nmcli con up NAME` · `networkctl renew eth0` |
| Watch the exchange | `tcpdump -n -i eth0 port 67 or port 68 -v` |
| Static or dynamic? | `ip addr show eth0` (`dynamic`, `valid_lft`) |
| Client logs | `journalctl -u NetworkManager` · `journalctl -u systemd-networkd` |
| Server (RHEL 10) | Kea: `/etc/kea/kea-dhcp4.conf`, `systemctl status kea-dhcp4` |

---

## Connections
- **Parent Node:** [[13 - Networking]]
- **Related Notes:** [[Network Configuration]], [[Packet Analysis]], [[ICMP]], [[Network Troubleshooting]]
