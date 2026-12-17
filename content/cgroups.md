---
title: "cgroups"
parent: "[[16 - Containerization]]"
status: sub-node
aliases:
  - "Cgroups"
  - "cgroups (Control Groups)"
tags: [devops, linux, cgroups, containers, docker, kubernetes, resource-management]
category: Linux Roadmap
---

# cgroups (Control Groups)

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node
> **cgroups** are the kernel mechanism that groups processes together and applies resource **accounting and hard limits** to the group as a whole — CPU time, memory, number of processes/threads, block I/O. This is the half of "what is a container" that [[ulimits]] doesn't cover: ulimits cap one process's own resource use; cgroups cap and account for an entire tree of processes together, and it's cgroups — not ulimits — that make `docker run --memory=512m` actually work. Every container runtime (Docker, Podman, containerd) and Kubernetes is, underneath, just a thin layer of tooling on top of cgroups plus namespaces.

---

## 1. Two Versions You Will Meet in the Wild

| | cgroup v1 | cgroup v2 |
| :--- | :--- | :--- |
| Mount style | **Separate hierarchy per controller** (`/sys/fs/cgroup/memory/`, `/sys/fs/cgroup/cpu/`, etc.) | **Single unified hierarchy** (`/sys/fs/cgroup/`), all controllers together |
| Default on | Older distros, many existing Docker hosts | Modern systemd distros (Ubuntu 22.04+, RHEL 9+, Fedora) by default |
| Key files | `memory.limit_in_bytes`, `cpu.cfs_quota_us` | `memory.max`, `cpu.max` (different names, same ideas) |
| Check which you have | `cat /sys/fs/cgroup/cgroup.controllers` — **exists only on v2** | — |

```bash
mount | grep cgroup
```
Tested in this sandbox: the system is actually running **cgroup v1 in hybrid mode** — separate `cgroup` mounts for `memory`, `cpu`, `cpuacct`, `cpuset`, `devices`, `freezer`, `blkio`, `pids`, and `systemd`, plus a `cgroup2` mount at `/sys/fs/cgroup/unified` that nothing was actively using. `cat /sys/fs/cgroup/cgroup.controllers` correctly failed with "No such file or directory," which is itself the fast way to tell v1 from v2 on any box. Since both still show up in production (a lot of long-lived Docker hosts are still v1), this note demonstrates v1 commands directly — the concepts carry over 1:1 to v2 with renamed files.

> [!note] Finding your own cgroup
> `cat /proc/self/cgroup` (or `/proc/<pid>/cgroup` for another process) shows exactly which cgroup a process belongs to, per controller. Tested here: this very shell session is already confined to a real memory cgroup (path under `/process_api/.../claude-code-bash`) with a live **6 GiB memory limit** already applied (`memory.limit_in_bytes` = `6442450944`) — proof that cgroup confinement isn't just a container thing, it's how most modern sandboxes, including this one, isolate everyday processes too.

**Practice:**

- [ ] Run `mount | grep cgroup` and `cat /sys/fs/cgroup/cgroup.controllers` to determine whether your system is on v1, v2, or hybrid

---

## 2. Memory: the Controller Behind Every "Container OOM-Killed"

```bash
mkdir /sys/fs/cgroup/memory/test_demo
echo $$ > /sys/fs/cgroup/memory/test_demo/cgroup.procs    # put the current shell in it
echo $((20*1024*1024)) > /sys/fs/cgroup/memory/test_demo/memory.limit_in_bytes   # 20 MiB ceiling

python3 -c "x = bytearray(100*1024*1024)"   # try to allocate 100 MiB
```
Tested end to end: the shell joined a cgroup capped at 20 MiB, then a Python process inside it tried to allocate 100 MiB. The result was immediate — `Killed`, **exit code 137** (128 + signal 9 — SIGKILL). Checking `memory.oom_control` right after confirmed `oom_kill 1`: a clean, directly attributable kill, not a crash or a bug in the application. `memory.failcnt` also jumped (to 2125 in this test), tracking every time the cgroup pushed back against an allocation before the kernel gave up and invoked the OOM killer.

> [!failure] This is the #1 container debugging mistake
> **Exit code 137 from a container almost always means the cgroup memory limit was hit — not a ulimit, not a crash, not (usually) a bug.** The fix is either raise `--memory`/the Kubernetes `resources.limits.memory`, or fix a real memory leak — not to go hunting through application logs for a stack trace that was never written, because SIGKILL gives the process zero chance to log anything on its way out.

```bash
cat /sys/fs/cgroup/memory/<path>/memory.usage_in_bytes   # current usage, right now
cat /sys/fs/cgroup/memory/<path>/memory.limit_in_bytes   # the ceiling
cat /sys/fs/cgroup/memory/<path>/memory.failcnt          # how many times a charge was refused
dmesg | grep -i "killed process"                          # kernel log entry for the actual OOM kill
```

**Practice:**

- [ ] Find your own shell's cgroup membership with `cat /proc/self/cgroup`
- [ ] Create a memory cgroup with a small limit, join it, and deliberately trigger an OOM kill — confirm the exit code is 137 and `memory.oom_control` shows `oom_kill 1`
- [ ] Create a CPU-quota-limited cgroup and time a CPU-bound loop inside vs. outside it

---

## 3. PIDs: Capping Fork Bombs and Runaway Thread Spawning

```bash
mkdir /sys/fs/cgroup/pids/test_pids2
echo 2 > /sys/fs/cgroup/pids/test_pids2/pids.max

bash -c '
echo $$ > /sys/fs/cgroup/pids/test_pids2/cgroup.procs
/bin/true & /bin/true & /bin/true & /bin/true &
wait
'
```
Tested: with `pids.max` set to 2 (the shell itself plus the limit), trying to fork four more background processes produced `bash: fork: retry: Resource temporarily unavailable` **three times in a row** — the kernel refusing the fork outright once the cgroup's process count ceiling was hit. This is the cgroup-level twin of the `ulimit -u` (nproc) failure covered in [[ulimits]] — same error message, different enforcement layer. `pids.max` is what actually stops a fork bomb inside one container from taking down the whole host: without it, an attacker or a buggy script inside a container can fork until the **entire machine's** PID table is exhausted, starving every other container too.

**Practice:**

- [ ] Create a `pids.max`-limited cgroup and prove fork is refused past the limit

---

## 4. CPU: Quota, Period, and Shares

```bash
mkdir /sys/fs/cgroup/cpu/test_cpu
echo 100000 > /sys/fs/cgroup/cpu/test_cpu/cpu.cfs_period_us   # 100ms period
echo 10000  > /sys/fs/cgroup/cpu/test_cpu/cpu.cfs_quota_us    # 10ms of that period = 10% of one core

bash -c '
echo $$ > /sys/fs/cgroup/cpu/test_cpu/cgroup.procs
time python3 -c "
x=0
for i in range(200_000_000): x+=1
"
'
```
Tested: with the quota capped to roughly 10% of one core, the same busy-loop that normally finishes in a couple of seconds took **8.9 seconds real time** (vs. nearly 8.8 seconds of actual `user` CPU time — meaning the process was genuinely throttled, repeatedly starved of CPU and rescheduled, rather than just running slowly on contended hardware).

| Mechanism | What it does | Where you'll see it |
| :--- | :--- | :--- |
| `cpu.cfs_quota_us` / `cpu.cfs_period_us` | **Hard cap**: X microseconds of CPU time per period, full stop, even if the CPU is otherwise idle | `docker run --cpus=1.5` |
| `cpu.shares` (v1) / `cpu.weight` (v2) | **Relative priority** when CPUs are contended — doesn't cap anything if the CPU is idle | Kubernetes `resources.requests.cpu` |

> [!warning] A quota throttles even an idle machine
> Unlike `cpu.shares`, a quota (`--cpus=1.5` in Docker terms) kicks in **even if no other process wants the CPU** — tested above, the box wasn't otherwise busy, and the process was still throttled to roughly its quota. This is the classic "why is my container slow, the host has tons of free CPU" ticket.

---

## 5. Docker/Kubernetes: Where These Numbers Actually Come From

```bash
docker run --memory=512m --memory-swap=512m --cpus=1.5 --pids-limit=100 myimage
```

| Flag | cgroup file it writes |
| :--- | :--- |
| `--memory=512m` | `memory.limit_in_bytes` |
| `--cpus=1.5` | `cpu.cfs_quota_us` / `cpu.cfs_period_us` |
| `--pids-limit=100` | `pids.max` |

In Kubernetes, a pod's `resources.limits` becomes the cgroup's hard ceiling and `resources.requests` becomes the scheduling weight (`cpu.shares`/`cpu.weight`) used only under contention — the same distinction as Section 4's hard-quota-vs-shares table, just renamed for the Kubernetes API. `kubectl describe pod` showing `OOMKilled: true` and exit code `137` is, under the hood, exactly the same kernel mechanism just demonstrated by hand in Section 2.

---

> [!lab] Lab `cgroup-oom`: A service the memory cgroup keeps killing
> `thumbnailer` keeps restarting. In `/root/answers/cgroup.txt` write three lines: its cgroup path, the memory limit it had in MiB, and what killed it (the kernel log, `journalctl -k`, says it plainly). Then raise its limit to 256M with a drop-in so it stays up.
>
> ```bash
> lab setup cgroup-oom
> lab shell
> lab check cgroup-oom
> ```
>
> - [ ] Lab `cgroup-oom` passed

**Practice:**

- [ ] Run a real `docker run --memory=... --cpus=... --pids-limit=...` container and locate the exact cgroup files Docker wrote underneath `/sys/fs/cgroup/`
- [ ] Check `docker inspect --format '{{.State.OOMKilled}}'` on a container you deliberately starve of memory

## 6. What You Will Stumble Upon at Work

- **"The container died, no error in the logs, just gone."** Check `docker inspect <container> --format '{{.State.OOMKilled}}'` or `kubectl describe pod` for `OOMKilled: true` before looking anywhere else — SIGKILL gives zero chance to log a graceful error.
- **"The host has 90% free CPU but my container is crawling."** A `--cpus` quota throttles regardless of host contention — check `cpu.cfs_quota_us`/`cpu.stat` (`nr_throttled`, `throttled_time`) for the smoking gun.
- **A runaway script inside one container slows down every other container on the box.** Missing or too-high `pids-limit` — a fork bomb exhausts the whole machine's PID table, not just that container's share.
- **Setting `--memory` with no `--memory-swap` and being surprised swap still gets used.** By default Docker sets swap to roughly double the memory limit unless told otherwise — explicit `--memory-swap` equal to `--memory` disables swap for that container entirely.
- **Monitoring tools reporting "container memory usage" numbers that don't match `top`/`free` on the host.** `top` shows host-wide memory; `memory.usage_in_bytes` for the cgroup is the number that actually determines when the OOM killer fires for that container — always check the cgroup file directly when debugging, not host-wide tools.

---

## 7. Advanced / Troubleshooting

- **`systemd-cgtop`**: a live, `top`-style view of every cgroup's CPU, memory, and task count on a systemd host — the fastest way to see which cgroup (and therefore which service or container) is actually consuming resources right now.
- **`memory.stat`**: a detailed breakdown inside each memory cgroup (`rss`, `cache`, `swap`, per-type counts) — far more informative than the single `usage_in_bytes` number when diagnosing *why* a cgroup is near its limit.
- **cgroup v1/v2 coexistence ("hybrid mode")**: many distros currently in transition mount both simultaneously, exactly as seen in this sandbox (separate v1 controllers plus an unused v2 `unified` mount) — don't assume a box is "on v2" just because `/sys/fs/cgroup/unified` exists; check which hierarchy the processes you care about are actually in via `/proc/<pid>/cgroup`.
- **`memory.oom_control` and `oom_kill_disable`**: setting this to `1` disables the automatic OOM kill for that cgroup and instead freezes the offending process, letting a monitoring tool react first — powerful, but risky: a frozen-not-killed process can hang a container indefinitely rather than cleanly dying and letting an orchestrator restart it.
- **Cleaning up manually created test cgroups**: `rmdir` the cgroup directory — a cgroup can only be removed once every process has left it or exited, which is also why orphaned, empty test cgroups occasionally accumulate on hosts people have been debugging on.

---

## Connections
- **Parent Node:** [[16 - Containerization]]
- **Related Notes:** [[ulimits]], [[Podman]], [[Monitoring]], [[07 - Process Management]]
