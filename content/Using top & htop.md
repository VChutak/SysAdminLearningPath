---
title: "Using top & htop"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: easy
aliases:
  - "Using Top & Htop"
  - "Using Top - Htop"
  - "htop"
  - "top"
tags: [devops, linux, rhcsa, linux-plus, top, htop, btop, cpu, memory, performance, monitoring, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Using `top` / `htop` (CPU States `us`/`sy`/`wa`/`st`, `VIRT`/`RES`/`SHR` Memory & Live Controls)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node Scope & Production SRE Philosophy
> **`top`** (from the `procps-ng` package) is installed on almost every Linux server, including most minimal images, while **`htop`** adds visual CPU/RAM/Swap gauges, a tree view (`F5`) and instant filtering (`F4`). Reading the **`%Cpu(s)` line**, the **load average** and the **`VIRT` vs. `RES` vs. `SHR` columns** correctly prevents two classic mistakes: calling a large virtual-address reservation a "memory leak", and blaming an application for CPU that the hypervisor stole (`st`).

> [!abstract] What you will be able to do after this note
> - Read the **header of `top`** line by line: uptime, load average, task states, CPU buckets, memory and swap
> - Decide in one minute whether a slow server is **CPU-bound, I/O-bound, memory-bound, or being throttled**
> - Understand `VIRT`, `RES`, `SHR` (and why `free` memory is not "available" memory)
> - Use the **interactive keys** in `top` and `htop` and capture **non-interactive snapshots** for tickets
> - Move on to the right next tool: `vmstat`, `iostat`, `pidstat`, `ss`, `journalctl`, PSI

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Identify CPU/memory-intensive processes, adjust process priority with `nice`/`renice`, and kill processes**; read load average (`uptime`) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **5.1** Monitoring; **5.5** Performance issues. Topics: System monitoring and troubleshooting: `top`, `htop`, `ps`, `free`, `vmstat`, `uptime`, `kill`, `nice`/`renice`, performance bottlenecks |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes; **103.6** Modify process execution priorities. Topics: `top`, `htop`, `ps`, `nice`, `renice` |
> | **LFCS** | Essential Commands: Monitor and troubleshoot system performance and services; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> Know the keys by heart: in `top`: **`P`** (sort CPU), **`M`** (sort memory), **`k`** (kill), **`r`** (renice), **`1`** (per-CPU), **`u`** (user filter), **`q`** (quit). Also know **`kill` sends SIGTERM (15) by default; `kill -9` (SIGKILL) is the last resort**.

---

## 0. Set Up a Practice Area

Create some load you control, so you can see what each number does (use a lab VM, not production):
```bash
sudo dnf install -y procps-ng htop sysstat stress-ng 2>/dev/null || sudo apt install -y procps htop sysstat stress-ng   # htop on RHEL: EPEL (epel-release) first
nproc ; uptime ; free -h                              # how many CPUs? what is the baseline?
yes > /dev/null &                                     # burns ONE CPU core (user time)
echo $!                                               # remember the PID; stop with:  kill %1   (or: pkill yes)
stress-ng --cpu 2 --timeout 60s &                     # two CPU workers for one minute
stress-ng --vm 1 --vm-bytes 512M --timeout 60s &      # memory pressure
stress-ng --io 2 --timeout 60s &                      # sync()/I/O pressure (shows up as sy / wa)
```
Watch it in a second terminal with `top` or `htop`, and stop everything when finished: `pkill yes; pkill stress-ng`.

---

## 1. Decoding the `top` Header Line-by-Line

> [!model] Mental model: read the header first, the process list second
> `top`'s header is a one-screen diagnosis: load average against CPU count, the CPU split (`us`/`sy` busy, `wa` waiting for disk, `st` stolen by the hypervisor), memory **available** and swap activity. Decide from it whether the machine is CPU-, I/O- or memory-bound, or throttled, and only then sort the process list by the matching column to find the culprit.

```text
top - 22:35:10 up 42 days,  6:14,  1 user,  load average: 4.12, 3.85, 2.90
Tasks: 214 total,   2 running, 211 sleeping,   0 stopped,   1 zombie
%Cpu(s): 18.4 us,  6.2 sy,  0.0 ni, 41.2 id, 24.8 wa,  0.0 hi,  1.2 si,  8.2 st
MiB Mem :  15884.2 total,    612.4 free,   6410.8 used,   8861.0 buff/cache
MiB Swap:   4096.0 total,   3980.0 free,    116.0 used.   8920.4 avail Mem
```
**Line 1: time, uptime, users, load average.** The three numbers are the **average number of tasks that wanted to run (or were stuck in uninterruptible I/O wait, `D` state)** over the last **1, 5 and 15 minutes**. Compare them with the **number of CPUs** (`nproc`): on a 4-core host, a load of 4.0 means "just full", 12 means "three times oversubscribed or lots of tasks blocked on I/O". Rising numbers (1 min > 15 min) mean the problem is **getting worse**; falling means it is **recovering**. Full discussion: [[Uptime and Load]].

**Line 2: tasks.** `running` (on a CPU or ready to run), `sleeping` (waiting; normal), `stopped` (Ctrl-Z or SIGSTOP), **`zombie`** (finished but the parent has not collected its exit status: a few are harmless, a growing number means a **buggy parent process**: fix or restart the parent, because you cannot `kill` a zombie).

**Line 3: CPU time buckets** (percentages of the sampling interval, summed over all CPUs; they add up to 100: in the sample 18.4 + 6.2 + 0 + 41.2 + 24.8 + 0 + 1.2 + 8.2 = 100).

**Lines 4-5: memory and swap.** In this (older procps) layout: `used` = total - free - buff/cache, so the numbers add up (612.4 + 6410.8 + 8861.0 = 15884.2). **The number to trust is `avail Mem`** (memory the kernel can give to applications without swapping, including reclaimable cache): here about 8.9 GB are available although only 612 MB are "free".

### The 8 Kernel CPU Time Buckets (`%Cpu(s)`)
| Metric | Full Name | What high values mean in production |
| :--- | :--- | :--- |
| **`us`** | **User space** | Normal application execution (JVM, Go, Python, Nginx workers, Postgres queries). High `us` = find the process (`P`) |
| **`sy`** | **System / kernel space** | Kernel work for processes: syscalls, context switching, network stack, heavy `fork()`/file opens, page-table work. High `sy` with low `us` often means very chatty I/O or thrashing |
| **`ni`** | **Nice (low-priority user)** | CPU time of user processes with a positive nice value (background batch jobs) |
| **`id`** | **Idle** | CPUs with nothing to do and nothing waiting on disk |
| **`wa`** | **I/O wait** | The CPU was **idle while tasks were waiting for I/O to finish** (disk, NFS). It means "something is waiting on storage", **not** that the CPU is busy. Look at the disks next |
| **`hi` / `si`** | **Hardware / software interrupts** | Time handling device interrupts and kernel softirqs (network packet processing, timers). A persistently high `si` (for example above ~10-15% on one core) points to heavy network packet rates, or a bad NIC/driver setting; DDoS traffic is one possible cause |
| **`st`** | **Steal time** | **VM only:** time the hypervisor ran something else while your vCPU wanted to run. Sustained `st` (above a few %) means an oversubscribed host or noisy neighbours, or **CPU credit exhaustion on burstable cloud instances** (AWS `t`-family, Azure B-series), where throttling can appear as steal |

> [!warning] Watch out
> - **High `wa` does not simply mean "storage is the bottleneck".** `wa` is idle time with outstanding I/O: **low `wa` does not prove the disks are fine** (the time may be hidden on other CPUs, or the stall may be in a `D`-state process on a busy CPU), and **high `wa` on a quiet disk** can be a slow network filesystem. Confirm with `vmstat 1` (column `b`), `iostat -x 1` and PSI ([[Analyzing Disk Performance]]).
> - **High `si`** is a hint, not a diagnosis of an interrupt storm or DDoS. Check the per-CPU view (`1`), `/proc/softirqs`, packet rates (`sar -n DEV 1`) and the NIC queue configuration.
> - **Steal on AWS `t3/t4g`:** credit exhaustion in standard mode throttles the instance and may show as `st`; "unlimited" mode costs money instead. Check CloudWatch CPU credit metrics, not just `top`.
> - `top` is not part of POSIX, minimal container images often **do not include it**, and **busybox `top` has fewer options** (no `-o`, different keys). Install `procps-ng`/`procps`, or read `/proc` and use `ps`.

### Reading the sample like an SRE
Load 4.12 with 24.8% `wa`, 8.2% `st` and little free CPU: tasks are queueing on **storage** and the **VM is also losing CPU to the hypervisor**. Fixing the application CPU use would not help; look at the disks and at the cloud instance type or noisy neighbours first. Only 612 MB free is **not** a problem here (8.9 GB available, 116 MB swap used).

---

## 2. Understanding Process Memory Columns (`VIRT`, `RES`, `SHR`)

| Column | Full name | Operational meaning (don't get fooled!) |
| :--- | :--- | :--- |
| **`VIRT`** | **Virtual memory size** | All address space the process has **mapped**: code, shared libraries, memory-mapped files, reserved-but-unused heap, thread stacks. **Go and Java routinely show `10g`+ `VIRT` with a few hundred MB of real use: do not use `VIRT` to judge a leak or OOM risk.** |
| **`RES`** | **Resident set size (RSS)** | **Physical RAM pages currently held by the process**, including private heap/stack, **file-backed pages (libraries, mapped files)** and shared memory it touched. This is the best simple per-process number, but see the caveat below |
| **`SHR`** | **Shared memory** | The part of `RES` that **is or can be shared** with other processes: shared libraries, shared mappings, SysV/POSIX shared memory (`/dev/shm`, database shared buffers) |
| **`%MEM`** | RES as a percentage of physical RAM | Quick ranking, same caveats as `RES` |
| **`S`** | Process state | `R` running, `S` sleeping, **`D` uninterruptible sleep (usually I/O wait: can't be killed)**, `Z` zombie, `T` stopped, `I` idle kernel thread |
| **`NI` / `PR`** | Nice value / kernel priority | `NI` -20 (highest) to 19 (lowest); changed with `nice`/`renice` |
| **`%CPU`** | CPU use of the task | In the default "Irix" mode **100% = one full core** and a multi-threaded process can exceed 100% (press `I` to divide by the number of cores) |
| **`TIME+`** | Cumulative CPU time | A process with huge `TIME+` has done a lot of work over its life, not necessarily right now |

> [!note] Why summing `RES` over-counts
> Shared pages (libraries, shared memory) are counted in **every** process that maps them, so 50 `nginx`/`postgres` workers each showing 400 MB `RES` do **not** use 20 GB. For the real share use **PSS** (proportional set size): `smem -tk` (package `smem`), or `awk '/^Pss:/ {s+=$2} END {print s " kB"}' /proc/PID/smaps_rollup` for one process. For **containers** and services use the cgroup view: `systemd-cgtop`, `systemctl status UNIT` (Memory:), `cat /sys/fs/cgroup/.../memory.current`.

**Memory triage in `top`:**
- Low `avail Mem`, rising swap `used` **and** active swapping (`vmstat 1`: `si`/`so` non-zero) = **real memory pressure**.
- Low `free` but plenty of `buff/cache` and `avail` = **healthy** (Linux uses spare RAM as file cache).
- Check the kernel log for the **OOM killer**: `journalctl -k | grep -i 'out of memory\|oom'` or `dmesg -T | grep -i oom`. A process that "just disappeared" was often killed by it.
- One process with `RES` growing steadily over hours/days is the leak candidate (watch it: `top -p PID`, `pidstat -r -p PID 60`).

---

## 3. Essential Keyboard Controls (`top` vs. `htop`)

| Action | **`top`** *(procps-ng, built in almost everywhere)* | **`htop`** *(interactive TUI, install separately)* |
| :--- | :--- | :--- |
| **Per-core CPU breakdown** | **`1`** (toggles one row per CPU) | Shown as one bar per CPU by default |
| **Sort by CPU % / Memory % / Time** | **`P`** (CPU) / **`M`** (Memory) / **`T`** (`TIME+`) | **`F6`** (select sort column), `P` / `M` / `T`, or click the column header |
| **Tree view (parent → child)** | **`V`** (forest view) | **`F5`** (toggle tree view) |
| **Show individual threads** | **`H`** (toggles thread mode) | **`H`** (hide/show user threads) / **`K`** (hide/show kernel threads) |
| **Filter by process name or user** | **`o`** then `COMMAND=nginx` (case-insensitive; `O` is case-sensitive; `=` clears) / **`u`** then the user name | **`F4`** (live substring filter) / **`u`** (user) / **`F3`** (search) |
| **Full command line** | **`c`** (toggle command name / full command) | **`p`** (toggle full path) |
| **Send a signal** | **`k`** → enter PID → enter signal (default `15`; `9` for SIGKILL) | Highlight process → **`F9`** → choose signal |
| **Adjust priority (`renice`)** | **`r`** → enter PID → enter nice value | Highlight process → **`F7`** (nice -) / **`F8`** (nice +) |
| **Change refresh interval** | **`d`** or **`s`**, then seconds | **`F2`** setup, or start with `htop -d 20` (tenths of a second) |
| **Choose / reorder columns** | **`f`** (field manager) | **`F2`** → Columns |
| **Switch memory units** | **`E`** (header) / **`e`** (columns): KiB, MiB, GiB | automatic |
| **Save your layout** | **`W`** (writes `~/.config/procps/toprc`) | automatic (`~/.config/htop/htoprc`) |
| **Quit** | **`q`** | **`q`** or `F10` |
| **Batch (non-interactive) snapshot** | `top -b -n 2 -d 1 -o %MEM \| head -n 25` | not meant for scripts; use `top -b`, `ps` or `pidstat` |

**More `top` command-line options:** `top -u deploy` (one user), `top -p 1234,5678` (specific PIDs), `top -H -p PID` (threads of one process), `top -d 1` (1 s refresh), `top -c`, `top -w 200` (wider output in batch mode), `top -o %MEM`. Run `man top` for the full key list and `h` inside `top` for help.

> [!warning] Watch out
> - **`top -b -n 1` gives misleading CPU percentages:** the first iteration reports averages **since boot** (or since the last sample), not the current rate. Use **`-n 2`** (and `-d 1`) and read the **second** block, or use `vmstat 1 5` / `mpstat 1 5`.
> - `H` in `top` toggles **thread** display (kernel threads such as `kworker` and `kthreadd` already appear as ordinary tasks).

---

## 4. A One-Minute Triage Method

```bash
uptime ; nproc                                  # 1) load vs CPU count
top -b -n 2 -d 1 -o %CPU -w 160 | sed -n '1,25p'    # 2) header + top CPU consumers (read the SECOND block)
vmstat 1 5                                      # 3) r (runnable), b (blocked), si/so (swap), wa, st over time
free -h                                         # 4) available memory and swap
ps -eo pid,ppid,stat,%cpu,%mem,rss,etime,comm --sort=-%cpu | head      # 5) top CPU users with state and age
ps -eo pid,ppid,stat,%cpu,%mem,rss,etime,comm --sort=-rss | head        # 6) top memory users
ps -eo stat,pid,wchan:20,comm | awk '$1 ~ /^D/'                          # 7) processes stuck in D state (and where)
cat /proc/pressure/cpu /proc/pressure/memory /proc/pressure/io           # 8) PSI: stall time (may need `psi=1` on RHEL; on by default on Ubuntu)
```
**What you see → what it means → next step:**

| Observation | Meaning | Next step |
| :--- | :--- | :--- |
| High `us`, one or few processes at the top | Application CPU-bound | Profile/fix the app, scale out, check for a loop; `top -H -p PID` for hot threads |
| High `sy`, low `us` | Kernel work: syscalls, network stack, context switching, memory management | `pidstat -w 1`, `perf top`, check network rate and file opens |
| High `wa`, load high, `b` column in `vmstat` > 0, `D` states | Tasks blocked on storage/NFS | `iostat -x 1`, `df -h`, NFS health ([[Analyzing Disk Performance]]) |
| High `si` on one core | Network interrupt/softirq pressure | `cat /proc/softirqs`, `sar -n DEV 1`, NIC queues/RSS |
| High `st` | Hypervisor takes CPU | Cloud metrics, bigger/dedicated instance, move host |
| Low CPU, high load | Many tasks in `D` state (I/O), or lock contention | `ps` for `D`, `iostat`, `dmesg` |
| Low `avail Mem`, swap in/out | Real memory pressure | Find top RSS, check for leak, add RAM/limit, OOM log |
| Growing zombie count | Parent not reaping | Restart/fix parent; zombies themselves use almost no resources |
| CPU at 100% on one core, others idle | Single-threaded bottleneck | Parallelism/config (workers) |

Always **record what you saw and when** (copy the snapshot into the ticket) before you restart or kill anything.

---

> [!lab] Lab `top-read`: Read top: memory, threads and nice
> Three services run: `cache-loader`, `ingest-worker` and `batch-export`. Using `top` (and `ps` if you like), write in `/root/answers/top.txt`, one per line: the PID of the process with the most resident memory (`RES`), the number of threads ingest-worker's process runs, and the nice value batch-export runs at.
>
> ```bash
> lab setup top-read
> lab shell
> lab check top-read
> ```
>
> - [ ] Lab `top-read` passed

## 5. Acting on a Process: `kill`, `nice`, `renice`

```bash
kill PID                      # SIGTERM (15): polite request to shut down (cleans up)
kill -9 PID                   # SIGKILL: cannot be caught; no cleanup. Last resort
kill -STOP PID ; kill -CONT PID      # pause / resume (careful on production)
renice -n 10 -p PID           # lower priority of a running process (any user can raise nice; only root can lower it)
sudo renice -n -5 -p PID      # higher priority (root only)
nice -n 15 tar czf backup.tgz /data      # start a command with low priority
ionice -c3 -p PID             # idle I/O class: pair with nice for backups
systemctl restart UNIT        # for services, use systemd rather than killing the PID (systemd would restart it anyway)
```
- A process in **`D` state cannot be killed** until its I/O completes: fix the storage/NFS problem.
- **Do not kill PID 1, `sshd` (the listener) or database processes** casually; use the service manager and understand what depends on them.
- Content in `top`'s `k` and `r` prompts works the same, and `kill` needs the right user (own processes or root).

---

## 6. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| `top` package | `procps-ng` (installed by default) | `procps` (installed by default) |
| `htop` | **EPEL** (`dnf install epel-release htop`) | `apt install htop` (universe) |
| `btop`, `glances`, `atop`, `nmon` | EPEL | apt (`btop`, `glances`, `atop`, `nmon`) |
| `sysstat` (`iostat`, `mpstat`, `pidstat`, `sar`) | `dnf install sysstat`; enable `sysstat-collect.timer` | `apt install sysstat`; enable via `/etc/default/sysstat` |
| `top` memory line | Version-dependent: newer procps shows `used` = total - available; older shows total - free - cache | same (24.04 ships procps-ng 4.x) |
| Kernel/OOM messages | `journalctl -k`, `/var/log/messages` | `journalctl -k`, `/var/log/kern.log`, `/var/log/syslog` |
| Per-service resources | `systemctl status`, `systemd-cgtop` | same |
| Security module blocking | SELinux can block a service, not usually `top` | AppArmor (similar) |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **Containers and `top`:** inside a container, `top` shows the **host's** CPU and memory totals (it reads `/proc`), not the container's cgroup limits. A container limited to 512 MB can be OOM-killed while `top` shows 15 GB "free". Check the limits with `docker stats`/`podman stats`, `kubectl top pod`, or the cgroup files (`memory.max`, `memory.current`, `cpu.max`).
2. **"CPU 100%" in `%CPU`:** on a 16-core host this is **6% of the machine**. Compare with `nproc` and the header.
3. **Hyper-threading:** logical CPUs are not full cores; load figures near the logical count do not imply 100% throughput.
4. **Transient spikes:** `top` is a snapshot of recent seconds; for history use `sar`, Prometheus/Grafana, or the cloud provider's monitoring.
5. **`top` itself uses CPU** on very busy hosts; use `-d 5` or batch mode, and don't leave many sessions open.
6. **Page cache confusion:** "memory is 95% used" alarms ignore that most of it is reclaimable cache. Alert on `avail Mem` / swap activity, not "used".
7. **Swap is not always bad:** a little used swap with no swap-in/out activity is normal; constant swapping ("thrashing") is the problem.
8. **Java/Go/Node:** heap settings, container limits and garbage collection pauses explain "high CPU then stall"; look at runtime metrics, not only `top`.
9. **NUMA and CPU pinning** on large servers: one CPU node busy while others idle; tools `numastat`, `lscpu`.
10. **Noisy neighbours in the cloud and "CPU steal"**: only the cloud console or a resize/migration fixes it.
11. **Short-lived processes** (cron jobs, forks) don't show up in `top`; use `pidstat`, `execsnoop` (bcc), `perf`, or `auditd` to catch them.
12. **A "stuck" `D`-state process** after an NFS server outage: the load average stays high until the mount recovers or the server returns; `umount -f`/`-l` as a last resort.
13. **Time and uptime clues:** "up 3 days" after an unexpected reboot, or a freshly rebooted host with huge load, means something crashed; check `journalctl -b -1` and `last -x | head`.
14. **Permissions:** a normal user sees all processes in `top`, but cannot renice or kill others'. `sudo top` is only needed for actions.

---

## 8. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Only `top` over SSH | `htop`/`btop` for exploration; **`pidstat`, `vmstat`, `iostat`, PSI** for evidence | Easier to read vs scriptable and time-based |
| Eyeballing `top` during incidents | **Dashboards and alerts** (Prometheus node_exporter, Grafana, cloud monitoring) with history | Compare to normal, see trends |
| Per-process "memory used" from `top` | `smem`/PSS, `systemd-cgtop`, cgroup memory stats | Accurate for shared memory and services |
| Load average as the only health metric | **PSI** (`/proc/pressure/*`), utilization-saturation-errors (USE) method | Shows real stall time |
| `ps aux \| grep` loops | `ps -eo` with chosen columns and `--sort`, `pgrep`/`pkill`, `systemctl status` | Reliable, no self-matching |
| `kill -9` as first reaction | SIGTERM first, then investigate; use the service manager | Clean shutdown, no corrupted state |
| Host-level tools inside containers | `kubectl top`, `docker/podman stats`, cAdvisor, eBPF tools (`bcc`, `bpftrace`) | Container-aware |
| Manual sampling | `sar` (sysstat), `atop` (history), continuous profiling | Post-incident analysis |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Judging memory leaks by **`VIRT`** or by the **`free`** column.
> 2. Reading `wa` as "disk is the culprit" without confirming with `iostat`/`vmstat`.
> 3. Ignoring **load average relative to CPU count** (and the 5/15-minute trend).
> 4. Trusting the first `top -b -n 1` CPU numbers.
> 5. Killing the wrong PID, or using `kill -9` first.
> 6. Summing `RES` across worker processes.
> 7. Expecting `top` inside a container to show the container's limits.
> 8. Treating a high `%CPU` (e.g. 250%) as an error on a multi-core machine.
> 9. Forgetting that some processes only show with `H` (threads) or after sorting.
> 10. Not saving evidence (snapshots, times) before restarting a service.
> 11. Trying to `kill` a zombie (`Z`) or a `D`-state process.
> 12. Leaving `top`/`htop` running unattended in many sessions.

---

## 10. Hands-On Certification Checklist

- [ ] Launch `top`, press `1` to inspect per-core CPU load, `M` to sort by memory, `P` to sort by CPU, `V` for forest view, and `c` for full command lines
- [ ] Run `top -b -n 2 -d 1 -o %CPU | head -n 20` and read the **second** block: a clean snapshot suitable for incident logs
- [ ] Start `yes > /dev/null &`, find it in `top`, **renice** it (`r`), then **kill** it (`k`) with SIGTERM
- [ ] Compare `VIRT` vs. `RES` vs. `SHR` on a multi-worker daemon (`nginx`, `sshd`, `postgres`) or a JVM/Go process; compute its PSS from `/proc/PID/smaps_rollup`
- [ ] Use `stress-ng --io 2` (or `dd` to a big file) and observe `wa`, load and `D` states with `top`, `vmstat 1` and `ps`
- [ ] Use `htop`: tree view (`F5`), filter (`F4`), sort (`F6`), change nice (`F7`/`F8`), kill (`F9`)
- [ ] Explain the load average of your VM relative to `nproc` after starting 4 CPU workers
- [ ] Find a process with `top -u USER` and `top -p PID`; watch its threads with `top -H -p PID`
- [ ] Read `/proc/pressure/cpu`, `memory` and `io`, and explain `some` vs `full`
- [ ] Locate an OOM-kill message (or create one safely in a throw-away VM with `stress-ng --vm`) in `journalctl -k`

---

## 11. Self-Check Questions

> [!question]- 1. What do the three load-average numbers mean, and how do you judge them?
> Average number of runnable (and uninterruptible-I/O) tasks over 1, 5 and 15 minutes; compare with the CPU count (`nproc`) and look at the trend.

> [!question]- 2. What does a high `wa` value tell you, and what does it not tell you?
> CPUs were idle while tasks waited for I/O, so storage/NFS is a likely cause. It does not prove the disks are the problem; confirm with `iostat`, `vmstat` and `D`-state processes.

> [!question]- 3. What is `st` and where do you see it?
> Steal time: CPU time the hypervisor gave to other VMs while yours wanted to run; only on virtual machines.

> [!question]- 4. Why can a Java process show 12 GB `VIRT` and 300 MB `RES` and be healthy?
> `VIRT` includes reserved and mapped address space that is not backed by physical memory; `RES` is what is actually in RAM.

> [!question]- 5. Which memory figure tells you whether applications can still get memory?
> `avail Mem` (or `available` in `free -h`), not `free`.

> [!question]- 6. How do you capture a clean CPU snapshot for a ticket?
> `top -b -n 2 -d 1 -o %CPU | head -n 20` and use the second block (or `ps -eo ... --sort=-%cpu`).

> [!question]- 7. Which `top` keys sort by CPU, sort by memory, kill, and renice?
> `P`, `M`, `k`, `r`.

> [!question]- 8. A process is in `D` state and `kill -9` does nothing. Why?
> It is in uninterruptible sleep, usually waiting for I/O; it can only finish when the I/O completes or fails. Fix the storage/NFS problem.

> [!question]- 9. Why is summing `RES` over many `postgres` workers misleading?
> Shared pages are counted in each process; use PSS (`smem`, `smaps_rollup`) or the cgroup/service memory figure.

> [!question]- 10. Why is `top` in a container misleading?
> It reads host-wide `/proc` values, not the container's cgroup limits.

---

## 12. Advanced (Read After You're Comfortable With Sections 1-11)

> [!info] This section is optional for now
> Pressure stall information, per-thread views, history and tracing.

### A1. PSI: how much time tasks were actually stalled
```bash
cat /proc/pressure/cpu       # some avg10=0.59 avg60=0.12 avg300=0.02 total=...   (percent of time at least one task was stalled)
cat /proc/pressure/memory    # 'full' = ALL non-idle tasks stalled: severe
cat /proc/pressure/io
```
`some` = at least one task waiting for the resource; `full` = every runnable task waiting (not defined for CPU in older kernels). PSI shows **real contention**, which load average and `wa` only hint at. Systems like `systemd-oomd` and Kubernetes use it to react before the OOM killer.

### A2. Per-process and per-thread statistics over time
```bash
pidstat -u -r -d -w 1 5 -p PID        # CPU, memory, disk I/O, context switches of one process
pidstat -t -p PID 1 3                 # per-thread
mpstat -P ALL 1 3                     # per-CPU utilisation
sar -u 1 3 ; sar -r 1 3 ; sar -q 1 3  # CPU, memory, run queue (history if sysstat collection is enabled)
```

### A3. Finding why a CPU is busy
`perf top` and `perf record -g -p PID` (flame graphs), `strace -c -p PID` (syscall summary; adds overhead), `ltrace`, `bpftrace`/`bcc` tools (`execsnoop`, `runqlat`, `offcputime`). Use them on production carefully: tracing costs CPU.

### A4. systemd and cgroups view
```bash
systemd-cgtop                           # per-service CPU/memory/IO
systemctl status UNIT                   # CPU/Memory totals and tasks
systemctl set-property UNIT CPUQuota=50% MemoryMax=1G      # live resource limits (see [[09 - Service Management (systemd)]])
```

### A5. Other monitors worth knowing
`btop` (modern, mouse-friendly), `glances` (many metrics, can export), `atop` (records history to disk: you can replay what happened at 03:12), `nmon`, `iotop`/`iotop-c` (per-process disk I/O), `nethogs` (per-process network), and `lnav`/`journalctl` for correlating logs ([[Reading & Filtering Logs]]).

### A6. Alerting and baselines
Collect `node_exporter` metrics and alert on **saturation** (run-queue per CPU, PSI, swap-in rate, disk await/util, steal) not only on utilisation. A baseline of "normal" for each server makes a number like load 4 meaningful.

---

## Quick Cheat Sheet

| Goal | Command / key |
| :--- | :--- |
| Load vs CPUs | `uptime` · `nproc` |
| Interactive | `top` · `htop` |
| Per-CPU | `1` in `top` · `mpstat -P ALL 1` |
| Sort CPU / memory / time | `P` / `M` / `T` (`F6` in `htop`) |
| Tree | `V` in `top` · `F5` in `htop` |
| Full command | `c` in `top` · `p` in `htop` |
| Filter | `o` / `u` in `top` · `F4` in `htop` |
| Kill / renice | `k` / `r` in `top` · `F9` / `F7` `F8` in `htop` |
| Snapshot for tickets | `top -b -n 2 -d 1 -o %CPU \| head -n 20` (read second block) |
| One process / user | `top -p PID` · `top -u USER` · `top -H -p PID` |
| Top CPU / memory | `ps -eo pid,stat,%cpu,%mem,rss,comm --sort=-%cpu \| head` |
| Memory truth | `free -h` (`available`) · `smem -tk` · `/proc/PID/smaps_rollup` |
| Swap activity | `vmstat 1 5` (`si`/`so`) |
| Blocked I/O tasks | `ps -eo stat,pid,wchan:20,comm \| awk '$1 ~ /^D/'` |
| Pressure | `cat /proc/pressure/{cpu,memory,io}` |
| OOM kills | `journalctl -k \| grep -i oom` |
| Signals | `kill PID` (15) · `kill -9 PID` last resort |
| Priority | `nice -n 10 CMD` · `renice -n 10 -p PID` |

---

## Connections
- **Parent:** [[15 - Troubleshooting]]
- **Sibling Sub-Nodes:** [[Diagnosing System Issues]], [[Analyzing Disk Performance]], [[Network Troubleshooting]]
- **Related Spine Notes:** [[Listing / Finding Processes]], [[Uptime and Load]], [[Available Memory / Disk]]
