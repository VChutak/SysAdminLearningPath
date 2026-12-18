---
title: "cgroups"
parent: "[[16 - Containerization]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "Cgroups"
  - "cgroups (Control Groups)"
tags: [devops, linux, cgroups, containers, docker, kubernetes, resource-management]
category: Linux Roadmap
verified: 2026-12-17
---

# cgroups (Control Groups)

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node
> **cgroups** are the kernel mechanism that groups processes together and applies resource **accounting and hard limits** to the group as a whole — CPU time, memory, number of processes/threads, block I/O. This is the half of "what is a container" that [[ulimits]] doesn't cover: ulimits cap one process's own resource use; cgroups cap and account for an entire tree of processes together, and it's cgroups — not ulimits — that make `docker run --memory=512m` actually work. Every container runtime (Docker, Podman, containerd) and Kubernetes is, underneath, just a thin layer of tooling on top of cgroups plus namespaces.

---

## 1. Two Versions, and Which One You Have

> [!model] Mental model: a tree of groups, each with a budget
> Every process belongs to exactly one cgroup, and cgroups form a tree under `/sys/fs/cgroup`. Controllers attach limits and accounting to a group (memory, CPU, I/O, number of processes), and they apply to everything inside it, children included. systemd builds that tree for you: each service gets its own group inside a slice, so `MemoryMax=` on a unit is a cgroup limit.

```layers
title: The cgroup tree systemd builds
/sys/fs/cgroup | the root
system.slice | services ;; user.slice | login sessions
nginx.service | memory.max, cpu.max, pids.max apply to all its processes ;; user-1000.slice | your session
```

| | cgroup v1 (legacy) | cgroup v2 (current) |
| :--- | :--- | :--- |
| Layout | **One hierarchy per controller** (`/sys/fs/cgroup/memory/`, `/sys/fs/cgroup/cpu/`, ...) | **One unified tree** at `/sys/fs/cgroup/`, all controllers together |
| RHEL | Default on RHEL 8; optional on RHEL 9 | **Only option on RHEL 10** (v1 support was removed); default since RHEL 9 |
| Ubuntu | Default up to 21.04 | Default since 21.10, so on 22.04 and 24.04 |
| Key files | `memory.limit_in_bytes`, `cpu.cfs_quota_us`, `cpu.shares` | `memory.max`, `cpu.max`, `cpu.weight` (different names, same ideas) |

```bash
stat -fc %T /sys/fs/cgroup        # cgroup2fs = v2, tmpfs = v1 or hybrid
cat /sys/fs/cgroup/cgroup.controllers   # exists only on v2: the controllers you can use
cat /proc/self/cgroup             # v2 prints one line: 0::/user.slice/...
```

On a v1 host `stat` prints `tmpfs` and `cgroup.controllers` does not exist; you will still meet v1 on old Docker hosts and RHEL 8. Everything below uses v2, with the v1 name in a table where it differs.

> [!note] Every process already lives in a cgroup
> systemd puts each service in its own cgroup (`system.slice/sshd.service`) and each login in `user.slice/user-1000.slice/session-N.scope`. `systemd-cgls` shows the tree, `systemd-cgtop` shows live use per cgroup.

> [!tip] Use systemd on a real host
> Writing to `/sys/fs/cgroup` by hand is how you learn the files. On a real server, let systemd own the tree: `systemd-run --scope -p MemoryMax=20M CMD` for a one-off, `systemctl set-property UNIT MemoryMax=512M` or a `[Service]` drop-in for a service. Hand-made cgroups under systemd's tree can be moved or removed by it.

**Practice:**

- [ ] Run `stat -fc %T /sys/fs/cgroup` and `cat /proc/self/cgroup` and say whether the host is on v1 or v2

---

## 2. Memory: the Controller Behind Every "Container OOM-Killed"

On v2 a child cgroup can only use controllers its parent passes down in `cgroup.subtree_control`. The quickest way to experiment without fighting that is a transient scope from systemd:

```bash
sudo systemd-run --scope -p MemoryMax=20M -p MemorySwapMax=0 \
  python3 -c "x = bytearray(100*1024*1024)"   # try to allocate 100 MiB
echo $?                                       # 137 = 128 + SIGKILL
```

The same by hand, as root:

```bash
echo +memory | sudo tee /sys/fs/cgroup/cgroup.subtree_control   # usually already enabled
sudo mkdir /sys/fs/cgroup/test_demo
echo 20M | sudo tee /sys/fs/cgroup/test_demo/memory.max
echo 0   | sudo tee /sys/fs/cgroup/test_demo/memory.swap.max
echo $$  | sudo tee /sys/fs/cgroup/test_demo/cgroup.procs      # move this shell in
python3 -c "x = bytearray(100*1024*1024)"                      # Killed, exit 137
grep oom_kill /sys/fs/cgroup/test_demo/memory.events           # oom_kill 1
```

Tested on a v1 host with the v1 file names (below): the Python process was `Killed` with **exit code 137** and the cgroup recorded `oom_kill 1`. The v2 files follow the kernel's cgroup-v2 documentation.

> [!failure] This is the #1 container debugging mistake
> **Exit code 137 from a container almost always means the cgroup memory limit was hit — not a ulimit, not a crash, not (usually) a bug.** The fix is either raise `--memory`/the Kubernetes `resources.limits.memory`, or fix a real memory leak — not to go hunting through application logs for a stack trace that was never written, because SIGKILL gives the process zero chance to log anything on its way out.

```bash
cat /sys/fs/cgroup/<path>/memory.current   # usage right now
cat /sys/fs/cgroup/<path>/memory.max       # the ceiling ("max" = none)
cat /sys/fs/cgroup/<path>/memory.events    # high, max, oom, oom_kill counters
cat /sys/fs/cgroup/<path>/memory.stat      # anon, file (page cache), ... breakdown
journalctl -k | grep -i "killed process"   # the kernel's own OOM record
```

| v2 file | v1 name |
| :--- | :--- |
| `memory.max` | `memory.limit_in_bytes` |
| `memory.current` | `memory.usage_in_bytes` |
| `memory.events` (`max`, `oom_kill`) | `memory.failcnt`, `memory.oom_control` |
| `memory.high` (throttle before the hard limit) | no direct equivalent |

**Practice:**

- [ ] Find your own shell's cgroup with `cat /proc/self/cgroup`
- [ ] Trigger an OOM kill with `systemd-run --scope -p MemoryMax=20M` and confirm exit code 137
- [ ] Read `memory.events` for that cgroup (or `journalctl -k`) and find the kill

---

## 3. PIDs: Capping Fork Bombs and Runaway Thread Spawning

```bash
sudo systemd-run --scope -p TasksMax=2 bash -c '/bin/true & /bin/true & /bin/true & wait'
# bash: fork: retry: Resource temporarily unavailable
```

`TasksMax=` writes `pids.max` (same name on v1 and v2). Tested on v1 with `pids.max` set to 2: forking more background processes gave `fork: retry: Resource temporarily unavailable`. This is the cgroup-level twin of the `ulimit -u` (nproc) failure in [[ulimits]]: same message, different enforcement layer. `pids.max` is what stops a fork bomb inside one container from exhausting the **whole machine's** PID table. systemd already sets a default `TasksMax` for user sessions and services.

**Practice:**

- [ ] Run a scope with `TasksMax=2` and prove fork is refused past the limit

---

## 4. CPU: Quota and Weight

```bash
sudo systemd-run --scope -p CPUQuota=10% \
  bash -c 'time python3 -c "
x=0
for i in range(200_000_000): x+=1
"'
cat /sys/fs/cgroup/<path>/cpu.max    # "10000 100000": 10 ms per 100 ms period
cat /sys/fs/cgroup/<path>/cpu.stat   # nr_throttled, throttled_usec
```

Tested on v1 with the quota at about 10% of one core: the loop took **8.9 s of real time** even though the machine was otherwise idle.

| Mechanism | v2 file | v1 files | What it does | Where you'll see it |
| :--- | :--- | :--- | :--- | :--- |
| Quota | `cpu.max` (`QUOTA PERIOD`) | `cpu.cfs_quota_us` / `cpu.cfs_period_us` | **Hard cap**, even if the CPU is otherwise idle | `docker run --cpus=1.5`, `CPUQuota=` |
| Weight | `cpu.weight` (1–10000, default 100) | `cpu.shares` (default 1024) | **Relative share** when CPUs are contended; caps nothing on an idle box | Kubernetes `requests.cpu`, `CPUWeight=` |

> [!warning] A quota throttles even an idle machine
> Unlike a weight, a quota (`--cpus=1.5`) kicks in **even if no other process wants the CPU**. This is the classic "why is my container slow, the host has tons of free CPU" ticket: check `nr_throttled` in `cpu.stat`.

---

## 5. Docker/Kubernetes: Where These Numbers Actually Come From

```bash
docker run --memory=512m --memory-swap=512m --cpus=1.5 --pids-limit=100 myimage
```

| Flag | cgroup file it writes |
| :--- | :--- |
| `--memory=512m` | `memory.max` (v1: `memory.limit_in_bytes`) |
| `--cpus=1.5` | `cpu.max` = `150000 100000` (v1: `cpu.cfs_quota_us`) |
| `--pids-limit=100` | `pids.max` |

In Kubernetes, a pod's `resources.limits` becomes the cgroup's hard ceiling and `resources.requests` becomes the weight (`cpu.weight`, `cpu.shares` on v1) used only under contention — the same distinction as Section 4's hard-quota-vs-shares table, just renamed for the Kubernetes API. `kubectl describe pod` showing `OOMKilled: true` and exit code `137` is, under the hood, exactly the same kernel mechanism just demonstrated by hand in Section 2.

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
- **"The host has 90% free CPU but my container is crawling."** A `--cpus` quota throttles regardless of host contention — check `cpu.max` and `cpu.stat` (`nr_throttled`, `throttled_usec`) for the smoking gun.
- **A runaway script inside one container slows down every other container on the box.** Missing or too-high `pids-limit` — a fork bomb exhausts the whole machine's PID table, not just that container's share.
- **Setting `--memory` with no `--memory-swap` and being surprised swap still gets used.** With only `--memory`, Docker lets the container use the same amount again in swap (total = 2× the limit) — explicit `--memory-swap` equal to `--memory` disables swap for that container entirely.
- **Monitoring tools reporting "container memory usage" numbers that don't match `top`/`free` on the host.** `top` shows host-wide memory; `memory.current` for the cgroup is the number that actually determines when the OOM killer fires for that container — always check the cgroup file directly when debugging, not host-wide tools.

---

## 7. Advanced / Troubleshooting

- **`systemd-cgtop`**: a live, `top`-style view of every cgroup's CPU, memory, and task count on a systemd host — the fastest way to see which cgroup (and therefore which service or container) is actually consuming resources right now.
- **`memory.stat`**: a detailed breakdown inside each memory cgroup (`anon`, `file`, `kernel`, ...; `rss`/`cache` on v1) — far more informative than the single `memory.current` number when diagnosing *why* a cgroup is near its limit.
- **cgroup v1/v2 "hybrid" mode**: older systemd hosts mount v1 controllers plus a v2 tree at `/sys/fs/cgroup/unified`. Don't assume v2 because that directory exists; `stat -fc %T /sys/fs/cgroup` and `/proc/<pid>/cgroup` tell you what processes really use. RHEL 10 boots v2 only.
- **`memory.high` and PSI**: v2 can throttle a cgroup at `memory.high` before the hard `memory.max`, and each cgroup has `memory.pressure`/`cpu.pressure` files. `systemd-oomd` uses that pressure to kill a cgroup before the kernel OOM killer does.
- **`memory.oom.group`** (v2): set to `1` so an OOM kill takes the whole cgroup, not one process, leaving a clean dead state an orchestrator can restart. The v1 `oom_kill_disable` switch (freeze instead of kill) has no v2 equivalent.
- **Cleaning up manually created test cgroups**: `rmdir` the cgroup directory — a cgroup can only be removed once every process has left it or exited, which is also why orphaned, empty test cgroups occasionally accumulate on hosts people have been debugging on.

---

## Self-Check Questions

> [!question]- 1. What is a cgroup, and what is a controller?
> A cgroup is a group of processes in a tree under `/sys/fs/cgroup`; every process is in exactly one. A controller (memory, cpu, io, pids) attaches limits and accounting to a group, and they apply to all of its processes and child groups.

> [!question]- 2. How do you tell whether a host uses cgroup v1 or v2?
> `stat -fc %T /sys/fs/cgroup` prints `cgroup2fs` on v2 and `tmpfs` on v1 or hybrid. On v2, `/sys/fs/cgroup/cgroup.controllers` exists and `/proc/self/cgroup` is a single `0::/...` line.

> [!question]- 3. Which current distributions use v2, and which still use v1?
> v2: default since RHEL 9 and Ubuntu 21.10 (so 22.04 and 24.04); RHEL 10 supports only v2. v1: RHEL 8 and old Docker hosts.

> [!question]- 4. Where does systemd put services and logins in the cgroup tree, and how do you see it?
> Services under `system.slice/NAME.service`, logins under `user.slice/user-UID.slice/session-N.scope`. `systemd-cgls` shows the tree; `systemd-cgtop` shows live use per group.

> [!question]- 5. A container exits with code 137. What is the most likely cause, and how do you confirm it?
> 137 = 128 + SIGKILL: usually the cgroup memory limit was hit. Check `memory.events` for `oom_kill` and `journalctl -k | grep -i "killed process"`. Fix the leak or raise the limit.

> [!question]- 6. What is the difference between `memory.max` and `memory.high`?
> `memory.max` is the hard limit: past it, the OOM killer kills a process in the group. `memory.high` is a softer threshold where the kernel throttles and reclaims before the hard limit is reached.

> [!question]- 7. What happens when a group hits `pids.max`, and which systemd setting writes it?
> New `fork()` calls fail (`fork: retry: Resource temporarily unavailable`); existing processes keep running. systemd's `TasksMax=` sets it.

> [!question]- 8. `cpu.max` shows `10000 100000`. What does it mean, and which file shows if the group is being throttled?
> 10 ms of CPU per 100 ms period: 10% of one CPU (`CPUQuota=10%`). `cpu.stat` shows `nr_throttled` and `throttled_usec`.

> [!question]- 9. How do you cap memory on a running service, and for a one-off command, the systemd way?
> `systemctl set-property SERVICE MemoryMax=512M` (persists as a drop-in). One-off: `systemd-run --scope -p MemoryMax=20M CMD`.

> [!question]- 10. Give the v1 names of `memory.max`, `memory.current` and `cpu.weight`.
> `memory.limit_in_bytes`, `memory.usage_in_bytes` and `cpu.shares`.

> [!question]- 11. How do Docker's `--memory` and a Kubernetes memory limit relate to cgroups?
> They are written into the container's cgroup as `memory.max`. A pod's CPU limit becomes `cpu.max` and its CPU request becomes `cpu.weight`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Which version | `stat -fc %T /sys/fs/cgroup` |
| A process's cgroup | `cat /proc/PID/cgroup` |
| The tree / live use | `systemd-cgls` · `systemd-cgtop` |
| Memory now / limit / events | `cat .../memory.current` · `memory.max` · `memory.events` |
| CPU limit and throttling | `cat .../cpu.max` · `cat .../cpu.stat` |
| Limit a running service | `systemctl set-property SVC MemoryMax=512M CPUQuota=50% TasksMax=200` |
| Limit one command | `systemd-run --scope -p MemoryMax=100M -p CPUQuota=20% CMD` |
| What a unit has | `systemctl show SVC -p MemoryMax,CPUQuotaPerSecUSec,TasksMax` |
| Kernel OOM record | `journalctl -k \| grep -i "killed process"` |

---

## Connections
- **Parent Node:** [[16 - Containerization]]
- **Related Notes:** [[ulimits]], [[Podman]], [[Monitoring]], [[07 - Process Management]]
