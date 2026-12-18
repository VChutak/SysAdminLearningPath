---
title: "Starting / Stopping Services"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: easy
aliases:
  - "Starting - Stopping Services"
tags: [devops, linux, systemd, systemctl, reload, restart, enable, mask, daemon-reload, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Starting / Stopping Services (`systemctl` Lifecycle, Graceful Reloads & Masking)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Operating services safely means knowing the difference between **reloading** a service's configuration (`reload`) and **restarting** its processes (`restart`), between controlling what runs **now** (`start`/`stop`) and what runs **at boot** (`enable`/`disable`/`mask`), and **always validating configuration** (`nginx -t`, `sshd -t`, `systemd-analyze verify`) **before** touching a live service. It also covers the bigger switches: **targets** (what "mode" the system boots into) and **rebooting/shutting down** cleanly.

> [!abstract] What you will be able to do after this note
> - Start, stop, restart, and reload services, and choose the right one
> - Make services start at boot (or not) with `enable`/`disable`, and block them completely with `mask`
> - Follow a **safe change workflow**: validate → reload → verify
> - Handle the special cases: socket-activated services, services without reload, stuck stops, crash-loop resets
> - Know which services need a restart after updates
> - Switch and set **targets** (multi-user, graphical, rescue) and **reboot/shut down** properly
> - Understand the distro differences (RHEL doesn't auto-start new packages; Ubuntu does)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Start, stop, and check the status of network services*; *start and stop services and configure services to start automatically at boot*; *boot, reboot, and shut down a system normally*; *boot systems into different targets manually*; *configure systems to boot into a specific target automatically* |
> | **CompTIA Linux+ (XK0-006)** | **2.5** systemd. Topics: System Management / Services: `systemctl`, targets, enabling and masking services |
> | **LPIC-1 (v5.0)** | **101.3** Change runlevels / boot targets and shutdown or reboot the system. Topics: `systemctl start/stop/enable`, `shutdown`, `reboot`, `wall` |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Essential Commands: Create, configure, and troubleshoot services |

> [!warning] Exam tip
> Most RHCSA tasks end with **"…and make sure it persists across reboots."** That almost always means **`systemctl enable --now`**. A service that's running but **not enabled** is gone after the grader reboots the system, and the task fails. **Reboot your exam VM before the time runs out** and check everything still works.

---

## 0. Set Up a Practice Area

```bash
# A real service with proper reload support: nginx
sudo dnf install -y nginx        # RHEL: installed, but NOT started or enabled
sudo apt install -y nginx        # Ubuntu: installed AND already started + enabled
systemctl is-active nginx; systemctl is-enabled nginx    # compare the two distros!

# A small test unit to break and mask safely
sudo tee /etc/systemd/system/lab-sleep.service > /dev/null <<'EOF'
[Unit]
Description=Lab sleeper
[Service]
Type=exec
ExecStart=/usr/bin/sleep infinity
ExecReload=/bin/kill -HUP $MAINPID
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
```
`sleep` dies on `SIGHUP`, so "reloading" lab-sleep will kill it. That's a useful demo of why `ExecReload=` must match what the program actually supports.

---

## 1. Runtime State vs. Boot Configuration

> [!model] Mental model: two independent switches: now, and at boot
> Every service has two switches that do not affect each other. `start`/`stop` change what runs **now**; `enable`/`disable` change what happens **at the next boot**. That is why a freshly installed service can be enabled but stopped, or running but disabled. `mask` is a third, stronger state: the unit is pointed at `/dev/null`, so nothing (not you, not a dependency) can start it.

```layers
title: The two switches of one service
now: start, stop, restart, reload | changes take effect immediately, lost at reboot ;; at boot: enable, disable | a symlink, read at the next boot
mask | blocks both: nothing can start the unit until unmask
```

The single most important idea in this note: these are **two independent things**.

| | Controls | Commands |
| :--- | :--- | :--- |
| **Runtime state** | Is it running **right now**? | `start`, `stop`, `restart`, `reload` |
| **Boot configuration** | Will it start **at the next boot**? | `enable`, `disable`, `mask`, `unmask` |

A service can be **running but disabled** (gone after reboot), or **enabled but stopped** (will start at boot, isn't running now).

| Command | Affects the running service now? | Affects the next boot? | What it does |
| :--- | :--- | :--- | :--- |
| **`systemctl start SVC`** | ✓ starts it | ✗ | Runs `ExecStart=` in the unit's own cgroup |
| **`systemctl stop SVC`** | ✓ stops it | ✗ | Sends `SIGTERM` (`KillSignal=`), waits `TimeoutStopSec=` (default 90s), then `SIGKILL` |
| **`systemctl restart SVC`** | ✓ stop + start (**new PID**) | ✗ | Full stop and start: a brief outage; connections are dropped (unless the service is behind a load balancer or uses socket activation) |
| **`systemctl reload SVC`** | ✓ re-reads its config (**same main PID**) | ✗ | Runs `ExecReload=` (often `SIGHUP`). Usually no outage, but **only if the unit supports it** |
| **`systemctl reload-or-restart SVC`** | ✓ | ✗ | Reloads if the unit supports it, otherwise restarts |
| **`systemctl try-restart SVC`** | ✓ only **if already running** | ✗ | Restart without accidentally starting a stopped service |
| **`systemctl enable SVC`** | ✗ | ✓ starts at boot | Creates a symlink in `/etc/systemd/system/<target>.wants/` |
| **`systemctl enable --now SVC`** | ✓ starts it | ✓ | `enable` + `start` in one command |
| **`systemctl disable SVC`** | ✗ | ✓ removes the boot symlink | It can still be started **manually** or **pulled in** by another unit or a socket |
| **`systemctl disable --now SVC`** | ✓ stops it | ✓ | `disable` + `stop` |
| **`systemctl mask SVC`** | ✗ (add `--now` to also stop) | ✓ **hard block** | Links the unit name to `/dev/null`: it **cannot be started at all**, manually or as a dependency |
| **`systemctl unmask SVC`** | ✗ | ✓ | Removes the block (then `enable`/`start` as needed) |

```bash
sudo systemctl enable --now nginx
# Created symlink /etc/systemd/system/multi-user.target.wants/nginx.service → /usr/lib/systemd/system/nginx.service.
systemctl is-enabled nginx     # enabled
systemctl is-active nginx      # active
```

> [!note] The `.service` suffix is optional
> `systemctl restart nginx` = `systemctl restart nginx.service`. For other unit types you must give the suffix: `nginx.socket`, `fstrim.timer`, `home.mount`. You can act on several at once: `sudo systemctl restart nginx php-fpm`.

> [!note] "The unit files have no installation config"
> `enable` on a unit without an `[Install]` section prints this warning. The unit is **`static`**: it isn't meant to be enabled directly, but is started by other units, sockets, or timers. Enable the **timer** or **socket** instead (e.g. `systemctl enable --now fstrim.timer`).

**Practice:**

Do these on **both** VMs.

- [ ] After installing nginx, compare `is-active` and `is-enabled` on RHEL vs. Ubuntu
- [ ] On RHEL: `start` nginx (without enabling it), reboot, and check that it's stopped. Then `enable --now`, reboot, and check that it's running
- [ ] Run `systemctl enable` on a static unit (e.g. `systemd-journald` or a `.service` triggered by a timer) and read the warning

---

## 2. Reload vs. Restart: Which One?

| Situation | Use |
| :--- | :--- |
| Changed the service's **config file** (nginx.conf, sshd_config) and it **supports reload** | **`reload`**: no downtime |
| Changed the config, unsure whether reload is supported | `reload-or-restart` |
| Installed a **new version** of the program (package update, new binary) | **`restart`**: a reload keeps running the **old** code |
| Changed the **unit file** or a drop-in (`systemctl edit`) | **`daemon-reload`**, then **`restart`** |
| Changed **environment** variables / `EnvironmentFile=` | `restart` (the environment is set at process start) |
| The service is misbehaving or hung | `restart` (then investigate the logs) |

How to tell whether a unit supports reload:
```bash
systemctl show nginx -p CanReload          # CanReload=yes
systemctl cat nginx | grep ExecReload
```

> [!warning] `reload` doesn't always mean "graceful", and it doesn't always work
> - If the unit has **no `ExecReload=`**, `systemctl reload` fails: `Failed to reload myapp.service: Job type reload is not applicable for unit myapp.service.` Use `reload-or-restart` in scripts and Ansible (`state: reloaded` with a fallback, or a handler).
> - If `ExecReload=` sends a signal the program **doesn't handle**, the reload can **kill** it (try `systemctl reload lab-sleep`, then `status`).
> - Some programs reload only **part** of their config: e.g. a changed listening port often needs a full restart. Read the program's documentation.

> [!example] Seeing the difference
> ```bash
> systemctl show -p MainPID --value nginx      # e.g. 2841
> sudo systemctl reload nginx
> systemctl show -p MainPID --value nginx      # still 2841 (the master stays; workers are replaced)
> sudo systemctl restart nginx
> systemctl show -p MainPID --value nginx      # a NEW PID
> ```

**Practice:**

- [ ] Compare nginx's `MainPID` before and after `reload` and after `restart`
- [ ] Run `systemctl show nginx -p CanReload` and `systemctl show lab-sleep -p CanReload`
- [ ] `sudo systemctl start lab-sleep && sudo systemctl reload lab-sleep && systemctl status lab-sleep`: why did it die? (SIGHUP)
- [ ] Remove `ExecReload=` from `lab-sleep` (`daemon-reload`), try `reload` (error), then `reload-or-restart`
- [ ] After a reboot: `systemctl --failed` and `journalctl -b -p err`

---

## 3. The Safe Change Workflow: Validate, Then Reload, Then Verify

A restart with a broken config file takes the service **down and keeps it down**. For SSH, that can mean **you can't log back in**. Always:

1. **Back up** the file (see [[Copying and Renaming]]): `sudo cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak.$(date +%F_%H%M%S)`
2. **Edit**
3. **Validate** with the program's own checker
4. **Reload** (or restart)
5. **Verify**: status, logs, an actual request

```bash
sudo nginx -t && sudo systemctl reload nginx
systemctl status nginx --no-pager
curl -sI http://localhost | head -1
journalctl -u nginx -n 20 --no-pager
```
`&&` means the reload **only** happens if validation succeeded (see [[Redirects]] for exit codes).

### Validation commands you'll use

| Service | Validate | Then | Notes |
| :--- | :--- | :--- | :--- |
| nginx | `sudo nginx -t` | `systemctl reload nginx` | Same on both distros |
| Apache | RHEL: `sudo apachectl configtest` (or `httpd -t`) · Ubuntu: `sudo apache2ctl configtest` | `reload httpd` / `reload apache2` | Unit names differ |
| OpenSSH | `sudo sshd -t` (and `sudo sshd -T` for the effective config) | RHEL: `reload sshd` · Ubuntu: `reload ssh` | **Keep your current session open**; test with a **new** session |
| sudo | `sudo visudo -c` | (no service) | See [[Super User]] |
| systemd units | `sudo systemd-analyze verify UNIT` | `daemon-reload` + `restart` | See [[Creating New Services]] |
| firewalld | `sudo firewall-cmd --check-config` | `firewall-cmd --reload` | RHEL |
| nftables | `sudo nft -c -f /etc/nftables.conf` | `systemctl reload nftables` | |
| HAProxy | `haproxy -c -f /etc/haproxy/haproxy.cfg` | `reload haproxy` | |
| PHP-FPM | `sudo php-fpm -t` (Ubuntu: `php-fpm8.x -t`) | `reload php-fpm` / `php8.x-fpm` | |
| BIND DNS | `named-checkconf`, `named-checkzone` | `reload named` / `bind9` | |
| Postfix | `sudo postfix check` | `reload postfix` | |
| Samba | `testparm -s` | `reload smb` / `smbd` | |
| Prometheus | `promtool check config /etc/prometheus/prometheus.yml` | `reload prometheus` | |
| Chrony | `chronyd -p` (print parsed config) | `restart chronyd` / `chrony` | |
| fstab | `sudo findmnt --verify` · `sudo mount -a` | `systemctl daemon-reload` | A broken fstab can stop the system from booting (see [[11 - Disks and Filesystems]]) |

> [!danger] SSH changes: never lock yourself out
> 1. Keep your current SSH session **open**.
> 2. Validate: `sudo sshd -t` (no output = OK).
> 3. Reload: `sudo systemctl reload sshd` (Ubuntu: `ssh`).
> 4. Open a **second** terminal and log in **fresh**. Only close the first session once that works.
>
> Existing SSH sessions survive both `reload` and `restart` of the SSH service: each session is its own process, and the unit uses `KillMode=process`. But a broken config means **new** logins fail. On cloud VMs, know how to reach the provider's **serial/web console** before you start.

> [!note] Ubuntu 22.10+: SSH is socket-activated
> Newer Ubuntu releases start `sshd` through **`ssh.socket`**: systemd listens on port 22 and starts the daemon on the first connection. If you change **`Port`** or **`ListenAddress`** in `sshd_config`, run `sudo systemctl daemon-reload && sudo systemctl restart ssh.socket` (a generator turns those settings into socket config). Restarting only `ssh.service` keeps listening on the old port. RHEL uses a normal `sshd.service`.

**Practice:**

- [ ] Break `nginx.conf` on purpose (delete a `;`), run `sudo nginx -t && sudo systemctl reload nginx`, and observe that the reload was skipped and nginx is still serving. Fix it
- [ ] Do the same **without** the `-t` check, using `restart`: nginx is down. Fix and restart
- [ ] SSH: run `sudo sshd -t`, then `sudo sshd -T | grep -i permitrootlogin`; reload (`sshd`/`ssh`) and log in from a **second** session

---

## 4. `disable` vs. `mask`, and Socket-Activated Services

`disable` only removes the **boot** symlink. The service can still be started:
- **manually** (`systemctl start`)
- by another unit's **`Wants=`/`Requires=`**
- by a **socket** (`cups.socket`, `docker.socket`, `ssh.socket`, `podman.socket`)
- by a **timer**, **path** unit, D-Bus, or udev

When you need a service to **never** run (hardening: `rpcbind`, `avahi-daemon`, `cups`, an unused `postfix`), **mask** it, **and its sockets**:
```bash
systemctl list-units --all 'cups*'                     # find related units: cups.service, cups.socket, cups.path
sudo systemctl mask --now cups.service cups.socket cups.path
systemctl status cups                                  # Loaded: masked (Reason: Unit cups.service is masked.)
sudo systemctl start cups                              # Failed to start cups.service: Unit cups.service is masked.
ls -l /etc/systemd/system/cups.service                 # → /dev/null
sudo systemctl unmask cups.service cups.socket cups.path   # undo
```

> [!warning] Masking the service but not its socket
> If `foo.socket` stays enabled, it keeps **listening**. A connection then tries to start the masked `foo.service`, which fails (noise in the logs), and the port remains open. **Mask both**, or `disable --now` the socket as well.

> [!note] Stopping a socket-activated service
> `sudo systemctl stop docker` prints: `Stopping 'docker.service', but its triggering units are still active: docker.socket`. The next connection to the socket **starts it again**. To really stop it: `sudo systemctl stop docker.socket docker.service`.

> [!note] You can't mask a unit that has a file in `/etc/systemd/system/`
> `mask` creates `/etc/systemd/system/NAME.service → /dev/null`. If you **wrote** that unit there yourself, masking fails (`File exists`). Mask only vendor units, or remove/disable your own unit instead.

| Goal | Command |
| :--- | :--- |
| Don't start at boot, but allow it manually | `disable` |
| Stop now and don't start at boot | `disable --now` |
| Forbid it completely | `mask --now` (+ its `.socket`/`.path`/`.timer`) |
| Allow it again | `unmask`, then `enable`/`start` if wanted |

---

> [!lab] Lab `svc-mask`: Make sure a service can never start
> `legacy-agent` must stop now and must never start again, not at boot, not by hand and not as a dependency.
>
> ```bash
> lab setup svc-mask
> lab shell
> lab check svc-mask
> ```
>
> - [ ] Lab `svc-mask` passed

**Practice:**

- [ ] Look at the symlink that `enable` creates (`ls -l /etc/systemd/system/multi-user.target.wants/`), then `disable` and check that it's gone
- [ ] `sudo systemctl mask --now lab-sleep`, then try `start` (masked), `ls -l /etc/systemd/system/lab-sleep.service`. You'll get an error, because the unit file you wrote lives there! Read it, then try masking a vendor unit instead (e.g. `cups` if installed, or `rpcbind`)
- [ ] With a socket-activated service (`cups`, `docker`, or `podman.socket`): `disable --now` the service only, connect to its socket, see it come back; then mask both
- [ ] `unmask` everything you masked

## 5. Resetting Failed States and Stuck Services

### 5.1 Crash loops and the "failed" state

```bash
systemctl --failed                         # list failed units (a great first command on any server)
systemctl status orders-api                # Active: failed (Result: start-limit-hit)
journalctl -xeu orders-api                 # WHY? Fix the cause first (see [[Checking Service Logs]])
sudo systemctl reset-failed orders-api     # clear the failed state and the start-limit counter
sudo systemctl start orders-api
sudo systemctl reset-failed                # clear ALL failed units
```

### 5.2 A service that won't stop

```text
A stop job is running for orders-api.service (1min 12s / 1min 30s)
```
This is seen on the console during shutdown, or `systemctl stop` hanging. systemd waits `TimeoutStopSec=` (default **90s**) before killing.
```bash
sudo systemctl kill orders-api                     # send SIGTERM to ALL processes of the unit
sudo systemctl kill -s SIGKILL orders-api          # force (data loss possible for databases!)
sudo systemctl kill -s HUP --kill-whom=main nginx  # send a specific signal to the main process only
```
Prefer `systemctl kill` over a plain `kill PID`: it reaches **every** process in the service's cgroup, including children. Long-term fix: make the app handle `SIGTERM`, or set a suitable `TimeoutStopSec=` in a drop-in. Signals in depth: [[Process Signals & Killing Processes]].

### 5.3 Dependencies when stopping and starting

- Stopping a unit also stops units that **`Requires=`**/`BindsTo=` it. systemd prints what else it stops.
- Starting a unit starts what it **`Wants=`/`Requires=`**.
- Check before acting on a critical unit: `systemctl list-dependencies --reverse postgresql` (who depends on it?).

**Practice:**

- [ ] Make `lab-sleep` crash repeatedly (`ExecStart=/usr/bin/false` + `Restart=always`, `daemon-reload`), watch `systemctl --failed` and `start-limit-hit`, then fix it and `reset-failed`
- [ ] Use `sudo systemctl kill -s SIGTERM lab-sleep` vs. a plain `sudo kill <PID>` with `Restart=on-failure`: which one causes a restart?

---

## 6. After Updates: What Needs a Restart?

Package updates replace files on disk, but **running processes keep the old code** in memory until they're restarted. Security fixes for OpenSSL, glibc, or the kernel aren't active until then.

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Does the package manager restart services on upgrade? | Many packages restart their own service in `%postun` scripts | **`needrestart`** (installed on Server 22.04+) lists, and can restart, affected services after `apt upgrade` |
| Which processes use outdated files? | `sudo dnf needs-restarting` (lists processes) · `sudo dnf needs-restarting -s` (services) | `sudo needrestart -r l` (list only) |
| Is a **reboot** needed (kernel, glibc, systemd)? | `sudo dnf needs-restarting -r` (exit code 1 = reboot required) | `ls /var/run/reboot-required` (and `cat /var/run/reboot-required.pkgs`) |
| systemd itself updated | `sudo systemctl daemon-reexec` (re-executes PID 1 without rebooting) | same (usually done by the package) |

On Ubuntu, `needrestart` can show an **interactive menu** during `apt upgrade`, which blocks automation. Set `$nrconf{restart} = 'a';` in `/etc/needrestart/needrestart.conf` (automatic), or `'l'` (list only), for unattended runs.

**Practice:**

- [ ] RHEL: `sudo dnf needs-restarting -s` and `sudo dnf needs-restarting -r; echo $?`
- [ ] Ubuntu: `sudo needrestart -r l` and `ls /var/run/reboot-required`

---

## 7. Targets: Boot Modes (the Successor to Runlevels)

A **target** is a group of units that defines a system state. The important ones:

| Target | Old runlevel | Meaning |
| :--- | :--- | :--- |
| `poweroff.target` | 0 | Shut down |
| **`rescue.target`** | 1 | **Single-user** maintenance: local filesystems mounted, minimal services, root password needed, **no network** |
| **`multi-user.target`** | 3 | **Normal server mode**: networking and all services, text login |
| **`graphical.target`** | 5 | `multi-user` + a graphical desktop |
| `reboot.target` | 6 | Reboot |
| **`emergency.target`** | — | Even less than rescue: root filesystem **read-only**, almost nothing started (for repairing a broken fstab, etc.) |

```bash
systemctl get-default                          # what the system boots into
sudo systemctl set-default multi-user.target   # boot to text mode from now on (RHCSA task)
sudo systemctl set-default graphical.target
sudo systemctl isolate multi-user.target       # switch NOW (stops units not part of the target; e.g. stops the desktop)
sudo systemctl isolate rescue.target           # go to maintenance mode NOW ((!) drops network/SSH sessions!)
sudo systemctl rescue                          # shortcut for the above
systemctl list-units --type=target             # active targets
```

> [!tip] Booting into a target once (RHCSA): from GRUB
> At the GRUB menu, press **`e`**, add `systemd.unit=rescue.target` (or `multi-user.target`, `emergency.target`) to the end of the `linux` line, and press **`Ctrl+X`**. This affects that **one** boot only. The same technique is used for root password recovery (see [[Super User]] section 9). More in [[12 - Booting Linux]].

> [!danger] `isolate` and `rescue` over SSH
> Switching to `rescue.target` (or `emergency`) **stops networking and SSH**, so your remote session dies and you need console access to get back. Only do it on a console, or on a VM where you can reach the console.

**Practice:**

- [ ] `systemctl get-default`; `set-default multi-user.target` (and back, if you have a desktop)
- [ ] From the VM **console**: `sudo systemctl isolate rescue.target`, look around, then `sudo systemctl isolate multi-user.target` (or `exit`/`Ctrl+D` then `default`)
- [ ] At GRUB: boot once with `systemd.unit=rescue.target`, then confirm the next normal boot is unaffected

---

## 8. Rebooting and Shutting Down Properly

```bash
sudo systemctl reboot                    # reboot now (stops services cleanly)
sudo systemctl poweroff                  # power off now
sudo systemctl halt                      # stop the system without powering off (rarely wanted)
sudo reboot ; sudo poweroff              # same, classic names (symlinks to systemctl)

sudo shutdown -r +10 "Kernel patching: reboot in 10 minutes"   # scheduled reboot, with a message to all users
sudo shutdown -h 23:30                   # power off at 23:30
sudo shutdown -c                         # cancel a scheduled shutdown
sudo shutdown -r now                     # immediately
wall "Maintenance at 23:00, please save your work"   # message to all logged-in terminals
```

- A scheduled `shutdown` creates `/run/nologin` 5 minutes before the time, so new non-root logins are refused (see [[Create / Delete / Update Users|Create - Delete - Update]]).
- Before rebooting a production server: check **who is logged in** (`w`), whether services are enabled to come back (`systemctl is-enabled ...`), and that you have **console access** if it doesn't come back.
- After rebooting: `systemctl --failed`, `journalctl -b -p err`, and test the important services.
- `sudo systemctl reboot --firmware-setup` reboots into the UEFI setup. Newer systemd (254+) also offers `systemctl soft-reboot` (restarts userspace only, without the kernel): available on RHEL 10 (systemd 257) and recent Ubuntu, but not RHEL 9 (252). A kernel update still needs a full reboot.

> [!warning] Never "reboot" with the power button or a hard reset if you can avoid it
> An unclean stop can lose data that hasn't been written to disk, corrupt databases, and require filesystem checks at the next boot. Use `systemctl reboot`. If a server is truly hung, the hypervisor or cloud console "reset" is the last resort. Afterwards, check `journalctl -b -1 -e` (see [[Checking Service Logs]]).

**Practice:**

- [ ] `sudo shutdown -r +5 "test"`, watch the message in a second terminal, then `sudo shutdown -c`

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| New package's service after install | **Installed but stopped and disabled**: you run `enable --now` | **Started and enabled immediately** (Debian policy) |
| Decided by | Presets: `/usr/lib/systemd/system-preset/*.preset` (`systemctl preset SVC`) | Package scripts (`deb-systemd-invoke`); blocked in containers by `policy-rc.d` |
| SSH unit | `sshd.service` | `ssh.service` (+ `ssh.socket` on 22.10+) |
| Apache | `httpd` · `apachectl configtest` | `apache2` · `apache2ctl configtest` |
| Cron | `crond` | `cron` |
| Time sync | `chronyd` | `chrony` (or `systemd-timesyncd`) |
| Firewall | `firewalld` (`firewall-cmd --reload`) | `ufw` (`ufw reload`) |
| Services that need a restart | `dnf needs-restarting [-s|-r]` | `needrestart`, `/var/run/reboot-required` |
| `service` command | Compatibility wrapper (package `initscripts-service`; may not be installed) | Wrapper, usually present |
| Default target (server) | `multi-user.target` | `multi-user.target` (desktop: `graphical.target`) |
| `systemctl edit` editor | `vi` | `nano` |

**Practice:**

- [ ] **Ubuntu 22.10+:** run `systemctl status ssh.socket ssh.service` and identify which is doing the listening

---

## 10. What You Will Run Into at Work (Legacy & Real-World Traps)

1. **`reload` failing because `ExecReload=` is missing.** Custom units often lack it: `Job type reload is not applicable`. In scripts and Ansible, use `reload-or-restart`, or add a correct `ExecReload=` to the unit (see [[Creating New Services]]).
2. **"I disabled it, but it's running again."** A socket, timer, or dependent unit started it. Use `mask` (including the socket), and check `systemctl list-dependencies --reverse SVC`.
3. **`policy-rc.d` in Debian/Ubuntu containers.** Inside Docker images built from Debian/Ubuntu, `/usr/sbin/policy-rc.d` returns exit code **101** ("action forbidden by policy"), so `apt install` doesn't try to start daemons during `docker build`. On normal VMs it isn't present, and `apt` starts services right away.
4. **Legacy SysV commands.** `service nginx reload` and `/etc/init.d/nginx restart` are still common in old docs and scripts. On systemd hosts, `service` just forwards to `systemctl`, and `/etc/init.d/` scripts are wrapped by a generator. Translate them to `systemctl` when you can.
5. **`chkconfig` / `update-rc.d`.** Old ways to enable services at boot (RHEL 6 / Debian). Their modern equivalent is `systemctl enable`/`disable`.
6. **Containers without systemd.** Most containers don't run systemd as PID 1, so `systemctl` fails with `System has not been booted with systemd as init system`. In containers, the container runtime starts the process directly. RHEL's UBI-init images and Podman's `--systemd=always` are the exceptions.
7. **Configuration management.** In teams, services are managed by **Ansible** (`ansible.builtin.systemd_service: name=nginx state=started enabled=true`, plus **handlers** that reload only when a config file changed) rather than by hand. Manual changes get overwritten on the next run.

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`start` without `enable`**: works until the next reboot (the most common RHCSA mistake).
> 2. **`enable` without `start`** (or `--now`): it's not running yet.
> 3. **Restarting without validating the config first**: the service doesn't come back.
> 4. **Changing SSH config and closing your only session** before testing a new login.
> 5. **Editing a unit file and restarting without `daemon-reload`.**
> 6. **Using `reload` after a package update**: the old binary keeps running. Use `restart`.
> 7. **`disable` to "remove" a service that a socket brings back**: mask the socket too.
> 8. **Wrong unit names across distros** (`sshd` vs. `ssh`, `httpd` vs. `apache2`, `crond` vs. `cron`).
> 9. **`isolate rescue.target` over SSH**: the session dies.
> 10. **Forgetting `reset-failed`** after a crash loop, then wondering why `start` "does nothing".
> 11. **Killing service processes with plain `kill`**: systemd sees a crash and may restart it, and child processes may survive. Use `systemctl stop`/`kill`.
> 12. **Hard-resetting a server** instead of `systemctl reboot`.

**Practice:**

- [ ] `sudo systemctl disable --now lab-sleep; sudo rm /etc/systemd/system/lab-sleep.service; sudo systemctl daemon-reload; sudo systemctl reset-failed`

---

## 12. Self-Check Questions

> [!question]- 1. What's the difference between `start` and `enable`?
> `start` runs the service now; `enable` makes it start at boot. They're independent. Use `enable --now` for both.

> [!question]- 2. What's the difference between `reload` and `restart`?
> `reload` tells the running service to re-read its configuration (same main process, usually no outage). `restart` stops and starts it (a new process, a brief outage).

> [!question]- 3. When must you use `restart` instead of `reload`?
> After updating the program's binary or libraries, after changing its unit file or environment, and when the change isn't covered by the program's reload.

> [!question]- 4. Why chain `nginx -t && systemctl reload nginx`?
> The reload only runs if the config validated successfully, which prevents taking the service down with a broken config.

> [!question]- 5. What happens if you run `systemctl reload` on a unit without `ExecReload=`?
> It fails with "Job type reload is not applicable". Use `reload-or-restart`.

> [!question]- 6. What's the difference between `disable` and `mask`?
> `disable` removes the boot symlink, so the unit can still be started manually or by dependencies and sockets. `mask` links the unit to `/dev/null`, so it can't be started at all.

> [!question]- 7. You masked `cups.service`, but port 631 is still open. Why?
> `cups.socket` is still listening. Mask (or stop and disable) the socket too.

> [!question]- 8. A service shows `failed (Result: start-limit-hit)`. What do you do?
> Find and fix the cause (`journalctl -xeu`), then `systemctl reset-failed SVC` and start it again.

> [!question]- 9. How do you make the system boot into text mode permanently, and how do you switch right now?
> `systemctl set-default multi-user.target` (permanent); `systemctl isolate multi-user.target` (now).

> [!question]- 10. How do you boot into rescue mode once from GRUB?
> Edit the entry with `e`, append `systemd.unit=rescue.target` to the `linux` line, and boot with `Ctrl+X`.

> [!question]- 11. How do you schedule a reboot in 15 minutes with a message, and how do you cancel it?
> `shutdown -r +15 "message"`; cancel with `shutdown -c`.

> [!question]- 12. How do you check whether a server needs a reboot after updates on RHEL and Ubuntu?
> RHEL: `dnf needs-restarting -r`. Ubuntu: check for `/var/run/reboot-required`.

> [!question]- 13. You installed `httpd` on RHEL and it's not running. Is something wrong?
> No. RHEL doesn't start or enable services on install. Run `systemctl enable --now httpd`.

> [!question]- 14. Why use `systemctl kill` instead of `kill PID` for a service?
> It signals all processes in the service's cgroup (including children), and systemd knows it was intentional.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Jobs, presets, zero-downtime techniques, and automation details.

### A1. Jobs and the job queue

Every `start`/`stop`/`restart` creates a **job**. Dependencies create more jobs:
```bash
systemctl list-jobs                     # what's queued or running (useful when boot or a command "hangs")
sudo systemctl start --no-block slow.service   # queue the job and return immediately
sudo systemctl cancel <job-id>
sudo systemctl restart --job-mode=fail nginx   # fail instead of replacing conflicting queued jobs
```
`systemctl start` normally **waits** until the unit is active (or failed). For `Type=notify`/`forking` units, that's until the program reports it's ready.

### A2. Presets: policy for what's enabled by default

```bash
cat /usr/lib/systemd/system-preset/90-default.preset | head      # RHEL: mostly 'disable *' plus a few 'enable'
sudo systemctl preset httpd             # apply the preset policy to one unit
sudo systemctl preset-all --preset-mode=enable-only
```
Admins can add their own policy in `/etc/systemd/system-preset/` (e.g. golden images where certain services are enabled by default). Ubuntu ships a preset too, but its packages mostly enable services through their own scripts.

### A3. Zero-downtime restarts

- **Reload** where supported (nginx, HAProxy, Apache `graceful`).
- **Socket activation**: systemd holds the listening socket, so connections queue during a restart instead of being refused (see [[Creating New Services]] Advanced A3).
- **Multiple instances** behind a load balancer: restart them one at a time (template units `app@1`, `app@2`).
- **Blue/green with symlinks**: switch `current` atomically, then reload (see [[Soft Links / Hard Links]]).
- In clusters, orchestration (Kubernetes rolling updates, Ansible `serial:`) restarts hosts in batches.

### A4. Ansible patterns

```yaml
- name: Deploy nginx config
  ansible.builtin.template:
    src: nginx.conf.j2
    dest: /etc/nginx/nginx.conf
    validate: nginx -t -c %s           # validate the NEW file before it replaces the old one
  notify: Reload nginx

- name: Ensure nginx runs and starts at boot
  ansible.builtin.systemd_service:
    name: nginx
    state: started
    enabled: true

handlers:
  - name: Reload nginx
    ansible.builtin.systemd_service:
      name: nginx
      state: reloaded
```
Handlers run only when something **changed**, so there are no needless restarts. `daemon_reload: true` covers unit-file changes.

### A5. Isolating, masking, and runtime-only changes

- `systemctl mask --runtime SVC` / `enable --runtime SVC`: the change lives in `/run/systemd/` and is undone at reboot (good for temporary maintenance).
- `systemctl isolate` only works with units that have `AllowIsolate=yes` (targets like `multi-user`, `rescue`, `graphical`).
- `systemctl emergency` → `emergency.target` (root filesystem read-only). Remount read-write for repairs with `mount -o remount,rw /`.
- `systemd.unit=` on the kernel command line, or `systemd.mask=unit` / `systemd.wants=unit` (systemd 254+), let you control units for one boot from GRUB, which is useful when a broken service prevents booting.

### A6. Restarting systemd itself and its user managers

- `systemctl daemon-reload`: re-read unit files (no process restarts).
- `systemctl daemon-reexec`: re-execute PID 1 (after systemd updates, to drop old library versions).
- `systemctl --user daemon-reload` / `restart`: the per-user manager. `loginctl terminate-user USER` resets it completely.
- `systemctl kexec` (and `kexec -l` + `-e`): reboot into a new kernel without going through firmware/BIOS. It's faster, used on some large servers, and not covered by the exams.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Start / stop / restart now | `sudo systemctl start\|stop\|restart SVC` |
| Re-read config (no downtime) | `sudo systemctl reload SVC` · safe fallback: `reload-or-restart` |
| Restart only if running | `sudo systemctl try-restart SVC` |
| Start at boot (+ now) | `sudo systemctl enable --now SVC` |
| Don't start at boot (+ stop now) | `sudo systemctl disable --now SVC` |
| Block completely | `sudo systemctl mask --now SVC` (+ `SVC.socket`) · undo: `unmask` |
| Check state | `systemctl is-active SVC` · `is-enabled SVC` · `systemctl --failed` |
| Validate then reload | `sudo nginx -t && sudo systemctl reload nginx` · `sudo sshd -t && sudo systemctl reload sshd` |
| After editing a unit | `sudo systemctl daemon-reload && sudo systemctl restart SVC` |
| Clear failed / crash loop | `sudo systemctl reset-failed [SVC]` |
| Signal a whole service | `sudo systemctl kill [-s SIGNAL] SVC` |
| Socket-activated, fully stop | `sudo systemctl stop SVC.socket SVC.service` |
| Default target | `systemctl get-default` · `sudo systemctl set-default multi-user.target` |
| Switch target now | `sudo systemctl isolate multi-user.target` · rescue: `sudo systemctl rescue` |
| One-time target at boot | GRUB `e` → `systemd.unit=rescue.target` → `Ctrl+X` |
| Reboot / power off | `sudo systemctl reboot` · `sudo systemctl poweroff` |
| Scheduled reboot / cancel | `sudo shutdown -r +10 "msg"` · `sudo shutdown -c` |
| Needs restart after updates | RHEL `dnf needs-restarting -s` / `-r` · Ubuntu `needrestart -r l`, `/var/run/reboot-required` |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Creating New Services]], [[Checking Service Logs]], [[Checking Service Status]]
- **Related Spine Notes:** [[Services Running]], [[Process Signals & Killing Processes]], [[12 - Booting Linux]]
