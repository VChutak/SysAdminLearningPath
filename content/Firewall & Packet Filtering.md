---
title: "Firewall & Packet Filtering"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: hard
aliases:
  - "Firewall  Packet Filtering UFW  firewalld  nftables  iptables"
  - "Firewall & Packet Filtering (firewalld, UFW, nftables, iptables & Docker Bypass Trap)"
  - "Netfilter"
  - "iptables"
  - "nftables"
tags: [devops, linux, rhcsa, linux-plus, firewall, firewalld, ufw, nftables, iptables, netfilter, security, sysadmin]
category: Linux Roadmap
verified: 2026-12-15
---

# Firewall & Packet Filtering (`firewalld`, `UFW`, `nftables`, `iptables` & Docker Bypass Trap)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Security)
> Every packet entering, traversing, or leaving a Linux host passes through the kernel's **Netfilter** hook framework. On **RHCSA (EX200)**, **`firewalld` (`firewall-cmd`)** is mandatory (including remembering **`--permanent`** + **`--reload`** so rules survive reboot!). On **Ubuntu**, **`UFW`** is standard—while under the hood, modern Linux kernels use **`nftables`** (`nft`) as the unified packet-filtering engine replacing legacy `iptables`.
>
> The senior-sysadmin layer is **understanding that a Linux firewall is not one thing, it is four things stacked**, and the failures that matter happen at the seams. There is the **kernel's Netfilter hook framework** (the five hooks: `PREROUTING`, `INPUT`, `FORWARD`, `OUTPUT`, `POSTROUTING`, and the rules attached to each in a fixed priority order). There is the **connection tracking table** (`nf_conntrack`), which is what makes the firewall *stateful* — the `ESTABLISHED,RELATED` rule that lets return traffic through is a conntrack lookup, not a per-packet comparison. There is the **userspace rule engine** — `nftables` on every modern kernel, with `iptables` as a compatibility CLI that translates to nft on the fly. And there is the **admin frontend** — `firewalld`, `ufw`, or `nft` directly — each of which is a *view* of the engine, and none of which is the whole truth. The two most common incidents in this area are not "a rule was wrong" but "the admin was looking at the wrong view": a `docker run -p` that bypassed `ufw` because Docker inserts its own rules *after* `ufw`'s; a `firewall-cmd --add-port` that seemed to work but was not `--permanent` and vanished on reboot; a `nft list ruleset` that showed a `DOCKER-USER` chain the admin did not know existed. **Every troubleshooting session that starts with a `curl` timeout is a question about which of the four layers is dropping the packet — and the answer is almost never the one the admin is looking at.** The rest of this note is about the four layers, the traps at their seams, and the tools that let you see the whole stack at once.

> [!abstract] What you will be able to do after this note
> - Open services and ports in firewalld with `--permanent` + `--reload`, and explain runtime vs permanent
> - Use zones, sources and rich rules to restrict a port to one subnet
> - Set up UFW on Ubuntu without locking yourself out of SSH
> - Read `nft list ruleset` and know why `iptables -L` can look empty on a firewalled host
> - Explain why a Docker-published port bypasses UFW and how `DOCKER-USER` or a `127.0.0.1` bind fixes it
> - Triage an unreachable port layer by layer: app bind, host firewall, cloud security group, conntrack

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure firewall settings using `firewall-cmd`/`firewalld`* and *restrict network access using `firewall-cmd`/firewall*: zones, services, ports, rich rules, permanent vs runtime. SELinux port labels go with it |
> | **CompTIA Linux+ (XK0-006)** | **3.2** Firewalls; **5.3** Networking issues. Topics: `firewalld`, `ufw`, `nftables`, `iptables`, zones, stateful rules, NAT and port forwarding |
> | **LPIC-1 (v5.0)** | Not tested: packet filtering is LPIC-2 (topic 212.1, Configuring a router) |
> | **LFCS** | Networking: Configure packet filtering, port redirection, and NAT |

> [!warning] Exam tip
> The RHCSA grader reboots your system. Every firewall change must be `--permanent` and active after `--reload`; check both `firewall-cmd --list-all` and `firewall-cmd --permanent --list-all`.

---

## 1. The Linux Kernel Netfilter Stack (`nftables` vs. `iptables` vs. Frontends)

```
  ┌─────────────────────────────────────────────────────────────────────┐
  │  HIGH-LEVEL ADMIN FRONTENDS                                         │
  │   • firewalld (firewall-cmd)  ──► Default on RHEL / Rocky / Fedora  │
  │   • UFW (ufw)                 ──► Default on Ubuntu / Debian        │
  │   • nft (native)              ──► Direct nftables access            │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │  USERSPACE PACKET FILTER ENGINE                                     │
  │   • nftables (`nft`)          ──► Modern Unified Engine (IPv4+IPv6) │
  │   • iptables-nft              ──► Legacy CLI translated to nftables │
  │   • iptables-legacy           ──► Old xtables (not in RHEL 9+)     │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │  LINUX KERNEL NETFILTER HOOKS                                       │
  │   PREROUTING ──► [Routing Decision] ──► INPUT (Local Process)       │
  │                          │                                          │
  │                          ▼                                          │
  │                       FORWARD ────────► POSTROUTING ──► Wire        │
  └─────────────────────────────────────────────────────────────────────┘
```

> [!model] Mental model: checkpoints on a road, and the route decides which ones you pass
> Every packet travels the kernel's road and passes **checkpoints** (hooks) where rules can look at it. Right after it arrives, a **routing decision** splits the road: packets for this machine go through `INPUT`, packets passing through go through `FORWARD`. Packets this machine sends start at `OUTPUT`. So "why is this blocked?" begins with "which road did this packet take?"

```flow
title: A packet for a service on this host
arrives on NIC |
->
PREROUTING | DNAT happens here
-> routing decision: for me
INPUT | where firewalld and ufw filter
->
local process | sshd, nginx
```

```flow
title: A packet routed through this host (router, containers, VPN)
arrives on NIC |
->
PREROUTING |
-> routing decision: not for me
FORWARD | needs ip_forward=1
->
POSTROUTING | SNAT, masquerade
->
out another NIC |
```

### The Five Hooks, and What Actually Happens
The diagram shows the five hooks, but the priority order and the packets that flow through each are what matter for "why is this packet being dropped":

| Hook | Triggered when | Chains that attach | Typical use |
| :--- | :--- | :--- | :--- |
| **`PREROUTING`** | The packet arrives on any interface, before routing | `raw`, `mangle`, `nat` (nftables also allows `filter`-type chains here) | DNAT (port forwarding), early drops, connection tracking |
| **`INPUT`** | The packet is addressed to the local host | `mangle`, `filter`, `nat` (rare) | Local service protection (this is what `ufw` and `firewalld`'s `public` zone filter) |
| **`FORWARD`** | The packet is addressed elsewhere and the host routes it | `mangle`, `filter` | Routers, containers, VPNs, K8s node forwarding |
| **`OUTPUT`** | The local host sends a packet | `raw`, `mangle`, `nat`, `filter` | Egress filtering, connection marking |
| **`POSTROUTING`** | The packet is about to leave any interface | `mangle`, `nat` | SNAT (masquerade), outbound NAT |

The **`FORWARD` hook** is the one that catches everyone with Docker. A packet that arrives destined for a port published by `docker run -p 8080:80` is **not** addressed to the host — it is addressed to the container's IP, which the host routes to via the `docker0` bridge. So it hits `PREROUTING` (Docker's DNAT rule rewrites the destination), then `FORWARD` (Docker's forward rules, which accept by default), and never touches `INPUT` (where `ufw`'s rules live). The full mechanism is §5.1.

### The Rule Tables and Chain Types (the `filter`/`nat`/`mangle`/`raw` Decomposition)
The hooks are the entry points; the **tables** are what the rules are organized into, and each table exists at only some hooks:

- **`filter`** — the accept/drop/reject table. This is where 95% of firewall rules live. It exists at `INPUT`, `FORWARD`, `OUTPUT`.
- **`nat`** — the address/port rewrite table. `DNAT` (destination NAT) is at `PREROUTING`; `SNAT`/`MASQUERADE` (source NAT) is at `POSTROUTING`. It exists at `PREROUTING`, `INPUT`, `OUTPUT`, `POSTROUTING` (`OUTPUT` NAT DNATs locally generated traffic; `INPUT` NAT does SNAT on traffic to the host; both are rare but real).
- **`mangle`** — header modification (TTL, TOS, mark, TCP options). Rarely used in application firewalls; heavily used by networking equipment and some K8s setups. Exists at all five hooks.
- **`raw`** — the "before connection tracking" table. Used to set `NOTRACK` on connections you do not want in conntrack (e.g., a high-throughput DNS server, a VXLAN tunnel). Exists at `PREROUTING`, `OUTPUT`.
- **`security`** — the SELinux/MAC label check table. Used by SELinux for packet labeling (`secmark`). Exists at `INPUT`, `FORWARD`, `OUTPUT`.

The priority order at each hook (when multiple tables are attached to the same hook) is `raw` → `mangle` → `nat` → `filter` → `security`. A packet that `raw` accepts still gets `mangle`'d, `nat`'d, `filter`ed, and `security`-checked; a packet that `raw` `DROP`s is gone. This ordering is why `raw` is the "before anything" table and `filter` is the "the actual firewall" table.

### `nftables` vs. `iptables`: the Kernel Reality
On distributions that ship `iptables-nft` as the default `iptables` (RHEL 8+, Debian 10+, Ubuntu 20.10+), **both `nft` and `iptables` operate on the same kernel subsystem** — the `nf_tables` framework (in the kernel since 3.13). `iptables-nft` is a userspace compatibility layer that translates the iptables syntax into native nft rules at load time. The two consequences:

- **`nft list ruleset` shows everything; `iptables -L` shows only the tables that were created through `iptables-nft`.** Rules added with `iptables` appear in both (with different syntax). Native nft tables do **not** appear in `iptables -L` at all — including `firewalld`'s own `table inet firewalld` on RHEL 8+. So on a RHEL host `iptables -L` can look empty while firewalld is filtering everything.
- **`iptables-legacy`** is a different userspace tool that talks to the *old* kernel `ip_tables`/`ip6_tables` subsystems (still present for compatibility on some distros, but deprecated). A host where `iptables -V` shows `iptables v1.8.x (legacy)` is on the old subsystem; one that shows `iptables v1.8.x (nf_tables)` is on the compatibility layer over nft. The `update-alternatives --config iptables` (Debian/Ubuntu) switches between them, and a `iptables` that shows empty rules while `nft list ruleset` shows hundreds is usually the "legacy vs. nft" mismatch — the admin is looking at the wrong one.

The **`iptables-nft`** translation is real but not perfect: it maps iptables tables to nft tables (`filter` → `filter`, `nat` → `nat`, etc.), chains to chains, and rules to rules, but some iptables-specific extensions and options do not have a direct nft equivalent, and the compatibility layer has to emulate them. A rule that works in `iptables-legacy` may error under `iptables-nft` with `Extension ... not supported`, and the fix is to use the `nft` syntax directly.

### The Flow for a Locally-Destined Packet (the `INPUT` path)
For a packet that arrives at the host and is destined for a local service (e.g., an SSH connection to port 22):

```
  wire → PREROUTING (raw → mangle → nat) → routing decision → INPUT (mangle → filter → security) → local process
                                                                     ▲
                                                                     │
                                                     THIS is where firewalld/ufw filter
```

Every rule the admin adds with `firewall-cmd --add-service=ssh` or `ufw allow 22/tcp` is (eventually) in the `filter` table at the `INPUT` hook. A packet that `INPUT`'s `filter` drops never reaches the process; a packet that `INPUT`'s `filter` accepts goes on to the socket the process is listening on. The socket's own `ss -tulpn` check is a *separate* gate: a process that is not listening on the port refuses the connection even if the firewall allows it, and the error is `Connection refused` (RST) rather than the timeout that a firewall drop produces.

### The Flow for a Forwarded Packet (the `FORWARD` path)
For a packet that arrives at the host and is destined for another host (a container, a VM, a VPN peer, a K8s pod):

```
  wire → PREROUTING (raw → mangle → nat) → routing decision → FORWARD (mangle → filter) → POSTROUTING (mangle → nat) → wire
                                                                  ▲
                                                                  │
                                                       THIS is where Docker/K8s rules live
```

The `FORWARD` path is the one that makes `ufw` on a Docker host feel broken, because `ufw`'s rules live in `INPUT` and `FORWARD` *may or may not* be filtered depending on how `ufw` is configured (the default `ufw` config does add a `FORWARD` rule, but Docker's own `FORWARD` rules are appended *after* it, and the `DOCKER-USER` chain is the correct place to add user rules). The full explanation is §5.1.

### The Flow for a Locally-Originated Packet (the `OUTPUT` path)
For a packet the host itself sends (an `apt update`, a `curl` from a cron job, an outgoing `ssh`):

```
  local process → OUTPUT (raw → mangle → nat → filter → security) → routing decision → POSTROUTING (mangle → nat) → wire
```

`OUTPUT` filtering is rare on servers (the "allow all outgoing" default is the common policy), but it is the correct place for egress filtering — blocking a compromised service from calling out to the internet, allowing only the specific destinations it needs. The Docker daemon, the container runtime, and most package managers set their own outbound rules; egress filtering has to account for them or it will break the build. The `curl` from a cron job that "cannot reach the internet" is often an `OUTPUT` drop rule the admin added months ago for security and forgot.

---

## 2. RHEL / Rocky / AlmaLinux: `firewalld` & `firewall-cmd` (RHCSA Core!)

**`firewalld`** groups interfaces and source IP subnets into **Zones** (`public`, `trusted`, `internal`, `dmz`, `drop`, `block`) and supports **two separate rule sets**:
- **Runtime configuration (default):** Active immediately in RAM, **wiped on reboot or `firewall-cmd --reload`**.
- **Permanent configuration (`--permanent`):** Saved to XML in `/etc/firewalld/zones/*.xml`, **NOT active in RAM until `firewall-cmd --reload` runs!**

### Complete `firewall-cmd` Exam & Production Playbook
```bash
# 1. Check daemon health, default zone, and all active rules in the active zone:
sudo firewall-cmd --state
sudo firewall-cmd --get-default-zone
sudo firewall-cmd --list-all

# 2. Allow a named service (from /usr/lib/firewalld/services/*.xml) or custom TCP/UDP port persistently:
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --permanent --add-port=8080/tcp
sudo firewall-cmd --permanent --add-port=51820/udp

# 3. Restrict sensitive ports (SSH, PostgreSQL, Prometheus metrics) to a specific trusted CIDR subnet via Rich Rules!
sudo firewall-cmd --permanent --zone=public \
  --add-rich-rule='rule family="ipv4" source address="10.0.50.0/24" port protocol="tcp" port="5432" accept'

# 4. Or assign an entire internal subnet to the 'trusted' zone:
sudo firewall-cmd --permanent --zone=trusted --add-source=10.240.0.0/16

# 5. Port forwarding (DNAT) — redirect port 80 to a local app on port 8080 (no toaddr = same host, no masquerade needed):
sudo firewall-cmd --permanent --add-forward-port=port=80:proto=tcp:toport=8080
#    Forwarding to ANOTHER host needs toaddr= and usually --add-masquerade (see below)

# 6. CRITICAL: Reload runtime firewall from --permanent XML and verify!
sudo firewall-cmd --reload
sudo firewall-cmd --list-all
```

### The Two Rule Sets, and the Two Commands That Bridge Them
The single most common `firewalld` bug is the **runtime vs. permanent split**, and the fix is understanding that they are two separate databases:

| Command | Effect on runtime | Effect on permanent (`--permanent`) | When to use |
| :--- | :--- | :--- | :--- |
| `firewall-cmd --add-port=8080/tcp` | ✓ Added to runtime | ✗ Unchanged | Temporary change, or the first step of a "test then commit" |
| `firewall-cmd --add-port=8080/tcp --permanent` | ✗ Unchanged | ✓ Added to XML | The standard persistent change, but **does not take effect** until `--reload` |
| `firewall-cmd --reload` | ✓ **Reset from XML** — any runtime-only change is **lost** | ✗ Unchanged | The mandatory step after `--permanent` |
| `firewall-cmd --runtime-to-permanent` | ✗ Unchanged | ✓ **Copies the current runtime to XML** | After testing a set of changes in runtime and confirming they work |
| `firewall-cmd --complete-reload` | ✓ Reset from XML + **conntrack table flushed** | ✗ Unchanged | After a change that requires dropping existing connections (rare) |

The **`--runtime-to-permanent`** command is the one that resolves the "I made a change and it worked but forgot `--permanent` and it will not survive reboot" bug. The workflow is:

```bash
# Test mode: add rules to runtime only, verify they work:
sudo firewall-cmd --add-service=http
sudo firewall-cmd --add-port=8080/tcp
# ... test with curl / nc from another host ...

# Once verified, commit the working runtime to permanent:
sudo firewall-cmd --runtime-to-permanent

# Verify:
sudo firewall-cmd --list-all                  # runtime
sudo firewall-cmd --permanent --list-all      # permanent (should match now)
```

The `--reload` after `--permanent` is the other half of the trap: **`--permanent --add-port` does not make the port open *now***. The `firewall-cmd --list-all` (without `--permanent`) does not show the port, and the packet is still being dropped, and the operator runs the same `--add-port` again thinking it did not work — and now the rule is in the permanent XML twice. The correct verification always pairs the two commands:

```bash
# Make a permanent change and reload in the same step:
sudo firewall-cmd --permanent --add-port=8080/tcp && sudo firewall-cmd --reload

# Verify both views match:
diff <(firewall-cmd --list-all) <(firewall-cmd --permanent --list-all)
```

### Zones, in Order of Trust
`firewalld`'s zone model is a **trust ladder** — the higher the zone, the less it filters. Every interface and every source subnet is assigned to exactly one zone (the most specific match wins):

| Zone | Default target | What it means | Typical use |
| :--- | :--- | :--- | :--- |
| **`drop`** | `DROP` | Silent drop of everything except established | The "known-bad" zone for a subnet you want to block entirely |
| **`block`** | `REJECT` | Reject (with ICMP unreachable) everything except established | Slightly more polite than `drop` for a "deny" zone |
| **`public`** | `default` (unmatched incoming is rejected with ICMP `host-prohibited`; ICMP itself is allowed) | **The default zone** — everything not matching a more specific rule | The internet-facing interface on a server |
| **`external`** | Masquerade, with explicit allows | For NAT gateways — masquerades outgoing, filters incoming | A gateway that does NAT for an internal network |
| **`internal`** | `default`, with more permissive defaults | Same filtering as `public` but a different default set | Internal network interface on a gateway |
| **`dmz`** | `default`, with even more explicit allows | For DMZ hosts that should only see specific services | A public web server separated from the rest |
| **`trusted`** | `ACCEPT` | **Everything is accepted** — no filtering | The management network, a bastion's internal interface, `lo` |

The **default zone** (`--get-default-zone`) applies to any interface that has not been explicitly assigned. On a fresh RHEL/Rocky install, that is `public`, which is what the `firewall-cmd --add-service` commands operate on unless you pass `--zone=<other>`. A command run as `sudo firewall-cmd --add-service=http` is `sudo firewall-cmd --zone=public --add-service=http` on a default install, which is a common source of "I added the rule to the wrong zone."

The zones that commonly need explicit assignment:

```bash
# Move an interface to a different zone:
sudo firewall-cmd --permanent --zone=internal --change-interface=ens4

# Move a source subnet to a zone (a source-based match — every packet from this subnet gets the zone's rules):
sudo firewall-cmd --permanent --zone=trusted --add-source=10.240.0.0/16

# What's currently where:
sudo firewall-cmd --get-active-zones
sudo firewall-cmd --get-zone-of-interface=ens5
sudo firewall-cmd --zone=public --list-sources
```

### Services vs. Ports, and the Service XML Files
`firewall-cmd --add-service=foo` reads `/usr/lib/firewalld/services/foo.xml` — a small XML file that declares one or more (port, protocol) pairs:

```xml
<?xml version="1.0" encoding="utf-8"?>
<service>
  <short>SSH</short>
  <description>Secure Shell</description>
  <port protocol="tcp" port="22"/>
</service>
```

The advantage over `--add-port=22/tcp` is **semantic** — the rule is named ("ssh") and the port number can be changed once in the XML (or by a package upgrade) without editing every `firewall-cmd` invocation. The `firewall-cmd --list-services` output shows the named services; `--list-ports` shows the raw ports. Both are in the active rule set, and `--add-service=ssh --add-port=22/tcp` adds the same allow twice (harmless, but redundant).

The services that ship with `firewalld` on RHEL 9 (`ls /usr/lib/firewalld/services/`): `ssh`, `http`, `https`, `cockpit`, `dhcpv6-client`, `samba`, `mdns`, `postgresql`, `mysql`, `redis`, `prometheus`, and dozens more. A custom service is a file in `/etc/firewalld/services/` (the admin's directory, which shadows `/usr/lib`), created with `firewall-cmd --new-service=<name> --permanent` and populated with `--add-port` on the service.

### Rich Rules: the Escape Hatch for Complex Logic
A "rich rule" is `firewalld`'s syntax for a rule that the simple `--add-port`/`--add-service` cannot express — source restrictions, logging, rate limiting, ICMP type filtering, destination restrictions:

```bash
# Allow port 5432 only from a specific subnet:
sudo firewall-cmd --permanent --zone=public --add-rich-rule='
  rule family="ipv4"
  source address="10.0.50.0/24"
  port protocol="tcp" port="5432"
  accept
'

# Allow SSH, but log and rate-limit it:
sudo firewall-cmd --permanent --zone=public --add-rich-rule='
  rule family="ipv4"
  service name="ssh"
  log prefix="SSH: " level="info"
  limit value="10/m"
  accept
'

# Reject a specific bad subnet (with an ICMP response, so it is not silent):
sudo firewall-cmd --permanent --zone=public --add-rich-rule='
  rule family="ipv4"
  source address="198.51.100.0/24"
  reject
'

# Block ping for everyone (zone-wide), then allow echo-request from one subnet (rich rules are checked first):
sudo firewall-cmd --permanent --zone=public --add-icmp-block=echo-request
sudo firewall-cmd --permanent --zone=public --add-rich-rule='
  rule family="ipv4"
  source address="10.0.0.0/8"
  icmp-type name="echo-request"
  accept
'
```

The rich-rule grammar (from `man firewalld.richlanguage`) is:

```
rule [family="ipv4|ipv6"]
     [source [NOT] address="address[/mask]"|mac="mac-address"|ipset="ipset"]
     [destination [NOT] address="address[/mask]"]
     [service name="service"|port port="port" protocol="tcp|udp"|protocol value="protocol"|icmp-block name="icmptype"|icmp-type name="icmptype"|masquerade]
     [log [prefix="prefix text"] [level="emerg|alert|crit|err|warning|notice|info|debug"]]
     [audit]
     [action]
```

The `action` is `accept`, `reject [type=...]`, `drop`, or `mark`. The `log` and `audit` are optional modifiers that log the packet before the action is applied — which is the correct way to see why a rule matched (or did not) without `nft monitor` (see §4).

The `--list-rich-rules` output is the XML form of every rich rule in a zone, which is what `firewall-cmd --permanent --zone=public --list-rich-rules` shows.

### Port Forwarding and Masquerade
Port forwarding in `firewalld` is DNAT, and it requires `masquerade` on the **same zone** to work for the return traffic:

```bash
# Forward external 80 to internal 10.0.50.10:8080:
sudo firewall-cmd --permanent --zone=public --add-forward-port=port=80:proto=tcp:toport=8080:toaddr=10.0.50.10
sudo firewall-cmd --permanent --zone=public --add-masquerade
sudo firewall-cmd --reload
```

The `--add-masquerade` is the SNAT that makes the return path work: the forwarded packet arrives at `10.0.50.10:8080` with the **client's** source IP, and if the internal host's default gateway is *not* this firewall, the reply goes back to the client directly (asymmetric routing, which the client drops because the reply comes from the wrong address). Masquerade rewrites the source to the gateway's IP, so the reply comes back to the gateway, which reverses the DNAT and forwards it to the client. Without masquerade, the forward works for the first packet and fails for the reply. If the firewall already *is* the internal host's default gateway, masquerade is not needed, because replies come back through it anyway.

There is one option, `--add-forward-port`, with two forms: **with `toaddr=`** it forwards to another host (needs IP forwarding, which firewalld turns on with masquerade, plus usually masquerade itself); **without `toaddr=`** it is a local redirect to another port on the same host, and needs neither.

### Panic Mode and Lockdown Mode
Two `firewalld` features worth knowing for incident response:

- **`firewall-cmd --panic-on`** — drops **all** packets, immediately, regardless of zone. The "I am being attacked and I need to stop everything now" button. Re-enable with `firewall-cmd --panic-off`. It is not saved in the permanent configuration, so a reboot clears it, which is the right behavior for an emergency toggle. **Over SSH it also cuts your own session**, so only use it from a console.
- **`firewall-cmd --lockdown-on`** — restricts which *programs and users* may change firewalld over D-Bus to those listed in `/etc/firewalld/lockdown-whitelist.xml` (by command line, SELinux context, user name or UID). The "I do not want other applications on this host to open ports" control. It is enforced by firewalld, not the kernel — a `nft` command or a direct `iptables` still bypasses it.

Both are temporary, and both are in the "for the duration of the incident" category, not the "for the life of the host" category.

### `firewalld` Direct Rules and the `nft` Bridge
`firewalld` has a "direct interface" (`firewall-cmd --direct`) that lets an admin add raw `iptables` rules through `firewalld`'s management, so that `firewall-cmd --reload` does not wipe them:

```bash
# Add a raw iptables rule through firewalld:
sudo firewall-cmd --permanent --direct --add-rule ipv4 filter INPUT 0 -p tcp --dport 8443 -j ACCEPT

# List the direct rules:
sudo firewall-cmd --permanent --direct --get-all-rules
```

The direct interface is **deprecated** in favor of rich rules and native nftables, and the `firewalld` documentation recommends using rich rules for anything a rich rule can express. It exists for the case where a vendor's installer drops `iptables` rules directly (Kubernetes' kube-proxy, some monitoring agents, some VPNs) and you need those rules to survive `firewall-cmd --reload`. The modern equivalent is to put those rules in a separate `nft` table (see §4) that `firewalld` does not manage, and the `firewalld` "policy objects" (firewalld 0.9+) are the newer declarative form.

### Logging `firewalld` Decisions
`firewalld` does not log by default (which is correct — a busy host would log every packet). The ways to see what it is doing:

```bash
# Add a log rule before the action (rich rule):
sudo firewall-cmd --permanent --zone=public --add-rich-rule='
  rule family="ipv4" source address="203.0.113.0/24"
  log prefix="FIREWALL-DROP: " level="info"
  drop
'

# Or turn on firewalld's own logging (drops become syslog entries):
sudo firewall-cmd --set-log-denied=all     # log all denied packets
sudo firewall-cmd --set-log-denied=unicast # log only unicast denied
sudo firewall-cmd --set-log-denied=off     # the default

# Packet logs come from the kernel, not the firewalld unit:
sudo journalctl -k --since "5 minutes ago" | grep -E 'FIREWALL-DROP|_REJECT|_DROP'
# log-denied lines carry prefixes like "filter_IN_public_REJECT: "
```

`--set-log-denied=all` is the diagnostic to turn on *during* an incident ("which rule is dropping this traffic") and turn off after; leaving it on fills the journal and slows the host under attack.

---

## 3. Ubuntu / Debian: `UFW` (Uncomplicated Firewall)

> [!danger] Always Allow SSH (`22/tcp`) BEFORE Enabling `UFW`!
> `UFW` defaults to **`deny incoming`**. If you run `sudo ufw enable` on a cloud VM before running `sudo ufw allow OpenSSH`, you will immediately sever your SSH connection!

```bash
# 1. Set secure default policies and permit SSH first:
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH

# 2. Allow HTTP/HTTPS and restrict PostgreSQL (5432) strictly to your app subnet:
sudo ufw allow 80,443/tcp
sudo ufw allow from 10.0.10.0/24 to any port 5432 proto tcp

# 3. Rate-limit SSH against brute-force attacks (drops IPs attempting >6 connections in 30s):
sudo ufw limit 22/tcp

# 4. Enable UFW and inspect numbered rules (makes deleting rule #3 trivial via 'sudo ufw delete 3'!):
sudo ufw enable
sudo ufw status numbered
```

### The "Allow SSH First" Sequence, and Why It Is Not Optional
`ufw enable` writes the rules and turns on the `INPUT` filtering immediately. On a cloud VM, the SSH session that ran the command is already established, so it keeps working (`ESTABLISHED` traffic is allowed by `ufw`'s default rules) — but the *next* SSH connection from the same address hits the new `deny incoming` and is dropped. If the operator's next action is to open a new terminal to fix the mistake, they cannot, and the only recovery is the cloud provider's console (serial, VNC, or whatever out-of-band access the provider offers).

The sequence that prevents this:

```bash
# 1. Always check what is already allowed:
sudo ufw status verbose

# 2. Allow SSH BEFORE enabling (the order matters only when enabling for the first time):
sudo ufw allow OpenSSH          # or: sudo ufw allow 22/tcp

# 3. Add the rest of the rules:
sudo ufw allow 80,443/tcp
sudo ufw allow from 10.0.10.0/24 to any port 5432 proto tcp

# 4. Enable last:
sudo ufw enable

# 5. Verify from a *separate* terminal (do not close the current one):
ssh <host> 'sudo ufw status numbered'
```

The `ufw allow OpenSSH` form (vs. `ufw allow 22/tcp`) reads the application profile from `/etc/ufw/applications.d/openssh-server` (or the equivalent), which allows all the ports the service needs (which on most systems is just 22, but on some is 22 and a few others). The `ufw app list` shows the application profiles; `ufw app info <name>` shows the ports a profile declares.

### Default Policies and the Directional Model
`UFW` has three default policies, each set per-direction:

| Policy | `ufw default deny incoming` | `ufw default allow incoming` | `ufw default reject incoming` |
| :--- | :--- | :--- | :--- |
| **incoming** — packets to the host | Drop (silent) | Allow (no filtering) | Reject (with ICMP) |
| **outgoing** — packets from the host | Drop (rare; breaks everything) | **Allow** (the standard) | Reject |
| **routed** — packets the host forwards | Drop (the secure default) | Allow | Reject |

The `incoming deny / outgoing allow` combination is the standard server profile: nothing comes in unless explicitly allowed, everything goes out by default. The `incoming deny / outgoing deny` combination is the egress-filtered profile — nothing goes out either, and every destination has to be explicitly allowed. It is the correct profile for a high-security host (a PCI-scoped machine, an admin bastion), and it breaks `apt update`, `pip install`, `curl` to any undocumented endpoint, and every automated tool the admin did not think to allow. The `apt` case is the most common: `apt update` needs `deb.debian.org:80/443`, which is not in the default egress allow list of a strict egress filter, and the failure looks like "the repository is down" rather than "the firewall is dropping it."

### Application Profiles (`ufw app`)
`ufw app list` shows the profiles in `/etc/ufw/applications.d/` — the Debian/Ubuntu equivalent of `firewalld`'s services:

```bash
sudo ufw app list
# Available applications:
#   Nginx Full
#   Nginx HTTP
#   Nginx HTTPS
#   OpenSSH

sudo ufw app info "Nginx Full"
# Profile: Nginx Full
# Title: Web Server (Nginx, HTTP + HTTPS)
# Description: Small, but very powerful and efficient web server
# Ports:
#   80,443/tcp
```

The advantage is the same as `firewalld`'s services: a named rule that is easier to read in `ufw status` and that a package can install/remove. The `ufw app update <name>` and `ufw app default <policy>` are the maintenance commands, and the `ufw app update --add-new <name>` allows new profiles to be applied automatically on package install.

### Rate Limiting (`ufw limit`), and What It Actually Does
`ufw limit <port>` is a rate limit, not a "block the IP forever" control. The mechanism: `ufw` uses the iptables **`recent`** match to remember each source address, and a 6th new connection from the same source within **30 seconds** is logged (`[UFW LIMIT BLOCK]`) and **rejected**:

```bash
sudo ufw limit 22/tcp
# The resulting rules, visible in `iptables -nL ufw-user-input`:
# ... tcp dpt:22 ctstate NEW recent: SET name: DEFAULT side: source
# ... tcp dpt:22 ctstate NEW recent: UPDATE seconds: 30 hit_count: 6 ... -> ufw-user-limit (LOG + REJECT)
```

The important caveats:

- **6 connections per 30 seconds** is the default. That is `1 connection every 5 seconds`, which is fine for an interactive SSH user and too restrictive for a legitimate script that opens 10 connections in a burst. The `--limit` value is not configurable through `ufw` (it is a built-in rate); for a different rate, use `iptables`/`nft` directly.
- **It limits *connections*, not *packets*.** A brute-force that tries 5 passwords per connection is not rate-limited; a brute-force that opens a new connection per attempt is. The SSH daemon's own `MaxAuthTries` (default 6) limits password attempts *per connection*; `ufw limit` limits *connections per source*.
- **It does not block the IP.** After the limit is hit, the source is throttled, not banned. For a permanent ban, the tool is `fail2ban`, not `ufw limit`.

The `ufw limit` is the right "cheap and cheerful" control for a small server. For a fleet, `fail2ban` (which can drive `ufw` rules via `action = ufw`) or a WAF/CDN is the correct scale.

### Numbered Rules and Safe Deletion
`ufw status numbered` shows each rule with a number; `ufw delete <number>` removes it:

```bash
sudo ufw status numbered
# Status: active
#
#      To                         Action      From
#      --                         ------      ----
# [ 1] OpenSSH                    ALLOW IN    Anywhere
# [ 2] 80,443/tcp                 ALLOW IN    Anywhere
# [ 3] 5432/tcp                   ALLOW IN    10.0.10.0/24
# [ 4] OpenSSH (v6)               ALLOW IN    Anywhere (v6)

sudo ufw delete 3
```

The **numbering is by position**, and deleting a rule renumbers the rest — so `ufw delete 3` followed by `ufw delete 3` deletes rules 3 and 4, not 3 twice. The safe pattern is to `status numbered`, note the rule, delete it, and re-check:

```bash
sudo ufw status numbered
sudo ufw delete <the-number-you-just-saw>
sudo ufw status numbered    # verify
```

The `ufw delete allow 22/tcp` (delete by rule spec) is the safer form for scripts, because it does not depend on the current number. `ufw --dry-run delete 3` prints what would be deleted without doing it — the `--dry-run` flag is available on all `ufw` mutating commands.

### `ufw` Logging
`ufw`'s logging is `low` by default (`LOGLEVEL=low` in `/etc/ufw/ufw.conf`). The levels:

```bash
sudo ufw logging on          # low (default level)
sudo ufw logging low
sudo ufw logging medium
sudo ufw logging high
sudo ufw logging full
sudo ufw logging off
```

The levels control what is logged and the verbosity. `low` logs blocked packets that hit the default policy plus packets matching rules with logging, rate-limited; `medium` adds invalid and new allowed connections; `high` logs all packets (rate-limited); `full` is `high` without the rate limit and will fill the disk on a busy host.

The log lines come from the kernel, so they are in `journalctl -k`; on Ubuntu, rsyslog also copies them to `/var/log/ufw.log`. The log line has the `UFW BLOCK` / `UFW ALLOW` prefix and the packet's fields, which is what you grep for:

```bash
sudo journalctl -k | grep 'UFW BLOCK'
sudo grep 'UFW BLOCK' /var/log/ufw.log
```

The log line does **not** name the rule that matched; it gives `SRC=`, `DST=`, `PROTO=`, `DPT=` and the interface, which you then compare with `ufw status numbered`.

### `ufw` and the Docker/Container Bypass
`ufw` filters the `INPUT` chain. Containers on a Docker host are reached via the `FORWARD` chain (see §1 and §5.1), which `ufw`'s default rules do **not** filter for the container's published ports. The full explanation and the fix are in §5.1; the summary is that `ufw` alone does **not** protect a Docker-published port, and the admin has to either bind to `127.0.0.1` or add rules to `DOCKER-USER`.

---

> [!lab] Lab `firewall-open`: Open only what the server needs [VM]
> Allow SSH, HTTP, HTTPS and port 8443/tcp, and nothing else that is not needed (on AlmaLinux, drop the default `cockpit` service). The change must survive a reload and a reboot.
>
> Needs the full VM: containers share the host's firewall. Runs on AlmaLinux (firewalld) by default; `LAB_MACHINE=ubuntu` gives the UFW version.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up rhel   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup firewall-open
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check firewall-open
> ```
>
> - [ ] Lab `firewall-open` passed

## 4. Inspecting Raw Kernel Rules (`nft` & `iptables`)

When troubleshooting [[Kubernetes Basics|Kubernetes]] `kube-proxy` CNI rules, [[Containers|Docker]] NAT chains, or complex routing issues where high-level wrappers obscure what the kernel is actually doing, inspect the kernel tables directly:

```bash
# 1. Dump the ENTIRE active kernel nftables ruleset (unified IPv4 + IPv6 + NAT + forward chains):
sudo nft list ruleset

# 2. Legacy iptables inspection (always pass '-n -v -L --line-numbers' so DNS lookups don't stall output!):
sudo iptables -nvL --line-numbers
sudo iptables -t nat -nvL --line-numbers
```

### What Each Command Shows
`nft list ruleset` is the **single source of truth** — the entire kernel state, all tables, all chains, all rules, in one output. On a Docker host, that output is hundreds of lines (Docker's `nat` and `filter` tables, `firewalld`'s or `ufw`'s tables, the Kubernetes node's tables if it is a worker, the CNI plugin's tables, plus the user's own). The full output is the "what is actually happening" view.

The `nft` command's subcommands, and when each is the right one:

| Command | Shows | When to use |
| :--- | :--- | :--- |
| `nft list ruleset` | The entire ruleset | "Show me everything" — the default diagnostic |
| `nft list tables` | Just the table names | "What subsystems have rules installed" — Docker, firewalld, kube-proxy, CNI, the user |
| `nft list table <family> <table>` | One table | "Show me the Docker rules" |
| `nft list chain <family> <table> <chain>` | One chain | "Show me the INPUT chain" |
| `nft list ruleset -a` | The ruleset with rule handles (`# handle N`) | "Which rule do I delete?" — the handle is what `nft delete rule` wants |
| `nft list ruleset` (rules with `counter`) | Packet and byte counts per rule (`-s`/`--stateless` would *hide* them) | "Which rule is matching this traffic?" — the counter tells you |
| `nft list ruleset -n` | The ruleset with numeric addresses (no DNS/port lookup) | "Fast output, no reverse lookups" — the `-n` flag is the "do not resolve" flag |
| `nft monitor trace` | Live trace of packets through the ruleset (in a separate terminal) | "Why is this specific packet being dropped?" — the trace + `nft -j` trace of a specific packet |
| `nft -j list ruleset` | The ruleset in JSON | Scripting; the `nft --json` output is stable and machine-readable |

The `-a` flag (handles) and the `counter` statement are the two things that turn the ruleset from "a wall of text" into "an answer." The counter on each rule shows the packet and byte counts that matched — a rule with a counter of 0 is a rule that is not matching anything (wrong rule, wrong chain, or the traffic is not reaching it). The handle is the stable identifier for `nft delete rule <family> <table> <chain> handle <N>` and `nft insert rule`/`nft add rule` with an explicit position.

### The `iptables` Compatibility Commands
`iptables -nvL` (no DNS lookups, verbose, list) is the classic view. The flags and why each matters:

- **`-n`** — numeric output. Without it, `iptables` does reverse DNS on every IP and service lookup on every port, which on a busy host with a slow resolver turns the command into a multi-minute hang. **Always pass `-n`.**
- **`-v`** — verbose: packet and byte counters, the input/output interfaces, the rule's own counters. Without it, the output is just the rule spec.
- **`-L`** — list. The `-L` alone shows the `filter` table's chains (INPUT, FORWARD, OUTPUT); `-t <table>` shows a different table.
- **`--line-numbers`** — the rule number within the chain. This is the number `iptables -D <chain> <number>` uses, so it is the "how do I delete this rule" answer.

The **`-t nat`** form shows the `nat` table (DNAT, SNAT, MASQUERADE, the Docker rules), and **`-t mangle`** shows the `mangle` table. The default is `-t filter`, which is why a `iptables -L` that shows nothing can coexist with a `iptables -t nat -L` that shows dozens of Docker rules.

The **`iptables-save`** form is the "dump to a re-loadable format" command:

```bash
sudo iptables-save > /tmp/iptables.txt       # the whole ruleset, in restore format
sudo iptables-save -t nat                    # just the nat table
sudo iptables-restore < /tmp/iptables.txt    # re-load it
```

`iptables-save` is the format the distro's `iptables-persistent` (Debian/Ubuntu) uses to reload rules at boot, and the format a backup should capture before a change. On a `nft`-native host, `nft list ruleset > /tmp/nft.txt` and `nft -f /tmp/nft.txt` is the equivalent.

### `nft` Syntax Basics (Writing Rules Directly)
When `firewall-cmd` and `ufw` are not the right layer (a Kubernetes node, a container host, a complex NAT setup), writing `nft` rules directly is the correct form. The minimal syntax:

```bash
# A table is a container for chains; a chain is a list of rules attached to a hook.
# This example creates a filter table with an INPUT chain that allows SSH, HTTP, HTTPS and drops the rest:

sudo nft add table inet my_filter
sudo nft add chain inet my_filter input { type filter hook input priority 0\; policy drop\; }
sudo nft add rule inet my_filter input tcp dport 22 accept
sudo nft add rule inet my_filter input tcp dport { 80, 443 } accept
sudo nft add rule inet my_filter input ct state established,related accept
sudo nft add rule inet my_filter input iif lo accept
sudo nft add rule inet my_filter input counter drop
```

The syntax components:

- **`inet`** — the family, which covers IPv4 *and* IPv6 in one table. `ip`/`ip6` are the family-specific versions; `inet` is the modern default.
- **`my_filter`** — the table name. Custom tables are conventionally prefixed (`my_`) so they are distinguishable from Docker's `filter` and `firewalld`'s `firewalld`.
- **`add chain ... { type filter hook input priority 0; policy drop; }`** — the chain type (`filter`), the hook (`input`), the priority (0 is the standard; lower runs first, higher runs after), and the default policy (`drop`).
- **`tcp dport 22 accept`** — the rule. The verdicts are `accept`, `drop`, `reject`, `jump <chain>`, `goto <chain>`, `return`, `queue`, `continue` (continue evaluating the current chain after a non-terminal verdict — used with counters).
- **`{ 80, 443 }`** — an anonymous set. The named form is `nft add set inet my_filter services { type inet_service\; }` then `nft add element inet my_filter services { 80, 443 }`, and `tcp dport @services accept` (the `@` is the set reference). Named sets are the nftables replacement for `ipset`, and they are how a blocklist of thousands of IPs is efficient.
- **`ct state established,related`** — the conntrack match. The `ct` keyword is the connection tracking module, and the states are `new`, `established`, `related`, `invalid`, `untracked`. The `established,related accept` is the stateful rule that lets return traffic through; without it, every reply packet would be dropped and no connection would complete.

The **priority order** at a hook when multiple chains are attached: `nft` runs them in priority order. A `drop` anywhere is final, but an `accept` only ends *that* base chain; a later chain at the same hook can still drop the packet. That is why a packet has to be accepted by every table (firewalld's, Docker's, yours) to get through. This is also why Docker's rules in the `FORWARD` hook can accept traffic that `ufw`'s rules in the `INPUT` hook would have dropped — the two chains are at different hooks and different priorities, and the traffic goes through `FORWARD`, not `INPUT`).

### Tracing a Specific Packet with `nft`
The `nft monitor trace` command (with a `meta nftrace set 1` rule) shows the exact path of a packet through the ruleset — which chains it entered, which rules matched, and which verdict each produced:

```bash
# Terminal 1: start the trace listener:
sudo nft monitor trace

# Terminal 2: a separate table whose chain runs before everything else (priority -350) marks the packets to follow:
sudo nft add table inet trace
sudo nft add chain inet trace pre '{ type filter hook prerouting priority -350; }'
sudo nft add rule inet trace pre ip saddr 203.0.113.42 tcp dport 8080 meta nftrace set 1
# Clean up afterwards: sudo nft delete table inet trace

# Terminal 1 now shows the packet's path through every matching rule.
```

The trace output is the definitive "why is this packet being dropped" — it is the `strace` of the firewall, and it is the tool for the packet that the rules say should be allowed and is not.

### `nft` and `iptables` Coexistence (the "Two Views" Bug)
On a host where some tools use `iptables` and some use `nft`, there are two ways to see an incomplete picture: native nft tables never show in `iptables -L`, and rules loaded by `iptables-legacy` never show in `nft list ruleset`. The check:

```bash
# Which implementation is the iptables binary?
iptables -V
# iptables v1.8.10 (nf_tables)   ← talks to the nft subsystem (the modern default)
# iptables v1.8.10 (legacy)      ← talks to the old xtables subsystem (deprecated)

# Which alternative is selected (Debian/Ubuntu)?
update-alternatives --display iptables

# Which tables exist, and who made them?
sudo nft list tables          # e.g. inet firewalld, ip filter, ip nat (the last two from iptables-nft)
sudo iptables-legacy -L -n 2>/dev/null   # anything here is invisible to nft
```

A host where `iptables -L` is empty but traffic is clearly filtered is usually running firewalld or a hand-written nft ruleset in native tables: look with `nft list ruleset`. The opposite case, rules in `iptables-legacy` that `nft` cannot see, comes from mixing a legacy binary with nft-based tools; on Debian/Ubuntu `update-alternatives --set iptables /usr/sbin/iptables-nft` makes every tool use the same backend. Running both backends at once is unsupported: a packet then has to pass both rule sets.

---

## 5. Production Gotchas You Will Stumble Upon at Work

### 1. The Infamous Docker / Podman `UFW` Bypass Security Trap!
- When you run `docker run -p 5432:5432 postgres` on an Ubuntu host with `UFW` enabled (`deny incoming`), **external attackers on the internet can STILL connect directly to port `5432`**!
- **Why?** Docker inserts `DNAT` and `DOCKER-USER` rules into the Netfilter **`FORWARD`** chain, bypassing `UFW`'s `INPUT` chain completely!
- **Fixes:**
  1. Bind container ports explicitly to localhost (`-p 127.0.0.1:5432:5432`) when fronted by a local reverse proxy, OR
  2. Filter external traffic in the **`DOCKER-USER`** chain (`/etc/ufw/after.rules` or `nftables`).

### The Bypass, in Detail
The trap is the most important single fact in this note, and it deserves the full mechanism:

1. `docker run -p 5432:5432 postgres` asks the Docker daemon to publish port 5432. The daemon creates a **DNAT** rule in the `nat` table's `PREROUTING` chain (and `OUTPUT` for localhost access), mapping the host's `:5432` to the container's `172.17.0.x:5432`.
2. A packet from the internet arrives at the host's `eth0` destined for `:5432`. It hits `PREROUTING`, where Docker's DNAT rule rewrites the destination to the container's IP.
3. The routing decision now sees a packet destined for the container, not the host. **The packet goes to the `FORWARD` chain, not `INPUT`.**
4. `ufw`'s rules are in the `INPUT` chain (`ufw-user-input` and the default `deny incoming`). **They are never consulted**, because the packet is not destined for the host.
5. Docker's `FORWARD` chain has an `ACCEPT` rule for the `docker0` bridge (the `DOCKER-USER` chain is consulted first, then the `DOCKER-FORWARD` chain accepts). The packet is accepted and reaches the container.

The fix in `ufw` is the `DOCKER-USER` chain, which is Docker's documented "user rules here, evaluated before Docker's own":

```bash
# /etc/ufw/after.rules — the "before Docker's rules" hook:
# The correct pattern (from Docker's own docs) is a `DOCKER-USER` chain rule
# that drops traffic that is not from the allowed sources:

# As an iptables rule (via ufw's after.rules or a direct iptables call):
sudo iptables -I DOCKER-USER -i eth0 ! -s 10.0.10.0/24 -p tcp -m conntrack --ctorigdstport 5432 -j DROP
# --ctorigdstport matches the port the client asked for; by the time the packet reaches
# DOCKER-USER it has been DNATed, so --dport would see the *container* port.
# Keep using iptables for DOCKER-USER: editing iptables-nft tables with nft is unsupported.
```

The **`127.0.0.1` bind** fix is the simpler and more reliable one for a host where the container is only accessed by a local reverse proxy (nginx, Caddy, Traefik on the host):

```bash
docker run -p 127.0.0.1:5432:5432 postgres
# Now the DNAT rule only applies to traffic on the loopback interface,
# and the packet from the internet destined for eth0:5432 is not DNAT'd —
# it hits INPUT, where ufw's deny incoming drops it.
```

The **`firewalld` version of the same bug** is less severe because `firewalld` on RHEL manages the `FORWARD` chain by default (via the `--add-forward` and the default `FORWARD` policy), but Docker on RHEL has the same "Docker inserts its own `FORWARD` rules" behavior, and the fix is the same `DOCKER-USER` chain or the `127.0.0.1` bind.

The **`podman`** case depends on how it runs. **Rootful** Podman publishes ports with netavark DNAT rules (iptables, or native nftables on RHEL 10), so the same `FORWARD` path and the same bypass apply; on firewalld hosts netavark also adds its networks to firewalld's `trusted` zone. **Rootless** Podman (an ordinary user) publishes ports through a userspace forwarder (`pasta` or `slirp4netns`) listening on the host, so those connections arrive on `INPUT` and the host firewall does apply. The `podman` `--network=host` mode bypasses the firewall entirely (the container's process is on the host's network namespace), which is even worse for a "publish a port" use case and is why it is not the default.

### 2. Cloud Security Groups vs. Host OS Firewalls (Defense-in-Depth)
- On AWS/GCP/Azure, external **Security Groups / VPC Firewalls** filter packets *before* they reach the VM's virtual NIC. If `ss -tulpn` confirms your app is listening on `0.0.0.0:8080` and `firewalld`/`UFW` permits `8080/tcp`, yet external `curl` times out, check the cloud **Security Group** and **Network ACL**!

### The Full Layered Packet Path (Cloud Edition)
A packet from the internet to a cloud VM crosses at least five filters, and each has to allow it:

1. **The cloud provider's edge** — for AWS, the internet gateway, the VPC's route table, and the network ACL (stateless, evaluated before the security group). For GCP, the VPC firewall rules; for Azure, the NSG.
2. **The **security group** (stateful, on the instance's ENI). AWS: allow inbound from `0.0.0.0/0:443` or a specific CIDR. GCP: an ingress allow rule. Azure: a security rule.
3. **The VPC's network ACL** (stateless, evaluated before/after the SG, depending on direction). Allow the port in both directions (the return traffic is a separate rule, because the ACL is stateless).
4. **The host's own firewall** — `firewalld` on RHEL, `ufw` on Ubuntu, both of which filter `INPUT` on the VM.
5. **The application's bind** — the socket the app is listening on. `0.0.0.0:8080` accepts external traffic; `127.0.0.1:8080` only accepts local; `ss -tulpn` shows which.

The order in the failure triage is important: **the cloud layer first, the host second, the app third**. A `curl` timeout is most often the cloud SG (the "I opened the port in ufw but not in the SG" bug is the #1 cloud firewall ticket). A `connection refused` is most often the app (not listening, or listening on the wrong bind). The `ss -tulpn` and `ufw status` / `firewall-cmd --list-all` checks are the two views that separate them.

The **`nc -vz <host> <port>`** and **`nmap -Pn -p <port> <host>`** from outside the host are the "which layer is dropping it" tools — they show whether the port is reachable at all, independent of the host's own view. A `tcpdump -i any -n port <port>` on the host shows whether the SYN even arrived, which is the "the packet never reached the host, the SG/NACL dropped it" answer.

### 3. `conntrack` Table Exhaustion (`nf_conntrack: table full, dropping packet`)
- Linux firewalls are **stateful** (`ESTABLISHED,RELATED`), tracking every active TCP/UDP flow in `/proc/net/nf_conntrack`. On high-throughput load balancers or Kubernetes nodes, if `sysctl net.netfilter.nf_conntrack_count` hits `net.netfilter.nf_conntrack_max`, the kernel silently drops new connections—fix by raising `net.netfilter.nf_conntrack_max = 262144` in `/etc/sysctl.d/`.

### The Conntrack Table, in Detail
`nf_conntrack` is the kernel's connection tracking module. Every packet that is not `NOTRACK`'d creates (or matches) an entry in the conntrack table, and the entry is what makes the firewall stateful — it is the "this packet is a reply to an established connection" lookup, and it is the "this packet is a new connection, should I allow it" create.

The relevant sysctls:

```bash
# The current number of tracked connections:
cat /proc/sys/net/netfilter/nf_conntrack_count

# The maximum number of tracked connections (the table size):
cat /proc/sys/net/netfilter/nf_conntrack_max

# How long a connection stays in each state (defaults):
cat /proc/sys/net/netfilter/nf_conntrack_tcp_timeout_established  # 432000 (5 days)
cat /proc/sys/net/netfilter/nf_conntrack_tcp_timeout_time_wait    # 120
cat /proc/sys/net/netfilter/nf_conntrack_tcp_timeout_close_wait   # 60
cat /proc/sys/net/netfilter/nf_conntrack_udp_timeout             # 30
cat /proc/sys/net/netfilter/nf_conntrack_udp_timeout_stream      # 120 (180 on older kernels)

# The full table:
cat /proc/net/nf_conntrack | head -20
conntrack -L | head -20       # if conntrack-tools is installed
```

The **failure mode** is silent: when `nf_conntrack_count` reaches `nf_conntrack_max`, the kernel logs `nf_conntrack: table full, dropping packet` (once per second at most, to avoid log spam) and **drops** new connection attempts. Existing connections (already in the table) keep working; new connections fail with timeouts. On a load balancer, this is a *fleet-wide* outage for new connections while the existing ones continue — which is the confusing "the service is up but new users cannot connect" symptom.

The **fix** is to raise `nf_conntrack_max`:

```bash
# /etc/sysctl.d/99-conntrack.conf
net.netfilter.nf_conntrack_max = 262144

# Then apply:
sudo sysctl --system
```

The **value** should be sized to the workload. The default is computed from RAM at boot. Raise the hash table too, so lookups stay short: `nf_conntrack_buckets` is writable as a sysctl on current kernels, or set at module load with `options nf_conntrack hashsize=<n>` in `/etc/modprobe.d/`. Each entry costs roughly 300 bytes of kernel memory, so 1 million entries is about 300 MB. On a Kubernetes node, the number of tracked connections is roughly `(number of pods) × (average connections per pod) × (retry factor)`, which is why the RAM-based default is often too low for a busy cluster.

The **`nf_conntrack_tcp_timeout_established`** default of 5 days is the other lever: a long timeout means an idle connection stays in the table for days, which inflates the count. On a load balancer with many short-lived connections, the timeout is not the issue (the connections close quickly); on a host with many long-lived idle connections, lowering it (to 1 day, or the application's keepalive timeout) is the correct tune.

The **`NOTRACK`** escape hatch: a rule in the `raw` table with `notrack` (or `-j CT --notrack` in iptables) marks a connection as "not tracked," which means no conntrack entry is created and no `ESTABLISHED,RELATED` match is possible. It is used for high-throughput traffic that does not need state (a DNS server's UDP 53, a VXLAN tunnel's UDP 4789, a high-volume application that does its own connection tracking). The trade-off is that the firewall becomes stateless for that traffic — you have to write rules for the return traffic explicitly.

### 4. The IPv6 Blind Spot
A host with a working `ufw` on IPv4 and an open `ufw` on IPv6 is a host where the IPv6 side is unfiltered (or filtered by a completely different rule set). The two gotchas:

- **`ufw` and IPv6**: `ufw` is IPv4/IPv6 aware by default (`IPV6=yes` in `/etc/default/ufw`), and the rules apply to both families when the rule has no family qualifier. The `ufw status` output shows `(v6)` on the corresponding rules. A host where `ufw status` shows only IPv4 rules is a host where `IPV6=yes` was not set (older `ufw` versions) or the rules were added with an explicit `-4`.
- **`firewalld` and IPv6**: `firewalld` is family-agnostic by default (its zones apply to both), but the zone's rules can be restricted with `family="ipv4"` or `family="ipv6"` in rich rules. The `firewall-cmd --list-all` output does not distinguish; the `nft list ruleset` does.

The **security implication**: a host that is firewalled on IPv4 and not on IPv6 is reachable on IPv6 from anywhere the IPv6 address is routable, which on a dual-stack cloud network is everywhere. The attacker's tool is `nmap -6` or `curl -6`; the defense is to make sure the firewall rules cover both. The check:

```bash
# Does the host have an IPv6 address?
ip -6 addr show scope global | grep inet6

# Do the firewall rules cover IPv6?
sudo nft list ruleset | grep -c 'ip6'
sudo ufw status | grep -c '(v6)'

# Is the IPv6 port reachable from outside?
curl -6 -v telnet://[<ipv6-address>]:<port>
```

A host with a global IPv6 address, `ufw status` showing only IPv4 rules, and the port reachable from `curl -6` is a host with the IPv6 blind spot. The fix is `IPV6=yes` in `/etc/default/ufw` and `ufw reload`, or the `firewall-cmd`/`nft` equivalent.

### 5. The `ESTABLISHED,RELATED` Rule, and Why Order Matters
Every stateful firewall needs the rule that lets the return traffic through:

```
ct state established,related accept
```

Without it, no connection can complete — the SYN goes out (OUTPUT), the SYN-ACK comes back (INPUT), and it is dropped because it is a "new" connection from the firewall's point of view. The `established,related` rule is what makes the SYN-ACK acceptable, because the conntrack entry for the original SYN marks the reverse traffic as `established`.

The **order** of this rule relative to the other rules is what makes it efficient: the `established,related` match is cheap (a conntrack lookup, no packet inspection), so it should be **first** — every packet that matches it skips the rest of the chain. The `ufw` and `firewalld` defaults put it first for this reason. A custom ruleset that puts it last is slower, and it is wrong if an earlier rule drops (for example a source blocklist): established replies then get dropped too, because every accepted connection walks the whole chain before hitting the match.

The **`invalid`** state is the one to drop explicitly:

```
ct state invalid drop
```

An `invalid` packet is one the conntrack module could not classify — a malformed packet, a TCP state violation, a packet for a connection that was already closed. The `invalid` traffic is the traffic an attacker sends to probe a firewall, and dropping it explicitly (and logging it) is the correct posture. The `ufw` and `firewalld` defaults include the `invalid` drop; a hand-rolled `nft` ruleset often forgets it, and the counters in `nft list ruleset` show the `invalid` packets being accepted by the default policy.

### 6. Loopback, and the Rule That Breaks Local Services
Every stateful firewall needs to allow the loopback interface:

```
iif lo accept
```

Without it, a service on the host cannot reach another service on the host via `127.0.0.1` or `localhost`. The failure is subtle: a host where `curl http://localhost:8080` fails but `curl http://<public-ip>:8080` works, or a health check that runs on `127.0.0.1` fails while the service is "up." The `ufw` and `firewalld` defaults allow `lo`; a custom `nft` ruleset that does not have the `iif lo accept` rule drops local traffic, and the symptom looks like "the app is broken" rather than "the firewall is dropping localhost."

An **`oif lo accept`** rule is only needed if the `output` chain policy is `drop`. Local traffic leaves through the output hook and comes back in through the input hook, so `iif lo accept` covers the input side.

### 7. The `firewall-cmd --reload` That Drops Connections
`firewall-cmd --reload` rebuilds the runtime rules from the permanent XML. It does **not** flush the conntrack table, so existing connections continue. `firewall-cmd --complete-reload` **does** flush conntrack, which drops every established connection — including the SSH session that ran the command. The `--complete-reload` is the "I need the rules to apply to existing connections too" form (after a NAT change, after a zone change), and it is the one that disconnects you if you run it over SSH without a console fallback.

The **`ufw reload`** has a similar caveat: it re-reads `/etc/ufw/*.rules`, and the `ufw reload` in the middle of a session is usually safe (the session is `ESTABLISHED`), but a rule that removes the SSH allow while the session is active will drop the next packet from the same source. The `ufw --dry-run reload` prints what would be applied.

### 8. Panic Mode Is Runtime-Only
`firewall-cmd --panic-on` is **not** saved to the permanent config, so a reboot (or a firewalld restart) clears it. The "I turned on panic mode during an attack and then a restart quietly turned it off" is the runtime-vs-permanent split again, at the panic level. The `firewall-cmd --query-panic` shows the current state; the `--panic-off` is the explicit clear.

### 9. The `iptables` Rule That Was Added With the Wrong `-A` vs. `-I`
`iptables -A` appends a rule to the end of the chain (where the `DROP` rules usually are); `iptables -I` inserts at the top (where the `ACCEPT` rules usually belong). A rule added with `-A` is often shadowed by an earlier `DROP`, and the symptom is "I added the accept rule and the traffic is still dropped." The `iptables -nvL --line-numbers` shows the order; the `-I` form (`iptables -I INPUT 1 ...`) puts the rule at the top where it will actually be evaluated.

The **nft equivalent** is `nft insert rule` (top) vs. `nft add rule` (append). The `nft add rule ... position <N>` form is the "insert at a specific position" — the handles from `nft list ruleset -a` are the positions.

### 10. The `firewalld` Zone That Overrides the Global Rule
A rule added to the `public` zone is not applied to a traffic that matches a `trusted` zone's source subnet. The `firewall-cmd --get-active-zones` and `--get-zone-of-interface` and `--list-sources` are the "which zone is actually applying" diagnostics. The "I added the port to `public` and it is still blocked" bug is often "the interface or the source is in `trusted`" (which accepts everything) — the rule is redundant, not the cause. The reverse — "the traffic is being blocked and `--list-all` shows no drop" — is often "the source is in `drop` or `block`" (which drops everything and does not appear in `--list-all`'s port list).

### 11. `fail2ban` and the Firewall Interaction
`fail2ban` is not a firewall — it is a log-parsing daemon that *drives* the firewall (`iptables`, `nftables`, `firewalld`, `ufw`) based on log patterns. The interaction traps:

- **`fail2ban` with `firewalld`** (the `fail2ban-firewalld` package on RHEL) bans through firewalld: older actions used `--direct` rules, current ones use rich rules or an ipset. Direct rules and ipset members do **not** show in `firewall-cmd --list-all`; check `fail2ban-client status <jail>`, `firewall-cmd --direct --get-all-rules`, `firewall-cmd --list-rich-rules` or `nft list ruleset`.
- **`fail2ban` with `ufw`** uses `ufw insert 1 deny from <ip>` (or the equivalent `action = ufw`), which is visible in `ufw status numbered` at the top of the list. The interaction is cleaner than the `firewalld`/`direct` one.
- **The ban duration** (`bantime`) and the detection (`maxretry` within `findtime`) are the two parameters that matter. The default `bantime` is 10 minutes, which is too short for a determined attacker and too long for a legitimate user who mistyped a password; the correct `bantime` is a policy decision (hours for a public SSH port, minutes for an internal one).

The **`fail2ban-client status <jail>`** shows the current bans; the `fail2ban-client set <jail> unbanip <ip>` is the manual unban; the `fail2ban-client set <jail> banip <ip>` is the manual ban.

### 12. The Kernel's `rp_filter` and Asymmetric Routing
The **reverse path filter** (`net.ipv4.conf.*.rp_filter`: `1` strict on RHEL, `2` loose on Ubuntu via systemd's `50-default.conf`) drops a packet if the interface it arrived on is not the interface the kernel would use to send a reply back to the source. This is a security feature (it blocks IP spoofing), and it breaks any asymmetric routing setup — a host with two paths (a VPN plus a direct route, a multi-homed gateway, a Kubernetes node with `--vxlan`).

The failure mode is a silent drop of traffic that "should" work, with the packet appearing in `tcpdump` on the incoming interface and the reply never being sent. The `sysctl net.ipv4.conf.all.rp_filter` shows the current setting; the `net.ipv4.conf.<interface>.rp_filter` shows the per-interface one (which can override the `all` one). The fix is to set `rp_filter = 2` (loose mode — accept if any route to the source exists, not just the one via the incoming interface) on the asymmetric host, or to make the routing symmetric.

This is a firewall-adjacent gotcha rather than a firewall one, but it is the same class of "the packet is being dropped by the kernel" bug, and the `rp_filter` is often the answer to "the SYN arrives and the SYN-ACK does not leave" when the firewall rules look correct.

### 13. Firewall and `systemd-resolved` / DNS Interaction
A firewall that drops outbound DNS (UDP 53) breaks name resolution, and the failure mode is `Temporary failure in name resolution` from every `getaddrinfo` — which looks like a DNS bug, not a firewall bug (see [[DNS & Name Resolution]] §2). Test both paths: if `dig @<upstream-server> example.com` also times out, outbound port 53 is blocked; if it works while `getent hosts example.com` fails, the problem is the local resolver setup (`resolvectl status`, `/etc/resolv.conf`), not the firewall. The `ufw`/`firewalld` rules need to allow outbound UDP 53 (and TCP 53 for large responses, and TCP 853 for DoT if configured), or the resolver configuration needs to point at an allowed server.

The **`systemd-resolved` + `ufw`** interaction: `systemd-resolved` listens on `127.0.0.53:53`, which is the loopback, which is allowed by `ufw`'s loopback rule. The upstream queries go out from `systemd-resolved` (the host's interface) to the configured servers, which is the outbound path. The `ufw status` and `resolvectl status` together are the diagnostic.

---

## 6. Testing and Verifying Firewall Rules

A firewall change that has not been tested is a change that has not been made. The testing toolkit, from cheapest to most authoritative:

### `ss -tulpn` — the Application's View
Before testing the firewall, confirm the application is actually listening where it thinks it is:

```bash
sudo ss -tulpn
# Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process
# tcp   LISTEN 0      128    0.0.0.0:8080        0.0.0.0:*     users:(("app",pid=1234,fd=5))
# tcp   LISTEN 0      128    127.0.0.1:5432      0.0.0.0:*     users:(("postgres",pid=5678,fd=6))
```

The bind address is the first firewall: a service on `127.0.0.1:5432` is not reachable from outside regardless of the firewall rules, and a service on `0.0.0.0:8080` is reachable as soon as the firewall allows it. The `ss` output is the app's own statement, and the "I opened the port but it is not reachable" bug starts with "is the app listening on the right interface?"

The `ss -s` (summary) shows the socket state counts; the `ss -tan state syn-recv` shows half-open connections (the firewall is dropping the SYN-ACK or the app is not accepting); the `ss -tn state established '( dport = :443 )'` shows current connections to a specific port.

### `nc` / `ncat` — the Reachability Test
```bash
# From inside the host (tests the local firewall, not the cloud SG):
nc -vz 127.0.0.1 8080
nc -vz 0.0.0.0 8080       # tests the specific bind (nc to 0.0.0.0 is a test that the socket exists)

# From another host (tests the full path, including the cloud SG):
nc -vz <host-ip> 8080
# nc: connect to <host-ip> port 8080 (tcp) failed: Connection refused    ← app not listening / RST
# nc: connect to <host-ip> port 8080 (tcp) failed: Connection timed out  ← firewall dropping / no response
# Connection to <host-ip> 8080 port [tcp/*] succeeded!                   ← allowed and reachable
```

The **`Connection refused` vs. `Connection timed out`** distinction is the single most useful piece of information in a firewall triage:

- **`Connection refused`** — the packet reached the host, reached the kernel, and the kernel sent a `RST` back. This means the firewall **allowed** the packet (or the rule is `reject` with an ICMP unreachable, which is a different message), and the app is not listening on that port. The problem is the app, not the firewall.
- **`No route to host`** (with a working route) — an ICMP `host-prohibited` reject. On RHEL this is the signature of **firewalld's default zone target**: the host is up and firewalld rejected the port.
- **`Connection timed out`** — the packet was dropped somewhere: the firewall, the cloud SG, the network, the host is down. The `tcpdump` on the host is the next step — if the SYN arrives and no reply leaves, the firewall (or `rp_filter`) is dropping it; if the SYN does not arrive, the upstream layer is dropping it.

### `nmap` — the External Scan
```bash
# From outside the host, scan the specific ports (do not scan the whole host without permission):
nmap -Pn -p 22,80,443,8080 <host-ip>

# The output's state column:
# open     — the port is reachable (SYN-ACK)
# closed   — the port is reachable and refusing (RST) — the app is not listening
# filtered — the port is not reachable (no response or ICMP) — the firewall is dropping
```

`nmap` is the external view, which is the only view that matters for "can the internet reach it." `nc -vz` from a single host is the same test, one port at a time; `nmap` is the same test for a set of ports, with the open/closed/filtered classification.

### `tcpdump` — the Packet-Level Truth
```bash
# Watch for traffic to a specific port, on any interface, with numeric addresses:
sudo tcpdump -i any -nn port 8080

# Watch for traffic from/to a specific host:
sudo tcpdump -i any -nn host 203.0.113.42

# Watch the SYN/SYN-ACK/FIN of a specific connection:
sudo tcpdump -i any -nn 'tcp[tcpflags] & (tcp-syn) != 0 and port 8080'
```

`tcpdump` answers the "did the packet arrive" question, which the `nc` timeout cannot. A SYN in `tcpdump` with no SYN-ACK out means the firewall (or `rp_filter`, or a routing issue) is dropping the reply; a SYN not in `tcpdump` means the packet is being dropped before the host, which is the cloud SG or the upstream network.

### `nft monitor trace` — the Rule-Level Truth
Covered in §4: `nft monitor trace` (with a `meta nftrace set 1` rule for the traffic) shows the exact path through the ruleset. It is the definitive "which rule is deciding" answer, and it is the tool for the packet that the rules say should be allowed and is not.

### `conntrack -E` — the State-Table View
`conntrack -E` (event mode) prints every connection as it is created, updated, and destroyed, in real time. It is the "is this connection even being tracked" check — a connection that appears in `conntrack -E` but is dropped by the rules is a rule issue; a connection that does not appear at all is a `NOTRACK` issue or a packet that did not arrive.

### The Testing Sequence, in Order
The full triage for "the service is not reachable," in the order that eliminates layers fastest:

1. **`ss -tulpn | grep <port>`** on the host — is the app listening, and on which interface?
2. **`nc -vz 127.0.0.1 <port>`** on the host — does the local firewall allow it? (Loopback is usually allowed, so this is the "the app works locally" check.)
3. **`firewall-cmd --list-all`** or **`ufw status numbered`** — is there a rule for the port, in the right zone/chain?
4. **`nft list ruleset`** — is there a higher-priority rule (Docker's `FORWARD`, the `DOCKER-USER` chain, a `drop` in the `PREROUTING`) that is shadowing the allow?
5. **`nc -vz <host-ip> <port>`** from another host — `Connection refused` (app) vs. `Connection timed out` (firewall/network)?
6. **`nmap -Pn -p <port> <host-ip>`** from outside — `open`/`closed`/`filtered`?
7. **`tcpdump -i any -nn port <port>`** on the host — does the SYN arrive?
8. **Cloud SG / NACL** — is the port allowed at the cloud layer?
9. **`nft monitor trace`** (or `firewall-cmd --set-log-denied=all` + `journalctl -k`) — which rule is dropping the packet?

Each step eliminates a layer, and the layer that is dropping is the one to fix.

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **The `firewall-cmd --add-port` without `--permanent`.** The rule is active now and gone on reboot, and the operator finds out at the worst possible time. The fix is `--permanent` + `--reload` (or `--runtime-to-permanent`), and the `diff <(firewall-cmd --list-all) <(firewall-cmd --permanent --list-all)` is the verification. The related trap: `--permanent --add-port` without `--reload` — the rule is in the XML and **not active**, and the `curl` still fails. Both halves of the trap are the same lesson: **runtime and permanent are two databases, and a change is not made until both agree.**

2. **The Docker-published port that bypassed `ufw`.** Covered in §5.1: `docker run -p 5432:5432` on a `ufw deny incoming` host is reachable from the internet, because the packet goes through `FORWARD`, not `INPUT`. The `127.0.0.1` bind or the `DOCKER-USER` chain is the fix; the `ufw status` showing `5432/tcp DENY` is *not* the proof that the port is closed.

3. **The `ufw enable` that severed the SSH session.** Covered in §3: `ufw enable` without `ufw allow OpenSSH` first drops the next SSH connection from the same source. The fix is the order (allow, then enable), and the recovery is the cloud console (or `ssh` from a source that is already in the `ESTABLISHED` table, which does not help for a new connection).

4. **The `conntrack: table full, dropping packet` that only appears under load.** Covered in §5.3: `nf_conntrack_count` reaches `nf_conntrack_max` and the kernel drops new connections, while the existing ones continue. The "the service is up but new users cannot connect" symptom is this, and the fix is raising `nf_conntrack_max` (and lowering the timeouts, on a load balancer).

5. **The `iptables -L` that shows nothing while traffic is filtered.** Covered in §4: firewalld (and any hand-written nft ruleset) uses native nft tables that `iptables -L` cannot see. `nft list ruleset` shows the actual rules; `iptables -V` shows `(legacy)` vs. `(nf_tables)` if you suspect a mixed backend.

6. **The IPv6 side of a host that "is firewalled."** Covered in §5.4: `ufw` with `IPV6=no`, or a rule added with an explicit `-4`, leaves the IPv6 path unfiltered. The `ip -6 addr` and `curl -6` checks confirm it; the `IPV6=yes` + `ufw reload` (or the `firewalld`/`nft` equivalent) fixes it.

7. **The `firewall-cmd --complete-reload` that dropped the SSH session.** `--reload` keeps conntrack; `--complete-reload` flushes it and drops every established connection, including the one that ran the command. The fix is to use `--reload` unless the conntrack flush is the point (a NAT change), and to have a console fallback when `--complete-reload` is necessary.

8. **The `ESTABLISHED,RELATED` rule that is missing from a hand-rolled `nft` ruleset.** The SYN goes out, the SYN-ACK comes back, the return is dropped because it is a "new" connection. The rule counters in `nft list ruleset` show the return packets hitting the `drop` counter; the fix is the `ct state established,related accept` at the top of the chain.

9. **The loopback that is blocked by a custom `nft` ruleset.** `curl http://localhost:8080` fails while `curl http://<public-ip>:8080` works, or a health check on `127.0.0.1` fails. The `iif lo accept` rule is missing, and the fix is to add it.

10. **The `fail2ban` ban that does not appear in `firewall-cmd --list-all`.** Depending on the action, `fail2ban` bans through `--direct` rules or an ipset, neither of which `--list-all` shows. The `firewall-cmd --direct --get-all-rules` and `nft list ruleset | grep fail2ban` show the actual rules; the `iptables -L` (on a legacy host) shows a `f2b-<jail>` chain.

11. **The `iptables -A` rule that is shadowed by an earlier `DROP`.** `iptables -A` appends, and the chain's earlier rules (especially the `-j DROP` at the bottom of a `filter` chain) are evaluated first if they match. The `iptables -nvL --line-numbers` shows the order; the `-I` form (insert at top) is the fix. The `-v` (counters) is the proof: the shadowed rule has a counter of 0.

12. **The `firewalld` rule in the `public` zone that is not applying because the interface is in `trusted`.** `trusted` accepts everything, so the rule in `public` is never reached. The `firewall-cmd --get-active-zones` and `--get-zone-of-interface` show the assignment; the `--change-interface` to `public` (or the rule to `trusted`) is the fix. The reverse — the traffic is being dropped and `--list-all` shows no drop rule — is the source being in `drop` or `block`.

13. **The `curl` from a cron job that "cannot reach the internet" because of an `OUTPUT` drop.** An egress filter that was added for security and then forgotten drops the cron job's outbound HTTPS to a new endpoint. The `ufw status | grep -i output` or `nft list ruleset | grep -i output` shows the rule; the `journalctl -k | grep UFW` (or `firewall-cmd --set-log-denied=all`) shows the drop; the fix is an explicit allow for the endpoint the cron job needs.

14. **The `firewall-cmd --panic-on` that is still on.** A panic mode enabled during an incident and not disabled (or the service restarted and the operator assumed the panic cleared). The `firewall-cmd --query-panic` is the check; the `--panic-off` is the fix; the `firewall-cmd --list-all` showing all rules while the traffic is still dropped is the "panic mode is the reason" signal.

15. **The `nmap` scan that is "filtered" because of a rate limit.** A `nmap` scan of a `ufw limit`-ed port shows `filtered` for the later probes (the rate limiter kicked in), and the operator concludes the port is closed. The `nmap --max-rate 1` (one probe per second) or the `nc` from a single source is the "is it actually open" check.

16. **The `rp_filter` that drops asymmetric traffic.** Covered in §5.12: a host with two paths (VPN plus direct, multi-homed, K8s with VXLAN) has the reply dropped by the reverse path filter, and the packet appears in `tcpdump` on the incoming interface but no reply leaves. The `sysctl net.ipv4.conf.all.rp_filter` is the check; `rp_filter = 2` (loose) on the asymmetric host is the fix.

17. **The `iptables` rule that works on RHEL 8 and not on RHEL 9 because of the nft compatibility layer.** A rule that uses an iptables extension the nft translation layer does not support fails with `Extension ... not supported` on RHEL 9, and the fix is the `nft` equivalent (`nft add rule ...`) or the specific `iptables-nft`-compatible form. The `iptables -V` showing `(nf_tables)` is the signal; the `nft` syntax is the port.

18. **The `firewalld` zone's default target that overrides a more specific rule.** A `public` zone with `--set-target=DROP` and a rich rule to `accept` a specific port — the rich rule wins for its match, but the default `DROP` applies to everything else, which is the intended behavior. A `public` zone with `--set-target=ACCEPT` (rare but possible) accepts everything, and no `--add-port`/`--add-service` rule is ever consulted. The `firewall-cmd --zone=public --get-target` shows the target; a target other than `default` is a policy decision worth documenting.

19. **The `ufw status` that shows rules but the interface is not on the `ufw`-managed list.** `ufw` has an `interface` list (`ufw allow in on eth1` vs. the global rule). A rule on `eth0` does not apply to traffic on `eth1` (a second NIC, a VPN interface, a container bridge). The `ufw status verbose` shows the interface qualifier; the `ufw allow in on <iface> to any port <port>` is the per-interface rule.

20. **The `iptables -F` that flushed the firewall and everything else with it.** `iptables -F` flushes all rules in the `filter` table but **not** the chain policies. With an `INPUT` policy of `DROP`, the `ESTABLISHED,RELATED` rule, the loopback rule and every allow are gone and you lose your SSH session; with `ACCEPT`, the host is suddenly wide open. On a `ufw`/`firewalld` host the raw flush is the wrong tool anyway: use `ufw reload` / `firewall-cmd --reload` to restore the managed rules, and on RHEL remember `iptables -F` does not touch firewalld's own nft table at all.

21. **The `firewall-cmd --add-service` that "added the wrong port" because the service XML changed.** A `firewalld` service XML in `/etc/firewalld/services/` (admin directory) shadows `/usr/lib/firewalld/services/`. If the admin created a custom `ssh.xml` that declares port 2222 instead of 22, `--add-service=ssh` opens 2222, not 22. The `firewall-cmd --info-service=ssh` shows the ports; the `ls -l /etc/firewalld/services/ssh.xml` is the "there is a shadow" check.

22. **The `nft` ruleset that does not survive reboot.** A native `nft` ruleset added with `nft add rule` is in the kernel and gone on reboot. The `/etc/nftables.conf` (Debian/Ubuntu) or `/etc/sysconfig/nftables.conf` (RHEL) is the persistent form, enabled with `systemctl enable nftables`. A host with an `nft` ruleset that works fine until it reboots and then has no rules is this — the rules were added by hand and never persisted. The `nft list ruleset > /etc/nftables.conf` and `systemctl enable --now nftables` is the fix.

23. **The `firewalld` `--reload` that takes 5+ seconds and times out a health check.** `firewall-cmd --reload` re-applies the whole runtime configuration, which on a host with hundreds of rules (a Kubernetes node, a Docker host) is not instant. A health check that runs during the reload window sees a briefly-open (or briefly-closed) port and fails. The `--reload` is idempotent and safe; the health check needs a `--reload`-aware timeout, or the reload needs to be in a maintenance window.

24. **The `ufw` rule that uses the `app` profile name that was renamed by a package upgrade.** `ufw allow 'Nginx Full'` is a rule that references the profile name, and a package upgrade that renames the profile (`Nginx Full` → `Nginx Full (HTTP + HTTPS)`) leaves the rule referencing a profile that no longer exists. The `ufw status` shows the rule with the old name (as stored); the `ufw app list` shows the new names; the fix is to remove the old rule and add the new one (or use the port numbers directly, which do not change).

---

## 8. Hands-On Certification Checklist
- [ ] Practice adding services, ports, and a source-IP rich rule in `firewalld` (`--permanent` + `--reload`), verifying with `firewall-cmd --list-all`
- [ ] Configure `UFW` on an Ubuntu host (`allow OpenSSH`, subnet-scoped port rule, `ufw status numbered`, `ufw delete <num>`)
- [ ] Run `sudo nft list ruleset` and `sudo iptables -t nat -nvL` on a host running Docker or a firewall to trace `INPUT`, `FORWARD`, and `PREROUTING` chains
- [ ] On a RHEL/Rocky VM: `firewall-cmd --add-port=8080/tcp` (runtime only), `curl` from another host (works), `firewall-cmd --reload`, `curl` again (fails) — explain the runtime-vs-permanent split, then `firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload` and confirm it works after the reload
- [ ] On a RHEL/Rocky VM: `firewall-cmd --add-port=9090/tcp` (runtime), verify with `firewall-cmd --list-all` (shows 9090), `firewall-cmd --runtime-to-permanent`, `firewall-cmd --reload`, `firewall-cmd --permanent --list-all` (shows 9090) — the "test then commit" workflow
- [ ] On a RHEL/Rocky VM: `firewall-cmd --get-active-zones`, `--get-default-zone`, `--get-zone-of-interface=<iface>`; move an interface to `trusted` (`--change-interface`), verify `--list-all --zone=trusted` accepts everything, and move it back
- [ ] On a RHEL/Rocky VM: create a rich rule that allows a specific source subnet to port 5432 only, `--permanent --add-rich-rule`, `--reload`, `--list-rich-rules`, and verify from two sources (in-subnet and out-of-subnet) that only the in-subnet source can connect
- [ ] On a RHEL/Rocky VM: `firewall-cmd --panic-on`, verify all traffic is dropped (`nc -vz <host> <port>` times out), `firewall-cmd --panic-off`, verify the rules are back
- [ ] On an Ubuntu VM: `ufw default deny incoming`, `ufw allow OpenSSH`, `ufw allow 80,443/tcp`, `ufw enable`, verify from another host; then `ufw delete 2` and verify the HTTP/HTTPS rule is gone (the number was for the rule you saw, not the rule you thought)
- [ ] On an Ubuntu VM: `ufw limit 22/tcp`, `ufw status numbered`, verify the rule is in the list, and explain why the `limit` is a rate limit (6/30s) not a ban
- [ ] On an Ubuntu VM: `ufw app list`, `ufw app info OpenSSH`, `ufw allow OpenSSH`, `ufw status` — confirm the rule shows the profile name (not just the port), and `ufw app update --add-new <name>` for a new profile
- [ ] On a Docker host with `ufw` `deny incoming`: `docker run -d -p 5432:5432 postgres`, then `nc -vz <host-ip> 5432` from another host — confirm it **connects** even though `ufw status` shows no allow for 5432; then `docker run -d -p 127.0.0.1:5433:5432 postgres` and confirm 5433 is **not** reachable from outside; explain the `FORWARD` vs. `INPUT` mechanism
- [ ] On a Docker host: `iptables -I DOCKER-USER -i <iface> -p tcp --dport 5432 -j DROP`, verify 5432 is now blocked, then `iptables -D DOCKER-USER -i <iface> -p tcp --dport 5432 -j DROP` and confirm it works again; explain why the `DOCKER-USER` chain (and not the `INPUT` chain) is where the rule belongs
- [ ] Run `nft list tables` and identify every subsystem with rules (Docker, firewalld/ufw, kube-proxy, CNI, the user); run `nft list table <family> <table>` for one of them
- [ ] Add `counter` to a few rules, run `nft list ruleset` and identify a rule with a counter of 0 (shadowed or unreachable); run `nft list ruleset -a` and identify the handle of the rule you would delete
- [ ] On a host with a specific traffic pattern, run `nft monitor trace` in one terminal and `nft add rule ... meta nftrace set 1` in another; identify the chain the packet enters first, the rules it matches, and the verdict at each step
- [ ] Create a minimal `nft` ruleset in a custom table (`inet my_test`) with a `filter` chain at `input` priority 0 policy `drop`, allow `tcp dport { 22, 80, 443 }` and `ct state established,related`, `iif lo`; verify it works and does not break `firewalld`/`ufw` (the two coexist at different priorities)
- [ ] Add a `notrack` rule in the `raw` table for a high-volume UDP service; verify with `conntrack -E` that the connections no longer appear in the conntrack table
- [ ] Reproduce `conntrack: table full`: `sysctl -w net.netfilter.nf_conntrack_max=100`, open more than 100 connections (e.g., `for i in $(seq 1 150); do nc -z <host> <port> & done; wait`), and observe the `dmesg` line; `sysctl -w net.netfilter.nf_conntrack_max=262144` and confirm the new connections succeed
- [ ] Set `sysctl net.ipv4.conf.all.rp_filter=1` and a rule that accepts traffic on a VPN interface but routes the reply via the default route; observe the reply being dropped, `sysctl net.ipv4.conf.all.rp_filter=2`, and confirm the reply goes out — explain the reverse path filter
- [ ] On a RHEL host with firewalld, compare `iptables -nL` with `nft list ruleset`; explain why firewalld's `inet firewalld` table is invisible to `iptables`
- [ ] On a host with a global IPv6 address and `ufw` on IPv4 only: `curl -6 telnet://[<ipv6>]:<port>` from another host (connects), `curl telnet://<ipv4>:<port>` (times out or refused); fix with `IPV6=yes` in `/etc/default/ufw` and `ufw reload`
- [ ] On a host with `fail2ban` and `firewalld`: trigger a ban (`fail2ban-client set <jail> banip <ip>`), `firewall-cmd --direct --get-all-rules` (shows the ban), `firewall-cmd --list-all` (does not show it), `nft list ruleset | grep <ip>` (shows it); explain why `--list-all` is the wrong place to look
- [ ] On a host with `fail2ban` and `ufw`: trigger a ban, `ufw status numbered` (shows the deny rule at the top), `iptables -L ufw-user-input -n -v` (shows the counter on the ban rule)
- [ ] `firewall-cmd --set-log-denied=all`, then `curl` a blocked port, then `journalctl -k --since "1 minute ago" | grep -E '_REJECT|_DROP'` — confirm the drop is logged with a zone prefix such as `filter_IN_public_REJECT`
- [ ] On a host with `iptables`, `iptables -A INPUT -p tcp --dport 8443 -j ACCEPT` (append, shadowed by the default drop), `nc` (fails), `iptables -nvL --line-numbers` (shows the accept after the drop, counter 0), then `iptables -I INPUT 1 -p tcp --dport 8443 -j ACCEPT` (insert at top), `nc` (works), `iptables -D INPUT -p tcp --dport 8443 -j ACCEPT` (clean up)
- [ ] `iptables -F` on a scratch VM (with `iptables -P INPUT ACCEPT` first to avoid losing the session) and observe that the `ESTABLISHED,RELATED`, loopback, and every allow are gone; explain why `ufw reset` / `firewall-cmd --runtime-to-permanent` is the safer tool
- [ ] `firewall-cmd --permanent --new-service=myapp`, `--add-port=8080/tcp` on the service, `--add-service=myapp`, `--reload`, `--info-service=myapp` — the custom service workflow, and note that `/etc/firewalld/services/myapp.xml` shadows any same-named file in `/usr/lib`
- [ ] Add a rule with `nft add rule` and confirm it is gone after reboot; then `nft list ruleset > /etc/nftables.conf`, `systemctl enable --now nftables`, reboot, and confirm the rule survives — the persistence workflow
- [ ] On a Kubernetes node, `nft list tables` and identify the `kube-proxy` and CNI tables; `nft list chain ip nat KUBE-SERVICES` (or the kube-proxy chain names on the host) — the "the firewall is not just my rules" view
- [ ] Run `ss -tulpn`, `nc -vz <host-ip> <port>` from another host, `nmap -Pn -p <port> <host-ip>` from outside, and `tcpdump -i any -nn port <port>` on the host for a blocked port; identify which tool shows "the SYN arrived" (tcpdump), "the SYN-ACK did not leave" (tcpdump), "the port is filtered" (nmap), and "the port is refused" (nc) — the full triage chain from §6

---

## Self-Check Questions

> [!question]- 1. You ran `firewall-cmd --permanent --add-service=http` but the port is still closed. Why?
> `--permanent` writes only the saved configuration. It is not active until `firewall-cmd --reload`.

> [!question]- 2. You opened a port without `--permanent` and it works. How do you keep it without retyping?
> `firewall-cmd --runtime-to-permanent` copies the current runtime configuration to the permanent one.

> [!question]- 3. How do you allow PostgreSQL (5432/tcp) only from 10.0.50.0/24 with firewalld?
> A rich rule: `firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="10.0.50.0/24" port port="5432" protocol="tcp" accept'`, then `--reload`.

> [!question]- 4. Which command shows which zone an interface or source is in?
> `firewall-cmd --get-active-zones` (or `--get-zone-of-interface=<iface>`).

> [!question]- 5. What must you do before `ufw enable` on a remote server?
> `ufw allow OpenSSH` (or `22/tcp`), otherwise new SSH connections are dropped once the firewall is on.

> [!question]- 6. `docker run -p 5432:5432` is reachable from the internet although UFW denies incoming. Why?
> Docker DNATs the port in PREROUTING, so the packet goes through the FORWARD hook, not INPUT where UFW filters. Bind to `127.0.0.1:` or filter in the `DOCKER-USER` chain.

> [!question]- 7. On RHEL, `iptables -nL` shows nothing, yet ports are blocked. Where are the rules?
> In firewalld's native nftables table (`table inet firewalld`), which `iptables` cannot see. Use `nft list ruleset`.

> [!question]- 8. `nc` says `Connection refused`, another time `Connection timed out`. What does each tell you?
> Refused: the packet reached the host and nothing listens on the port (or a TCP reset rule). Timed out: something dropped it (host firewall, cloud security group, network). `No route to host` from an up host is usually firewalld rejecting it.

> [!question]- 9. What does `ufw limit 22/tcp` actually do?
> It rejects a source that opens 6 or more new connections within 30 seconds (iptables `recent` match). It is a throttle, not a permanent ban.

> [!question]- 10. New connections fail under load and `dmesg` says `nf_conntrack: table full`. What is the fix?
> Raise `net.netfilter.nf_conntrack_max` (and the hash size) in `/etc/sysctl.d/`, or reduce the tracked connections (shorter timeouts, `notrack` for stateless high-volume traffic).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Status and active rules | `firewall-cmd --state`; `firewall-cmd --list-all` |
| Open a service permanently | `firewall-cmd --permanent --add-service=https && firewall-cmd --reload` |
| Open a port permanently | `firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload` |
| Save tested runtime rules | `firewall-cmd --runtime-to-permanent` |
| Zones | `firewall-cmd --get-active-zones`; `--zone=trusted --add-source=10.0.0.0/8` |
| Rich rule for one subnet | `firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="10.0.50.0/24" port port="5432" protocol="tcp" accept'` |
| Log denied packets | `firewall-cmd --set-log-denied=all`; `journalctl -k` |
| UFW basics | `ufw allow OpenSSH`; `ufw enable`; `ufw status numbered`; `ufw delete <n>` |
| UFW subnet rule | `ufw allow from 10.0.10.0/24 to any port 5432 proto tcp` |
| Whole kernel ruleset | `nft list ruleset`; `nft -a list ruleset` (handles) |
| Persist an nft ruleset | `nft list ruleset > /etc/sysconfig/nftables.conf` (RHEL) or `/etc/nftables.conf` (Ubuntu); `systemctl enable --now nftables` |
| Conntrack usage | `sysctl net.netfilter.nf_conntrack_count net.netfilter.nf_conntrack_max` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[DNS & Name Resolution]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]], [[Boot Sequence & Kernel]], [[Services Running]]
