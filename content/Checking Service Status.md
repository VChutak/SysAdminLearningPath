---
title: "Checking Service Status"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: easy
aliases:
  - "Checking Service Status (systemctl status, show, is-active & Exit Code Forensics)"
tags: [devops, linux, systemd, systemctl, status, cgroups, debugging, exit-codes, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Checking Service Status (`systemctl status`, `show`, `is-active` & Exit Code Forensics)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **`systemctl status <service>`** packs a lot into one screen: whether the unit is loaded and enabled, which file and drop-ins define it, whether it's running and since when, its main PID, live memory/CPU/task usage from cgroups, all of its processes, and its most recent log lines. Learning to **read every line**, to use the machine-friendly commands (**`is-active`**, **`is-enabled`**, **`show`**) in scripts, and to **decode failure results and exit codes** turns systemd into your first diagnostic tool. Just remember that **"active" doesn't mean "working"**, so always verify the service actually does its job.

> [!abstract] What you will be able to do after this note
> - Read every line of `systemctl status` output and know what it tells you
> - Understand **load, active, and sub states** (`loaded`/`masked`, `active (running)`, `active (exited)`, `failed`, …)
> - Decode **failure results and exit codes** (`203/EXEC`, `217/USER`, `oom-kill`, `start-limit-hit`, …)
> - Check status in scripts and monitoring (`is-active`, `is-enabled`, `is-failed`, `show --value`)
> - Get an overview of the whole system (`--failed`, `list-units`, `is-system-running`)
> - Find **which service a process belongs to**
> - Verify a service is **really** working (ports, health checks), not just "active"

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Start, stop, and check the status of network services*; *start and stop services and configure services to start automatically at boot* (checking enablement); used to verify almost every task |
> | **CompTIA Linux+ (XK0-006)** | **2.5** systemd; **5.2** Hardware, storage and OS issues. Topics: System Management / Troubleshooting: service status, unit states, failed units |
> | **LPIC-1 (v5.0)** | **101.3** Change runlevels / boot targets and shutdown or reboot the system. Topics: systemd units and targets, `systemctl status` |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Essential Commands: Create, configure, and troubleshoot services |

Starting/stopping and enabling are covered in [[Starting / Stopping Services]], and reading logs in [[Checking Service Logs]].

---

## 0. Set Up a Practice Area

```bash
# A healthy service to inspect
sudo dnf install -y nginx && sudo systemctl enable --now nginx      # RHEL
sudo apt install -y nginx                                           # Ubuntu (already started)

# A few deliberately broken transient units (they're gone at reboot; clean up with reset-failed)
sudo systemd-run --unit=fail-exec  /nonexistent/binary
sudo systemd-run --unit=fail-user  -p User=nosuchuser /bin/true
sudo systemd-run --unit=fail-chdir -p WorkingDirectory=/nonexistent /bin/true
sudo systemd-run --unit=fail-exit  /bin/bash -c 'echo "config missing" >&2; exit 2'
sudo systemd-run --unit=fail-oom   -p MemoryMax=20M /usr/bin/python3 -c "x = b'a' * (200*1024*1024)"
sleep 2; systemctl --failed
```
Clean up afterwards with `sudo systemctl reset-failed`.

---

## 1. Anatomy of `systemctl status`

> [!model] Mental model: three questions in one status line
> `systemctl status` answers three separate questions. **Load**: did systemd find and parse the unit file (`loaded`, `not-found`, `masked`)? **Active**: is it up, down, or failed, in general terms? **Sub**: the detail for this unit type (`running`, `exited`, `dead`, `auto-restart`). Reading them separately avoids classic mistakes, such as treating `active (exited)` as broken or `active (running)` as healthy.

```text
● nginx.service - The nginx HTTP and reverse proxy server
     Loaded: loaded (/usr/lib/systemd/system/nginx.service; enabled; preset: disabled)
    Drop-In: /etc/systemd/system/nginx.service.d
             └─override.conf
     Active: active (running) since Fri 2026-11-27 19:40:12 EET; 2h 5min ago
       Docs: man:nginx(8)
    Process: 2839 ExecStartPre=/usr/sbin/nginx -t (code=exited, status=0/SUCCESS)
   Main PID: 2841 (nginx)
      Tasks: 3 (limit: 22950)
     Memory: 4.1M (max: 512.0M available: 507.9M peak: 6.3M)
        CPU: 52ms
     CGroup: /system.slice/nginx.service
             ├─2841 "nginx: master process /usr/sbin/nginx"
             └─2842 "nginx: worker process"

Nov 27 19:40:12 rhel9 systemd[1]: Starting The nginx HTTP and reverse proxy server...
Nov 27 19:40:12 rhel9 nginx[2839]: nginx: configuration file /etc/nginx/nginx.conf test is successful
Nov 27 19:40:12 rhel9 systemd[1]: Started The nginx HTTP and reverse proxy server.
```

| Line | What it tells you | What to look for |
| :--- | :--- | :--- |
| **`●`** (the dot) | Quick state indicator | **Green** = active · **white/`○`** = inactive · **red** = failed |
| **Name - Description** | The unit and its `Description=` | Is it the unit you meant? (`sshd` vs. `ssh`) |
| **`Loaded:`** | `loaded` + **which file** + **enabled/disabled/masked/static** + the **preset** (the distro's default policy) | The wrong file? `disabled` when it should start at boot? `masked`? |
| **`Drop-In:`** | Override files that change the unit | Someone's `override.conf` may explain "weird" behavior |
| **`Active:`** | State + sub-state + **since when** | `failed (Result: …)`? `activating (auto-restart)` = crash loop. A very recent "since" = it just restarted |
| `Docs:` | Documentation links | `man:…` → `man nginx` |
| `Process:` | Helper commands that ran (`ExecStartPre=`, `ExecReload=`) and their results | A failed `ExecStartPre` blocks the start |
| **`Main PID:`** | The main process systemd tracks | Missing → not running. `(code=exited, status=…)` → it ended |
| **`Tasks:`** | Number of processes/threads (+ the `TasksMax` limit) | Close to the limit → "Resource temporarily unavailable" |
| **`Memory:`** | Current usage from cgroups (+ `max`/`high` limits, available, peak) | Near `max` → OOM kills coming |
| `CPU:` | Total CPU time used since start | Steadily climbing fast = busy service |
| **`CGroup:`** | Every process belonging to the service | Unexpected extra processes? Leftover children? |
| **Log lines** | The last ~10 journal entries for this unit | Often the **error message you need** |

```bash
systemctl status nginx                 # the normal view (in a pager when it's long)
systemctl status nginx -l --no-pager   # full lines, no pager: for tickets, chat, scripts
systemctl status nginx -n 50           # show 50 log lines instead of 10
systemctl status nginx -n 0            # no log lines
systemctl status nginx sshd            # several units (Ubuntu: ssh)
systemctl status 2842                  # by PID: "which service does this process belong to?"
systemctl --user status notes-sync     # a user service
```

> [!tip] Finding the service behind a process
> Something is using 100% CPU or holding a port, and you don't know where it came from:
> ```bash
> top                          # note the PID
> systemctl status 4711        # shows the unit (or "session-3.scope" for a user's login session)
> ps -o unit=,user=,cmd= -p 4711
> sudo ss -tulpn | grep ':80 ' # which process listens on port 80
> ```

**Practice:**

Do these on **both** VMs.

- [ ] Run `systemctl status nginx` and label every line in your notes (file path, enablement, preset, drop-ins, since, main PID, tasks, memory, cgroup tree, log lines)
- [ ] Add a drop-in (`sudo systemctl edit nginx`, e.g. `MemoryMax=512M`) and find the `Drop-In:` line and the `max:` in `Memory:`
- [ ] Use `systemctl status nginx -l --no-pager -n 30`, then `systemctl status <PID of an nginx worker>`

---

## 2. Unit States Explained

systemd describes each unit with three states:

### 2.1 Load state: is the unit definition OK?

| `Loaded:` | Meaning |
| :--- | :--- |
| **`loaded`** | The unit file was found and parsed |
| **`not-found`** | No such unit: a typo, the package isn't installed, or the wrong distro name (`httpd` vs. `apache2`) |
| **`masked`** | Blocked via a `/dev/null` link (see [[Starting / Stopping Services]]) |
| `bad-setting` | The unit file has an invalid setting; check `systemd-analyze verify` |
| `error` | Couldn't be loaded for another reason (see the journal) |

### 2.2 Active state + sub-state: what is it doing?

| `Active:` | Meaning | Typical for |
| :--- | :--- | :--- |
| **`active (running)`** | Running with a live main process | Daemons (nginx, sshd) |
| **`active (exited)`** | Finished successfully and stays "active" (`RemainAfterExit=yes`) | `oneshot` setup units (firewall rules, some network units) |
| **`active (listening)`** | Listening, waiting for connections | `.socket` units |
| **`active (waiting)`** | Waiting for the next trigger | `.timer` units |
| `active (mounted)` | Mounted | `.mount` units |
| **`inactive (dead)`** | Not running (stopped, never started, or finished) | Disabled services, triggered services between runs |
| **`activating (start)`** / `(start-pre)` | Starting right now | Slow starts (or hanging: check `TimeoutStartSec`) |
| **`activating (auto-restart)`** | Crashed; waiting `RestartSec=` before restarting | **Crash loop in progress** |
| `deactivating` | Stopping | A stuck stop: "A stop job is running…" |
| `reloading` | Running `ExecReload=` | |
| **`failed (Result: …)`** | Failed and gave up (see section 3) | Something to fix |

### 2.3 Enablement state (the `Loaded:` line, or `systemctl is-enabled`)

| State | Meaning |
| :--- | :--- |
| **`enabled`** | Starts at boot (symlink in a `.wants/` dir) |
| **`disabled`** | Doesn't start at boot (can be started manually) |
| **`static`** | Has no `[Install]` section: can't be enabled directly; started by other units, sockets, or timers |
| **`masked`** | Can't be started at all |
| `indirect` | Not enabled itself, but another unit (e.g. its socket or timer) is |
| `generated` | Created by a generator (e.g. from `/etc/fstab`, Quadlet) |
| `alias` | An alternative name for another unit |
| `enabled-runtime` / `masked-runtime` | Only until the next reboot (`--runtime`) |

> [!note] `preset: disabled` on RHEL, `preset: enabled` on Ubuntu
> The `preset:` part shows the distro's **default** policy for that unit. RHEL's presets mostly say `disabled` (packages don't start services until you enable them); Ubuntu's mostly say `enabled`. It's informational: the first word (`enabled`/`disabled`) is the **actual** state.

---

## 3. Decoding Failures: Results and Exit Codes

When `Active:` says `failed (Result: …)`, look at the **result** and at the `status=` on the `Main PID:` (or `Process:`) line.

### 3.1 The `Result:`

| `Result:` | Meaning | Next step |
| :--- | :--- | :--- |
| **`exit-code`** | The process exited with a non-zero code | Look at `status=N` (3.2) and the log lines |
| **`signal`** | Killed by a signal (`status=11/SEGV`, `6/ABRT`, `9/KILL`) | Crash (`coredumpctl list`), or someone killed it |
| **`core-dump`** | Crashed and dumped core | `coredumpctl info <PID>` |
| **`oom-kill`** | Killed for exceeding memory (`MemoryMax=` or the host ran out) | `journalctl -k -g oom`, check `Memory:` limits |
| **`timeout`** | Didn't start (or stop) within `TimeoutStartSec=`/`TimeoutStopSec=` | Wrong `Type=` (e.g. `notify` without notify support), slow dependency, hang |
| **`start-limit-hit`** | Crash-looped more than `StartLimitBurst` times in `StartLimitIntervalSec` | Fix the cause, then `systemctl reset-failed` |
| `resources` | systemd couldn't set things up (e.g. a PID file never appeared for `Type=forking`) | Check `PIDFile=`, `Type=` |
| `watchdog` | The watchdog heartbeat didn't arrive (`WatchdogSec=`) | App hung, or doesn't support the watchdog |
| `exec-condition` / `condition` | A `Condition…=`/`ExecCondition=` wasn't met | Not really an error: the unit was skipped on purpose |

### 3.2 Exit codes (`status=N/NAME`)

| `status=` | Root cause and fix |
| :--- | :--- |
| **`203/EXEC`** | Couldn't run `ExecStart=`: the binary is **missing**, **not executable** (`chmod +x`), a script has a **bad shebang** or Windows line endings (`#!/bin/bash^M`), the filesystem is mounted **`noexec`**, or on **RHEL, SELinux** blocks it (`ausearch -m AVC -ts recent`; see [[Creating New Services]] section 7) |
| **`200/CHDIR`** | `WorkingDirectory=` doesn't exist, or the service user can't enter it (missing `x` on a parent dir; check with `namei -l`) |
| **`217/USER`** | The `User=`/`Group=` doesn't exist (typo, or the account wasn't created; see [[Create / Delete / Update Users\|Create - Delete - Update]]) |
| **`226/NAMESPACE`** | A sandbox path (`ReadWritePaths=`, `ReadOnlyPaths=`, …) doesn't exist; prefer `StateDirectory=` etc. |
| `209/STDOUT` | Couldn't set up output (bad `StandardOutput=file:` path) |
| `214/SETSCHEDULER`, `218/CAPABILITIES`, `219/CGROUP`… | Problems applying unit settings: read the journal line |
| **`1/FAILURE`**, **`2/INVALIDARGUMENT`**, other small numbers | **Your program** started and exited with that code: a missing config or environment variable, invalid config, a port in use, `Permission denied` binding port 80/443 without `CAP_NET_BIND_SERVICE`. **The app's own messages in the log lines explain it** |
| `status=9/KILL` | `SIGKILL`: OOM killer, `TimeoutStopSec` expired, or a manual `kill -9` |
| `status=15/TERM` | `SIGTERM`: normal stop request (if unexpected: who stopped it? Check the journal) |
| `status=11/SEGV`, `6/ABRT` | Program crash (a bug, a bad library); see `coredumpctl` |

Look up any code on the system itself:
```bash
systemd-analyze exit-status            # the full table (systemd's 200+ codes, LSB, and BSD codes)
systemd-analyze exit-status 203 217 226
```

> [!example] Reading a failure end to end
> ```text
> × fail-user.service - /bin/true
>      Loaded: loaded (/run/systemd/transient/fail-user.service; transient)
>      Active: failed (Result: exit-code) since Fri 2026-11-27 20:01:03 EET; 5s ago
>     Process: 3121 ExecStart=/bin/true (code=exited, status=217/USER)
>    Main PID: 3121 (code=exited, status=217/USER)
> Nov 27 20:01:03 rhel9 (true)[3121]: fail-user.service: Failed to determine user credentials: No such process
> Nov 27 20:01:03 rhel9 (true)[3121]: fail-user.service: Failed at step USER spawning /bin/true: No such process
> ```
> `failed` → `Result: exit-code` → `status=217/USER` → the log says "Failed to determine user credentials". The user doesn't exist.

**Practice:**

- [ ] Inspect each `fail-*` unit from section 0 and match it to the tables in section 3 (`203/EXEC`, `217/USER`, `200/CHDIR`, exit `2`, `oom-kill`)
- [ ] Run `systemd-analyze exit-status 203 217 200 226`
- [ ] Create a crash-looping unit (`Restart=always`, `ExecStart=/bin/false`) and watch `activating (auto-restart)` → `failed (Result: start-limit-hit)`; read `NRestarts` along the way

---

## 4. Script-Friendly Status Commands

**Never `grep` the human-readable `systemctl status` output in scripts.** The format changes between versions. Use the machine-friendly subcommands:

### 4.1 Yes/no checks via exit codes

```bash
systemctl is-active nginx          # prints: active | inactive | failed | activating ...
systemctl is-active --quiet nginx && echo "nginx is running"     # --quiet: only the exit code (0 = active)

systemctl is-enabled nginx         # prints: enabled | disabled | static | masked | ...
systemctl is-enabled --quiet nginx && echo "starts at boot"

systemctl is-failed --quiet nginx && echo "nginx has FAILED"

# Typical script guard
if ! systemctl is-active --quiet postgresql; then
  echo "PostgreSQL is not running, aborting" >&2
  exit 1
fi
```

> [!warning] `is-enabled` exit code 0 doesn't only mean "enabled"
> `systemctl is-enabled` returns **0** for `enabled`, but also for `static`, `indirect`, `alias`, and `generated`. Non-zero means `disabled`, `masked`, or `not-found`. If you need "explicitly enabled", compare the **text**: `[ "$(systemctl is-enabled nginx)" = enabled ]`.

### 4.2 Exact values with `systemctl show`

```bash
systemctl show nginx -p MainPID --value              # 2841
systemctl show nginx -p ActiveState -p SubState      # ActiveState=active / SubState=running
systemctl show nginx --property=NRestarts,Result,ExecMainStatus
systemctl show nginx | less                          # ALL properties (hundreds)

MAIN_PID=$(systemctl show -p MainPID --value orders-api)
MEM_BYTES=$(systemctl show -p MemoryCurrent --value orders-api)
RESTARTS=$(systemctl show -p NRestarts --value orders-api)
```

Useful properties:

| Property | Shows |
| :--- | :--- |
| `ActiveState`, `SubState`, `LoadState`, `UnitFileState` | The states from section 2 |
| `Result`, `ExecMainStatus`, `ExecMainCode` | Why it ended/failed (`ExecMainCode`: 1 = exited, 2 = killed, …) |
| `MainPID` | Main process (0 = none) |
| **`NRestarts`** | How many times systemd auto-restarted it since the last manual start: a climbing number = hidden instability |
| `ActiveEnterTimestamp`, `ExecMainStartTimestamp` | When it became active / started |
| `MemoryCurrent`, `MemoryPeak` (newer systemd), `MemoryMax` | Memory now / peak / limit (bytes; `infinity` = no limit) |
| `CPUUsageNSec`, `TasksCurrent`, `TasksMax` | CPU time (nanoseconds), processes/threads |
| `FragmentPath`, `DropInPaths` | Which files define it |
| `User`, `Restart`, `Type`, `Environment` | Effective configuration |
| `CanReload`, `CanStart`, `CanStop` | What's allowed |

### 4.3 Exit codes of `systemctl status` itself

`systemctl status` follows the old LSB convention: **0** = running, **3** = not running, **4** = no such unit. In a script with `set -e`, a plain `systemctl status myapp` on a stopped service **aborts the script**. Use `is-active` for checks, or `systemctl status myapp --no-pager || true` when you only want to print it.

**Practice:**

- [ ] Write a small script that prints `OK`/`DOWN` for `nginx`, `sshd`/`ssh`, and `crond`/`cron` using `is-active --quiet`, and exits non-zero if any is down
- [ ] Compare `systemctl is-enabled` output and exit codes (`echo $?`) for an enabled, a disabled, a static (e.g. `systemd-journald`), and a masked unit
- [ ] Run `set -e; systemctl status lab-nonexistent; echo "after"` in a subshell (`bash -c '...'`) and see that it aborts; then use `is-active`
- [ ] Extract `MainPID`, `ActiveState`, `NRestarts`, `MemoryCurrent`, `FragmentPath`, and `ActiveEnterTimestamp` with `systemctl show -p ... --value`

---

## 5. The Big Picture: System-Wide Status

```bash
systemctl status                       # overview: hostname, "State: running" or "State: degraded", the cgroup tree
systemctl is-system-running            # running | degraded | starting | maintenance | stopping
systemctl --failed                     # all failed units (services, mounts, sockets, timers)
systemctl list-units --type=service --state=running      # what's running now
systemctl list-units --type=service --all                # including inactive ones
systemctl list-units --state=failed,activating
systemctl list-unit-files --type=service --state=enabled # what starts at boot
systemctl list-sockets                 # listening sockets and the services they activate
systemctl list-timers --all            # timers with LAST and NEXT run times (the modern cron)
systemctl list-dependencies nginx      # what nginx needs
systemctl list-dependencies --reverse nginx   # what needs nginx
```

> [!tip] `degraded` = at least one unit has failed
> `systemctl is-system-running` printing **`degraded`** is a great one-word health check for monitoring and login messages. Follow up with `systemctl --failed`. Common harmless culprits are leftover failed one-shot units, which you clear with `reset-failed` after checking them.

### Resource views (cgroups)

```bash
systemd-cgtop                          # live CPU/memory/IO per service (like top, per unit)
systemd-cgls                           # tree of all units and their processes
systemd-cgls -u nginx.service
```
These show **which service** uses the resources, which `top` doesn't tell you directly.

**Practice:**

- [ ] `systemctl reset-failed` and confirm `systemctl --failed` is empty
- [ ] `systemctl is-system-running` (running or degraded?) and `systemctl --failed`
- [ ] `systemctl list-units --type=service --state=running`; `systemctl list-unit-files --state=enabled`; compare the counts on RHEL vs. Ubuntu
- [ ] `systemctl list-sockets` and `systemctl list-timers --all`

---

## 6. "Active" Is Not "Healthy": Verify It Really Works

`active (running)` only means **the process exists**. The app might still be stuck, misconfigured, listening on the wrong port, or returning errors. After every change, verify:

```bash
systemctl is-active nginx                    # 1. process up?
sudo ss -tulpn | grep -E ':(80|443) '        # 2. listening where expected? (see [[Services Running]])
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost/   # 3. answers correctly? (200)
journalctl -u nginx -p warning --since "10 min ago"           # 4. errors since the change?
sudo tail -n 20 /var/log/nginx/error.log     # 5. the app's own logs ([[Checking Service Logs]])
```

| Service | Real check |
| :--- | :--- |
| Web server | `curl -I http://localhost` |
| SSH | `ssh -o BatchMode=yes localhost true` (or a fresh login) |
| Database | `pg_isready` (PostgreSQL) · `mysqladmin ping` |
| DNS | `dig @127.0.0.1 example.com` |
| Time sync | `chronyc tracking` / `timedatectl` |
| Firewall | `firewall-cmd --state` (RHEL) · `ufw status` (Ubuntu) |
| Remote port reachable | from another host: `nc -zv host 443` or `timeout 3 bash -c '</dev/tcp/host/443'` (see [[Redirects]]) |

On the RHCSA, the graders check **behavior** (can a client reach the web page, does the mount work after reboot), not just `systemctl status`. Test like they do.

**Practice:**

- [ ] Watch `systemd-cgtop` while running `curl` in a loop against nginx
- [ ] Break the nginx content (`chmod 000 /usr/share/nginx/html/index.html` on RHEL, or `/var/www/html/index.nginx-debian.html` on Ubuntu): `systemctl status` still says active, but `curl` shows 403. Restore it
- [ ] `sudo systemctl reset-failed` and remove any test drop-ins (`systemctl revert nginx`)

---

## 7. What You Will Run Into at Work (Real-World Traps)

1. **Truncated lines and the pager.** In narrow terminals, `systemctl status` cuts long lines (`…`) and opens `less`. Use **`-l --no-pager`** when copying output into tickets or chat.
2. **`systemctl status` exit codes in scripts.** It returns `3` for stopped and `4` for unknown units, which aborts `set -e` scripts. Use `is-active`.
3. **Socket-activated services look "dead".** `docker.socket`, `cockpit.socket` (RHEL's web console), `cups.socket`, and **`ssh.socket`** (Ubuntu 22.10+) listen first and start their `.service` on demand. Seeing the service `inactive (dead)` while the socket is `active (listening)` is **normal** for those designs. Check both: `systemctl status ssh.socket ssh.service`.
4. **Oneshot units "active (exited)".** That's success, not a problem. Many network and firewall setup units look like this.
5. **"Unit not found".** Usually the distro naming (`sshd`/`ssh`, `httpd`/`apache2`, `crond`/`cron`, `chronyd`/`chrony`, `mariadb`/`mysql`), or the package isn't installed. Use `systemctl list-unit-files | grep -i ssh`.
6. **Climbing `NRestarts`.** The service looks healthy whenever you look, but it's crashing and being restarted constantly. Check `systemctl show -p NRestarts` and `journalctl -u SVC | grep -i "start"`.
7. **Status is fine on one server out of fifty.** For fleets, use **Ansible** (`ansible all -m ansible.builtin.systemd_service -a "name=nginx" --check`, or `-m command -a "systemctl is-active nginx"`), `systemctl -H user@host status nginx` (over SSH), or monitoring (Prometheus node_exporter's systemd collector, Zabbix, Nagios checks). On RHEL, **Cockpit** (`sudo systemctl enable --now cockpit.socket` → `https://host:9090`) shows service status in a browser.

**Practice:**

- [ ] Find which unit your **own shell** belongs to: `systemctl status $$` (a `session-N.scope`)
- [ ] Verify sshd's port with `sudo ss -tlnp | grep ssh`. **Ubuntu 22.10+:** check `ssh.socket` vs. `ssh.service` states
- [ ] **RHEL:** enable Cockpit (`systemctl enable --now cockpit.socket`), open `https://<vm-ip>:9090` (allow it in firewalld if needed), and browse **Services**

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `preset:` shown in status | Mostly `disabled` | Mostly `enabled` |
| Unit names | `sshd`, `httpd`, `crond`, `chronyd`, `firewalld`, `mariadb` | `ssh` (+ `ssh.socket`), `apache2`, `cron`, `chrony`, `ufw`, `mysql`/`mariadb` |
| Web console | **Cockpit** (`cockpit.socket`, port 9090) included | Available (`apt install cockpit`) |
| Usual `203/EXEC` extra cause | **SELinux** labels | Rarely AppArmor |
| Userspace OOM killer | Not enabled | `systemd-oomd`, so check `oomctl` and `journalctl -u systemd-oomd` |
| systemd version (status format details) | RHEL 9: 252 · RHEL 10: 257 | 24.04: 255 (shows `peak` memory, etc.) |
| Crash reports | `coredumpctl` (`systemd-coredump`), `abrt` | `coredumpctl` (if installed), `apport` |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Reading only the `Active:` line** and skipping the log lines below it: the cause is usually there.
> 2. **Treating `active (running)` as proof that it works.** Test the port or URL.
> 3. **Ignoring `Loaded: …; disabled`**: it runs now but won't after reboot.
> 4. **Missing the `Drop-In:` line**: an override changes behavior silently.
> 5. **Parsing `systemctl status` with grep in scripts** instead of `is-active`/`show --value`.
> 6. **`set -e` scripts dying on `systemctl status`** of a stopped service.
> 7. **Expecting `is-enabled` exit code 0 to mean only "enabled"** (static units return 0 too).
> 8. **Panicking at `inactive (dead)` for socket- or timer-triggered services.**
> 9. **Not checking `NRestarts`** for services that "keep working" but crash in the background.
> 10. **Copying truncated status output** into tickets (use `-l --no-pager`).
> 11. **Using the wrong unit name** for the distro and concluding the service isn't installed.

---

## 10. Self-Check Questions

> [!question]- 1. What does the `Loaded:` line tell you?
> Whether the unit was found, which file defines it, whether it's enabled/disabled/masked/static, and the distro's preset policy.

> [!question]- 2. What's the difference between `active (running)` and `active (exited)`?
> `running`: a process is alive. `exited`: a one-shot task finished successfully and the unit stays "active" (`RemainAfterExit=yes`).

> [!question]- 3. A service shows `activating (auto-restart)`. What's happening?
> It crashed and systemd is waiting `RestartSec=` before restarting it: a crash loop in progress.

> [!question]- 4. What does `status=203/EXEC` mean, and what do you check?
> systemd couldn't execute `ExecStart=`. Check the path, execute permission, shebang/line endings, `noexec` mounts, and SELinux on RHEL.

> [!question]- 5. What does `status=217/USER` mean?
> The `User=`/`Group=` in the unit doesn't exist.

> [!question]- 6. What does `Result: start-limit-hit` mean, and how do you recover?
> The service restarted too often too quickly and systemd gave up. Fix the cause, then `systemctl reset-failed SVC` and start it.

> [!question]- 7. How do you check in a script whether a service is running?
> `systemctl is-active --quiet SVC` (exit code 0 = active).

> [!question]- 8. Why can `systemctl is-enabled` return 0 for a unit that isn't "enabled"?
> Exit code 0 also covers `static`, `indirect`, `alias`, and `generated`. Compare the printed text if you need exactly `enabled`.

> [!question]- 9. How do you get a service's main PID or restart count for a script?
> `systemctl show -p MainPID --value SVC` / `systemctl show -p NRestarts --value SVC`.

> [!question]- 10. How do you find which service a PID belongs to?
> `systemctl status PID` (or `ps -o unit= -p PID`).

> [!question]- 11. What does `systemctl is-system-running` printing `degraded` mean?
> At least one unit has failed. Check `systemctl --failed`.

> [!question]- 12. Why might `docker.service` (or Ubuntu's `ssh.service`) show `inactive (dead)` while the feature still works?
> It's socket-activated: the `.socket` unit listens and starts the service on the first connection.

> [!question]- 13. `systemctl status nginx` says `active (running)`. Is the website definitely working?
> No. Check the listening port (`ss -tlnp`), make a real request (`curl`), and read the logs.

> [!question]- 14. What does `systemctl status` return as its exit code for a stopped service, and why does it matter?
> `3` (and `4` for an unknown unit). In `set -e` scripts it aborts the script, so use `is-active` for checks.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Monitoring integration, deeper inspection, and remote status.

### A1. Monitoring with systemd data

- **Prometheus node_exporter** `--collector.systemd` exposes `node_systemd_unit_state{name="nginx.service",state="active"}` and restart counters, so you can alert on `failed` states or rising `NRestarts`.
- **Simple cron/timer health check**:
  ```bash
  #!/bin/bash
  state=$(systemctl is-system-running)
  [ "$state" = running ] || systemctl --failed --no-legend | logger -t health -p user.warning
  ```
- **`OnFailure=`** in a unit triggers another unit (e.g. a notification service) whenever it fails:
  ```ini
  [Unit]
  OnFailure=notify-failure@%n.service
  ```
  `notify-failure@.service` can send mail, call a webhook, or log to a ticket system with `%i` = the failed unit's name.

### A2. Machine-readable output

```bash
systemctl list-units --type=service --output=json | jq '.[] | select(.active=="failed") | .unit'   # systemd 250+
systemctl list-units --type=service --no-legend --plain | awk '{print $1, $3, $4}'
systemctl show nginx --property=ActiveState,SubState,MainPID --no-pager     # KEY=VALUE lines
busctl get-property org.freedesktop.systemd1 /org/freedesktop/systemd1/unit/nginx_2eservice \
       org.freedesktop.systemd1.Unit ActiveState                              # the D-Bus API underneath
```
Everything `systemctl` shows comes from **D-Bus** properties. Tools like Ansible, Cockpit, and monitoring agents read the same API.

### A3. Timestamps and uptime math

```bash
systemctl show nginx -p ActiveEnterTimestamp -p InactiveExitTimestamp -p ExecMainStartTimestamp
systemctl show nginx -p ActiveEnterTimestampMonotonic       # microseconds since boot
systemd-analyze                                             # boot time: firmware + loader + kernel + userspace
```
These are useful for "did it restart during the incident window?" questions, cross-checked with `journalctl -u nginx --since ... | grep -E 'Started|Stopped'`.

### A4. Remote and container status

- `systemctl -H admin@web01 status nginx`: runs over SSH (needs systemd on both ends).
- `systemctl -M mycontainer status`: inside a systemd-nspawn container or a machine registered with `machinectl`.
- Podman containers as services (Quadlet, see [[Creating New Services]]) show up in `systemctl --user status web`. `podman ps` and `podman healthcheck run web` give the container's own health status; containers can define `HealthCmd=` in Quadlet files.
- In Kubernetes, the equivalent questions are answered by `kubectl get pods`, `describe`, and readiness/liveness probes (see [[16 - Containerization]]).

### A5. cgroup accounting details

- `MemoryCurrent` includes the page cache used by the service's file I/O, so a service that reads large files may "use" a lot of memory that's actually reclaimable. `memory.stat` in `/sys/fs/cgroup/system.slice/nginx.service/` breaks it down (`anon` vs. `file`).
- `MemoryPeak`, `IOReadBytes`/`IOWriteBytes` (with IO accounting), `IPIngressBytes`/`IPEgressBytes` (with `IPAccounting=yes`) give per-service resource statistics without extra tools.
- If `Memory:` or `Tasks:` don't appear in `status`, accounting is disabled for that unit, or the system still uses cgroups v1 (older RHEL 7/8 and Ubuntu 20.04 setups).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Full status | `systemctl status SVC` · for tickets: `-l --no-pager` · more log lines: `-n 50` |
| Which service owns a PID | `systemctl status PID` · `ps -o unit= -p PID` |
| Running? (scripts) | `systemctl is-active --quiet SVC` |
| Starts at boot? | `systemctl is-enabled SVC` (compare the text for exactly `enabled`) |
| Failed? | `systemctl is-failed --quiet SVC` |
| Exact values | `systemctl show SVC -p MainPID --value` · `-p ActiveState -p SubState` · `-p NRestarts` |
| What a code means | `systemd-analyze exit-status 203` |
| All failed units | `systemctl --failed` · clear: `sudo systemctl reset-failed` |
| Overall health | `systemctl is-system-running` (running / degraded) · `systemctl status` |
| What's running / enabled | `systemctl list-units --type=service --state=running` · `list-unit-files --state=enabled` |
| Sockets / timers | `systemctl list-sockets` · `systemctl list-timers --all` |
| Dependencies | `systemctl list-dependencies [--reverse] SVC` |
| Resource usage per service | `systemd-cgtop` · `systemd-cgls -u SVC` |
| Really working? | `ss -tulpn` · `curl -I http://localhost` · `journalctl -u SVC -p warning` |
| Find the right unit name | `systemctl list-unit-files \| grep -i NAME` |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Creating New Services]], [[Checking Service Logs]], [[Starting / Stopping Services]]
- **Related Spine Notes:** [[Services Running]], [[12 - Booting Linux]], [[16 - Containerization]]
