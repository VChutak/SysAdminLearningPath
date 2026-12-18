---
title: "Services Running"
parent: "[[06 - Server Review]]"
status: sub-node
difficulty: easy
aliases:
  - "Services Running (systemctl, ss, Process Trees & Zombie Daemons)"
tags: [devops, linux, services, systemd, systemctl, ss, ports, daemons, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Services Running (`systemctl`, `ss`, Process Trees & Zombie Daemons)

**Parent:** [[06 - Server Review]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> When you take over an unfamiliar server, or log in during an incident, you need a quick, trustworthy picture of three things: **what is supposed to run** (systemd units, enabled at boot), **what is actually running** (processes, their state and owners), and **what is listening on the network** (`ss -tulpn`). Comparing them exposes crashed or crash-looping services, services that run but don't listen where clients expect, port conflicts (`Address already in use`), forgotten hand-started processes, and things that shouldn't be there at all. This note is the **review** angle; creating and managing units is covered in [[09 - Service Management (systemd)]], [[Starting / Stopping Services]], [[Checking Service Status]], and [[Creating New Services]].

> [!abstract] What you will be able to do after this note
> - Produce a service inventory: failed, running, enabled, disabled, masked, timers, sockets
> - Read `systemctl status` and the **LOAD / ACTIVE / SUB** states correctly
> - Map every **listening port** to a process and its systemd unit, and spot loopback-only binds
> - Recognize **socket activation**, container port publishing, and processes outside systemd
> - Understand **process trees**, cgroups, and **zombie** and orphan processes
> - Verify a service is reachable end-to-end (local, firewall, SELinux, remote)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Start, stop, and check the status of network services*; *start and stop services and configure services to start automatically at boot*; *identify CPU/memory intensive processes and kill processes*; *configure firewall settings using firewall-cmd*; SELinux port labels (*manage SELinux port labeling*) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **2.5** systemd; **5.2** Hardware, storage and OS issues. Topics: System Management: systemd units and states, `ss`, process states (zombies); Troubleshooting: services not starting, port conflicts |
> | **LPIC-1 (v5.0)** | **101.3** Change runlevels / boot targets and shutdown or reboot the system; **103.5** Create, monitor and kill processes; **109.3** Basic network troubleshooting; **110.2** Setup host security. Topics: Targets and services; `ps`, `pstree`; `ss`, `netstat`, `lsof`; turning off network services you don't use |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Networking: Monitor and troubleshoot networking |

> [!warning] Exam tip
> Every service task on the RHCSA ends with the same three checks: **`systemctl is-active`**, **`systemctl is-enabled`**, and "can a client actually reach it?" (`ss -tlnp`, `firewall-cmd --list-all`, `curl`). A service that's running now but not **enabled** won't survive the reboot that grading usually involves.

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y httpd psmisc lsof nmap-ncat      # RHEL (psmisc = pstree/fuser/killall)
sudo apt install -y apache2 psmisc lsof netcat-openbsd   # Ubuntu
sudo systemctl enable --now httpd     # RHEL
sudo systemctl enable --now apache2   # Ubuntu
```
You'll also create a deliberately broken unit (Section 1.4) and a zombie process (Section 4.3) in the labs.

---

## 1. Auditing systemd Service States (`systemctl`)

> [!model] Mental model: a service, a process and a port are three views of one thing
> systemd knows **units**, the kernel knows **processes**, and the network sees **ports**. Most audit questions are about linking them: which process holds port 8080, and which unit started it? `ss -tlnp` goes from port to PID, `systemctl status PID` goes from PID to unit, and the unit's cgroup lists every process it owns.

```flow
dir: right
title: Who is listening on port 8080?
ss -tlnp | port 8080, pid=1432
-> PID to unit
systemctl status 1432 | demo-api.service
-> unit to processes
cgroup | every process the unit owns
```

### 1.1 The first five commands on any server
```bash
systemctl --failed                                         # 1. anything failed? (ALWAYS first)
systemctl is-system-running                                # 2. running / degraded (= something failed) / starting / maintenance
systemctl list-units --type=service --state=running --no-pager      # 3. what runs now
systemctl list-unit-files --type=service --state=enabled --no-pager # 4. what starts at boot
systemctl list-timers --all --no-pager                     # 5. scheduled jobs (the modern cron; see [[Creating New Services]])
```
Useful variations:
```bash
systemctl list-units --type=service --all             # also inactive/dead units that are loaded
systemctl list-unit-files --state=masked              # units blocked from starting
systemctl list-sockets                                # sockets systemd listens on for services (1.5)
systemctl status nginx postgresql                     # several at once
systemctl is-active sshd; systemctl is-enabled sshd   # one-word answers (scripts: exit codes 0/non-0)
systemctl show -p ActiveEnterTimestamp,NRestarts,MainPID nginx   # when it started, how often it restarted
```

### 1.2 Reading `systemctl status`
```text
● nginx.service - The nginx HTTP and reverse proxy server
     Loaded: loaded (/usr/lib/systemd/system/nginx.service; enabled; preset: disabled)
    Drop-In: /etc/systemd/system/nginx.service.d
             └─override.conf
     Active: active (running) since Fri 2026-11-27 09:14:02 EET; 21h ago
   Main PID: 1140 (nginx)
      Tasks: 5 (limit: 23116)
     Memory: 9.8M
        CPU: 1.204s
     CGroup: /system.slice/nginx.service
             ├─1140 "nginx: master process /usr/sbin/nginx"
             └─1141 "nginx: worker process"
Nov 27 09:14:02 web01 systemd[1]: Started The nginx HTTP and reverse proxy server.
```
| Line | What to check |
| :--- | :--- |
| **Loaded** | Unit file path (`/usr/lib/systemd/system` = package; `/etc/systemd/system` = admin), **enabled/disabled/static/masked**, and the vendor **preset** |
| **Drop-In** | Local overrides exist (`systemctl cat nginx` shows the merged result) |
| **Active** | State and **since when** (did it restart recently?) |
| Main PID / CGroup | The process tree belonging to the service |
| Log lines | The last journal lines; `journalctl -u nginx -n 50` for more (see [[Checking Service Logs]]) |

### 1.3 LOAD vs. ACTIVE vs. SUB

`systemctl list-units` shows three state columns:
| Column | Common values | Meaning |
| :--- | :--- | :--- |
| **LOAD** | `loaded`, `not-found`, `masked`, `error` | Was the unit file read? `not-found` = referenced but missing (often a removed package) |
| **ACTIVE** | `active`, `inactive`, `activating`, `deactivating`, `failed`, `reloading` | The high-level state |
| **SUB** | `running`, `exited`, `dead`, `auto-restart`, `start-pre`, `listening` (sockets), `waiting` (timers), `mounted` | Type-specific detail |

The combinations you'll meet:
- **`active (running)`**: a long-running daemon (sshd, nginx, chronyd). Healthy, assuming it actually works.
- **`active (exited)`**: a `Type=oneshot` service with `RemainAfterExit=yes` that ran its job successfully and finished (e.g. `firewalld`-adjacent setup units, `netfilter-persistent`, `cloud-final`, `kdump`'s setup, `lvm2-monitor`). **Normal.**
- **`inactive (dead)`**: not running. Normal for disabled services and for services that are only triggered by a timer, socket, or another unit.
- **`activating (auto-restart)`**: the service died and systemd is waiting `RestartSec=` before trying again (it has `Restart=on-failure` or `always`). Repeated = a **crash loop**; check `NRestarts` and the journal.
- **`failed (Result: exit-code | signal | core-dump | timeout | oom-kill | start-limit-hit)`**: it ended abnormally. A service **without** `Restart=` fails on its first crash; one **with** `Restart=` ends here after hitting the start rate limit (`start-limit-hit`: by default more than 5 starts in 10 s).

```bash
sudo journalctl -u myapp -n 50 --no-pager      # why did it fail?
sudo systemctl reset-failed myapp              # clear the failed state / start-limit counter
sudo systemctl restart myapp
```

### 1.4 Enablement states (`systemctl is-enabled`)
| State | Meaning |
| :--- | :--- |
| `enabled` | Starts at boot (symlink in a `*.wants/` directory) |
| `disabled` | Doesn't start at boot (can still be started by hand or as a dependency) |
| `static` | No `[Install]` section: can't be enabled; started only as a dependency (many helper units) |
| `indirect` | Enabled through another unit (often a socket or timer) |
| `masked` | Linked to `/dev/null`: **cannot start at all**, even by hand or as a dependency (`systemctl unmask` to undo) |
| `generated` / `transient` | Created at boot by a generator (fstab mounts, SysV scripts) or at runtime (`systemd-run`) |
| `alias` | Another name for a unit (e.g. `sshd.service` → `ssh.service` on Ubuntu) |

> [!note] Distro presets: installed doesn't mean enabled
> **RHEL**'s presets leave most newly installed services **disabled**: after `dnf install httpd` you must `systemctl enable --now httpd`. **Ubuntu** usually **enables and starts** services when the package is installed. "Preset" in `systemctl status` shows the vendor default.

### 1.5 Socket activation: systemd listens, the service starts later
Some services aren't running until the first connection arrives: **systemd itself** holds the listening socket, then starts the service. In `ss -tlnp` the port appears owned by **`systemd`** (PID 1).
```bash
systemctl list-sockets                    # LISTEN address → socket unit → service it activates
sudo ss -tlnp | grep systemd
# Examples: cockpit.socket (9090, RHEL), ssh.socket (22, Ubuntu 22.10+), cups.socket, libvirtd sockets
```
So on Ubuntu 22.10+ you configure the SSH port in `ssh.socket` (or a drop-in), not only in `sshd_config`.

**Practice:**

- [ ] On both distros: `systemctl --failed`, `systemctl is-system-running`, running services, enabled unit files, timers, sockets, masked units
- [ ] Install a package that ships a service (e.g. `httpd`/`apache2`) and compare its state right after install on RHEL vs. Ubuntu (`systemctl is-enabled`, `is-active`, `status` preset line)
- [ ] Read a full `systemctl status` for `sshd`/`ssh`; find the unit file path, drop-ins (`systemctl cat`), main PID, and cgroup
- [ ] Create a crash-looping test unit: `/etc/systemd/system/crashy.service` with `ExecStart=/bin/false`, `Restart=always`, `RestartSec=2`; start it; watch `activating (auto-restart)`, then `failed (Result: start-limit-hit)`; check `NRestarts`; `reset-failed` and remove it
- [ ] Find an `active (exited)` unit and explain why it's normal (`systemctl cat` shows `Type=oneshot` + `RemainAfterExit=yes`)
- [ ] Ubuntu 22.10+: find `ssh.socket` in `systemctl list-sockets` and see `systemd` owning port 22 in `ss`

---

## 2. Correlating Services to Open Network Ports (`ss -tulpn`)

A service in `active (running)` state doesn't prove it accepts traffic. Check **which address and port** it actually bound to.
```bash
sudo ss -tulpn          # -t TCP · -u UDP · -l listening · -p process (needs root to see others') · -n numeric
sudo ss -tlnp           # TCP only (the usual case)
# Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process
# tcp   LISTEN 0      511          0.0.0.0:80         0.0.0.0:*     users:(("nginx",pid=1140,fd=6),("nginx",pid=1141,fd=6))
# tcp   LISTEN 0      4096       127.0.0.1:5432       0.0.0.0:*     users:(("postgres",pid=982,fd=7))
# tcp   LISTEN 0      128             [::]:22            [::]:*     users:(("sshd",pid=801,fd=4))
```

### Reading the Local Address
| Bound to | Who can connect |
| :--- | :--- |
| `0.0.0.0:80` | Any IPv4 address of the host (all interfaces) |
| `[::]:80` or `*:80` | All IPv6 addresses, and usually IPv4 as well (dual-stack, unless `IPV6_V6ONLY`) |
| `127.0.0.1:5432` / `[::1]:5432` | **Only this host** (loopback). Remote clients get `Connection refused` |
| `10.0.10.5:8080` | Only via that specific address |
| `%eth0` suffix | Bound to a specific interface |

### Key diagnostic clues
- **Loopback-only bind** (`127.0.0.1:8080`): `curl localhost:8080` works on the box, but load balancers and other servers get `Connection refused`. Fix the application's listen address (often deliberate for databases and admin APIs: then it's a feature).
- **Not listening at all:** the service may have failed to bind (look in its journal for `Address already in use` or `Permission denied`), be listening on a different port than you think, or be socket-activated (owned by `systemd`).
- **Port conflict** (`bind() to 0.0.0.0:80 failed (98: Address already in use)`):
  ```bash
  sudo ss -tlnp 'sport = :8080'      # who holds it?
  sudo lsof -iTCP:8080 -sTCP:LISTEN
  sudo fuser -v 8080/tcp
  ```
- **SELinux on RHEL:** a service configured for a **non-standard port** fails with `Permission denied` on bind, because the port has no matching SELinux label. Check with `sudo semanage port -l | grep http_port_t`; allow with `sudo semanage port -a -t http_port_t -p tcp 8081`; confirm with `sudo ausearch -m AVC -ts recent` (see [[File Permissions]]).
- **Ports below 1024** need root or the capability `CAP_NET_BIND_SERVICE` (systemd: `AmbientCapabilities=CAP_NET_BIND_SERVICE`).
- **Accept queue overflow:** on a `LISTEN` socket, **`Recv-Q`** is the number of connections waiting to be `accept()`ed, and **`Send-Q`** is the maximum backlog. If `Recv-Q` reaches `Send-Q` under load, the application can't keep up: the kernel drops new connection attempts (clients see timeouts or retries). Confirm with `nstat -az TcpExtListenOverflows TcpExtListenDrops` (counters rising), then fix the application's capacity or raise its backlog (bounded by `net.core.somaxconn`).

### Other useful `ss` views
```bash
ss -s                                          # summary: totals per state
sudo ss -tnp state established '( dport = :443 or sport = :443 )'   # active HTTPS connections
ss -tn state time-wait | wc -l                 # many TIME-WAIT: lots of short connections (usually fine)
sudo ss -xlp                                   # UNIX sockets (e.g. /run/php-fpm/www.sock, docker.sock)
ss -tlnH | awk '{print $4}' | sort -u          # just the listening addresses (H = no header)
```

### Is it reachable from outside?
Listening is step one. End to end:
```bash
curl -sv http://127.0.0.1:80/ -o /dev/null           # 1. locally
sudo firewall-cmd --list-all                          # 2. RHEL firewall: is the service/port allowed?
sudo ufw status verbose                               #    Ubuntu (if ufw is enabled)
nc -zv web01.example.com 80                           # 3. from ANOTHER machine (or: curl, nmap -p 80)
```
Also cloud security groups / network ACLs, and the load balancer's health check.

---

> [!lab] Lab `services-listeners`: Which service is listening where?
> Three services listen on random ports. Find the one listening on all interfaces (`ss -tlnp`), work out which systemd unit runs it, then stop, disable and mask it. Also write `report_api_port=` with the port of the `report-api` service to `/root/answers/ports.txt`.
>
> ```bash
> lab setup services-listeners
> lab shell
> lab check services-listeners
> ```
>
> - [ ] Lab `services-listeners` passed

**Practice:**

- [ ] `mask` a test service, try to start it, `unmask` it
- [ ] Change Apache/httpd to listen on `127.0.0.1:8080`; confirm with `ss`, `curl` locally (works) and from another VM (refused); revert
- [ ] RHEL: set httpd to port 8081, see it fail with `Permission denied`, find the AVC, fix it with `semanage port -a -t http_port_t -p tcp 8081`, open the port in firewalld, test from another VM
- [ ] Create a port conflict (`python3 -m http.server 8080` in one terminal, then start a service on 8080); find the holder with `ss 'sport = :8080'`, `lsof -i :8080`, `fuser -v 8080/tcp`
- [ ] For one service, do the full check: `is-active`, `is-enabled`, `ss -tlnp`, `firewall-cmd --list-all` / `ufw status`, `curl` locally, `nc -zv` from another VM

## 3. Mapping Processes to Services (Process Trees & cgroups)

```bash
pstree -ap                         # full tree with PIDs and arguments (psmisc)
pstree -ap $(pgrep -o nginx)       # just one service's tree
ps -eo pid,ppid,user,stat,etime,unit,cmd --sort=unit | less   # every process with its systemd unit
ps -o pid,unit,user,args -p 1140   # which unit owns PID 1140?
systemctl status 1140              # same question, answered by systemctl
systemd-cgls                       # cgroup tree: system.slice (services), user.slice (logins), machine.slice (VMs/containers)
systemd-cgls -u nginx.service      # one service's processes
systemd-cgtop                      # live CPU/memory/IO per cgroup (needs accounting; on by default on cgroup v2)
```
- Every systemd service has its own **cgroup**, so systemd can see and stop **all** its processes, including children that double-forked. That's why `systemctl stop` is more reliable than killing a PID.
- `system.slice` = services; `user.slice/user-1000.slice/session-5.scope` = things started from a login session; `machine.slice` = VMs and systemd-nspawn/podman containers (depending on setup).

**Practice:**

- [ ] `sudo ss -tulpn`; map every listening port to a process and unit (`ps -o pid,unit,args -p PID` or `systemctl status PID`)
- [ ] `pstree -ap`, `systemd-cgls`, `systemd-cgtop`: find nginx/httpd workers and sshd sessions
- [ ] Start `nohup sleep 9999 &` and find it under `user.slice` (`ps -o pid,unit,cmd -p $!`); then run the same as a transient service with `sudo systemd-run --unit=sleeper sleep 9999` and find it under `system.slice`

---

## 4. Process States, Zombies, and Orphans

### 4.1 Process state codes (`ps` STAT column, `top` S column)
| Code | State | Note |
| :--- | :--- | :--- |
| `R` | Running or runnable | |
| `S` | Interruptible sleep (waiting for an event) | Most processes, most of the time |
| `D` | Uninterruptible sleep (usually I/O) | Counts toward load; often unkillable (see [[Uptime and Load]]) |
| `T` / `t` | Stopped (Ctrl+Z, `SIGSTOP`) / being traced | `kill -CONT PID` resumes |
| **`Z`** | **Zombie** (defunct) | Finished, but its parent hasn't collected its exit status |
| `I` | Idle kernel thread | Ignore |
| Modifiers | `s` session leader · `l` multi-threaded · `+` foreground · `<` high priority · `N` low priority | |

### 4.2 Zombies
When a process exits, the kernel keeps a tiny entry (PID + exit status) until the **parent** reads it with `wait()`. Until then it's a **zombie** (`<defunct>` in `ps`).
```bash
ps -eo pid,ppid,stat,cmd | awk '$3 ~ /^Z/'     # list zombies and their PARENT (PPID)
top                                           # header: "... 3 zombie"
```
- Zombies use **no CPU or memory**, only a PID slot. A few are harmless; thousands mean a **buggy parent** and can exhaust PIDs (`cat /proc/sys/kernel/pid_max`; services also have `TasksMax=`).
- You **can't kill a zombie** (it's already dead): `kill -9` does nothing.
- Fix: make the **parent** reap them. Restart the parent service (`systemctl restart …`) or, if needed, kill the parent; the zombies are then adopted by PID 1 (or a "subreaper" like systemd's user manager) and cleaned up immediately. Report the bug to the application owner.
- **Containers:** an application running as PID 1 inside a container must reap children itself; many don't, so zombies pile up. Use an init (`podman run --init`, `docker run --init`, `tini`).

### 4.3 Orphans
If a parent dies first, its children are **orphans**: they're re-parented to PID 1 (or a subreaper) and keep running. That's how daemons traditionally detach ("double fork"). Under systemd, the cgroup still ties them to their service.

---

> [!lab] Lab `services-zombies`: Find the parent of the zombies
> Zombie processes keep appearing (`ps -eo pid,ppid,stat,cmd | grep Z`). You cannot kill a zombie: find its parent, then the systemd unit of that parent. Write `unit=` and `ppid=` to `/root/answers/zombies.txt`, then stop the unit and confirm the zombies are gone.
>
> ```bash
> lab setup services-zombies
> lab shell
> lab check services-zombies
> ```
>
> - [ ] Lab `services-zombies` passed

**Practice:**

- [ ] Create a zombie: `(sleep 1 & exec sleep 300) &`; after a second, list it with `ps -eo pid,ppid,stat,cmd | awk '$3 ~ /^Z/'`; try `kill -9` on the zombie (no effect); kill the **parent** and watch it disappear

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| New services after install | Usually **disabled** (presets): `systemctl enable --now` | Usually **enabled and started** |
| Service names | `httpd`, `sshd`, `chronyd`, `crond`, `firewalld`, `NetworkManager` | `apache2`, `ssh` (alias `sshd`), `chrony`, `cron`, `ufw`, `systemd-networkd` (server, via netplan) |
| SSH socket activation | No (`sshd.service`) | **Yes** on 22.10+ (`ssh.socket`) |
| Cockpit | `cockpit.socket` on 9090 (often installed) | Available (`apt install cockpit`) |
| Firewall check | `firewall-cmd --list-all` | `ufw status verbose` (often inactive by default) / `nft list ruleset` |
| SELinux port labels | **`semanage port -l/-a`** (needs `policycoreutils-python-utils`) | — (AppArmor profiles restrict files, not usually ports) |
| `pstree`, `fuser`, `killall` | `psmisc` (may need installing on minimal) | `psmisc` (installed) |
| `netstat` | `net-tools` (not installed by default) | `net-tools` (not installed by default) |
| `nc` | `nmap-ncat` | `netcat-openbsd` |
| Containers' published ports | Podman: `rootlessport`/`pasta` for rootless, nftables rules for rootful | Docker: `docker-proxy` + iptables/nftables rules |

---

## 6. What You Will Stumble Upon at Work (Legacy & Container Quirks)

1. **Legacy SysV scripts and `service`.** On systemd hosts, `service nginx status` just calls `systemctl status nginx`. Old `/etc/init.d/` scripts still work through `systemd-sysv-generator` (`Loaded: loaded (/etc/rc.d/init.d/legacy-app; generated)`), but they have poor status tracking; converting them to native units is a common improvement (see [[Creating New Services]]). Very old hosts (RHEL 6, Ubuntu 14.04) and containers without systemd still use `service`/`chkconfig`/`update-rc.d`.
2. **`netstat` is missing.** `net-tools` isn't installed by default on current RHEL or Ubuntu. Use **`ss`** (same `-tulpn` flags) and `ip` instead of `ifconfig`.
3. **Container ports bypass the host firewall.** `docker run -p 8080:80` adds NAT rules (and often a `docker-proxy` process in `ss`) that forward traffic **before** UFW's normal input rules see it, so a "blocked" port is open. Bind published ports to an address (`-p 127.0.0.1:8080:80`) or use the `DOCKER-USER` chain. Rootless Podman shows `rootlessport` or `pasta` as the listener. See [[16 - Containerization]].
4. **Processes outside systemd.** `nohup python3 server.py &`, a detached `tmux`/`screen`, or a cron `@reboot` line: these run under `user.slice` (check the `unit` column), aren't monitored, aren't restarted on crash, and may disappear at reboot (or at logout if `KillUserProcesses=yes`). Turn them into proper units (see [[Creating New Services]]) or user services with lingering (`loginctl enable-linger user`).
5. **Masked services.** `Unit nginx.service is masked` means someone deliberately blocked it (often to prevent two conflicting services, e.g. `iptables` vs. `firewalld`). Find out why before `unmask`.
6. **"It's running but it's not working."** The process is alive but deadlocked, out of DB connections, or returning 500s. Real health is checked at the application level (HTTP health endpoints, monitoring checks), not just `active (running)`.
7. **Unexpected listeners** during a review (e.g. a crypto miner, an old admin panel, `rpcbind`/`avahi`/`cups` on servers that don't need them): identify (`ss -tlnp`, `rpm -qf $(readlink -f /proc/PID/exe)` / `dpkg -S`), then disable and remove what's not needed. Fewer listening services = smaller attack surface.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `netstat -tulpn` | `ss -tulpn` | `net-tools` is deprecated and not installed |
| `service x status`, `chkconfig x on` | `systemctl status x`, `systemctl enable --now x` | Native systemd |
| `/etc/init.d/` scripts | Native unit files | Proper dependency handling, restart policies, cgroups |
| `nohup … &`, `screen` sessions for daemons | systemd service units (or `systemd-run --unit`) | Supervision, logs in the journal, restarts |
| `kill PID` to stop a service | `systemctl stop UNIT` | Stops the whole cgroup cleanly |
| `ps aux \| grep` to see if it's up | `systemctl is-active`, plus a real health check | Process existence ≠ service health |
| Hunting zombies with `kill -9` | Restart/fix the parent; `--init` in containers | Zombies can't be killed |
| Manual reviews | Inventory via Ansible facts (`service_facts`), `osquery`, monitoring/CMDB | Repeatable across fleets |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `enable`** (running now, gone after reboot), or `enable` without `--now` (enabled, but not running yet).
> 2. **Treating `active (exited)` as broken.**
> 3. **Ignoring `systemctl --failed`** and degraded state during reviews.
> 4. **Running `ss -tulpn` without sudo** and wondering why the Process column is empty.
> 5. **Assuming "listening" means "reachable"**: forgetting loopback binds, the firewall, SELinux port labels, and cloud security groups.
> 6. **Killing a service's PID instead of using `systemctl`**: systemd restarts it (with `Restart=`), or children remain.
> 7. **Trying to `kill -9` a zombie.** Deal with the parent.
> 8. **Unmasking or enabling services without knowing why they were masked or disabled.**
> 9. **Searching for `sshd` on Ubuntu** (unit `ssh`) or `apache2` on RHEL (`httpd`).
> 10. **Missing socket-activated services** because nothing "runs" until a connection arrives.
> 11. **Leaving `nohup` processes** as "the production service".

---

## 9. Self-Check Questions

> [!question]- 1. What are the first commands you run to review services on an unfamiliar server?
> `systemctl --failed`, `systemctl is-system-running`, the running and enabled service lists, `systemctl list-timers`, `systemctl list-sockets`, and `sudo ss -tulpn`.

> [!question]- 2. What does `active (exited)` mean, and is it a problem?
> A oneshot service that ran successfully and finished (`RemainAfterExit=yes`). It's normal.

> [!question]- 3. What does `activating (auto-restart)` mean?
> The service crashed and systemd is waiting before restarting it. If it repeats, it's a crash loop; check the journal and `NRestarts`.

> [!question]- 4. What's the difference between `disabled`, `static`, and `masked`?
> Disabled: not started at boot, but can be started. Static: no `[Install]` section, only started as a dependency. Masked: linked to `/dev/null`, can't be started at all.

> [!question]- 5. A service is running but remote clients get "Connection refused". What do you check first?
> `sudo ss -tlnp`: is it bound to `127.0.0.1` instead of `0.0.0.0`/`::`, or to another port? Then the firewall, SELinux, and network/security groups.

> [!question]- 6. How do you find which process holds port 8080?
> `sudo ss -tlnp 'sport = :8080'`, `sudo lsof -iTCP:8080 -sTCP:LISTEN`, or `sudo fuser -v 8080/tcp`.

> [!question]- 7. Why does port 22 show `systemd` as the owner on Ubuntu 24.04?
> SSH is socket-activated: systemd (`ssh.socket`) holds the socket and starts `ssh.service` when a connection arrives.

> [!question]- 8. On RHEL, httpd fails to bind to port 8081 with "Permission denied". Why, and how do you fix it?
> SELinux doesn't allow httpd on that port. `semanage port -a -t http_port_t -p tcp 8081`, then restart, and open the port in firewalld.

> [!question]- 9. How do you find which systemd unit a PID belongs to?
> `systemctl status PID`, or `ps -o pid,unit,args -p PID`.

> [!question]- 10. What is a zombie process, and how do you get rid of it?
> A finished process whose parent hasn't read its exit status. It can't be killed; restart or kill the parent so PID 1 reaps it.

> [!question]- 11. What do `Recv-Q` and `Send-Q` mean on a LISTEN socket?
> Recv-Q: connections waiting to be accepted. Send-Q: the maximum backlog. Recv-Q reaching Send-Q means the application can't accept connections fast enough.

> [!question]- 12. Why is `nohup ./server &` a bad way to run a production service?
> No supervision, no automatic restart, logs not in the journal, not started at boot, and it runs in a user session (`user.slice`).

> [!question]- 13. Why might a container's published port be reachable even though UFW blocks it?
> Docker's NAT/forwarding rules handle the traffic before UFW's input rules. Bind published ports to specific addresses or use the `DOCKER-USER` chain.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Dependencies, boot analysis, security exposure, and fleet-wide inventory.

### A1. Dependencies and boot order
```bash
systemctl list-dependencies nginx                   # what nginx needs
systemctl list-dependencies --reverse nginx         # what needs nginx
systemctl list-dependencies multi-user.target       # what the normal boot target pulls in
systemd-analyze blame | head                        # slowest units at boot
systemd-analyze critical-chain nginx.service        # the chain that delayed it
systemctl get-default                               # multi-user.target (server) / graphical.target
```

### A2. Security exposure of services
- `systemd-analyze security` (all services) / `systemd-analyze security nginx` (details): a score of how much each unit is sandboxed (`ProtectSystem=`, `PrivateTmp=`, `NoNewPrivileges=`…), a quick way to prioritize hardening (see [[Creating New Services]]).
- Check each listening service's user: `ps -o user,pid,cmd -p PID`. Services running as root that don't need to are a risk.
- External view of your exposure: `nmap -sT -p- host` from another machine in the lab (only scan systems you're allowed to).

### A3. Package and binary ownership
```bash
readlink -f /proc/PID/exe                           # the real binary
rpm -qf $(readlink -f /proc/PID/exe)                # RHEL: which package installed it?
dpkg -S $(readlink -f /proc/PID/exe)                # Ubuntu
ls -l /proc/PID/exe                                 # '(deleted)' = binary replaced by an update; restart the service
sudo dnf needs-restarting -s                        # RHEL: services using outdated libraries
sudo needrestart -r l                               # Ubuntu
```
A process whose binary is `(deleted)` is still running old code (after a package update), or it's malware that removed its file. Either way, investigate.

### A4. User services and lingering
`systemctl --user list-units` shows services running in a user's own systemd instance (rootless Podman containers with Quadlet, desktop agents). `loginctl enable-linger alice` keeps them running when alice isn't logged in. `loginctl user-status alice` shows them.

### A5. Fleet inventory
- **Ansible:** `ansible all -m ansible.builtin.service_facts` and `-m community.general.listen_ports_facts` collect service states and listening ports from every host.
- **osquery:** SQL over the system: `SELECT name, port, address FROM listening_ports JOIN processes USING (pid);`.
- Monitoring: node_exporter's systemd collector (`node_systemd_unit_state`), alerts on failed units.

### A6. PID limits and runaway forks
`systemctl show -p TasksMax,TasksCurrent nginx` (per-service limit; default from `DefaultTasksMax=` in `system.conf`), `UserTasksMax` for logins (`logind.conf`), and `kernel.pid_max` / `kernel.threads-max` system-wide. When a service hits its limit, it logs `fork: Resource temporarily unavailable`, which is also a symptom of zombie floods or fork bombs.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Failed / health | `systemctl --failed` · `systemctl is-system-running` |
| Running / enabled | `systemctl list-units --type=service --state=running` · `systemctl list-unit-files --type=service --state=enabled` |
| Timers / sockets / masked | `systemctl list-timers --all` · `systemctl list-sockets` · `systemctl list-unit-files --state=masked` |
| One service | `systemctl status UNIT` · `is-active` · `is-enabled` · `systemctl cat UNIT` |
| Restart count / start time | `systemctl show -p NRestarts,ActiveEnterTimestamp UNIT` |
| Clear failed | `sudo systemctl reset-failed UNIT` |
| Listening ports | `sudo ss -tulpn` · `sudo ss -tlnp 'sport = :PORT'` |
| Port holder | `sudo lsof -iTCP:PORT -sTCP:LISTEN` · `sudo fuser -v PORT/tcp` |
| Connections | `ss -s` · `sudo ss -tnp state established` |
| PID → unit | `systemctl status PID` · `ps -o pid,unit,user,args -p PID` |
| Trees | `pstree -ap` · `systemd-cgls` · `systemd-cgtop` |
| Zombies | `ps -eo pid,ppid,stat,cmd \| awk '$3 ~ /^Z/'` → fix/restart the PARENT |
| Reachability | `curl -sv URL` · `firewall-cmd --list-all` / `ufw status` · `nc -zv HOST PORT` (from elsewhere) |
| SELinux port (RHEL) | `semanage port -l \| grep TYPE` · `semanage port -a -t TYPE -p tcp PORT` |
| Binary owner | `rpm -qf $(readlink -f /proc/PID/exe)` · `dpkg -S …` |
| Outdated services | RHEL `dnf needs-restarting -s` · Ubuntu `needrestart -r l` |
| Security score | `systemd-analyze security UNIT` |

---

## Connections
- **Parent:** [[06 - Server Review]]
- **Sibling Sub-Nodes:** [[Uptime and Load]], [[Authentication Logs]], [[Available Memory / Disk]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[15 - Troubleshooting]], [[07 - Process Management|07 - Process Management]]
