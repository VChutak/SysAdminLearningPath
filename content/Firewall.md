---
title: "Firewall"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: hard
aliases:
  - "Firewalls"
  - "Firewalls (nftables, firewalld, ufw, Zones, Rules, NAT, Persistence & Lock-out Safety)"
tags: [devops, linux, rhcsa, linux-plus, security, firewall, nftables, firewalld, ufw, iptables, networking, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Firewalls (nftables, firewalld, ufw, Zones, Rules, NAT, Persistence & Lock-out Safety)

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Hardening)
> A **host firewall** decides which network packets may reach, leave, or cross your Linux machine. On Linux the packet filtering is done by the kernel (**netfilter**), and you control it through one of several tools: **nftables** (the modern, native language), **firewalld** (the RHEL-family default), **ufw** (the Ubuntu default), or the old **iptables** commands (still everywhere in older documentation and scripts). This note teaches the concepts once, then shows the same tasks in all three tools.
>
> **Novice reading path:** sections 0-4 and the tool you use daily (RHEL → section 6, Ubuntu → section 7). Raw nftables (section 5) is where the rules actually live and is worth knowing for both. Sections 8-10 are troubleshooting and safety. Heavier topics (NAT routers, conntrack, hardening patterns) are in the **Advanced** section.

> [!abstract] What you will be able to do after this note
> - Explain **netfilter**, chains, rules, policies, and why the order of rules matters
> - Tell **drop** from **reject** by what the client sees (timeout versus "refused" versus "no route to host")
> - Open and close ports and services with `firewall-cmd` (zones, runtime vs permanent), `ufw`, and `nft`
> - Write a **default-deny** nftables ruleset that allows SSH, web traffic and ICMPv6, and load it atomically
> - Diagnose "I can't reach my service" by separating *not listening*, *firewall*, *SELinux* and *upstream* causes
> - Change firewall rules **without locking yourself out** of a remote server
> - Recognise why **iptables, nft, firewalld and ufw must not all manage the same machine**

> [!tip] Certification mapping
> | Exam | Where this note applies |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure firewall settings using `firewall-cmd` / `firewalld`*: zones, services, ports, permanent vs runtime, rich rules |
> | **CompTIA Linux+ (XK0-006)** | **3.2** Firewalls. Topics: firewall tools (`firewalld`, `ufw`, `iptables`, `nftables`), zones, ports, allow/deny rules, port forwarding, NAT, persistence |
> | **LPIC-1 (v5.0)** | Not tested: the 101/102 objectives have no firewall configuration; packet filtering is LPIC-2 (212.1) |
> | **LFCS** | Networking: Configure packet filtering, port redirection, and NAT |

> [!warning] Exam tip
> For the RHCSA, **`--permanent` alone changes nothing right now**, and a change **without** `--permanent` is **lost at the next reload or reboot**. The reliable pattern is to add the rule with `--permanent`, then `firewall-cmd --reload`, then verify with `--list-all`. Also: opening a **new port** for a service usually needs the firewall rule **and** (on RHEL) an SELinux port label; see [[SELinux]].

---

## 0. Practice Area: Two Network Namespaces (Safe Lab)

Practising firewalls on a remote server is how people lock themselves out. A **network namespace** gives you an isolated network stack on your own machine: a "server" and a "client" connected by a virtual cable, where mistakes cost nothing. This lab is what I used to test every command in this note (on Ubuntu 24.04; works on RHEL after installing `iproute` and `nmap-ncat`). Run it as root.

```bash
# packages: iproute2 (ip), netcat (nc), nftables; ufw and firewalld for sections 6-7
ip netns add srv && ip netns add cli
ip link add vs type veth peer name vc            # a virtual cable with two ends
ip link set vs netns srv && ip link set vc netns cli
ip -n srv addr add 192.0.2.1/24 dev vs && ip -n cli addr add 192.0.2.2/24 dev vc
ip -n srv link set vs up && ip -n srv link set lo up && ip -n cli link set vc up

# "services" running inside the server namespace: 22 and 8080 (nc just accepts connections)
ip netns exec srv nc -lk -p 22 >/dev/null 2>&1 &
ip netns exec srv nc -lk -p 8080 >/dev/null 2>&1 &

# a tiny helper: "can the client reach port N?"
t() { ip netns exec cli nc -zv -w2 192.0.2.1 "$1"; }
t 22 ; t 8080 ; t 9999          # 22 and 8080 succeed; 9999 is "Connection refused" (nothing listens)

# run firewall commands against the server like this:
ip netns exec srv nft list ruleset
# cleanup when done:  ip netns del srv ; ip netns del cli
```

`192.0.2.0/24` is a reserved **documentation** range, so it can never clash with a real network. Everything below that says "from the client" means the `t` helper above.

---

## 1. How Linux Filtering Works

> [!model] Mental model: first match wins, and the policy catches the rest
> A firewall chain is a list of rules read **top to bottom**; the first rule that matches a packet decides its fate, and the chain's **policy** applies when nothing matches. A default-deny setup allows what you need (established connections, SSH, web) and lets the policy drop the rest. What the client sees depends on how a packet is refused: a drop looks like a timeout, a reject like "connection refused".

### Netfilter and its hooks
Packets pass through fixed **hook points** in the kernel. A rule set attaches **chains** to those hooks:

```text
                      ┌────────── forward ──────────┐
 incoming ─► prerouting ─► routing decision          ├─► postrouting ─► outgoing
                      └─► input ─► local process ─► output ─┘
```

| Hook | When | Typical use |
| :--- | :--- | :--- |
| **prerouting** | Packet just arrived, before routing | DNAT, port forwarding, early drops |
| **input** | Packet is for **this machine** | Protect services on this host (most rules live here) |
| **forward** | Packet is going **through** this machine (router/gateway) | Router firewalling |
| **output** | Packet created by **this machine** | Egress filtering (often left open) |
| **postrouting** | Just before leaving | SNAT, masquerade |

### Rules, chains, policy
A **rule** is *match → action* ("TCP port 22 → accept"). Rules are checked **top to bottom; the first matching rule that decides wins** (`accept`, `drop`, `reject`). If no rule matches, the chain's **policy** applies: `accept` (open, the Linux default) or `drop` (closed, the secure default). A secure host firewall is **policy drop plus explicit allows**.

### Stateful filtering (connection tracking)
Netfilter's **conntrack** remembers each connection, so one rule `ct state established,related accept` lets replies and ongoing sessions through without opening a port for every reply. The states you will see: **new** (first packet), **established**, **related** (e.g. an ICMP error about a connection), **invalid** (garbage that fits no connection).

### The software stack (why there are so many tools)

```text
 firewalld (RHEL)        ufw (Ubuntu)        iptables (legacy commands)     your own nft files
        \                     |                          |                        /
         ───────────── translate into ─────────  nftables rules  ─────────────────
                                   |
                       kernel: netfilter / nf_tables
```

- **nftables** (`nft`) is the current kernel packet-filtering framework and language; it replaced iptables, ip6tables, arptables and ebtables.
- **firewalld** and **ufw** are **front ends**: easier commands, they write nftables (or iptables-nft) rules for you.
- **`iptables`** on current RHEL and Ubuntu is a **compatibility shim**: it prints `iptables v1.8.10 (nf_tables)` and stores its rules in nftables (I checked). Old scripts keep working, but the engine underneath is nftables.

> [!danger] One manager per machine
> Do not run firewalld **and** ufw **and** hand-written nft rules on the same host. Each rewrites or competes with the others, and the result is rules you cannot predict. Pick one: **firewalld on RHEL-family, ufw on Ubuntu, raw nftables when you want full control** (appliances, containers hosts, routers), and disable the others (`systemctl disable --now ufw`, `systemctl mask iptables`).
>
> If two tools *do* coexist, **a packet must be accepted by every table that hooks the same point**. In my test an iptables-nft `ACCEPT` for port 22 plus an nft `drop` for port 22 in a separate table meant 22 was **blocked**: the stricter table wins.

### Drop vs reject: what the client sees (tested)

| Action | Packet handling | What the client experiences |
| :--- | :--- | :--- |
| **accept** | Passes | Connects |
| **drop** | Silently discarded | **Hangs, then times out** (looks like the host is down; slows port scans) |
| **reject** | Discarded and an error is sent back | **Immediately** "Connection refused" (`tcp reset`) or "No route to host" (ICMP admin-prohibited) |
| *(nothing listening, no firewall)* | Kernel sends a reset | **"Connection refused"**: looks the same as `reject with tcp reset` |

My results: nft `drop` gave `timed out`; `reject with tcp reset` gave `Connection refused`; **firewalld's default zone behaviour gave `No route to host`** (it rejects with ICMP "host-prohibited"), while **ufw's `deny` gave a timeout and `ufw reject` gave `Connection refused`**. When troubleshooting, the error text tells you which of the three situations you are in (section 8).

---

## 2. Which Tool Should You Use?

| Situation | Use |
| :--- | :--- |
| RHEL, Rocky, AlmaLinux, Fedora, Oracle Linux, CentOS Stream | **firewalld** (`firewall-cmd`) |
| Ubuntu, Debian-based desktops and servers | **ufw** (or nftables directly) |
| Router, gateway, hypervisor, container host, advanced rules | **nftables** (maybe managed by config management) |
| An old system with iptables scripts | Keep, but plan migration (`iptables-translate`, section 5) |
| Cloud VM | **Both**: the cloud's security group **and** the host firewall (defence in depth) |

---

## 3. Core Vocabulary in the Three Tools

| Concept | nftables | firewalld | ufw |
| :--- | :--- | :--- | :--- |
| Container of rules | table → chain | **zone** (a trust level attached to interfaces or sources) | one rule list + default policies |
| Allow a service | `tcp dport 80 accept` | `--add-service=http` | `ufw allow 80/tcp` or `ufw allow 'Nginx HTTP'` |
| Allow a port | `tcp dport 8080 accept` | `--add-port=8080/tcp` | `ufw allow 8080/tcp` |
| Allow from one network | `ip saddr 192.0.2.0/24 tcp dport 22 accept` | rich rule, or source added to a zone | `ufw allow from 192.0.2.0/24 to any port 22 proto tcp` |
| Block | `drop` / `reject` | zone target, `--add-rich-rule … reject` | `ufw deny` / `ufw reject` |
| Port forward | `dnat to` / `redirect to` | `--add-forward-port=…` | edit `before.rules` (NAT section) |
| Make permanent | write the ruleset file and enable `nftables.service` | `--permanent` + `--reload` | automatic |
| Show rules | `nft list ruleset` | `firewall-cmd --list-all` | `ufw status verbose` |

---

## 4. Safe Habits Before You Touch Anything

1. **Keep a second SSH session open** while you test (it keeps working only if it is already tracked; see below).
2. **Know your out-of-band access** (cloud console, IPMI/iDRAC, hypervisor console).
3. **Allow SSH *first***, then set the default policy to deny.
4. **Use a time-limited rollback** when changing a remote firewall:
   ```bash
   sudo sh -c 'sleep 300 && nft flush ruleset' &     # in 5 minutes, remove all rules (if you did not cancel it)
   # ...apply and test your new rules; if all is fine:
   kill %1
   ```
   (`at now + 5 minutes` does the same where `atd` is installed.) **Caution:** `flush ruleset` opens everything; use it only when "open" is an acceptable fallback.
5. **Syntax-check first**: `sudo nft -c -f file.nft` loads nothing and reports errors.
6. **Load atomically**: `nft -f file.nft` applies the *whole file or nothing*; a half-applied firewall cannot happen.

> [!bug] The existing-session trap (tested)
> I loaded a policy-drop ruleset with `ct state established,related accept` while a connection was already open. **That connection was not recognised as established** (the counter on the established rule stayed at 0, and its next packets were dropped by the policy) because connection tracking had not been watching it yet. When I repeated the test with tracking **already active** before the connection started, the session survived the rule change.
>
> On a real server where firewalld, ufw or Docker has already loaded connection tracking this rarely bites, but **enabling the first stateful firewall over SSH can cut your own session**. So: add the rollback timer, allow SSH explicitly (`tcp dport 22 accept` regardless of state), and keep the console ready.

> [!bug] `nft flush ruleset` with policy drop *opens* the machine (tested)
> After `flush ruleset` there are no chains, no policy and no rules, so **everything is allowed** (I confirmed: the blocked port answered immediately). That is why a "reset" is dangerous on an exposed machine. Conversely, loading a policy-drop ruleset **without** an SSH rule blocks all *new* SSH logins (tested: new connection timed out).

---

## 5. nftables (the Engine Underneath)

### Concepts
- A **table** belongs to a **family**: `ip` (IPv4), `ip6`, **`inet`** (IPv4 **and** IPv6 together; use this by default), `arp`, `bridge`, `netdev`.
- A **base chain** attaches to a hook: `type filter hook input priority filter; policy drop;`. A **regular chain** has no hook and is a subroutine you `jump` to.
- **Priority** orders chains on the same hook (lower runs first; names such as `raw`, `filter`, `dstnat`, `srcnat` are shortcuts for fixed numbers).
- **Sets** hold addresses, ports or networks and make rules short and fast; **maps** look values up.

### A tested server baseline (`/etc/nftables.conf`)
Default deny, allow loopback, replies, SSH (rate-limited), web, ICMP and ICMPv6, monitoring only from the management network, and a rate-limited log of drops. I syntax-checked it with `nft -c` and loaded it in a clean namespace:

```nft
#!/usr/sbin/nft -f
flush ruleset

table inet filter {
  set blocklist {
    type ipv4_addr
    flags interval
    elements = { 203.0.113.0/24 }
  }

  chain input {
    type filter hook input priority filter; policy drop;

    iifname "lo" accept
    ct state invalid drop
    ct state established,related accept

    ip saddr @blocklist drop

    meta l4proto { icmp, ipv6-icmp } accept

    tcp dport 22 ct state new limit rate 10/minute accept
    tcp dport { 80, 443 } accept
    ip saddr 192.0.2.0/24 tcp dport 9100 accept

    limit rate 5/minute log prefix "nft-in-drop: " level info
  }

  chain forward {
    type filter hook forward priority filter; policy drop;
  }

  chain output {
    type filter hook output priority filter; policy accept;
  }
}
```

Why each piece is there:
- **`policy drop`** is the default-deny. Everything not listed is blocked.
- **`ct state invalid drop`** then **`established,related accept`** are the stateful core: replies pass, garbage does not.
- **`meta l4proto { icmp, ipv6-icmp } accept`**: **do not drop ICMPv6.** IPv6 needs it for neighbour discovery; dropping it breaks IPv6 connectivity completely, even though it looks like "only ping" is blocked.
- **`limit rate 10/minute`** on new SSH connections slows brute-force attempts (see [[fail2ban & Brute-Force Defence|fail2ban]] for banning).
- **The final `limit … log` rule** records some dropped packets without flooding the log (kernel messages show `nft-in-drop:`; read them with `journalctl -k`).
- **`forward` policy drop** because this host is not a router.
- **`iifname "lo"`** matches by interface *name* (works even if the interface appears later); `iif "lo"` matches by index and fails if the interface does not exist at load time.

### Everyday commands

```bash
sudo nft list ruleset                    # everything (tables, chains, rules, sets)
sudo nft -a list chain inet filter input # -a shows each rule's HANDLE number
sudo nft -c -f /etc/nftables.conf        # syntax check only
sudo nft -f /etc/nftables.conf           # load (atomic)
sudo nft list ruleset > backup.nft       # save the running rules
sudo nft insert rule inet filter input tcp dport 8080 accept          # at the TOP
sudo nft add    rule inet filter input tcp dport 8080 accept          # at the END
sudo nft delete rule inet filter input handle 8                       # by handle (from list -a)
sudo nft flush chain inet filter input   # empty one chain      (flush ruleset = everything)
```

**Order matters.** My test: with `drop` by policy, an `insert` made 8080 reachable at once; deleting that rule by its handle blocked it again. An `add` placed **after** a rule that already drops the traffic would never be reached.

A syntax error is reported with the exact position and nothing is loaded:

```text
bad.nft:3:21-21: Error: syntax error, unexpected newline
  tcp dport 22 acept
                    ^
```

### Sets and counters (tested)

```bash
sudo nft add set inet filter admins '{ type ipv4_addr; flags interval; }'
sudo nft add element inet filter admins '{ 192.0.2.0/28 }'
sudo nft add rule inet filter input ip saddr @admins tcp dport 8080 accept
sudo nft add rule inet filter input tcp dport 7777 counter drop       # counter shows packets/bytes
sudo nft list chain inet filter input | grep 7777                      # ...counter packets 3 bytes 180 drop
```

I confirmed: with `192.0.2.0/28` in the set the client could reach 8080; after replacing the set contents with another network the same rule stopped matching and 8080 was blocked, **without touching the rule**. Updating a set is far easier than editing rules (for example a blocklist fed by a script).

### NAT: redirect and masquerade (tested redirect)

```nft
table ip nat {
  chain prerouting {
    type nat hook prerouting priority dstnat; policy accept;
    tcp dport 8081 redirect to :8080        # connections to 8081 are served by the service on 8080
  }
}
```

The client connecting to 8081 reached the service on 8080 (the filter table still has to allow 8080). Router-style source NAT and port forwarding are in Advanced A3.

### Persistence

| | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Rules file loaded at boot | `/etc/sysconfig/nftables.conf` (includes files from `/etc/nftables/`) | `/etc/nftables.conf` |
| Service | `sudo systemctl enable --now nftables` | `sudo systemctl enable --now nftables` |
| Save the running rules | `nft list ruleset > /etc/sysconfig/nftables.conf` (review it first) | `nft list ruleset > /etc/nftables.conf` (keep the `#!/usr/sbin/nft -f` line and `flush ruleset`) |

`nft` rules typed at the prompt live **only in memory** and vanish at reboot; the file and the enabled service are what make them permanent. (On RHEL do not enable `nftables` together with `firewalld`.)

### From iptables to nftables

`iptables-translate` converts one old command into its nft equivalent. I ran these:

```text
iptables-translate -A INPUT -p tcp --dport 22 -s 203.0.113.0/24 -j ACCEPT
 -> nft 'add rule ip filter INPUT ip saddr 203.0.113.0/24 tcp dport 22 counter accept'
iptables-translate -A INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
 -> nft 'add rule ip filter INPUT ip protocol tcp tcp dport { 80, 443 } counter accept'
iptables-translate -t nat -A POSTROUTING -s 192.0.2.0/24 -o eth0 -j MASQUERADE
 -> nft 'add rule ip nat POSTROUTING oifname "eth0" ip saddr 192.0.2.0/24 counter masquerade'
```

`iptables-restore-translate` does a whole saved file. `iptables -V` shows `(nf_tables)` on modern systems, or `(legacy)` on the old backend. **Do not mix legacy iptables with nftables on one host.**

---

> [!lab] Lab `nft-host`: A host firewall with nftables
> Write `/etc/nftables.conf` so that incoming traffic is dropped by default, port 8090 is open to everyone, port 8453 only to the admin network `10.70.1.0/24`, and ssh, ping and replies to this machine's own connections still work. Load it at boot. Two client namespaces, `fw-ok` (10.70.1.2) and `fw-bad` (10.70.2.2), let you test it.
>
> ```bash
> lab setup nft-host
> lab shell
> lab check nft-host
> ```
>
> - [ ] Lab `nft-host` passed

## 6. firewalld (RHEL Family)

### Concepts
- **firewalld** is a daemon with a D-Bus API (`firewall-cmd` is its CLI; Cockpit and `firewall-config` are GUIs). Version 2.1.1 in my test. It writes an **nftables** ruleset (`table inet firewalld`).
- A **zone** is a trust level. Each **interface** (or **source address**) belongs to one zone, and the zone defines what is allowed in.
- A **service** is a named bundle of ports/protocols (`ssh` = 22/tcp, `http` = 80/tcp). My install had **245** service definitions; list them with `firewall-cmd --get-services`, details with `--info-service=NAME`.
- Two configurations: **runtime** (active now) and **permanent** (saved, applied at reload/boot).

### Zones

| Zone | Meaning |
| :--- | :--- |
| **drop** | All incoming dropped silently (outgoing allowed) |
| **block** | All incoming rejected with an ICMP error |
| **public** | **Default.** Untrusted network; only selected services (ssh, dhcpv6-client; on RHEL usually cockpit too) |
| **external** | Outside interface of a NAT router (masquerading on) |
| **dmz** | Isolated servers; limited inbound |
| **work / home / internal** | Progressively more trusted LANs |
| **trusted** | **Everything allowed** |

Default `public` zone in my test: `services: dhcpv6-client ssh`, `target: default`. **`target: default` means everything not allowed is rejected** (with ICMP host-prohibited), which is why blocked clients saw **"No route to host"** instead of a timeout.

### The basics (all tested)

```bash
sudo firewall-cmd --state                          # running
sudo firewall-cmd --get-default-zone               # public
sudo firewall-cmd --get-active-zones               # zones that have interfaces/sources, and which ones
sudo firewall-cmd --list-all                       # the default zone in full
sudo firewall-cmd --zone=public --list-all
sudo firewall-cmd --get-services | tr ' ' '\n' | head
sudo firewall-cmd --info-service=http              # ports: 80/tcp
```

### Runtime versus permanent: the part everyone gets wrong

```bash
sudo firewall-cmd --zone=public --add-port=8080/tcp              # RUNTIME only: works now, lost on reload/reboot
sudo firewall-cmd --permanent --zone=public --add-port=8080/tcp  # PERMANENT only: saved, NOT active until reload
sudo firewall-cmd --reload                                       # apply the saved configuration (drops runtime-only changes)
sudo firewall-cmd --runtime-to-permanent                         # save what is active right now
```

What I observed, step by step:

| Step | Result |
| :--- | :--- |
| `--add-port=8080/tcp` (no `--permanent`) | 8080 reachable immediately; `--permanent --list-ports` empty |
| `--reload` | 8080 **blocked again** (the change was never saved) |
| `--permanent --add-port=8080/tcp` | still blocked (saved but not loaded) |
| `--reload` | 8080 reachable; `/etc/firewalld/zones/public.xml` now has `<port port="8080" protocol="tcp"/>` |

**Safe workflow for production:** first add the rule at **runtime** and test it; when it works, `--runtime-to-permanent`. If you made a mistake, a `--reload` undoes it. For quick experiments `--timeout=300` (seconds) makes a runtime rule expire by itself.

### Everyday tasks

```bash
sudo firewall-cmd --permanent --add-service=http --add-service=https      # web server
sudo firewall-cmd --permanent --add-port=5000-5010/tcp                    # a range
sudo firewall-cmd --permanent --remove-service=cockpit                    # close what you do not use
sudo firewall-cmd --reload
sudo firewall-cmd --query-port=6005/tcp                                   # prints yes / no
sudo firewall-cmd --query-service=ssh
sudo firewall-cmd --zone=public --add-interface=ens192 --permanent        # put an interface in a zone
sudo nmcli connection modify ens192 connection.zone work                  # NetworkManager way (survives reconnects)
sudo firewall-cmd --set-default-zone=public
```

Errors are clear: an unknown service gives `Error: INVALID_SERVICE: nosuchsvc`; an unknown zone `Error: INVALID_ZONE`.

### Source-based zones
Assigning a **source address** to a zone overrides the interface's zone for that traffic. I put `192.0.2.2/32` in `trusted`; the client then reached port 7000 although it was not allowed in `public`:

```bash
sudo firewall-cmd --permanent --zone=trusted --add-source=192.0.2.2/32
sudo firewall-cmd --reload
sudo firewall-cmd --get-active-zones        # trusted  sources: 192.0.2.2/32  /  public (default)  interfaces: vs
```

Use it for management hosts; **never** put a wide network in `trusted`.

### Rich rules (fine-grained)

```bash
sudo firewall-cmd --zone=public --add-rich-rule='rule family="ipv4" source address="192.0.2.2" port port="8080" protocol="tcp" accept'
sudo firewall-cmd --zone=public --list-rich-rules
sudo firewall-cmd --zone=public --remove-rich-rule='…same text…'
```

I confirmed this allowed 8080 only for the client's address. Rich rules can also `reject`, `drop`, `log`, and limit rates (see `man firewalld.richlanguage`).

### Port forwarding and masquerading

```bash
sudo firewall-cmd --zone=public --add-forward-port=port=8081:proto=tcp:toport=8080     # tested: 8081 reached the service on 8080
sudo firewall-cmd --zone=public --list-forward-ports
sudo firewall-cmd --zone=public --add-masquerade                                      # NAT for a router/gateway (also needs ip_forward)
```

Forwarding to **another host** adds `:toaddr=192.0.2.10` and needs `net.ipv4.ip_forward=1` (Advanced A3).

### Custom services (tested)

```bash
sudo firewall-cmd --permanent --new-service=myapp
sudo firewall-cmd --permanent --service=myapp --add-port=5000/tcp
sudo firewall-cmd --permanent --service=myapp --set-description="My app"
sudo firewall-cmd --reload
sudo firewall-cmd --zone=public --add-service=myapp          # now works like any built-in service
ls /etc/firewalld/services/                                   # myapp.xml
```

A service name is easier to audit than a port number: `--list-services` tells a reader *what* is open, not just which number.

### Files, tools and housekeeping
- **Defaults** are in `/usr/lib/firewalld/` (do not edit); **your changes** are in `/etc/firewalld/` (zones, services, `firewalld.conf`).
- `firewall-cmd --check-config` validates the permanent configuration; `firewall-offline-cmd` edits the config when the daemon is not running (kickstart, image builds).
- `firewall-cmd --set-log-denied=all` logs rejected packets (revert with `off`); read with `journalctl -k`. *(Not run in my sandbox.)*
- `firewall-cmd --panic-on` blocks all traffic (use only from the console).
- Packet flow between zones (forwarding) is controlled by **policies** (`--new-policy`) in firewalld 0.9+; see `man firewalld.policy`. *(Not run in my sandbox.)*
- The old **`--direct`** interface (raw iptables-style rules) is deprecated; use rich rules or nft.

### firewalld and SELinux
A service on a new port needs **both**: `firewall-cmd --permanent --add-port=8888/tcp` **and** `semanage port -a -t http_port_t -p tcp 8888` (see [[SELinux]]). Missing either gives a different symptom; section 8 shows how to tell them apart.

---

## 7. ufw (Ubuntu / Debian)

### Concepts
**ufw** ("Uncomplicated Firewall") keeps a simple ordered rule list plus default policies, and writes iptables rules (nf_tables backend) for you. It is **inactive until you enable it**. Version 0.36.2 in my test; every command below ran against real traffic.

### Safe setup order

```bash
sudo ufw default deny incoming        # block everything inbound by default
sudo ufw default allow outgoing       # allow all outbound
sudo ufw allow OpenSSH                # ← BEFORE enabling!  (or: sudo ufw allow 22/tcp)
sudo ufw enable                       # asks "may disrupt existing ssh connections"; --force skips the question
sudo ufw status verbose
```

`ufw allow OpenSSH` uses an **application profile** (from `/etc/ufw/applications.d/`, installed by packages such as `openssh-server` or `nginx`); list them with `ufw app list`. In my minimal sandbox the list was empty because no such packages were installed, so use the plain `22/tcp` form there.

> [!danger] Enable over SSH
> Run `ufw allow` for your SSH port **first**, every time. `ufw enable` on a remote server without that rule blocks all new logins.

### Rules

```bash
sudo ufw allow 80/tcp
sudo ufw allow from 192.0.2.0/24 to any port 8080 proto tcp     # only from a subnet
sudo ufw deny from 203.0.113.50                                   # block one address
sudo ufw reject 9998/tcp                                          # reject: sender gets "refused" at once
sudo ufw limit 22/tcp                                             # rate-limit (tested: blocks rapid new connections)
sudo ufw allow 6000:6010/tcp                                      # a range (the protocol is required for ranges)
```

My results (client to server):

| Rule | Client sees |
| :--- | :--- |
| `ufw allow 22/tcp` | connects |
| `ufw allow from 192.0.2.0/24 to any port 8080 proto tcp` | connects (from that subnet) |
| `ufw deny 9997/tcp` | **timeout** (silently dropped) |
| `ufw reject 9998/tcp` | **Connection refused** |
| `ufw limit 2200/tcp` | first connections succeed, then **blocked** (ufw allows a source about 6 new connections per 30 s; my fifth rapid probe was blocked, the exact count depends on how the client counts connections) |

### Order, numbering and deletion

```bash
sudo ufw status numbered
sudo ufw insert 1 deny from 192.0.2.2        # put a rule at position 1
sudo ufw delete 1                             # by number (asks for confirmation; add 'echo y |' in scripts)
sudo ufw delete allow 22/tcp                  # or by repeating the rule
```

**First match wins**, exactly as in nftables. I inserted a deny for the client at position 1 and port 22 (allowed further down) was blocked; deleting rule 1 restored access.

> [!bug] "Could not delete non-existent rule": repeat the rule *exactly*
> `ufw delete allow 8080/tcp` failed because the rule was created as `ufw allow from 192.0.2.0/24 to any port 8080 proto tcp`. To delete by text you must give the **full** original rule; **deleting by number is easier and less error-prone.**

### Inspect, log, reset, files

```bash
sudo ufw status verbose                       # default policies, logging level, rules
sudo ufw show added                           # the commands that recreate your rules (good for documentation)
sudo ufw --dry-run allow 443/tcp              # shows the iptables rule that would be added; changes nothing
sudo ufw logging medium                       # off | low | medium | high | full   -> kernel log / /var/log/ufw.log
sudo ufw reload                               # re-read rules
sudo ufw --force reset                        # disable and delete all rules (backs up the old rule files first)
```

| File | Purpose |
| :--- | :--- |
| `/etc/default/ufw` | `IPV6=yes` (default; keep it), `DEFAULT_FORWARD_POLICY="DROP"` |
| `/etc/ufw/user.rules`, `user6.rules` | **Your** rules, written by the `ufw` command |
| `/etc/ufw/before.rules`, `after.rules` | Rules applied before/after yours (ICMP handling, **NAT** section) |
| `/etc/ufw/applications.d/` | Application profiles |
| `/etc/ufw/sysctl.conf` | Kernel settings ufw applies (for example `net/ipv4/ip_forward`) |

`ufw reset` is safe in the sense that it keeps timestamped backups (`user.rules.20261207_103713` in my test).

### Forwarding and NAT with ufw
`ufw route allow in on eth0 out on eth1` permits forwarded traffic; masquerading is added by hand to the `*nat` section of `/etc/ufw/before.rules` (and `net/ipv4/ip_forward=1` in `/etc/ufw/sysctl.conf`). For anything beyond a simple router, use nftables directly.

### Docker and ufw
> [!warning] Docker bypasses ufw (and firewalld rules for published ports)
> Docker adds its own NAT and forward rules, so a published port (`-p 8080:80`) is often **reachable from the network even though `ufw status` shows it denied**. Bind published ports to the loopback or an internal address (`-p 127.0.0.1:8080:80`), or filter in the `DOCKER-USER` chain. Check what is really exposed with `ss -ltnp` and `nft list ruleset`, not just with the front end's status.

---

## 8. Troubleshooting: "I Can't Reach My Service"

Work from the inside out. **Do not touch the firewall until you know it is the firewall.**

| # | Check | Command | Meaning |
| :--- | :--- | :--- | :--- |
| 1 | Is the service **listening**, on which address? | `sudo ss -ltnp` | Not listed → the service is down or on another port. Listed on `127.0.0.1` only → not reachable remotely however open the firewall is |
| 2 | Does it work **locally**? | `curl -v http://localhost:8080` | Works locally but not remotely → firewall, bind address, or network |
| 3 | **Which** firewall is active? | `systemctl is-active firewalld ufw nftables`; `sudo nft list ruleset` | Know the manager before editing |
| 4 | What does the **error text** say? | from the client | See table below |
| 5 | Is a rule **matching**? | `nft` counters; `ufw logging`; firewalld `--set-log-denied` | Counter growing on a drop rule = your traffic is blocked there |
| 6 | **SELinux** (RHEL)? | `ausearch -m AVC -ts recent` | A denial here is *not* a firewall problem; see [[SELinux]] |
| 7 | **Upstream**? | cloud security group / NACL, corporate firewall, router | Host rules are fine but packets never arrive |

### Reading the client's error

| Client sees | Most likely |
| :--- | :--- |
| **Connection refused** (instant) | Nothing listens on that port, **or** a `reject with tcp reset` rule |
| **Timeout** (hangs) | `drop`/ufw `deny`, or a wrong IP/route, or an upstream firewall |
| **No route to host** (instant) | firewalld reject (ICMP admin-prohibited), or a real routing/ARP problem |
| Connects, then TLS or HTTP errors | Not the firewall; the application layer |

To see real packets, use [[Network Diagnostics & Packet Capture|Network Diagnostics & Packet Capture]]: `sudo tcpdump -ni any port 8080`. **Packets arriving on the server but no reply leaving** = the host firewall or the service; **no packets arriving** = upstream or routing. See [[Network Troubleshooting|Network Troubleshooting]] for the full runbook, including the **conntrack table full** case.

---

## RHEL vs Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default tool | **firewalld** (enabled by default) | **ufw** installed, **inactive** by default |
| Engine underneath | nftables | iptables-nft / nftables |
| Check status | `firewall-cmd --state` | `ufw status` |
| Open SSH | `--add-service=ssh` (open by default in `public`) | `ufw allow OpenSSH` |
| Open web | `--add-service=http --add-service=https` | `ufw allow 'Nginx Full'` / `ufw allow 80,443/tcp` |
| Persistence | `--permanent` + `--reload` | automatic |
| Raw nft file | `/etc/sysconfig/nftables.conf` | `/etc/nftables.conf` |
| Packages | `firewalld`, `nftables` | `ufw`, `nftables` |
| Logs | `journalctl -k`, `--set-log-denied` | `/var/log/ufw.log`, `journalctl -k` |
| Extra layer | **SELinux** port labels | **AppArmor** (does not label ports) |
| Cloud images | Often firewalld enabled | Often **no host firewall** at all (rely on security groups) |

---

## What You Will Stumble Upon at Work

1. **The change "worked" and disappeared after reload/reboot**: firewalld runtime vs permanent.
2. **I added `--permanent` and nothing changed**: you also need `--reload`.
3. **Locked out of SSH** by enabling ufw or a policy-drop ruleset without the SSH rule; console access saved the day.
4. **Docker publishes ports straight through the firewall** (ufw and firewalld rules look fine but the port is open).
5. **Two firewalls fighting**: ufw enabled on a box that also loads `nftables.service`, or `iptables-legacy` rules next to nft.
6. **Old scripts use `iptables` and "work"**, but you cannot see those rules with `ufw status` or `firewall-cmd`; look at `nft list ruleset`.
7. **IPv6 forgotten**: services are open on IPv6 while the IPv4 rules were tightened. Use `inet` tables and keep ufw's `IPV6=yes`.
8. **ICMPv6 dropped** and IPv6 mysteriously dies (neighbour discovery).
9. **Service reachable locally, not remotely**: bound to `127.0.0.1`, not a firewall problem.
10. **New port blocked on RHEL even with the firewall open**: SELinux port label missing.
11. **Rules not applied after reboot**: `nftables.service` disabled, rules typed at the prompt, or ufw never enabled.
12. **A port scan shows "open" ports that are `reject`ed or an unexpected host answering**: NAT or an upstream appliance.
13. **`conntrack: table full, dropping packet`** in the kernel log on busy hosts (see Advanced A2).
14. **Cloud security group allows the port, host firewall does not** (or the reverse). Both layers must allow it.
15. **Kubernetes or container platforms rewrite the rules** continuously; do not hand-edit what they own.
16. **Allowing `0.0.0.0/0` "temporarily"** on a database or admin port, and forgetting to remove it. Prefer a source-restricted rule or a VPN (see [[VPN & Overlay Networking|VPN & Overlay Networking]]).

---

## Legacy vs Modern

| Legacy habit | Modern replacement |
| :--- | :--- |
| `iptables -A INPUT …` scripts, `iptables-save` | `nft` rulesets in a file, or firewalld/ufw |
| `/etc/init.d/iptables save`, `service iptables restart` (RHEL 6) | `systemctl enable --now nftables` / firewalld |
| Separate `iptables`, `ip6tables`, `arptables`, `ebtables` | One tool and one language: `nft` with `inet` tables |
| Port numbers everywhere | Named **services** in firewalld; sets and named ports in nft |
| `firewall-cmd --direct` | Rich rules or native nft |
| Disabling the firewall "because it is in the way" | A narrow rule for the traffic you need |
| Open to the whole internet for admin ports | VPN or source-restricted rules; SSH keys; fail2ban |
| Manual rules on each server | Ansible (`ansible.posix.firewalld`, `community.general.ufw`) or a templated nft file checked with `nft -c` |
| Host firewall only, or cloud firewall only | **Both** (defence in depth) |

---

> [!failure] Common beginner mistakes
> - Enabling a default-deny firewall **before** allowing SSH
> - Forgetting `--permanent` (lost at reload) or forgetting `--reload` (not active yet)
> - Running several firewall managers on one host
> - Dropping all ICMP, which breaks IPv6 and path-MTU discovery
> - Allowing a whole network into the `trusted` zone
> - Opening a port in the firewall but not starting the service (or binding it to localhost)
> - Opening a port in the firewall but forgetting SELinux (RHEL) or the cloud security group
> - Assuming `ufw status` shows Docker's published ports
> - Editing rules in one tool and verifying in another (`ufw status` cannot show nft rules, and the reverse)
> - Using `flush ruleset` to "reset" an exposed machine (it opens everything)

---

## Hands-On Certification Checklist
- [ ] Build the two-namespace lab (section 0) and show a port as open, dropped (timeout) and rejected (refused)
- [ ] firewalld: open `http` and port `8080/tcp` **runtime only**, reload, and show the runtime rule vanished; then make both permanent and verify with `--list-all`
- [ ] firewalld: create a custom service, add it to the `public` zone, and list it
- [ ] firewalld: add a rich rule that allows one port from one source address only
- [ ] firewalld: forward port 8081 to 8080 and test it
- [ ] firewalld: put an interface in the `work` zone with `nmcli`, and a management IP in the `trusted` zone as a source
- [ ] ufw: set default deny, allow SSH first, enable, add a subnet-only rule, `insert` a deny, and delete rules by number
- [ ] ufw: use `ufw limit` on a port and prove it blocks rapid connections
- [ ] nftables: load the baseline ruleset with `nft -c -f` then `nft -f`; list handles; insert and delete a rule by handle
- [ ] nftables: use a **set** for an allowlist and change its contents without editing the rule
- [ ] nftables: make the rules survive a reboot (`/etc/nftables.conf` or `/etc/sysconfig/nftables.conf` plus `systemctl enable`)
- [ ] Translate three `iptables` commands with `iptables-translate`
- [ ] Diagnose a "port unreachable" fault using `ss -ltnp`, the client's error text, and counters/logs
- [ ] (RHEL) Run a web server on port 8888 end to end: service config, firewall, SELinux port label

---

## Self-Check Questions

> [!question]- What is the difference between `drop` and `reject`, and how does the client notice?
> `drop` discards silently, so the client times out; `reject` sends an error back, so the client fails immediately ("Connection refused" or "No route to host").

> [!question]- Why must the SSH rule exist before a default-deny policy is applied?
> New SSH connections are blocked by the policy; without an allow rule you lose remote access (and a rule using `ct state` may not even protect your existing session if tracking was not active).

> [!question]- You ran `firewall-cmd --add-port=8080/tcp` and it worked, but it stopped working after a reboot. Why?
> The change was runtime only. Add `--permanent` (then `--reload`), or run `--runtime-to-permanent` after testing.

> [!question]- You ran `firewall-cmd --permanent --add-port=8080/tcp` and the port is still closed. Why?
> Permanent changes are only loaded on `--reload` (or reboot).

> [!question]- Which hook does traffic **to a local service** pass, and which does **routed** traffic pass?
> Local service: **input**. Traffic passing through the machine: **forward**.

> [!question]- Why should ICMPv6 not be dropped?
> IPv6 uses ICMPv6 for neighbour discovery (address resolution) and other essential functions; dropping it breaks IPv6 connectivity.

> [!question]- What does `ct state established,related accept` do, and why is it near the top?
> It lets replies and ongoing connections through, so you only need rules for *new* connections; placing it early also makes most packets match quickly.

> [!question]- How do you check a nftables file for errors without applying it?
> `sudo nft -c -f file.nft`

> [!question]- Why can `ufw delete allow 8080/tcp` fail even though 8080 is allowed?
> The existing rule was created with extra parts (for example `from 192.0.2.0/24`). To delete by text you must repeat the whole rule; deleting by number avoids the problem.

> [!question]- A client gets "No route to host" from a RHEL server. What is the likely cause?
> firewalld's default rejection (ICMP host-prohibited). A true routing problem is the other possibility.

> [!question]- Why might a Docker-published port be reachable although `ufw status` denies it?
> Docker inserts its own NAT and forward rules, which are evaluated outside ufw's rule list. Bind to 127.0.0.1 or filter in `DOCKER-USER`.

> [!question]- What happens after `nft flush ruleset` on a host that had `policy drop`?
> All chains and policies are gone, so **all traffic is allowed**.

---

## Advanced

### A1. nftables: dynamic sets, brute-force throttling, anti-spoofing, tracing
All of these passed `nft -c`.

```nft
# 1) a self-filling, time-limited blocklist: sources that make >5 new SSH connections/minute are blocked for 10 minutes
table inet filter {
  set ssh_offenders {
    type ipv4_addr
    flags dynamic,timeout
    timeout 10m
  }
  chain input {
    type filter hook input priority filter; policy accept;
    ip saddr @ssh_offenders drop
    tcp dport 22 ct state new add @ssh_offenders { ip saddr limit rate over 5/minute }
  }
}

# 2) reverse-path filtering: drop packets whose source address could not come back out of the interface they arrived on
table inet raw {
  chain prerouting {
    type filter hook prerouting priority raw; policy accept;
    fib saddr . iif oif missing drop
  }
}

# 3) trace one flow through every chain (then:  nft monitor trace)
table inet filter {
  chain trace_in {
    type filter hook prerouting priority -301; policy accept;
    ip saddr 192.0.2.2 tcp dport 8080 meta nftrace set 1
  }
}
```

`nft monitor trace` prints every rule a traced packet meets, which settles "which rule dropped it?" in seconds. Remove the trace chain afterwards. Banning by log analysis is [[fail2ban & Brute-Force Defence|fail2ban]]'s job; the dynamic set above works without a daemon but only sees connection **rates**.

### A2. Connection tracking (conntrack)
- Entries: `cat /proc/net/nf_conntrack` (I saw `TIME_WAIT src=192.0.2.2 dst=192.0.2.1 sport=… dport=8081`), or `conntrack -L` / `conntrack -C` (package `conntrack`/`conntrack-tools`).
- Capacity: `sysctl net.netfilter.nf_conntrack_max`; if the kernel log shows `nf_conntrack: table full, dropping packet`, raise it (and the hash size) for busy gateways and load balancers. The runbook is in [[Network Troubleshooting|Network Troubleshooting]].
- Loose pickup: `net.netfilter.nf_conntrack_tcp_loose=1` (default) lets conntrack adopt mid-stream connections, yet in my test an already-open connection was still **not** matched as established when the first stateful ruleset was loaded, so do not count on it.
- Rules with no `ct` expression and no NAT do not need tracking; very high-rate stateless forwarding can be sped up with `notrack` in the `raw` hook.

### A3. Routers, NAT and forwarding
A gateway needs three things: **forwarding enabled**, a **forward** policy that allows the right flows, and **NAT** where addresses are private. This ruleset passed `nft -c` and loaded cleanly:

```nft
flush ruleset
table inet filter {
  chain forward {
    type filter hook forward priority filter; policy drop;
    ct state established,related accept
    iifname "lan0" oifname "wan0" accept                         # LAN may go out
    iifname "wan0" oifname "lan0" ct status dnat accept          # only DNAT'ed (port-forwarded) traffic may come in
  }
}
table ip nat {
  chain prerouting {
    type nat hook prerouting priority dstnat; policy accept;
    iifname "wan0" tcp dport 8443 dnat to 192.0.2.10:443         # port forward to an internal server
  }
  chain postrouting {
    type nat hook postrouting priority srcnat; policy accept;
    oifname "wan0" masquerade                                    # hide the LAN behind the WAN address
  }
}
```

```bash
echo 'net.ipv4.ip_forward = 1' | sudo tee /etc/sysctl.d/90-forward.conf && sudo sysctl --system
```

Equivalents: firewalld `--add-masquerade` and `--add-forward-port=port=8443:proto=tcp:toport=443:toaddr=192.0.2.10`; ufw `before.rules` `*nat` section. Use `masquerade` when the WAN address changes (DHCP), `snat to ADDR` when it is fixed. `redirect to :PORT` (used above) is the same-host version.

### A4. Containers, Kubernetes and firewalls
Container engines and orchestrators program their own NAT/forward rules (Docker via iptables chains such as `DOCKER` and `DOCKER-USER`; Podman's `netavark` can use iptables, nftables or the firewalld driver; Kubernetes `kube-proxy` and CNI plugins manage theirs). Rules:
- **Never flush** the whole ruleset on a container host; it removes their rules and breaks networking until the daemon restarts.
- Put your own policy in a **separate table or chain** they do not own (`DOCKER-USER` for Docker; your own `inet` table with a priority you chose).
- Verify exposure from **outside** (`nmap` from another host), not from `ufw status`.
- Podman and `firewalld`: rootless Podman does not open host ports by itself; published ports still need a firewall rule on the host zone.

### A5. Hardening patterns
- **Default deny both ways**: also set `output` policy drop on high-security servers, allowing DNS, NTP, package mirrors and the update proxy. High effort, high value.
- **Allowlists via sets** for admin access (management network, VPN subnet).
- **Rate-limit** new connections for SSH and similar services; log with `limit rate` so the log cannot be flooded.
- **Reverse-path filtering** (A1) plus `net.ipv4.conf.all.rp_filter=1` and `net.ipv4.tcp_syncookies=1` (usually the default).
- **Drop invalid** packets early (`ct state invalid drop`).
- **Keep rulesets in Git**, validate with `nft -c -f` in CI, and deploy with Ansible; see [[Ansible Basics|Ansible Basics]] and [[Git for Sysadmins|Git for Sysadmins]].

### A6. Host firewall vs cloud and network firewalls
A **security group** or **NACL** filters before packets reach the VM; a **corporate firewall** filters before the datacentre. They do not replace the host firewall: they are other layers (defence in depth). When debugging, test each layer in turn (from outside → security group → host firewall → service) and remember that cloud security groups are **stateful** while network ACLs are often **stateless** (return traffic needs its own rule).

### A7. Configuration management
- Ansible: `ansible.posix.firewalld` (service, port, zone, source, `permanent` and `immediate` flags), `community.general.ufw`, and the `template` module for nft files with a handler that runs `nft -c -f` first and `nft -f` second.
- Image builds and kickstart: `firewall-offline-cmd` (firewalld config without the daemon).
- Always apply the rule **and** the SELinux port label in the same play (RHEL).

---

## Quick Cheat Sheet

```bash
# who is listening / what is the firewall doing
sudo ss -ltnp ; systemctl is-active firewalld ufw nftables ; sudo nft list ruleset

# firewalld (RHEL)
sudo firewall-cmd --state ; --get-active-zones ; --list-all ; --get-services
sudo firewall-cmd --permanent --add-service=http --add-port=8080/tcp ; sudo firewall-cmd --reload
sudo firewall-cmd --add-port=8080/tcp --timeout=300       # temporary test rule
sudo firewall-cmd --runtime-to-permanent ; --query-port=8080/tcp ; --check-config
sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="192.0.2.0/24" port port="22" protocol="tcp" accept'
sudo firewall-cmd --zone=public --add-forward-port=port=8081:proto=tcp:toport=8080
sudo nmcli connection modify ens192 connection.zone work

# ufw (Ubuntu)
sudo ufw default deny incoming ; sudo ufw allow OpenSSH ; sudo ufw enable
sudo ufw allow 80/tcp ; sudo ufw allow from 192.0.2.0/24 to any port 8080 proto tcp
sudo ufw limit 22/tcp ; sudo ufw status numbered ; sudo ufw delete 3 ; sudo ufw insert 1 deny from 203.0.113.9
sudo ufw show added ; sudo ufw --dry-run allow 443/tcp ; sudo ufw --force reset

# nftables
sudo nft -c -f /etc/nftables.conf ; sudo nft -f /etc/nftables.conf     # check, then load atomically
sudo nft -a list chain inet filter input ; sudo nft delete rule inet filter input handle N
sudo nft insert rule inet filter input tcp dport 8080 accept
sudo systemctl enable --now nftables                                   # load the file at boot

# translate / compare
iptables-translate -A INPUT -p tcp --dport 22 -j ACCEPT
iptables -V          # shows (nf_tables) or (legacy)

# client-side error:  refused = nothing listening or reject | timeout = drop/upstream | no route = firewalld reject
```

---

## Connections
- **Parent:** [[18 - Security Hardening]]
- **Sibling Sub-Nodes:** [[SELinux]], [[AppArmor]], [[Sudoers & PAM|Sudo_and_PAM]], [[fail2ban & Brute-Force Defence]], [[Auditd]], [[TLS Certificates]], [[CIS Baselines & OpenSCAP|Hardening_Baselines]]
- **Related Spine Notes:** [[13 - Networking]], [[Network Configuration]], [[Network Troubleshooting]], [[Network Diagnostics & Packet Capture]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[Podman]], [[09 - Service Management (systemd)]]
