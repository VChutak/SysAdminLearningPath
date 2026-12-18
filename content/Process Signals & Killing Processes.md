---
title: "Process Signals & Killing Processes"
parent: "[[07 - Process Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Process Signals & Killing Processes (kill, pkill, SIGTERM, SIGKILL, SIGHUP)"
  - "Process Signals Killing Processes"
tags: [devops, linux, signals, kill, pkill, killall, sigterm, sigkill, sighup, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Process Signals & Killing Processes (`kill`, `pkill`, `SIGTERM`, `SIGKILL`, `SIGHUP`)

**Parent:** [[07 - Process Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> A **signal** is a short message the kernel (or another process) sends to a process: *"stop"*, *"reload"*, *"pause"*, *"you lost your terminal"*. The command **`kill`** doesn't mean "destroy": it's the tool that **sends a signal**, and the default signal (**SIGTERM**) politely asks the program to shut down. The program can catch it, finish its work (flush buffers, close database transactions, remove its PID file, finish HTTP requests) and exit. **`kill -9` (SIGKILL)** can't be caught: the kernel just removes the process, with **no cleanup**. Reaching for `-9` first is the classic beginner habit that leaves stale lock files, half-written data, and dropped requests. The professional pattern: **SIGTERM → wait → SIGKILL only if needed**, and for services use **`systemctl`**, which does this escalation for you.

> [!abstract] What you will be able to do after this note
> - Name the common signals by **name and number**, and say what each does and whether it can be caught
> - Send signals with `kill`, `pkill`, `killall`, `systemctl kill`, and from `top`/`htop`
> - Escalate properly (TERM → KILL) and explain why some processes **don't die** (`D` state, zombies, PID 1, wrong target)
> - Use `SIGHUP`, `SIGUSR1`, `SIGSTOP`/`SIGCONT` for reloads, log reopening, and freezing runaways
> - Understand how **systemd, Docker, and Kubernetes** stop things, and fix the container **PID 1 signal trap**
> - Write scripts that handle signals (`trap`) and avoid dangerous `kill` patterns

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Identify CPU/memory intensive processes and kill processes**; start/stop services (`systemctl`); manage services that must reload config (`systemctl reload`) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs. Topics: System Management: `kill`, `killall`, `pkill`, signals (SIGTERM, SIGKILL, SIGHUP), `nohup`; Troubleshooting: unresponsive processes |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes. Topics: `kill`, `killall`, `pkill`, `pgrep`, `nohup`; signal names and numbers |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> Know these exactly: **`kill PID` = SIGTERM (15)**, **`kill -9` = SIGKILL**, **`kill -1` = SIGHUP**, **`Ctrl+C` = SIGINT (2)**, **`Ctrl+Z` = SIGTSTP**, **`kill -l`** lists signals, **SIGKILL and SIGSTOP can't be caught or ignored**. The RHCSA version is practical: find the offending process (`top`, `ps`, [[Listing / Finding Processes]]) and end it with `kill`; if it ignores SIGTERM, then `kill -9`.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-signals && cd ~/lab-signals

# A script that CATCHES signals, to see how they arrive
cat > catcher.sh <<'EOF'
#!/bin/bash
echo "PID $$ started"
trap 'echo "got SIGTERM: cleaning up, then exit"; sleep 1; exit 0' TERM
trap 'echo "got SIGHUP: reloading config"' HUP
trap 'echo "got SIGUSR1: reopening logs"' USR1
trap 'echo "got SIGINT (Ctrl+C), ignoring it"' INT
while true; do sleep 1; done
EOF
chmod +x catcher.sh
```
Run `./catcher.sh &` and send signals from the same shell, or from a second SSH session.

---

## 1. Essential Linux Signals Every Sysadmin Must Know

> [!model] Mental model: a signal is a knock on the door; only KILL breaks it down
> Most signals are **requests**: a process can catch `SIGTERM` or `SIGHUP`, clean up, reload, or even ignore them. `SIGKILL` and `SIGSTOP` cannot be caught: the kernel acts directly. Even KILL has to wait for a process stuck in uninterruptible sleep (`D`) to come back from the kernel, and a zombie cannot be killed at all because it already died: its parent has to collect it.

```flow
title: Stopping a process the polite way
kill PID (SIGTERM) | please exit: the program can clean up
-> still running after a few seconds?
kill -KILL PID (SIGKILL) | the kernel ends it, no cleanup
-> still there?
D state or zombie | waiting on I/O, or dead and waiting for its parent
```

`kill -l` lists all signals; `man 7 signal` documents them. These cover almost everything you'll do:

| Signal | Number | Default action | Catchable? | Typical use |
| :--- | :--- | :--- | :--- | :--- |
| **`SIGHUP`** | **1** | Terminate | Yes | Originally "terminal hung up". Daemons use it to **reload their configuration and reopen log files** without restarting (nginx, sshd, rsyslog, Prometheus). Programs in a terminal get it when the terminal closes (see [[Background / Foreground Processes]]) |
| **`SIGINT`** | **2** | Terminate | Yes | **`Ctrl+C`**: interrupt; programs run their shutdown handlers |
| **`SIGQUIT`** | **3** | Terminate + core dump | Yes | **`Ctrl+\`**. A hung **Go** program prints all goroutine stack traces on SIGQUIT; the **JVM** prints a thread dump to stdout and keeps running |
| **`SIGKILL`** | **9** | Kill immediately | **No** | The kernel removes the process: no cleanup, no flushing. **Last resort** |
| **`SIGUSR1`** / **`SIGUSR2`** | **10** / **12** *(x86/ARM Linux)* | Terminate | Yes | App-defined. nginx: `USR1` reopens log files, `USR2` starts a new master process for a live binary upgrade; `dd` prints progress on `USR1`; Postfix, others differ |
| **`SIGSEGV`** | **11** | Terminate + core dump | Yes | Invalid memory access: the program crashed (a **bug**, not something you normally send) |
| **`SIGPIPE`** | **13** | Terminate | Yes | Writing to a closed pipe/socket |
| **`SIGTERM`** | **15** | Terminate | Yes | The **polite request to exit**: the default for `kill`, `pkill`, `killall`, `systemctl stop`, `docker stop`, and Kubernetes pod shutdown |
| **`SIGCHLD`** | **17** | Ignore | Yes | A child process exited or stopped (parents use it to `wait()` for zombies; see [[Services Running]]) |
| **`SIGCONT`** | **18** | Continue | Yes | Resume a stopped process (`fg`, `bg`, `kill -CONT`) |
| **`SIGSTOP`** | **19** | Pause | **No** | Freeze a process right now (e.g. a runaway job) without killing it |
| **`SIGTSTP`** | **20** | Stop | Yes | **`Ctrl+Z`**: "terminal stop" (a program may handle it) |

> [!note] Use names, not numbers, in scripts
> The numbers above are for x86 and ARM Linux. A few differ on other architectures (e.g. SPARC, Alpha, MIPS have different `SIGUSR1`/`SIGSTOP` numbers). Names (`-TERM`, `-HUP`) are always portable. `9` and `15` are safe to memorize because they're the same everywhere.

### Catchable vs. uncatchable
- A program can install a **handler** for most signals: it decides what to do (cleanup, reload, ignore). That's what makes **SIGTERM graceful**.
- **SIGKILL (9)** and **SIGSTOP (19)** are handled by the **kernel** directly; no program can catch, block, or ignore them. So `kill -9` always **tries** to work (Section 4 explains when it can't).

### Who sends signals?
- **You**, with `kill` and friends; the **keyboard** (`Ctrl+C/Z/\`); the **kernel** (SIGSEGV on a crash, SIGPIPE, SIGCHLD, **SIGKILL from the OOM killer**, see [[Available Memory / Disk]]); **systemd** (`systemctl stop/kill/reload`); **container runtimes**; and **other programs** (`logrotate` sends SIGHUP).

**Practice:**

- [ ] `kill -l`, `kill -l 15`, `kill -l TERM`; `man 7 signal`: find which signals can't be caught
- [ ] Press `Ctrl+C`, `Ctrl+Z`, `Ctrl+\` on a running `sleep 100` in the foreground and note the messages

---

## 2. Sending Signals Safely (`kill`, `pkill`, `killall`, `systemctl kill`)

### 2.1 By PID (`kill`)
```bash
kill 18492                    # SIGTERM (15), the default: ask nicely
kill -TERM 18492              # same, explicit (also: kill -15, kill -SIGTERM)
kill -s TERM 18492            # same, POSIX form
kill -HUP 18492               # reload config
kill -USR1 18492              # app-defined action
kill -STOP 18492; kill -CONT 18492      # freeze, then resume
kill -KILL 18492              # = kill -9: forced, last resort
kill -l                       # list signals;  kill -l 15  → TERM
kill -0 18492                 # sends NOTHING: only checks the process exists and you may signal it
kill -0 18492 2>/dev/null && echo alive || echo "gone (or not yours)"
kill 18492 18493 18494        # several PIDs at once
```
- **Permissions:** you can signal **your own** processes; **root** can signal anything. `kill: (18492) - Operation not permitted` = not yours: use `sudo`. `No such process` = already gone (or the PID is wrong).
- **`kill` the shell builtin vs. `/usr/bin/kill`:** both behave the same for everyday use; the builtin also accepts **job numbers** (`kill %1`).
- **A stopped process (`T`) doesn't receive SIGTERM until it's continued.** To end a stopped job: `kill -CONT PID` after `kill -TERM PID` (or just `kill -9`).

### 2.2 The right way to escalate
```bash
kill PID                                   # 1. SIGTERM: ask
sleep 10                                   # 2. give it time (databases may need minutes!)
kill -0 PID 2>/dev/null && ps -o pid,stat,wchan:24,cmd -p PID   # 3. still there? WHY? (see Section 4)
kill -9 PID                                # 4. only if it's safe to lose its unsaved work
```
A small helper for scripts:
```bash
stop_pid() {            # usage: stop_pid PID [seconds]
  local pid=$1 wait=${2:-15}
  kill -TERM "$pid" 2>/dev/null || return 0
  for ((i=0; i<wait; i++)); do kill -0 "$pid" 2>/dev/null || return 0; sleep 1; done
  echo "PID $pid ignored SIGTERM, sending SIGKILL" >&2
  kill -KILL "$pid"
}
```

### 2.3 By name or pattern (`pkill`, `killall`)
```bash
pgrep -a nginx                         # 1. PREVIEW what would match
pkill nginx                            # 2. SIGTERM to every process whose name matches the regex 'nginx'
pkill -x nginx                         #    EXACT name only
pkill -TERM -f 'celery worker'         # match the FULL command line
pkill -HUP -x rsyslogd                 # reload by name
pkill -u compromised-user              # all processes of a user
pkill -u alice -t pts/2                # only alice's processes on one terminal
pkill -P 1140                          # children of PID 1140
pkill -o -x python3                    # only the OLDEST match (-n: newest)
killall nginx                          # (psmisc) by exact name; -w waits until they're gone; -i asks before each
killall -u alice firefox               # by name AND user
```
- **Always preview with `pgrep -a`** using the **same options** you plan to give `pkill`. `pkill -f` patterns are regexes against the whole command line and can match **your own shell, ssh session, or the script that runs pkill** (`pkill -f myapp` inside a script called `restart-myapp.sh` kills the script).
- `pkill ssh` matches `sshd` too, and so would cut off your own login! Use `-x`, a full pattern, or better, a service command.

> [!warning] `killall` means different things on different systems
> On **Linux (psmisc)**, `killall nginx` signals processes **named** `nginx`. On **Solaris and some other System V UNIX systems**, `killall` with **no arguments kills every process** and effectively halts the machine. Prefer **`pkill`** (same behavior on Linux, BSD, macOS) in scripts and habits.

### 2.4 Process groups and sessions
```bash
kill -TERM -- -18492          # NEGATIVE PID = the whole process GROUP with that PGID (e.g. a pipeline or a job)
kill -TERM -- -$(ps -o pgid= -p 18492 | tr -d ' ')     # the group that PID belongs to
kill -TERM 0                  # all processes in the CALLER's group (used in scripts: the script and its children)
pkill -s SID                  # everything in a session
kill -TERM -1                 # (!!) every process you're allowed to signal: as root this takes down the whole system. Never type this casually.
```
`--` is needed so `-18492` isn't read as an option. Killing the **group** is how you stop a pipeline like `tar … | gzip | ssh …` completely.

### 2.5 Services: use systemd, not PIDs
```bash
sudo systemctl stop nginx                  # SIGTERM to the main process, wait TimeoutStopSec, then SIGKILL to what remains (the WHOLE cgroup)
sudo systemctl reload nginx                # runs the unit's ExecReload (usually SIGHUP): config reload without dropping connections
sudo systemctl restart nginx
sudo systemctl kill nginx                  # SIGTERM to ALL processes of the service
sudo systemctl kill -s HUP nginx           # a specific signal to all processes (--kill-whom=main for only the main PID)
sudo systemctl kill -s KILL --kill-whom=all nginx    # forced
systemctl show -p MainPID --value nginx    # the PID, no pidfile needed
```
Why systemd beats `kill PID`: it knows **all** processes of the service (cgroup), applies the right signal sequence and timeout, doesn't trust stale **PID files**, and with `Restart=` may **start the service again** if you merely `kill` its main process (see [[Starting / Stopping Services]], [[Creating New Services]]).

### 2.6 From interactive tools
- **`top`**: `k`, then PID, then signal (`15` default, `9`). **`htop`**: `F9` and pick the signal; `Space` tags several processes first. See [[Listing / Finding Processes]].
- **Jobs in your shell:** `kill %1`, `kill -STOP %2` (see [[Background / Foreground Processes]]).
- **Desktop:** `xkill` (click a window to kill its client) on graphical systems.

**Practice:**

- [ ] Run `./catcher.sh &`; send `kill -HUP`, `kill -USR1`, `kill -INT`, and `kill -TERM` and read what it prints; then `./catcher.sh &` again and try `kill -9`: no cleanup message
- [ ] `sleep 600 &` then: `kill -0 $!` (check), `kill -STOP $!` (see `T` in `ps -o pid,stat,cmd -p $!`), `kill -TERM $!` (nothing: it's stopped!), `kill -CONT $!` (now it dies)
- [ ] `pkill -f` pattern test: start `python3 -c 'import time; time.sleep(999)' &` and match it with `pgrep -fa 'time.sleep'` before `pkill -f 'time.sleep'`
- [ ] Kill a **process group**: `(sleep 300 | sleep 300 | sleep 300) &`, find the PGID (`ps -o pid,pgid,cmd`), `kill -TERM -- -PGID`

---

## 3. Reload vs. Restart: SIGHUP and Friends

Many daemons re-read their configuration on **SIGHUP** without dropping connections. That's usually what `systemctl reload` does.
```bash
sudo nginx -t && sudo systemctl reload nginx      # TEST the config first, then reload (a bad config on restart = outage)
sudo sshd -t && sudo systemctl reload sshd        # your current SSH sessions survive the reload
sudo kill -HUP "$(systemctl show -p MainPID --value nginx)"    # what reload does underneath
journalctl -u nginx -n 5                          # confirm: "signal process started" / reload messages
```
| Program | SIGHUP | Other signals |
| :--- | :--- | :--- |
| nginx | Reload config, new workers | `USR1` reopen logs, `USR2` binary upgrade, `QUIT` graceful stop, `TERM` fast stop |
| Apache httpd | Restart gracefully (re-reads config) | `USR1` graceful restart, `WINCH` graceful stop |
| sshd | Re-exec itself with new config (existing sessions stay) | |
| rsyslog / journald | Reopen logs (logrotate uses this) | journald: `USR1` flush to disk, `USR2` rotate |
| PostgreSQL | Reload config files | `TERM` smart shutdown, `INT` fast, `QUIT` immediate (crash recovery next start) |
| MySQL/MariaDB | Flush logs/reload grants (varies) | Prefer `mysqladmin`/`systemctl` |
| Prometheus, many Go apps | Reload config | `SIGQUIT` dumps goroutines |
| `dd` | | `USR1` prints I/O statistics (or `status=progress`) |

Not every program reloads on SIGHUP: **some just terminate** (the default action). Check the program's documentation or the unit's `ExecReload=` (`systemctl cat nginx`) before sending SIGHUP to something unfamiliar.

---

> [!lab] Lab `signal-reload`: Reload a config without a restart
> The `configd` service rereads `/etc/configd.conf` when it gets SIGHUP. Change `level=info` to `level=debug` and make the running daemon load it without restarting it (same PID). `systemctl kill -s HUP` or `kill -HUP`.
>
> ```bash
> lab setup signal-reload
> lab shell
> lab check signal-reload
> ```
>
> - [ ] Lab `signal-reload` passed

**Practice:**

- [ ] `systemctl kill -s HUP sshd` (RHEL) / `ssh` (Ubuntu) and confirm your session survives; `journalctl -u sshd -n 5`
- [ ] Create a test unit (`/etc/systemd/system/sigtest.service`, `ExecStart=/home/USER/lab-signals/catcher.sh`, `Restart=always`); `systemctl start sigtest`; `kill $(systemctl show -p MainPID --value sigtest)` and watch it restart; then `systemctl stop sigtest` and read the journal for the TERM handler message; remove it afterward
- [ ] `nginx -t && systemctl reload nginx` (or Apache): check the reload in the journal and that existing connections survived

## 4. When a Process Won't Die

Work through the possibilities in order:

| Symptom | Cause | What to do |
| :--- | :--- | :--- |
| `Operation not permitted` | Not your process | `sudo` |
| `No such process` | Wrong PID, or it already exited | `ps -p PID`; PIDs get reused |
| Ignores SIGTERM (still running after 10–30 s) | Handler is slow, deadlocked, or **ignores** SIGTERM | Check what it's doing (`strace -p`); then `kill -9` |
| It comes back right away | **Supervisor** restarts it: systemd `Restart=`, a container runtime, cron `@reboot`, `supervisord`, a parent loop | Stop the **supervisor**: `systemctl stop UNIT`, `docker stop`, etc. |
| State **`D`** (uninterruptible sleep) | Blocked in the kernel on I/O (hung NFS, failing disk/controller); signals are handled when the I/O returns | Fix the storage (restore the NFS server, `umount -f`/`-l`, check `dmesg`); sometimes only a reboot clears it. Many NFS waits are killable on modern kernels (see [[Uptime and Load]], [[Mounts]]) |
| State **`Z`** (zombie) | Already dead; waiting for its parent to collect the exit status | **Can't be killed**: restart/kill the **parent** (`ps -o ppid= -p PID`) (see [[Services Running]]) |
| State **`T`** (stopped) | It's frozen, so it won't process SIGTERM | `kill -CONT PID` (or `-9`) |
| Container **PID 1** doesn't react to SIGTERM | PID 1 gets **no default signal actions** (Section 5) | Use an init (`--init`/`tini`), exec-form entrypoints |
| `kill -9` "did nothing" and the process shows `(defunct)` | Zombie, see above | |
| Process in another PID namespace / container | Your PID isn't its PID | Signal from the host with the **host PID**, or `podman kill`/`docker kill` |
| SELinux or capabilities blocking (rare) | `kill` denied even for root in confined contexts | `ausearch -m AVC -ts recent` |

> [!danger] Before you kill: know what it is
> Killing **`sshd`'s main process**, a **database** (use its own shutdown), **PID 1**, a **backup mid-run**, or a **kernel thread** (`[kworker]`: can't be killed anyway) can cause outages or data loss. Identify first: `ps -o pid,ppid,user,etime,unit,cmd -p PID`, `systemctl status PID` ([[Listing / Finding Processes]]). On **databases**, always use the proper stop (`systemctl stop postgresql`, `pg_ctl stop -m fast`), because `kill -9` forces crash recovery at the next start (and on bad luck, corruption).

---

> [!lab] Lab `signal-stubborn`: A process that ignores SIGTERM
> `stuck-exporter` ignores SIGTERM. Stop it the right way: TERM first, check, then KILL. Leave `stuck-exporter-v2` running: a careless `pkill -f stuck-exporter` takes both.
>
> ```bash
> lab setup signal-stubborn
> lab shell
> lab check signal-stubborn
> ```
>
> - [ ] Lab `signal-stubborn` passed

**Practice:**

- [ ] Make a zombie (see [[Services Running]] Section 9), try `kill -9` on it (no effect), then fix via the parent
- [ ] (Lab only) Hang an NFS mount (see [[Mounts]]), observe a `D`-state `ls`, try `kill -9`, then restore the server

## 5. How systemd, Docker & Kubernetes Stop Things

The sequence is the same everywhere:
1. Send **SIGTERM** to the main process (PID 1 of the container, or the service's main PID).
2. Wait a grace period.
3. If it's still running, send **SIGKILL** (to the whole cgroup/container).

| Platform | Stop command | Grace period setting | Default |
| :--- | :--- | :--- | :--- |
| systemd | `systemctl stop`, shutdown | `TimeoutStopSec=` (also `KillMode=`, `KillSignal=`, `SendSIGKILL=`, `ExecStop=`) | 90 s |
| Docker | `docker stop` (`-t N`) | `--stop-timeout`, `STOPSIGNAL` in the image | 10 s |
| Podman | `podman stop` (`-t N`) | `--stop-timeout` | 10 s |
| Kubernetes | pod deletion/rollout | `terminationGracePeriodSeconds`, `preStop` hook | 30 s |

systemd details worth knowing (see [[Creating New Services]]):
```ini
[Service]
ExecStart=/usr/local/bin/orders-api
# first signal (default)
KillSignal=SIGTERM
# then SIGKILL
TimeoutStopSec=30
# default: signal ALL processes in the cgroup (process = main only; mixed = TERM to main, KILL to all)
KillMode=control-group
Restart=on-failure
```
`systemctl stop` also kills the children that `kill PID` would leave behind.

### The container PID 1 trap
- **PID 1 has special rules:** in its PID namespace, signals for which PID 1 has **no handler** are **ignored** (that's to protect init from accidental kills). A normal program that never installed a SIGTERM handler would die on SIGTERM, but as PID 1 it **doesn't**.
- **Shell form** `CMD python3 app.py` actually runs `/bin/sh -c "python3 app.py"`: **`sh` becomes PID 1** and typically doesn't forward SIGTERM to `python3`. Result: every `docker stop` or Kubernetes rollout waits for the **entire grace period**, then SIGKILLs the app, dropping in-flight requests.
- **Fixes:**
  - **Exec form:** `CMD ["python3", "app.py"]`, or `exec python3 app.py` at the end of a shell entrypoint script so the app **replaces** the shell.
  - **A tiny init:** `docker run --init` / `podman run --init`, or `ENTRYPOINT ["/usr/bin/tini","--"]`. It forwards signals and **reaps zombies** (see [[Services Running]]).
  - Make the app **handle SIGTERM** (stop accepting connections, finish requests, exit 0). Frameworks usually have a "graceful shutdown" option.
- **Check:** `docker top CONTAINER` / `podman top CONTAINER` (is the app PID 1 or a child of `sh`?), and time `docker stop` (≈10 s means SIGKILL was needed).
- See [[16 - Containerization]], [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]].

**Practice:**

- [ ] Set `TimeoutStopSec=5` and a script that ignores SIGTERM (`trap '' TERM`); watch `systemctl stop` take 5 s then SIGKILL (`journalctl -u sigtest`)
- [ ] Build two tiny images, one with `CMD python3 -c '…sleep…'` (shell form) and one with the exec form; time `podman stop` for each (≈10 s vs. immediate); try `podman run --init` with the shell form
- [ ] `podman top CONTAINER` / `ps -ef --forest`: see whether the app or `sh` is PID 1

---

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `kill`, `pkill`, `pgrep` | `procps-ng` (+ bash builtin `kill`) | `procps` |
| `killall`, `fuser`, `pstree` | `psmisc` (may need installing) | `psmisc` |
| SSH service reload | `systemctl reload sshd` | `systemctl reload ssh` |
| Web server reload | `systemctl reload httpd` / `nginx` | `systemctl reload apache2` / `nginx` |
| Config test before reload | `nginx -t`, `apachectl configtest`, `sshd -t` | same (`apache2ctl configtest`) |
| Logrotate signalling | `postrotate` scripts call `systemctl reload`/`kill -HUP` | same |
| SELinux effect | Confined services can be denied signals between domains (rare) | AppArmor `signal` rules in profiles (rare) |
| Core dumps from SIGQUIT/SIGSEGV | `systemd-coredump` → `coredumpctl` | `apport` or `systemd-coredump` |
| Container tool | Podman (`podman kill`, `--init`) | Docker or Podman |

---

## 7. What You Will Stumble Upon at Work

1. **"Just kill -9 it" culture.** You'll meet teams and runbooks that start with `-9`. Know the damage: orphaned lock/PID files (`/var/run/*.pid`, `*.lock`), half-written files, database crash recovery, leaked shared memory/semaphores (`ipcs`), temp files. Use TERM first, and document why `-9` was needed.
2. **Stale PID files and `kill $(cat pidfile)`.** If the process died, the PID may now belong to **another** program. Prefer `systemctl`, or verify (`kill -0`, `ps -p PID -o comm=`) before signaling.
3. **Config changes that "didn't apply".** The daemon needs a `reload`/SIGHUP (or restart). Verify with the service's own check (`nginx -T`, `systemctl status`) after reloading.
4. **Logs that stop after rotation.** If logrotate renames a log but the app keeps writing to the old file (no SIGHUP/USR1 sent, no `copytruncate`), the new file stays empty and the disk fills with a deleted file (see [[Inodes]], [[Available Memory / Disk]]).
5. **Kubernetes rollouts with dropped requests or slow shutdowns:** the PID 1 trap above, a missing `preStop` sleep (the load balancer still sends traffic briefly after SIGTERM), or a grace period too short for the app.
6. **`pkill` accidents.** A too-broad `pkill -f python` kills unrelated Python services; `pkill -u USER` kills the user's SSH session you're typing in. Preview, narrow, and prefer unit-level actions.
7. **Killed by the OOM killer = SIGKILL** from the kernel (`journalctl -k | grep -i 'killed process'`); the service sees no graceful shutdown (see [[Available Memory / Disk]]).
8. **Zombie floods** after a parent bug: restarting the parent clears them.
9. **Graceful shutdown in your own code/scripts:** handle SIGTERM and SIGINT (`trap` in bash, signal handlers in Python/Go/Node/Java shutdown hooks) so deploys don't corrupt state.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `kill -9 $(ps aux \| grep x \| awk '{print $2}')` | `systemctl stop UNIT`; else `pkill -x name` after `pgrep -a` | Safer, escalation built in |
| `kill -9` as the first step | `kill -TERM` → wait → `kill -KILL` | Graceful shutdown |
| PID files and `/etc/init.d/x stop` | systemd tracks the cgroup | No stale PIDs; kills all children |
| `kill -HUP $(cat /var/run/x.pid)` | `systemctl reload x` (runs the right `ExecReload`) | Documented, portable |
| Numbers in scripts (`kill -15`) | Names (`kill -TERM`) | Clearer, portable |
| `killall` on unknown UNIX | `pkill` | Portability and safety |
| Shell-form Docker `CMD` | Exec form + `--init`/`tini` | Signals reach the app; zombies reaped |
| `docker kill` for routine stops | `docker stop` (TERM → KILL) | Graceful |

**Practice:**

- [ ] Start three `sleep 500 &`; preview with `pgrep -a sleep`, then `pkill -x sleep`; check with `pgrep sleep`

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Starting with `kill -9`.**
> 2. **Thinking `kill` always kills.** It sends a signal; the default is a request.
> 3. **Killing a `D`-state or zombie process** and expecting it to vanish.
> 4. **Killing the process but not the supervisor**, so it respawns.
> 5. **`pkill -f`/`killall` without previewing** with `pgrep -a`.
> 6. **Using stale PIDs** from a file or from earlier output.
> 7. **Sending SIGHUP to a program that doesn't handle it** (it terminates).
> 8. **Using `kill` instead of `systemctl`** on services (children survive; systemd may restart it).
> 9. **Forgetting `--` with negative PIDs** (`kill -TERM -- -1234`), or typing `kill -9 -1` (kills everything you can).
> 10. **Killing a database with `-9`**, or a process mid-write, without need.
> 11. **Testing `trap` handlers with `kill -9`**: SIGKILL can't be trapped, so the cleanup code never runs.
> 12. **Assuming `Ctrl+C` always stops a program.** Programs can handle or ignore SIGINT; try `Ctrl+\` or `kill` from another terminal.

---

## 10. Self-Check Questions

> [!question]- 1. What does `kill PID` do by default?
> It sends SIGTERM (15), a polite request to terminate that the program can catch and handle.

> [!question]- 2. Which signals can't be caught, blocked, or ignored?
> SIGKILL (9) and SIGSTOP (19).

> [!question]- 3. What do Ctrl+C, Ctrl+Z, and Ctrl+\ send?
> SIGINT (2), SIGTSTP (20), and SIGQUIT (3).

> [!question]- 4. Why shouldn't you start with `kill -9`?
> The process gets no chance to clean up: lost data, stale lock/PID files, dropped requests, database recovery.

> [!question]- 5. What is the correct escalation order?
> SIGTERM, wait (10–30 s or the app's shutdown time), then SIGKILL only if it still runs.

> [!question]- 6. What does `kill -0 PID` do?
> Sends no signal; checks whether the process exists and whether you may signal it (exit status 0 or non-zero).

> [!question]- 7. How do you reload a daemon's configuration without restarting?
> `systemctl reload UNIT`, or SIGHUP to the main PID (`kill -HUP PID`) if the program supports it. Test the config first.

> [!question]- 8. What's the difference between `pkill` and `killall`?
> Both signal by name. `pkill` matches regex patterns (and `-f`, `-u`, `-P`, …) and is portable; Linux `killall` matches exact names. On Solaris, `killall` without arguments kills everything.

> [!question]- 9. Why can't you kill a zombie or a D-state process?
> A zombie is already dead (only its parent can clear it). A D-state process is blocked in the kernel on I/O and handles signals only when the I/O returns.

> [!question]- 10. The process comes back immediately after you kill it. Why?
> Something supervises it (systemd `Restart=`, container runtime, supervisord…). Stop the supervisor or unit.

> [!question]- 11. How do you signal an entire process group?
> `kill -TERM -- -PGID` (negative PID), or `pkill -g PGID`.

> [!question]- 12. How do systemd and Docker stop a service/container?
> SIGTERM to the main process, wait (`TimeoutStopSec`, 10 s default for Docker), then SIGKILL.

> [!question]- 13. Why does `docker stop` take 10 seconds for an app started with shell-form `CMD`?
> `sh` is PID 1 and doesn't forward SIGTERM; the app never sees it, and the runtime sends SIGKILL after the timeout. Use exec form or an init (`--init`/`tini`).

> [!question]- 14. How do you reopen log files after rotation without restarting?
> Send the signal the app expects (often SIGHUP or SIGUSR1), usually via `systemctl reload` in logrotate's `postrotate`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Signal handling in scripts and programs, real-time signals, `signalfd`/`pidfd`, and kernel details.

### A1. Handling signals in bash scripts
```bash
#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT                      # EXIT runs on normal exit AND after the signal traps below
trap 'echo "interrupted"; exit 130' INT
trap 'echo "terminated"; exit 143' TERM

long_job &                             # run in the background...
child=$!
trap 'kill -TERM "$child" 2>/dev/null' TERM INT   # ...and pass signals on to the child
wait "$child"                          # 'wait' is interruptible; 'sleep 100' in the foreground is not, until it ends
```
- Exit codes: a process killed by signal N reports `128+N` (130 = SIGINT, 137 = SIGKILL, 143 = SIGTERM); `kubectl`, `docker`, and CI logs show these. **137 often means the OOM killer or a `docker stop` timeout.**
- Bash runs a trap only **between** commands: a long foreground command delays it. Run long work in the background and `wait`, as above.
- `trap '' SIGNAL` **ignores** a signal (inherited by children); `trap - SIGNAL` restores the default.

### A2. Signal handling in programs (concepts)
- Handlers run asynchronously and may only do very little safely (setting a flag, writing to a pipe). The usual design: the handler sets "shutdown requested", the main loop notices, stops accepting work, drains in-flight requests, closes resources, exits 0.
- Python: `signal.signal(signal.SIGTERM, handler)`; Node: `process.on('SIGTERM', …)`; Go: `signal.NotifyContext`; Java: shutdown hooks (run on SIGTERM/SIGINT, **not** on SIGKILL).
- Frameworks and servers (gunicorn, uwsgi, Puma, Tomcat) define their own meaning for HUP/TERM/QUIT/USR1; read their docs (gunicorn: `HUP` reload workers, `TERM` graceful stop, `INT`/`QUIT` fast stop).

### A3. Real-time signals, queuing, and delivery rules
- **Standard signals don't queue:** ten SIGHUPs sent while one is pending count as one. **Real-time signals** (`SIGRTMIN`…`SIGRTMAX`, 34–64) **queue** and carry data (`sigqueue`); systemd uses some of them (`kill -l` shows `SIGRTMIN+N`; `systemctl` and `systemd-run` use them to talk to the manager, e.g. `SIGRTMIN+3` halts and `+4` powers off from PID 1).
- Signals are delivered when a process is scheduled and not blocked; a **blocked** signal waits until unblocked (`SigBlk`, `SigIgn`, `SigCgt`, `SigPnd` in `/proc/PID/status` show masks as hex: what a process blocks, ignores, catches, has pending).

### A4. `pidfd`, `signalfd`, and PID-reuse safety
`kill(pid)` has a race: the PID may be reused between your check and your signal. The kernel offers **`pidfd_open()`/`pidfd_send_signal()`** (Linux 5.1+) to signal a stable handle, and **`signalfd`** to receive signals as readable events. systemd and modern runtimes use these internally. In shell, minimize the window: signal immediately after looking it up, or let systemd (cgroups) do the job.

### A5. Debugging with signals
- **SIGQUIT** to a **JVM** prints a thread dump (and keeps running); to **Go** it dumps goroutines and exits; to **Python** with `faulthandler.register(signal.SIGUSR1)` you can dump tracebacks on demand; to **nginx**, it's a graceful shutdown.
- `kill -ABRT PID` (SIGABRT) makes a program abort and write a **core dump** for analysis (`coredumpctl list`, `coredumpctl gdb`); useful for a hung process you must restart but want to study. `gcore PID` (from gdb) writes a core **without** killing it.
- `strace -p PID` shows signals arriving (`--- SIGTERM {si_signo=SIGTERM, …} ---`) and what the process does with them.

### A6. Signals and the kernel, sandboxes, and permission rules
- **Who may signal whom:** the sender's real or effective UID must match the target's real or saved UID (or the sender has `CAP_KILL`/is root). SIGCONT may also be sent within the same **session**.
- **PID namespaces:** inside a container you can't signal host PIDs; from the host, you can signal container processes by their host PID (or `podman kill -s SIG`).
- **`prctl(PR_SET_PDEATHSIG)`** and `systemd`'s `KillMode=`/`Delegate=` control what happens to children when a parent dies; `systemd-run --scope`/slices let you kill a whole group of related processes at once (`systemctl kill --signal=KILL myjob.scope`).
- **SELinux/AppArmor** can restrict signals between domains (`allow domain_a domain_b:process signal;`); denials show up as AVC messages.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| List signals | `kill -l` · `kill -l 15` · `man 7 signal` |
| Polite stop (default) | `kill PID` · `kill -TERM PID` · `kill -15 PID` |
| Forced stop | `kill -KILL PID` · `kill -9 PID` (**last resort**) |
| Reload / reopen logs | `kill -HUP PID` · `systemctl reload UNIT` · `kill -USR1 PID` (app-defined) |
| Freeze / resume | `kill -STOP PID` · `kill -CONT PID` |
| Does it exist? | `kill -0 PID` · `ps -p PID` |
| By name (preview first!) | `pgrep -a NAME` → `pkill -TERM -x NAME` · `pkill -f 'PATTERN'` · `pkill -u USER` |
| By name (psmisc) | `killall NAME` · `killall -w NAME` · `killall -u USER NAME` |
| Process group | `kill -TERM -- -PGID` |
| Jobs in your shell | `kill %1` · `kill -STOP %2` |
| Services | `systemctl stop/reload/restart UNIT` · `systemctl kill -s SIG UNIT` · `systemctl show -p MainPID --value UNIT` |
| In `top` / `htop` | `k` / `F9` |
| Escalate (script) | TERM → `sleep N` → `kill -0` → KILL |
| Keyboard | `Ctrl+C` SIGINT · `Ctrl+Z` SIGTSTP · `Ctrl+\` SIGQUIT |
| Exit codes | 128 + signal: `130` INT · `137` KILL (OOM or stop timeout) · `143` TERM |
| Why it won't die | state `D` (I/O) · `Z` (kill the parent) · `T` (`kill -CONT`) · supervisor restarts it · container PID 1 |
| Containers | `podman/docker stop` (TERM→KILL) · exec-form `CMD ["app"]` · `--init` / `tini` · `podman top` |
| Config test then reload | `nginx -t && systemctl reload nginx` · `sshd -t && systemctl reload sshd` |

---

## Connections
- **Parent:** [[07 - Process Management]]
- **Sibling Sub-Nodes:** [[Background / Foreground Processes]], [[Listing / Finding Processes]], [[Process Priorities & Process Forking|Process Priorities & Forking]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[16 - Containerization]], [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]]
