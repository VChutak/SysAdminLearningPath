---
title: "Containers"
parent: "[[16 - Containerization]]"
status: sub-node
difficulty: medium
aliases:
  - "Container Runtime"
  - "Containers (Linux Kernel Internals, OCI Standards, cgroups v2, OverlayFS, Docker & Podman Runtime Architecture)"
  - "Docker"
tags: [devops, linux, rhcsa, linux-plus, containers, oci, namespaces, cgroups, overlayfs, docker, podman, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Containers (Linux Kernel Internals, OCI Standards, `cgroups v2`, `OverlayFS`, `Docker` & `Podman` Runtime Architecture)

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node Scope & Certification Focus (CompTIA Linux+ + Red Hat EX188 + Production Platform Engineering; containers left the RHCSA with RHEL 10, see [[Podman]])
> **Containers are not lightweight virtual machines.** There is no hypervisor and no guest Linux kernel running inside a container—a container is simply **one or more ordinary Linux processes running directly on the host kernel**, isolated via **Linux Namespaces**, bounded in CPU/RAM/IOPS via **Control Groups (`cgroups v2`)**, layered on disk via **Union Filesystems (`OverlayFS`)**, and restricted by **Seccomp**, **Linux Capabilities**, and **SELinux/AppArmor**. Mastering what happens under the hood turns container debugging from guesswork into standard Linux systems administration.
>
> The senior-sysadmin layer is **internalizing that every container primitive is a kernel primitive with a long history**. `clone()` and `unshare()` predate Docker by years; `cgroups` was introduced by Google engineers in 2006 and merged in 2008; `OverlayFS` was merged into Linux 3.18 in 2014. Docker did not invent these — it assembled them into a packaging and distribution model that made them usable by everyone. Once you can see the four pillars as independent kernel subsystems, everything else follows: a container that "leaks" is a namespace misconfiguration; a container that gets OOM-killed is a cgroup limit; a container whose writes vanish on restart is a `OverlayFS` upperdir that was cleaned; a container escape is a capability or `seccomp` gap. **Every container problem is a Linux problem underneath**, and the tools you already know (`nsenter`, `lsns`, `ps`, `cat /sys/fs/cgroup/...`, `ss`, `tcpdump`) are the ones you use to debug it.

---

## 1. The Four Linux Kernel Pillars Behind Every Container

> [!model] Mental model: a container is a normal process wearing blinkers and a budget
> There is no "container" object in the kernel. A container is an **ordinary process** that the kernel shows a limited view of the world (namespaces: its own PIDs, network, mounts, hostname), gives a limited budget (cgroups: memory, CPU, process count), starts on a layered filesystem (the image plus a thin writable layer), and fences in with security rules. On the host, `ps` shows it like any other process.

```
  ┌────────────────────────────────────────────────────────────────────────────┐
  │                       CONTAINER PROCESS (`nginx` / `app`)                  │
  │   Sees its own PID 1, eth0 (10.88.0.5), /etc, /var, and hostname           │
  └──────────┬───────────────────────┬────────────────────────┬────────────────┘
             │                       │                        │
             ▼                       ▼                        ▼
  ┌─────────────────────┐ ┌─────────────────────┐ ┌──────────────────────────┐
  │  1. NAMESPACES      │ │  2. CGROUPS v2      │ │  3. UNION FILESYSTEM     │
  │  (What you can SEE) │ │  (What you can USE) │ │  (Where files LIVE)      │
  │                     │ │                     │ │                          │
  │  • pid   (PID 1)    │ │  • memory.max (OOM) │ │  • OverlayFS             │
  │  • net   (eth0/lo)  │ │  • cpu.max (thrott.)│ │    - lowerdir (RO Image) │
  │  • mnt   (rootfs)   │ │  • pids.max (forks) │ │    - upperdir (RW Layer) │
  │  • uts   (hostname) │ │  • io.max (IOPS)    │ │    - merged   (Unified)  │
  │  • ipc   (shm/msg)  │ └─────────────────────┘ └──────────────────────────┘
  │  • user  (rootless) │
  │  • cgroup(hierarchy)│   4. SECURITY SANDBOX: Capabilities + Seccomp + SELinux/AppArmor
  └─────────────────────┘
```

### The Model in One Sentence
A container is a **normal Linux process** whose view of the world has been narrowed by namespaces, whose resource consumption has been bounded by cgroups, whose filesystem has been redirected by OverlayFS, and whose attack surface has been reduced by capabilities, seccomp, and MAC policies. There is no "container" object in the kernel — the kernel has never heard of Docker or Podman. This is the reason you can take a container's host PID and inspect it with every Linux tool you already know.

### Pillar 1: Linux Namespaces (`man 7 namespaces` — Isolation of Visibility)
Created via the **`clone(2)`** and **`unshare(2)`** kernel system calls, namespaces isolate global kernel resources so processes inside a container cannot see or interfere with host processes:
1. **Mount (`mnt`):** Gives the container an isolated filesystem mount table (`pivot_root` into the container image rootfs) so host `/` is invisible.
2. **Process ID (`pid`):** Isolates the PID numbering tree—the container's entrypoint becomes **`PID 1`** inside the container while simultaneously holding an ordinary host PID (e.g., `PID 28419`) on the host!
3. **Network (`net`):** Provides an isolated network stack (`lo`, virtual `eth0` wired via `veth` pair to `cni0`/`podman0`/`docker0`, private routing table, and private `nftables`/`iptables` rules).
4. **UTS (`uts` — UNIX Timesharing System):** Isolates `hostname` and NIS domain name so each container can have its own hostname (`orders-api-7f9d`).
5. **IPC (`ipc`):** Isolates System V IPC objects and POSIX message queues (`/dev/mqueue`) so processes in different containers cannot read each other's shared memory segments.
6. **User (`user`):** Maps **`UID 0` (`root`) inside the container** to an **unprivileged host UID (`100000+` via `/etc/subuid`)**—the foundation of **Rootless Containers** (`Podman` and rootless `Docker`).
7. **Cgroup (`cgroup`):** Hides the host's full `/sys/fs/cgroup` hierarchy so container monitoring tools see only the container's own cgroup root.
8. **Time (`time`, Kernel 5.6+):** Allows per-namespace `CLOCK_MONOTONIC` and `CLOCK_BOOTTIME` offsets.

### The Two Namespace Classes You Actually Touch Day-to-Day
The eight namespaces above split into two groups that matter for different reasons:

- **The "what you can see" namespaces** — `pid`, `net`, `mnt`, `uts`, `ipc`. These are what make a container feel like a separate machine. The `net` namespace is the one you inspect most often during incident response (`nsenter -n` to run `ss`/`tcpdump` against a container's network), and the `pid` namespace is the one that produces the "the app sees PID 1 but the host sees 28419" confusion.
- **The "who you are" namespaces** — `user` and `cgroup`. The `user` namespace is what makes rootless containers safe: a process that is `UID 0` inside the namespace maps to an unprivileged UID outside it, so an escape that does not break the mapping gains nothing. The `cgroup` namespace hides the cgroup hierarchy so `/proc/self/cgroup` inside the container shows the container's own cgroup root, which is why `systemctl` and cgroup-aware monitoring inside a container behave sensibly.

### Where to See the Namespaces
The mapping from host PID to namespace is in `/proc/<pid>/ns/` — a directory of magic symlinks whose targets encode the namespace inode:

```bash
# Which namespaces does host PID 28419 belong to?
sudo ls -l /proc/28419/ns/
# lrwxrwxrwx ... cgroup -> 'cgroup:[4026531835]'
# lrwxrwxrwx ... ipc    -> 'ipc:[4026531839]'
# lrwxrwxrwx ... mnt    -> 'mnt:[4026531840]'
# lrwxrwxrwx ... net    -> 'net:[4026531992]'
# lrwxrwxrwx ... pid    -> 'pid:[4026531993]'
# lrwxrwxrwx ... user   -> 'user:[4026531837]'
# lrwxrwxrwx ... uts    -> 'uts:[4026531838]'
```

The **inode number** in the brackets is the namespace identifier — two processes with the same inode are in the same namespace. This is how you answer "are these two containers sharing a network namespace?" without trusting a runtime's output: compare the `net:[...]` numbers.

`lsns` (from `util-linux`) renders the same information in a table, and `nsenter` uses it to enter a namespace by PID:

```bash
sudo lsns
#         NS TYPE   NPROCS   PID USER    COMMAND
# 4026531835 cgroup    204     1 root    /usr/lib/systemd/systemd ...
# 4026531992 net         6  2841 root    /usr/bin/containerd-shim-runc-v2 ...
# 4026531993 pid         6  2841 root    ...
```

The NPROCS column is where sharing becomes visible: a `net` namespace with 6 processes is a container's network stack, and all 6 processes in it (the app, its workers, and any sidecars if the pod shares the namespace) show up here. A `net` namespace with 200 processes is the host's.

### The `user` Namespace and Why It Is the Linchpin of Rootless
A process inside a user namespace can be `UID 0` **inside** the namespace while being mapped to an unprivileged UID **outside** it. The mapping lives in `/proc/<pid>/uid_map`:

```bash
# Inside a rootless Podman container:
cat /proc/$(podman inspect -f '{{.State.Pid}}' myapp)/uid_map
#          0       1000          1
#          1     100000      65536
# Meaning: container UID 0 → host UID 1000 (the invoking user)
#          container UIDs 1-65536 → host UIDs 100000-165535 (from /etc/subuid)
```

The power of this mapping is that **an escape from the user namespace leaves you as the unprivileged host user**, not root. A process that is `UID 0` inside the namespace and manages to get to the host filesystem (through a misconfigured volume, a kernel bug, a capability the runtime forgot to drop) is still `UID 1000` on the host and cannot read `/etc/shadow`.

The supporting files on the host:

```bash
# The range assigned to a user's subuids/subgids (required for rootless):
grep '^deploy:' /etc/subuid /etc/subgid
# deploy:100000:65536

# The kernel sysctl that makes unprivileged user namespaces possible:
sysctl kernel.unprivileged_userns_clone      # Ubuntu
sysctl user.max_user_namespaces              # RHEL/Fedora; 0 disables rootless entirely

# RHEL 8+ requires an SELinux boolean for rootless containers to share files with the host:
sudo setsebool -P container_manage_cgroup on
```

The RHEL boolean is a source of "rootless worked on my Ubuntu laptop but not on this RHEL box" — the `container_manage_cgroup` boolean is `off` by default on RHEL-family hosts, and it gates the ability of rootless containers to create their own cgroups. Without it, rootless containers on RHEL can start but cannot be properly limited, and `podman run --memory=...` fails silently or with a cryptic cgroup error.

### The `cgroup` Namespace and the `/proc/self/cgroup` Confusion
Before the cgroup namespace (Linux 4.6+), a process inside a container saw the **full host cgroup hierarchy** in `/proc/self/cgroup` — a path like `/kubepods/burstable/podabc123/....`. That leaked information about the host and made cgroup-aware tools inside the container behave incorrectly.

With the cgroup namespace, the container sees its own cgroup as `/`:

```bash
# On the host:
cat /proc/28419/cgroup
# 0::/system.slice/docker-abc123.scope

# Inside the container (with cgroup namespace):
cat /proc/1/cgroup
# 0::/
```

This is why `systemctl` inside a container now works sensibly (it sees `/` as the root), and why tools that write to `/sys/fs/cgroup/` inside a container only see their own subtree.

### Pillar 2: Control Groups v2 (`cgroups v2` — Resource Accounting & Throttling)
While namespaces restrict *visibility*, **`cgroups v2`** (`/sys/fs/cgroup/`) enforces hard resource quotas so one runaway container cannot starve the entire node:
- **`memory.max` & `memory.high`:** When container RSS + Page Cache exceeds `memory.max`, the kernel **cgroup OOM Killer** terminates processes inside that cgroup (`Exit Code 137`) *without* crashing the host!
- **`cpu.max`:** Enforces CFS bandwidth quotas (e.g., `200000 100000` = `2.0` vCPUs maximum per 100ms scheduling period).
- **`pids.max`:** Limits maximum concurrent threads/processes inside the container—neutralizing `:(){ :|:& };:` fork bombs instantly.
- **`io.max`:** Caps read/write IOPS and MB/s throughput on specific block devices.

### cgroups v1 vs. cgroups v2, and Why It Matters
Most modern distributions (RHEL 9+, Ubuntu 22.04+, Fedora 31+, Debian 11+) default to **cgroups v2**, which is a single unified hierarchy with per-controller files in each cgroup directory, rather than the v1 model where each controller (`memory`, `cpu`, `blkio`, `pids`) was a separate mount tree. The practical consequences:

- **A single path per container.** In v2, `/sys/fs/cgroup/system.slice/docker-abc123.scope/` contains `memory.max`, `cpu.max`, `pids.max`, `io.max` all in the same directory. In v1 they were scattered across `/sys/fs/cgroup/{memory,cpu,...}/`.
- **The `.max` file names are v2.** `memory.max`, `cpu.max`, `pids.max` — all v2. The v1 equivalents were `memory.limit_in_bytes`, `cpu.cfs_quota_us`, `pids.max` (this one was the same name, confusingly). Any monitoring or automation that reads the v1 names breaks on a v2 host.
- **`memory.high` is v2-only.** A soft throttle threshold between "no pressure" and "OOM kill." v1 had no equivalent. Setting `memory.high=512M` and `memory.max=1G` means the kernel starts reclaiming aggressively at 512M and kills at 1G — the difference between "the app feels slow but survives" and "the app OOMs."

Check which cgroup version a host runs:

```bash
stat -fc %T /sys/fs/cgroup/
# cgroup2fs    → v2
# tmpfs        → v1 (or hybrid; check mount | grep cgroup)
mount | grep cgroup | head -3
```

RHEL 8 and earlier default to v1; RHEL 9+ defaults to v2. Ubuntu 21.10+ and Debian 11+ default to v2. A host that runs `dockerd` with the `native.cgroupdriver=systemd` setting (the modern default) is running v2. A host that still says `native.cgroupdriver=cgroupfs` is on v1 or a hybrid setup.

### Reading the cgroup Files for a Running Container
The container's cgroup is the unit of resource accounting, and every file under it is inspectable from the host:

```bash
# Get the host cgroup path for a running container:
PID=$(podman inspect -f '{{.State.Pid}}' myapp)
CGPATH=$(awk -F: '$1=="0"{print $3}' /proc/$PID/cgroup)
echo "$CGPATH"
# /user.slice/user-1000.slice/user@1000.service/user.slice/libpod-abc123.scope/container

# Inspect the limits and current usage:
CGROOT=/sys/fs/cgroup$CGPATH
cat "$CGROOT/memory.max"        # hard limit (or "max" for unlimited)
cat "$CGROOT/memory.high"       # soft throttle threshold
cat "$CGROOT/memory.current"    # current usage
cat "$CGROOT/cpu.max"           # "quota period" (or "max period" for unlimited)
cat "$CGROOT/pids.max"          # fork-bomb ceiling
cat "$CGROOT/pids.current"      # current thread count

# Was this container OOM-killed?
grep -E 'oom_kill|oom_group_kill' "$CGROOT/memory.events"
# oom_kill 1
# oom_group_kill 0
```

The `memory.events` counters are the authoritative answer to "did this container get OOM-killed" — `oom_kill > 0` means the kernel chose a process in this cgroup. This is more reliable than parsing `dmesg`, which may not include cgroup-scoped OOM events (see the `Available Memory - Disk` note), and more reliable than the exit code `137`, which can also mean `SIGKILL` from `kill -9` or from `TimeoutStopSec`.

### `cpu.max` Syntax
`cpu.max` takes two space-separated values: `quota period`. The unit is microseconds:

- `cpu.max = "max 100000"` — unlimited (the `max` keyword). This is the default.
- `cpu.max = "200000 100000"` — 200,000 µs of CPU time per 100,000 µs period = **2.0 vCPUs**.
- `cpu.max = "50000 100000"` — 50,000 µs per 100,000 µs = **0.5 vCPUs**.

The period defaults to 100 ms (`100000 µs`), which is why most `--cpus` values are expressed in whole and fractional cores rather than being computed by hand. `--cpus=2.5` on `podman run` writes `cpu.max = "250000 100000"`.

`cpu.weight` is the *proportional* share (the v2 replacement for v1's `cpu.shares`), used when the system is contended. `cpu.max` is the *hard cap*. Both can be set; `--cpu-shares` on `podman run` writes `cpu.weight`, and `--cpus` writes `cpu.max`.

### The `pids.max` Fork Bomb Defense
A fork bomb is a shell function that recursively spawns itself:

```bash
:(){ :|:& };:
```

Without a `pids.max` limit, this exhausts the host's thread table in seconds and takes down every service on the node. With `pids.max=1024` on a container, the fork bomb exhausts the *container's* thread table, the container's processes get `fork: Resource temporarily unavailable`, and the host is untouched. The container may become unresponsive (it is out of threads) and gets restarted, but nothing else is affected.

```bash
# Enforce a thread limit on a container:
podman run --pids-limit=512 myapp

# Read it back:
cat /sys/fs/cgroup/system.slice/libpod-*.scope/container/pids.max
# 512
```

The default `pids.max` is `max` (unlimited) in most runtimes, which is why `--pids-limit` in a systemd unit or Kubernetes `pod.spec` (via `PodPidsLimit` in the kubelet config, or a `LimitRange` on the namespace) is one of the highest-value hardening steps that is skipped by default.

### `io.max` and the Block-Device Specificity
`io.max` is unique among the v2 controllers in that it is **per block device**, not global to the cgroup:

```text
# <major>:<minor>  rbps  wbps  riops  wiops
8:0               10485760  5242880  1000   500
```

The device numbers come from `ls -l /dev/sda` or `stat -c '%t:%T' /dev/sda`. Setting a limit on `8:0` limits I/O to `sda` only; a container doing reads on `sda` and writes on `sdb` has a single `io.max` line per device. Kubernetes' `blkio` resource limits use this mechanism on v2; Docker's `--device-read-bps`/`--device-write-bps`/`--device-read-iops`/`--device-write-iops` all write to `io.max`.

The reason this matters during incident response: a database container doing sequential backups can saturate the host disk's IOPS without exceeding its `cpu.max` or `memory.max`, and `io.max` is the only cgroup control that sees it. A container that "just does not respond" while the host is otherwise idle is sometimes the container **waiting on its own I/O** (because `io.max` throttled it), not doing CPU work.

### The cgroup OOM Killer vs. the Host OOM Killer
Two different OOM events, and confusing them is common:

- **cgroup OOM** — `memory.max` is exceeded inside the container's cgroup; the kernel kills a process **in that cgroup** (usually the one with the highest `oom_score`). The host is fine. `memory.events` shows `oom_kill 1`. The container exits `137`. `dmesg` may **not** show an `oom-killer` line.
- **Host OOM** — the host has no memory to give; the kernel's global OOM killer chooses a victim from **anywhere on the host**, including a random container's process, or a host daemon. `dmesg` shows `Out of memory: Killed process`. This is the one that produces "the host went down and unrelated containers restarted."

Configuring `memory.max` on every container converts host-OOM chaos into container-OOM predictability. A container without a `memory.max` is a container that, at its worst moment, becomes *the host's problem* rather than *its own*.

### Pillar 3: Union Filesystem (`OverlayFS`) & Copy-on-Write (CoW)
Container images consist of immutable, content-addressable compressed tar layers (`sha256:...`). At container startup, the kernel mounts an **`OverlayFS`** stack:
- **`lowerdir` (Read-Only):** One or more stacked base image layers (e.g., `ubuntu:24.04` + `python:3.12` + `app-code`), shared in physical RAM Page Cache across 50 running replicas of the same image!
- **`upperdir` (Read-Write Ephemeral Layer):** Thin writable layer created per container. When a container modifies a file from `lowerdir`, `OverlayFS` performs a **Copy-up** into `upperdir` before writing; when it deletes a file from `lowerdir`, `OverlayFS` writes a **`whiteout` character device (`0,0`)** in `upperdir` hiding the lower file.
- **Why Volumes Are Mandatory for Stateful Workloads:** Everything in `upperdir` is **destroyed forever when the container is removed** (`podman rm` / `docker rm`), and `OverlayFS` copy-up adds heavy write amplification for databases. Always mount external storage (**Named Volumes** or **Bind Mounts**) for databases, uploads, and logs!

### The Layer Model, in Practice
An image's `manifest.json` (or `podman inspect <image>` / `docker inspect <image>`) lists the layers in order, base to top. When a container starts:

1. Every layer is extracted to its own directory: `/var/lib/containers/storage/overlay/<hash>/diff/` (Podman) or `/var/lib/docker/overlay2/<hash>/diff/` (Docker).
2. `OverlayFS` mounts them as `lowerdir=<topmost>:<next>:...:<base>`, `upperdir=<per-container>`, `merged=<where the container sees it>`.
3. The container's process runs with `merged` as its root — and from its point of view, there is one filesystem, not N layers.

The `mount -t overlay` line that produces this is visible from the host:

```bash
# See the OverlayFS mount for a running container:
mount | grep overlay | head -2
# overlay on /var/lib/containers/storage/overlay/<hash>/merged type overlay
#   (rw,relatime,lowerdir=/var/lib/.../diff:/var/lib/.../diff:...,upperdir=/var/lib/.../diff,workdir=/var/lib/.../work)
```

The `lowerdir` list is the image layers, `upperdir` is the per-container writable layer, `workdir` is the internal scratch space OverlayFS uses to make atomic changes.

### Copy-Up, Whiteouts, and Why `rm` in a Container Does Not Shrink It
When a process inside the container modifies a file that lives in `lowerdir`:

1. OverlayFS **copies the file up** to `upperdir` (the whole file, not just the changed blocks).
2. The modification is written to the copy in `upperdir`.
3. Future reads see the modified copy because OverlayFS checks `upperdir` first, then falls through to `lowerdir` in order.

The cost of this is **write amplification**: writing 1 byte to a 100 MB file copies the entire 100 MB file into `upperdir` first. A database in a container with its data directory in `upperdir` is therefore paying a full copy of every file it touches on first write — which is why "just put the database in the container" is a footgun.

When a process deletes a file that lives in `lowerdir`, OverlayFS cannot actually delete it (the lower layer is read-only). Instead, it creates a **whiteout** in `upperdir` — a character device with major/minor `0,0`:

```bash
# In the container's upperdir:
ls -la /var/lib/containers/storage/overlay/<hash>/diff/
# c--------- 1 root root 0, 0 Nov 25 14:02 deleted-file.log
```

The whiteout hides the file from the merged view but does not free any space — the lower layer still contains the file, and the container's `upperdir` has only a zero-byte marker. This is why `rm /big-file-in-image` inside a container **frees no space on disk**: the layer is still there, and the only thing that changed is a tiny whiteout.

The right fix is to not put large files in the image in the first place, or to rebuild the image without them. `podman system df` / `docker system df` shows the reclaimable space, and `podman system prune` / `docker system prune` is what actually frees it.

### The Shared Page Cache Is the Hidden Efficiency
Fifty replicas of the same image share the same `lowerdir`. The kernel caches the file content of the image layers **once** in page cache, and all fifty containers read from that cache. A `python:3.12-slim` image at 140 MB occupies 140 MB of page cache regardless of whether 1 or 50 containers are running.

This is why:
- **Rebuilding a base image invalidates the cache** for every container using it — a mass restart causes a page-cache cold start, and the first reads of a new base image are from disk.
- **The `upperdir` is the only per-container disk cost** — and it is often tiny (a config file, a lock file, some logs), which is why 50 nginx containers might use 50× 1 MB instead of 50× 140 MB.
- **`fincore`** (from `util-linux`) shows how much of a file is in page cache, useful when diagnosing "why is the container slow on first request after deploy" — it is page-cache misses on the newly built image.

### Pillar 4: Kernel Security Sandboxing (Capabilities, Seccomp & SELinux/AppArmor)
1. **Linux Capabilities (`man 7 capabilities`):** Breaks omnipotent `UID 0` (`root`) into ~40 granular privileges. Container runtimes drop dangerous capabilities (`CAP_SYS_ADMIN`, `CAP_NET_ADMIN`, `CAP_SYS_MODULE`, `CAP_SYS_TIME`) by default, keeping only ~14 safe ones (`CAP_NET_BIND_SERVICE`, `CAP_CHOWN`, `CAP_SETUID`, etc.).
2. **Seccomp (`Secure Computing Mode`):** Filters ~44 dangerous Linux kernel system calls (`reboot`, `kexec_load`, `mount`, `ptrace`, `init_module`) at the kernel ABI boundary (`EPERM`).
3. **Mandatory Access Control (`SELinux` on RHEL/Fedora vs. `AppArmor` on Ubuntu/Debian):** Labels every container process (`container_t`) and volume directory (`container_file_t`) so even a zero-day container runtime escape cannot read host `/etc/shadow` or `/var/lib/kubelet` secrets!

### The Capability Set, Concretely
A capability is a bit; the process either has it or not. The default set for a container is roughly:

```
CAP_AUDIT_WRITE    CAP_CHOWN        CAP_DAC_OVERRIDE   CAP_FOWNER
CAP_FSETID         CAP_KILL          CAP_MKNOD          CAP_NET_BIND_SERVICE
CAP_NET_RAW        CAP_SETFCAP       CAP_SETGID         CAP_SETPCAP
CAP_SETUID         CAP_SYS_CHROOT
```

The ones that are **not** in the default set, and why:

- `CAP_SYS_ADMIN` — the "root of roots." `mount`, `pivot_root`, `unshare`, `setns`, `bpf`, and dozens more. A container with `CAP_SYS_ADMIN` can do everything the host kernel allows, including mount the host's `/` if the mnt namespace is misconfigured. Never add it unless the container is *the* container runtime.
- `CAP_NET_ADMIN` — configure network interfaces, routes, iptables. Needed only by containers that *manage* networking, not ones that use it.
- `CAP_SYS_PTRACE` — `ptrace()` any process, including host processes if the pid namespace allows. Debugging tools need it; production containers almost never do.
- `CAP_SYS_MODULE` — load kernel modules. This is effectively "own the kernel." No container should have it.

The `--cap-add` and `--cap-drop` flags are how you change the set, and the only sane pattern is **`--cap-drop=ALL --cap-add=<the specific one>`**. Adding to the default set is how `CAP_NET_ADMIN` ends up in a web application container.

```bash
# The safe pattern:
podman run --cap-drop=ALL --cap-add=NET_BIND_SERVICE myapp

# The unsafe pattern (do not do this):
podman run --privileged myapp       # --privileged = all capabilities + no seccomp + no MAC
```

`--privileged` disables every sandbox at once. It exists for nested container runtimes and kernel debugging, not for application containers. A `--privileged` container is a container in name only — the host's resources are effectively exposed.

### Seccomp Profiles
The **default seccomp profile** in Docker and Podman allows roughly 300 syscalls and blocks the ones with the highest potential for harm (`mount`, `reboot`, `kexec_load`, `init_module`, `swapon`, `ptrace` for unprivileged containers, and many more). A blocked syscall returns `EPERM` to the process, which usually manifests as a program failing with `Permission denied` even though file permissions are fine.

The two ways this matters in practice:

- **A program needs a syscall the default profile blocks.** The error is `EPERM` on a syscall the program does not name, so it is confusing. The fix is either `--security-opt seccomp=unconfined` (dangerous) or a custom profile that allows the specific syscall. The diagnostic is `strace -f` on the program to see which syscall got `EPERM` — but `strace` requires `CAP_SYS_PTRACE` and may not work inside the container, so the diagnostic usually happens on a copy of the image on the host.
- **A container needs to be more restricted than the default.** The custom profile is a JSON file that lists allowed syscalls; `--security-opt seccomp=/path/to/profile.json` applies it. High-security environments (financial, government) ship a custom profile per application; most teams use the default.

The default profile is why `curl http://example.com` inside a distroless container might work but `ping` fails — `ping` uses `CAP_NET_RAW` and the raw socket syscalls, which the default profile allows only for `CAP_NET_RAW` processes, and distroless images typically do not have `ping` anyway. It is also why a container running `sshd` inside a container is more painful than expected: `sshd` uses `setuid()` in ways the seccomp profile sometimes blocks.

### SELinux Labels for Containers (RHEL Family)
On RHEL/Fedora/CentOS, SELinux labels **every process and every file**, and the container's world has its own label types:

- **`container_t`** — the type of a container process.
- **`container_file_t`** — the type of a file the container is allowed to read/write.
- **`container_var_lib_t`** — the type of `/var/lib/containers/`.
- **`svirt_sandbox_file_t`** — for some podman volumes.

The consequence: a bind mount from the host into a container will **not** be readable by the container unless the host path is relabeled for the container's context. `podman run -v /host/path:/container/path:z` (lowercase z) relabels the path for the container; `:Z` (uppercase) relabels for *this container only*, for private data. Without `:z`/`:Z`, the container gets a `Permission denied` even though `ls -l` shows `rw` for the container's user.

```bash
# The diagnostic for a permission-denied-on-volume with SELinux enforcing:
ausearch -m avc -ts recent | grep container_t

# Check the label on a host path:
ls -Z /host/path
# unconfined_u:object_r:user_home_t:s0 ...

# After :z:
# system_u:object_r:container_file_t:s0 ...
```

The `:z`/`:Z` behavior is Podman-specific in its convenience; Docker on RHEL still needs `chcon` or a proper `semanage fcontext` rule. The point for the sysadmin is that **SELinux is not optional on RHEL** — it is enforcing by default, and every volume mount is a SELinux decision whether the user knows it or not.

On Ubuntu/Debian, the equivalent is **AppArmor**, and the default profiles for container runtimes (`docker-default`, `cri-containerd.apparmor.d`) restrict what container processes can do. The difference in practice: SELinux is label-based and catches more; AppArmor is path-based and easier to reason about. Both are **mandatory** for a production container host.

### The "The Sandbox Is Only as Strong as Its Weakest Pillar" Principle
A common misconception is that containers have "security" as a single property. The truth is that **an attacker needs to defeat all four pillars at once to escape**:

1. Break out of a namespace (requires a kernel bug or a misconfigured `--privileged`/`--net=host`/`--pid=host`).
2. Bypass the cgroup (rarely a security boundary by itself, but a fork bomb in a container without `pids.max` takes the host down).
3. Get around OverlayFS (usually via a mount that should not be writable, or a `:z` on a sensitive host path).
4. Find a capability or syscall that lets them reach the host kernel from there (`CAP_SYS_ADMIN`, `CAP_NET_ADMIN`, `mount()` not blocked, `ptrace()` not blocked).

The default Docker/Podman configuration defeats this chain at every step for most container escapes. **The `--privileged`, `--net=host`, `--pid=host`, `--cap-add=ALL`, `-v /:/host` combination defeats all four at once** and is the single most dangerous thing an operator can do. Almost every "container escape" in the news is a combination of a kernel bug (pillar 1/4) with a runtime misconfiguration that had already given up one of the other pillars.

---

## 2. Inspecting Live Containers from the Host Kernel Perspective

Because container processes are normal host processes, you can inspect any running container directly from the host OS using standard Linux tools:

```bash
# 1. List active Linux namespaces on the host and see which PIDs belong to isolated namespaces:
sudo lsns
sudo lsns -t net                      # List all isolated network namespaces on the host

# 2. Enter a running container's namespaces directly from the host (even if the container has NO shell/bash —
#    e.g., distroless or scratch images!):
PID=$(podman inspect -f '{{.State.Pid}}' my-distroless-app)   # (or 'docker inspect ...')
sudo nsenter -t "$PID" -n ss -tulpn                           # Run host's 'ss' inside container's network namespace!
sudo nsenter -t "$PID" -m -u -i -n -p /bin/sh                 # Enter all namespaces of the container

# 3. Inspect a container's live cgroups v2 memory & CPU limits directly from /sys/fs/cgroup:
CGROUP_PATH=$(cat /proc/"$PID"/cgroup | cut -d: -f3)
cat /sys/fs/cgroup"$CGROUP_PATH"/memory.current
cat /sys/fs/cgroup"$CGROUP_PATH"/memory.max
cat /sys/fs/cgroup"$CGROUP_PATH"/cpu.stat
```
*(Pro-tip: **`nsenter -t <PID> -n`** is an indispensable production SRE technique for debugging minimal `distroless` or `scratch` Kubernetes Pods that contain zero debugging utilities like `curl`, `ss`, or `tcpdump`—you run the host's own tools directly inside the container's network namespace!)*

### `nsenter` as the Universal Escape Hatch
The single most useful container-debugging technique in the SRE toolbox is `nsenter`. Its whole reason for existence is that a container's tools do not need to be installed if the **host's** tools can run inside the container's namespaces. The tool runs on the host (with whatever is installed there) but sees the container's namespaces, so it can inspect the container's network, processes, and mounts without the container needing `curl`, `ss`, `tcpdump`, or even a shell.

```bash
# Inspect the container's network — the host's `ss` runs but sees the container's sockets:
PID=$(podman inspect -f '{{.State.Pid}}' myapp)
sudo nsenter -t "$PID" -n ss -tulpn
sudo nsenter -t "$PID" -n ip addr show
sudo nsenter -t "$PID" -n ip route
sudo nsenter -t "$PID" -n tcpdump -i any -nn port 8080    # capture from the container's eth0

# Inspect the container's processes as seen from inside (PID 1 is the entrypoint):
sudo nsenter -t "$PID" -p ps aux
sudo nsenter -t "$PID" -p -m df -h                        # container's mount namespace + df

# Full shell inside the container's namespaces, even if the image has no shell:
sudo nsenter -t "$PID" -m -u -i -n -p /bin/sh
```

The last form is the one to remember when a distroless image needs an interactive shell. The container has no `/bin/sh`, but the **host** does, and `nsenter ... /bin/sh` runs the host's `/bin/sh` with the container's mount namespace, user namespace, network namespace, PID namespace, and IPC namespace — which is functionally "you are inside the container, with the host's tools."

The namespaces are opt-in: `-m` mount, `-u` UTS, `-i` IPC, `-n` net, `-p` PID, `-U` user, `-C` cgroup, `-T` time. Passing all six (`-m -u -i -n -p -U`) is the full "as if I am inside the container" experience. Passing just `-n` is the one you use 90% of the time, because network is the hardest thing to debug from outside and the easiest to inspect from inside.

### The `-a` Shortcut and Its Caveat
`nsenter -t "$PID" -a` enters all available namespaces, which is the quickest way to "go inside." The caveat: `-a` requires `CAP_SYS_ADMIN` (you are already root on the host if you are running `nsenter`, so this is fine), and it may fail on some kernel configurations or in containers that restrict `/proc/<pid>/ns/` access. The individual flags are the reliable form; `-a` is the convenience.

### Inspecting a Container's Filesystem Without Entering It
The `mnt` namespace is what makes the container's filesystem invisible from the host — but the mount table itself is not. You can read the container's files without entering its namespace:

```bash
# Where is the container's OverlayFS merged directory on the host?
podman inspect -f '{{.GraphDriver.Data.MergedDir}}' myapp
# or with docker:
docker inspect -f '{{.GraphDriver.Data.MergedDir}}' myapp

# The container's files are readable from the host at that path:
sudo ls "$(podman inspect -f '{{.GraphDriver.Data.MergedDir}}' myapp)/etc/nginx/nginx.conf"

# The container's writable upperdir — what the container has modified since start:
podman inspect -f '{{.GraphDriver.Data.UpperDir}}' myapp
docker inspect -f '{{.GraphDriver.Data.UpperDir}}' myapp
```

This is how you inspect a container's `/etc/passwd` without an `exec`, and how you confirm that a config change inside the container actually reached the merged view (as opposed to being a copy-up that has not yet been seen).

The `podman inspect`/`docker inspect` fields also expose the `Diff` of the container's upperdir (`docker diff <container>`), which lists files added/modified/deleted in the container since start — the fastest way to answer "what did this container write" without searching the entire filesystem.

### The `podman top` and `ps` view of the container
`podman top <container>` runs `ps` **inside the container's namespaces** and shows the container's view (PID 1 is the entrypoint). `ps aux` on the host shows the host PIDs, which is the same processes with different PIDs:

```bash
podman top myapp           # container's view
podman top myapp pid user args   # with custom columns
ps -eo pid,ppid,comm | grep -E "$(podman inspect -f '{{.State.Pid}}' myapp)"   # host view
```

The container's PID 1 is not the host's PID 1. A signal sent from the host to the container's host PID reaches the same process that the container sees as PID 1 — this is how `kill` from the host reaches the right process even when the namespaces disagree.

---

> [!lab] Lab `ctr-harden`: Run a locked-down container
> Run a container named `web` from `localhost/lab-base` that serves `/srv/ctr-web` (mounted read-only at `/www`) with `httpd -f -p 8080 -h /www`, published on port 8089. Lock it down: a read-only root filesystem, no capabilities at all, 64M of memory and at most 50 processes.
>
> ```bash
> lab setup ctr-harden
> lab shell
> lab check ctr-harden
> ```
>
> - [ ] Lab `ctr-harden` passed

## 3. OCI Standards & The Modern Container Engine Stack

The **OCI (Open Container Initiative)** defines three vendor-neutral specifications ensuring any image built with `podman build`, `docker buildx`, or `buildah` runs identically on `Podman`, `Docker`, `containerd`, or `CRI-O`:
1. **OCI Image Specification:** Manifests, JSON config, and layered filesystem tarballs.
2. **OCI Runtime Specification (`runc` / `crun`):** Low-level runtime that receives a JSON `config.json` bundle, calls `clone()`/`unshare()`, sets up `cgroups v2` and `OverlayFS`, and `execve()`s the container entrypoint.
   - **`runc`:** Go-based reference OCI runtime (default in Docker).
   - **`crun`:** Ultra-fast C-based OCI runtime (default in RHEL 9+, Fedora, and Podman—starts containers ~2x faster with tiny RAM overhead and full native `cgroups v2` support).
3. **OCI Distribution Specification:** Standard HTTP REST API for container registries (`Docker Hub`, `Quay.io`, `GHCR`, `AWS ECR`, `Harbor`).

### The Runtime Stack, Visualized
There are **three layers** between "the user typed `podman run`" and "the container is running," and knowing which layer owns which behavior is essential for debugging:

```
  ┌─────────────────────────────────────────────────────────────────┐
  │  USER-FACING CLI:   podman / docker / nerdctl / crictl          │
  │  (parses flags, resolves images, sets up volumes/ports)         │
  └──────────────────────┬──────────────────────────────────────────┘
                         │
                         ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │  HIGH-LEVEL ENGINE: docker / podman / containerd / CRI-O        │
  │  (image pull, storage driver, network setup, volume mgmt,       │
  │   calls the OCI runtime with a `config.json` bundle)            │
  └──────────────────────┬──────────────────────────────────────────┘
                         │
                         ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │  LOW-LEVEL OCI RUNTIME:   runc  /  crun  /  kata-containers     │
  │  (calls clone(), unshare(), pivot_root(), sets up cgroups,      │
  │   execve()s the entrypoint, then exits — process is now PID 1   │
  │   in the container, reparented to the shim or the runtime)      │
  └─────────────────────────────────────────────────────────────────┘
```

The **runtime** (`runc`/`crun`) is a *short-lived process*: it does the setup, `execve`s into the container's entrypoint, and then is gone. The container's PID 1 is now the entrypoint itself, reparented to the high-level engine (or to `conmon`, in Podman's case). This is why `ps` on the host shows the container's process with `PPID 1` or with a shim as parent — the runtime is not in the picture anymore.

### `runc` vs. `crun` vs. `youki` vs. `kata-containers`
- **`runc`** — the reference implementation, Go-based, runs on any Linux, is the default in Docker and in many `containerd` setups. Correct, well-audited, and a bit heavier than `crun`.
- **`crun`** — a C rewrite of `runc` that is faster to start (roughly 2× in benchmarks) and uses less memory. Default in RHEL 9+, Fedora, and Podman. Functionally equivalent; the difference is resource overhead.
- **`youki`** — a Rust OCI runtime, newer, aims to be a drop-in. Not yet a default anywhere but worth knowing.
- **`kata-containers`** — a fundamentally different design: each container runs in its own **lightweight VM** (Kata VM), giving hardware-level isolation at the cost of a real guest kernel. Used when the workload cannot trust the host's kernel (multi-tenant serverless, regulated environments). The container's process is a process in the guest kernel, and the guest kernel is the isolation boundary.

The `Kata` distinction matters: **a "container" using Kata is a VM**, and the four-pillar model does not apply — the isolation is the hypervisor. This is the mode that serverless providers use, and it is a legitimate answer to "why not just use containers" for hostile multi-tenancy. For most internal workloads, the four-pillar model is correct and Kata is overkill.

### The Distribution Layer: Registries and Image References
An image reference has three components:

```
   registry              repository              tag (or digest)
   ─────────             ──────────              ───────────────
   docker.io/library/    nginx                   :1.27
   quay.io/              prometheus/node-exporter:latest
   ghcr.io/              myorg/myapp             @sha256:abc123...
```

- **Registry**: the server hosting the image. Omitted `docker.io` (Docker Hub) is the implicit default, which is why `podman pull nginx` and `podman pull docker.io/library/nginx:latest` are the same command.
- **Repository**: the path within the registry. `library/` is the namespace for official Docker Hub images.
- **Tag vs. digest**: a tag is mutable — `nginx:latest` today may not be `nginx:latest` tomorrow. A digest (`@sha256:...`) is **immutable** and is the correct form for production, because it guarantees the image you deploy is the image you tested. `podman inspect <image> --format '{{.Digest}}'` shows the digest; `podman pull nginx@sha256:...` pulls by digest.

The **immutability** point is the single most important thing to internalize about registries. `nginx:latest` and `nginx:1.27` are both mutable — a registry administrator (or an attacker with registry access) can push a new image to either tag, and every host that pulls `nginx:latest` gets the new one. Only `@sha256:` is reproducible. Production deployments should pin by digest, and Kubernetes manifests should reference `<image>@sha256:<digest>`.

### The Registry REST API, In Brief
The OCI Distribution spec is small enough to be readable, and knowing its endpoints is useful for debugging pull failures:

- `GET /v2/` — the registry API version and auth challenge (`WWW-Authenticate: Bearer realm=...`).
- `GET /v2/<name>/manifests/<reference>` — the manifest (which lists layers and config).
- `GET /v2/<name>/blobs/<digest>` — a layer blob (the actual compressed layer).

The auth flow is: `GET /v2/` returns `401` with a `WWW-Authenticate` header pointing at a token endpoint; the client gets a token from that endpoint (with the right scopes for the pull); then retries the original request with `Authorization: Bearer <token>`. This is why "pull failed with 401" usually means "the token endpoint rejected your credentials," and the credential is in `~/.config/containers/auth.json` (Podman) or `~/.docker/config.json` (Docker). `podman login <registry>` writes the former.

---

### Daemon-Based (`Docker`) vs. Daemonless (`Podman`) Architecture
| Dimension | **Docker Engine (`dockerd`)** | **Podman (`podman` + `conmon`)** |
| :--- | :--- | :--- |
| **Background Daemon** | **Requires persistent root daemon (`dockerd` + `containerd`)**—if `dockerd` crashes or upgrades, child containers risk disruption | **100% Daemonless (fork/exec model)**—each container is a direct child of your shell or `systemd` unit, monitored by a tiny ~2 MB `conmon` process |
| **Rootless Security** | Supported (`dockerd-rootless.sh`), but rootful daemon is still the common default | **First-class Rootless by default**—unprivileged users run containers natively with zero root daemon on the host |
| **`systemd` Integration** | Requires wrapping `docker run` commands or relying on Docker's internal restart policies | **Native `systemd` Quadlets (`.container` files)**—containers are managed as first-class `systemd` services (`systemctl status/restart/journalctl`) |
| **Pod Support** | Single containers (or Compose multi-container networks) | Native **`podman pod`** (shares `net`, `ipc`, and `uts` namespaces across containers—identical to [[Kubernetes Basics\|Kubernetes]] Pods!) |

### The `dockerd` vs. `podman` Question, Without the Hype
Both runtimes are correct in 2026. The choice is about **operational fit**, not about which is "modern." The facts that should drive the decision:

- **Podman's daemonless model is a genuine operational advantage on single-purpose servers.** No background daemon to patch and restart, no "the daemon died and took the containers with it," and `systemd` integration is native (`podman generate systemd` produces a unit from a running container; Quadlet is the modern declarative form). A host with 3–5 containers and no orchestration is simpler on Podman.
- **Docker's daemon model is what most tooling assumes.** Docker Compose, Docker Swarm (still maintained), `docker buildx` multi-arch builds, and a large ecosystem of CI tooling all target Docker. If your team is already on `docker compose up`, migrating to Podman for ideological reasons is a net cost.
- **They are not mutually exclusive.** Both runtimes use the same OCI image format, so an image built for one runs on the other. Running Docker for development and Podman for production (or vice versa) works, with the caveat that `docker compose` is not `podman-compose`, and the flag sets are ~95% compatible but not 100%.
- **Kubernetes does not use either directly.** A kubelet talks to a CRI (Container Runtime Interface) implementation: **`containerd`** or **`CRI-O`**. Docker-as-a-runtime was removed from Kubernetes in 1.24; the `docker` binary is not what Kubernetes uses. `containerd` is the most common; `CRI-O` is the RHEL/Fedora/OpenShift choice and uses `crun` as its OCI runtime.

The Podman "pod" model being identical to a Kubernetes pod is not a coincidence — Podman's pod is designed to be `kubectl`-compatible, which is why `podman generate kube` produces a YAML that `kubectl apply` accepts, and `podman play kube` consumes the same YAML. This is the reason Podman is sometimes called "the Kubernetes-compatible local runtime," and it is the workflow for "develop against a local pod, deploy the same YAML to the cluster."

### `systemd` Quadlets: The Modern Podman Integration
The old way to make Podman containers start at boot was `podman generate systemd` — a tool that emits a `.service` file from a running container, with the full `podman run` command in `ExecStart=`. It works, and it is deprecated. The modern form is **Quadlet** (Podman 4.4+, RHEL 9.3+):

```ini
# ~/.config/containers/systemd/orders-api.container
[Unit]
Description=Orders API

[Container]
Image=docker.io/myorg/orders-api:1.2.3@sha256:abc123...
ContainerName=orders-api
PublishPort=8080:8080
Volume=orders-data:/var/lib/orders:Z
EnvironmentFile=%h/.config/orders-api.env
User=1001
Group=1001
DropCapability=ALL
AddCapability=NET_BIND_SERVICE
NoNewPrivileges=true
SecurityLabelDisable=false
HealthCmd=curl -fsS http://localhost:8080/healthz || exit 1
HealthInterval=30s
HealthRetries=3

[Service]
Restart=on-failure
TimeoutStartSec=120

[Install]
WantedBy=default.target
```

The systemd generator reads `.container` files at startup and produces a `.service` unit. `systemctl --user daemon-reload` picks up changes; `systemctl --user start orders-api` starts the container. The whole unit is declarative — no `podman run` in `ExecStart=`, no `podman generate` between the source of truth and the running container.

Quadlets also handle `.pod`, `.network`, `.volume`, and `.build` (Podman 4.6+) files, so the entire stack — pods, networks, volumes, images — can be declared in `~/.config/containers/systemd/` and managed by `systemd`. This is the closest thing to a native orchestrator that does not require Kubernetes, and it is the right answer for "I have 5 containers and I want them to start at boot and restart on failure" on a single host.

---

## 4. Production Dockerfile / Containerfile Best Practices

```dockerfile
# syntax=docker/dockerfile:1
# Stage 1: Build Stage (Full compiler/SDK toolchain — discarded from final image!)
FROM docker.io/library/golang:1.23-bookworm AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o /out/orders-api ./cmd/server

# Stage 2: Minimal Hardened Runtime Stage (Zero shell, zero package manager, non-root user!)
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=builder /out/orders-api /usr/local/bin/orders-api
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/orders-api"]
```

### What Each Instruction Actually Does
`FROM ... AS builder` — the first stage is a *build-time* image, not shipped. It runs full-toolchain commands; the output is only what the second stage copies.

`COPY go.mod go.sum ./` then `RUN go mod download` — this is the **layer-cache optimization**: the dependency download layer is only invalidated when `go.mod`/`go.sum` change, not when source files change. The next `COPY . .` (the source) is a separate layer, so iterating on code does not re-download dependencies.

`CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build` — a statically linked binary (no libc dependency), cross-compiled for the target architecture. This is why `distroless/static` is the base for stage 2 — it has no libc, so it needs a statically linked binary.

`FROM gcr.io/distroless/static-debian12:nonroot` — a Google-maintained base image with **no shell, no package manager, no utilities**, just the CA certificates and the `nonroot` user. ~2 MB. The `:nonroot` tag means the image's default user is `65532:65532`, not root.

`USER 65532:65532` — redundant with the base image's default, but explicit. Explicit is better: it survives a base-image change.

`ENTRYPOINT ["/usr/local/bin/orders-api"]` — **exec form**, not shell form. The container's PID 1 is the binary, not a shell. This is what makes `SIGTERM` reach the application (a shell as PID 1 does not forward signals unless the shell is `exec`'d).

### Critical Image & Runtime Hardening Rules
1. **Always Run as a Non-Root `USER` (`USER 10001` or `nonroot`):** If an attacker exploits a remote code execution vulnerability inside your web app while running as `USER root` in a rootful container, a kernel escape gives them host `root`.
2. **Use Multi-Stage Builds + Minimal Base Images (`distroless`, `ubi9-micro`, `alpine`):** Eliminates compilers, `curl`, `bash`, and package managers from production images—shrinking image size from `900 MB` to `15 MB` and cutting CVE counts by 90%+.
3. **Never Bake Secrets (`ENV`, `ARG`, `COPY .env`) Into Image Layers:** Even if you run `RUN rm -f .env` in a later `Dockerfile` instruction, the secret **remains permanently inside the earlier immutable `lowerdir` layer** (`docker history` / `podman history` exposes it trivially!). Inject secrets at runtime via `systemd` `EnvironmentFile`, mounted secret files, or Kubernetes Secrets.
4. **Always Use JSON Exec Form for `ENTRYPOINT` / `CMD`:**
   - ✓ `ENTRYPOINT ["/usr/local/bin/orders-api"]` → App runs directly as `PID 1` and receives `SIGTERM` cleanly.
   - ✗ `ENTRYPOINT /usr/local/bin/orders-api` → Wraps command in `/bin/sh -c`, swallowing `SIGTERM` signals during `stop`/rollouts!

### The SIGTERM Problem, Concretely
When Kubernetes or `podman stop` wants to stop a container, it sends `SIGTERM` to **PID 1**, waits `TimeoutStopSec` (default 10s in systemd, `terminationGracePeriodSeconds: 30` in Kubernetes), then sends `SIGKILL`. The application's ability to receive `SIGTERM` determines whether it shuts down gracefully or is killed mid-request.

The shell-form `ENTRYPOINT` problem is that the **shell** becomes PID 1, and the shell does not forward signals to its child. The application never sees `SIGTERM`; it gets `SIGKILL` after the grace period, and any in-flight requests are dropped. The exec form avoids this because the binary is PID 1 directly.

The three patterns that make an application signal-safe:

1. **The binary is PID 1 (exec form)** — the correct default. Works for Go, Rust, Java (with a proper launcher), Node (with `exec node`), Python (with `exec python`).
2. **A proper init as PID 1** — `--init` on `docker run` / `podman run` inserts a tiny `tini` (or `dumb-init`) as PID 1, which forwards signals and reaps zombies. Useful when the application *does* fork children (a shell wrapper, a supervisor).
3. **The application handles `SIGTERM` itself** — the ideal; the process catches `SIGTERM`, finishes in-flight work, and exits. This is a code concern, not a container concern.

For a shell-form `ENTRYPOINT` that must stay shell-form (a script with setup), `exec` the final command: `ENTRYPOINT ["sh", "-c", "setup && exec /app/server"]` — the `exec` replaces the shell with the binary, making it PID 1.

### Additional Hardening Beyond the Four Rules
- **Read-only root filesystem** — `--read-only` (Podman/Docker), `readOnlyRootFilesystem: true` (Kubernetes). Makes the `upperdir` read-only, so any attempt to write inside the container fails. The app must write to mounted volumes only; the config change often needed is `--tmpfs /tmp` and `--tmpfs /var/run` for paths that expect to be writable.
- **No new privileges** — `--security-opt=no-new-privileges` / `securityContext.allowPrivilegeEscalation: false`. Prevents `setuid` binaries from gaining privileges. Free, and should be on every container.
- **`--cap-drop=ALL --cap-add=<specific>`** — the safe capability pattern from §1.
- **`--pids-limit=<n>`** — the fork-bomb defense from §1.
- **`--memory=<n>` and `--memory-swap=<n>`** — set `memory.max` and the swap limit. Without both, swap can hide OOM pressure.
- **`--user <uid>:<gid>`** — explicit non-root UID, even if the image says so, so a base image change cannot silently flip to root.
- **Distroless or `scratch` base** — no shell, no package manager, no `curl` — the attack surface is the binary and its dependencies, nothing else.
- **Pinned base image digest** — `FROM golang:1.23@sha256:...` — so a base image update does not silently change the build environment.
- **Multi-arch builds** — `docker buildx build --platform linux/amd64,linux/arm64` — produces a manifest list that `podman pull` resolves to the host's architecture. This is the modern default for anything that will run on both x86 and ARM (Apple Silicon, AWS Graviton, Raspberry Pi).
- **SBOM and image signing** — `cosign sign`, `cosign verify`, `syft <image>` generates an SBOM. In 2026 this is table stakes for supply-chain compliance; `podman generate sbom` and `docker buildx build --sbom=true` produce them natively.

### The `.dockerignore` File Is Not Optional
The build context is everything in the directory tree sent to the daemon. Without a `.dockerignore`, the context includes `.git/`, `node_modules/`, test fixtures, and the developer's local `.env` — all uploaded to the builder, all able to end up in a layer if a careless `COPY . .` catches them. `COPY . .` on a repo with a `.git/` directory of 500 MB is the classic symptom: a build that takes minutes to start and a layer that is 500 MB larger than the source.

```gitignore
# .dockerignore
.git
node_modules
*.log
.env
.env.*
!.env.example
dist/
build/
*.test
```

The `!.env.example` re-includes a file the wildcard would otherwise exclude — the exception pattern is useful for keeping the schema in the image while excluding the values.

### Image Size, Layer Count, and the "One Layer Per RUN" Rule
Every `RUN` instruction creates a layer. Layers are additive (you can add, not remove, from a lower layer), so a chain like:

```dockerfile
RUN apt-get update
RUN apt-get install -y curl
RUN apt-get clean && rm -rf /var/lib/apt/lists/*
```

produces **three layers**, and the `apt-get update` cache in layer 1 and the `apt-get install` archives in layer 2 are **not removed** by the `clean` in layer 3. The image is hundreds of MB larger than it needs to be, and `docker history` shows it.

The fix is one layer that does the whole operation:

```dockerfile
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*
```

Same result, one layer, no wasted space. The pattern generalizes: **any time you `install` and `clean` in separate `RUN`s, you are shipping the intermediates.** This is why Alpine images are so small — `apk add --no-cache` does both in one layer, which is a behavior `apt-get` has no equivalent for.

### `HEALTHCHECK`, `STOPSIGNAL`, and the Meta-Instructions
Three instructions that affect runtime behavior rather than the image:

- **`STOPSIGNAL SIGQUIT`** — the signal `podman stop`/`docker stop` sends to PID 1 (default `SIGTERM`). Use it when the application handles a different signal for graceful shutdown (nginx uses `SIGQUIT`; some Java servers use `SIGINT`). Forgetting it means `stop` waits for the timeout and then `SIGKILL`s.
- **`HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD curl -fsS http://localhost:8080/healthz || exit 1`** — declares a liveness check. `podman healthcheck run <container>` runs it on demand; Kubernetes does not use `HEALTHCHECK` (it has its own probes), but Compose and Podman's systemd integration do. The check must be *inside* the container (no host tools), which is why distroless images often do not have one — no `curl` to run it.
- **`SHELL ["/bin/bash", "-euo", "pipefail", "-c"]`** — changes the shell used by `RUN` from `sh` to `bash` with strict flags. Important for any `RUN` with pipes: without `pipefail`, `RUN curl ... | tar -x` succeeds even if `curl` failed, because `tar` exited 0. This is the "the build succeeded but the artifact is corrupt" bug.

---

## 5. What You Will Stumble Upon at Work (Real-World Production Traps)

1. **Exit Code `137` (`SIGKILL` — OOM Killed vs. `TimeoutStopSec`):**
   - When a container exits with **`137`** (`128 + 9`), inspect `podman inspect <name> --format '{{.State.OOMKilled}}'` (or `dmesg -T | grep -i oom`). If `OOMKilled: true`, the container hit its `memory.max` cgroup ceiling; if `false`, the app ignored `SIGTERM` during shutdown and was killed after the grace period expired!
2. **The `localhost` / `127.0.0.1` Trap Inside Containers:**
   - Inside a container, **`127.0.0.1` refers ONLY to the container's own private loopback interface**, *not* the host machine or sibling containers! Services inside containers must listen on **`0.0.0.0`**, and reach host services via `host.containers.internal` (Podman) or `host.docker.internal` (Docker).
3. **DNS Resolution Inside Custom Networks vs. Default Bridge:**
   - On the legacy default `docker0` bridge, containers **cannot resolve each other by container name**—always create a user-defined bridge network (`podman network create app-net` / `docker network create app-net`) so embedded DNS resolves `http://postgres:5432` automatically.

### More Traps Worth Knowing
4. **Exit code `137` when `OOMKilled: false` is the `TimeoutStopSec` trap.** A container that ignores `SIGTERM` (because the app is not signal-safe, or because the shell-form `ENTRYPOINT` swallowed it) gets `SIGKILL` after the grace period, and the runtime reports `137`. Inspecting `OOMKilled` distinguishes this from a real OOM kill. The fix is the exec-form `ENTRYPOINT`, a proper `STOPSIGNAL`, and application code that handles `SIGTERM`. See §4's SIGTERM section.

5. **Exit code `143` is `SIGTERM` (128 + 15), and it is the *successful* shutdown.** If `OOMKilled: false` and the exit code is `143`, the container received `SIGTERM` and exited normally — this is the correct, healthy stop. Do not treat it as a failure in a restart-policy-aware system; `Restart=on-failure` (systemd) and `restartPolicy: OnFailure` (Kubernetes) correctly distinguish `143` from `137`.

6. **A container that "does not exist" after restart is a `--rm` trap.** `podman run --rm` deletes the container on exit. After a crash-loop, `podman ps -a` shows nothing, and the logs are gone (they were attached to the container, not a persistent volume). The diagnostic for a container that restarts and disappears is `podman events --filter event=died` — it records the died event with the exit code even for `--rm` containers. For production, do not use `--rm`; use a named container and `podman logs <name>`, with log rotation and a restart policy.

7. **The "it works in `docker run` but not in `docker compose`" trap.** Compose does not pass the same defaults: no `--network=host` (unless declared), no default `--privileged`, no inherited `--cap-add`. A container that needs a capability or a specific network must declare it in the compose file. The diagnostic is `docker compose config` — it renders the *effective* compose file with all merges and defaults, which is what the runtime sees.

8. **The `--network=host` trap.** A container run with `--network=host` shares the host's **entire** network stack: no separate `net` namespace, no isolation, no port mapping (`-p` is ignored). This is sometimes the right choice for high-performance networking (no NAT overhead), and almost always the wrong choice for a web service that "just needed to reach a port on the host." The two problems: the container's `localhost` is the host's `localhost` (a security risk if the container can bind to any port), and port collisions are real. The correct fix for "reach a host service" is a specific hostname (via `/etc/hosts` or `host.containers.internal`), not host networking.

9. **The `--privileged` trap, in practice.** `podman run --privileged` gives the container **all capabilities, all syscalls, no MAC confinement**. This is the "container escape as a service" flag. The cases where it is legitimate are narrow: nested container runtimes (running `podman` inside `podman`), kernel module loading in a build step, and some hardware access. For application containers, the correct path is `--cap-add=<specific>` with the smallest set that works, plus a `--device=` for any hardware. The security review flags `--privileged` in a compose file the way it would flag a `root` shell.

10. **Build secrets leak through `docker history` even in multi-stage builds.** Multi-stage builds do not leak the *content* of intermediate stages into the final image, but they *do* leak build arguments and environment variables that were set as `ARG` or `ENV`. The `--mount=type=secret` flag (BuildKit, `docker buildx build` / `podman build --secret`) is the correct way to pass a secret to a `RUN` without it appearing in any layer. `ARG` values are visible in `docker history` and in the final image's metadata if the stage is the final one.

11. **The `.dockerignore` is not respected by every builder.** `podman build` uses Buildah, which respects `.dockerignore` but also honors a `.containerignore` that takes precedence if both exist. A team that creates `.dockerignore` for `docker build` but runs `podman build` on the same tree may have ignored files uploaded to the build context if `.containerignore` is present and empty. The diagnostic is `podman build --logfile=-` or `buildah bud` output, which reports the context size.

12. **`docker exec` runs in the container's namespaces but not its *shell environment* unless you ask.** `docker exec myapp env` shows the container's environment variables; `docker exec myapp bash` starts a new shell that does **not** source `/etc/profile` or `~/.bashrc` (there is no interactive login). A tool that needs `PATH` from the profile does not see it. The fix is `docker exec myapp bash -lc 'command'` (login shell) or, more robustly, an absolute path — the same `$PATH` discipline as the `Command Path` note.

13. **Container "restart" in `docker` is not the same as `systemctl restart`.** `docker restart` sends `SIGTERM`, waits for `stop_grace_period` (default 10s, set with `--stop-timeout` or in compose), then `SIGKILL`, then starts a new process with the same image and the same *named* volume, but the `upperdir` is recreated (so any changes to the container's filesystem are lost). For Podman, `podman restart` is the same semantics. The `upperdir` recreation is why a config change made with `docker exec` and saved to `/etc/` is gone after restart — the container is a *new* container from the same image, with a *new* `upperdir`.

14. **The "container works but its volume is empty" trap on SELinux.** On RHEL, a bind-mounted volume with `rw` permission can still fail inside the container because SELinux labels disagree. The container process is `container_t` and the host file is `user_home_t` — the access is denied even though `ls -l` shows the container's user has `rw`. The fix is `:z` (shared, multiple containers) or `:Z` (private, this container) on the mount, or `chcon -t container_file_t /host/path`. The diagnostic is `ausearch -m avc -ts recent | grep container_t`. See §1's SELinux section.

15. **A container's `ulimits` are the host's unless explicitly set.** `podman run` inherits the host's `ulimit -n` (typically 1024 or 65536 depending on the distro) unless `--ulimit nofile=<n>:<n>` is passed. An nginx container under load with 1024 file descriptors is the "it worked in staging" bug — staging had a different `LimitNOFILE=` in the host's `systemd` config, and the container inherited that. The container's file limit is not a `docker`-specific setting; it is the host's `RLIMIT_NOFILE` for the process that ran `podman run`, subject to `--ulimit`. Setting `LimitNOFILE=65536` on the `systemd` unit that starts the container (or `--ulimit nofile=65536:65536` on `podman run`) is the fix.

16. **`shared memory` (`/dev/shm`) is 64 MB by default.** Chrome, PostgreSQL, and some ML workloads use `/dev/shm` heavily. A container with a 64 MB `/dev/shm` (the Docker default; Podman uses the host's `/dev/shm` unless `--ipc=private` or similar) hits `ENOMEM` when a program tries to `mmap` more. The fix is `--shm-size=1g` (Docker) or `--tmpfs /dev/shm:size=1g` (both). The symptom is a browser-based test crashing with "out of memory" while the container's `free` shows plenty — the `/dev/shm` is the missing piece.

17. **`docker stats` reports cgroup current usage, not RSS.** `docker stats` shows `MEM USAGE / LIMIT` — the "usage" is `memory.current` from cgroup v2, which includes page cache. A container with a large read workload shows high memory usage even if its RSS is small, because page cache counts. `docker stats --no-stream` snapshots; `docker stats` live. The `MEM %` is `usage / limit`, and it is the number to watch against `memory.max` — the same `memory.current` from `/sys/fs/cgroup/.../memory.current`.

18. **Container logs grow unboundedly by default.** `docker logs <container>` reads the JSON log file at `/var/lib/docker/containers/<id>/<id>-json.log`, and **the default driver does not rotate**. A long-running container with verbose logs fills the host's `/var/lib/docker` (and then `/var`) in days. The fix is `--log-driver json-file --log-opt max-size=10m --log-opt max-file=5` on `docker run`, or the equivalent in `/etc/docker/daemon.json` as a host-wide default. `podman` writes to the journal by default (`--log-driver journald`), which has its own rotation via `journald.conf` — a different problem with a different fix. The diagnostic for "why is `/var` full on this container host" is almost always this.

19. **Kubernetes `EmptyDir` is not a volume in the "persistent" sense.** `emptyDir: {}` creates a directory in the pod's `upperdir` (or a `tmpfs`, depending on `medium: Memory`). It is destroyed when the pod is deleted, and it is lost if the pod is evicted and rescheduled to a different node. It is correct for scratch space, wrong for anything the application expects to survive a restart. The `persistentVolumeClaim` is the right tool for state; `emptyDir` is for caches and inter-container handoffs within a single pod.

20. **The `docker.sock` mount is a root-equivalent backdoor.** A container with `-v /var/run/docker.sock:/var/run/docker.sock` can run `docker` commands against the host daemon, which means it can `docker run --privileged -v /:/host` and own the host. This is a common pattern for CI runners and monitoring agents, and it is a security decision that should be made explicitly. The safer alternatives are a socket proxy (limiting which API calls the container can make) or a dedicated API endpoint with auth. If a container needs to *read* Docker metadata, a read-only mount of `/var/run/docker.sock` is not enough — the API has no read-only mode; a proxy that blocks write endpoints is the correct control.

---

## 6. Hands-On Certification Checklist
- [ ] Run a container and inspect its namespaces (`sudo lsns`) and cgroups v2 limits (`/sys/fs/cgroup/.../memory.max`) directly from the host
- [ ] Practice using `sudo nsenter -t <CONTAINER_PID> -n ss -tulpn` to inspect sockets inside a container without `exec`-ing a shell inside it
- [ ] Build a multi-stage `Containerfile` / `Dockerfile` running as a non-root `USER` with exec-form `ENTRYPOINT`, and verify `podman history` / `docker history` exposes zero secrets
- [ ] Start a rootless Podman container, then read `cat /proc/<host_pid>/uid_map` and explain the UID mapping from container UID 0 to the unprivileged host UID
- [ ] Compare `podman inspect <ctr> | jq .GraphDriver.Data.{UpperDir,LowerDir,MergedDir}` for two replicas of the same image; explain why `lowerdir` is shared and `upperdir` is not
- [ ] Write a file inside a running container (`podman exec <ctr> touch /tmp/x`), locate it in the container's `UpperDir` on the host, remove the container, and confirm the file is gone — then repeat with a named volume and confirm the file survives
- [ ] `podman rm` a container after writing 100 MB to its `/tmp`; before deletion, note the `upperdir` size, then confirm the space is reclaimed by `podman rm`. Compare with writing 100 MB to a mounted volume (which is not in the `upperdir` and survives)
- [ ] Run a container with `--memory=128m` and a command that allocates 256 MB; observe `OOMKilled: true` in `podman inspect`, exit code `137`, and `oom_kill 1` in `memory.events` — and confirm `dmesg` has no matching host-level OOM line
- [ ] Run a container with `--pids-limit=64` and a fork bomb (`:(){ :|:& };:`); observe `pids.current` climbing to 64 and the container failing to fork, while the host remains responsive
- [ ] Run a container with `--cpus=0.5` and a busy loop, then `cat /sys/fs/cgroup/.../cpu.max` and `cpu.stat` to confirm the throttle is active
- [ ] Reproduce the `--cap-add=NET_ADMIN` need: run `ip link add dummy0 type dummy` inside a container with `--cap-drop=ALL`, observe `Operation not permitted`, then re-run with `--cap-add=NET_ADMIN` and observe it works; explain why `--cap-add=NET_ADMIN` is dangerous for a web app
- [ ] Use `--read-only --tmpfs /tmp` on a container that writes a temp file and confirm it succeeds; then remove `--tmpfs /tmp` and confirm the write fails with `Read-only file system`
- [ ] On a RHEL host with SELinux enforcing, mount a host directory into a container **without** `:z` and observe the `Permission denied`; then re-run with `:z` and confirm it works — and show the label change with `ls -Z` before and after
- [ ] Use `sudo nsenter -t <PID> -a /bin/sh` to enter a distroless-style container with no shell; confirm the host's `/bin/sh` runs inside the container's namespaces and can inspect the container's processes and files
- [ ] Inspect `podman inspect <image> --format '{{.Digest}}'` and `podman inspect <container> --format '{{.ImageDigest}}'`; pull an image by digest (`podman pull nginx@sha256:...`) and confirm it is the exact image the digest refers to
- [ ] Pull the same image by tag and by digest on two hosts and confirm the layer digests match; explain why `:latest` is not reproducible even if both hosts pull "today"
- [ ] Write a Quadlet `.container` file in `~/.config/containers/systemd/`, `systemctl --user daemon-reload`, `systemctl --user start <name>`, and confirm the container is managed as a systemd service
- [ ] Build the same image with `docker buildx build --platform linux/amd64,linux/arm64` and `podman build --platform linux/amd64,linux/arm64`; inspect the manifest list and confirm the host architecture resolves to the right entry
- [ ] Use `podman generate kube <container>` to produce a pod YAML, and `podman play kube <file>` to recreate it; identify the subset of Kubernetes fields Podman honors
- [ ] Write a `HEALTHCHECK` in a Dockerfile that uses `wget` (or a shell) to test the app's `/healthz`, run it, and confirm `podman inspect <ctr> --format '{{.State.Health.Status}}'` transitions from `starting` to `healthy`
- [ ] Deliberately break the `ENTRYPOINT` exec form (use shell form) and demonstrate that `podman stop` sends `SIGTERM` to the shell (not the app) and the app is `SIGKILL`ed after `TimeoutStopSec`; fix with the exec form and confirm the app receives `SIGTERM`
- [ ] Run `podman history <image>` on an image built with secrets in `ARG`/`ENV` and show the secret is visible; rebuild with `--mount=type=secret` and confirm it is not
- [ ] Inspect `/proc/<container_pid>/ns/` and list the namespace inodes; then start a second container sharing `--network=container:<first>` and confirm the `net:[...]` inode matches between the two

---

## Self-Check Questions

> [!question]- 1. In one sentence, what is a container?
> An ordinary Linux process whose view is narrowed by namespaces, whose resources are capped by cgroups, whose filesystem comes from OverlayFS layers, and whose attack surface is reduced by capabilities, seccomp and SELinux or AppArmor.

> [!question]- 2. Name the namespaces and what each one isolates.
> mnt (mount table), pid (process numbering, so the entrypoint is PID 1 inside), net (interfaces, routes, firewall rules), uts (hostname), ipc (shared memory and message queues), user (UID mapping), cgroup (the cgroup tree it sees), time (clock offsets).

> [!question]- 3. How does the user namespace make rootless containers possible?
> It maps UID 0 inside the container to an unprivileged host UID from the user's range in `/etc/subuid` (e.g. 100000 and up). "root" in the container has no root rights on the host.

> [!question]- 4. What does `cpu.max` = `50000 100000` mean, and how does it differ from `cpu.weight`?
> A hard cap of 50,000 µs of CPU per 100,000 µs period, i.e. half a CPU (`--cpus=0.5`). `cpu.weight` is a proportional share that only matters when the CPU is contended.

> [!question]- 5. How does `pids.max` defend against a fork bomb?
> It caps the number of processes in the container's cgroup, so a runaway fork loop fails inside the container instead of exhausting the host's process table.

> [!question]- 6. A container was killed for memory. How do you tell a cgroup OOM kill from a host OOM kill?
> Cgroup OOM: the container hit its own `memory.max`, and its `memory.events` shows `oom_kill`; the host is fine. Host OOM: the whole machine ran out, and `dmesg` shows the global OOM killer picking a victim anywhere. Setting `memory.max` on every container turns the second into the first.

> [!question]- 7. Explain OverlayFS's lowerdir and upperdir.
> lowerdir is the stack of read-only image layers, shared (and shared in the page cache) by every container from that image. upperdir is a thin writable layer per container; it disappears when the container is removed.

> [!question]- 8. Why doesn't deleting a file in a running container, or in a later Dockerfile `RUN`, make the image smaller?
> The lower layer is read-only, so OverlayFS only records a whiteout in the upper layer; the bytes are still in the earlier layer. The same is why a secret copied in and deleted later stays in the image.

> [!question]- 9. Why must a database's data directory be a volume, not the container's writable layer?
> The writable layer is lost on `podman rm`, and copy-up copies a whole file on its first change, which is heavy write amplification for big data files.

> [!question]- 10. On a RHEL host with SELinux enforcing, a bind mount gives "Permission denied" inside the container. What is the fix?
> Relabel it for containers: `-v /host/path:/data:Z` (private to one container) or `:z` (shared). Confirm with `ausearch -m avc -ts recent`.

> [!question]- 11. The container image has no `ss` or `tcpdump`. How do you inspect its network from the host?
> Enter only its network namespace with the host's tools: `PID=$(podman inspect -f '{{.State.Pid}}' NAME)`, then `nsenter -t "$PID" -n ss -tulpn` (or `ip addr`, `tcpdump`).

> [!question]- 12. What is the difference between Docker's and Podman's architecture?
> Docker clients talk to a root daemon (`dockerd`) that owns every container. Podman has no daemon: each container is a child of the command (or of systemd) and runs rootless by default. Both use OCI images and an OCI runtime such as `runc` or `crun`.

> [!question]- 13. What is a Quadlet, and what does it replace?
> A `.container` file (in `/etc/containers/systemd/` or `~/.config/containers/systemd/`) that systemd turns into a service. It replaces the deprecated `podman generate systemd`.

> [!question]- 14. Why use the exec (JSON) form for `ENTRYPOINT`?
> In shell form, `/bin/sh -c` becomes PID 1 and doesn't forward SIGTERM, so the app is SIGKILLed after the grace period. In exec form, the app is PID 1 and can shut down cleanly. If a shell wrapper is needed, end it with `exec`, or run with `--init`.

> [!question]- 15. List four hardening rules for a production image.
> Run as a non-root `USER`; use a multi-stage build on a minimal base; never put secrets in `ENV`, `ARG` or copied files; use the exec form for `ENTRYPOINT` and `CMD`. Also pin the base image by digest and keep a `.dockerignore`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Host PID of a container | `podman inspect -f '{{.State.Pid}}' NAME` |
| Its namespaces | `lsns -p PID` · `ls -l /proc/PID/ns` |
| Debug with host tools | `nsenter -t PID -n ss -tulpn` · `nsenter -t PID -p -m ps aux` |
| Its cgroup limits | `cat /proc/PID/cgroup` · `cat /sys/fs/cgroup/<path>/{cpu.max,memory.max,pids.max,memory.events}` |
| Run with limits | `podman run --cpus=1.5 --memory=512m --pids-limit=200 IMAGE` |
| Live usage | `podman stats` · `podman top NAME` |
| Rootless UID ranges | `grep $USER /etc/subuid /etc/subgid` · `podman unshare cat /proc/self/uid_map` |
| SELinux bind mount | `podman run -v /host/dir:/data:Z IMAGE` · `ausearch -m avc -ts recent` |
| Layers and size | `podman history IMAGE` · `podman image inspect IMAGE` |
| Start at boot | Quadlet `NAME.container` + `systemctl --user daemon-reload` · `systemctl --user start NAME` |
| Signal-safe start | `ENTRYPOINT ["/app/server"]` · `podman run --init ...` |
| Drop privileges | `--cap-drop=ALL --cap-add=NET_BIND_SERVICE` · `--read-only` · `--security-opt no-new-privileges` |

---

## Connections
- **Parent:** [[16 - Containerization]]
- **Sibling Sub-Node:** [[Podman]]
- **Related Spine Notes:** [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]], [[VPN & Overlay Networking]], [[Process Signals & Killing Processes]], [[09 - Service Management (systemd)]]
