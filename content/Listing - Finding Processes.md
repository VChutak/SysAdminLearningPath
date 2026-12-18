---
title: "Listing / Finding Processes"
parent: "[[07 - Process Management]]"
status: sub-node
difficulty: easy
aliases:
  - "Listing - Finding Processes"
  - "Listing_-_Finding_Processes"
tags: [devops, linux, processes, ps, pgrep, top, htop, lsof, procfs, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Listing / Finding Processes (`ps`, `pgrep`, `top`, `htop`, `lsof` & `/proc`)

**Parent:** [[07 - Process Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every running program on Linux is a **process** with a unique number, the **PID**, a parent (**PPID**), an owner, a state, and resources (CPU, memory, open files). The kernel publishes all of this as files under **`/proc/<PID>/`**, and every tool in this note (`ps`, `top`, `pgrep`, `lsof`) reads from there. You'll use these tools constantly: *"Is nginx running? Which process uses all the memory? What is this strange process, where did it come from, and what files does it have open?"* Modern practice: use **`pgrep`** instead of `ps | grep` in scripts, **custom `ps -eo` columns** for precise reports, **`top`/`htop`** for live views, and **`/proc` + `lsof`** for deep inspection.

> [!abstract] What you will be able to do after this note
> - Read `ps aux` and `ps -ef` output, and build your own sorted views with `ps -eo … --sort`
> - Understand PID, PPID, user, state codes, `%CPU`, `%MEM`, `RSS`, `VSZ`, `TIME`, and `ETIME`
> - Find processes by name, user, parent, or command line with `pgrep`/`pidof`, without matching `grep` itself
> - Use `top` and `htop` interactively: sort, filter, per-CPU, threads, kill, renice
> - Inspect a process through `/proc/<PID>/` (binary, arguments, environment, limits, file descriptors) and `lsof`/`fuser`
> - Connect processes to their **systemd unit**, parent, and container

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Identify CPU/memory intensive processes and kill processes**; *adjust process scheduling*; troubleshooting services (see [[Services Running]]) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **5.5** Performance issues. Topics: System Management: `ps`, `top`, `htop`, `pgrep`, `lsof`, process states; Troubleshooting: high CPU/memory processes |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes; **103.6** Modify process execution priorities. Topics: `ps`, `top`, `pgrep`, `pkill`, `uptime`, `free`, `watch`; process states and priorities |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Essential Commands: Monitor and troubleshoot system performance and services |

> [!warning] Exam tip
> The typical RHCSA task: *"A process is using too much CPU. Find it and stop it"* (or lower its priority). Fast path: `top` → `P` (sort by CPU) → note the PID → `k` (kill) or `r` (renice). Or: `ps -eo pid,%cpu,cmd --sort=-%cpu | head` → `kill PID`. Practice both until they're automatic.

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y procps-ng psmisc lsof; sudo dnf install -y epel-release && sudo dnf install -y htop   # RHEL (htop from EPEL)
sudo apt install -y procps psmisc lsof htop                                                               # Ubuntu (usually installed)

# Create some processes to look at
sleep 1000 &                                  # a sleeping process
yes > /dev/null &                             # a CPU hog (kill it later: kill %2)
python3 -c 'import time; x=bytearray(300*1024*1024); time.sleep(1000)' &   # holds ~300 MiB
```
Clean up afterwards with `kill %1 %2 %3` (see [[Background / Foreground Processes]]).

---

## 1. Mastering `ps` (Process Snapshots)

> [!model] Mental model: every process is a directory in /proc, and the tools are views of it
> The kernel publishes each running process as `/proc/<PID>/`: its command line, environment, open files, limits and memory. `ps`, `top`, `pgrep` and `lsof` all read those directories and show them in different shapes. A snapshot (`ps`) is good for scripts and reports, a live view (`top`) for "what is busy right now", and `/proc` itself when you need one detail no tool shows.

`ps` shows a **snapshot**: what was running at the moment you ran it. It accepts two option styles:
- **BSD style** (no dash): `ps aux`
- **UNIX/POSIX style** (with dash): `ps -ef`, `ps -eo …`

Don't mix them up: `ps -aux` happens to work, but means something slightly different and prints a warning on some systems.

### The two classic overviews
```bash
ps aux          # all processes, BSD columns
# USER   PID %CPU %MEM    VSZ   RSS TTY   STAT START   TIME COMMAND
# root     1  0.0  0.1 171880 13544 ?     Ss   Nov27   0:04 /usr/lib/systemd/systemd ...
# nginx 1141  0.3  0.2  59316  9876 ?     S    09:14   0:21 nginx: worker process

ps -ef          # all processes, UNIX columns (includes PPID)
# UID    PID  PPID  C STIME TTY      TIME CMD
# root     1     0  0 Nov27 ?    00:00:04 /usr/lib/systemd/systemd ...
# nginx 1141  1140  0 09:14 ?    00:00:21 nginx: worker process
```

| Column | Meaning |
| :--- | :--- |
| `PID` / `PPID` | Process ID / parent's process ID |
| `USER` / `UID` | Owner (effective user) |
| **`%CPU`** | CPU time used **divided by the time since the process started**: a **lifetime average**, not the current usage. A process that was busy at startup and is idle now still shows a high value. For "right now", use `top` or `pidstat` |
| `%MEM` | RSS as a percentage of total RAM |
| **`RSS`** | Resident set size: physical RAM in use now (KiB), including shared libraries (see [[Available Memory / Disk]]) |
| `VSZ` | Virtual size: everything mapped, much of it never used. Rarely useful |
| `TTY` | Controlling terminal; `?` = none (daemons, services) |
| `STAT` | State codes (table below) |
| `START` / `STIME` | When it started |
| `TIME` | Total CPU time consumed |
| `COMMAND` / `CMD` | Command line; `[name]` in brackets = **kernel thread** |

### Selecting processes
```bash
ps -u nginx                 # processes of user nginx
ps -C sshd                  # by command NAME (exact)
ps -p 1140,1141             # specific PIDs
ps --ppid 1140              # children of PID 1140
ps -t pts/0                 # processes on a terminal
ps -e                       # everything (short)
```

### Custom columns and sorting (`-o`, `--sort`)
```bash
ps -eo pid,ppid,user,%cpu,%mem,rss,stat,etime,comm --sort=-%mem | head -n 15   # top memory
ps -eo pid,ppid,user,%cpu,%mem,stat,etime,args --sort=-%cpu | head -n 15       # top CPU (lifetime average!)
ps -eo pid,user,lstart,etime,cmd -p 1140      # exact start date/time and elapsed time
ps -eo pid,ni,pri,cls,cmd --sort=ni           # priorities (see [[Process Priorities & Forking]])
ps -eo pid,unit,cmd                           # which systemd unit each process belongs to
ps -eo pid,stat,wchan:32,cmd | awk '$2 ~ /^D/'   # tasks stuck in uninterruptible sleep, and where
ps -o pid= -C nginx                           # '=' after a column removes the header: just the PIDs
ps -eo pid,user,comm --no-headers | wc -l     # count processes
```
- `comm` = short name (max 15 characters); `args`/`cmd` = full command line.
- `etime` = elapsed time since start (`[[DD-]hh:]mm:ss`), `etimes` = the same in seconds (good for scripts).
- `--sort=-field` sorts descending; several keys: `--sort=-%cpu,pid`.

### Trees and threads
```bash
ps -ef --forest                  # ASCII tree in ps output
ps -ejH                          # tree with process groups and sessions
pstree -ap                       # tree with PIDs and arguments (psmisc)
pstree -ap 1140                  # tree below one PID
pstree -s -p 1141                # the ANCESTORS of a PID (who started it?)
ps -T -p 1140                    # threads (SPID column) of one process (also: ps -L)
ps -eLf | wc -l                  # total threads on the system
```

### Decoding process states (`STAT`)
| Code | Meaning | Interpretation |
| :--- | :--- | :--- |
| **`R`** | Running / runnable | On a CPU, or waiting in the run queue |
| **`S`** | Interruptible sleep | Waiting for an event (network, timer, input). Most processes, most of the time |
| **`D`** | Uninterruptible sleep | Inside the kernel waiting for I/O (disk, NFS). Counts toward load; `kill -9` usually has to wait until the I/O returns (see [[Uptime and Load]]) |
| **`Z`** | Zombie (`<defunct>`) | Already exited; waiting for its parent to collect the exit status (see [[Services Running]]) |
| **`T`** / `t` | Stopped / traced | Stopped by `Ctrl+Z` (SIGTSTP) or SIGSTOP / being debugged (`strace`, `gdb`) |
| `I` | Idle kernel thread | Ignore |
| Modifiers | `s` session leader · `+` foreground process group · `l` multi-threaded · `<` high priority · `N` low priority · `L` locked pages | e.g. `Ssl` = sleeping, session leader, multi-threaded: a typical daemon |

**Practice:**

- [ ] Compare `ps aux` and `ps -ef` side by side; find PID, PPID, owner, TTY, STAT, and command for `sshd`
- [ ] Top 10 by memory and by CPU with `ps -eo … --sort`; run the `yes` hog for a minute, then compare `ps` `%CPU` with `top` after killing and restarting it
- [ ] `ps -ef --forest`, `pstree -ap`, and `pstree -s -p $$` (your own shell's ancestors)
- [ ] Find a multi-threaded process (`STAT` contains `l`) and list its threads with `ps -T -p PID`

---

## 2. Finding Processes Cleanly (`pgrep`, `pidof`)

`ps aux | grep nginx` also matches the **`grep nginx` command itself**, so counts are off by one, and scripts that kill "all matches" can do surprising things. Use **`pgrep`**:
```bash
pgrep nginx                      # PIDs whose NAME matches the regex 'nginx'
pgrep -a nginx                   # PIDs + full command lines
pgrep -l nginx                   # PIDs + names
pgrep -c nginx                   # count
pgrep -f 'python3.*worker'       # match against the FULL command line (-f), not just the name
pgrep -fa 'python3.*worker'      # ...and show it
pgrep -x sshd                    # EXACT name only (not 'sshd-session', 'sshd-keygen')
pgrep -a -u postgres postgres    # owned by user postgres
pgrep -u alice                   # everything owned by alice
pgrep -P 1140                    # children of PID 1140
pgrep -o nginx                   # OLDEST match (usually the master process)
pgrep -n nginx                   # NEWEST match
pidof sshd                       # all PIDs of an exact program name
pidof -s nginx                   # just one
```
- By default `pgrep` matches the **process name** (`comm`, at most **15 characters**), using a **regex**: `pgrep ssh` also matches `sshd` and `ssh-agent`. Use `-x` for exact names, `^…$` anchors, or `-f` for long names and arguments.
- Exit status: `0` if something matched, `1` if nothing: `pgrep -x nginx >/dev/null || echo "nginx is not running"`.
- **`pgrep -f` can match your own script**: if a script called `restart-worker.sh` runs `pgrep -f worker`, it finds itself. Make the pattern specific, or exclude `$$`.
- For services, the systemd way is clearer than any pattern: `systemctl status nginx`, `systemctl show -p MainPID --value nginx`, `systemd-cgls -u nginx.service`.
- `pkill` takes the same options to **signal** matching processes: see [[Process Signals & Killing Processes]]. Always preview with `pgrep -a` first.

### "What is this process and who started it?"
```bash
ps -o pid,ppid,user,lstart,etime,unit,cmd -p PID   # owner, start time, systemd unit, command
pstree -s -p PID                                   # chain of parents up to PID 1
systemctl status PID                               # the unit (service, session, or container scope) it belongs to
sudo ls -l /proc/PID/exe /proc/PID/cwd             # real binary and working directory
rpm -qf "$(sudo readlink -f /proc/PID/exe)"        # RHEL: owning package
dpkg -S "$(sudo readlink -f /proc/PID/exe)"        # Ubuntu
cat /proc/PID/cgroup                               # cgroup path (container processes show a container scope)
```

**Practice:**

- [ ] Print just the PIDs of nginx/httpd with `ps -o pid= -C nginx`
- [ ] `pgrep sleep`, `pgrep -a sleep`, `pgrep -c sleep`, `pgrep -o sleep`, `pgrep -n sleep`, `pgrep -u $USER`
- [ ] Start `python3 -c 'import time; time.sleep(999)' &` and find it with `pgrep -x python3` vs. `pgrep -fa 'time.sleep'`
- [ ] Use `pgrep -x nginx >/dev/null && echo up || echo down` and `systemctl is-active nginx`; compare

---

## 3. Live Interactive Monitors (`top`, `htop`, others)

### `top`: available everywhere
```bash
top                    # live view, refreshes every 3 s
top -d 1               # every second
top -u nginx           # only one user
top -p 1140,1141       # only specific PIDs
top -b -n 1 -o %MEM | head -20     # batch mode (for scripts, tickets, cron)
```
The header shows uptime and load, task counts (running/sleeping/stopped/**zombie**), CPU breakdown (`us sy ni id wa hi si st`; see [[Uptime and Load]]), and memory (`avail Mem` is the one that matters; see [[Available Memory / Disk]]).

| Key | Action |
| :--- | :--- |
| `P` / `M` / `T` | Sort by **CPU** / **memory** / cumulative CPU time |
| `<` / `>` | Move the sort column left/right |
| `1` | Per-CPU lines (spot one core at 100%) |
| `c` | Full command lines |
| `H` | Show threads |
| `V` | Tree (forest) view |
| `u` | Filter by user |
| `o` / `O` | Add a filter, e.g. `COMMAND=java` or `%CPU>5.0` (`=` to clear) |
| `k` | Kill: enter PID, then signal (`15` default, `9` if needed) |
| `r` | Renice a PID (see [[Process Priorities & Process Forking\|Process Priorities & Forking]]) |
| `f` | Choose and order columns |
| `e` / `E` | Change memory units (processes / header) |
| `d` | Change refresh interval |
| `W` | Save your layout to `~/.config/procps/toprc` |
| `q` | Quit |

**Columns in `top`:** `PR`/`NI` (priority / nice), `VIRT`/`RES`/`SHR` (virtual / resident / shared memory), `S` (state), `%CPU` (**current**, over the last interval; can exceed 100% for multi-threaded processes using several cores; `Shift+I` toggles "Irix mode" to divide by CPU count), `TIME+` (total CPU time).

### `htop`: friendlier
- Installed by default on Ubuntu Server; on RHEL it's in **EPEL**.
- Color bars per CPU, memory, swap; mouse support; scrolling.
- `F3` search, `F4` filter, `F5` tree, `F6` sort, `F7`/`F8` nice −/+, `F9` kill (choose the signal), `F2` setup (columns, meters).
- `Space` tags processes (kill several at once), `u` filter by user, `H` hide/show user threads, `K` kernel threads.
- `s` attaches **`strace`** and `l` shows **`lsof`** for the selected process (if those tools are installed).

### Others you may meet
| Tool | Strength |
| :--- | :--- |
| `atop` | Records history (like `sar` for processes); shows processes that **already exited** between intervals |
| `btop` / `bpytop` | Modern visual dashboard |
| `glances` | Overview incl. disks, network, containers; web/API mode |
| `pidstat` (sysstat) | Per-process CPU, memory, I/O, context switches over time: `pidstat -u -r -d 1` |
| `iotop` / `iotop-c` | Processes by disk I/O |
| `systemd-cgtop` | Resource use per service/cgroup (see [[Services Running]]) |
| `watch -n 2 'ps -eo pid,%mem,cmd --sort=-%mem \| head'` | Repeat any command every 2 s |

**Practice:**

- [ ] In `top`: `P`, `M`, `1`, `c`, `H`, `V`, `u`, an `o` filter (`COMMAND=yes`), then `k` to kill the `yes` hog and `r` to renice the `sleep`
- [ ] Save a layout with `W`; run `top -b -n 1 -o %MEM | head -20` for a ticket
- [ ] In `htop`: tree view (`F5`), filter (`F4`), tag two processes with `Space` and kill them with `F9`

---

## 4. Deep Inspection via `/proc/<PID>/` & `lsof`

Every process has a directory `/proc/<PID>/` with live information. Reading other users' processes needs **root** (and some files need it even for your own).
```bash
P=$(pgrep -o nginx)

sudo ls -l /proc/$P/exe            # the real binary; '(deleted)' = it was removed or replaced since start
sudo ls -l /proc/$P/cwd            # current working directory
tr '\0' ' ' < /proc/$P/cmdline; echo          # arguments (separated by NUL bytes)
sudo tr '\0' '\n' < /proc/$P/environ          # environment at START (later changes inside the program aren't shown)
cat /proc/$P/status                # Name, State, PPid, Uid/Gid, VmRSS, VmSwap, Threads, Cpus_allowed, capabilities
cat /proc/$P/limits                # ulimits in effect (Max open files, Max processes...) (see [[Managing Permissions]])
sudo ls -l /proc/$P/fd | head      # open file descriptors (files, sockets, pipes)
sudo ls /proc/$P/fd | wc -l        # how many are open (compare with 'Max open files')
cat /proc/$P/io                    # bytes read/written
cat /proc/$P/cgroup                # systemd unit / container
sudo cat /proc/$P/stack            # kernel stack (where a D-state process is stuck)
cat /proc/$P/sched | head          # scheduler statistics
```

### `lsof` and `fuser`
```bash
sudo lsof -p 1140                   # everything PID 1140 has open
sudo lsof -u nginx                  # files open by a user
sudo lsof /var/log/nginx/access.log # who has this file open
sudo lsof +D /srv/app               # who has files open under a directory (slow on big trees)
sudo lsof -i :8080                  # who uses port 8080 (also: ss -tlnp, see [[Services Running]])
sudo lsof -iTCP -sTCP:LISTEN -nP    # all listening TCP sockets
sudo lsof +L1                       # deleted files still open (disk space trap; see [[Available Memory - Disk]])
sudo lsof -c java                   # by command name

sudo fuser -v /var/log/nginx/access.log    # processes using a file
sudo fuser -vm /mnt/data                   # processes using a mounted filesystem ("target is busy"; see [[Mounts]])
sudo fuser -v 8080/tcp                     # processes using a port
```
`lsof` columns: `FD` (descriptor number + mode: `r` read, `w` write, `u` both; `cwd`, `txt` = program binary, `mem` = mapped library), `TYPE` (`REG` file, `DIR`, `IPv4`/`IPv6`, `unix`, `FIFO`), `NAME`.

### Recovering things through `/proc`
- **A deleted binary or file that's still open:** copy it back: `sudo cp /proc/PID/exe /tmp/recovered-binary`, or `sudo cp /proc/PID/fd/N /tmp/recovered-file`. Handy for forensics and for rescuing an accidentally deleted file that a process still holds.
- **A binary shows `(deleted)` after a package update:** the process runs the **old** code; restart it (`dnf needs-restarting -s` / `needrestart` find these).

---

> [!lab] Lab `ps-inspect`: Everything about one process
> A `queue-worker` process is running. Find out about it from `ps`, `pgrep` and `/proc/<pid>/` (or `lsof -p`), and write `/root/answers/process.txt` with `pid=`, `user=` (who it runs as), `cwd=` (its working directory) and `lock=` (the full path of the `.lock` file it holds open).
>
> ```bash
> lab setup ps-inspect
> lab shell
> lab check ps-inspect
> ```
>
> - [ ] Lab `ps-inspect` passed

**Practice:**

- [ ] `sudo lsof -p PID`, `sudo lsof -i :22`, `sudo lsof -u $USER | head`, `sudo fuser -v 22/tcp`

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `ps`, `top`, `pgrep`, `pkill`, `pidof`, `watch` | `procps-ng` (installed) | `procps` (installed) |
| `pstree`, `fuser`, `killall` | `psmisc` (may be missing on minimal installs) | `psmisc` (installed) |
| `lsof` | `lsof` (may need installing) | `lsof` (installed) |
| `htop` | **EPEL** | Installed on Server |
| `atop`, `btop`, `glances` | EPEL | Main repos |
| `pidstat`, `iotop` | `sysstat`, `iotop`/`iotop-c` | `sysstat`, `iotop` |
| SSH daemon processes | `sshd` (+ `sshd-session` on newer OpenSSH) | `sshd` (+ `sshd-session` on 24.10+) |
| Web server process | `httpd` (user `apache`) | `apache2` (user `www-data`) |
| Owning package of a binary | `rpm -qf FILE` | `dpkg -S FILE` |
| Process visibility hardening | `/proc` with `hidepid=` possible | same |

---

## 6. What You Will Stumble Upon at Work

1. **"ps says 90% CPU, top says 2%."** `ps` shows the lifetime average; `top` shows now. For incidents, trust `top`, `pidstat`, or monitoring.
2. **Can't see other users' processes.** Some hardened systems mount `/proc` with `hidepid=2` (or `hidepid=invisible`): users see only their own processes. Use `sudo`.
3. **Process names are cut off at 15 characters** in `comm`/`top`/`pgrep` (`php-fpm: pool w` …). Use `pgrep -f` or `ps -o args`.
4. **Processes that change their name** (`nginx: worker process`, `postgres: checkpointer`, `sshd: alice [priv]`) rewrite their command line. Searching for the binary path fails; search for what's actually displayed.
5. **Containers.** On a container host, `ps aux` shows container processes too (containers are just processes). Find which container one belongs to: `cat /proc/PID/cgroup` (contains the container ID / `libpod-<id>.scope`), `podman ps --ns`, or `systemctl status PID`. Inside a container, `ps` shows only that container's processes (its own PID namespace).
6. **Suspicious processes.** Red flags: a binary in `/tmp`, `/dev/shm`, or `/var/tmp`; `exe` shows `(deleted)`; random names; high CPU from an unknown process (cryptominers); a "kernel thread" name **without** square brackets or with a PPID other than 2. Investigate (`/proc/PID/exe`, `cmdline`, `lsof -p`, network connections) **before** killing, and preserve evidence (see [[Authentication Logs]] Advanced A6).
7. **Too many open files.** `Too many open files` errors: compare `ls /proc/PID/fd | wc -l` with `grep 'open files' /proc/PID/limits`, then raise `LimitNOFILE=` in the unit (and check for descriptor leaks).
8. **Scripts using `ps | grep`.** Common in old monitoring scripts; replace with `pgrep -x`, `systemctl is-active`, or a real health check.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `ps aux \| grep foo \| grep -v grep` | `pgrep -a foo` · `pgrep -x foo` | No self-match; exit codes for scripts |
| `ps aux \| grep foo \| awk '{print $2}' \| xargs kill` | `pkill -x foo` (after `pgrep -a`), or `systemctl stop UNIT` | Safer and shorter |
| `%CPU` from `ps` for "current" usage | `top`, `pidstat 1`, monitoring | `ps` shows a lifetime average |
| PID files to find a service's process | `systemctl show -p MainPID --value UNIT` | systemd tracks it in the cgroup |
| `netstat -p` to map ports to processes | `ss -tlnp`, `lsof -i` | `net-tools` is deprecated |
| Only `top` | `top` + `htop`/`atop` + `pidstat` (history) | Interactive and historical views |
| Guessing a process's origin | `pstree -s`, `systemctl status PID`, `/proc/PID/cgroup`, `rpm -qf`/`dpkg -S` | Facts instead of guesses |

**Practice:**

- [ ] Show only `sshd` processes three ways: `ps -C sshd`, `pgrep -a -x sshd`, `ps aux | grep '[s]shd'` (the `[s]` trick avoids matching grep itself)
- [ ] Find which systemd unit owns three random PIDs (`systemctl status PID` or `ps -o unit= -p PID`)

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Counting the `grep` line** in `ps aux | grep` output.
> 2. **Reading `ps` `%CPU` as current usage.**
> 3. **Adding up RSS** to explain total memory use (shared memory is counted many times).
> 4. **Confusing VSZ with real memory use.**
> 5. **`pgrep ssh` matching more than you think** (`sshd`, `ssh-agent`): use `-x` or a precise regex.
> 6. **Forgetting `sudo`** for `lsof`, `/proc/PID/environ`, `exe`, `fd`: you'll see partial results without errors.
> 7. **Killing a process you haven't identified** (a database checkpointer, a backup, a kernel thread).
> 8. **Running `lsof` without options on a busy server** (huge output, slow). Narrow it with `-p`, `-u`, `-i`, or a path.
> 9. **Mixing BSD and UNIX `ps` options** (`ps -aux`), or expecting `ps aux` to show PPIDs (use `ps -ef` or `-o ppid`).
> 10. **Trusting `/proc/PID/environ`** to show variables the program set after it started.

**Practice:**

- [ ] For sshd's oldest PID: read `exe`, `cwd`, `cmdline`, `status`, `limits`, and count its `fd` entries

---

## 9. Self-Check Questions

> [!question]- 1. What's the difference between `ps aux` and `ps -ef`?
> Two option styles (BSD vs. UNIX) with different columns: `ps aux` shows %CPU, %MEM, RSS, VSZ, STAT; `ps -ef` shows PPID and a simpler layout.

> [!question]- 2. Why might `ps` show high %CPU for a process that is idle now?
> `ps` %CPU is CPU time divided by the process's lifetime, an average, not current usage.

> [!question]- 3. How do you list the 10 processes using the most memory?
> `ps -eo pid,user,%mem,rss,comm --sort=-rss | head -n 11` (or `top` and press `M`).

> [!question]- 4. Why use `pgrep` instead of `ps aux | grep`?
> It doesn't match the grep command itself, returns clean PIDs, supports exact names, users, and parents, and gives useful exit codes.

> [!question]- 5. What do `pgrep -x`, `-f`, `-a`, `-u`, and `-o` do?
> Exact name match; match the full command line; show the command line; filter by user; return the oldest match.

> [!question]- 6. What do the states R, S, D, Z, and T mean?
> Running/runnable, interruptible sleep, uninterruptible sleep (I/O), zombie, stopped/traced.

> [!question]- 7. What does `Ssl` in the STAT column mean?
> Sleeping, session leader, multi-threaded: a typical daemon.

> [!question]- 8. How do you show threads of a process?
> `ps -T -p PID` (or `ps -L`), `top` with `H`, or `htop`.

> [!question]- 9. In `top`, how do you sort by memory, show each CPU, and kill a process?
> `M`, `1`, and `k` (enter the PID and signal).

> [!question]- 10. How do you find the real binary and working directory of a process?
> `sudo ls -l /proc/PID/exe /proc/PID/cwd`.

> [!question]- 11. How do you find which process has a file or port open?
> `sudo lsof FILE` or `sudo fuser -v FILE`; for ports `sudo lsof -i :PORT`, `sudo ss -tlnp`, or `sudo fuser -v PORT/tcp`.

> [!question]- 12. How do you find which systemd service a process belongs to?
> `systemctl status PID`, `ps -o unit= -p PID`, or `cat /proc/PID/cgroup`.

> [!question]- 13. What does `(deleted)` after `/proc/PID/exe` mean?
> The binary was deleted or replaced (often by an update) since the process started; it's running old code, or it's suspicious. Restart or investigate.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Tracing what a process does, namespaces, process accounting, and `/proc` internals.

### A1. Tracing system calls and library calls
```bash
sudo strace -p PID                         # live system calls of a running process (Ctrl+C to detach)
sudo strace -f -tt -e trace=file,network -p PID     # follow threads/children, timestamps, only file + network calls
strace -c ls /etc > /dev/null              # summary: which syscalls, how many, how long
sudo strace -f -o /tmp/trace.txt systemctl restart nginx   # trace a whole command to a file
ltrace -p PID                              # library calls (less common)
```
`strace` slows the traced process noticeably: use it briefly in production. A process stuck in `read(…)` or `futex(…)` tells you what it's waiting for.

### A2. Stack traces and profiling
- `sudo gdb -p PID -batch -ex 'thread apply all bt'` (or `pstack PID` / `eu-stack -p PID`) prints user-space stacks of all threads.
- `sudo perf top -p PID`, `perf record -g -p PID` + `perf report`: where CPU time goes.
- Language tools: `jstack`/`jcmd` (Java), `py-spy dump --pid PID` (Python), `pprof` (Go).

### A3. Namespaces and containers
```bash
lsns                           # all namespaces (pid, net, mnt, uts, ipc, user, cgroup) and their processes
sudo ls -l /proc/PID/ns        # namespaces of one process
sudo nsenter -t PID -p -m ps aux   # run 'ps' inside that process's PID + mount namespace (see what the container sees)
grep NSpid /proc/PID/status    # its PID on the host and inside the container
podman top CONTAINER           # processes of a container, from the host
```

### A4. Process accounting and exec auditing
Short-lived processes (started and finished between two `top` refreshes) are invisible to snapshots. To see them:
- **BSD process accounting:** `psacct` (RHEL) / `acct` (Ubuntu): `sudo systemctl enable --now psacct`, then `lastcomm`, `sa` show every command that ran.
- **auditd** execve rules: `-a always,exit -F arch=b64 -S execve -k exec` (very verbose; see [[Authentication Logs]] Section 5).
- **BPF tools** (bcc-tools on RHEL, `bpfcc-tools` on Ubuntu): `execsnoop` prints every new process live; `opensnoop` shows file opens; `tcpconnect` shows outgoing connections.

### A5. `/proc` internals worth knowing
- `/proc/PID/stat` and `/proc/PID/statm`: the raw numbers `ps` and `top` read (fields documented in `man 5 proc`).
- `/proc/PID/maps` / `smaps`: memory mappings (libraries, heap, stack), per-mapping RSS/PSS.
- `/proc/PID/task/TID/`: one directory per thread.
- `/proc/PID/oom_score`, `oom_score_adj`: OOM killer preference (see [[Available Memory / Disk]] Advanced A4).
- `/proc/PID/attr/current` (or `ps -eZ`): the process's **SELinux** context on RHEL, e.g. `system_u:system_r:httpd_t:s0`. A service running as `unconfined_service_t` usually means it was started from an unexpected location or isn't covered by policy.
- `hidepid=` and `subset=pid` mount options for `/proc` restrict what users can see (privacy on shared hosts).

### A6. PIDs, limits, and reuse
- `cat /proc/sys/kernel/pid_max` (often 4194304 on 64-bit systems): PIDs are reused after wrapping around, so a stored PID can point to a **different** process later. That's why PID files and `kill $(cat pidfile)` are fragile, and why newer tools use **pidfd** handles internally.
- PID 1 = `systemd`; PID 2 = `kthreadd` (parent of all kernel threads, shown in `[brackets]`).

**Practice:**

- [ ] Open a file with `tail -f /var/tmp/demo.txt &`, delete the file, recover it from `/proc/PID/fd/N`
- [ ] Start two hogs (`yes > /dev/null &` and the 300 MiB python); in under a minute, identify and kill the **CPU** hog and then the **memory** hog using only `top`; repeat using only `ps` + `kill`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| All processes | `ps aux` · `ps -ef` |
| Top memory / CPU | `ps -eo pid,user,%cpu,%mem,rss,stat,etime,comm --sort=-%mem \| head` (`--sort=-%cpu`) |
| Select | `ps -u USER` · `ps -C NAME` · `ps -p PID` · `ps --ppid PID` |
| Just PIDs | `ps -o pid= -C NAME` · `pgrep -x NAME` · `pidof NAME` |
| Find by pattern | `pgrep -a NAME` · `pgrep -fa 'REGEX'` · `pgrep -u USER` · `pgrep -P PPID` · `-o`/`-n` oldest/newest |
| Trees | `ps -ef --forest` · `pstree -ap` · ancestors `pstree -s -p PID` |
| Threads | `ps -T -p PID` · `top` → `H` |
| Start time / age | `ps -o lstart,etime -p PID` |
| Live | `top` (P, M, 1, c, H, V, u, o, k, r, W) · `htop` (F3–F9) · `top -b -n 1 -o %MEM` |
| Over time | `pidstat -u -r -d 1` · `atop` |
| Process → unit | `systemctl status PID` · `ps -o unit= -p PID` · `cat /proc/PID/cgroup` |
| Binary / cwd / args | `sudo ls -l /proc/PID/{exe,cwd}` · `tr '\0' ' ' </proc/PID/cmdline` |
| Env / limits / status | `sudo tr '\0' '\n' </proc/PID/environ` · `cat /proc/PID/limits` · `cat /proc/PID/status` |
| Open files | `sudo lsof -p PID` · `sudo ls -l /proc/PID/fd` |
| Who uses file / mount / port | `sudo lsof FILE` · `sudo fuser -vm MOUNT` · `sudo lsof -i :PORT` · `sudo fuser -v PORT/tcp` |
| Owning package | `rpm -qf "$(sudo readlink -f /proc/PID/exe)"` · `dpkg -S …` |
| Deleted but open | `sudo lsof +L1` · recover `sudo cp /proc/PID/fd/N /tmp/file` |
| D-state | `ps -eo pid,stat,wchan:32,cmd \| awk '$2 ~ /^D/'` |
| Trace | `sudo strace -f -p PID` · `sudo strace -c CMD` |

---

## Connections
- **Parent:** [[07 - Process Management]]
- **Sibling Sub-Nodes:** [[Background / Foreground Processes]], [[Process Signals & Killing Processes]], [[Process Priorities & Process Forking|Process Priorities & Forking]]
- **Related Spine Notes:** [[06 - Server Review]], [[09 - Service Management (systemd)]], [[15 - Troubleshooting]]
