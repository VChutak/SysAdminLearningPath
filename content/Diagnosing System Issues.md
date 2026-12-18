---
title: "Diagnosing System Issues"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: hard
aliases:
  - "Diagnosing System Issues (Brendan Gregg's USE Method, 60-Second Triage & strace)"
tags: [devops, linux, rhcsa, linux-plus, troubleshooting, use-method, perf, strace, dmesg, sysadmin]
category: Linux Roadmap
verified: 2026-12-15
---

# Diagnosing System Issues (Brendan Gregg's USE Method, 60-Second Triage & `strace`)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node Scope & Production SRE Philosophy
> When paged into a degraded Linux server, disciplined SREs never run random commands—they follow **Brendan Gregg's 60-Second Linux Performance Checklist** and the **USE Method (Utilization, Saturation, Errors)** across every hardware/kernel subsystem (**CPU → Memory → Disk I/O → Network → Application Syscalls**), then drill down to the exact failing process with **`pidstat`** and **`strace`**.
>
> The senior-SRE layer is **understanding that the triage sequence is a search strategy, not a checklist to run by rote**. The ten commands are ordered so that each one either *confirms a hypothesis* or *eliminates a hypothesis*, and the point of running them in order is to reach a diagnosis in under a minute without disturbing the system state. The two failure modes of an undisciplined responder are **jumping to a tool** ("it's always the database") and **trusting a single metric** (`%util` at 100% on an NVMe array is not the same as a saturated HDD). The two failure modes of a *disciplined* responder are **skipping the "what changed" question** (the answer is often "nothing on this host — something upstream deployed") and **killing the process before capturing evidence** (`strace -p` for 10 seconds before `kill -9`, always). This note is about the search strategy, the modern observability signals (PSI, `perf`, eBPF) that extend the classic toolkit, and the failure signatures you will actually meet in a fleet.

> [!abstract] What you will be able to do after this note
> - Run the 60-second triage in order and say what each command rules in or out
> - Apply the USE method (utilization, saturation, errors) to CPU, memory, disk and network
> - Read PSI (`/proc/pressure/*`) and tell `some` from `full`
> - Use `strace` to find the missing file, refused connection or failed `exec`, and know its overhead
> - Pick between `strace`, `perf`, `perf trace` and `bpftrace`/bcc-tools
> - Recognise the common failure signatures: read-only remount, clock drift, SELinux AVC, FD and inode exhaustion, conntrack full, start-limit-hit

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective. Supports *diagnose and correct SELinux policy violations*, *identify CPU/memory intensive processes*, *locate and interpret system log files and journals* and *interrupt the boot process / troubleshoot* |
> | **CompTIA Linux+ (XK0-006)** | **5.2** Hardware, storage and OS issues; **5.5** Performance issues; **5.1** Monitoring. Topics: `vmstat`, `iostat`, `mpstat`, `sar`, `strace`, `dmesg`, OOM, read-only filesystem, inode exhaustion, time sync |
> | **LPIC-1 (v5.0)** | Not tested: system-wide performance analysis is LPIC-2 (topic 200, Capacity Planning). `dmesg` and `journalctl` appear in **101.2** and **108.2** |
> | **LFCS** | Essential Commands: Monitor and troubleshoot system performance and services; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

---

## 1. The 60-Second First-Responder Triage Sequence

> [!model] Mental model: for every resource: how busy, how queued, how broken
> The USE method turns "the server is slow" into a checklist. For each resource (CPU, memory, disk, network) ask three questions: **Utilisation** (how busy is it?), **Saturation** (is work queuing for it?), **Errors** (is it failing?). Saturation and errors usually explain more than utilisation does: a disk at 60% busy with a long queue hurts more than a CPU at 95% with nothing waiting.

Run these **10 commands in order** during the first minute of any incident—they cover 95% of root causes without altering system state:

```bash
uptime                                          # 1. Load average trend (1m vs 5m vs 15m)
dmesg -T -l err,crit,alert,emerg | tail -n 20   # 2. Kernel hardware errors, OOM kills, segfaults, filesystem read-only remounts
vmstat 1 5                                      # 3. System-wide CPU run queue (r), IO block (b), swap (si/so), iowait (wa), steal (st)
mpstat -P ALL 1 2                               # 4. Per-CPU core breakdown (spots single-threaded 100% core bottleneck!)
pidstat 1 3                                     # 5. Per-process CPU & involuntary context-switch breakdown
iostat -xz 1 2                                  # 6. Disk utilization (%util), queue depth (aqu-sz) & latency (r_await / w_await)
free -h                                         # 7. Available RAM (available vs buff/cache) & swap usage
sar -n DEV 1 2                                  # 8. Network interface throughput (rxkB/s, txkB/s) & packet drops
ss -s                                           # 9. Socket state summary (ESTABLISHED, SYN-RECV, TIME-WAIT, CLOSE-WAIT)
systemctl --failed                              # 10. Any crashed or degraded systemd services
```
*(Note: `vmstat`, `mpstat`, `pidstat`, `iostat`, and `sar` come from the **`sysstat`** package—install `sysstat` on every production Linux server!)*

### What Each Command Actually Answers
The one-line descriptions above say *what* each tool shows; the senior habit is knowing *what a suspicious reading means* and *what a normal reading rules out*:

**1. `uptime`** — the load-average trend, in the three time windows. The 1-minute value is "now," the 5-minute is "a few minutes ago," the 15-minute is "was it like this before I noticed." **A load average that is climbing (1m > 5m) is a different incident from one that is falling (1m < 5m), even at the same number.** The Linux-specific detail: load average counts **`D`-state processes** (uninterruptible sleep, usually waiting on I/O) alongside runnable ones. A load of 20 on a 4-core box is not necessarily CPU starvation — it can be 20 processes all waiting on a slow disk. This is why `vmstat`'s `r` and `b` columns are needed to separate the two, and why `uptime` alone is never a diagnosis.

**2. `dmesg -T -l err,crit,alert,emerg`** — the kernel's own error log, filtered to severity levels that matter. The kernel is the last witness before a hardware failure, an OOM, a filesystem remount, or a network link flap. The `-l` filter is critical: unfiltered `dmesg` is thousands of boot messages, most of them informational, and the signal is drowned. The `-T` (human timestamps) makes it readable but **can be wrong** — if the clock jumped during boot (common on VMs with no RTC), the `-T` timestamps can be misleading; `dmesg` without `-T` shows monotonic seconds since boot, which is always correct. For forensics on a boot that just happened, use `journalctl -k -b -1` (see [[Checking Service Logs]]).

**3. `vmstat 1 5`** — the five-column triage in one line. `r` = runnable (CPU saturation if `r > nproc`); `b` = blocked (`D`-state, IO or uninterruptible sleep); `si`/`so` = swap in/out (sustained non-zero is memory pressure); `wa` = iowait (CPU waiting on disk, but **`wa` is a *symptom*, not a diagnosis** — the CPU is idle because the disk is slow, and the tool to find *which* disk is `iostat`); `st` = steal (only meaningful on VMs — the hypervisor is giving your vCPU time to *another* guest, which is not your problem to fix).

**4. `mpstat -P ALL 1 2`** — per-core. On a 16-core box with `vmstat` showing `us=100`, the *system* is fully utilized, but `mpstat` reveals whether it is one core pinned at 100% (a single-threaded workload — often the actual app doing serial work) or all cores at 100% (a genuinely parallel workload that needs more CPU). The two have different fixes: the first is "the app is single-threaded and needs profiling," the second is "add capacity." `mpstat` is what tells them apart.

**5. `pidstat 1 3`** — per-process. The `%CPU` column is the obvious one; the `cswch/s` (voluntary context switches) and `nvcswch/s` (involuntary context switches) columns are the underrated ones. A process with **high involuntary context switches** is being preempted by the scheduler — it wants to run but the CPU is taken — which is the signature of CPU contention. A process with **high voluntary context switches** is blocking on I/O or locks — the signature of IO contention or lock contention. The two have completely different fixes, and `pidstat` is the cheapest way to tell them apart.

**6. `iostat -xz 1 2`** — the disk layer, covered in detail in [[Analyzing Disk Performance]]. The two things this command answers for *triage* (as opposed to diagnosis): `%util` (is any device saturated?) and `await` (are the requests slow?). A `%util` of 100 with a healthy `await` is a *busy* disk that is keeping up; a `%util` of 40 with a 100ms `await` is a *stuck* disk that is barely working. The triage rule: **`await` matters more than `%util`**.

**7. `free -h`** — memory. The column that matters is **`available`**, not `free` (the kernel uses spare RAM as page cache, which is reclaimable and not "used"). The rule from [[Available Memory / Disk]]: `available` below 5–10% of total is the pressure threshold; `available` at 30%+ with high `used` is healthy (the used is cache). Swap `used` is only meaningful **with** `si`/`so` from `vmstat` — swap that was used hours ago and not growing is not a problem; swap with sustained `si`/`so` is.

**8. `sar -n DEV 1 2`** — network throughput per interface, in packets and bytes. The triage question is "are we near the link speed?" (`rxkB/s` × 8 vs. the interface's Mbps). A 1Gbps link at 950Mbps is saturated; a 10Gbps link at 950Mbps is using 10% and the network is not the bottleneck. `sar` also shows `rxdrop/s` and `txdrop/s` (kernel-level drops — a full socket buffer or a full ring buffer) and `rxfifo/s` / `txfifo/s` (NIC ring buffer overruns — the CPU is not draining the NIC fast enough). The drop counters are the ones that matter for "the network is slow" tickets.

**9. `ss -s`** — the socket state summary, in one line. `estab` (established connections), `timewait` (normal, from closed connections — the count that is "too high" is the one that keeps climbing while connections are not being served), `closed` / `orphaned` (sockets with no process — usually a leak). `SYN-RECV` (half-open connections) is the classic SYN flood signature, but it is also the signature of a backend that is down — clients keep retrying, the kernel holds the half-open state waiting for the accept queue, and the accept queue fills. The two have the same symptom and completely different fixes.

**10. `systemctl --failed`** — the service layer. The simplest command in the list, and the one that catches "the application is not the problem, the application is *down*." A failed unit shows here even if the rest of the host is healthy. The follow-up is `systemctl status <unit>` and `journalctl -u <unit> --since "10 minutes ago"` (see [[Checking Service Status]] and [[Checking Service Logs]]).

### The Order Matters: Why This Sequence and Not Another
The order is not arbitrary — it is **broadest to narrowest**, with each step narrowing the search space based on the previous step's answer:

1. **`uptime`** — is the system under stress at all? If load is normal, most of the rest is confirmation, not diagnosis.
2. **`dmesg`** — did the kernel record anything catastrophic? A hardware error, an OOM, a filesystem remount is *usually* the whole story, and everything after is confirmation.
3. **`vmstat`** — is the stress CPU, memory, IO, or steal? This is the single most informative command in the list, because it splits the four subsystems in one line.
4. **`mpstat`** — if CPU, is it one core or all cores?
5. **`pidstat`** — if CPU, *which process*, and is it contended (involuntary) or blocking (voluntary)?
6. **`iostat`** — if IO, is it saturation or latency?
7. **`free`** — if memory, is it available or pressure?
8. **`sar`** — if network, is it bandwidth or drops?
9. **`ss`** — if connections, is it the accept queue or the established count?
10. **`systemctl --failed`** — is the application even running?

A skilled responder runs all ten because the *first minute* is the cheapest minute to gather data, and the data is what postmortems are built from. Stopping at step 3 when `vmstat` looks normal is a common way to miss a network issue that `sar` would have caught.

### The "What Changed?" Question Is Step Zero
Before the ten commands, ask: **what changed in the last hour?** The question is not in the list because it cannot be a command, but it is the highest-value question in the triage:

- **On this host:** `last -ai | head` (recent logins), `journalctl --since "1 hour ago" -p err`, `ls -lt /etc | head` (recent config changes), `systemctl list-units --state=failed` (failed units; `systemctl` has no time filter, so pair it with `journalctl -p err --since "1 hour ago"`).
- **In the fleet:** the deploy log, the cloud provider's status page, the load balancer's metrics, the DNS resolver's status.
- **In the change management system:** any ticket open for the last 2 hours, on any related host.

The most common postmortem finding is not "the tool would not have caught it" — it is "the change that caused it was made 10 minutes before, and nobody looked at the change log." Making the change log the *first* place to look is the single highest-leverage habit in incident response.

---

## 2. Brendan Gregg's USE Method Matrix

For every resource (**CPU, Memory, Disk, Network**), systematically measure **Utilization**, **Saturation**, and **Errors**:

| Subsystem | **Utilization** *(How busy?)* | **Saturation** *(Queue / Waiting?)* | **Errors** *(Failures?)* |
| :--- | :--- | :--- | :--- |
| **CPU** | `mpstat -P ALL 1` (`100% - %idle`) | `vmstat 1` (`r > nproc`), `/proc/pressure/cpu` | `dmesg -T` (MCE hardware/thermal throttle) |
| **Memory** | `free -h` (`available`), `ps --sort=-rss` | `vmstat 1` (`si`/`so > 0`), `/proc/pressure/memory` | `dmesg -T \| grep -i oom` (OOM Killer) |
| **Storage I/O** | `iostat -xz 1` (`%util`, `r/s + w/s`) | `iostat -xz 1` (`aqu-sz`, `r_await`/`w_await`), `/proc/pressure/io` | `dmesg -T` (`I/O error`, `remounting read-only`) |
| **Network** | `sar -n DEV 1` (`rxkB/s`, `txkB/s` vs link speed) | `ss -s` (`SYN-RECV`), `netstat -s` / `nstat` retransmits | `ip -s link` (`RX/TX dropped`, `errors`) |

### The Three Metrics, and Why Each Alone Is Misleading
The USE Method's core insight is that **utilization, saturation, and errors are three different questions**, and a resource can be failing on one while looking fine on another:

- **Utilization** answers "what fraction of time is this resource doing work?" It is the easiest to measure and the easiest to misinterpret. A disk at 100% `%util` is not necessarily the bottleneck if `await` is low (it is busy, but each request is fast). A CPU at 50% utilization may be the bottleneck if it is one core pinned at 100% while 15 cores are idle (`mpstat` is what tells you).
- **Saturation** answers "is there a queue, and is it growing?" This is the metric that actually correlates with user-visible latency, because a request that is queued is not being served. **Saturation is the metric to alarm on**, not utilization — a 100%-utilized resource that never queues is healthy (it is fully used but keeping up); a 40%-utilized resource with a growing queue is on fire (it is refusing to keep up).
- **Errors** answers "is anything failing?" These are usually visible in `dmesg`, `sar`, or the application's logs, but the errors that *matter* are the ones that are being *retried* (a TCP retransmit, a filesystem read that succeeded on the second attempt) — those do not surface as user-visible errors until they happen too often, and the intermediate state is pure saturation with no errors.

### PSI (Pressure Stall Information): the Modern Saturation Signal
The `vmstat`/`iostat`/`ss` metrics are indirect — they measure work or queues, and the responder infers saturation from them. **PSI** (Linux 4.20+, `CONFIG_PSI=y`) is *direct* — the kernel measures how often tasks are actually **stalled** waiting for a resource, and exposes it as a percentage:

```bash
# The three pressure files:
cat /proc/pressure/cpu
cat /proc/pressure/memory
cat /proc/pressure/io

# Output format:
# some avg10=0.42 avg60=1.13 avg300=2.04 total=123456789
# full avg10=0.00 avg60=0.08 avg300=0.15 total=98765432
```

The two lines mean:

- **`some`** — the percentage of time at least one task was stalled waiting for this resource. "Someone is waiting."
- **`full`** — the percentage of time **all** runnable tasks were stalled. "The whole system is stopped."

The rolling windows (`avg10`/`avg60`/`avg300` are 10-second, 60-second, and 300-second exponentials) and `total` (cumulative microseconds) are the same shape as the load average — a *trend*, not a snapshot.

The interpretation that matters:

| Reading | Meaning | Action |
| :--- | :--- | :--- |
| `some avg60 < 1%`, `full` near 0 | Healthy; some queueing is normal | No action |
| `some avg60` 1–10%, `full` < 1% | Real pressure on one resource, but the system is not stalling | Investigate the resource; the workload is fitting |
| `some avg60 > 10%` or `full avg60 > 1%` | **The workload is waiting** — this is the saturation signal | Add capacity or reduce load on this resource |
| `full avg60` climbing | Cascading stall — the system is barely making progress | Page-worthy; the incident is active |

PSI is the metric that **systemd** uses for `MemoryPressure=` conditions and that **systemd-oomd** uses to decide when to kill a service (see [[Available Memory / Disk]] §5). It is also what `cgroup v2` exposes per-cgroup, so the *same* signal is available at the system level and per-container / per-unit level:

```bash
# Per-service (cgroup v2):
cat /sys/fs/cgroup/system.slice/orders-api.service/memory.pressure
cat /sys/fs/cgroup/system.slice/orders-api.service/io.pressure
cat /sys/fs/cgroup/system.slice/orders-api.service/cpu.pressure
```

The unit `memory.pressure` file has the same `some`/`full` format as the system-level file, so a monitoring agent can scrape per-unit pressure without any per-application instrumentation. This is the biggest observability improvement in cgroups v2 over v1, and it is the metric that modern platform teams alarm on.

### The Bottleneck Triangulation Method
For any subsystem, the diagnosis is a matter of **triangulating** three signals: utilization, saturation, and the *specific* error counters. The pattern, applied to each subsystem:

**CPU:**
- High `us` (user) with low `sy` (system) → the application itself is doing work.
- High `sy` with low `us` → the application is making expensive syscalls (a lot of small I/O, a lot of `mmap`/`munmap`, a lot of context switches).
- High `wa` (iowait) → the CPU is idle waiting on disk, and the disk is the bottleneck, not the CPU.
- High `st` (steal) on a VM → the hypervisor is oversubscribed, and adding vCPUs to the guest may not help.
- `mpstat` shows one core at 100% and the rest idle → a single-threaded bottleneck (the application, or a single-threaded kernel operation like a huge `free` page coalescing).
- `mpstat` shows all cores at 100% → the workload is parallel and the host needs more CPU.

**Memory:**
- `available` low, `si`/`so` non-zero, `free` low → genuinely under memory pressure, and the fix is more RAM or less workload.
- `available` low, `si`/`so` zero, `free` non-zero → **this is fine.** The kernel is using RAM as page cache, and it will reclaim it under pressure. This is the most common false alarm in memory monitoring.
- `MemAvailable` low, `Dirty` high, `Writeback` high → the memory is fine, the *disk* is slow and the kernel cannot flush dirty pages. Fix the disk; the memory will recover.
- `/proc/pressure/memory` `full` climbing → the system is actually stalling on memory. This is the only metric that should page on memory.

**Disk I/O:**
- `%util` at 100, `await` low → busy but healthy; do not "fix" it.
- `%util` low, `await` high, `aqu-sz` climbing → the disk is slow, not busy. Likely cloud-provider throttling, SAN congestion, or failing hardware.
- `await` climbing with `w/s` high and `wareq-sz` small → write IOPS saturation (random writes), typically a database or a log-heavy workload.
- `await` climbing with `w/s` moderate and `wareq-sz` large → throughput saturation, typically a backup or a streaming write.

**Network:**
- `rxkB/s` near link speed, `rxdrop/s` > 0 → saturated link with kernel drops; the receiver cannot drain the NIC.
- `rxkB/s` near link speed, `rxdrop/s` = 0 → the link is saturated but the receiver is keeping up; the bottleneck is the *source* (or the middle).
- `rxkB/s` well below link speed, application reports slow → latency, not bandwidth. `ping`/`mtr` and `ss -i` (RTT) are the tools.
- `ss -s` shows high `time-wait` → normal after a lot of short-lived connections; the fix is connection pooling, not tuning.
- `ss -s` shows high `SYN-RECV` → the application is not `accept()`-ing fast enough, or the accept queue is full (`net.core.somaxconn`), or the backend is dead.

The output of triangulation is not a number — it is a *hypothesis* that the next tool will test. "The CPU is not the problem because `mpstat` shows 14 idle cores; the disk is not the problem because `await` is 0.4ms; the memory is not the problem because `available` is 20 GB and PSI is at 0; therefore the problem is in the network or the application, and the next step is `ss` and `strace`." This is the reasoning that turns a list of commands into a diagnosis.

---

## 3. Tracing Misbehaving Processes Live with `strace` & `lsof`

When a binary crashes silently, hangs on startup, or returns generic `Permission denied` / `Connection refused` errors without helpful logs, attach **`strace`** to observe the exact Linux kernel system calls (`openat`, `connect`, `read`, `write`, `statx`) it makes in real time:

```bash
# 1. Trace ONLY file-open syscalls (-e trace=file) to see which config/cert path a failing binary tries to read!
strace -f -e trace=file /usr/sbin/nginx -t 2>&1 | grep -E "ENOENT|EACCES"

# 2. Attach to an ALREADY running hung PID (-p) with timestamps (-t) and string preview (-s 128):
sudo strace -t -s 128 -p 18492

# 3. Profile syscall latency & failure counts (-c = summary table) for 10 seconds on a slow process:
sudo timeout 10 strace -c -p 18492
```
*(Safety warning: `strace` pauses the target process twice per syscall via `ptrace`, adding heavy latency overhead—use it for brief 5–10 second surgical diagnostics on single worker PIDs, never long-term on high-throughput production databases! For zero-overhead production tracing, use **eBPF / `bpftrace`**.)*

### What `strace` Actually Shows, and What It Cannot Show
`strace` shows **system calls** — the boundary between user space and the kernel. Every `open`, `read`, `write`, `connect`, `mmap`, `futex`, `clone`, `execve`, `stat`, `chmod`, and ~350 other syscalls the process makes, with arguments and return values. It does **not** show:

- **User-space function calls** — a call to `memcpy` or `malloc` or `strlen` inside the process is invisible to `strace`. For those, `ltrace` (library calls) or `perf` (CPU profiling) are the tools.
- **Kernel-internal work** — the syscall returns when the kernel is done, and `strace` shows the total time. A `read` that took 50ms because the disk was slow, versus one that took 50ms because the process was scheduled out, look identical in `strace`. `strace -T` adds the syscall duration, which helps distinguish "the syscall was slow" from "the process was doing work between syscalls."
- **Time spent in the application** — `strace` shows the syscalls and the gaps between them, which is *almost* the application's work, but only almost. A process that is `sleep()`-ing in userspace (`nanosleep` is a syscall; a busy loop is not) shows either a `nanosleep` (obvious) or a gap with no syscalls (busy work).

The practical consequence: `strace` is the right tool for **"the process is talking to the kernel and I need to see what it is asking for"** — missing files, permissions, network connections, `exec` failures. It is the *wrong* tool for **"the process is slow and I need to know where the CPU time goes"** — that is `perf top`, `perf record`, or a flame graph.

### The `strace` Flag Vocabulary
The three examples in the scope use six flags; the ones you will actually use in triage, and what each does:

| Flag | Effect | When to use |
| :--- | :--- | :--- |
| `-p <pid>` | Attach to a running process | The process is already running and hanging |
| `-f` | Follow forks and threads | The process is multi-process/multi-threaded (nearly always) |
| `-e trace=<set>` | Filter to a class of syscalls | `-e trace=file` for file opens, `-e trace=network` for network, `-e trace=%process` for fork/exec |
| `-e trace=<syscall>,<syscall>` | Filter to specific syscalls | `-e trace=openat,connect,execve` |
| `-e signal=<sig>` | Show signal deliveries | To see `SIGSEGV`, `SIGTERM`, etc. |
| `-t` / `-tt` / `-ttt` | Timestamps (relative / microseconds / epoch) | Correlate with logs and other hosts |
| `-T` | Syscall duration | Find *which* syscall is slow |
| `-s <n>` | String preview length (default 32) | `-s 256` or `-s 4096` for long paths/buffers |
| `-y` | Decode FDs to paths | Show which file each `read`/`write` targets |
| `-yy` | Decode FDs to paths + socket details | Network diagnoses |
| `-o <file>` | Write to a file instead of stderr | For post-processing or attaching via `script` |
| `-c` | Summary only (counts and times) | "Which syscalls dominate" |
| `-C` | Summary *and* per-syscall wall time | Same, with more detail |
| `-k` | Stack trace on every syscall (needs `libunwind`) | "Where in the code is this syscall made" |
| `-q` | Quiet: suppress exit status lines | Cleaner output for scripts |

The `-e trace=file` filter in the first example is the most commonly useful of all: it shows every `openat`, `stat`, `lstat`, `access`, `execve`, `chdir` — in other words, every filesystem path the process touches. The `| grep -E "ENOENT|EACCES"` narrows to the ones that *failed*, which is where the answer is when a service "cannot read its config."

### Reading `strace` Output Correctly
The output format is dense. A typical line:

```
openat(AT_FDCWD, "/etc/ssl/certs/ca-certificates.crt", O_RDONLY|O_CLOEXEC) = 3
 │         │            │                               │                  │  └─ return: FD 3 (success)
 │         │            │                               │                  └─ the flags the program passed
 │         │            │                               └─ the path
 │         │            └─ (relative to CWD, the modern form)
 │         └─ "at CWD" — the directory the path is relative to
 └─ the syscall name
```

The **return value is the diagnosis**. A negative return is an errno (`-1 ENOENT`, `-1 EACCES`, `-1 ECONNREFUSED`, `-1 ETIMEDOUT`), and the errno name is the actual error the kernel reported. The `= 3` form means success with return value 3 (usually a file descriptor). The `= ?` form means the syscall was interrupted (`ERESTARTSYS`, typically by a signal) and is being retried. The `= 0` form for `write` means "wrote zero bytes" — which is not an error but is also not progress (a zero-byte read at EOF, a zero-byte write to a closed socket).

The **`<unfinished ...>` / `<... resumed>`** pattern is the multi-threaded form: a syscall that blocks (a `read` on a slow socket) shows as `<unfinished>` for one thread while other threads' output interleaves, then `<... read resumed>` when it returns. With `-f`, the interleaving is normal and does not mean anything is wrong — it is the kernel tracing all the threads of the process at once.

### The `strace` Patterns You Will Actually Use
The three patterns in the scope cover the most common cases; the following are the ones worth memorizing because they answer a specific question:

```bash
# Which file is this process failing to open? (the "missing config" case)
sudo strace -f -e trace=file -p <pid> 2>&1 | grep -E 'ENOENT|EACCES'

# Which network address is it trying to connect to? (the "connection refused" case)
sudo strace -f -e trace=network -p <pid> 2>&1 | grep -E 'connect|ECONNREFUSED|ETIMEDOUT'

# Why did this binary fail to exec? (the 203/EXEC case from systemd)
strace -e trace=execve /usr/sbin/nginx -t
# Look for "execve("/usr/sbin/nginx", ...) = -1 ENOENT" (missing) or "= -1 EACCES" (not executable)

# Which syscalls is the process spending the most time in?
sudo timeout 10 strace -c -p <pid>
# Output is a table: % time, seconds, usecs/call, calls, errors, syscall name

# Which signals is the process receiving, and from whom?
sudo strace -e trace=signal -p <pid>
# Look for "--- SIGSEGV {si_signo=SIGSEGV, ...} ---" (crash) or "--- SIGTERM ... ---" (being killed)

# What is the process doing while it is "hung"? (the D-state case)
sudo strace -p <pid> 2>&1 | head -20
# If nothing is printed, the process is in uninterruptible sleep (D), waiting on I/O —
# strace cannot attach until it returns, and the answer is in /proc/<pid>/stack and iostat
```

The last pattern is the most important for the "the process is hung" ticket: **if `strace -p` attaches successfully and shows syscalls, the process is running; if it attaches and shows nothing for seconds, the process is in `D`-state and the problem is I/O; if it fails to attach at all, the process is in a state the kernel will not let you trace** (`SIGKILL`-able but not `ptrace`-able, e.g., some hardened containers). The three cases have completely different diagnoses, and knowing which you have is half the answer.

### The Overhead, Precisely
The scope's warning says "heavy latency overhead" — the actual mechanism is:

- Each syscall the traced process makes is stopped twice (on entry and on exit), and at each stop the kernel switches to the tracer via `ptrace`. The syscall itself runs only once.
- The tracer (the `strace` process) then reads the syscall details from the kernel, formats them, and prints them.
- The traced process is **stopped** at each syscall boundary, in the kernel, waiting for the tracer to resume it.

For a process doing 10,000 syscalls/second (a busy web server), this can turn a 1ms response into 100ms+ — the process is being stopped 20,000 times per second (entry and exit), and each stop-and-resume is on the order of microseconds but adds up. A process doing 10 syscalls/second is barely affected. The rule of thumb:

- **Fine for:** startup diagnosis, single-file operations, short runs (seconds), a single worker of a multi-worker service.
- **Dangerous for:** high-throughput production, any process on the critical path of a live incident, long-running traces.
- **Never for:** "I'll just leave it running to see if it happens again." `strace` logs grow unboundedly, and the target process is permanently slowed.

The production-safe alternative is **eBPF** (see below), which does not use `ptrace`, does not stop the process, and runs at kernel-level overhead (~1% or less).

### `ltrace`: Library Calls vs. Syscalls
`strace` shows syscalls (the kernel boundary); **`ltrace`** shows **library calls** (the boundary between the application and `glibc`). The distinction matters because many "slow" or "failing" operations are library-level, not kernel-level:

```bash
# Which library function is the process calling?
ltrace -p <pid>

# Which malloc/free is leaking? (a common use)
ltrace -e 'malloc+free' -p <pid>

# Which OpenSSL function is failing? (for TLS issues)
ltrace -e '@libssl*' -p <pid>
```

`ltrace` is less commonly installed than `strace` (it is often a separate package, and it does not work on statically-linked binaries). It is also more invasive than `strace` — library calls happen far more often than syscalls, so the overhead is higher, and the tracing is more likely to change the behavior (Heisenbug). For the "the process is failing in a specific library" case, `ltrace` is the right tool; for "the process is making syscalls it should not," `strace` is.

### `perf`: the CPU Profiler
When the question is **"where is the CPU time going?"**, `strace` is the wrong tool — it shows the kernel boundary, not the code that is running. **`perf`** is the sampling profiler that answers this question:

```bash
# A live top-like view of which functions are consuming CPU:
sudo perf top

# Record a profile for 10 seconds, then generate a report:
sudo perf record -F 99 -g -p <pid> -- sleep 10
sudo perf report

# A flame graph (the visual form, requires the FlameGraph scripts):
sudo perf record -F 99 -g -p <pid> -- sleep 30
sudo perf script | stackcollapse-perf.pl | flamegraph.pl > /tmp/flame.svg
```

The `-F 99` is the sampling frequency (99 Hz rather than 100 Hz, so the samples do not run in lockstep with periodic 100 Hz timers and over-sample whatever those timers trigger). `-g` records call stacks. The output is the *distribution* of CPU time across functions, which is the answer to "the process is at 100% CPU and I do not know why."

`perf` is the correct tool for the "the application is slow" case, and `strace` is the correct tool for the "the application is failing" case. They are complementary, not competing.

### `perf trace`: `strace` Without the Overhead
`perf trace` is `perf`'s implementation of syscall tracing, using tracepoints (kernel-level instrumentation) rather than `ptrace`. It has overhead comparable to a normal `perf` sample (i.e., a few percent), not the 10–100× of `strace`:

```bash
sudo perf trace -p <pid>
sudo perf trace -e openat,connect -p <pid>
sudo perf trace --duration 10
```

The output format is similar to `strace` (syscall name, args, return value, duration) but the mechanism is different, and the overhead is low enough to use on a production process. The trade-off: `perf trace` does not show the *content* of the syscalls as richly (`strace -s 256` shows the full path; `perf trace` truncates by default), and some `strace` features (`-c` summary, `-k` stack traces) are not available or work differently. For "I need to see syscalls on a live production process," `perf trace` is the right tool; `strace` is for the case where the process is already broken and you can afford the slowdown.

### `bpftrace`: the Modern Zero-Overhead Tracer
For production tracing without the `strace` overhead, the modern answer is **eBPF** — a kernel VM that runs sandboxed programs on kernel events (syscalls, function entry/exit, tracepoints, kprobes) without `ptrace`, without stopping the target, and at overhead proportional to the *number of events you actually care about*:

```bash
# A one-line bpftrace program that counts syscalls by process:
sudo bpftrace -e 'tracepoint:syscalls:sys_enter_* { @[comm] = count(); }'

# Which files are being opened by a specific process, with the command line:
sudo bpftrace -e 'tracepoint:syscalls:sys_enter_openat /pid == 18492/ { printf("%s %s\n", comm, str(args->filename)); }'

# Syscall latency histogram for a specific process (record the start time on entry, measure on exit):
sudo bpftrace -e 'tracepoint:raw_syscalls:sys_enter /pid == 18492/ { @start[tid] = nsecs; }
  tracepoint:raw_syscalls:sys_exit /@start[tid]/ { @ns = hist(nsecs - @start[tid]); delete(@start[tid]); }'

# Every process exec with args and user (the "what is running" question):
sudo bpftrace -e 'tracepoint:syscalls:sys_enter_execve { printf("%s -> %s\n", comm, str(args->filename)); }'
```

The `bcc-tools` package ships **canned** eBPF tools that are one-line answers to common questions:

| Tool | Answers |
| :--- | :--- |
| `execsnoop` | Every new process, with args — catches short-lived processes that `ps` misses |
| `opensnoop` | Every `open()` — the `strace -e trace=file` replacement, zero overhead |
| `biolatency` | I/O latency histogram per block device — the `iostat await` equivalent, per-request |
| `biosnoop` | Every I/O with the responsible process, PID, and latency — "which process is doing the slow reads" |
| `tcpconnect` | Every TCP connection attempt, with source, dest, and result |
| `tcpaccept` | Every accepted connection |
| `tcpretrans` | Every TCP retransmit, with the reason |
| `runqlat` | Run queue latency histogram — the "how long do tasks wait for CPU" answer |
| `runqlen` | Run queue length over time — the "when is the CPU contended" answer |
| `offcputime` | Off-CPU time by stack — "what is the process waiting on" |
| `cachestat` | Page cache hit/miss stats — the memory/cache pressure view |
| `profile` | CPU stack sampling — the `perf top` alternative |

The tools are *the* answer to "I need production tracing without the `strace` overhead," and they are what modern SRE teams install on every host. The `bio*` family in particular answers the question `iostat` cannot: *which process* is doing the slow I/O, and *what file* is it touching.

The install is one command per distro:

```bash
# RHEL 9:
sudo dnf install bcc-tools bpftrace
# Ubuntu:
sudo apt install bpfcc-tools bpftrace
```

The kernel side requires `CONFIG_BPF` and `CONFIG_BPF_SYSCALL` (present on all mainstream kernels since 4.x) and typically `CAP_BPF` or root. `kernel.unprivileged_bpf_disabled` is set to 1 or 2 on most distributions, which blocks non-root eBPF, which is why the tools are run as `sudo`.

### `strace` vs. `perf` vs. `bpftrace`: a Decision Rule
The three tools overlap but answer different questions:

- **`strace`** — "what syscalls is this process making, with full details?" The right tool when the process is already broken, the diagnosis needs the *content* of the syscalls (the actual path, the actual socket address), and the process can afford to be slowed down. Startup diagnosis, single-file operations, single-worker diagnosis.
- **`perf trace`** — "what syscalls, on a production process, without the overhead?" The `strace` alternative when the process cannot be slowed.
- **`perf top` / `perf record`** — "where is the CPU time going?" A CPU profiling question, not a syscall question.
- **`bpftrace` / `bcc-tools`** — "which *other* processes are involved, and what are their syscalls and latencies?" The zero-overhead production tracing tool for fleet-scale diagnosis, and the only option for "which process is doing this I/O" when the process is not known in advance.
- **`ltrace`** — "which library function is failing?" A narrower question than `strace`, and a less common one.

The senior habit is to reach for `strace` *first* (it is installed everywhere, it is simple, and the overhead is acceptable for a 10-second capture) and to graduate to `bpftrace`/`bcc-tools` for production, sustained, or fleet-wide tracing. The `strace -p` capture that happens *before* `kill -9` is the one that produces the postmortem.

---

> [!lab] Lab `strace-missing`: Find what a program is missing with strace
> `invoice-sync` fails with an error that tells you nothing. Use `strace` to find the file it cannot open, create that file, then find the TCP port it tries to connect to next. Write both in `/root/answers/strace.txt`: the full path on line 1, the port on line 2.
>
> ```bash
> lab setup strace-missing
> lab shell
> lab check strace-missing
> ```
>
> - [ ] Lab `strace-missing` passed

## 4. Common Sudden Production Failure Patterns & Instant Signatures

- **Root Filesystem Suddenly Remounted Read-Only (`Read-only file system`):**
  - Caused by underlying SAN/NVMe/EBS storage hiccups or filesystem metadata corruption (`errors=remount-ro` in `/etc/fstab`). Verify with `findmnt -no OPTIONS /` (shows `ro` instead of `rw`) and `sudo dmesg -T | grep -iE "ext4|xfs|nvme|read-only"`.
- **Clock Drift Breaking TLS, Kerberos, OAuth2 & Cluster Consensus (`etcd`):**
  - Verify `timedatectl status` (`System clock synchronized: yes`) and `chronyc sources -v`.
- **SELinux Silently Blocking Legitimate Daemons on RHEL/Rocky (RHCSA Core!):**
  - Always check `getenforce` and **`sudo ausearch -m AVC,USER_AVC -ts recent`** (or `sealert -a /var/log/audit/audit.log`) whenever a RHEL service fails to bind a non-standard port or read files moved from `/root` or `/tmp`!

### The Read-Only Remount, in Detail
The remount is the *result*, not the cause. On ext4 mounted with `errors=remount-ro` (Ubuntu's installer puts it in `/etc/fstab` for `/`), a write failure or a metadata inconsistency the filesystem cannot resolve makes the kernel remount it read-only to prevent further damage. XFS has no `errors=` option: it **shuts the filesystem down** instead (`Filesystem has been shut down due to log error` / `Corruption of in-memory data detected`), and every access then returns `Input/output error` until it is unmounted and repaired. The cause is one of:

- **The backing storage returned an I/O error** — a failing disk, a SAN path failover that took too long, an EBS volume that hit its IOPS/throughput limit and returned errors, a network filesystem that lost its connection.
- **The filesystem's metadata is corrupt** — a bug, a hardware fault that corrupted a sector, a previous crash that left the journal incomplete.
- **The filesystem is full** (rare for the remount, common for the "why can't I write" symptom) — the `errors=remount-ro` is not triggered by ENOSPC, but a full filesystem on a device with no reserved blocks is a related "cannot write" pattern.

The diagnostic sequence:

```bash
# 1. Confirm the remount:
findmnt -no OPTIONS /

# 2. What did the kernel say?
sudo dmesg -T | grep -iE 'ext4|xfs|nvme|read-only|I/O error' | tail -20

# 3. Which device, and is it healthy?
lsblk -o NAME,SIZE,MODEL,SERIAL,STATE
smartctl -a /dev/nvme0n1 2>/dev/null | head -30    # needs smartmontools

# 4. Which filesystem, and are there any other symptoms?
sudo journalctl -k --since "1 hour ago" | grep -iE 'remount|read-only'

# 5. (For the recovery) Can the filesystem be remounted rw without a reboot?
sudo mount -o remount,rw /    # only if the kernel did not mark it as "cannot remount"
```

The **recovery** depends on the cause: a transient storage hiccup can be recovered with `mount -o remount,rw /` (if the kernel allows it — it often does not after a hard error, for good reason). A persistent error requires a reboot into a rescue environment and `fsck` (or `xfs_repair`, which is the XFS equivalent and *must* be run on an unmounted filesystem). The **prevention** is monitoring the storage health (`smartctl`, the cloud provider's EBS status checks) and not putting the root filesystem on the cheapest tier.

### Clock Drift: the Failure Modes and the Checks
Clock drift is the failure that produces the most confusing symptoms because the error messages do not mention time:

- **TLS handshakes fail** with `certificate verify failed: certificate has expired or is not yet valid` — even though the certificate's dates are fine and the wall clock on your laptop is fine. The server's clock is wrong, and the certificate's validity window does not include the server's "now."
- **Kerberos authentication fails** with `Clock skew too great` — Kerberos is strict about clock skew (default ±5 minutes), and a drifting server cannot authenticate.
- **OAuth2 / JWT validation fails** with `token is expired` or `token is not yet valid` — the token's `nbf` (not before) or `exp` (expiry) is in the past/future relative to the server's clock.
- **`etcd` cluster loses quorum** — etcd uses Raft, Raft relies on timing, and a node with a drifting clock can be voted out of the leader election (or vote for itself, which is worse).
- **Log timestamps are wrong** — the most obvious symptom, and the one that makes the *other* symptoms harder to diagnose because the logs are lying.
- **`make` does not rebuild** — file mtimes are in the future or the past, and the dependency check is confused.
- **`cron` jobs run at the wrong time or do not run** — `cron` uses the system clock.
- **`find -mtime -1` returns nothing or everything** — the file ages are computed from the clock.

The diagnostic:

```bash
timedatectl status
# System clock synchronized: yes/no
# NTP service: active/inactive
# RTC in local TZ: no/yes

chronyc tracking
# Reference ID, Stratum, System time offset, Last offset, RMS offset, Frequency, Skew

chronyc sources -v
# The sources, their reachability, and which is the current best

# On systemd-timesyncd (Debian/Ubuntu):
timedatectl timesync-status
```

The values that matter:

- **`System clock synchronized: no`** or **`Stratum 16`** on `chronyc tracking` — the host is **not** synced. This is a page-worthy condition on any host whose logs are used for correlation.
- **`System time offset`** in the tens of milliseconds is healthy; a few milliseconds is ideal. A persistent offset in the seconds range is a problem; a *jumping* offset (from minutes to correct, then back) is a problem with `chronyd`'s step/slew policy.
- **`Frequency`** — the local clock's drift rate in ppm. A host with a large frequency adjustment is compensating for a cheap crystal; that is fine, but it means the host is dependent on `chronyd` for correctness.

The failure pattern is usually **"the host was fine, then NTP stopped, then the clock drifted."** The causes: `chronyd` was killed or crashed; the NTP servers became unreachable (network change, DNS, firewall); the host was suspended and resumed (a laptop, a VM that was paused); the host was migrated (a VM live migration can cause a clock jump). The fix in each case is `systemctl restart chronyd` and a verification, plus a monitoring alert on `System clock synchronized: no`.

### SELinux AVC Denials, in Detail
SELinux is the mandatory access control that is *enforcing* by default on RHEL/Rocky/Fedora/CentOS. It denies by default, and the denial is logged in `audit.log` as an **AVC** (Access Vector Cache) denial. The denied operation *fails* (the syscall returns `EACCES`), but the application's error message is often generic (`Permission denied`, `cannot open`, `bind: Permission denied`), and the operator's first instinct — `chmod` the file, `chown` the user — does not fix it because the problem is not the DAC permissions; it is the MAC policy.

The diagnostic sequence:

```bash
# 1. Is SELinux enforcing?
getenforce                          # Enforcing / Permissive / Disabled

# 2. What was denied?
sudo ausearch -m AVC,USER_AVC -ts recent
# or, the more readable form:
sudo ausearch -m AVC,USER_AVC -ts today | audit2why
# or:
sudo sealert -a /var/log/audit/audit.log    # if setroubleshoot-server is installed

# 3. What is the actual policy reason?
sudo audit2why < /var/log/audit/audit.log
# Look for "Was caused by: ..." and "Possible fix: ..."
```

The `audit2why` output names the *type* of denial (`missing type enforcement rule`, `incorrect label`, `boolean is disabled`) and, in the common cases, the fix. The `audit2allow` command *generates* a policy module from the denials, which is **never** the first fix — it is the last resort, after the label and boolean fixes have been considered, because a generated policy is untested and can allow more than intended.

The three common causes and their fixes:

| Cause | Symptom | Fix |
| :--- | :--- | :--- |
| **Wrong label** on a file the service needs | `avc: denied { read } for ... tcontext=user_home_t` | `restorecon -v <path>` (restores the default label) or `chcon -t <correct_type> <path>` (manual) |
| **Non-standard port** the service binds | `avc: denied { name_bind } for ... port=8080` | `semanage port -a -t http_port_t -p tcp 8080` (adds the port to the type) |
| **Boolean** the service needs | `avc: denied { name_connect }` for `httpd_t`; `audit2why` names the boolean `httpd_can_network_connect` | `setsebool -P httpd_can_network_connect on` |

The **wrong label** case is the most common, and the most confusing, because it happens to files that were copied or moved from a directory with a different context. `cp` without `-a` creates a new file, which gets the default context for the *destination* (usually correct); `cp -a` and `mv` keep the *source* context, which is wrong when the file came from `/root` (`admin_home_t`), a home directory (`user_home_t`) or `/tmp` (`user_tmp_t`). The fix is always `restorecon` on the destination, which sets the label from the `semanage fcontext` policy for that path.

The `permissive` mode is the diagnostic tool: `setenforce 0` switches to permissive (denials are logged but not enforced), which confirms the diagnosis without changing the policy. **Never leave a production host in permissive mode** — the correct flow is `setenforce 0` → diagnose → fix the policy → `setenforce 1` → verify.

### More Failure Patterns Worth Knowing
The three patterns above are the ones in the scope; the following are the ones you will actually meet, with their signatures:

**File descriptor exhaustion.**
- **Symptom:** the application fails with `Too many open files` (`EMFILE`, errno 24), but only under load. New connections are refused, new files cannot be opened, but existing connections work fine.
- **Check:** `ulimit -n` (the soft limit for the shell), `cat /proc/<pid>/limits` (the limit for the process), `ls /proc/<pid>/fd | wc -l` (the current count), `lsof -p <pid> | wc -l` (the open files with details).
- **Cause:** the `RLIMIT_NOFILE` soft limit is too low (default 1024 on many systems), or the application is leaking file descriptors.
- **Fix:** `LimitNOFILE=65536` in the systemd unit (see [[Creating New Services]]), and for a leak, `lsof -p <pid> | awk '{print $4}' | sort | uniq -c` to see which FD type is accumulating.

**Inode exhaustion.**
- **Symptom:** `No space left on device` on a filesystem that has plenty of free *bytes*. New files cannot be created, but existing files can still be written to (the write does not need a new inode).
- **Check:** `df -i` — the `IUse%` column at 100%. `find /<mount> -xdev -type f | wc -l` to find the tree with the most files.
- **Cause:** millions of small files (a mail spool, a log directory rotated many times a day, a `node_modules` tree, a container's overlay with many small layers).
- **Fix:** ext4 has a hard inode limit (set at `mkfs` time, cannot be changed without a backup/reformat); XFS allocates dynamically (rarely exhausts). The immediate fix is to delete the many files (see [[Creating & Deleting Files / Dirs]] for the safe deletion patterns). The long-term fix is `mkfs.ext4 -i <bytes-per-inode>` at creation, or a different filesystem.

**Conntrack table full.**
- **Symptom:** new connections are dropped, but `ss -s` shows the socket count is fine. The kernel logs `nf_conntrack: table full, dropping packet` in `dmesg`. The problem is *connection tracking* (the netfilter state table), not the socket table.
- **Check:** `sysctl net.netfilter.nf_conntrack_count` (current) vs. `sysctl net.netfilter.nf_conntrack_max` (max). If the count is at or near the max, this is the problem.
- **Cause:** a host with a lot of connections (a load balancer, a NAT gateway, a busy web server), or a host with a `nf_conntrack_max` that is too low (the default is often `65536` or `65536`-ish, which is too low for a busy proxy).
- **Fix:** `sysctl -w net.netfilter.nf_conntrack_max=1048576` (and persist in `/etc/sysctl.d/`), or reduce the connection count, or a kernel that handles the table more efficiently (`nftables` over `iptables`).

**TIME_WAIT accumulation.**
- **Symptom:** `ss -s` shows a huge `time-wait` count (tens of thousands), the application has plenty of file descriptors, but new connections are slow or refused.
- **Cause:** `TIME_WAIT` is the normal TCP state after a connection closes (2×MSL, typically 60 seconds), and it holds a socket on the local port. With many short-lived connections, the local ports in the ephemeral range (`net.ipv4.ip_local_port_range`, usually 32768–60999) are exhausted, and new connections cannot get a port.
- **Fix:** `net.ipv4.tcp_tw_reuse=1` (allows reuse of TIME_WAIT sockets for *outbound* connections; the default `2` allows it only on loopback), connection pooling in the application, or a wider ephemeral port range. **Never use `tcp_tw_recycle`** — it is removed in Linux 4.12 and was dangerous behind NAT.

**Deleted files held open.**
- **Symptom:** `df` shows the filesystem full, `du` shows plenty of free space, `lsof +L1` shows the culprit.
- **Check:** `lsof +L1` (see [[Creating & Deleting Files / Dirs]] §4).
- **Fix:** reload or restart the process holding the file, or `truncate -s 0 /proc/<pid>/fd/<fd>`.

**DNS resolution failures.**
- **Symptom:** the application "works, but slowly" or "works for some requests," with `Temporary failure in name resolution` or timeouts in the logs.
- **Check:** `cat /etc/resolv.conf` (the resolvers), `systemd-resolve --status` (systemd-resolved), `resolvectl status`, `getent hosts <name>` (the NSS path — uses `nsswitch.conf` and all sources), `dig <name>` (the DNS path — bypasses NSS).
- **Cause:** the resolver is unreachable, the resolver is slow, `nsswitch.conf` has the wrong order, `systemd-resolved` is in a broken state, or the application is using a different resolver path than the one you tested.
- **Fix:** depends on the cause — a working resolver in `/etc/resolv.conf`, `systemctl restart systemd-resolved`, or fixing `nsswitch.conf`. The **`getent hosts` vs. `dig`** distinction is the diagnostic that separates "the DNS server is fine but NSS is broken" from "the DNS server is broken."

**systemd start-limit-hit.**
- **Symptom:** `systemctl status <unit>` shows `failed (Result: start-limit-hit)`, `systemctl start` refuses with "start request repeated too quickly."
- **Check:** `journalctl -u <unit> --since "10 minutes ago"` for the actual failure reason; `systemctl show -p NRestarts -p StartLimitBurst -p StartLimitIntervalUSec --value <unit>`.
- **Fix:** `systemctl reset-failed <unit>` (clears the counter) then `systemctl start <unit>` (retries). If it fails again, the cause is the *service*, not the limit — read the journal.

**The disk is "full" but nothing is large.**
- **Symptom:** `df` shows 100% on a filesystem, `du -xhd1 /` adds up to 40%.
- **Cause:** the 5% reserved blocks (root can still write, non-root cannot — see [[Available Memory / Disk]]), a deleted-but-open file (see above), a filesystem snapshot holding the blocks (LVM, ZFS, Btrfs — `zfs list -t snapshot`, `lvs -o+snap_percent`, `btrfs filesystem usage`), or an overlay layer that `du` counts differently from `df`.
- **Fix:** the `du` vs. `df` diagnostic from [[Available Memory / Disk]] §3.

**The clock is jumping (not drifting).**
- **Symptom:** the host's `date` jumps by seconds or minutes, `chronyc tracking` shows the offset swinging from positive to negative, logs have timestamps out of order.
- **Cause:** `chronyd` is stepping the clock (rather than slewing) too aggressively, the RTC is unreliable, a VM is being paused/resumed, or there are two time-sync daemons running (`chronyd` and `ntpd`, or `chronyd` and `systemd-timesyncd` — they conflict).
- **Check:** `systemctl status chronyd systemd-timesyncd ntp 2>/dev/null | grep -E 'Active|inactive'`; only *one* should be active.
- **Fix:** disable the redundant daemon, configure `chronyd` with `makestep 1.0 3` (step the first 3 updates, then slew), and check the VM host's clock if this is a VM.

---

## 5. The Modern Observability Stack (Beyond the 60-Second Triage)
The 60-second triage is the *first minute*; the failure that survives it needs continuous observability, not a one-shot command. The stack, in order of when it earns its cost:

**Metrics (Prometheus + node_exporter + cAdvisor / kubelet):** the time-series of every metric the triage tools show at a moment. The *trend* is what tells you whether the current value is normal — a load average of 4 on a host that is always at 0.5 is an incident; a load average of 4 on a host that is always at 4 is not. Alerting on metrics (a `some avg60 > 10%` PSI, a `node_filesystem_avail_bytes` below 10%, an `up == 0` from a target) is the *proactive* form of the 60-second triage.

**Logs (Loki / Elasticsearch — see [[Centralized Logging]]):** the `journalctl` output, shipped off-host and searchable. The 60-second triage shows the last 20 lines of `dmesg`; the log backend shows the last 30 days, across 50 hosts, filtered by trace ID.

**Traces (OpenTelemetry + Jaeger / Tempo):** the request-level view. A metric says "the service is slow"; a trace says "the slow part is the database query, on the third hop, with this SQL." The `trace_id` is the join key across services, and the instrumentation (OpenTelemetry SDK in the application) is what produces it.

**Continuous profiling (Pyroscope / Parca, eBPF-based):** the always-on version of `perf record`. The "which function is using the CPU" answer, retroactively, for the exact time window of the incident, without needing to have been `strace`-ing at the time.

**eBPF (bcc-tools, bpftrace, Pixie):** the zero-overhead tracing layer for the cases where the standard tools cannot see (which process is doing the I/O, which connection is retransmitting, what is the lock contention). The `bio*`/`tcp*` family is the day-to-day value; the full tracing (Pixie, Cilium) is the platform-team value.

The point of naming the stack is that the 60-second triage is the *manual fallback* — the correct tool when there is no monitoring, or the monitoring is what is broken, or the incident is happening *right now* and the dashboards are 30 seconds behind. A senior responder is fluent in both: the manual triage for the live incident, the observability stack for the retrospective and the proactive alerting.

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **The high load average that is not CPU.** Covered in §1: Linux load average counts `D`-state (uninterruptible sleep, usually I/O) processes, not just runnable ones. A host at load 20 on 4 cores with `%idle` at 80 is a host waiting on disk, not a host out of CPU. `vmstat`'s `b` column and `iostat`'s `await` are the tools that tell the difference; `uptime` alone is the trap.
2. **The "memory leak" that is page cache.** `free -h` shows `used` at 95% and the operator concludes the host is out of memory. `available` shows 40 GB free, because the kernel is using RAM as cache. The diagnostic is `available`, not `used` (see [[Available Memory / Disk]] §1). The remediation is not "free the cache" (`echo 3 > /proc/sys/vm/drop_caches` is almost never the right answer — it slows the system down by discarding useful cache) — it is to confirm `available` is healthy and look elsewhere for the problem.
3. **The disk at 100% `%util` that is not the bottleneck.** On a modern NVMe SSD, `%util` at 100% means the *device* was busy for the entire sample window, but "busy" on a multi-queue device is not "saturated" — the device can be servicing many queues in parallel while `%util` reads 100. The real saturation signal is `aqu-sz` (queue depth) and `await` (latency). A 100% `%util` with 0.5ms `await` is a fully utilized disk that is keeping up; a 40% `%util` with 50ms `await` is the one to fix (see [[Analyzing Disk Performance]] §1).
4. **`strace -p` that hangs.** When `strace -p <pid>` attaches but produces no output, the process is in `D`-state (uninterruptible sleep), and `strace` cannot interrupt it to trace the syscall it is blocked in. The diagnosis is not `strace` — it is `cat /proc/<pid>/stack` (the kernel stack, showing where it is waiting), `cat /proc/<pid>/wchan` (the wait channel), and `iostat`/`bpftrace biolatency` (what the disk is doing). The `D`-state is the *symptom* of the storage layer, and `strace` is the wrong tool for it.
5. **`strace` on a container PID.** On a host with containers, `strace -p <pid>` may fail with `ptrace: Operation not permitted` even as root, because the container's process is in a different user namespace or the container runtime has disabled `ptrace` via seccomp (the default Docker profile blocks `ptrace`). The fix is to run `strace` *inside* the container (`docker exec -it <container> strace ...`), or to use `nsenter` to enter the container's namespaces first, or to use `bpftrace` from the host (which uses tracepoints, not `ptrace`, and is not blocked by the container's seccomp).
6. **`dmesg -T` timestamps that are wrong.** `dmesg -T` converts the kernel's monotonic timestamps to wall-clock using the *current* time, not the time the message was logged. On a host whose clock jumped during boot (a VM with no RTC), `dmesg -T` shows timestamps that are hours off. The kernel's own timestamp (without `-T`) is monotonic and correct; the wall-clock is the interpretation. For forensics, `journalctl -k -b -1` (which uses journald's receive-time, not a conversion) is the more reliable form.
7. **The "nothing is using CPU" that is using CPU in a container.** `top` on the host shows the host's CPU usage; a container that is doing heavy work inside its own cgroup shows up as the container's process in `top`, but a non-root user on a host with `/proc` mounted `hidepid=2` sees only their own processes, and a `top` run *inside* a container sees only that container's PID namespace. The fix is `docker stats` / `podman stats` / `crictl stats` for the container view, and `systemd-cgtop` for the cgroup view — both of which aggregate by cgroup, not by process, and show the container's aggregate usage.
8. **The OOM kill that dmesg does not show.** The kernel OOM killer logs `Out of memory: Killed process ...` in `dmesg` — but only for *host-level* OOM kills. A container killed by its own `MemoryMax=` (a cgroup-scoped OOM) does **not** produce a host `dmesg` line; the evidence is in `memory.events` (`oom_kill 1`) in the container's cgroup, and in the container's exit code `137`. The `dmesg` check is necessary but not sufficient; the `memory.events` check is the authoritative one (see [[Containers]] §1).
9. **`ss -s` showing zero connections while the app is "broken."** The `ss` command shows the *kernel's* socket state, which is the local view. A load balancer that is returning 503s because all its backends are unhealthy, while the backends have zero connections and look "fine," is a classic — the problem is the health check, not the traffic. `ss` is the local view; the load balancer's view (the backend health checks) and the DNS view (the resolution of the service name) are the missing pieces.
10. **The `systemctl --failed` that is empty because the service is not a systemd unit.** On a container, the application runs as PID 1, not as a systemd unit. On a host where the application was started by a shell script, an Ansible task, or a `screen`/`tmux` session, there is no systemd unit to be failed. The `ps -ef | grep <app>` and `ss -tulpn` (which process is listening on the port) are the fallbacks. The systemd view is authoritative *only* for services that systemd is actually managing.
11. **The `pidstat` output that does not add up.** `pidstat` shows per-process CPU, but on a host with many short-lived processes (a CGI worker, a fork-per-request model), the `pidstat` sample may miss the processes entirely — they were born and died between two samples. The fix is `execsnoop` (`bcc-tools`) or `bpftrace`'s `tracepoint:syscalls:sys_enter_execve`, which catch every `exec`, not just the ones alive at sample time. This is the "where did all the CPU go? `top` shows nothing" answer.
12. **The `iostat` device that does not exist.** `iostat` shows block devices, not filesystems. A network filesystem (NFS, CIFS), a FUSE mount (`s3fs`, `sshfs`), and a container's overlay are not block devices, and `iostat` does not see their I/O. The "the disk is slow but `iostat` is idle" case is usually a network filesystem, and the tool is `mount | grep nfs`, the `nfsstat` family, and `strace` on the process doing the I/O (the network syscalls, not the block syscalls).
13. **The `sar` history that is empty.** `sar` is a historical tool — it samples continuously via `sadc` (the `sysstat-collect.timer` systemd timer on RHEL 8+ and current Ubuntu; older releases used `/etc/cron.d/sysstat`) and writes to `/var/log/sa/` (RHEL) or `/var/log/sysstat/` (Ubuntu, where collection stays off until `ENABLED="true"` in `/etc/default/sysstat`). On a fresh host, the first sample may be hours after boot, and `sar -f /var/log/sa/sa<today>` has nothing for the incident window. The fix is to ensure `sysstat` is installed and its collection is enabled *before* the incident, and to know the sample interval (`SADC_OPTIONS` in `/etc/sysconfig/sysstat` or `/etc/default/sysstat`).
14. **The load average that is high because of a D-state process the kernel will not let you kill.** A process in `D`-state is not killable — `kill -9` is queued and delivered only when the process returns to user space, which it will not do until the kernel operation completes. The `SIGKILL` appears to do nothing. The only fix is to fix the underlying I/O (the storage layer the process is waiting on), or to reboot the host. This is why "reboot to fix" is sometimes the correct answer — not because it is elegant, but because a D-state process cannot be recovered any other way.
15. **The `ssh` session that is slow but the network is fine.** The `ssh` handshake is fast, the login succeeds, but every command runs slowly. The diagnosis: the `ssh` connection's latency is fine, but the *server* is slow to respond, which is the same as the server being slow for any other client. The `ss -i` on the sshd socket shows the RTT and the `cwnd`; a large RTT with a small `cwnd` is a network problem (rare for `ssh`), a small RTT with a slow response is a server problem. The server problem is then the 60-second triage. The `ssh` client's `-v` and the `ssh -o ConnectTimeout=5` are the client-side diagnostics; the server-side is everything in §1.
16. **The "it is always the database" that is not the database.** The 60-second triage is the discipline that prevents this. The responder who sees a slow web request and immediately checks the database misses the CPU saturation on the web host, the full disk on the logging volume, the `TIME_WAIT` on the load balancer, or the DNS timeout on the service discovery. The triage runs *first*, and the database is checked *because the triage pointed there*, not because "it is always the database."

---

## 7. Hands-On Certification Checklist
- [ ] Practice running the 10-step 60-second triage sequence on a Linux VM and interpreting `vmstat 1` + `iostat -xz 1`
- [ ] Run `strace -e trace=file ls /nonexistent 2>&1 | grep ENOENT` to observe how `strace` reveals missing file paths and errno codes
- [ ] Check `timedatectl status` and `sudo dmesg -T -l err,warn` on your lab systems
- [ ] Run all ten triage commands in sequence on a healthy host and on a host under `stress-ng` load (`stress-ng --cpu 4 --vm 2 --vm-bytes 1G --io 4 --timeout 60s`); compare the readings and identify which command showed the load first
- [ ] Read `/proc/pressure/cpu`, `/proc/pressure/memory`, and `/proc/pressure/io` on a healthy host and under load; explain the difference between `some` and `full` and what `avg60` means
- [ ] Run `mpstat -P ALL 1` on a host running a single-threaded CPU burner; identify the pinned core and explain why `vmstat` alone (which shows `us=100` on a 16-core box with one core pinned) is misleading
- [ ] Reproduce a `D`-state process by pointing a `cat` at a slow or broken NFS mount (or a `dd` at a device that is being throttled); observe it in `ps -eo stat,wchan`, and confirm `strace -p` hangs; use `cat /proc/<pid>/stack` to see where it is waiting
- [ ] Use `strace -p <pid>` on a process, then `strace -p <pid> -e trace=network` on a process making a connection; identify the `connect` call and its errno
- [ ] Use `strace -c -p <pid>` on a process for 10 seconds and identify the dominant syscall by time and by count
- [ ] Run `perf top` on a host with a CPU-heavy process; identify the function consuming the most CPU (the symbols are the process's own if it has debug info, or `[unknown]` if it does not — explain the difference)
- [ ] Install `bcc-tools` / `bpftrace` and run `execsnoop`, `opensnoop`, and `biolatency` for 10 seconds; explain what each shows that `strace` cannot
- [ ] Run `bpftrace -e 'tracepoint:syscalls:sys_enter_openat { @[comm] = count(); }'` for 5 seconds on a busy host and identify which process opens the most files
- [ ] Force a `Too many open files` failure (`ulimit -n 64` in a shell, then a process that opens 100 files); observe the error, then use `lsof -p <pid> | wc -l` to confirm, and `ls /proc/<pid>/fd | wc -l` as the fast check
- [ ] Create a filesystem near inode exhaustion (a loopback ext4 with a small `-i` ratio) and fill it with empty files; observe `No space left on device` with `df -h` showing free bytes and `df -i` showing 100% IUse; explain why ext4 cannot fix this without a reformat
- [ ] Read `sysctl net.netfilter.nf_conntrack_count` and `net.netfilter.nf_conntrack_max` on a host; explain the failure mode if count reaches max
- [ ] Read `ss -s` and `ss -tan state time-wait | wc -l` on a host; explain what a high TIME_WAIT count means and why `tcp_tw_recycle` is the wrong fix (it is removed in Linux 4.12)
- [ ] Use `lsof +L1` to find a deleted-but-open file (open a file in a background process, `rm` it, then `lsof +L1`); reclaim the space via `truncate -s 0 /proc/<pid>/fd/<fd>`
- [ ] Reproduce a `start-limit-hit` (a failing unit with `StartLimitBurst=2`); observe the state, `systemctl reset-failed`, and confirm it can start again
- [ ] On a RHEL/Rocky host, deliberately trigger an SELinux denial (move a file from `/root` to `/var/www` and let nginx try to read it); observe the `Permission denied`, run `ausearch -m AVC -ts recent`, and fix it with `restorecon` — then explain why `chmod` alone did not work
- [ ] Trigger a read-only remount on a scratch VM (`mount -o remount,ro /` is a *test*, not a production action; use a loopback filesystem instead); observe `findmnt -no OPTIONS /` showing `ro`, and the `dmesg` line, and explain the recovery
- [ ] Use `timedatectl status` and `chronyc tracking`; then `sudo systemctl stop chronyd`, wait, and observe the clock drift (`timedatectl status` showing `System clock synchronized: no`); restart and confirm
- [ ] Use `systemd-analyze critical-chain <unit>` and `systemd-analyze blame` to explain why a service started 20 seconds after boot
- [ ] Run `sar -n DEV 1 3` and `sar -n EDEV 1 3` on a host and identify the drop counters; explain the difference between `rxdrop` (kernel) and `rxfifo` (NIC ring buffer)
- [ ] Use `ss -tlnp` to identify which process is listening on a port; explain the `State` column and what `LISTEN` vs. `ESTAB` means for the "the service is up but I cannot connect" case
- [ ] Trace the 60-second triage on a container host: use `docker stats` / `podman stats` and `systemd-cgtop` to see the per-container view, and compare to the host's `top`/`vmstat`
- [ ] Explain the "what changed" question and list the three places you would check first on a fleet (deploy log, cloud status, change management) — then explain why a tool cannot replace it

---

## Self-Check Questions

> [!question]- 1. Load average is 20 on a 4-core host and `%idle` is 80. What is going on?
> Load average counts tasks in uninterruptible sleep (D state, usually waiting on I/O) as well as runnable ones. The host is waiting on disk, not short of CPU. Check `vmstat` `b`, `iostat -xz` `await` and `aqu-sz`.

> [!question]- 2. What does USE stand for, and which tool shows memory saturation?
> Utilization, Saturation, Errors. Memory saturation shows as swapping (`vmstat` `si`/`so` > 0) and as `/proc/pressure/memory`.

> [!question]- 3. In PSI, what is the difference between `some` and `full`?
> `some` is the share of time at least one task was stalled on the resource; `full` is the share of time all non-idle tasks were stalled at once, so no useful work happened.

> [!question]- 4. A service says it cannot read its config. Which `strace` command finds the path?
> `strace -f -e trace=file -p <pid> 2>&1 \| grep -E 'ENOENT\|EACCES'` (or run the binary under `strace`). The failing `openat` line shows the path and the errno.

> [!question]- 5. Why is `strace` risky on a busy production process?
> It uses `ptrace`, which stops the process on entry and exit of every syscall. A process doing thousands of syscalls per second slows down by an order of magnitude. `perf trace` or bcc-tools avoid this.

> [!question]- 6. `df -h` shows free space but creating a file fails with `No space left on device`. What do you check?
> `df -i`: the filesystem has run out of inodes. On ext4 the inode count is fixed at `mkfs` time.

> [!question]- 7. `df` says 100% but `du` adds up to far less. Name two causes.
> A deleted file still held open by a process (`lsof +L1`), and the ext4 reserved blocks (5% for root). Snapshots and mounts hidden under another mount are other causes.

> [!question]- 8. A RHEL service gets `Permission denied` on a file you just moved from `/root`. `chmod 644` did not help. Why, and what fixes it?
> `mv` kept the `admin_home_t` SELinux label, so the MAC policy denies access regardless of the mode bits. `restorecon -v <path>` sets the correct label; confirm with `ausearch -m AVC -ts recent`.

> [!question]- 9. A unit shows `Result: start-limit-hit`. What do you do?
> Read `journalctl -u <unit>` for the real failure, fix it, then `systemctl reset-failed <unit>` and start it again.

> [!question]- 10. Why can't `kill -9` remove a process in D state?
> The signal is only acted on when the task returns from the kernel, and it is blocked waiting on I/O. Fix the storage or network filesystem it waits on, or reboot.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Load and run queue | `uptime`; `vmstat 1 5` |
| Per-CPU, per-disk, per-process | `mpstat -P ALL 1`; `iostat -xz 1`; `pidstat 1` |
| Kernel errors | `dmesg -T -l err,crit,alert,emerg`; `journalctl -k -p err -b` |
| Pressure stall info | `cat /proc/pressure/{cpu,memory,io}` |
| Failed units and recent errors | `systemctl --failed`; `journalctl -p err --since "1 hour ago"` |
| Missing file or refused connection | `strace -f -e trace=file,network -p <pid>` |
| Syscall summary | `timeout 10 strace -c -p <pid>` |
| Low-overhead tracing | `perf trace -p <pid>`; `execsnoop`; `opensnoop`; `biolatency` |
| Inodes and deleted open files | `df -i`; `lsof +L1` |
| FD limit of a process | `cat /proc/<pid>/limits`; `ls /proc/<pid>/fd \| wc -l` |
| SELinux denials | `ausearch -m AVC,USER_AVC -ts recent`; `restorecon -v <path>` |
| Time sync | `timedatectl status`; `chronyc tracking` |

---

## Connections
- **Parent:** [[15 - Troubleshooting]]
- **Sibling Sub-Nodes:** [[Using top & htop]], [[Analyzing Disk Performance]], [[Network Troubleshooting]]
- **Related Spine Notes:** [[Uptime and Load]], [[Checking Service Status]], [[Logs Location]]
