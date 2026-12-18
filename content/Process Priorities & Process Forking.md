---
title: "Process Priorities & Process Forking"
parent: "[[07 - Process Management]]"
status: sub-node
difficulty: hard
aliases:
  - "Process Priorities & Forking"
  - "Process Priorities & Process Forking (nice, renice, ionice, fork() & exec())"
  - "Process Priorities Forking"
tags: [devops, linux, nice, renice, ionice, scheduling, fork, exec, copy-on-write, cgroups, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Process Priorities & Process Forking (`nice`, `renice`, `ionice`, `fork()` & `exec()`)

**Parent:** [[07 - Process Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> A server rarely does one thing at a time. A nightly backup, a log compression job, or a database check running next to a busy web server can **starve** the customer-facing service of CPU and disk. Linux gives you tools to say *"this job is less important"*: **`nice`/`renice`** (CPU priority per process), **`ionice`** (disk I/O priority), and, the modern way, **cgroup weights and limits set through systemd** (`CPUWeight=`, `IOWeight=`, `TasksMax=`). The second half of this note explains **how processes are born**: **`fork()` + `exec()`**, Copy-on-Write memory, and why that matters for databases, web server workers, **fork bombs**, and **"Resource temporarily unavailable"** errors.

> [!abstract] What you will be able to do after this note
> - Explain **nice values** (`-20`…`19`), who may change them, and how to read `NI`/`PR` in `ps` and `top`
> - Start jobs with `nice`, change running ones with `renice`, and know what `nice` **can't** do
> - Use `ionice` correctly, and know when it's **ignored** (I/O scheduler!)
> - Apply **systemd/cgroup v2** controls: `Nice=`, `CPUWeight=`, `CPUQuota=`, `IOWeight=`, `TasksMax=`
> - Describe `fork()`, `exec()`, **Copy-on-Write**, threads vs. processes, and how a shell runs `ls`
> - Diagnose **fork failures** (`Cannot allocate memory`, `Resource temporarily unavailable`) and contain fork bombs

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Adjust process scheduling** (`nice`, `renice`, and `tuned` profiles, see [[07 - Process Management]]); *identify CPU/memory intensive processes and kill processes*; `systemctl set-property`-style resource limits |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **5.5** Performance issues. Topics: System Management: process priorities (`nice`, `renice`), `ionice`, `ulimit`, cgroups; Troubleshooting: resource exhaustion |
> | **LPIC-1 (v5.0)** | **103.6** Modify process execution priorities. Topics: `nice`, `renice`, `ps`, `top`, default priority |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Essential Commands: Determine application and service specific constraints |

> [!warning] Exam tip
> Know the direction: **lower nice = higher priority**. Range **−20 to +19**, default **0**. **`nice -n 10 cmd`** starts a command with niceness **+10**; **`renice -n 5 -p PID`** sets a running process; a **normal user can only increase** niceness; **only root can set negative values**. In `top`, **`r`** renices, and the `NI` column shows it. `nice` with no arguments prints the current niceness.

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y util-linux procps-ng stress-ng sysstat     # RHEL (stress-ng from EPEL)
sudo apt install -y util-linux procps stress-ng sysstat        # Ubuntu
nproc                                                          # CPU count: the experiments below pin work to ONE CPU
mkdir -p ~/lab-prio && cd ~/lab-prio
```
Use a **VM** (snapshot it before the fork-limit experiments in Section 7).

---

## 1. CPU Priorities (`nice` & `renice`)

The CPU scheduler divides processor time between runnable tasks. Each normal task has a **nice value** (`NI`), from **`-20`** (most favored) to **`+19`** (most polite), **default `0`**:
```
  -20  ◄──────────────────────────  0 (Default)  ──────────────────────────►  +19
  Highest priority                                                       Lowest priority
  (root / CAP_SYS_NICE only)                                    (any user can raise niceness)
```
- Each step is roughly a **10% change in CPU share** between competing tasks. Nice 0 vs. nice 19 on one busy CPU is about **1024 : 15** (≈ 98.5% : 1.5%).
- It matters **only when the CPU is contended**. On an idle machine, a `nice 19` job still gets 100%.
- **Scheduler name:** older kernels (RHEL 9's 5.14) use **CFS**; kernels from 6.6 on (RHEL 10, Ubuntu 24.04) use **EEVDF**. The nice value works the same way for you.
- **Inheritance:** children inherit their parent's niceness, and `exec()` keeps it. A niced shell makes everything it starts nice.

### Starting and changing priorities
```bash
nice                                    # print current niceness of this shell (0)
nice -n 19 tar -I 'zstd -T0' -cf /mnt/backups/www.tar.zst /var/www    # start a heavy job at lowest priority
nice -n 10 command                      # +10 (this is also the default if you give no -n)
sudo nice -n -5 command                 # negative = more priority: root only

ps -o pid,ni,pri,cmd -p 24190           # see it (NI is what you set)
sudo renice -n 15 -p 24190              # change a RUNNING process: absolute value 15 (not "+15 more")
sudo renice -n -5 -p "$(pidof haproxy)" # raise a critical daemon (root)
sudo renice -n 10 -u backup-svc         # every process of a user
sudo renice -n 10 -g 5000               # a whole process group (-g PGID)
renice -n 19 -p $$                      # you may make your OWN shell nicer; children inherit it
```
- **`nice -n 10`** is **relative** to the current niceness of the shell; **`renice -n 10`** sets an **absolute** value (newer `util-linux` versions also offer `--relative`; check `man renice`).
- **Threads** have their own nice value: `renice -n 10 -p TID` changes one thread; on a multi-threaded process, `renice -p PID` changes only the main thread in some tools. Check with `ps -L -o pid,tid,ni,comm -p PID`.

### Who may do what?
| Action | Normal user | root / `CAP_SYS_NICE` |
| :--- | :--- | :--- |
| Increase niceness (0 → 19) of own process | ✓ | ✓ |
| **Decrease** niceness of own process (e.g. 10 → 0) | ✗ by default | ✓ |
| Negative niceness | ✗ by default | ✓ |
| Change **other users'** processes | ✗ | ✓ |

An administrator can grant a user a floor with the **`nice`** item in `/etc/security/limits.conf` or `limits.d/` (`alice  -  nice  -5`), or per service with `LimitNICE=` (this is the `RLIMIT_NICE` resource limit; see `ulimit -e`).

### Reading it: `ps` and `top`
```bash
ps -eo pid,user,ni,cls,%cpu,comm --sort=-%cpu | head      # NI = nice value; CLS: TS = normal time-sharing, RR/FF = real-time, B = batch, IDL = idle
top                                                       # PR column = 20 + NI for normal tasks (so nice 0 → PR 20, nice 19 → PR 39); 'rt' = real-time
# In top: r = renice a PID, f = choose columns (NI, PR)
```
Don't trust the `PRI` column of `ps` (its scale differs between options); use **`NI`** for normal tasks.

### The demonstration (so you believe it)
```bash
# Pin two CPU hogs to the SAME CPU so they must share it
taskset -c 0 sha256sum /dev/zero &                    # niceness 0
taskset -c 0 nice -n 19 sha256sum /dev/zero &         # niceness 19
top -b -n 1 -p "$(pgrep -d, sha256sum)"               # ≈ 98% vs. ≈ 1.5%: that's the effect
kill %1 %2
```

> [!note] What `nice` does NOT do
> - It doesn't reduce **total** CPU use: it only decides who waits when the CPU is contended.
> - It has **no effect on disk I/O** (use `ionice`, Section 2, with the caveat there), **network**, or **memory**.
> - It doesn't stop a process from using memory or filling a disk.
> - **Across different services and sessions**, cgroups and autogroups can override it (Section 3).

**Practice:**

- [ ] `nice`, `nice -n 5 nice`, `nice -n 5 bash -c 'nice'`: see the increment and the inheritance
- [ ] Run the two-hogs demonstration (Section 1) and watch ≈ 98% vs. ≈ 1.5% in `top`; then `renice -n 0 -p` the nice one and watch it become equal; try to lower the *other* one as a normal user and read the error
- [ ] `ps -eo pid,ni,cls,comm --sort=ni | head` and `ps -eo pid,ni,cls,comm --sort=-ni | head`: who runs with unusual priorities?
- [ ] In `top`: `r`, enter a PID and a nice value; observe `NI` and `PR`
- [ ] Create `batch.service` + `batch.timer` with `Nice=19`, `IOSchedulingClass=idle`; start it and check `ps -o pid,ni,cmd`, `ionice -p PID`
- [ ] **Do not** run an unlimited fork bomb on a machine you care about

---

## 2. Disk I/O Priorities (`ionice`)

A backup job at `nice 19` can still saturate the disk and make PostgreSQL or web logging stall, because **CPU niceness doesn't affect disk I/O**. `ionice` sets the **I/O scheduling class** and priority.

```bash
ionice -p 24190                          # show a process's I/O class (e.g. "best-effort: prio 4")
nice -n 19 ionice -c 3 rsync -a /srv/data/ /mnt/backup/    # idle class: use the disk only when nobody else wants it
sudo ionice -c 2 -n 7 -p 24190           # an already-running process: best-effort, lowest level
ionice -c 2 -n 0 critical-job            # best-effort, highest level (class 2 levels 0–7; 0 = highest)
```

| Class (`-c`) | Name | Behavior |
| :--- | :--- | :--- |
| **`1`** | **Real-time** | Served first, ahead of everything. Needs root. Can starve the whole system: avoid |
| **`2`** | **Best-effort** (default) | Levels `0` (highest) to `7` (lowest). If you never set it, the level is **derived from the nice value** (about `(nice + 20) / 5`) |
| **`3`** | **Idle** | Gets disk time **only when no one else** needs it. Ideal for backups, scrubs, indexers. (A job can starve for a long time on a busy disk: that's the point) |
| `0` | None | Means "not set": behaves like best-effort |

> [!warning] `ionice` only works with some I/O schedulers
> The class and level are honored by the **BFQ** scheduler (and the old CFQ). With the schedulers most servers use by default, **`mq-deadline`** (SATA/SAS) and **`none`** (NVMe, many virtual disks), **`ionice` is largely ignored**.
> ```bash
> cat /sys/block/vda/queue/scheduler            # e.g. [mq-deadline] none bfq   (brackets = active)
> echo bfq | sudo tee /sys/block/vda/queue/scheduler      # switch at runtime (reverts at reboot; udev rule or tuned to persist)
> ```
> Also, **writes** often go through the page cache first, so `ionice` affects them less than reads. For services, **`IOWeight=`** and **`IOReadBandwidthMax=`** (Section 3) are more reliable, especially with BFQ or `io.cost`. For cloud volumes, the real limit is often the provider's IOPS/throughput cap, which no local setting can fix (see [[Uptime and Load]]).

### Other scheduling policies (briefly)
```bash
chrt -p PID                    # show the scheduling policy and priority
sudo chrt -b -p 0 PID          # SCHED_BATCH: for non-interactive CPU jobs (slightly less preemption)
sudo chrt -i -p 0 PID          # SCHED_IDLE: runs only when nothing else wants the CPU (stronger than nice 19)
sudo chrt -f -p 50 PID         # SCHED_FIFO real-time: DANGEROUS, can lock up a CPU (see Advanced)
```
`taskset -cp 0,1 PID` restricts a process to particular CPUs (**CPU affinity**); `taskset -c 2-3 cmd` starts one that way.

---

> [!lab] Lab `nice-renice`: Lower the priority of a running job
> `batch-render` (user render) is hogging a CPU. Lower its priority to nice 15 without restarting it. Then make `nightly-backup.service` always run at Nice=10, with a drop-in.
>
> ```bash
> lab setup nice-renice
> lab shell
> lab check nice-renice
> ```
>
> - [ ] Lab `nice-renice` passed

**Practice:**

- [ ] `cat /sys/block/*/queue/scheduler` on both distros; `ionice -p $$`; `ionice -c 3 -p $$` and read it back
- [ ] On a lab VM with BFQ available: switch the scheduler, run a big `dd if=/dev/zero of=/var/tmp/x bs=1M count=2000 oflag=direct` as idle class and a normal one, and compare with `iostat -xz 1`; switch back and compare

## 3. The Modern Way: systemd & cgroups v2 Resource Control

`nice` works **per process**. A web server with 50 worker processes at nice 0 competes against a single-process service at nice 0 as 50 vs. 1, if they're scheduled together. Modern systemd puts each **service in its own cgroup**, and the kernel first shares CPU **between cgroups by weight**, and only then between processes **inside** a cgroup. So a service's weight counts once, whatever its number of children, and `nice` only matters among processes of the **same** service.

| Setting (unit `[Service]` or `systemctl set-property`) | Meaning |
| :--- | :--- |
| **`CPUWeight=`** `1`–`10000` (default `100`) | Relative CPU share **when contended** (the cgroup version of nice). Also `StartupCPUWeight=` |
| **`CPUQuota=`** e.g. `50%`, `200%` | **Hard cap**: even if the CPU is idle, never more than 50% of one CPU (200% = two CPUs). Can cause throttled latency |
| **`AllowedCPUs=`** `0-3` | Pin the service to CPUs (cpuset) |
| **`Nice=`** `-20`…`19` | The nice value for the service's main process (inherited by children) |
| **`CPUSchedulingPolicy=`** `batch`/`idle` | Scheduling policy |
| **`IOWeight=`** `1`–`10000` (default `100`) | Relative disk share when contended (needs BFQ or `io.cost`) |
| **`IOReadBandwidthMax=`**, **`IOWriteBandwidthMax=`**, `IOReadIOPSMax=` | Per-device caps, e.g. `IOWriteBandwidthMax=/dev/vdb 50M` |
| **`IOSchedulingClass=`** `idle`/`best-effort`, `IOSchedulingPriority=` | The `ionice` equivalent (same scheduler caveat) |
| **`MemoryHigh=`**, **`MemoryMax=`** | Memory throttle / hard limit (see [[Available Memory / Disk]]) |
| **`TasksMax=`** | Maximum number of processes and **threads** (Section 7) |
| **`LimitNOFILE=`, `LimitNPROC=`, …** | Classic `ulimit`-style limits (Section 6) |

```bash
# Change a RUNNING service, persistently (writes a drop-in under /etc/systemd/system.control/)
sudo systemctl set-property nightly-backup.service CPUWeight=20 IOWeight=20
sudo systemctl set-property --runtime nightly-backup.service CPUQuota=50%      # until reboot only
systemctl show -p CPUWeight,IOWeight,CPUQuotaPerSecUSec,Nice nightly-backup.service

# One-off command with limits (also the right way to run a heavy admin task)
sudo systemd-run --unit=reindex -p CPUWeight=10 -p IOWeight=10 -p Nice=19 -p IOSchedulingClass=idle /opt/scripts/reindex.sh
sudo systemd-run --scope -p CPUQuota=25% -p MemoryMax=1G tar czf /backup/x.tgz /data   # foreground, limited

systemd-cgtop                                                # live CPU/memory/IO per service
cat /sys/fs/cgroup/system.slice/nginx.service/cpu.weight     # the raw cgroup file
cat /sys/fs/cgroup/system.slice/nginx.service/cpu.stat       # includes nr_throttled / throttled_usec when a quota bites
```
Make it permanent in the unit file (or a drop-in via `sudo systemctl edit UNIT`):
```ini
[Service]
Nice=15
CPUWeight=20
IOWeight=20
IOSchedulingClass=idle
```
For **scheduled** jobs, put these into the **service** that the timer starts: `nightly-backup.service` with `Nice=19` + `IOSchedulingClass=idle`, and `nightly-backup.timer` for the schedule (see [[Creating New Services]]). In plain cron, wrap the command: `nice -n 19 ionice -c 3 /usr/local/bin/backup.sh`.

### Containers and Kubernetes
Container runtimes use the same cgroup files: `podman run --cpu-shares 512` / `--cpus 1.5` / `--cpuset-cpus 0-1` / `--memory 1g` / `--pids-limit 200`. In **Kubernetes**, **requests** become CPU **weights** (share when contended), and **limits** become **`cpu.max` quotas** (hard cap, can throttle latency-sensitive apps even when the node has idle CPU: watch `nr_throttled`). See [[16 - Containerization]].

> [!note] Autogroup (desktop-style fairness)
> Many kernels also group processes by **terminal session** ("autogroup", `sysctl kernel.sched_autogroup_enabled`). Nice values between processes in **different** autogroups then compete only through the group's own weight (`/proc/PID/autogroup` shows it; `echo 5 > /proc/PID/autogroup` adjusts it). That's why `nice` sometimes appears to "do nothing" between two different SSH sessions, while it works between jobs started from the **same** shell (as in the demonstration above). On servers, prefer cgroup weights.

**Practice:**

- [ ] `sudo systemd-run --unit=hog1 -p CPUWeight=10 sha256sum /dev/zero` and `sudo systemd-run --unit=hog2 -p CPUWeight=1000 sha256sum /dev/zero` (use `-p AllowedCPUs=0` on both to force sharing); compare in `systemd-cgtop`; stop both
- [ ] `sudo systemd-run --unit=capped -p CPUQuota=20% sha256sum /dev/zero`: watch it stay near 20% while the CPU is otherwise idle; look at `cpu.stat` for throttling
- [ ] `sudo systemctl set-property --runtime SERVICE CPUWeight=50`, check with `systemctl show -p CPUWeight SERVICE`, `cat /sys/fs/cgroup/system.slice/SERVICE.service/cpu.weight`

---

## 4. How Linux Creates Processes: `fork()`, Copy-on-Write & `exec()`

Unlike Windows (`CreateProcess()`), Unix and Linux create a new program in **two separate steps**:

> [!model] Mental model: copy yourself, then become something else
> A new program never appears from nothing. A running process first makes a **copy of itself** (`fork`), and the copy then **replaces its own program** with a new one (`exec`), keeping its PID, open files and environment. The parent waits to collect the exit status. This two-step trick is why redirections work: the shell sets up files in the copy *between* the two steps.

```flow
title: What bash does to run ls
bash | parent, PID 1200
-> fork() or clone()
child, PID 1201 | a copy: same env, files, cwd; memory shared (CoW)
-> execve("/usr/bin/ls")
ls, still PID 1201 | new program, same open files and nice value
-> exit(status)
bash calls wait() | reads the status into $?; no wait() leaves a zombie
```

What a shell does when you type `ls -l | wc -l`: creates **two pipes' worth of children** with `fork()`, connects their stdin/stdout, `exec()`s `ls` and `wc` in them, waits for them, and reads the exit status (`$?`).

### See it happen
```bash
strace -f -e trace=clone,clone3,vfork,execve,wait4,exit_group bash -c 'ls /etc | wc -l' 2>&1 | head -20
bash -c 'echo "before: $$"; exec sleep 3'          # exec REPLACES the shell: same PID, no new process
bash -c 'echo "shell: $$"; sleep 3; echo done'     # sleep is a CHILD with a new PID (ps -ef --forest in another terminal)
echo $$ ; bash -c 'echo $PPID'                     # child's parent is this shell
pstree -ap $$                                      # your shell and its children
```
- **`fork()` is cheap** because of **Copy-on-Write (CoW)**: parent and child initially share the same **physical memory pages**, marked read-only. When either writes to a page, the kernel copies **that page** first. Only page tables are duplicated.
- **`exec()`** throws the shared memory away anyway (that's why `vfork()`, `posix_spawn()`, and `clone()` with flags exist: they skip the useless copy when you're about to `exec`). On Linux, `fork()` is actually implemented with **`clone()`**, and **threads** are also created by `clone()`, just sharing more (memory, files) with their parent.
- **Processes vs. threads:** separate memory (processes) vs. shared memory (threads) within one program. Both appear in `ps -L`, both use PIDs/TIDs from the same pool, and both count toward **`TasksMax`** and `nproc` limits.
- **Inherited by the child:** environment variables, open file descriptors (so stdin/stdout/redirections work), current directory, `umask`, nice value, user/group IDs, resource limits, signal dispositions. **Not inherited:** the PID, pending signals, memory locks, timers.
- **`exec` and PID 1:** `exec` is also how a container entrypoint script hands control to the real application (`exec python3 app.py`), so that the app becomes PID 1 and receives signals (see [[Process Signals & Killing Processes]]).

### Why `fork()` + CoW matters in operations
1. **Databases that fork for snapshots (Redis `BGSAVE`/AOF rewrite, PostgreSQL backends, MongoDB).** The child shares the parent's memory, so the fork is quick and starts with **no** extra RAM. But while the snapshot runs, every page the parent **modifies** gets copied, so memory use **grows during the save**, in the worst case approaching **2×** the dataset on write-heavy workloads. Plan the RAM, and watch for the OOM killer (see [[Available Memory / Disk]]).
   - **Overcommit:** with the default heuristic mode (`vm.overcommit_memory=0`) the kernel refuses only obviously impossible allocations, so a fork usually succeeds, but with `vm.overcommit_memory=2` (strict) or a dataset close to the RAM+swap size, `fork()` can fail with **`Cannot allocate memory` (ENOMEM)**, and Redis's background save fails. **Redis recommends `vm.overcommit_memory=1`** (always allow; persist it in `/etc/sysctl.d/90-redis.conf`) so the fork isn't refused, **and** enough real RAM/swap that the CoW growth doesn't trigger the OOM killer.
   - **Transparent Huge Pages** (`/sys/kernel/mm/transparent_hugepage/enabled`) make CoW copy **2 MiB** at a time instead of 4 KiB, causing latency spikes and memory bloat during forks; Redis and others recommend `madvise` or `never`.
2. **Pre-fork worker servers (nginx, Apache `prefork`, Gunicorn, PHP-FPM, PostgreSQL).** A master loads configuration, certificates, and application code once, then forks workers that **share those pages** via CoW. That's why 20 workers don't use 20× the memory (and why adding up RSS overcounts; see [[Available Memory / Disk]] Advanced A3 on PSS).
3. **Fork bombs and process limits.** A runaway loop that forks without end (`:(){ :|:& };:`) fills the process table and freezes the host. Linux limits this at several levels: `ulimit -u` / `nproc` per user, systemd **`TasksMax=`** per service, cgroup **`pids.max`**, and system-wide `kernel.pid_max`/`kernel.threads-max` (Section 6).
4. **Zombies and reaping.** A parent that doesn't `wait()` for its children leaves zombies (see [[Services Running]] Section 4). Every `fork()` should be matched by a `wait()`.

**Practice:**

- [ ] Run the `strace -f -e trace=clone,clone3,execve` command from Section 4 and find the `clone` and `execve` calls for `ls` and `wc`
- [ ] Compare `bash -c 'echo $$; exec sleep 3'` with the same without `exec`
- [ ] CoW demonstration (Python, ≈ 400 MiB):
  ```bash
  python3 - <<'EOF'
  import os, time
  big = bytearray(400*1024*1024)             # parent allocates (and zero-fills) memory
  pid = os.fork()
  if pid == 0:                                # child
      time.sleep(5)                           # (1) just shares pages
      for i in range(0, len(big), 4096): big[i] = 1   # (2) WRITES: pages get copied
      time.sleep(10); os._exit(0)
  time.sleep(30)
  EOF
  # In another terminal, every few seconds:
  #   grep -E 'Rss|Pss|Shared_Dirty|Private_Dirty' /proc/$(pgrep -n python3)/smaps_rollup     (child)
  #   free -m        → "used" jumps by ~400 MiB when the child starts writing
  ```
- [ ] Zombie reminder: `(sleep 1 & exec sleep 60) &`, find `Z` in `ps -eo pid,ppid,stat,cmd`, kill the parent

---

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `nice`, `renice`, `ionice`, `chrt`, `taskset` | coreutils / util-linux (installed) | same |
| Scheduler (default kernel) | RHEL 9: CFS (5.14) · RHEL 10: EEVDF (6.12) | 22.04: CFS (5.15) · 24.04+: EEVDF (6.8+) |
| Default I/O scheduler | `mq-deadline` (SATA/SAS), `none` (NVMe); **BFQ available** | same defaults; BFQ available |
| Tuning profiles | **`tuned`** installed and active (`tuned-adm active`; `throughput-performance`, `virtual-guest`, `latency-performance`): the RHCSA way to tune scheduling | `tuned` available (not default); `power-profiles-daemon` on desktops |
| cgroups | v2 by default (RHEL 9+) | v2 by default (22.04+) |
| Per-user process limits | `/etc/security/limits.conf`, `limits.d/` (also `systemd` `DefaultLimitNPROC`) | same (+ `UserTasksMax` in `logind.conf`) |
| Default `TasksMax` | systemd default (a percentage of `pid_max`; check `systemctl show -p DefaultTasksMax`) | same |
| Redis/DB sysctl drop-ins | `/etc/sysctl.d/*.conf` → `sudo sysctl --system` | same |
| Cockpit | Shows CPU/memory/disk graphs and services | Optional |
| SELinux | `fork`/`exec` transitions between domains (e.g. `init_t` → `httpd_t`): why a binary in the wrong place runs in the wrong domain (see [[Listing / Finding Processes]] Advanced A5) | AppArmor profiles apply on `exec` |

**Practice:**

- [ ] RHEL: `tuned-adm active`, `tuned-adm list`, `tuned-adm recommend`; change profile and read `/etc/tuned/` and the profile's settings (RHCSA)

---

## 6. Limits: `ulimit`, `limits.conf`, and systemd

```bash
ulimit -a                       # all soft limits of this shell
ulimit -u                       # max user processes (nproc)
ulimit -n                       # max open files
ulimit -e                       # max nice value you can set (RLIMIT_NICE; 0 by default)
cat /proc/PID/limits            # limits of a RUNNING process (soft + hard)
sudo prlimit --pid PID --nproc=4096:4096     # change a running process's limit (util-linux)
cat /proc/sys/kernel/pid_max /proc/sys/kernel/threads-max    # system-wide ceilings
systemctl show -p TasksMax,TasksCurrent,LimitNPROC nginx     # per-service
systemctl show -p DefaultTasksMax                             # the default for all services
```
- **Soft vs. hard limit:** a process may raise its soft limit up to the hard limit; only root raises the hard one.
- **Where limits come from:** PAM for **logins** (`/etc/security/limits.conf` and `limits.d/*.conf`: `alice  hard  nproc  200`), **systemd for services** (`LimitNPROC=`, `LimitNOFILE=`, `TasksMax=`; `limits.conf` doesn't apply to services!). Containers: `--pids-limit`, `--ulimit`; Kubernetes: `podPidsLimit`.
- **`TasksMax` default:** systemd's default is **a percentage (15%) of the kernel limits** rather than a fixed number: the number you see depends on `kernel.pid_max` and available memory (you'll see figures like 4915 on systems with the old 32768 `pid_max`). Per **user** (`user-1000.slice`), `UserTasksMax` in `logind.conf` (default 33%). Raise a single service with `TasksMax=infinity` or a number, via `systemctl edit`.

### Error messages you'll recognize
| Message | Meaning |
| :--- | :--- |
| `fork: retry: Resource temporarily unavailable` / `bash: fork: Cannot allocate memory` | The `fork()` failed: **process/thread limit** (`nproc`, `TasksMax`, `pids.max`, `pid_max`) or **memory** (`ENOMEM`). Check `ulimit -u`, `systemctl show -p TasksCurrent,TasksMax`, `free -h`, `dmesg` |
| `java.lang.OutOfMemoryError: unable to create new native thread` | Same limits, hit by a Java process creating threads (TasksMax/nproc/virtual memory limits) |
| `Cannot allocate memory` on Redis `BGSAVE` | Fork refused: overcommit/RAM (Section 4) |
| `-bash: cannot create temp file for here-document` while the system is wedged | Often a disk-full or fork-limit symptom: check `df`, `df -i`, process counts |
| `cgroup: fork rejected by pids controller in /system.slice/…` (kernel log) | A service hit its `TasksMax`/`pids.max` |

---

> [!lab] Lab `cgroup-limits`: Cap a service's CPU, memory and open files
> Limit `report-builder.service` to 20% of one CPU, 256M of memory and 8192 open files, in a drop-in (`systemctl edit`). Restart it and confirm in `/proc/<pid>/limits` that the running process got the new open-files limit.
>
> ```bash
> lab setup cgroup-limits
> lab shell
> lab check cgroup-limits
> ```
>
> - [ ] Lab `cgroup-limits` passed

**Practice:**

- [ ] `ulimit -e`, then add `yourtestuser  -  nice  -5` in `/etc/security/limits.d/`, log in again, and see whether that user can lower niceness (PAM-based; log out/in)
- [ ] `ulimit -u`; `systemctl show -p DefaultTasksMax`; `cat /proc/sys/kernel/pid_max`
- [ ] Safe fork-limit test: `sudo systemd-run --scope -p TasksMax=20 bash -c 'for i in $(seq 1 60); do sleep 60 & done; wait'`; read the `fork: retry: Resource temporarily unavailable` messages; check `journalctl -k | grep -i pids`; kill the leftovers with `pkill sleep`

## 7. What You Will Stumble Upon at Work

1. **Backups and batch jobs slowing production.** First fix: `nice -n 19 ionice -c 3` (or, better, `Nice=`/`CPUWeight=`/`IOWeight=` in the service or timer unit). But remember `ionice` may be ignored (Section 2); on cloud disks the shared IOPS cap is the real bottleneck, so schedule heavy jobs for quiet hours or throttle them (`rsync --bwlimit`, `pv -L`, `IOWriteBandwidthMax=`).
2. **"I reniced it and nothing changed."** Possible reasons: the CPU wasn't contended; the process is I/O- or lock-bound; it's in a **different cgroup or autogroup**; or it's a **multi-threaded** process and you only reniced one thread.
3. **CPU throttling in Kubernetes/containers.** A limit of `500m` makes a busy container pause even if the node is idle; latency spikes appear without high "CPU usage." Check `cpu.stat` (`nr_throttled`, `throttled_usec`), raise or remove CPU limits for latency-sensitive services, keep requests accurate.
4. **Noisy neighbors in a shared VM.** CPU **steal** (`st` in `top`/`vmstat`) isn't something `nice` can fix; see [[Uptime and Load]].
5. **Thread/process exhaustion.** A leaking application creates threads until `TasksMax`/`nproc` is hit; the symptom is failures to **start any new command** (even `ssh` logins fail with `fork: retry`). Keep a root session open, and raise limits only after finding the leak (`ps -eLf | wc -l`, `ps -eo nlwp,pid,cmd --sort=-nlwp | head`).
6. **Database memory spikes during snapshots** (Redis `BGSAVE`, PostgreSQL backups), then OOM kills (Section 4).
7. **Real-time priorities set by vendors** (audio, telecom, trading, Kubernetes node agents): a misbehaving `SCHED_FIFO` task can monopolize a CPU (Advanced A2). Check `ps -eo pid,cls,rtprio,cmd | awk '$2 ~ /FF|RR/'`.
8. **`tuned` profiles on RHEL.** Performance tuning on RHEL is mostly choosing the right profile (`tuned-adm recommend`, `tuned-adm profile throughput-performance`); manual `sysctl` tweaks may be overwritten by the active profile.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `nice -n 19 cmd` in cron | A systemd service with `Nice=`, `CPUWeight=`, `IOSchedulingClass=idle`, started by a timer | Service-level control, logging, limits |
| `renice` on dozens of worker PIDs | `systemctl set-property UNIT CPUWeight=…` | One setting for the whole cgroup |
| `ionice` on NVMe and expecting magic | `IOWeight=`/bandwidth limits, schedule jobs sensibly, check the I/O scheduler | `none`/`mq-deadline` ignore ionice classes |
| `ulimit -u` in `/etc/profile` for services | `LimitNPROC=`, `TasksMax=` in the unit | limits.conf doesn't apply to services |
| CPU affinity via `taskset` in scripts | `AllowedCPUs=`/cpuset in the unit; Kubernetes static CPU manager | Declarative, survives restarts |
| Raising `nproc` to "fix" fork errors | Find the leak, then set `TasksMax=` per service | Limits protect the host |
| One-size sysctl blog tweaks | `tuned` profiles (RHEL); documented drop-ins in `/etc/sysctl.d/` | Reversible, reviewable |
| CPU limits everywhere in containers | Requests for fairness; limits only where needed | Avoid throttling latency |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Mixing up the direction:** a *higher* nice number means a *lower* priority.
> 2. **Expecting `nice` to limit CPU use** (it only reorders contended CPU time).
> 3. **Expecting `nice` to affect disk I/O**, or `ionice` to work with every I/O scheduler.
> 4. **Using `renice -n 5` thinking it adds 5** (it sets 5).
> 5. **Trying to lower niceness as a normal user** ("Permission denied") after raising it.
> 6. **Using `ionice -c 1` (real-time)** on a normal job.
> 7. **Using `chrt -f` real-time priorities** casually and locking up a CPU.
> 8. **Reniceing one thread or one PID** of a multi-process service, instead of using cgroup weights.
> 9. **Setting `limits.conf` for a service** and wondering why nothing changed (use `LimitNOFILE=`/`TasksMax=`).
> 10. **Raising `nproc`/`TasksMax` blindly** to hide a thread leak.
> 11. **Running fork-bomb tests on a real server** (or without limits).
> 12. **Forgetting CoW** when sizing RAM for databases that fork.

---

## 10. Self-Check Questions

> [!question]- 1. What is the range and default of the nice value, and which direction means higher priority?
> −20 to +19, default 0. Lower numbers mean higher priority.

> [!question]- 2. Who may lower a nice value (raise priority)?
> Only root (or processes with `CAP_SYS_NICE`/an `RLIMIT_NICE` allowance). Normal users may only increase niceness.

> [!question]- 3. What's the difference between `nice -n 10 cmd` and `renice -n 10 -p PID`?
> `nice` starts a new command with the given niceness (relative to the current one); `renice` changes the niceness of a running process (absolute value).

> [!question]- 4. Does `nice` reduce the CPU a process uses?
> No. It only affects who gets the CPU when it's contended. On an idle CPU a nice 19 process still uses 100%.

> [!question]- 5. Why doesn't `nice -n 19` protect a database from a backup's disk usage?
> Nice affects CPU scheduling only; disk I/O needs `ionice` (and an I/O scheduler that honors it) or cgroup I/O controls.

> [!question]- 6. What are the `ionice` classes?
> 1 real-time (root, dangerous), 2 best-effort (levels 0–7, default 4), 3 idle (only when no one else needs the disk).

> [!question]- 7. Why might `ionice` have no effect on an NVMe server?
> The default I/O scheduler there is `none` (or `mq-deadline`), which ignores I/O classes; BFQ honors them.

> [!question]- 8. What are the systemd equivalents of nice and ionice for a service, and what advantage do they have?
> `Nice=`, `CPUWeight=`, `IOSchedulingClass=`, `IOWeight=`. They apply to the whole service cgroup, regardless of how many processes it has.

> [!question]- 9. Describe what happens when a shell runs `ls`.
> It `fork()`s a child (a copy-on-write clone), the child `execve()`s `/usr/bin/ls` (replacing its memory, keeping PID/files/nice), the parent `wait()`s and collects the exit status.

> [!question]- 10. What is Copy-on-Write, and why does it make `fork()` cheap?
> Parent and child share the same physical pages until one writes; only then is that page copied. Only page tables are duplicated at fork time.

> [!question]- 11. Why can a Redis `BGSAVE` cause memory spikes or a failed fork?
> Pages the parent modifies during the snapshot get copied (up to ~2× memory). The fork itself can fail with ENOMEM under strict overcommit or with very large datasets; Redis recommends `vm.overcommit_memory=1` plus enough RAM, and disabling THP.

> [!question]- 12. `bash: fork: retry: Resource temporarily unavailable`. What does it mean and what do you check?
> A process/thread limit was hit (`ulimit -u`, `TasksMax`, `pids.max`, `pid_max`) or memory is exhausted. Check limits, `TasksCurrent`, `ps -eLf | wc -l`, `free -h`, and `dmesg`.

> [!question]- 13. Why doesn't `/etc/security/limits.conf` change limits for a systemd service?
> `limits.conf` is applied by PAM to login sessions. Services use `LimitNOFILE=`, `LimitNPROC=`, and `TasksMax=` in the unit.

> [!question]- 14. What's the difference between `CPUWeight=` and `CPUQuota=`?
> `CPUWeight` is a relative share used only when the CPU is contended; `CPUQuota` is a hard cap that applies even when the CPU is idle.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Scheduling policies, real-time risks, cgroup files, affinity and NUMA, and process creation internals.

### A1. Scheduling policies and priorities
| Policy | Name | Use |
| :--- | :--- | :--- |
| `SCHED_OTHER` (TS) | Normal time-sharing (CFS/EEVDF) | Everything by default; **nice applies here** |
| `SCHED_BATCH` (B) | Batch | CPU-heavy non-interactive jobs |
| `SCHED_IDLE` (IDL) | Idle | Runs only when nothing else wants the CPU (below nice 19) |
| `SCHED_FIFO` (FF) / `SCHED_RR` (RR) | Real-time, priority 1–99 | Latency-critical tasks; **a runnable RT task always preempts normal tasks** |
| `SCHED_DEADLINE` (DLN) | Earliest deadline first | Hard real-time with runtime/deadline/period |
`chrt -m` lists the limits; `chrt -p PID` shows one process; `ps -eo pid,cls,rtprio,ni,cmd` shows all. systemd: `CPUSchedulingPolicy=`, `CPUSchedulingPriority=`.

### A2. Real-time risks
RT tasks bypass fairness: a `SCHED_FIFO` task in an infinite loop can make a CPU unusable for normal tasks (SSH, even `kill`). The kernel's **RT throttling** (`/proc/sys/kernel/sched_rt_runtime_us` = 950000 of every 1000000 µs) keeps 5% for normal tasks as a safety valve; some systems set it to `-1` for hard real-time (then the safety is gone). In containers, RT needs `--cap-add SYS_NICE` and cgroup RT budgets (mostly cgroup v1 `cpu.rt_runtime_us`).

### A3. Autogroup and the scheduler's internals
- `sysctl kernel.sched_autogroup_enabled`; `cat /proc/PID/autogroup` (shows `/autogroup-N nice 0`). With autogroup, tasks are grouped per session, and `nice` compares tasks within the group, while groups compete by their own weight.
- **EEVDF** (6.6+) replaced CFS's heuristics with "earliest eligible virtual deadline first"; it adds **latency-nice** style hints (slice length) for latency-sensitive tasks (`sched_setattr`). Tunables moved: `/sys/kernel/debug/sched/` (debugfs) instead of the old `sched_latency_ns`/`sched_min_granularity_ns` sysctls.
- `perf sched`, `schedstat` (`/proc/PID/schedstat`: run time, wait time, timeslices), `runqlat` (bcc/bpftrace) measure how long tasks wait for a CPU.

### A4. cgroup v2 files (what systemd writes)
```bash
cd /sys/fs/cgroup/system.slice/nginx.service
cat cpu.weight cpu.max cpu.stat cpu.pressure     # share, quota ("max 100000" = no cap; "50000 100000" = 50%), throttle counters, PSI
cat io.weight io.max io.stat io.pressure         # I/O share and per-device limits (io.weight needs BFQ or io.cost)
cat memory.current memory.high memory.max memory.events
cat pids.current pids.max pids.events            # fork limit and how often it was hit ('max' counter)
cat cgroup.controllers cgroup.subtree_control    # which controllers are available/enabled for children
```
`io.cost` (iocost) is the weight-based I/O controller for fast SSDs without BFQ; enable the QoS model with `io.cost.qos` / `io.cost.model` (or `systemd` `IOWeight=` once enabled). See [[Uptime and Load]] for PSI.

### A5. CPU affinity, NUMA, and IRQs
- `taskset -cp PID` (show/set affinity), systemd `AllowedCPUs=` / `AllowedMemoryNodes=`; `cpuset` partitions keep noisy jobs off latency-critical cores.
- **NUMA:** `numactl -H`, `numactl --cpunodebind=0 --membind=0 cmd`; `numastat -p PID`. Memory local to the CPU is faster; `numad` (RHEL) can balance automatically.
- `irqbalance` spreads hardware interrupts across CPUs; `cat /proc/interrupts`. Isolating CPUs (`isolcpus=`, `nohz_full=`, `tuned` `cpu-partitioning` profile) is common for telco and trading workloads.

### A6. Process creation internals
- `fork()` → `clone()` flags: `CLONE_VM` (share memory = thread), `CLONE_FILES`, `CLONE_FS`, `CLONE_SIGHAND`, `CLONE_NEWPID`/`NEWNS`/`NEWNET`/… (**namespaces**: this is how containers are made: `unshare`, `nsenter`; see [[16 - Containerization]]). `clone3()` is the newer interface.
- `vfork()`/`posix_spawn()`: create a child that shares the parent's memory **until it execs**, which is much cheaper for big parents (JVMs, databases spawning helpers). Many runtimes use them (`subprocess` in Python uses `posix_spawn` where possible).
- `execve()` loads an ELF binary (or runs a `#!` script's interpreter), sets up the new address space, honors **setuid/setgid** bits and file capabilities, applies **SELinux domain transitions** and **AppArmor profiles**, and closes `O_CLOEXEC` descriptors.
- **PID allocation:** PIDs come from a per-namespace counter up to `kernel.pid_max`, wrapping around and skipping used ones; `ns_last_pid` can be set to force a PID (used by checkpoint/restore tools like CRIU).
- **Orphans and subreapers:** when a parent exits, children are re-parented to PID 1 or to the nearest ancestor marked `PR_SET_CHILD_SUBREAPER` (systemd user manager, container inits).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Show niceness | `nice` · `ps -o pid,ni,cmd -p PID` · `top` (NI, PR = 20+NI) |
| Start with lower priority | `nice -n 19 CMD` (default +10) · root higher: `sudo nice -n -5 CMD` |
| Change running (absolute) | `sudo renice -n 15 -p PID` · `-u USER` · `-g PGID` · in `top`: `r` |
| Direction / limits | −20 (high) … +19 (low), default 0 · users can only raise the number · `ulimit -e` |
| I/O priority | `ionice -p PID` · `ionice -c 3 CMD` (idle) · `ionice -c 2 -n 7 -p PID` |
| Combine for batch jobs | `nice -n 19 ionice -c 3 CMD` |
| I/O scheduler check | `cat /sys/block/DEV/queue/scheduler` (ionice needs BFQ) |
| Scheduling policy | `chrt -p PID` · `chrt -b/-i -p 0 PID` · avoid `-f`/`-r` |
| CPU affinity | `taskset -cp PID` · `taskset -c 0,1 CMD` |
| systemd limits (running) | `sudo systemctl set-property UNIT CPUWeight=20 IOWeight=20 [CPUQuota=50%]` (`--runtime` = temporary) |
| One-off limited job | `sudo systemd-run --unit=NAME -p Nice=19 -p CPUWeight=10 -p IOSchedulingClass=idle CMD` |
| In a unit file | `Nice=` `CPUWeight=` `CPUQuota=` `IOWeight=` `IOSchedulingClass=` `TasksMax=` `LimitNOFILE=` `MemoryMax=` |
| Watch usage | `systemd-cgtop` · `cat /sys/fs/cgroup/…/cpu.stat` (`nr_throttled`) |
| RHEL tuning | `tuned-adm active` · `tuned-adm recommend` · `tuned-adm profile NAME` |
| Limits | `ulimit -a` · `cat /proc/PID/limits` · `prlimit --pid PID` · `systemctl show -p TasksMax,TasksCurrent UNIT` |
| System ceilings | `cat /proc/sys/kernel/{pid_max,threads-max}` · `sysctl vm.overcommit_memory` |
| Thread count | `ps -eLf \| wc -l` · `ps -eo nlwp,pid,cmd --sort=-nlwp \| head` |
| See fork/exec | `strace -f -e trace=clone,clone3,execve CMD` · `pstree -ap $$` · `exec CMD` replaces the shell |
| Fork failure | `fork: retry: Resource temporarily unavailable` → `ulimit -u`, `TasksMax`, `pids.max`; `Cannot allocate memory` → RAM/overcommit |
| Redis-style fork hosts | `vm.overcommit_memory=1` in `/etc/sysctl.d/` · THP `madvise`/`never` · RAM headroom for CoW |

---

## Connections
- **Parent:** [[07 - Process Management]]
- **Sibling Sub-Nodes:** [[Background / Foreground Processes]], [[Listing / Finding Processes]], [[Process Signals & Killing Processes]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[16 - Containerization]], [[06 - Server Review]]
