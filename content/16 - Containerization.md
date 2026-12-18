---
title: "16 - Containerization"
parent: "[[Linux Roadmap]]"
order: 16
status: core-concept
difficulty: medium
tags: [devops, linux, containerization, cgroups, namespaces, ulimits, containerd, runc, docker]
category: Linux Roadmap
outcome: "Run, inspect and build containers with Podman and Docker, and explain the namespaces and cgroups that make them work."
verified: 2026-12-17
---

# 16 - Containerization

**Parent:** [[Linux Roadmap]] | **Previous:** [[15 - Troubleshooting]] | **Next:** [[17 - Shell Programming]] / [[Kubernetes Basics|Kubernetes]]

> [!info] Core Spine Node
> Containers are **not** lightweight virtual machines—they are standard Linux processes running on the host kernel, isolated and resource-bounded by native kernel primitives: **Linux Namespaces** (*what a process can see*), **Control Groups (`cgroups`)** (*how much hardware a process can consume*), and **`ulimits`**. Understanding how `containerd`, `runc`, and [[Containers|Docker]] orchestrate these kernel features bridges Linux fundamentals directly into cloud-native DevOps.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[ulimits]]: Ulimits are the per-process ceilings the kernel enforces on a single process and everything it forks: how many files it can have open, how many
1. [[cgroups]]: cgroups are the kernel mechanism that groups processes together and applies resource accounting and hard limits to the group as a whole — CPU time,
1. [[Containers]]: Containers are not lightweight virtual machines
1. [[Podman]]: Explain what a container is (and isn't) and why Podman is **daemonless** and **rootless**
1. [[Kubernetes Basics]]: cgroups and ulimits explained the kernel primitives a single container runs on, and the containerization parent covers running containers on one

## 1. The Three Linux Kernel Pillars Behind Every Container

```
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 CONTAINER PROCESS (e.g., nginx / node)              │
  ├─────────────────────────────────┬───────────────────────────────────┤
  │   LINUX NAMESPACES (Isolation)  │     CGROUPS v2 (Resource Caps)    │
  │  • PID   (Own PID 1 tree)       │  • memory.max  (Triggers OOMKill) │
  │  • NET   (Own eth0, IP, ports)  │  • cpu.max     (CPU throttling)   │
  │  • MNT   (Own root filesystem)  │  • pids.max    (Fork-bomb guard)  │
  │  • UTS   (Own hostname)         │  • io.max      (Disk IOPS limits) │
  │  • IPC   (Isolated shared mem)  │                                   │
  │  • USER  (Rootless UID mapping) │   + seccomp / AppArmor / SELinux  │
  └─────────────────────────────────┴───────────────────────────────────┘
                                    │
                       Shared Host Linux Kernel
```

---

## 2. `ulimits` (Per-Process Resource Limits)

**`ulimits`** enforce kernel limits on open file descriptors (`nofile`), max user processes (`nproc`), core dumps, and stack size—preventing a single runaway process from exhausting host resources:

```bash
# Inspect all active soft (-S) and hard (-H) resource limits for your current shell
ulimit -a

# Check max open file descriptors (default 1024 is far too low for Nginx, Java, or Prometheus!)
ulimit -n

# Inspect the live kernel limits of any running process via /proc
cat /proc/$(pgrep -n nginx)/limits
```
- Configure persistent system limits in `/etc/security/limits.conf` (for interactive logins) or via **`LimitNOFILE=65536`** inside [[09 - Service Management (systemd)]] unit files.

**Practice:**

- [ ] Run `ulimit -a` and inspect `/proc/self/cgroup` and `/proc/self/ns/` to see your shell's active cgroup and kernel namespaces

---

## 3. Control Groups (`cgroups` v2)

**`cgroups`** meter and cap CPU, memory, disk I/O, and PID counts for groups of processes—forming the exact engine behind `docker run --memory=512m --cpus=1.0` and [[Kubernetes Basics|Kubernetes]] `resources.limits`:

```bash
# Verify cgroups v2 unified hierarchy is mounted on modern Linux
stat -fc %T /sys/fs/cgroup/
# Output: cgroup2fs

# Monitor real-time CPU, Memory & I/O consumption per systemd service & container cgroup!
systemd-cgtop
```

- When a container exceeds its cgroup `memory.max` limit, the Linux kernel **OOM Killer** immediately terminates the container process (`Exit Code 137` / `OOMKilled` in Kubernetes).

**Practice:**

- [ ] Run `systemd-cgtop` while starting a [[Containers|Docker]] container with `--memory="128m" --cpus="0.5"` and observe its cgroup slice live

---

## 4. Container Runtimes (`containerd`, `CRI-O`, `runc`) & [[Containers|Docker]]

Modern container engines follow **OCI (Open Container Initiative)** standards split into modular layers:

| Layer | Examples | Role in the Stack |
| :--- | :--- | :--- |
| **Developer Engine / CLI** | [[Containers\|Docker]], **Podman** | Builds OCI images (`Dockerfile`), manages local networks/volumes, provides developer UX |
| **High-Level Container Runtime** | **`containerd`**, **`CRI-O`** | Pulls images from registries ([[Artifactory]]/[[Nexus]]/Docker Hub), manages snapshots, and implements the Kubernetes **CRI** (*Container Runtime Interface*) |
| **Low-Level OCI Runtime** | **`runc`**, **`crun`** | Spawns the actual container process by calling Linux kernel `clone()` (namespaces), configuring `cgroups` v2, and applying `seccomp` syscall filters |

```bash
# Inspect running containers directly at the containerd layer (even without Docker installed!)
sudo ctr namespaces list
sudo ctr -n k8s.io containers list
```

**Practice:**

- [ ] Use `unshare --pid --fork --mount-proc bash` to spin up a raw Linux PID namespace without Docker and run `ps aux` inside it

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[15 - Troubleshooting]] | **Continue Learning:** [[Linux Roadmap]], [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]]
- **Related Notes:** [[07 - Process Management|07 - Process Management]], [[09 - Service Management (systemd)]], [[11 - Disks and Filesystems]]
