---
title: "Creating New Services"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: hard
tags: [devops, linux, systemd, unit-files, daemons, security-hardening, cgroups, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Creating New Services (`/etc/systemd/system/*.service`)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> In production, **don't run long-lived programs inside `tmux`, `screen`, or with `nohup`**. They die with reboots, don't restart after crashes, log nowhere sensible, and nobody else knows they exist. A **systemd unit file** turns any program into a proper **service**: started at boot in the right order, **restarted automatically** when it crashes, running as its **own user**, with **logs in the journal**, **resource limits**, and **sandboxing**. Writing good unit files is a core skill for sysadmins and DevOps engineers alike.

> [!abstract] What you will be able to do after this note
> - Explain what a unit file is, where unit files live, and which one wins
> - Write a working `.service` unit for any program, step by step
> - Pick the right **`Type=`**, restart policy, and dependencies (`After=` vs. `Wants=`)
> - Run services as a dedicated user, with config from environment files
> - Customize vendor services safely with **drop-ins** (`systemctl edit`)
> - Troubleshoot failing units by their **exit codes** (`203/EXEC`, `217/USER`, …), including **SELinux** issues on RHEL
> - Add resource limits and **sandboxing**, and measure it (`systemd-analyze security`)
> - Use **templates** (`app@.service`), **user services**, simple **timers**, and **Podman containers as services**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Start and stop services and configure services to start automatically at boot*; *schedule tasks using at, cron and systemd timer units* (RHEL 10 names timers explicitly); containers as services (Podman, rootless + `loginctl enable-linger`) were a RHEL 9 objective and remain everyday work; services with SELinux contexts |
> | **CompTIA Linux+ (XK0-006)** | **2.5** systemd. Topics: System Management / Services: systemd units, targets, creating and managing services |
> | **LPIC-1 (v5.0)** | **101.3** Change runlevels / boot targets and shutdown or reboot the system. Topics: systemd unit files and targets (writing services goes beyond LPIC-1) |
> | **LFCS** | Essential Commands: Create, configure, and troubleshoot services; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

Starting/stopping, checking status, and reading logs are covered in [[Starting / Stopping Services]], [[Checking Service Status]], and [[Checking Service Logs]].

---

## 0. Set Up a Practice Area

We'll turn Python's built-in web server into a real service:

```bash
# A dedicated, non-login service account (see [[Create - Delete - Update]])
sudo useradd -r -M -s /usr/sbin/nologin demoapi

# Where the "app" lives and what it serves
sudo mkdir -p /opt/demo-api/www
echo "<h1>Hello from demo-api</h1>" | sudo tee /opt/demo-api/www/index.html > /dev/null
sudo chown -R root:root /opt/demo-api        # code/content owned by root, readable by the service

python3 --version                            # both RHEL and Ubuntu have /usr/bin/python3
```

> [!note] Why `/opt` and not `/home` or `/srv`?
> On **RHEL**, SELinux only lets systemd **execute** programs whose label it allows. Programs in `/usr/local/bin` or `/opt` get suitable labels automatically; programs in a home directory or `/srv` often fail with **`203/EXEC` / Permission denied** (section 7). Install binaries and scripts in **`/usr/local/bin`** or **`/opt/<app>/`** to avoid this from the start.

---

## 1. What Is a Unit?

systemd manages **units**: things it can start, stop, and watch. The unit type is the file extension:

| Unit type | Purpose | Example |
| :--- | :--- | :--- |
| **`.service`** | A program/daemon (or a one-off task) | `sshd.service`, `nginx.service` |
| `.socket` | A listening socket that starts a service on demand | `sshd.socket`, `cups.socket` |
| `.timer` | Runs a service on a schedule (the modern cron) | `logrotate.timer`, `dnf-makecache.timer` |
| `.target` | A group of units, a "state" of the system (like old runlevels) | `multi-user.target`, `graphical.target` |
| `.mount` / `.automount` | Filesystem mounts (often generated from `/etc/fstab`) | `home.mount` |
| `.path` | Starts a service when a file or directory changes | |
| `.slice` / `.scope` | Resource-control groups (cgroups) | `user.slice`, `system.slice` |

This note focuses on **`.service`** units (plus a small `.timer`).

---

## 2. Where Unit Files Live (and Which Wins)

systemd reads unit files from several directories. If the **same file name** exists in more than one, the **highest-priority** one is used:

| Priority | Directory | Purpose and rule |
| :--- | :--- | :--- |
| **1 (highest)** | **`/etc/systemd/system/`** | **Your** units and **drop-in overrides** (`<unit>.d/*.conf`). Survives package upgrades. **Put your work here** |
| **2** | **`/run/systemd/system/`** | Runtime-generated units (`systemd-run`, generators). Gone after reboot |
| **3 (lowest)** | **`/usr/lib/systemd/system/`** (older Ubuntu: `/lib/systemd/system/`, the same place thanks to UsrMerge) | **Vendor units** from packages. **Never edit them**: upgrades overwrite your changes |

Per-user units (section 10) live in `~/.config/systemd/user/` (yours) and `/usr/lib/systemd/user/` (vendor).

```bash
systemctl cat sshd                       # shows the file in use + all drop-ins (Ubuntu: ssh)
systemctl show -p FragmentPath -p DropInPaths sshd
systemd-delta                            # list every overridden or extended unit on the system
```

**Practice:**

Do these on **both** VMs.

- [ ] Kill the main PID with `sudo kill -9 $(systemctl show -p MainPID --value demo-api)` and watch systemd restart it
- [ ] `sudo systemctl edit demo-api`: add `MemoryMax=256M` and `Environment=FOO=bar`; check with `systemctl cat` and `systemctl show demo-api -p MemoryMax -p Environment`
- [ ] Add a drop-in to a vendor service (e.g. `chronyd`/`chrony`, or `sshd`/`ssh`) and look at `systemd-delta`

---

## 3. Your First Service, Step by Step

### 3.1 Write the unit file

```bash
sudo tee /etc/systemd/system/demo-api.service > /dev/null <<'EOF'
[Unit]
Description=Demo API (Python http.server)
After=network.target

[Service]
Type=exec
User=demoapi
Group=demoapi
WorkingDirectory=/opt/demo-api/www
ExecStart=/usr/bin/python3 -m http.server 8099 --bind 127.0.0.1
Restart=on-failure
RestartSec=3s

[Install]
WantedBy=multi-user.target
EOF
```

The three sections:

| Section | Contains | Key settings |
| :--- | :--- | :--- |
| **`[Unit]`** | Metadata, dependencies, and ordering (valid for every unit type) | `Description=`, `Documentation=`, `After=`, `Before=`, `Wants=`, `Requires=` |
| **`[Service]`** | How to run the program | `Type=`, `ExecStart=`, `User=`, `WorkingDirectory=`, `Environment=`, `Restart=` |
| **`[Install]`** | What `systemctl enable` does | `WantedBy=multi-user.target` (start at normal boot) |

> [!model] Mental model: a unit file is a recipe; enable and start are different promises
> systemd works from its **loaded copy** of your file, so after editing you must `daemon-reload` to make it read the recipe again. `start` means "run it now"; `enable` means "run it at boot", and is nothing more than a symlink into a target's `.wants/` directory. One does not imply the other, which is why `enable --now` exists.

```flow
title: From a unit file to a running service
demo-api.service | file in /etc/systemd/system
-> systemctl daemon-reload
systemd's loaded copy | systemctl cat shows it
-> systemctl enable
symlink in multi-user.target.wants/ | runs at every boot from now on
-> systemctl start (or the next boot)
running process | in its own cgroup, watched by systemd
```

### 3.2 Load, check, start, enable

```bash
sudo systemctl daemon-reload                         # tell systemd about new or changed files
sudo systemd-analyze verify /etc/systemd/system/demo-api.service   # syntax check (no output = OK)
sudo systemctl start demo-api
systemctl status demo-api                            # active (running)? main PID? last log lines
curl -s http://127.0.0.1:8099/                       # <h1>Hello from demo-api</h1>
journalctl -u demo-api -n 20 --no-pager              # the service's logs
sudo systemctl enable demo-api                       # start at boot (creates a symlink)
# or both at once:  sudo systemctl enable --now demo-api
```
`enable` prints `Created symlink /etc/systemd/system/multi-user.target.wants/demo-api.service → ...`. Enabling **is** that symlink (see [[Soft Links / Hard Links]]).

> [!important] After editing a unit file: `daemon-reload`, then restart
> systemd caches unit files. After **any** change to a file in `/etc/systemd/system/`, run `sudo systemctl daemon-reload` and then restart the service. `systemctl status` warns when you forget: `Warning: The unit file ... changed on disk. Run 'systemctl daemon-reload'`.

### 3.3 Unit file syntax rules (common traps)

> [!danger] Comments go on their own line, never after a value
> ```ini
> MemoryMax=2G     # hard cap      ✗ the comment becomes part of the value → error or wrong behavior
> # hard cap
> MemoryMax=2G                     ✓
> ```
> Lines starting with `#` or `;` are comments. systemd has **no** end-of-line comments.

- **`ExecStart=` is not a shell.** No pipes, `&&`, `>`, `*`, or `~`. Use an absolute path (recommended), and if you really need shell features: `ExecStart=/bin/bash -c 'cmd1 && cmd2'` (or better, a small script).
- Variables: `${VAR}` / `$VAR` from `Environment=`/`EnvironmentFile=` **are** expanded in `ExecStart=`; `$MAINPID` is provided by systemd.
- Long lines continue with a trailing `\`.
- Booleans: `yes/no`, `true/false`, `1/0`, `on/off` all work.
- Time spans: `30s`, `5min`, `2h`, `1d`. Sizes: `512M`, `2G`.
- Repeating a list setting (`ExecStart=`, `Environment=`) **adds** to it; an **empty** assignment (`ExecStart=`) **clears** it, which matters in drop-ins (section 6).

---

> [!lab] Lab `svc-create`: Turn a script into a proper service
> `/usr/local/bin/heartbeat` is a loop script. Write `heartbeat.service` so it runs as the system user `heartbeat`, starts at boot, logs to the journal, and comes back on its own if it is killed.
>
> ```bash
> lab setup svc-create
> lab shell
> lab check svc-create
> ```
>
> - [ ] Lab `svc-create` passed

**Practice:**

- [ ] Create `demo-api.service` exactly as in section 3. `daemon-reload`, `verify`, `start`, `status`, `curl`, `journalctl -u`, then `enable` and read the symlink message
- [ ] Reboot and confirm it's running (`systemctl is-enabled demo-api`, `systemctl is-active demo-api`)
- [ ] Add an end-of-line comment to a setting, run `systemd-analyze verify`, and see what happens. Then remove it
- [ ] Add the hardening settings from section 8 a few at a time, testing `curl` after each, and record the score after each step in a table in Obsidian

## 4. Choosing the Right `Type=`

`Type=` tells systemd **how the program behaves** and **when it counts as "started"**. Getting it wrong is the #1 cause of services that hang at start, get killed, or show the wrong status.

| `Type=` | "Started" when… | Use for |
| :--- | :--- | :--- |
| **`simple`** (the default) | Immediately after systemd **forks** the process | Programs that stay in the **foreground**. Weakness: a typo'd path still shows "started" briefly |
| **`exec`** | After the program was **successfully executed** (`execve()` succeeded) | **Recommended default** for foreground programs on modern systemd (RHEL 9/10, current Ubuntu): missing binaries and permission errors fail **immediately** |
| **`notify`** | The program sends **`READY=1`** to systemd (`sd_notify`) when it's really ready (ports bound, DB connected) | Programs with systemd support: PostgreSQL, **RHEL's `httpd`**, many Go/Rust daemons. **Hangs until timeout** if the program doesn't support it |
| **`notify-reload`** | Like `notify`, plus systemd sends a reload signal and waits for confirmation (systemd 253+) | Newer daemons; available on RHEL 10 (systemd 257), not on RHEL 9 (252) |
| **`forking`** | The started process **forks a background child and exits**; systemd tracks the child (use `PIDFile=`) | **Legacy** daemons that "daemonize" themselves (Ubuntu's `apache2`, nginx's packaged unit, old init-style software). If the program has a "run in foreground" option, use that with `exec` instead |
| **`oneshot`** | When the command **finishes** | One-off tasks: setup at boot, migrations, jobs started by timers. Add **`RemainAfterExit=yes`** if it should look "active" afterwards (e.g. firewall rules loaded) |
| `dbus` | When it takes a D-Bus name | Desktop and system services using D-Bus |

> [!tip] How to choose
> 1. Does the program have a **foreground** mode (it doesn't return to the prompt when run in a terminal)? → **`Type=exec`**
> 2. Does its documentation mention **systemd notify / sd_notify**? → `Type=notify`
> 3. Does it insist on backgrounding itself (returns to the prompt immediately but keeps running)? → `Type=forking` + `PIDFile=`
> 4. Is it a task that runs and ends? → `Type=oneshot`

> [!warning] The classic mistake: a daemonizing program with `Type=simple`
> The program forks into the background and the original process exits, so systemd thinks the service **ended**. It either shows it as inactive, or (with `Restart=`) keeps "restarting" it in a loop while the real daemon runs unmanaged. Use the program's foreground flag (`-f`, `--foreground`, `-D FOREGROUND`, `daemonize no`), or `Type=forking`.

**Practice:**

- [ ] Create a `oneshot` unit with `RemainAfterExit=yes` that writes a file, and check its status after it ran

---

## 5. The Building Blocks of a Good Service

### 5.1 Identity, working directory, configuration

```ini
[Service]
User=orders
Group=orders
WorkingDirectory=/opt/orders-api
Environment=APP_ENV=production LOG_LEVEL=info
EnvironmentFile=-/etc/orders-api/orders.env
```
- **Never run apps as root** unless they truly need it. Create a system user (see [[Create / Delete / Update Users|Create - Delete - Update]]) or use `DynamicUser=yes` (Advanced A2).
- `EnvironmentFile=` holds `KEY=value` lines. The leading **`-`** means "skip silently if the file is missing". Make the file root-owned, mode `0640` or `0600`, for anything sensitive (see [[Environment Variables]]).
- Vendor units often read **`/etc/sysconfig/<name>`** (RHEL) or **`/etc/default/<name>`** (Ubuntu) this way.

### 5.2 Directories the service needs: let systemd create them

```ini
[Service]
# /var/lib/orders-api   (persistent data)
StateDirectory=orders-api
# /var/cache/orders-api
CacheDirectory=orders-api
# /var/log/orders-api   (if the app writes its own log files)
LogsDirectory=orders-api
# /run/orders-api       (sockets, PID files; removed on stop)
RuntimeDirectory=orders-api
# /etc/orders-api    (only ensures it exists)
ConfigurationDirectory=orders-api
```
systemd creates these at start, **owned by `User=`** with sane permissions, and passes their paths to the program in variables (`$STATE_DIRECTORY`, …). That means no `mkdir`/`chown` steps in your install docs, and they work with sandboxing (section 8).

### 5.3 Start, stop, reload commands

```ini
[Service]
# runs first; failure = start fails
ExecStartPre=/opt/orders-api/bin/server --validate-config
ExecStart=/opt/orders-api/bin/server --port 8080
# what 'systemctl reload' does
ExecReload=/bin/kill -HUP $MAINPID
ExecStop=                                                     # (default: send SIGTERM; usually leave it unset)
TimeoutStartSec=30s
TimeoutStopSec=30s
KillMode=mixed
```
- Prefixes on Exec lines: **`-`** = ignore failure (`ExecStartPre=-/usr/bin/rm /tmp/stale.lock`); **`+`** = run this one command as **root** despite `User=`; **`@`**, **`!`**, and **`:`** are rarer (see `man systemd.service`).
- Only define `ExecReload=` if the program **really** reloads its config on that signal; otherwise `systemctl reload` would do something unexpected.
- Stopping: systemd sends **SIGTERM**, waits up to `TimeoutStopSec=`, then sends **SIGKILL**. `KillMode=control-group` (the default) signals **all** processes of the service; `mixed` sends SIGTERM only to the main process and SIGKILL to the rest at the end. Avoid `KillMode=process`/`none`, which leave orphan processes behind.

### 5.4 Restart policy and crash-loop protection

```ini
[Unit]
StartLimitIntervalSec=60s
StartLimitBurst=5

[Service]
Restart=on-failure
RestartSec=3s
```

| `Restart=` | Restarts when… |
| :--- | :--- |
| `no` (default) | Never |
| **`on-failure`** | Non-zero exit, killed by a signal, timeout, or watchdog. **The usual choice** |
| `on-abnormal` | Signal, timeout, or watchdog (not on a clean non-zero exit) |
| `always` | Even after a clean exit (for programs that should never stop, e.g. a queue worker) |

- `StartLimitIntervalSec` and `StartLimitBurst` go in **`[Unit]`** (they're still accepted in `[Service]` for compatibility): more than 5 starts in 60s → systemd gives up: `Start request repeated too quickly` → the unit enters **failed**. Fix the cause, then `sudo systemctl reset-failed demo-api` and start it again.
- `systemctl stop` never triggers a restart; only unexpected exits do.

### 5.5 Dependencies vs. ordering

Two **separate** concepts that beginners mix up:

| Directive | Meaning |
| :--- | :--- |
| **`Wants=B`** | "When I start, also start B" (if B fails, I still run) |
| **`Requires=B`** | "Start B; if B fails to start, or is stopped later, I fail/stop too" |
| `BindsTo=B` | Even stronger: stop me whenever B goes away |
| **`After=B`** | "If both are starting, start me **after** B" (ordering only, doesn't start B) |
| `Before=B` | The reverse |
| `PartOf=B` | Stop/restart me when B is stopped/restarted |

> [!warning] `Requires=` without `After=` starts both **at the same time**
> `Requires=postgresql.service` alone starts your app **in parallel** with PostgreSQL, so it may connect too early. You almost always want **both**:
> ```ini
> [Unit]
> Wants=postgresql.service
> After=postgresql.service
> ```
> (`Wants=` is preferred over `Requires=` for robustness; your app should retry its DB connection anyway.) Note: the database must run on **the same host** for this to matter. Remote databases are handled by retries in the app, not by systemd.

**`network.target` vs. `network-online.target`:**
- `network.target`: the network management stack has **started**. Interfaces may not have IP addresses yet. Fine for servers that listen on all addresses (`0.0.0.0`).
- `network-online.target`: the network is **configured and up**. Use `After=network-online.target` **+** `Wants=network-online.target` for services that must reach remote hosts at start or bind a specific IP. It can slow down boot, so only use it when needed.

Try it: tick the directives and see what systemd does at boot, or when you start the app by hand.

```explore systemd
```

### 5.6 Resource limits

```ini
[Service]
LimitNOFILE=65536
TasksMax=4096
MemoryHigh=1536M
MemoryMax=2G
CPUQuota=200%
```
Services **ignore** `/etc/security/limits.conf`; set limits here instead. Details are in [[Managing Permissions]] section 5.

**Practice:**

- [ ] Compare `Restart=on-failure` vs. `Restart=always` with a program that exits 0

---

## 6. Customizing Existing Services Safely: Drop-Ins

Never copy a whole vendor unit into `/etc/systemd/system/` just to change one setting. You'd silently miss future vendor fixes. Use a **drop-in override**:

```bash
sudo systemctl edit nginx
# Opens an editor for /etc/systemd/system/nginx.service.d/override.conf
# and runs daemon-reload automatically when you save
```
```ini
[Service]
LimitNOFILE=131072
Environment="HTTP_PROXY=http://proxy.internal:3128"
```
```bash
sudo systemctl restart nginx
systemctl cat nginx                  # vendor file + your drop-in, merged view
```

To **replace** a list setting such as `ExecStart=`, you must **clear it first** with an empty line:
```ini
[Service]
ExecStart=
ExecStart=/usr/sbin/nginx -g 'daemon off;' -c /etc/nginx/custom.conf
```
Without the empty `ExecStart=` line, systemd refuses to start the unit: `Service has more than one ExecStart= setting`.

| Command | Effect |
| :--- | :--- |
| `systemctl edit UNIT` | Create or edit a drop-in (`override.conf`) |
| `systemctl edit --full UNIT` | Copy the whole unit to `/etc/systemd/system/` and edit it (rarely the right choice) |
| `systemctl revert UNIT` | Remove all your overrides and go back to the vendor file |
| `systemctl edit --drop-in=limits UNIT` | Name the drop-in file (newer systemd) |

On **Ubuntu**, `systemctl edit` opens `nano` by default; on RHEL, `vi`. Set `SYSTEMD_EDITOR` or `EDITOR` to change it.

---

> [!lab] Lab `svc-dropin`: Change a packaged service with a drop-in
> `reporter.service` ships in `/usr/lib/systemd/system`. Without touching that file, make it run with `REPORT_MODE=full` and cap it at 100M of memory.
>
> ```bash
> lab setup svc-dropin
> lab shell
> lab check svc-dropin
> ```
>
> - [ ] Lab `svc-dropin` passed

**Practice:**

- [ ] Edit the unit (e.g. change the port), restart **without** `daemon-reload`, read the warning, then do it properly
- [ ] Override `ExecStart=` in a drop-in **without** the empty reset line, see the error, then fix it
- [ ] `systemctl revert demo-api` and confirm the overrides are gone

## 7. Troubleshooting a Service That Won't Start

```bash
systemctl status demo-api                     # state, last log lines, exit code ("status=203/EXEC")
journalctl -u demo-api -b --no-pager | tail -30
journalctl -xeu demo-api                      # with explanations, jump to the end
sudo systemd-analyze verify /etc/systemd/system/demo-api.service
sudo -u demoapi /usr/bin/python3 -m http.server 8099   # run the same command by hand as the service user
```

Exit codes systemd adds when the problem happens **before** your program runs:

| Status | Meaning | Typical causes |
| :--- | :--- | :--- |
| **`203/EXEC`** | Couldn't execute `ExecStart=` | Wrong path; not executable (`chmod +x`); script without a valid `#!` line or with Windows line endings; **`noexec` mount**; **SELinux denial (RHEL)** |
| **`217/USER`** | `User=`/`Group=` problem | The user doesn't exist (typo, not created yet) |
| **`200/CHDIR`** | `WorkingDirectory=` problem | The directory doesn't exist or isn't accessible to the user |
| **`226/NAMESPACE`** | Sandboxing setup failed | A path in `ReadWritePaths=`/`ReadOnlyPaths=` doesn't exist |
| **`209/STDOUT`** | Couldn't set up output | A bad `StandardOutput=file:` path |
| **`1/FAILURE`**, **`2`**, … | Your program started and exited with that code | Read the app's own messages in the journal |
| **`status=9/KILL`**, **`15/TERM`** | Killed by a signal | Out of memory (`MemoryMax=`), stop timeout, someone ran `kill` |
| `Start request repeated too quickly` | Crash loop hit the start limit | Fix the crash; `systemctl reset-failed` |
| `start operation timed out` | Didn't become ready in `TimeoutStartSec=` | Wrong `Type=` (e.g. `notify` for a program without notify support, or `forking` without a fork) |

> [!danger] RHEL: `203/EXEC` + `Permission denied` although permissions look fine = SELinux
> systemd may only execute programs with suitable SELinux labels. A script in `/home/...` (`user_home_t`), or a binary copied into `/srv` (`var_t`), is often blocked:
> ```bash
> sudo ausearch -m AVC -ts recent | grep -i demo         # look for the denial
> ls -Z /srv/app/bin/server
> # Fix: install to /usr/local/bin or /opt, or label it as an executable:
> sudo semanage fcontext -a -t bin_t '/srv/app/bin(/.*)?'
> sudo restorecon -Rv /srv/app/bin
> ```
> Don't "fix" it with `setenforce 0`. See [[File Permissions]] for labels.

---

> [!lab] Lab `svc-failed`: Find out why a service will not start
> `inventory.service` fails. Find the exit code it failed with and write it to `/root/answers/inventory.txt`, find the cause from the logs, fix it, and get the service running.
>
> ```bash
> lab setup svc-failed
> lab shell
> lab check svc-failed
> ```
>
> - [ ] Lab `svc-failed` passed

**Practice:**

- [ ] Make `ExecStart=` run a script that does `exit 1` → watch the restarts with `journalctl -fu demo-api`, until `Start request repeated too quickly`; then `reset-failed`
- [ ] **RHEL:** copy a tiny script to `/home/$USER/run.sh`, point a unit at it, see `203/EXEC`, find the AVC with `ausearch -m AVC -ts recent`, then move it to `/usr/local/bin` and `restorecon`
- [ ] `systemctl stop demo-api`: confirm it's **not** restarted

## 8. Hardening: Sandboxing and Least Privilege

systemd can isolate a service from the rest of the system **without changing the program**. Each line removes something an attacker could use if the app were compromised.

```ini
[Service]
# SUID/SGID binaries can't raise privileges
NoNewPrivileges=yes
# the whole filesystem (/usr, /etc, ...) becomes READ-ONLY for the service
ProtectSystem=strict
# /home, /root, /run/user are invisible
ProtectHome=yes
# private /tmp and /var/tmp
PrivateTmp=yes
# minimal /dev (no raw disks)
PrivateDevices=yes
# no writes to /proc/sys, /sys
ProtectKernelTunables=yes
# can't load kernel modules
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
# breaks JIT runtimes (Java, Node.js, some Python libs): test first!
MemoryDenyWriteExecute=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM
CapabilityBoundingSet=
# Allow writing ONLY where needed (prefer StateDirectory=/LogsDirectory=, which work with ProtectSystem=strict)
# ReadWritePaths=/srv/uploads
```

Measure the effect:
```bash
systemd-analyze security demo-api            # overall exposure score: 0 = locked down … 10 = fully exposed
systemd-analyze security demo-api | head -40 # each setting, with what it would improve
systemd-analyze security                     # scores for all services (most vendor services score poorly!)
```

> [!tip] Harden step by step
> Add a few settings, `daemon-reload`, restart, **test the app**, check the journal for errors, then repeat. `ProtectSystem=strict` + `ReadWritePaths=` (or the `*Directory=` settings) gives the biggest gain. Binding a port below 1024 without root: `AmbientCapabilities=CAP_NET_BIND_SERVICE` with `CapabilityBoundingSet=CAP_NET_BIND_SERVICE` (see [[Managing Permissions]] A4).

**Practice:**

- [ ] Record the baseline with `systemd-analyze security demo-api`
- [ ] Add `ProtectSystem=strict`, then try to make the app write somewhere (e.g. switch to `StateDirectory=` and serve from there)

---

## 9. A Production-Grade Blueprint

Putting it together (this is valid unit syntax: comments only on their own lines):

```ini
# /etc/systemd/system/orders-api.service
[Unit]
Description=Orders REST API
Documentation=https://wiki.internal.example.com/services/orders-api
After=network-online.target postgresql.service
Wants=network-online.target postgresql.service
StartLimitIntervalSec=60s
StartLimitBurst=5

[Service]
# Use Type=notify ONLY if the app implements sd_notify (then WatchdogSec= is possible too)
Type=exec
User=orders
Group=orders
WorkingDirectory=/opt/orders-api

# Configuration (secrets file: root-owned, 0640 root:orders)
Environment=APP_ENV=production
EnvironmentFile=-/etc/orders-api/orders.env

# Directories created and owned automatically
StateDirectory=orders-api
LogsDirectory=orders-api
RuntimeDirectory=orders-api

# Lifecycle
ExecStartPre=/opt/orders-api/bin/server --validate-config
ExecStart=/opt/orders-api/bin/server --port 8080
ExecReload=/bin/kill -HUP $MAINPID
TimeoutStartSec=30s
TimeoutStopSec=30s
KillMode=mixed
Restart=on-failure
RestartSec=3s

# Resources
LimitNOFILE=65536
TasksMax=4096
MemoryHigh=1536M
MemoryMax=2G
CPUQuota=200%

# Sandboxing
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
```
Every line is explained in sections 4–8. Adapt it: delete what you don't need, and test every change.

**Practice:**

- [ ] `WorkingDirectory=/nonexistent` → `200/CHDIR`

---

## 10. User Services, Templates, Timers, and Containers

### 10.1 User services (no root needed)

Each user can run their own services with `systemctl --user`:
```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/notes-sync.service <<'EOF'
[Unit]
Description=My personal sync job
[Service]
Type=exec
ExecStart=/usr/bin/python3 -m http.server 8100 --bind 127.0.0.1
Restart=on-failure
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now notes-sync
systemctl --user status notes-sync
journalctl --user -u notes-sync -n 10
```
User services normally stop when the user logs out completely. To keep them running (and start them at boot) without a login:
```bash
sudo loginctl enable-linger "$USER"        # needed for rootless containers and user timers to run without a login
loginctl show-user "$USER" -p Linger
```
> [!note] `systemctl --user` needs a real login session
> After `sudo su - user` or `su - user`, `systemctl --user` often fails with `Failed to connect to bus`. Log in via SSH (or use `machinectl shell user@`) for user-service work.

### 10.2 Template units: one file, many instances

```bash
sudo tee /etc/systemd/system/demo-web@.service > /dev/null <<'EOF'
[Unit]
Description=Demo web server on port %i
[Service]
Type=exec
User=demoapi
ExecStart=/usr/bin/python3 -m http.server %i --bind 127.0.0.1 --directory /opt/demo-api/www
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now demo-web@8101 demo-web@8102
systemctl list-units 'demo-web@*'
```
`%i` is the instance name (the part after `@`). Other specifiers: `%n` (full unit name), `%u` (user), `%h` (home), `%H` (hostname). Common real-world examples: `getty@tty1`, `openvpn-client@work`, `postgresql@16-main` (Ubuntu), `wg-quick@wg0`.

### 10.3 A simple timer (the modern cron)

```bash
sudo tee /etc/systemd/system/demo-cleanup.service > /dev/null <<'EOF'
[Unit]
Description=Demo cleanup job
[Service]
Type=oneshot
ExecStart=/usr/bin/find /var/tmp -name 'demo-*' -mtime +7 -delete
EOF
sudo tee /etc/systemd/system/demo-cleanup.timer > /dev/null <<'EOF'
[Unit]
Description=Run demo cleanup daily
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=10min
[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now demo-cleanup.timer
systemctl list-timers demo-cleanup.timer
systemd-analyze calendar '*-*-* 03:30:00'      # check when an OnCalendar expression fires
```
Compared with cron: logs land in the journal, there are no overlapping runs, `Persistent=true` catches up after downtime, and you get dependencies and sandboxing. Scheduling in depth (cron, `at`, timers, and RHEL 10 exam-style tasks) is in [[Cron Jobs]].

### 10.4 Containers as services (Podman)

Modern RHEL (9.2+) and recent Ubuntu Podman versions use **Quadlet**: you describe the container in a small file and systemd generates the service:
```bash
mkdir -p ~/.config/containers/systemd
cat > ~/.config/containers/systemd/web.container <<'EOF'
[Unit]
Description=Nginx container
[Container]
Image=docker.io/library/nginx:stable
PublishPort=8080:80
[Service]
Restart=on-failure
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload          # Quadlet generates web.service
systemctl --user start web
sudo loginctl enable-linger "$USER"     # keep it running without a login, and start at boot
```
Older material (and older RHEL 9 minor releases) uses `podman generate systemd --new --files --name web`, which is now **deprecated** but still appears in guides and RHEL 9-era exam prep. Containers are not part of the RHEL 10 RHCSA (they moved to EX188), but you'll meet both forms at work. See [[16 - Containerization]].

**Practice:**

- [ ] `User=nosuchuser` → `217/USER`
- [ ] Create `demo-web@.service`, then start instances `@8101` and `@8102`
- [ ] Create a user service in `~/.config/systemd/user/`, enable it, log out and in, and test `loginctl enable-linger`
- [ ] Create `demo-cleanup.timer` + `.service`; `systemctl list-timers`; trigger the service by hand with `systemctl start demo-cleanup.service`
- [ ] **RHEL 9.2+ / recent Ubuntu:** run a rootless container as a user service with Quadlet, enable linger, reboot, and confirm it's running
- [ ] `sudo systemctl disable --now demo-api demo-web@8101 demo-web@8102 demo-cleanup.timer`, remove the unit files, `daemon-reload`, `systemctl reset-failed`

---

## 11. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| systemd version (approx.) | RHEL 9: 252 · RHEL 10: 257 | 24.04: 255 · newer releases: higher |
| Vendor unit dir | `/usr/lib/systemd/system/` | `/usr/lib/systemd/system/` (older docs: `/lib/systemd/system/`) |
| **Packages start/enable their services on install?** | **No**: you run `systemctl enable --now` yourself (governed by **presets**, `/usr/lib/systemd/system-preset/`) | **Yes**: most services are enabled and started immediately after `apt install` |
| Service env files | `/etc/sysconfig/<name>` | `/etc/default/<name>` |
| `systemctl edit` editor | `vi` | `nano` |
| SSH unit name | `sshd.service` | `ssh.service` (and `ssh.socket` socket activation on 22.10+) |
| Apache `Type=` | `notify` (`httpd`, mod_systemd) | `forking` (`apache2`) |
| Executing custom binaries | **SELinux** labels matter (`bin_t`, `usr_t`); `203/EXEC` on wrong labels | AppArmor rarely interferes with custom units |
| `Type=notify-reload` | RHEL 10 (257); not in RHEL 9 (252) | Available on 24.04+ (255) |
| Quadlet (Podman units) | RHEL 9.2+ and RHEL 10 | Podman 4.4+ (Ubuntu 24.04+) |
| nologin shell | `/sbin/nologin` (= `/usr/sbin/nologin`) | `/usr/sbin/nologin` |

**Practice:**

- [ ] `sudo dnf install nginx` (RHEL) vs. `sudo apt install nginx` (Ubuntu): is it running and enabled right after install? Check with `systemctl is-active nginx; systemctl is-enabled nginx`
- [ ] Compare `systemctl cat httpd` (RHEL) and `systemctl cat apache2` (Ubuntu): find their `Type=`

---

## 12. What You Will Run Into at Work (Legacy & Modern)

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Apps started with `nohup ./app &`, in `screen`/`tmux`, or from `/etc/rc.local` | A systemd unit | Supervision, restarts, boot ordering, logging |
| SysV init scripts in `/etc/init.d/` | Native `.service` units. systemd still runs old init scripts via a compatibility generator (`systemd-sysv-generator`) | You'll still find them with old vendor software |
| Copying vendor units to `/etc/systemd/system/` to change one line | `systemctl edit` drop-ins | Keeps vendor fixes |
| `Type=forking` + PID files everywhere | Foreground mode + `Type=exec`/`notify` | Simpler, more reliable tracking |
| Apps writing their own log files with custom rotation | stdout/stderr → **journal** (default), shipped centrally | One place for logs, no rotation scripts (see [[Checking Service Logs]]) |
| Running services as root | `User=`, `DynamicUser=`, capabilities, sandboxing | Limits the damage from a compromise |
| `mkdir`/`chown` steps in install scripts | `StateDirectory=`, `LogsDirectory=`, `RuntimeDirectory=` | Declarative, correct permissions, sandbox-friendly |
| Cron jobs for everything | systemd timers (where useful) | Logging, dependencies, catch-up runs |
| `podman generate systemd` | **Quadlet** `.container` files | The current upstream approach |
| Hand-edited units on every server | Units deployed by **Ansible** (`template` + `ansible.builtin.systemd_service`) | Consistent fleets, reviewable changes |

---

## 13. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **End-of-line comments** in unit files (`MemoryMax=2G # cap`).
> 2. **Forgetting `daemon-reload`** after editing a unit file.
> 3. **Editing vendor units** in `/usr/lib/systemd/system/`.
> 4. **The wrong `Type=`** (a daemonizing program with `simple`/`exec`, or `notify` for a program that doesn't notify).
> 5. **Relative paths or shell syntax in `ExecStart=`** (`~/app`, `cmd | tee`, `&&`).
> 6. **`Requires=` without `After=`.**
> 7. **Using `network.target` for services that need working network connectivity at start.**
> 8. **Running the service as root** "because it was easier".
> 9. **Putting binaries in `/home` or `/srv` on RHEL**, then fighting `203/EXEC` (SELinux).
> 10. **Forgetting to `enable`**: it works now, but is gone after the reboot. Remember `enable --now`.
> 11. **Not clearing `ExecStart=`** before replacing it in a drop-in.
> 12. **Expecting `limits.conf` to apply** to services.
> 13. **`ReadWritePaths=` to a directory that doesn't exist** → `226/NAMESPACE`.
> 14. **Adding all hardening options at once**, then not knowing which one broke the app.

**Practice:**

- [ ] Typo in `ExecStart=` path → `203/EXEC`. Compare how `Type=simple` vs. `Type=exec` report it

---

## 14. Self-Check Questions

> [!question]- 1. Where should you put your own unit files, and why not in `/usr/lib/systemd/system/`?
> In `/etc/systemd/system/`. `/usr/lib/systemd/system/` belongs to packages, and upgrades overwrite changes there.

> [!question]- 2. What do the `[Unit]`, `[Service]`, and `[Install]` sections contain?
> `[Unit]`: description, dependencies, ordering. `[Service]`: how to run the program. `[Install]`: what `systemctl enable` hooks the unit into (e.g. `WantedBy=multi-user.target`).

> [!question]- 3. What must you run after editing a unit file?
> `sudo systemctl daemon-reload`, then restart the service.

> [!question]- 4. What's the difference between `Type=simple`, `exec`, `forking`, `oneshot`, and `notify`?
> simple: started as soon as it's forked. exec: started once the binary was executed successfully. forking: the program daemonizes itself (use `PIDFile=`). oneshot: a task that finishes (optionally `RemainAfterExit=yes`). notify: the program tells systemd when it's ready.

> [!question]- 5. Your program backgrounds itself, and systemd keeps showing it as dead or restarting it. Why?
> It's configured as `simple`/`exec`, but the program forks and the original process exits. Use its foreground option, or `Type=forking` with `PIDFile=`.

> [!question]- 6. Does `Requires=postgresql.service` make your app start after PostgreSQL?
> No. That's ordering, and it needs `After=postgresql.service`. `Requires=`/`Wants=` only pull the other unit in.

> [!question]- 7. When do you need `network-online.target`?
> When the service must have a working, configured network at start (reaching remote hosts, binding a specific IP). Use `After=` + `Wants=network-online.target`.

> [!question]- 8. How do you change one setting of a vendor service safely?
> `systemctl edit UNIT` (a drop-in in `/etc/systemd/system/UNIT.d/override.conf`), then restart. `systemctl cat` shows the merged result, and `systemctl revert` undoes it.

> [!question]- 9. How do you replace `ExecStart=` in a drop-in?
> First an empty `ExecStart=` line to clear it, then the new `ExecStart=...` line.

> [!question]- 10. A unit fails with `status=203/EXEC`. What do you check?
> The path, the execute permission, the shebang line, `noexec` mounts, and on RHEL the SELinux labels and AVC denials (`ausearch -m AVC`).

> [!question]- 11. What does `Restart=on-failure` do, and what stops infinite crash loops?
> It restarts the service after a non-zero exit, crash, or timeout. `StartLimitIntervalSec`/`StartLimitBurst` stop it after too many starts; then `reset-failed` is needed.

> [!question]- 12. Why prefer `StateDirectory=` over `mkdir` + `chown` + `ReadWritePaths=`?
> systemd creates the directory with the right owner automatically, and it works with `ProtectSystem=strict` without extra paths.

> [!question]- 13. How do you measure how well a service is sandboxed?
> `systemd-analyze security UNIT` (0 = very restricted, 10 = fully exposed).

> [!question]- 14. How do you keep a user's services (e.g. a rootless container) running after logout and at boot?
> `loginctl enable-linger USER`.

> [!question]- 15. Why are comments after a value a problem in unit files?
> systemd has no end-of-line comments, so the text becomes part of the value. Comments must be on their own line.

---

## 15. Advanced (Read After You're Comfortable With Sections 1–15)

> [!info] This section is optional for now
> Notify/watchdog, dynamic users, socket activation, credentials, and generators.

### A1. `Type=notify` and the watchdog

Programs linked with libsystemd (or speaking the simple protocol) send messages over `$NOTIFY_SOCKET`:
- `READY=1`: startup finished
- `RELOADING=1` / `READY=1`: around a reload
- `STATUS=Serving 120 req/s`: shown in `systemctl status`
- `WATCHDOG=1`: a heartbeat. With `WatchdogSec=30s`, systemd **kills and restarts** the service if no heartbeat arrives in time (it catches hangs, not just crashes)

Shell scripts can use `systemd-notify --ready` (needs `NotifyAccess=all`). Don't set `Type=notify`/`WatchdogSec=` for programs that don't implement it, or they'll be killed at the timeout.

### A2. `DynamicUser=yes`

```ini
[Service]
DynamicUser=yes
StateDirectory=myapp
```
systemd allocates a temporary UID (61184–65519) when the service starts, and releases it when it stops. No `useradd` is needed, and the service can't own files outside its `*Directory=` paths. This is ideal for stateless helpers. It implies several protections (`ProtectSystem=strict`, `ProtectHome=read-only`, `PrivateTmp=yes`, `RemoveIPC=yes`).

### A3. Socket activation

systemd listens on the port and starts the service only when the first connection arrives (or hands the socket to it at boot for faster, parallel startup):
```ini
# /etc/systemd/system/demo.socket
[Socket]
ListenStream=127.0.0.1:8200
[Install]
WantedBy=sockets.target
```
The matching `demo.service` receives the socket as file descriptor 3 (`$LISTEN_FDS`), so the program must support it. Examples on real systems: `cups.socket`, `ssh.socket` (Ubuntu 22.10+, where `sshd` starts on the first connection), `podman.socket`, `systemd-journald.socket`. A gotcha: on newer Ubuntu, changing `Port` in `sshd_config` also requires a socket override or `daemon-reload` + restarting `ssh.socket`.

### A4. Credentials: secrets without environment variables

```ini
[Service]
LoadCredential=db-password:/etc/orders-api/db-password
# or encrypted (bound to this host's TPM2 / key):
# LoadCredentialEncrypted=db-password:/etc/credstore.encrypted/db-password
```
The app reads `$CREDENTIALS_DIRECTORY/db-password`, a file only that service can access, which doesn't appear in `systemctl show`, `/proc/PID/environ`, or child processes. Encrypt with `systemd-creds encrypt` (systemd 250+). See [[Environment Variables]] for why secrets don't belong in env vars.

### A5. Generators and where some units come from

Units you never wrote may come from **generators**, small programs run at boot and on every `daemon-reload`:
- `systemd-fstab-generator` turns `/etc/fstab` lines into `.mount` units (that's why you run `daemon-reload` after editing fstab)
- `systemd-sysv-generator` wraps old `/etc/init.d/` scripts
- `systemd-getty-generator`, `systemd-gpt-auto-generator`, and **Quadlet** (`podman-system-generator`)

They write into `/run/systemd/generator*/`. `systemctl cat` shows the generated content.

### A6. Fine-grained startup ordering and boot analysis

```bash
systemd-analyze blame                         # slowest units at boot
systemd-analyze critical-chain demo-api       # what demo-api waited for
systemctl list-dependencies --reverse demo-api   # who depends on demo-api
systemd-analyze plot > boot.svg               # visual timeline (open in a browser)
```
`DefaultDependencies=no` removes the implicit dependencies (on `sysinit.target`, shutdown ordering). It's only for early-boot or special units. More in [[12 - Booting Linux]].

### A7. Transient units for testing

```bash
sudo systemd-run --unit=test-http -p User=demoapi -p MemoryMax=100M \
     /usr/bin/python3 -m http.server 8300 --bind 127.0.0.1
systemctl status test-http
sudo systemctl stop test-http
systemd-run --user --scope -p CPUQuota=20% ./heavy-script.sh      # throttle one command
```
`systemd-run` creates a unit on the fly (in `/run`, so it's gone at reboot). It's great for trying out properties before writing them into a file.

### A8. Packaging units with your software

When you ship software as an RPM/DEB, install the unit to **`/usr/lib/systemd/system/`** (that's the vendor location from the package's perspective). Use the packaging macros (`%systemd_post`, `dh_installsystemd`) so presets, enabling, and restarts on upgrade follow distro rules, and leave `/etc/systemd/system/` for the local admin.

**Practice:**

- [ ] Make `demo-api` `Wants=`+`After=` the oneshot, and check the order with `systemd-analyze critical-chain demo-api` and `systemctl list-dependencies demo-api`

---

## Quick Cheat Sheet

| Goal | Command / setting |
| :--- | :--- |
| New unit file | `/etc/systemd/system/NAME.service` |
| Load changes | `sudo systemctl daemon-reload` |
| Syntax check | `sudo systemd-analyze verify /etc/systemd/system/NAME.service` |
| Start now + at boot | `sudo systemctl enable --now NAME` |
| Status / logs | `systemctl status NAME` · `journalctl -u NAME -f` · `journalctl -xeu NAME` |
| Override a vendor unit | `sudo systemctl edit NAME` · view: `systemctl cat NAME` · undo: `systemctl revert NAME` |
| Replace `ExecStart=` | `ExecStart=` (empty) then `ExecStart=/new/cmd` |
| Foreground program | `Type=exec` |
| Self-daemonizing program | `Type=forking` + `PIDFile=` |
| Task | `Type=oneshot` (+ `RemainAfterExit=yes`) |
| Run as a user | `User=` · `Group=` · or `DynamicUser=yes` |
| Config | `Environment=K=V` · `EnvironmentFile=-/etc/app/app.env` |
| Owned dirs | `StateDirectory=` · `LogsDirectory=` · `RuntimeDirectory=` · `CacheDirectory=` |
| Restart on crash | `Restart=on-failure` · `RestartSec=3s` · `[Unit] StartLimitBurst=` |
| Order + pull in | `After=X` + `Wants=X` · network: `network-online.target` |
| Limits | `LimitNOFILE=` · `TasksMax=` · `MemoryMax=` · `CPUQuota=` |
| Sandboxing score | `systemd-analyze security NAME` |
| Clear a crash-loop | `sudo systemctl reset-failed NAME` |
| User service | `~/.config/systemd/user/` · `systemctl --user ...` · `loginctl enable-linger USER` |
| Template | `name@.service` with `%i` · `systemctl start name@arg` |
| Timer | `NAME.timer` with `OnCalendar=` · `systemctl list-timers` |
| Container service | Quadlet `~/.config/containers/systemd/*.container` |
| Every override on the system | `systemd-delta` |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Checking Service Logs]], [[Starting / Stopping Services]], [[Checking Service Status]]
- **Related Spine Notes:** [[08 - User Management]], [[16 - Containerization]], [[12 - Booting Linux]]
