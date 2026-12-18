---
title: "Cockpit Web Console"
parent: "[[22 - Cloud & Virtualization]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "Cockpit"
tags: [devops, linux, rhel, cockpit, web-console, gui, sysadmin, virtualization]
category: Linux Roadmap
verified: 2026-12-17
---

# Cockpit Web Console

**Parent:** [[22 - Cloud & Virtualization]]

> [!info] Sub-Node
> Every tool covered so far in this roadmap has been command-line based. Cockpit is the exception worth knowing deliberately: a **web-based administration interface** built into RHEL (and available on Ubuntu/Debian) that exposes many of the same things already learned — services, storage, networking, logs, VMs via [[Virtualization: KVM & libvirt|libvirt]] — through a browser, running directly on the managed server itself with no separate management server required. It's grouped under this parent specifically because its most distinctive, frequently-used capability is a genuinely convenient GUI for exactly the KVM/libvirt VM management already covered.

---

## 1. What Cockpit Actually Is — And Isn't

> [!model] Mental model: a web page over the same system tools
> Cockpit is not a separate management system: it talks to the same services you use from the shell (systemd, NetworkManager, storage, libvirt, the journal) through their normal interfaces, as the user who logged in. A change made in Cockpit is the real change, visible to `systemctl` or `nmcli` straight away, and the other way round. It runs on demand behind a socket on port 9090, so it costs nothing when nobody uses it.

Cockpit is a lightweight web server (`cockpit.socket`/`cockpit.service`) that runs *on* the Linux machine being managed, serving a web UI reachable at `https://<server-ip>:9090` from any browser, with no agent to separately install and no central management server required — each machine runs its own Cockpit independently. This is a meaningfully different architecture from a centralized fleet-management tool: Cockpit manages the one machine it's running on, not a fleet of many servers from one dashboard (that's squarely [[19 - Automation & Config Management]]'s territory instead).

```bash
systemctl status cockpit.socket
systemctl enable --now cockpit.socket     # enable and start, listening on-demand
```

> [!note] Cockpit doesn't do anything a terminal couldn't already do
> This is worth stating plainly, since it's easy to mistake Cockpit for a replacement for command-line skill: everything Cockpit's UI does, it does by calling the exact same underlying tools and APIs already covered throughout this roadmap — `systemctl`, `journalctl`, `nmcli`/NetworkManager, LVM tools, libvirt. Cockpit is a *convenience layer* on top of skills that still need to exist independently (a server with no GUI reachable, or Cockpit itself down, still needs to be managed via SSH and the command line) — not a substitute for the underlying knowledge this entire roadmap otherwise builds.

**Practice:**

- [ ] Enable Cockpit on a test VM and reach its web UI from a browser on the same network

---

## 2. What's Actually in the UI

| Section | What it shows/does | Equivalent command-line tool already covered |
| :--- | :--- | :--- |
| **Overview** | CPU/memory/disk/network graphs, basic system info | `top`, [[sar, sysstat & tuned\|Sysstat and Tuning]] |
| **Logs** | Browsable, filterable system log viewer | `journalctl` ([[System Logging\|System Logging (rsyslog, journald)]]) |
| **Storage** | Disk/partition/LVM management, mounting | [[LUKS Disk Encryption\|LUKS Encryption]], [[Software RAID (mdadm)\|RAID (mdadm)]], LVM commands |
| **Networking** | Interface configuration, firewall rules | `nmcli`, [[IP Routing]] |
| **Services** | Start/stop/enable systemd units | `systemctl` |
| **Accounts** | User/group management | `useradd`, `usermod`, and [[Sudoers & PAM]]'s group-based sudo access |
| **Software Updates** | Available package updates, applying them | `dnf`/`apt`, [[Patch Management]] |
| **Virtual Machines** | Create/manage KVM VMs graphically | `virsh`/`virt-install` ([[Virtualization: KVM & libvirt]]) |
| **Terminal** | A full terminal session, directly in the browser | SSH itself |

That last row is worth calling out specifically: Cockpit includes an actual in-browser terminal, which means it never fully locks an administrator out of the command line even while using the GUI for everything else — a deliberate design choice recognizing that the GUI is a convenience, not a cage.

**Practice:**

- [ ] Walk through each major panel (Storage, Networking, Services, Logs) and identify the exact command-line equivalent for at least three of them
- [ ] Use Cockpit's in-browser terminal to run a command, confirming it behaves identically to a normal SSH session

---

## 3. Why This Matters Specifically for KVM/libvirt VM Management

The **Virtual Machines** panel in Cockpit is genuinely one of its most practically useful features, and the reason it's grouped under this parent node specifically: it provides a visual console directly into a VM's display (useful for exactly the scenario [[Virtualization: KVM & libvirt]] already flagged — reaching a VM's console when it has no network connectivity yet, mid-installation or during a networking misconfiguration), alongside point-and-click VM creation, start/stop, and resource allocation — all backed by the same libvirt API `virsh` already talks to.

```bash
# Cockpit's VM management requires this package specifically
dnf install cockpit-machines    # RHEL
apt install cockpit-machines    # Ubuntu
```
A VM created through Cockpit's UI is fully visible to and manageable via `virsh` afterward, and vice versa — both are simply different clients talking to the same underlying libvirt daemon, exactly the same "one source of truth, multiple interfaces to it" relationship already seen between `virt-install` and libvirt's own stored XML configuration.

**Practice:**

- [ ] Install `cockpit-machines` and create or manage a KVM VM through the UI, then confirm it's visible via `virsh list --all` from the terminal

---

## 4. Multi-Server Management via "Add Host"

Cockpit supports adding other remote machines to a single Cockpit session (Dashboard → Add New Host), letting an administrator switch between managing several servers from one browser tab without re-authenticating to each separately. This is a convenience layer on top of SSH, not a true centralized management platform — it still requires that each added host be running its own Cockpit instance and be independently reachable; it doesn't aggregate data across hosts the way a genuine fleet-monitoring or centralized-logging solution (see [[Centralized Logging]], [[Monitoring]]) does. Worth recognizing this distinction clearly: Cockpit makes managing a *handful* of individual servers more convenient, but isn't the tool reached for once fleet size grows past that.

---

> [!lab] Lab `cockpit-port`: Enable Cockpit on its own port, and lock it down
> Prometheus already uses port 9090, so serve Cockpit on 9091 with a drop-in for `cockpit.socket`. Someone let root log in to Cockpit: undo that, so root is refused even with its right password, and make idle sessions end after 15 minutes. Log in as `student` (password `student`) at `https://localhost:9091` to try it. In `/root/answers/cockpit.txt`, name the commands behind the Services, Logs and Storage pages.
>
> ```bash
> lab setup cockpit-port
> lab shell
> lab check cockpit-port
> ```
>
> - [ ] Lab `cockpit-port` passed

## 5. What You Will Actually Encounter at Work

- **A new RHEL server having Cockpit enabled by default**, and a junior admin or a less CLI-comfortable team member using it as their primary interface — recognizing that this is a legitimate, fully-supported way to administer the box (not a "wrong" or lesser approach) while still ensuring the underlying command-line skills are also developed is a reasonable, balanced expectation in a real team.
- **Needing quick visual confirmation of disk/storage layout** (LVM volume groups, mount points) without mentally parsing `lsblk`/`vgs`/`lvs` text output — Cockpit's Storage panel often communicates the same information faster, visually, especially useful when explaining a layout to someone else over a screen share.
- **Firewall exposure concerns.** Cockpit listens on port 9090 by default and is reachable over the network — in a hardened environment (see [[18 - Security Hardening]], [[CIS Baselines & OpenSCAP]]), deciding whether Cockpit should be enabled at all on a given server, and if so, restricting access to it via firewall rules or VPN-only reachability, is a legitimate real hardening decision, not something to leave on by default without consideration everywhere.
- **Using Cockpit's in-browser terminal when SSH itself is temporarily unavailable** for some other reason, but Cockpit's web port is still reachable — a genuinely useful fallback access path in certain failure scenarios, directly relevant to [[Incident Response & Runbooks]]'s broader point about having more than one way to reach a system during an incident.
- **Confusion between "Cockpit is down" and "the server is down."** Since Cockpit is its own separate service, it can fail or be stopped independently of the rest of the system still running perfectly fine — a real, sometimes-confusing troubleshooting moment for someone who's only ever interacted with a given server through Cockpit and loses that access without the system itself actually having a problem.

**Practice:**

- [ ] Consider (and decide, with reasoning) whether Cockpit should remain enabled and reachable on a server you're responsible for, given your actual network/security posture

---

## 6. Where This Fits RHCSA / Linux+ / Real Work

> [!warning] Scope check for certification prep
> Cockpit itself isn't typically a named, heavily-tested item on the RHCSA or Linux+ exam objectives — both exams are fundamentally command-line-focused by design, testing the underlying skills (systemd, storage, networking, users) rather than any particular GUI front-end to them. Cockpit is genuinely useful, real-world-relevant knowledge — RHEL ships and enables it, and plenty of real environments use it day to day — but it's additive context on top of certification prep, not a substitute for the command-line fluency the exams actually test.

---

## 7. Advanced / Troubleshooting

- **Cockpit plugins/modules**: beyond the built-in panels, additional Cockpit modules exist for more specialized purposes (Podman container management, for instance — directly relevant to [[16 - Containerization]]) — the panel set shown isn't fixed, and can be extended by installing additional Cockpit-related packages.
- **Running Cockpit behind a reverse proxy**: in environments wanting one consistent external hostname/TLS certificate rather than exposing each server's own port 9090 directly, Cockpit can be placed behind an nginx/HAProxy reverse proxy (see [[Web Servers & Reverse Proxy]]) — the same TLS-termination pattern already covered, applied to this specific admin interface.
- **Cockpit's own authentication**: by default, Cockpit authenticates using the same local system accounts (and PAM — see [[Sudoers & PAM]]) already in use for SSH/console login — it doesn't introduce a separate, parallel user database to manage, which is a deliberate design choice keeping it consistent with the rest of the system's access control.
- **SELinux and Cockpit**: like most RHEL services, Cockpit's own operations are subject to SELinux policy — an action that mysteriously fails only through Cockpit's UI while the equivalent raw command works fine from the terminal is a reasonable prompt to check `ausearch -m avc` (see [[Auditd|Auditing with auditd]]) for a Cockpit-related SELinux denial specifically.

---

## Self-Check Questions

> [!question]- 1. What is Cockpit, and what does it run on?
> A web console served by the machine it manages, at `https://SERVER:9090`. It drives the same interfaces you use from the shell (systemd, NetworkManager, storage, libvirt, the journal) as the user who logged in, so nothing it does is hidden from the command line.

> [!question]- 2. How do you turn Cockpit on, and why is it a socket rather than a service you enable?
> `systemctl enable --now cockpit.socket`. systemd listens on port 9090 and starts `cockpit.service` only when someone connects, so it costs nothing while unused.

> [!question]- 3. How does a user sign in to Cockpit, and with what rights?
> With their normal system account through PAM. They get exactly that account's rights; administrative actions need sudo rights, which Cockpit asks for ("administrative access").

> [!question]- 4. Which package adds VM management, and can `virsh` see a VM created in Cockpit?
> `cockpit-machines`. Yes: both are clients of the same libvirt daemon, so a VM made in either tool appears in the other.

> [!question]- 5. Port 9090 is taken by Prometheus. How do you move Cockpit to 9091?
> A drop-in for the socket, e.g. `systemctl edit cockpit.socket` with `[Socket]`, an empty `ListenStream=` (to clear 9090) and `ListenStream=9091`, then `daemon-reload` and restart the socket. On SELinux hosts also label the port, `semanage port -a -t websm_port_t -p tcp 9091`, and open it in the firewall.

> [!question]- 6. How do you stop root from logging in to Cockpit?
> List `root` in `/etc/cockpit/disallowed-users`. Admins then sign in as themselves and use sudo.

> [!question]- 7. How do you make idle Cockpit sessions log out?
> `IdleTimeout=` (minutes) in the `[Session]` section of `/etc/cockpit/cockpit.conf`.

> [!question]- 8. In a hardened environment, what do you decide about Cockpit's port?
> Whether it should be reachable at all: close it (`firewall-cmd --remove-service=cockpit`), limit it to an admin network, or put it behind a reverse proxy with a proper certificate.

> [!question]- 9. Cockpit's page won't load, but SSH works. Is the server down?
> No. Cockpit is its own service; check `systemctl status cockpit.socket cockpit.service`, the firewall, and `ss -tlnp | grep 9090`.

> [!question]- 10. Why is Cockpit no substitute for command-line skill on the RHCSA?
> The exam tests the commands themselves, and every Cockpit action maps to one (`systemctl`, `nmcli`, LVM tools, `journalctl`). Use Cockpit to see layouts, not to avoid learning the tools.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Install | `dnf install cockpit cockpit-machines` · `apt install cockpit cockpit-machines` |
| Enable | `systemctl enable --now cockpit.socket` |
| Open in the firewall | `firewall-cmd --add-service=cockpit --permanent && firewall-cmd --reload` |
| Change the port | `systemctl edit cockpit.socket` → `[Socket]` `ListenStream=` then `ListenStream=9091` |
| SELinux label for a new port | `semanage port -a -t websm_port_t -p tcp 9091` |
| Block root | `echo root >> /etc/cockpit/disallowed-users` |
| Idle logout | `/etc/cockpit/cockpit.conf`: `[Session]` `IdleTimeout=15` |
| Is it listening | `ss -tlnp \| grep 9090` · `systemctl status cockpit.socket` |

---

## Connections
- **Parent Node:** [[22 - Cloud & Virtualization]]
- **Related Notes:** [[Virtualization: KVM & libvirt]], [[System Logging|System Logging (rsyslog, journald)]], [[Sudoers & PAM]], [[Patch Management]], [[Incident Response & Runbooks]], [[Auditd|Auditing with auditd]], [[Web Servers & Reverse Proxy]]
