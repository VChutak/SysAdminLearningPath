---
title: "Background / Foreground Processes"
parent: "[[07 - Process Management]]"
status: sub-node
difficulty: easy
aliases:
  - "Background - Foreground Processes"
tags: [devops, linux, processes, jobs, foreground, background, nohup, disown, tmux, screen, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Background / Foreground Processes (`&`, `jobs`, `fg`, `bg`, `nohup`, `disown`, `tmux`)

**Parent:** [[07 - Process Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> When you type a command, it normally runs in the **foreground**: it owns your terminal, and you wait until it finishes. Your shell's **job control** lets you run commands in the **background** (`&`), pause them (`Ctrl+Z`), and move them back and forth (`bg`, `fg`). That's handy, but background jobs are still tied to your **terminal session**: if your SSH connection drops, the terminal "hangs up", a **`SIGHUP`** signal goes out, and your jobs usually die, sometimes in the middle of a 45-minute migration. This note covers the three levels of "keep it running": **shell job control** (short tasks), **detaching from the session** (`nohup`, `disown`, `setsid`, and the modern **`systemd-run`**), and **terminal multiplexers** (`tmux`, `screen`) for interactive work that must survive a disconnect.

> [!abstract] What you will be able to do after this note
> - Run, suspend, resume, and list jobs (`&`, `Ctrl+Z`, `jobs`, `bg`, `fg`, `kill %N`, `wait`)
> - Explain sessions, process groups, controlling terminals, and **why** jobs die when SSH disconnects
> - Keep a command running after logout with `nohup`, `disown`, `setsid`, or **`systemd-run`**, and know which to use
> - Work in **tmux** (sessions, windows, panes, detach/reattach) and recognize **screen**
> - Avoid the classic traps: jobs stopped on terminal input, lost output, `KillUserProcesses=yes`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Supports *identify CPU/memory intensive processes and kill processes* and *adjust process scheduling* (managing jobs you started); running long tasks safely during the exam (e.g. a big `dnf` or copy) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs. Topics: System Management: process management, job control (`bg`, `fg`, `jobs`, `nohup`, `&`), `tmux`/`screen` |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes. Topics: `&`, `bg`, `fg`, `jobs`, `kill`, `nohup`, `screen`, `tmux` (all named in the objective) |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Operations Deployment: Manage or schedule jobs for executing commands |

> [!warning] Exam tip
> LPIC-1 and Linux+ like precise questions: *"Which key suspends the foreground job?"* (`Ctrl+Z`, SIGTSTP), *"which command resumes it in the background?"* (`bg`), *"which file does `nohup` write to?"* (`nohup.out`), *"how do you refer to job 2?"* (`%2`). Know them exactly.

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y tmux            # RHEL (screen: only from EPEL on RHEL 8+)
sudo apt install -y tmux screen     # Ubuntu (tmux is usually already installed)
mkdir -p ~/lab-jobs && cd ~/lab-jobs
```
Open **two** SSH sessions to your VM: one to run things in, one to watch from (`ps`, `pstree`).

---

## 1. Interactive Shell Job Control (`&`, `Ctrl+Z`, `jobs`, `fg`, `bg`)

> [!model] Mental model: your jobs belong to the terminal, and they die with it
> Every command you start from a shell joins that terminal's **session**. When the terminal goes away (SSH drops, window closes), the kernel sends the session **SIGHUP**, and most programs exit. The ways to survive are about leaving that session: `nohup` ignores the hangup, `setsid` and `disown` detach, `tmux` keeps a terminal alive on the server, and `systemd-run` hands the job to systemd so it no longer depends on you at all.

```
  [ Foreground Process ]  ──(Ctrl + Z: sends SIGTSTP)──►  [ Stopped / Suspended Job ]
          ▲                                                          │
          │                                                          │ bg %1
    fg %1 │                                                          ▼
          └──────────────────────(Running in Background)◄────────────┘
                                        ▲
                                        │ command & (starts directly in background)
```

```bash
# 1. Start a command directly in the background (&). Redirect its output, or it prints over your prompt
rsync -avh /srv/backups/ /mnt/archive/ > /tmp/rsync.log 2>&1 &
# [1] 18492        ← job number 1 (%1), PID 18492
echo $!            # PID of the most recent background job (useful in scripts)

# 2. Suspend the current foreground program: press Ctrl+Z (sends SIGTSTP)
# [1]+  Stopped                 vim notes.txt

# 3. List jobs of THIS shell
jobs               # [1]-  Running   rsync ... &      [2]+  Stopped   vim notes.txt
jobs -l            # with PIDs
jobs -p            # only PIDs

# 4. Resume a stopped job in the BACKGROUND
bg %2              # (bg alone = the current job, marked +)

# 5. Bring a job to the FOREGROUND (it gets your keyboard again)
fg %1              # (fg alone = current job)

# 6. Stop or kill a job by job number
kill %1            # SIGTERM to job 1 (see [[Process Signals & Killing Processes]])
kill -STOP %1      # pause it without the keyboard; kill -CONT %1 to continue

# 7. In scripts: wait for background jobs
wait               # all of them
wait %1            # one job (or: wait $PID)
wait -n            # the next one that finishes (bash 4.3+)
```

| Job spec | Means |
| :--- | :--- |
| `%1`, `%2` | Job number 1, 2 |
| `%+` or `%%` | The current job (the `+` in `jobs`) |
| `%-` | The previous job (the `-`) |
| `%rsync` | The job whose command starts with `rsync` |
| `%?archive` | The job whose command contains `archive` |

Keys in the foreground: **`Ctrl+C`** sends **SIGINT** (interrupt: usually stops the program), **`Ctrl+Z`** sends **SIGTSTP** (suspend), **`Ctrl+\`** sends **SIGQUIT** (quit, may leave a core dump).

> [!note] Jobs belong to one shell
> `jobs`, `fg`, `bg`, and `%N` only know about jobs started from **this** shell. Another terminal, or a new SSH login, has its own (empty) job table. To see processes from anywhere, use `ps`/`pgrep` (see [[Listing / Finding Processes]]).

### Parallel work in scripts
```bash
for host in web01 web02 web03; do
  ssh -n "$host" 'sudo dnf -y update' > "update-$host.log" 2>&1 &   # -n: don't read stdin
done
wait                                    # continue only when all three are done
echo "All updates finished"
```
For many parallel jobs, `xargs -P 4` or GNU `parallel` limit how many run at once.

**Practice:**

- [ ] `sleep 300` in the foreground → `Ctrl+Z` → `jobs -l` → `bg` → `jobs` (Running) → `fg` → `Ctrl+C`
- [ ] Start three background sleeps (`sleep 100 &` ×3), refer to them as `%1`, `%sleep`, `%+`, `%-`; kill one with `kill %2`; `wait` for the rest

---

## 2. Why Jobs Die When You Disconnect (Sessions, Process Groups, SIGHUP)

Some background makes the rest of this note make sense:

| Concept | Meaning |
| :--- | :--- |
| **Controlling terminal** | Your login's terminal device: `/dev/pts/3` for SSH (`tty` shows it) |
| **Session** | Your login shell plus everything started from it. The shell is the **session leader** |
| **Process group** | Each **job** (a command or a pipeline like `cat x \| grep y`) is its own process group, so the shell can stop/continue the whole pipeline together |
| **Foreground group** | The one process group allowed to read from the terminal; keyboard signals (`Ctrl+C`, `Ctrl+Z`) go to it |

```bash
ps -o pid,ppid,pgid,sid,tty,stat,cmd --forest -t "$(tty)"     # see sessions (SID) and groups (PGID) of your terminal
```

**What happens when the SSH connection drops:** the terminal disappears, the kernel sends **`SIGHUP`** to the session leader (your shell), and **bash passes `SIGHUP` on to all its jobs**, running or stopped. Most programs exit on SIGHUP. Result: your background `rsync` dies.

**What happens on a clean `exit`:** it depends. Bash sends SIGHUP to jobs on exit only if the `huponexit` option is set (it's **off by default**), so plain background jobs often survive a clean `exit`, while **stopped** jobs get a warning (`There are stopped jobs.`; a second `exit` kills them). Don't rely on this: network drops are exactly when you can't control how the shell exits.

**The solution in every case:** take the process **out of the terminal session** (Section 3) or run it **inside a session that lives on the server** (tmux, Section 4).

**Practice:**

- [ ] Pause and resume a job with `kill -STOP %1` / `kill -CONT %1`; watch its state (`T` vs. `S`) in `ps -o pid,stat,cmd`
- [ ] Look at your terminal's sessions and process groups: `ps -o pid,ppid,pgid,sid,tty,stat,cmd --forest -t "$(tty)"` while a pipeline (`sleep 500 | cat &`) runs

---

## 3. Surviving SSH Disconnects (`nohup`, `disown`, `setsid`, `systemd-run`)

| Method | When | Survives disconnect | Output | Supervision |
| :--- | :--- | :--- | :--- | :--- |
| `nohup CMD &` | Before starting | Yes (ignores SIGHUP) | `nohup.out` or your redirect | None |
| `disown` | Already running | Yes (shell won't send SIGHUP) | Wherever it already writes (maybe a dead terminal!) | None |
| `setsid CMD` | Before starting | Yes (new session, no terminal) | Your redirect | None |
| **`systemd-run`** | Before starting | **Yes, fully independent of your login** | **Journal** | **Status, limits, stop/kill via systemctl** |
| **tmux / screen** | Before starting (interactive work) | Yes | On the screen, reattachable | You, interactively |

### Method A: `nohup` (decide before you start)
```bash
nohup ./migrate-db.sh </dev/null > ~/migrate-db.log 2>&1 &
# [1] 20511
```
- `nohup` makes the command **ignore SIGHUP**. If stdout is a terminal and you **don't** redirect, output goes to **`nohup.out`** in the current directory (or `~/nohup.out`), with a message `nohup: ignoring input and appending output to 'nohup.out'`.
- Always redirect **stdin from `/dev/null`**, **stdout and stderr to a log file** you choose. Otherwise the program may stop waiting for input, or write into a file you'll never find.
- The process still belongs to your user's login session (`user.slice`), so it has no restart, no limits, and no journal logging.

### Method B: `disown` (you already started it and forgot `nohup`)
```bash
./long-task.sh          # oops, it's in the foreground
# Ctrl+Z                → [1]+ Stopped
bg %1                   # continue it in the background
disown -h %1            # keep it in the job table, but DON'T send it SIGHUP when the shell gets one
# or
disown %1               # remove it from the job table entirely (jobs won't show it; it won't get SIGHUP)
disown -a               # all jobs
```
- Caveat: its output still goes to the **old terminal**. After you disconnect, writes to that terminal fail, and some programs exit on that error (`EIO`) or on `SIGPIPE`. Redirecting after the fact isn't possible in plain shell; for anything important, prefer `systemd-run` or tmux next time.

### Method C: `setsid` (a brand-new session, no terminal)
```bash
setsid ./long-task.sh </dev/null > ~/long-task.log 2>&1 &
setsid -f ./long-task.sh </dev/null > ~/long-task.log 2>&1     # -f: always fork, return immediately
```
The process gets its own session with **no controlling terminal**, so terminal hangups never reach it. It's the "daemonize this" building block; `nohup` + redirects achieve the same for most uses.

### Method D: `systemd-run` (the modern standard for one-off jobs)
Run the command as a **transient systemd unit**: it lives in `system.slice` (not your login session), logs to the **journal**, can have resource **limits**, and is managed with `systemctl`.
```bash
sudo systemd-run --unit=nightly-reindex --description="One-off Elastic reindex" \
  -p MemoryMax=4G -p CPUQuota=50% /opt/scripts/reindex.sh

systemctl status nightly-reindex          # from any session, even after you reconnect
journalctl -u nightly-reindex -f          # live output
sudo systemctl stop nightly-reindex       # stop it (and all its child processes)
```
Useful options:
```bash
sudo systemd-run --unit=job1 -r CMD                    # -r (--remain-after-exit): keep the unit visible after it finishes
sudo systemd-run --unit=job2 -p User=appuser CMD       # run as another user
sudo systemd-run --unit=job3 --working-directory=/srv/app CMD
sudo systemd-run --on-calendar='2026-11-29 02:00' --unit=late-job CMD   # schedule it (a transient timer)
sudo systemd-run --on-active=30m --unit=in30 CMD       # run in 30 minutes
systemd-run --user --unit=myjob CMD                    # as your own user (user manager; see lingering in Section 5)
sudo systemd-run --scope -p MemoryMax=1G CMD           # --scope: run in the FOREGROUND, but inside its own limited cgroup
sudo systemd-run --pty --wait CMD                      # attached to your terminal, waits, shows the exit status
```
- Without `-r`, a finished transient unit **disappears** from `systemctl status` (the logs stay in `journalctl -u UNIT`). A failed one stays listed as `failed` until `systemctl reset-failed`.
- This is also the right replacement for "`nohup` + cron" style background services, and for testing a command under the limits a real unit would have (see [[Creating New Services]]).

---

> [!lab] Lab `bg-survive`: Start a job that survives logging out
> Start `/root/practice/longjob.sh` from `lab shell` so that it keeps running after you exit that shell (`nohup ... &`, `disown`, or `setsid`). Exit the shell, then run the check from your own computer: the job must still be writing its heartbeat.
>
> ```bash
> lab setup bg-survive
> lab shell
> lab check bg-survive
> ```
>
> - [ ] Lab `bg-survive` passed

**Practice:**

- [ ] `sleep 600 &` then **kill your SSH client** (close the window, don't `exit`); reconnect and check with `pgrep -a sleep` (gone)
- [ ] Start `sleep 600` in the foreground, `Ctrl+Z`, `bg`, `disown -h %1`, disconnect hard, reconnect: still running?
- [ ] `sudo systemd-run --unit=testjob -p MemoryMax=100M sleep 120`; disconnect, reconnect, `systemctl status testjob`, `journalctl -u testjob`, `systemctl stop testjob`
- [ ] Run with and without `-r` and see whether the unit is still listed after it finishes
- [ ] Schedule `sudo systemd-run --on-active=2m --unit=later touch /tmp/later-was-here`; check `systemctl list-timers`

## 4. Terminal Multiplexers (`tmux` vs. Legacy `screen`)

For **interactive** long-running work (OS upgrades, a database restore you need to watch, an incident with several panes), work **inside tmux**: the session runs on the **server**, so if your SSH drops, everything keeps running and you reattach later, exactly where you left off.

```bash
tmux new -s upgrade          # start a named session
sudo dnf -y upgrade          # ... work ...
# Ctrl+b  d                  # detach (the session keeps running)
tmux ls                      # list sessions:  upgrade: 1 windows (created ...)
tmux attach -t upgrade       # reattach (after reconnecting via SSH)
tmux attach -d -t upgrade    # reattach and detach any other client (e.g. your old, dead connection)
tmux kill-session -t upgrade # end it
```

### Everyday keys (prefix **`Ctrl+b`**, then the key)

| Action | **tmux** (`Ctrl+b` …) | **GNU screen** (`Ctrl+a` …) |
| :--- | :--- | :--- |
| Start named session | `tmux new -s NAME` | `screen -S NAME` |
| Detach | `d` | `d` |
| List sessions | `tmux ls` | `screen -ls` |
| Reattach | `tmux attach -t NAME` (`-d` to kick other clients) | `screen -r NAME` (`screen -dr NAME` to detach a stale client first) |
| New window | `c` | `c` |
| Next / previous window | `n` / `p` | `n` / `p` |
| Window by number | `0`…`9` | `0`…`9` |
| Split pane | `%` (side by side) · `"` (top/bottom) | `S` / `\|` (regions) |
| Move between panes | arrow keys · `o` | `Tab` |
| Zoom a pane full-screen | `z` (again to unzoom) | — |
| Scroll / copy mode | `[` (arrows/PgUp, `/` search; `q` exits) | `[` or `Esc` (`Esc` exits) |
| Rename window / session | `,` / `$` | `A` |
| Close pane | `x` (or `exit` in it) | `k` |
| Help (list keys) | `?` | `?` |

> [!tip] A small `~/.tmux.conf` that helps beginners
> ```text
> set -g mouse on              # click panes, scroll with the wheel
> set -g history-limit 50000   # more scrollback
> set -g base-index 1          # windows numbered from 1
> ```
> Reload inside tmux with `Ctrl+b :` then `source-file ~/.tmux.conf`.

- **Pair debugging:** two admins can attach to the **same** tmux session and see the same screen (`tmux attach -t incident` from both). Useful in incidents and for teaching.
- **Is screen still around?** GNU screen was **deprecated in RHEL 7 and removed in RHEL 8** (available from EPEL). You'll meet it on older servers and network appliances; Ubuntu still packages it. Learn tmux first; recognize screen.
- **Nested sessions:** if you SSH from inside tmux into a server and start tmux there, the inner one needs `Ctrl+b Ctrl+b` (or a different prefix). Usually it's simpler to run tmux in only one place.

---

> [!lab] Lab `tmux-session`: A tmux session for maintenance work
> Create a tmux session named `maint` with two windows. Name the second one `logs` and run `journalctl -f` in it. Then detach (`Ctrl-b d`) and run the check: the session must still be there, with nobody attached.
>
> ```bash
> lab setup tmux-session
> lab shell
> lab check tmux-session
> ```
>
> - [ ] Lab `tmux-session` passed

**Practice:**

- [ ] `tmux new -s lab`, create a second window (`Ctrl+b c`), split panes (`%`, `"`), move between them, zoom (`z`), scroll (`[`)
- [ ] Run `top` in tmux, detach, kill your SSH client, reconnect, `tmux attach -t lab`
- [ ] Attach to the same session from two SSH logins and type in one
- [ ] (Ubuntu) Do the same basics with `screen -S lab`, `Ctrl+a d`, `screen -r lab`

## 5. What You Will Stumble Upon at Work (Real-World Traps)

1. **`KillUserProcesses=yes` kills everything at logout.** If `/etc/systemd/logind.conf` (or a drop-in) sets `KillUserProcesses=yes` (some hardened setups do; upstream and both distros default to **no**), all processes in your login **session**, including `nohup`, `disown`, and **tmux**, are killed when you log out. Workarounds: `systemd-run` as a **system** unit (Method D); or start tmux in its own scope outside the session: `systemd-run --user --scope tmux new -s work` (requires your user manager, which `loginctl enable-linger USER` keeps running after logout). Check with `loginctl show-session $XDG_SESSION_ID -p ...` / `grep -r KillUserProcesses /etc/systemd/`.
2. **Background job stops: `Stopped (tty input)`.** A background job that tries to **read from the terminal** (a password prompt, `apt`'s "Do you want to continue? [Y/n]", `ssh` reading stdin) receives **SIGTTIN** and is stopped. Fix: make it non-interactive (`-y`, `ssh -n`, `</dev/null`) or `fg` it to answer. (Writing to the terminal is allowed by default; with `stty tostop`, writes cause `Stopped (tty output)` / SIGTTOU.)
3. **Lost output.** `nohup` without redirection fills a `nohup.out` somewhere; `disown`ed jobs write into a terminal that no longer exists. Always choose a log file, or use `systemd-run` (journal).
4. **"Who started this process?"** During reviews you find a mystery `python3 server.py` running for 200 days under someone's account in `user.slice` (see [[Services Running]]). Convert such things into proper units (see [[Creating New Services]]).
5. **Package upgrades over flaky connections.** Run `dnf upgrade` / `apt full-upgrade` / `do-release-upgrade` inside **tmux**. (Ubuntu's `do-release-upgrade` even starts a backup `screen` session and an extra SSH port for this reason.) An upgrade killed halfway can leave the package database in a broken state (`dnf history`, `dpkg --configure -a` to recover).
6. **Zombies and orphans** of background jobs:
   - **Orphan:** the parent exits first; the child is re-parented to **PID 1** (or a "subreaper" such as the user's systemd manager) and keeps running. That's how `nohup … &` processes outlive your shell.
   - **Zombie** (`Z`, `<defunct>`): the child has **already exited**; it uses no CPU or memory, just a process-table slot, until the parent reads its exit status with `wait()`. You can't kill a zombie: fix or restart the **parent** (see [[Services Running]] Section 4 and [[Process Signals & Killing Processes]]).

---

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Default shell | bash | bash (`/bin/sh` is dash: no job control in scripts run with `sh`) |
| tmux | Base repos (`dnf install tmux`) | Installed on Server by default |
| GNU screen | **Removed in RHEL 8+** (EPEL) | Packaged (`apt install screen`) |
| `nohup`, `setsid` | coreutils / util-linux | coreutils / util-linux |
| `systemd-run` | systemd | systemd |
| `KillUserProcesses` default | `no` | `no` |
| Release upgrades | `leapp` (RHEL 8→9→10): run in tmux | `do-release-upgrade` (uses its own screen fallback) |
| Cockpit terminal | Cockpit web console has a terminal; `tlog` session recording | Cockpit optional |

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `nohup ./service &` as a "service" | A real systemd unit (or `systemd-run` for one-offs) | Restarts, logs, limits, starts at boot |
| `nohup` without redirection | Explicit `</dev/null >log 2>&1`, or `systemd-run` (journal) | Know where output goes |
| `screen` | `tmux` | Maintained, panes, scripting; screen removed from RHEL 8+ |
| Running upgrades directly in SSH | Upgrades inside tmux | Survive disconnects |
| `at now + 30 min` | `systemd-run --on-active=30m` (or `at`, still fine) | Journal and status |
| `cmd &` loops with no limit | `xargs -P N`, GNU `parallel`, `wait -n` | Controlled parallelism |
| `kill PID` of something you started with nohup | `systemctl stop UNIT` (if started with systemd-run) | Stops the whole cgroup |

**Practice:**

- [ ] Repeat with `nohup sleep 600 </dev/null >/dev/null 2>&1 &` (survives); find it under `user.slice` (`ps -o pid,unit,cmd -p PID`)
- [ ] `nohup sleep 30 &` without redirection: find the `nohup.out` it created

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Starting a long task in the foreground over SSH** with no tmux.
> 2. **Pressing `Ctrl+Z` and thinking the program is gone.** It's stopped, still holding memory, locks, and files (`jobs`, then `fg` or `kill %N`).
> 3. **Forgetting to redirect output** of background jobs (screen clutter, or a mystery `nohup.out`).
> 4. **Background jobs waiting for input** (`Stopped (tty input)`).
> 5. **Using `fg`/`jobs` from a different terminal** and finding nothing (job tables are per shell).
> 6. **Confusing `disown -h`** (keep in table, no SIGHUP) **with `disown`** (remove from table).
> 7. **Closing the terminal window** while tmux isn't running and expecting work to continue.
> 8. **Forgetting tmux sessions exist**, leaving dozens running for months (`tmux ls`).
> 9. **Killing a zombie with `kill -9`** instead of dealing with the parent.
> 10. **Relying on `nohup` when `KillUserProcesses=yes`** is set.

**Practice:**

- [ ] Start `read x &` (or `cat &`) and see it become `Stopped (tty input)`; `fg` it and type something

---

## 9. Self-Check Questions

> [!question]- 1. How do you start a command in the background, and how do you get its PID in a script?
> Append `&`. `$!` holds the PID of the most recent background job.

> [!question]- 2. What does `Ctrl+Z` do, and how do you continue the job in the background?
> It sends SIGTSTP and stops (suspends) the foreground job. `bg` (or `bg %N`) continues it in the background.

> [!question]- 3. What's the difference between `Ctrl+C` and `Ctrl+Z`?
> `Ctrl+C` sends SIGINT (usually ends the program). `Ctrl+Z` sends SIGTSTP (pauses it; it can be resumed).

> [!question]- 4. Why do background jobs usually die when an SSH connection drops?
> The terminal hangs up, the shell gets SIGHUP, and bash forwards SIGHUP to its jobs, which exit by default.

> [!question]- 5. Where does `nohup` send output if you don't redirect it?
> To `nohup.out` in the current directory (or `~/nohup.out` if that's not writable).

> [!question]- 6. You started a long command in the foreground and need to leave. What do you do?
> `Ctrl+Z`, `bg`, then `disown -h %1` (or `disown %1`).

> [!question]- 7. What's the difference between `disown` and `disown -h`?
> `disown` removes the job from the shell's job table. `disown -h` keeps it in the table but marks it so the shell won't send it SIGHUP.

> [!question]- 8. Why is `systemd-run` often better than `nohup`?
> The job runs as a systemd unit outside your login session: logs in the journal, `systemctl status/stop`, resource limits, unaffected by logout settings.

> [!question]- 9. A background job shows `Stopped (tty input)`. Why, and what do you do?
> It tried to read from the terminal (SIGTTIN). Bring it to the foreground with `fg` to answer, or rerun it non-interactively with `</dev/null` / `-y`.

> [!question]- 10. How do you detach from and reattach to a tmux session?
> Detach: `Ctrl+b d`. Reattach: `tmux attach -t NAME` (list with `tmux ls`).

> [!question]- 11. What happens to a child process whose parent exits first?
> It becomes an orphan and is re-parented to PID 1 (or a subreaper), and keeps running.

> [!question]- 12. Why might `nohup` and tmux processes be killed at logout on some systems?
> `KillUserProcesses=yes` in `logind.conf` kills all processes in the user's session when it ends.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Shell options, signal plumbing, scripting tmux, and detaching properly in code.

### A1. Shell options that change job behavior
- `shopt -s huponexit`: bash sends SIGHUP to all jobs when an interactive login shell exits (off by default).
- `set -m` / `set +m`: job control on/off. It's **off in scripts**, so `fg`/`bg`/`Ctrl+Z` behavior doesn't apply there, and background jobs in scripts don't get their own process groups.
- `set -b` (notify): report finished background jobs immediately instead of at the next prompt.
- `trap '' HUP` inside a script makes the script ignore SIGHUP (what nohup does from the outside); `trap 'cleanup' EXIT INT TERM` lets a script clean up when interrupted.
- Bash sends SIGHUP to jobs but `SIGCONT` too for stopped ones, so stopped jobs wake up, receive SIGHUP, and exit.

### A2. Signals behind job control
| Signal | Sent by | Default action |
| :--- | :--- | :--- |
| SIGINT (2) | `Ctrl+C` | Terminate |
| SIGQUIT (3) | `Ctrl+\` | Terminate + core dump |
| SIGTSTP (20) | `Ctrl+Z` | Stop (can be caught) |
| SIGSTOP (19) | `kill -STOP` | Stop (**can't** be caught or ignored) |
| SIGCONT (18) | `fg`, `bg`, `kill -CONT` | Continue |
| SIGTTIN / SIGTTOU (21/22) | Background read / write (with `tostop`) | Stop |
| SIGHUP (1) | Terminal hangup | Terminate (daemons often use it to reload config) |
| SIGCHLD (17) | A child exits/stops | Ignore (parents use it to `wait()`) |
See [[Process Signals & Killing Processes]] for the full list (numbers vary on some architectures; use names).

### A3. Scripting tmux
```bash
tmux new -d -s backup 'rsync -avh /data/ backup:/data/ 2>&1 | tee ~/backup.log'   # start detached, already running
tmux new-window -t backup -n logs 'journalctl -f'
tmux send-keys -t backup:0 'echo hello' Enter      # type into a pane remotely
tmux capture-pane -p -t backup:0 | tail            # read a pane's screen from outside
tmux has-session -t backup 2>/dev/null && echo running
```
Teams use this for "start a long job in a named tmux session" runbooks; tools like `tmuxinator`/`tmuxp` define layouts.

### A4. Daemonizing correctly (what nohup/setsid don't do)
A classic daemon: fork, `setsid()`, fork again (so it can't regain a terminal), `chdir /`, `umask`, close or redirect stdin/stdout/stderr, write a PID file. With systemd none of this is needed: write a normal foreground program and let a unit (`Type=simple`/`exec`/`notify`) supervise it. Programs that still double-fork need `Type=forking` + `PIDFile=` (see [[Creating New Services]]).

### A5. Remote execution without a terminal
- `ssh -n host cmd` (stdin from /dev/null), `ssh -f host cmd` (go to background after authentication), `ssh -tt` (force a terminal, e.g. for sudo prompts).
- `ssh host 'nohup cmd >log 2>&1 </dev/null &'`: the remote job survives after ssh returns **only** if all three standard streams are redirected; otherwise ssh waits for them to close.
- Better for fleets: `ssh host sudo systemd-run --unit=job …`, or Ansible's `async` + `poll` for long tasks.

### A6. Session recording and accountability
Long interactive root work in tmux is invisible to logs. On RHEL, **`tlog`** (with Cockpit's Session Recording or SSSD) records terminal sessions for review; sudo's `log_output` records sudo sessions (`sudoreplay`). `script -f session.log` records your own session to a file for documentation (see [[Authentication Logs]]).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Run in background | `CMD > log 2>&1 &` · PID: `$!` |
| Suspend / interrupt | `Ctrl+Z` (SIGTSTP) · `Ctrl+C` (SIGINT) |
| List jobs | `jobs` · `jobs -l` · `jobs -p` |
| Resume | `bg %N` (background) · `fg %N` (foreground) |
| Job specs | `%1` · `%+`/`%%` (current) · `%-` (previous) · `%name` · `%?text` |
| Kill / pause a job | `kill %N` · `kill -STOP %N` · `kill -CONT %N` |
| Wait in scripts | `wait` · `wait %N` · `wait -n` |
| Survive logout (new) | `nohup CMD </dev/null > log 2>&1 &` · `setsid -f CMD </dev/null > log 2>&1` |
| Survive logout (running) | `Ctrl+Z` → `bg` → `disown -h %N` (or `disown %N`) |
| Supervised one-off | `sudo systemd-run --unit=NAME [-p MemoryMax=…] CMD` → `systemctl status NAME` · `journalctl -u NAME -f` |
| Later / scheduled | `sudo systemd-run --on-active=30m CMD` · `--on-calendar='YYYY-MM-DD HH:MM' CMD` |
| Limited foreground | `sudo systemd-run --scope -p MemoryMax=1G CMD` |
| tmux | `tmux new -s N` · `Ctrl+b d` · `tmux ls` · `tmux attach -t N` (`-d`) · `tmux kill-session -t N` |
| tmux inside | `Ctrl+b c` window · `%` / `"` split · arrows move · `z` zoom · `[` scroll · `?` help |
| screen | `screen -S N` · `Ctrl+a d` · `screen -ls` · `screen -dr N` |
| Sessions & groups | `ps -o pid,ppid,pgid,sid,tty,stat,cmd --forest` |
| Logout killing? | `grep -r KillUserProcesses /etc/systemd/` · `loginctl enable-linger USER` |

---

## Connections
- **Parent:** [[07 - Process Management]]
- **Sibling Sub-Nodes:** [[Listing / Finding Processes]], [[Process Signals & Killing Processes]], [[Process Priorities & Process Forking|Process Priorities & Forking]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[03 - Shell and Other Basics]], [[17 - Shell Programming]]
