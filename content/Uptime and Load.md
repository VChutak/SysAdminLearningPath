---
title: "Uptime and Load"
parent: "[[06 - Server Review]]"
status: sub-node
difficulty: medium
tags: [devops, linux, uptime, load-average, cpu, iowait, psi, performance, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Uptime and Load (`uptime`, `w`, `/proc/loadavg` & PSI)

**Parent:** [[06 - Server Review]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **`uptime`** is usually the first command an admin runs on a slow or misbehaving server. In one line it tells you how long the system has been running, how many people are logged in, and the **load average**. Load average is one of the most **misunderstood** numbers in Linux. It's **not** a CPU percentage: it counts tasks that are **running or waiting for a CPU**, plus tasks stuck in **uninterruptible sleep (`D` state)**, which usually means waiting for disk or network storage. A high load can therefore mean "CPU is busy", "the disk is slow", or "an NFS server stopped answering". This note teaches you to read load correctly and find **which** resource is the bottleneck with `nproc`, `vmstat`, `top`, and **Pressure Stall Information (PSI)**.

> [!abstract] What you will be able to do after this note
> - Read `uptime`, `w`, `/proc/uptime`, and `/proc/loadavg` correctly
> - Interpret the 1/5/15-minute load averages **relative to the CPU count**, and tell rising from falling load
> - Separate **CPU**, **I/O**, **memory**, and **steal** (virtualization) problems with `vmstat`, `top`, `iostat`, `mpstat`, and PSI
> - Find **`D`-state** processes and understand why `kill -9` may not work on them
> - Check boot/reboot history, crashes, and whether a reboot is **required** for patches

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Identify CPU/memory intensive processes and kill processes*; *adjust process scheduling*; *manage tuning profiles* (`tuned`): load analysis is how you find what to act on (see [[07 - Process Management\|07 - Process Management]]) |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **5.5** Performance issues. Topics: Troubleshooting: high load, CPU/memory/IO bottlenecks, `uptime`, `top`, `vmstat`, `iostat`, `sar` |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes; **103.6** Modify process execution priorities. Topics: `uptime`, `top`, `free`, `w`; process priorities |
> | **LFCS** | Essential Commands: Monitor and troubleshoot system performance and services |

> [!warning] Exam tip
> On the RHCSA, the practical form of this topic is: *find the process using the most CPU or memory, and kill it or change its priority* (`top`, `ps --sort`, `kill`, `renice`), and *set the recommended tuned profile* (`tuned-adm recommend`/`profile`). Linux+ asks more "which tool / which column shows X" questions.

---

## 0. Set Up a Practice Area

You'll generate CPU, I/O, and memory load on purpose, then diagnose it.
```bash
sudo dnf install -y epel-release 2>/dev/null; sudo dnf install -y stress-ng sysstat   # RHEL (stress-ng is in EPEL on RHEL; Alma/Rocky: enable EPEL)
sudo apt install -y stress-ng sysstat                                                  # Ubuntu
sudo systemctl enable --now sysstat            # RHEL & Ubuntu: start collecting history for 'sar'
# Ubuntu: also set ENABLED="true" in /etc/default/sysstat if sar has no data
```
No `stress-ng`? `yes > /dev/null &` (one per CPU) creates CPU load; `kill %1 %2` stops it. Use a **VM**, not a shared server.

---

## 1. Anatomy of `uptime` & `/proc/loadavg`

> [!model] Mental model: load is a queue, not a percentage
> Picture a supermarket with one checkout per CPU. Load average is the number of people **at or waiting for** a checkout, plus (on Linux) people stuck waiting for storage. A load of 4 on a 4-CPU machine means every checkout is busy and nobody waits; a load of 8 means four people are always waiting. So load only means something **next to the CPU count** (`nproc`), and a high load with an idle CPU points at disks, not processors.

```layers
title: What Linux counts in the load average
running on a CPU | R, using a checkout ;; waiting for a CPU | R, in the run queue ;; waiting for storage | D, uninterruptible sleep
smoothed into three numbers | 1, 5 and 15 minute averages: compare with nproc
```

```bash
uptime
#  22:12:04 up 118 days, 14:37,  2 users,  load average: 6.42, 3.18, 1.45
#  └ clock  └ time since boot     └ logged-in sessions   └ 1 min, 5 min, 15 min
uptime -p          # up 16 weeks, 6 days, 14 hours, 37 minutes  (pretty)
uptime -s          # 2026-08-02 07:35:12   (boot time)
cat /proc/uptime   # 10248123.45 39012345.67  (seconds since boot; idle seconds summed over all CPUs)
```
The same load numbers appear at the top of `top`, `htop`, and `w`.

### What load average counts (Linux-specific)
At each moment the kernel counts:
- tasks **running** on a CPU,
- tasks **runnable** and waiting for a CPU (the run queue), and
- tasks in **uninterruptible sleep (`D`)**, usually waiting for disk, NFS, or other storage I/O.

Load average is a smoothed average of that count. Most other Unix systems count only CPU tasks; Linux includes `D` tasks, which is why **a server with an idle CPU can still have a load of 30** when its storage hangs.

### Reading the three numbers (1, 5, 15 minutes)
They're **exponentially damped moving averages**, not simple means: recent activity weighs more, and old activity fades gradually.
- **`6.42, 3.18, 1.45`** (1 min highest): load is **rising right now**.
- **`0.85, 2.90, 7.10`** (1 min lowest): there was a spike (backup job, traffic burst) that **is already fading**.
- **`4.0, 4.0, 4.0`**: a steady state. Whether that's fine depends on the CPU count.

### Always compare with the CPU count
```bash
nproc                                                     # logical CPUs available to you (threads)
lscpu | grep -E 'Model name|^CPU\(s\)|Thread|Core|Socket'
```
| CPUs | Load 4.00 means… |
| :--- | :--- |
| 1 vCPU | 4× more demand than capacity: things are queuing |
| 2 vCPUs | about 2× capacity: roughly 2 running, ~2 waiting (for CPU **or** I/O) |
| 4 vCPUs | fully busy, no queue |
| 32 vCPUs | lots of headroom (~12% busy) |

Rule of thumb: **load per CPU** (`load / nproc`) **below ~1** is usually fine; consistently **above 1** means work is waiting. That's only a starting point: because `D` tasks count too, a high load on an idle CPU points to **I/O**, not CPU (Section 2).

### `/proc/loadavg`
```bash
cat /proc/loadavg
# 6.42 3.18 1.45 3/418 29412
#                │  │    └── PID of the most recently created process
#                │  └─────── total number of tasks (processes + threads) on the system
#                └────────── tasks RUNNABLE at this instant (includes the 'cat' itself!)
```
Don't try to compare the instantaneous `3/418` to the 1-minute average: one is a snapshot, the other an average over time, and the runnable count doesn't include `D` tasks. To see blocked tasks right now, use `vmstat`'s **`b`** column or list `D` processes (Section 4).

**Practice:**

- [ ] Run `uptime`, `uptime -p`, `uptime -s`, `cat /proc/uptime`, `nproc`, and `cat /proc/loadavg`; compute load per CPU

---

## 2. Diagnosing *Why* Load Is High (`vmstat`, `top`, `iostat`, PSI)

### 2.1 `vmstat`: the one-screen overview
```bash
vmstat 1 5          # 5 samples, 1 second apart. The FIRST line is an average since boot: ignore it
vmstat -w 1         # wide output; Ctrl+C to stop
```
```text
procs -----------memory---------- ---swap-- -----io---- -system-- ------cpu-----
 r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st
 9  0      0 812344  10240 2201920    0    0     4    12 1802 2950 94  5  1  0  0
```
| Column | Meaning | Problem sign |
| :--- | :--- | :--- |
| **`r`** | Runnable tasks (running + waiting for CPU) | Consistently **> `nproc`** → CPU saturation |
| **`b`** | Tasks blocked in uninterruptible sleep (`D`) | Consistently **> 0** → I/O waits (disk, NFS) |
| **`si` / `so`** | Memory swapped in / out per second | Non-zero **and sustained** → RAM shortage (thrashing) |
| `bi` / `bo` | Blocks read / written per second | Context for I/O |
| **`us`** / **`sy`** | CPU % in user programs / in the kernel | High `us` → application CPU; high `sy` → syscalls, drivers, locking |
| `id` | Idle CPU % | |
| **`wa`** | % of time CPUs were idle **while** I/O was pending (iowait) | High → storage is slow for the workload |
| **`st`** | Steal: % of time the hypervisor gave your vCPU to someone else | > ~5–10% sustained → the host is overcommitted, or (AWS `t3`/`t4g`) CPU credits are exhausted |

> [!note] iowait is a hint, not a measurement of the disk
> `wa` is CPU **idle** time while some I/O was outstanding. On a busy CPU it can be 0 even if the disk is slow, and on many-core systems it's spread thin. Use `iostat -x` (device utilization and latency) or PSI to confirm an I/O problem.

### 2.2 `top` (and `htop`)
```bash
top                       # header: load, tasks (running/sleeping/stopped/zombie), %Cpu(s), memory
#   P = sort by CPU · M = by memory · 1 = per-CPU lines · H = show threads · k = kill · r = renice · q = quit
top -b -n 1 -o %CPU | head -20     # batch mode (scripts, tickets)
ps -eo pid,ppid,user,ni,%cpu,%mem,stat,etime,cmd --sort=-%cpu | head    # top CPU users, one-shot
```
The `%Cpu(s)` line has the same `us sy ni id wa hi si st` fields as vmstat.

### 2.3 Per-CPU, per-process, and per-disk views (sysstat)
```bash
mpstat -P ALL 1 3         # per-CPU: one core at 100% = single-threaded bottleneck
pidstat -u 1 5            # CPU per process over time
pidstat -d 1 5            # disk I/O per process
iostat -xz 1 5            # per device: r/s, w/s, r_await/w_await (ms latency), aqu-sz (queue), %util
sudo iotop -o             # (package iotop / iotop-c) processes doing I/O right now
```
In `iostat -x`: **high `r_await`/`w_await`** (latency in ms) and a growing **`aqu-sz`** mean the device can't keep up. `%util` near 100% is meaningful for single disks, but NVMe and RAID can handle many requests in parallel, so judge them by latency.

### 2.4 Pressure Stall Information (PSI): the modern answer
PSI measures **how much time tasks lose waiting** for CPU, memory, or I/O. That's exactly the question "is something being slowed down?" (systemd-oomd, Kubernetes, and Facebook's tooling use it.)
```bash
cat /proc/pressure/cpu /proc/pressure/io /proc/pressure/memory
# /proc/pressure/io:
# some avg10=42.17 avg60=31.02 avg300=12.40 total=8841234567
# full avg10=30.55 avg60=22.80 avg300=8.10  total=6123456789
```
- **`some`**: % of time (over the last 10 s, 60 s, 300 s) that **at least one** task was stalled on this resource.
- **`full`**: % of time **all** non-idle tasks were stalled at once: real lost throughput. (For CPU, `full` is shown on newer kernels but isn't meaningful system-wide.)
- **`total`**: cumulative stall time in microseconds (good for monitoring tools).
- Per service/cgroup: `cat /sys/fs/cgroup/system.slice/nginx.service/io.pressure`; `systemd-cgtop` shows resource use per unit.

> [!warning] PSI may be switched off on RHEL
> PSI exists since kernel 4.20. RHEL kernels (8, 9 and 10) ship it **compiled in but possibly disabled**: if `/proc/pressure/` doesn't exist, enable it with `sudo grubby --update-kernel=ALL --args="psi=1"` and reboot (see [[GRUB]]). Ubuntu 20.04+ has it enabled.

### 2.5 Quick triage matrix

| Symptom | Likely cause | Next step |
| :--- | :--- | :--- |
| High load, **`r` > `nproc`**, high **`us`** | Application using too much CPU (traffic spike, loop, GC storm, crypto mining malware) | `top` (P, H), `pidstat -u 1`, `ps --sort=-%cpu`; then fix, `renice`, limit with systemd (`CPUQuota=`), or scale |
| High load, high **`sy`** | Kernel work: many syscalls, interrupts, lock contention | `top` (per-CPU `1`), `mpstat`, `perf top` (Advanced) |
| High load, **`b` > 0**, high **`wa`**, CPU mostly idle | Slow or saturated storage, cloud volume throughput/IOPS limit, burst credits exhausted, hung NFS | `iostat -xz 1`, `iotop -o`, list `D` processes (Section 4), `findmnt -t nfs4`, `dmesg -T` for I/O errors |
| High load, **`si`/`so` sustained**, memory PSI high | RAM exhausted, swapping (thrashing) | `free -h`, `ps --sort=-%mem`, `journalctl -k \| grep -i oom` (see [[Available Memory / Disk]], [[Swap Space\|Swap]]) |
| High **`st`** | Hypervisor overcommitment / noisy neighbor / CPU credits | Cloud metrics (CPU credit balance), move to another host or instance type |
| One CPU at 100% (`mpstat`), others idle, load ≈ 1 | Single-threaded bottleneck | That process can't use more cores; tuning or a faster CPU |
| Load high, nothing obvious now | It's an average: the spike may be over | `sar -q` (history), `sar -u`, `journalctl --since` for that time |

---

> [!lab] Lab `load-culprit`: What is causing the load?
> After setup the load average climbs. Find the process burning the CPU (`uptime`, `top`, `ps --sort=-pcpu`), then the systemd service it belongs to (`ps -o unit=`, `systemctl status <pid>`). Write the service name to `/root/answers/culprit.txt`, stop it and disable it. The other services stay up.
>
> ```bash
> lab setup load-culprit
> lab shell
> lab check load-culprit
> ```
>
> - [ ] Lab `load-culprit` passed

**Practice:**

- [ ] During the test: `vmstat 1 5` (`r`, `us`), `top` (press `P`, `1`), `mpstat -P ALL 1 3`, `cat /proc/pressure/cpu`
- [ ] Start a CPU hog, find it with `ps -eo pid,%cpu,cmd --sort=-%cpu | head`, `renice +19` it, then `kill` it (RHCSA style)
- [ ] `stress-ng --hdd 2 --timeout 120s` (or `dd if=/dev/zero of=/var/tmp/big bs=1M count=4000 oflag=direct`); watch `vmstat` (`b`, `wa`, `bo`), `iostat -xz 1`, `pidstat -d 1`, `cat /proc/pressure/io`
- [ ] `stress-ng --vm 2 --vm-bytes 90% --timeout 60s` on a VM with swap; watch `si`/`so`, `free -h`, and `/proc/pressure/memory`; check `journalctl -k | grep -i oom` afterwards
- [ ] RHEL: if `/proc/pressure` is missing, enable PSI with `grubby --args="psi=1"` and reboot
- [ ] Start a container (`podman run -d --name t docker.io/library/alpine sleep 1000`), compare `podman exec t uptime` with `podman ps` STATUS

## 3. Sessions, Boot History, and Reboot Needs (`w`, `who`, `last`)

```bash
w                         # who's logged in: TTY, FROM (IP), LOGIN@, IDLE, JCPU/PCPU, WHAT (current command)
who -a                    # sessions plus boot time and run level
who -b                    # last boot time
loginctl list-sessions    # systemd's view of sessions (also shows graphical and SSH sessions)

last -x reboot shutdown | head        # reboot/shutdown history from /var/log/wtmp
last -n 10                            # recent logins (and 'still logged in')
journalctl --list-boots | tail        # each boot with its time range (needs a persistent journal)
journalctl -b -1 -e                   # end of the PREVIOUS boot's log: what happened before a crash?
```
- **Unclean shutdowns:** in `last -x`, a `reboot` entry without a preceding `shutdown` entry (or a `crash` line) suggests a crash, power loss, or hard reset. Confirm with the end of `journalctl -b -1` (an abrupt end with no shutdown messages), `journalctl -k -b -1 | grep -iE 'panic|oops|watchdog'`, the hypervisor/cloud console, and `kdump` crash dumps in `/var/crash` (Advanced).
- On some newer distributions `wtmp` is being replaced by **`wtmpdb`** (Y2038-safe); `last` keeps working through it, and `journalctl --list-boots` works everywhere with a persistent journal (see [[Checking Service Logs]]).

### Does this server need a reboot?
```bash
sudo dnf needs-restarting -r      # RHEL: "Reboot is required..." (kernel, glibc, systemd updated); exit code 1 = yes
sudo dnf needs-restarting -s      # services that should be restarted
cat /var/run/reboot-required 2>/dev/null; cat /var/run/reboot-required.pkgs 2>/dev/null   # Ubuntu
sudo needrestart -r l             # Ubuntu: list services/kernel needing restart (package needrestart)
uname -r; rpm -q kernel | tail -1                         # RHEL: running vs. newest installed kernel
uname -r; ls /boot/vmlinuz-* | tail -1                    # Ubuntu
```

**Practice:**

- [ ] Run `w` and `who -b`; open a second SSH session and see it appear; run `loginctl list-sessions`
- [ ] `stress-ng --cpu $(nproc) --timeout 120s &` (or `yes > /dev/null &` × nproc); watch `uptime` every 15 s (`watch -n 15 uptime`) and see the 1-minute value rise first and the 15-minute value lag
- [ ] `last -x reboot shutdown | head`, `journalctl --list-boots`, `journalctl -b -1 -e`
- [ ] RHEL: `dnf needs-restarting -r`; Ubuntu: check `/var/run/reboot-required` after a kernel update

---

## 4. What You Will Stumble Upon at Work (Container & Cloud Traps)

1. **Container `uptime` and `free` show the host.** Inside a [[Containers|Docker]] container or a [[Kubernetes Basics|Kubernetes]] pod, `uptime`, `/proc/loadavg`, and often `free` report the **node's** values, not the container's (containers share the host kernel). For a container's real uptime and usage: `podman ps` / `docker ps` (STATUS: `Up 3 hours`), `podman stats`, `kubectl top pod`, or the cgroup files (`/sys/fs/cgroup/cpu.stat`, `memory.current`, `cpu.pressure`). For a service: `systemctl show -p ActiveEnterTimestamp nginx`; for a process: `ps -o pid,etime,cmd -p PID`.
2. **`D`-state processes that won't die.**
   ```bash
   ps -eo pid,stat,wchan:32,cmd | awk '$2 ~ /^D/'           # STAT starts with D; WCHAN = kernel function it's waiting in
   cat /proc/PID/stack                                       # (root) kernel stack: shows nfs_, blk_, xfs_ ... functions
   ```
   Each `D` task adds about 1 to the load. They often **can't be killed** (`kill -9` waits until the I/O returns), because the kernel can't safely abandon the operation. Many NFS waits are "killable" on modern kernels, so `kill -9` sometimes does work. Real fix: restore the storage (bring the NFS server back, fix the SAN path, replace the disk), or `umount -f`/`-l` a dead NFS mount (see [[Mounts]]). Sometimes only a reboot clears them. The kernel logs `task ... blocked for more than 120 seconds` (hung task warnings) when this happens: `journalctl -k | grep -i 'blocked for more'`.
3. **Huge uptime is a patching problem, not an achievement.** A server up for 500 days is running a 500-day-old kernel, missing security fixes, unless **live patching** is in use (RHEL: `kpatch` / `kernel-livepatch` via `dnf`; Ubuntu: **Livepatch** with Ubuntu Pro (`pro enable livepatch`); third-party: TuxCare KernelCare). Even with live patches, regular maintenance reboots are normal practice (livepatches cover only critical fixes and not glibc/systemd). Also: nobody knows whether a server that hasn't rebooted in years will **come back up** after a reboot (see [[Mounts]] fstab traps).
4. **Load is high, but users don't notice.** A backup or `updatedb`/`man-db` job running at night with nice/ionice can push load up harmlessly. Combine load with **latency/errors of the actual service** before panicking.
5. **Cloud burstable instances** (AWS `t3`/`t4g`, Azure B-series): fine for days, then suddenly slow when CPU credits run out. It shows up as **steal** (`st`) and in the provider's credit metrics.
6. **Monitoring alerts on load.** Good alerts compare load to the CPU count (e.g. `node_load5 / count(node_cpu) > 2` in Prometheus) or use PSI, and they're combined with service health. Fixed thresholds like "load > 5" are noisy on big machines and too lax on small ones.

---

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `uptime`, `w`, `vmstat`, `top`, `free` | `procps-ng` (installed) | `procps` (installed) |
| `iostat`, `mpstat`, `pidstat`, `sar` | `sysstat` (`systemctl enable --now sysstat`) | `sysstat` (+ `ENABLED="true"` in `/etc/default/sysstat` on older releases) |
| `sar` history files | `/var/log/sa/saDD` | `/var/log/sysstat/saDD` |
| `htop`, `stress-ng`, `iotop` | **EPEL** (`htop`, `stress-ng`); `iotop` in base | Main repos |
| PSI | Kernel supports it; may need **`psi=1`** (RHEL kernels) | Enabled |
| Reboot needed? | `dnf needs-restarting -r` (`dnf-utils`/`yum-utils`) | `/var/run/reboot-required`, `needrestart` |
| Live kernel patching | `kpatch` (RHEL subscription) | Canonical Livepatch (Ubuntu Pro) |
| Performance tuning | **`tuned`** (`tuned-adm active/recommend/profile`): RHCSA | `tuned` available (not default); usually manual sysctl tuning |
| Crash dumps | `kdump` (`kexec-tools`), dumps in `/var/crash` | `linux-crashdump` (`kdump-tools`), `/var/crash` |
| Performance Co-Pilot | `pcp` (`pmstat`, `pmrep`; Cockpit graphs) | `pcp` available |

**Practice:**

- [ ] Run `stress-ng --cpu 1` and watch one core at 100% in `mpstat`
- [ ] Enable `sysstat`, wait a while, run `sar -q` and `sar -u` (and `sar -q -f /var/log/sa/saDD` for an earlier day on RHEL)
- [ ] RHEL: `tuned-adm active`, `tuned-adm recommend`, `sudo tuned-adm profile virtual-guest` (RHCSA)

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| "Load > 1 = overloaded" | Load **per CPU**, plus `vmstat`/PSI to find the resource | Load depends on CPU count and includes I/O waits |
| Judging I/O by `wa` alone | `iostat -x` latency (`r_await`/`w_await`) and **PSI io** | iowait is unreliable on multi-core systems |
| Watching `top` live for a past incident | `sar -q`/`sar -u` history, PCP, Prometheus/Grafana | The spike is usually over when you log in |
| Bragging about uptime | Regular patch reboots, live patching for urgent CVEs | Security |
| `last reboot` only | `journalctl --list-boots`, `journalctl -b -1` | More detail about what happened before a reboot |
| Manual sysctl tweaks from blog posts | `tuned` profiles (RHEL), systemd resource controls (`CPUQuota=`, `IOWeight=`) | Documented, reversible |
| `nice` only for CPU | `nice` + `ionice` (+ cgroup `IOWeight`) | Background jobs also compete for I/O |

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Reading load as a percentage.** It's a count of tasks, to compare with `nproc`.
> 2. **Ignoring the CPU count:** load 8 is a disaster on 2 CPUs and quiet on 64.
> 3. **Assuming high load = CPU problem.** Check `b`, `wa`, `iostat`, and PSI; it's often storage.
> 4. **Trusting the first line of `vmstat`/`iostat`** (it's the average since boot).
> 5. **Looking only at the 1-minute value**, instead of the trend across 1/5/15.
> 6. **Expecting `kill -9` to remove `D`-state processes.**
> 7. **Reading `uptime` in a container** and thinking it's the container's uptime.
> 8. **Panicking over brief spikes** caused by scheduled jobs; check what ran (`systemctl list-timers`, cron logs).
> 9. **Fixing load by killing processes** before understanding what they are (a database doing its job; a backup that will finish in 5 minutes).
> 10. **Not enabling `sysstat`**, so there's no history when you need it.

---

## 8. Self-Check Questions

> [!question]- 1. What does Linux load average count?
> Tasks running on a CPU, tasks waiting for a CPU, and tasks in uninterruptible sleep (`D`, usually waiting for I/O), averaged over 1, 5, and 15 minutes.

> [!question]- 2. Load is 6.0 on a 2-CPU and on a 16-CPU server. What does each mean?
> 2 CPUs: about 3× capacity, work is queuing. 16 CPUs: plenty of headroom. Always divide by `nproc`.

> [!question]- 3. What do `0.5, 3.0, 8.0` and `8.0, 3.0, 0.5` tell you?
> The first: load was high and is falling. The second: load is rising now.

> [!question]- 4. Load is 25 but `top` shows the CPU 95% idle. What's the likely cause, and how do you confirm it?
> Tasks in `D` state waiting for I/O (slow disk, hung NFS). Confirm with `vmstat` (`b`, `wa`), `iostat -x`, PSI io, and `ps -eo pid,stat,wchan,cmd | awk '$2 ~ /^D/'`.

> [!question]- 5. Which `vmstat` columns show CPU saturation, I/O blocking, swapping, and steal?
> `r` (vs. nproc) and `us`/`sy`; `b` and `wa`; `si`/`so`; `st`.

> [!question]- 6. Why ignore the first line of `vmstat 1 5`?
> It's the average since boot, not the current state.

> [!question]- 7. What does PSI `some avg10=40` for io mean?
> In the last 10 seconds, at least one task was stalled waiting for I/O 40% of the time.

> [!question]- 8. `/proc/pressure` doesn't exist on a RHEL 9 server. What do you do?
> Enable PSI with the kernel parameter `psi=1` (`grubby --update-kernel=ALL --args="psi=1"`) and reboot.

> [!question]- 9. Why can't you always kill a `D`-state process with `kill -9`?
> It's waiting inside the kernel for an I/O operation that can't be safely interrupted; the signal is handled only when the I/O returns.

> [!question]- 10. How do you check whether a server needs a reboot after updates?
> RHEL: `dnf needs-restarting -r`. Ubuntu: `/var/run/reboot-required` (and `needrestart`).

> [!question]- 11. How do you investigate what happened before an unexpected reboot?
> `last -x reboot shutdown`, `journalctl --list-boots`, `journalctl -b -1 -e` (and `-k` for kernel messages), the hypervisor/cloud console, and `/var/crash` if kdump is configured.

> [!question]- 12. Why is `uptime` misleading inside a container?
> Containers share the host kernel, so it shows the host's uptime and load. Use `podman ps`/`docker ps`, `kubectl`, or cgroup files.

> [!question]- 13. How do you see last night's load if you weren't logged in?
> `sar -q` (and `sar -u`) from sysstat history, or your monitoring system.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> The load calculation itself, profiling tools, cgroup controls, and crash dumps.

### A1. How the load average is calculated
Every 5 seconds the kernel samples the number of running + uninterruptible tasks (`n`) and updates each average: `load = load × e^(−5/T) + n × (1 − e^(−5/T))`, with `T` = 60, 300, 900 seconds. So after a sudden constant load of 4, the 1-minute value reaches about 63% (2.5) after one minute, not 4. That's why the 1-minute value lags reality by a bit, and the 15-minute value a lot. Threads count individually: one process with 40 busy threads contributes about 40.

### A2. Deeper CPU analysis
- `perf top` / `perf record -g -p PID` + `perf report` (package `perf`): which functions burn CPU, in the kernel or the application.
- `pidstat -w 1` (context switches per process) and `vmstat`'s `cs`/`in`: very high numbers suggest lock contention or too many threads.
- `top` fields `hi`/`si` (hardware/software interrupts): high `si` on one CPU often means network packet processing; `cat /proc/interrupts`, `irqbalance`.
- Run queue latency per task: `cat /proc/PID/schedstat` (2nd number = time waiting for a CPU); BPF tools `runqlat`, `offcputime` (bcc-tools / bpftrace) on both distros.

### A3. Deeper I/O analysis
- `iostat -x` columns: `r_await`/`w_await` (average ms per request, including queue time), `aqu-sz` (average queue length), `rareq-sz`/`wareq-sz` (average request size). Compare with what the device should deliver (cloud volume IOPS/throughput limits).
- `biolatency`, `biosnoop` (bcc-tools): per-I/O latency histograms and which process issued each I/O.
- `cat /proc/PID/io` (read/write bytes per process); `ionice -c3 -p PID` (idle I/O class for background jobs).

### A4. Controlling resource use with cgroups (systemd)
```bash
sudo systemctl set-property backup.service CPUQuota=50% IOWeight=50 MemoryHigh=2G   # persistent drop-in
sudo systemd-run --scope -p CPUQuota=25% -p IOWeight=10 tar czf /backup/x.tgz /data  # one-off command, limited
systemd-cgtop                                                                        # usage per slice/service
cat /sys/fs/cgroup/system.slice/backup.service/cpu.pressure                         # PSI per service
```
`systemd-oomd` (Ubuntu 22.04+ desktop default, Fedora) uses memory PSI to kill runaway cgroups **before** the kernel OOM killer has to act.

### A5. PSI triggers and monitoring
- Programs can register a **trigger** ("tell me when memory `some` stall exceeds 150 ms in any 1 s window") by writing to `/proc/pressure/memory` and polling it. That's how systemd-oomd and Android's lmkd work.
- Prometheus node_exporter exposes `node_pressure_*` metrics; Kubernetes (cAdvisor) exposes per-container PSI on newer versions.

### A6. Crash dumps and hung-task tuning
- **kdump:** a second kernel reserved in memory (`crashkernel=` parameter) boots on a panic and saves a memory dump to `/var/crash`. RHEL: `kexec-tools`, `systemctl enable --now kdump`, test with `echo c > /proc/sysrq-trigger` (**crashes the system!** lab only). Ubuntu: `linux-crashdump`, `kdump-config show`. Analyze with `crash` (needs debug symbols), or send to the vendor.
- `kernel.hung_task_timeout_secs` (default 120) controls the "blocked for more than" warnings; `kernel.hung_task_panic=1` makes the kernel panic (and kdump) on hung tasks, which some clusters use for fast failover.
- `kernel.panic=10` reboots automatically 10 seconds after a panic, common on cloud VMs.

**Practice:**

- [ ] Using the NFS lab from [[Mounts]]: stop the NFS server while the client runs `ls` on the share; see the `D`-state process with `ps … | awk '$2 ~ /^D/'`, the load rising on an idle CPU, and the `blocked for more than 120 seconds` kernel message

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Uptime & load | `uptime` · `uptime -p` · `uptime -s` · `cat /proc/loadavg` · `cat /proc/uptime` |
| CPU count | `nproc` · `lscpu` |
| Overview | `vmstat 1 5` (ignore line 1) · `top` (P, M, 1, H) |
| Top consumers | `ps -eo pid,user,%cpu,%mem,stat,etime,cmd --sort=-%cpu \| head` (`--sort=-%mem`) |
| Per CPU / process / disk | `mpstat -P ALL 1` · `pidstat -u 1` · `pidstat -d 1` · `iostat -xz 1` · `sudo iotop -o` |
| Pressure | `cat /proc/pressure/{cpu,io,memory}` · per service `/sys/fs/cgroup/…/*.pressure` |
| Enable PSI (RHEL) | `sudo grubby --update-kernel=ALL --args="psi=1"` → reboot |
| `D`-state tasks | `ps -eo pid,stat,wchan:32,cmd \| awk '$2 ~ /^D/'` · `journalctl -k \| grep -i 'blocked for more'` |
| History | `sar -q` · `sar -u` · `sar -r` (memory) · `sar -d` (disks) |
| Sessions | `w` · `who -a` · `who -b` · `loginctl list-sessions` · `last -n 10` |
| Reboots | `last -x reboot shutdown` · `journalctl --list-boots` · `journalctl -b -1 -e` |
| Reboot needed | RHEL `dnf needs-restarting -r` · Ubuntu `cat /var/run/reboot-required` · `needrestart` |
| Service / process uptime | `systemctl show -p ActiveEnterTimestamp UNIT` · `ps -o etime= -p PID` |
| Priority | `renice +10 -p PID` · `nice -n 19 CMD` · `ionice -c3 -p PID` |
| Tuning (RHEL) | `tuned-adm active` · `tuned-adm recommend` · `tuned-adm profile NAME` |
| Generate test load | `stress-ng --cpu N` · `--hdd N` · `--vm N --vm-bytes 80%` (add `--timeout 60s`) |

---

## Connections
- **Parent:** [[06 - Server Review]]
- **Sibling Sub-Nodes:** [[Authentication Logs]], [[Services Running]], [[Available Memory / Disk]]
- **Related Spine Notes:** [[07 - Process Management|07 - Process Management]], [[12 - Booting Linux]], [[16 - Containerization]]
