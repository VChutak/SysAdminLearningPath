---
title: "Available Memory / Disk"
parent: "[[06 - Server Review]]"
status: sub-node
difficulty: medium
aliases:
  - "Available Memory - Disk"
tags: [devops, linux, memory, free, disk, df, du, inodes, oom, swap, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Available Memory / Disk (`free`, `df`, `du`, Page Cache & OOM Diagnostics)

**Parent:** [[06 - Server Review]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> "Are we out of memory?" and "Are we out of disk?" are the two questions you answer most often on a server, and both have classic traps. **Memory:** Linux deliberately fills spare RAM with **cache**, so `free` RAM near zero is **normal**; the number that matters is **`available`**. Real trouble shows up as sustained **swapping** and the **OOM killer**. **Disk:** `df -h` isn't the whole story: you can run out of **inodes** (`df -i`), lose space to **deleted files still held open** (`lsof +L1`) or to files **hidden under a mountpoint**, and the usual suspects (logs, the journal, package caches, old kernels, container images) need regular cleanup. This note gives you a reliable routine for both.

> [!abstract] What you will be able to do after this note
> - Read `free -h` and `/proc/meminfo` correctly: used, free, buff/cache, shared, **available**, swap
> - Tell normal cache use from real memory pressure (`vmstat`, PSI), find the biggest memory users, and investigate **OOM kills**
> - Check disk **space and inodes**, find what's using space (`du`, `ncdu`, `find`), and explain `df` vs. `du` differences
> - Free space safely: logs, journal, package caches, old kernels, core dumps, containers, deleted-but-open files
> - Account for **containers and cgroups**, where `free` and `df` show the host

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Identify CPU/memory intensive processes and kill processes*; *add swap non-destructively* (see [[Swap Space\|Swap]]); storage tasks need `df`/`lsblk` checks; *preserve system journals* (journal size) |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **5.2** Hardware, storage and OS issues; **5.5** Performance issues. Topics: Troubleshooting: memory (OOM, swapping, `free`, `vmstat`), storage (`df`, `du`, inode exhaustion, full filesystems) |
> | **LPIC-1 (v5.0)** | **103.5** Create, monitor and kill processes; **104.2** Maintain the integrity of filesystems. Topics: `free`, `top`, `ps`; `df`, `du`, free space and inodes |
> | **LFCS** | Essential Commands: Troubleshoot diskspace issues; Essential Commands: Monitor and troubleshoot system performance and services |

> [!warning] Exam tip
> A Linux+ classic: *"Writes fail with 'No space left on device' but `df -h` shows free space"* → **inodes** (`df -i`). Another: *"`df` shows the disk full but `du` doesn't find the files"* → **deleted-but-open files** (`lsof +L1`). RHCSA-style: find the process using the most memory with `ps --sort=-%mem` or `top` (`M`) and kill it.

---

## 0. Set Up a Practice Area

Use a lab VM with swap. Snapshot it first (OOM tests can make it unresponsive for a moment).
```bash
sudo dnf install -y epel-release; sudo dnf install -y stress-ng ncdu sysstat lsof   # RHEL (ncdu/stress-ng from EPEL)
sudo apt install -y stress-ng ncdu sysstat lsof                                    # Ubuntu
```

---

## 1. Reading Linux Memory Accurately (`free -h` & `/proc/meminfo`)

> [!model] Mental model: free memory is wasted memory, so Linux fills it with cache
> Linux uses RAM that programs are not using to cache file data, so "free" is usually small on a healthy server. The number to watch is **available**: free memory plus the cache the kernel can drop instantly when a program needs it. Real pressure shows up as falling available memory, swapping and OOM kills, not as a small "free" column.

```layers
title: What free -h is describing
total RAM
used by programs | not reclaimable without swap ;; buff/cache | file data, mostly reclaimable ;; free | unused right now
available | roughly free + reclaimable cache: what new programs can get
```

```bash
free -h
#                total        used        free      shared  buff/cache   available
# Mem:            31Gi        9.4Gi       820Mi       240Mi        21Gi        21Gi
# Swap:          4.0Gi         12Mi       4.0Gi
free -h -s 2       # repeat every 2 seconds
free -m -w         # wide: separate buffers and cache columns
```

| Column | Meaning |
| :--- | :--- |
| **total** | Usable RAM (installed minus what the kernel/firmware reserved) |
| **used** | In use by processes and the kernel (calculated from the others; the exact formula differs slightly between `procps` versions) |
| **free** | Completely unused. **Usually small on a healthy server, and that's fine** |
| **shared** | Mostly **tmpfs** (`/dev/shm`, `/run`, tmpfs `/tmp`) and shared memory segments |
| **buff/cache** | Page cache (file contents read/written recently), buffers (block metadata), and reclaimable kernel caches. The kernel gives most of it back when programs need memory |
| **available** | The kernel's **estimate** of how much memory can be given to new or growing programs **without swapping**: free + the reclaimable part of cache and kernel slabs |

### The golden rule: look at **`available`**, not `free`
- **Unused RAM is wasted RAM.** The kernel keeps recently used file data in RAM (the **page cache**), so the next read comes from memory instead of disk. That's why a server that has been running for a while shows little `free`.
- **Not all of `buff/cache` can be freed:** tmpfs contents and shared memory are counted there, but can only go to swap, not be dropped. `available` already accounts for this, which is why you trust it.
- **Dropping caches is not a fix:** `echo 3 > /proc/sys/vm/drop_caches` only throws away useful cache (things get slower until it refills). It's for benchmarks, not for "freeing memory".

### `/proc/meminfo`: the details behind `free`
```bash
grep -E '^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SwapCached|Active|Inactive|Shmem|Slab|SReclaimable|SUnreclaim|AnonPages|Committed_AS|CommitLimit|HugePages_Total|Hugepagesize)' /proc/meminfo
```
| Field | Why you'd look |
| :--- | :--- |
| `MemAvailable` | Same as `available` |
| `AnonPages` | Memory programs allocated (heap, stack): can only be freed by the program or by swapping |
| `Cached` / `Shmem` | Page cache / tmpfs + shared memory (part of Cached, not droppable) |
| `SReclaimable` | Kernel caches that can be freed: mostly **dentry and inode caches** (large on servers with millions of files; normal) |
| `SUnreclaim` | Kernel memory that **can't** be reclaimed. Large and growing → possible kernel/driver memory leak |
| `Committed_AS` vs. `CommitLimit` | How much memory programs have *asked for* vs. the overcommit limit (Advanced A2) |
| `HugePages_Total` × `Hugepagesize` | Memory **reserved** for huge pages (databases): shows as used even if idle |

### When is memory actually a problem?
Not when `free` is low. These are the real signs:
1. **`available` is low** (roughly under 5–10% of total) **and staying low**.
2. **Sustained swap activity:** `vmstat 1` shows non-zero `si`/`so` second after second. (Some **swap used** with no ongoing `si`/`so` is normal: rarely-used pages were moved out once.)
3. **Memory pressure:** `/proc/pressure/memory` `some`/`full` values above a few percent (see [[Uptime and Load]]).
4. **OOM kills** in the kernel log, or services with `Result: oom-kill`.
5. Unexplained growth of **`SUnreclaim`**, or of one process's RSS over days (a leak).

```bash
vmstat 1 5                        # si/so, free, cache (ignore the first line)
cat /proc/pressure/memory
sar -r 1 5                        # memory usage over time (and sar -r for history; sysstat)
sar -W                            # swapping history (pswpin/s, pswpout/s)
```

### Top memory consumers
```bash
ps -eo pid,user,%mem,rss,vsz,comm --sort=-rss | head -n 11     # RSS in KiB = physical RAM in use
top                                                             # press M to sort by memory; e to change units
systemd-cgtop -m                                                # memory per service (cgroup) — includes all its processes
systemctl status nginx | grep Memory                            # one service's total (cgroup accounting)
```
- **RSS** (resident set size) = physical memory a process uses now, **including shared libraries**, so adding up RSS overcounts. **VSZ** (virtual size) includes everything mapped, even never used: ignore it for "how much RAM". For accurate per-process numbers including sharing, see **PSS** (Advanced A3).
- Per-**service** numbers (cgroups) are often more useful: PostgreSQL or PHP-FPM run many processes.

### OOM kills: when the kernel runs out
If memory (and swap) are exhausted, the kernel's **OOM killer** picks a process (usually the biggest, adjusted by `oom_score_adj`) and kills it with SIGKILL.
```bash
sudo journalctl -k -g 'out of memory|oom-kill|killed process' --since '-24h'
sudo dmesg -T | grep -iE 'oom-killer|killed process|out of memory'
# Out of memory: Killed process 2184 (java) total-vm:12582912kB, anon-rss:7340032kB, ... oom_score_adj:0
systemctl --failed                  # services killed by OOM show 'Result: oom-kill'
journalctl -u myapp | grep -i oom
```
- A **cgroup** OOM (a service or container hitting its own `MemoryMax=`/container memory limit) kills inside that cgroup even if the host has free memory. The kernel message mentions `memory cgroup out of memory` / `oom_memcg=`. Check `cat /sys/fs/cgroup/system.slice/myapp.service/memory.events` (`oom_kill` counter).
- **systemd-oomd** (Ubuntu 22.04+ desktop, Fedora; available elsewhere) kills whole cgroups **earlier**, based on memory pressure and swap use: `oomctl`, `journalctl -u systemd-oomd`.
- What to do next: find **why** memory grew (a leak? more traffic? a too-large cache setting like a JVM `-Xmx` or `shared_buffers`?), then fix the configuration, add RAM, add [[Swap Space|Swap]] as a buffer, or set limits (`MemoryHigh=`/`MemoryMax=` in the unit) so one service can't take down the whole host.

---

> [!lab] Lab `mem-read`: How much memory is really free?
> Write `/root/answers/memory.txt` with `available_mib=` the memory available for new programs in MiB, `swap_mib=` the total swap in MiB, and `cached_is_free=yes` or `no`: can most of buff/cache be given back to programs when they need it?
>
> ```bash
> lab shell
> lab check mem-read
> ```
>
> - [ ] Lab `mem-read` passed

**Practice:**

- [ ] Run `free -h` and `free -m -w`; find `MemAvailable`, `Cached`, `Buffers`, `Shmem`, `SReclaimable`, `SUnreclaim` in `/proc/meminfo`
- [ ] Read a large file (`cat /usr/lib64/*.so* > /dev/null` or a big ISO) and watch `buff/cache` grow while `available` barely changes
- [ ] Create a 1 GiB file in `/dev/shm` (`fallocate -l 1G /dev/shm/test`), watch `shared` and `buff/cache` rise **and `available` fall**; delete it
- [ ] Trigger a **contained** OOM: `sudo systemd-run --unit=memhog -p MemoryMax=200M stress-ng --vm 1 --vm-bytes 400M --timeout 30s`; find the kill in `journalctl -k` and `systemctl status memhog`/`memory.events`

## 2. Auditing Disk Space & Inodes (`df -hT`, `df -i`, `du`, `ncdu`)

### Step 1: check **both** space and inodes
```bash
df -hT -x tmpfs -x devtmpfs -x squashfs -x overlay     # real filesystems only (squashfs = Ubuntu snaps)
df -i  -x tmpfs -x devtmpfs -x squashfs -x overlay     # inodes (1 inode = 1 file/directory/symlink; see [[Inodes]])
df -h /var                                             # the filesystem that holds /var
findmnt -T /var/lib/mysql                              # which filesystem a path is on
lsblk -f                                               # devices behind the filesystems
```
- **Reserved blocks (ext4):** by default `mkfs.ext4` reserves **5%** for root, so system services and an admin's login keep working when users fill the disk. `df` computes `Use%` against the space **non-root** users can use, so it can show **100% and `Avail 0`** while `Size − Used` is still about 5% of the volume. On big **data** volumes, `tune2fs -m 1` gives most of that back (see [[Filesystems]]). XFS has no such reserve.
- `df -h` shows **binary** units (GiB, `-H` for powers of 1000): explains why a "100 GB" disk shows ~93G.

### Step 2: find what's using the space
```bash
sudo du -xh --max-depth=1 /var 2>/dev/null | sort -hr | head -n 15    # biggest directories (-x: this filesystem only)
sudo du -xhd1 /var/log | sort -hr | head                               # drill down level by level
sudo du -xsh /var/lib/* 2>/dev/null | sort -hr | head
sudo find / -xdev -type f -size +500M -exec ls -lh {} + 2>/dev/null     # files over 500 MB
sudo find /var -xdev -type f -mtime -1 -size +100M -ls 2>/dev/null      # big files changed in the last day
sudo ncdu -x /                                                          # interactive: arrows to browse, d = delete (careful!)
```
- **Always use `-x` / `-xdev`** so `du` and `find` stay on one filesystem and don't wander into `/proc`, NFS shares, or other mounted volumes. Drill down the filesystem that `df` says is full.
- `du` is slow on millions of files; `ncdu` scans once and lets you browse the result.

### Step 3: free space safely: the usual suspects

| Where | Check | Clean up |
| :--- | :--- | :--- |
| **systemd journal** | `journalctl --disk-usage` | `sudo journalctl --vacuum-size=500M` or `--vacuum-time=14d`; permanent: `SystemMaxUse=1G` in `/etc/systemd/journald.conf` (or a drop-in in `journald.conf.d/`) + `sudo systemctl restart systemd-journald` |
| **Text logs** | `sudo du -xsh /var/log/*` | Fix log rotation (`/etc/logrotate.d/`, `logrotate -d` to test); delete old **rotated** files (`*.gz`, `*.1`); for an active huge log, **truncate** it (`sudo truncate -s 0 FILE`), don't `rm` it (Section 3); see [[Logs Location]] |
| **Package cache** | `du -sh /var/cache/dnf /var/cache/apt` | RHEL `sudo dnf clean all` · Ubuntu `sudo apt clean` |
| **Old kernels** | `rpm -q kernel` · `dpkg -l 'linux-image-*' \| grep ^ii` | RHEL `sudo dnf remove --oldinstallonly` (keep count via `installonly_limit` in `/etc/dnf/dnf.conf`) · Ubuntu `sudo apt autoremove --purge`. **Never remove the running kernel** (`uname -r`) |
| **Snaps** (Ubuntu) | `snap list --all` | Old revisions: `sudo snap set system refresh.retain=2`, remove `disabled` revisions with `snap remove NAME --revision=N` |
| **Core dumps** | `coredumpctl list` · `du -sh /var/lib/systemd/coredump /var/crash` | Limit with `MaxUse=` in `/etc/systemd/coredump.conf` (old dumps are also removed by `systemd-tmpfiles` after a few days); delete old crash files after analysis |
| **Containers** | `docker system df` · `podman system df` · `sudo crictl images` | `docker image prune -a --filter "until=168h"`, `podman system prune`, remove stopped containers and unused volumes **carefully** (volumes may hold data) |
| **Temp files** | `du -xsh /tmp /var/tmp` | `systemd-tmpfiles --clean` (age rules in `/usr/lib/tmpfiles.d/tmp.conf`); don't delete files open by running programs |
| **Home directories** | `sudo du -xsh /home/* \| sort -hr` | Talk to the user; quotas for shared systems (see [[Filesystems]] Advanced) |
| **Application data** | DB data, uploads, backups left on the server | Application-specific; old local backup files are a frequent surprise |

> [!danger] Think before you delete
> Never delete files in `/var/lib/` (databases, package databases, container storage), `/boot`, or `/usr` by hand to "make space". Use the owning tool (`dnf`, `apt`, `podman`, the database's own commands). When unsure, **move** to another filesystem or **compress** first, and check with the service owner.

---

> [!lab] Lab `disk-full-find`: Find what filled the disk
> `/srv/data` is almost full. Find the directory that grew (`du -sh /srv/data/* | sort -h`), and inside it delete only the `.bak` files older than 30 days (`find -mtime +30`). Keep the newest backup and everything else. Get usage below 50%.
>
> ```bash
> lab setup disk-full-find
> lab shell
> lab check disk-full-find
> ```
>
> - [ ] Lab `disk-full-find` passed

**Practice:**

- [ ] `df -hT` and `df -i` (excluding tmpfs/squashfs) on both distros; explain the reserved-blocks difference between ext4 (Ubuntu) and XFS (RHEL)
- [ ] Find the 15 biggest directories under `/var` with `du -xhd1 | sort -hr`, then explore with `ncdu -x /var`
- [ ] Find all files over 100 MB on `/` with `find / -xdev -size +100M`
- [ ] Check and vacuum the journal (`journalctl --disk-usage`, `--vacuum-size=200M`); set `SystemMaxUse=` and restart journald
- [ ] Clean the package cache and list old kernels on both distros (don't remove the running one)
- [ ] Fill the tiny ext4 image from the [[Inodes]] lab with small files and diagnose with `df -h` vs. `df -i`

## 3. Solving the Classic `df` vs. `du` Mismatch

If `df -h /` says **98% full**, but `sudo du -xhd1 /` adds up to much less, these are the usual causes:

### 3.1 Deleted-but-open files (most common)
A process still has a deleted file open: the name is gone (so `du` doesn't see it), but the space is used until the file is closed (see [[Inodes]] Section 7).
```bash
sudo lsof +L1                                   # open files with link count 0
sudo lsof -nP +L1 | awk 'NR==1 || /\(deleted\)/' | sort -k7 -n | tail    # sorted by size
# java   2184 appuser   19w   REG   259,1  52428800000   0  419283 /var/log/app/debug.log (deleted)
```
Free the space:
- **Preferred:** make the program reopen its files: `sudo systemctl reload nginx` (for services that reopen logs on reload) or `restart`.
- **Can't restart right now:** truncate it through the process's file descriptor (`FD` column `19w` → descriptor 19):
  ```bash
  sudo truncate -s 0 /proc/2184/fd/19
  ```
  The program keeps writing; if it doesn't use append mode, the file may grow back as a **sparse** file at the old offset (shows big in `ls`, uses little space). Restart it at the next opportunity.
- **Prevention:** truncate active logs instead of deleting them, and use logrotate with a `postrotate` reload or `copytruncate`.

### 3.2 Files hidden under a mountpoint
Files written to `/data` **before** a filesystem was mounted on `/data` are hidden underneath it, but still use space on `/`. Check with a bind mount of `/` (see [[Mounts]] Advanced A4):
```bash
sudo mkdir -p /mnt/rootview && sudo mount --bind / /mnt/rootview
sudo du -xsh /mnt/rootview/data /mnt/rootview/var/lib/*       # what's stored UNDER those mountpoints
sudo umount /mnt/rootview
```

### 3.3 Other reasons
- **Reserved blocks** (ext4, Section 2).
- **Filesystem metadata** (journal, inode tables) uses space that `du` doesn't count.
- **Snapshots and reflinks** (Btrfs, XFS, LVM thin) share blocks; `du` and `df` count them differently.
- **`du` without root** skips directories it can't read: always `sudo du`.
- Your `du` crossed into or missed other filesystems: use `-x` and compare the same filesystem.

---

> [!lab] Lab `disk-inodes`: Disk full with space to spare
> An app reports "No space left on device", yet `df -h` shows free space. Find the filesystem that ran out of inodes (`df -i`), write `mount=` with its mount point to `/root/answers/inodes.txt`, and delete the session files older than 7 days in it, keeping the recent ones.
>
> ```bash
> lab setup disk-inodes
> lab shell
> lab check disk-inodes
> ```
>
> - [ ] Lab `disk-inodes` passed

**Practice:**

- [ ] Create a deleted-but-open file: `dd if=/dev/zero of=/var/tmp/big bs=1M count=500; tail -f /var/tmp/big > /dev/null & rm /var/tmp/big`; compare `df` and `du`; find it with `lsof +L1`; free it with `truncate -s 0 /proc/PID/fd/N` or by killing `tail`
- [ ] Hide files under a mountpoint (write files into an empty `/mnt/test`, then mount a filesystem there), see the `df`/`du` mismatch, and find them with the bind-mount trick

## 4. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `free`, `vmstat`, `top`, `ps` | `procps-ng` | `procps` |
| `ncdu`, `stress-ng` | **EPEL** | Main repos |
| `sar` history | `sysstat` → `/var/log/sa/` | `sysstat` → `/var/log/sysstat/` |
| Root filesystem | **XFS** (no reserved blocks; inodes dynamic) | **ext4** (5% reserved; fixed inode count) |
| Package cache | `/var/cache/dnf` → `dnf clean all` | `/var/cache/apt/archives` → `apt clean` |
| Old kernels | `dnf remove --oldinstallonly`; `installonly_limit=3` | `apt autoremove --purge` |
| Journal storage | Persistent if `/var/log/journal` exists (RHEL 9 default) | Persistent by default |
| Swap default | Swap **LV** (`rhel/swap`) | Swap **file** (`/swap.img`) on many installs |
| Early OOM handling | Kernel OOM killer (systemd-oomd available, not enabled by default) | **systemd-oomd** on Desktop 22.04+; Server: kernel OOM killer |
| Snaps | — | `/var/lib/snapd`, many squashfs mounts (`df -x squashfs`) |
| Crash dumps | `kdump` → `/var/crash`; `systemd-coredump` | `apport`/`kdump-tools` → `/var/crash`; `systemd-coredump` if installed |
| Container storage | Podman: `/var/lib/containers`, `~/.local/share/containers` | Docker: `/var/lib/docker`; snap Docker: `/var/snap/docker` |

---

## 5. What You Will Stumble Upon at Work (Modern Cloud & Container Traps)

1. **"The server uses 95% memory!" alerts.** Usually a monitoring check that uses `free` or "used incl. cache". Change it to alert on **available** memory, swap activity, PSI, or OOM events.
2. **Container hosts fill `/var`.** Images, stopped containers, and logs pile up in `/var/lib/docker` or `/var/lib/containers` (and container logs in `/var/lib/docker/containers/*/*-json.log` if no log rotation is set). Check `docker system df` / `podman system df`, prune regularly, set a log driver limit (`--log-opt max-size=`), and give container storage its own filesystem.
3. **Journal growth.** `journalctl --disk-usage` can show many GB on chatty hosts. Vacuum now, set `SystemMaxUse=` permanently. By default journald caps itself at 10% of the filesystem (max 4 GiB), which is still a lot on a small root disk.
4. **Container memory vs. host `free`.** Inside a container limited to 512 MiB, `free -h` shows the **host's** RAM. The real numbers are in the container's cgroup: `cat /sys/fs/cgroup/memory.current` and `memory.max` (from inside, on cgroup v2), `podman stats`, `docker stats`, `kubectl top pod`. Java and other runtimes need to be container-aware (modern JVMs are) to size themselves correctly.
5. **Database servers "using all the RAM."** PostgreSQL, MySQL, Elasticsearch, and Java apps reserve memory by design (buffer pools, heap, huge pages). Check their configuration before treating it as a leak, and make sure the configured sizes **fit** the RAM (leaving room for the OS and page cache).
6. **`/boot` full on Ubuntu** (separate small `/boot` with LVM installs): kernel updates fail with `No space left on device`. Remove old kernels with `apt autoremove --purge` (not by deleting files in `/boot`).
7. **Disk full = outage.** Databases stop, logins fail (no space for lastlog or `/tmp`), services crash. Monitoring should alert **early** (e.g. 80% and 90%, plus inodes), and fast-growing paths (`/var/log`, container storage, uploads, DB data) should be on **separate** filesystems so they can't fill `/`.
8. **Cloud disks:** the fix is often just to enlarge the volume online, then `growpart` + `xfs_growfs`/`resize2fs` or `lvextend -r` (see [[LVM]], [[Filesystems]]). Still find out *why* it grew.

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Alerting on `free` / "used" memory | Alert on `MemAvailable`, swap-in/out rate, PSI, OOM events | Cache makes "used" misleading |
| `echo 3 > drop_caches` cron jobs | Nothing: let the kernel manage cache | Dropping cache only slows the system down |
| `top` to find memory users | `ps --sort=-rss`, `systemd-cgtop -m`, PSS (`smem`) | Per-service and accurate totals |
| `rm` on a big active log | `truncate -s 0`, logrotate with reload/`copytruncate` | Space is actually freed |
| `du -sh /*` without `-x` | `du -xhd1 /` | Stays on one filesystem |
| Manual cleanup scripts | `systemd-tmpfiles`, logrotate, journald limits, `installonly_limit`, container prune timers | Declarative and predictable |
| One huge `/` for everything | Separate filesystems/LVs for `/var`, `/var/log`, container storage, data | One runaway path can't kill the OS |
| Adding RAM blindly | Find the cause (leak? config? load?), then size; set cgroup limits (`MemoryMax=`) | Fix the problem, contain the damage |

**Practice:**

- [ ] List the top 10 processes by RSS (`ps --sort=-rss`) and the top services by memory (`systemd-cgtop -m`)
- [ ] Kill the biggest memory user of a test workload RHCSA-style (`top` → `M` → `k`)

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Panicking about low `free` memory.** Look at `available`.
> 2. **Treating any swap usage as a problem.** Watch `si`/`so` activity, not the swap-used number.
> 3. **Dropping caches to "free memory".**
> 4. **Adding up RSS values** to explain total memory use (shared memory is counted many times).
> 5. **Checking only `df -h`** and missing inode exhaustion (`df -i`).
> 6. **Running `du` without `sudo` or without `-x`.**
> 7. **Deleting an active log file** instead of truncating it, then wondering why `df` doesn't change.
> 8. **Deleting files in `/boot`, `/var/lib`, or `/usr` by hand** instead of using the package manager or the owning tool.
> 9. **Removing the running kernel** while cleaning old ones.
> 10. **`docker system prune --volumes`** on a host where volumes hold real data.
> 11. **Reading `free` inside a container** and trusting it.
> 12. **Enlarging the disk without finding the cause**: it fills up again.

**Practice:**

- [ ] `stress-ng --vm 1 --vm-bytes 80% --timeout 60s`: watch `vmstat 1` (`si`/`so`), `free -h`, and `/proc/pressure/memory`
- [ ] `podman system df` / `docker system df`; compare `free -h` inside a memory-limited container (`podman run --rm -m 256m alpine free -m`) with `cat /sys/fs/cgroup/memory.max` inside it

---

## 8. Self-Check Questions

> [!question]- 1. `free -h` shows 300 MiB free but 20 GiB available on a 32 GiB server. Is that a problem?
> No. Most memory is page cache that the kernel frees when needed; `available` (20 GiB) is what matters.

> [!question]- 2. What does the `available` column represent?
> The kernel's estimate of memory that can be given to programs without swapping: free memory plus reclaimable cache and kernel slabs.

> [!question]- 3. Why can't all of `buff/cache` be freed?
> It includes tmpfs and shared memory (`Shmem`), which can only be swapped, not dropped.

> [!question]- 4. What are the real signs of memory pressure?
> Low `available` that stays low, sustained `si`/`so` in `vmstat`, high memory PSI, OOM kills, and growing `SUnreclaim` or process RSS over time.

> [!question]- 5. How do you find out whether the OOM killer killed something, and what?
> `journalctl -k -g 'killed process|out of memory'` (or `dmesg -T | grep -i oom`), and `systemctl --failed` / `Result: oom-kill` for services.

> [!question]- 6. What's the difference between RSS and VSZ?
> RSS: physical memory the process uses now (including shared libraries). VSZ: all virtual memory mapped, much of it unused.

> [!question]- 7. Why can an ext4 filesystem show 100% used while `Size − Used` is still 5%?
> 5% is reserved for root; `Use%` and `Avail` are calculated for non-root users.

> [!question]- 8. How do you find the biggest directories on `/var` without crossing into other filesystems?
> `sudo du -xh --max-depth=1 /var | sort -hr | head` (or `ncdu -x /var`).

> [!question]- 9. `df` says 98% full, `du` finds only 40%. Name three possible causes.
> Deleted-but-open files (`lsof +L1`), files hidden under a mountpoint, reserved blocks/metadata, snapshots/reflinks, or `du` run without root or across filesystems.

> [!question]- 10. How do you free space held by a deleted log file that a running service still writes to?
> Reload or restart the service, or truncate it through `/proc/PID/fd/N` (`truncate -s 0`).

> [!question]- 11. How do you limit the systemd journal's disk use, now and permanently?
> Now: `journalctl --vacuum-size=500M` (or `--vacuum-time=`). Permanently: `SystemMaxUse=` in `journald.conf`, then restart journald.

> [!question]- 12. How do you remove old kernels safely on RHEL and Ubuntu?
> RHEL: `dnf remove --oldinstallonly` (and `installonly_limit`). Ubuntu: `apt autoremove --purge`. Never the running kernel.

> [!question]- 13. Why is `free -h` misleading inside a container, and where are the real numbers?
> It shows the host's memory. Real usage and limit are in the container's cgroup (`memory.current`, `memory.max`) or `podman/docker stats`, `kubectl top`.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Kernel memory tuning, overcommit, accurate per-process accounting, and filesystem-specific space quirks.

### A1. Swappiness, cache pressure, and reclaim
- `vm.swappiness` (default 60; 0–200 on newer kernels): how willing the kernel is to swap anonymous memory vs. drop file cache. Databases often use 1–10; RHEL's `tuned` profiles (e.g. `throughput-performance`, `virtual-guest`) set it for you. See [[Swap Space|Swap]].
- `vm.vfs_cache_pressure` (default 100): how eagerly dentry/inode caches are reclaimed.
- `vm.min_free_kbytes`, `vm.watermark_scale_factor`: how much memory the kernel keeps free to avoid allocation stalls (tune only with a reason).
- **zram / zswap:** compressed swap in RAM, useful on small VMs (Fedora uses zram by default; RHEL and Ubuntu don't).

### A2. Overcommit
Linux lets programs allocate more virtual memory than exists (most allocations are never fully used). `vm.overcommit_memory`: `0` = heuristic (default), `1` = always allow, `2` = strict (limit = swap + `overcommit_ratio`% of RAM; see `CommitLimit`/`Committed_AS` in `/proc/meminfo`). Strict mode prevents OOM kills but makes allocations fail instead, which many programs handle badly. Some databases (Redis) recommend specific settings.

### A3. Accurate per-process memory: PSS and smaps
```bash
sudo smem -tk -s pss | tail          # PSS: shared pages divided among the processes sharing them (package smem; EPEL on RHEL)
sudo cat /proc/PID/smaps_rollup      # Rss, Pss, Shared_*, Private_*, Swap for one process
sudo pmap -x PID | tail -1           # per-mapping memory map summary
grep VmSwap /proc/PID/status         # how much of this process is in swap
```
Adding up **PSS** gives a realistic total; adding up RSS doesn't.

### A4. Protecting important processes from the OOM killer
- `cat /proc/PID/oom_score` (higher = more likely to be killed); `oom_score_adj` from −1000 (never) to 1000.
- In a unit: `OOMScoreAdjust=-500` for critical services, or `OOMPolicy=` (what systemd does when one of the service's processes is OOM-killed).
- Better than protecting one process: give services **`MemoryHigh=`** (throttle and reclaim above this) and **`MemoryMax=`** (hard limit) so a runaway service is contained in its own cgroup (see [[Creating New Services]]).

### A5. Huge pages, NUMA, and page cache tools
- **HugePages** (`vm.nr_hugepages`) are reserved at boot or runtime and show as used even when idle; Oracle/PostgreSQL/SAP use them. **Transparent huge pages** (`/sys/kernel/mm/transparent_hugepage/enabled`) are automatic; some databases recommend `madvise` or `never`.
- **NUMA** servers (multi-socket): memory is local to each CPU socket; `numactl -H` and `numastat -m` show per-node usage. One node can be full while the system has free memory elsewhere.
- What's in the page cache: `fincore FILE` (util-linux) shows how much of a file is cached; `vmtouch` (third-party) can preload or evict files.

### A6. Filesystem-specific space quirks
- **XFS:** `df` may show a little used space on a brand-new filesystem (metadata, log); speculative preallocation can make files briefly look bigger in `du` while being written.
- **Btrfs:** `df` is an estimate; use `btrfs filesystem usage /mnt` and watch for metadata space running out (see [[Filesystems]] Advanced A3).
- **LVM thin pools:** filesystems on thin LVs can show free space while the **pool** is full: watch `lvs` `Data%`/`Meta%` (see [[LVM]] Advanced A1).
- **Sparse files** (VM images, some databases): `ls -l` shows the apparent size, `du` shows real usage (`du --apparent-size` to compare).
- **Quotas:** a user can get `Disk quota exceeded` on a filesystem with plenty of space (`quota -u USER`, `xfs_quota -x -c report`).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Memory summary | `free -h` (read **available**) · `free -m -w` |
| Details | `grep -E 'MemAvailable\|Shmem\|SReclaimable\|SUnreclaim\|AnonPages' /proc/meminfo` |
| Pressure / swapping | `vmstat 1 5` (`si`/`so`) · `cat /proc/pressure/memory` · `sar -r` · `sar -W` |
| Top memory users | `ps -eo pid,user,%mem,rss,comm --sort=-rss \| head` · `top` (M) · `systemd-cgtop -m` |
| OOM kills | `journalctl -k -g 'killed process\|out of memory'` · `dmesg -T \| grep -i oom` · `systemctl --failed` |
| Service memory limit | `systemctl set-property UNIT MemoryHigh=1G MemoryMax=1500M` |
| Disk space / inodes | `df -hT -x tmpfs -x devtmpfs -x squashfs` · `df -i …` |
| Biggest directories | `sudo du -xh --max-depth=1 /var \| sort -hr \| head` · `sudo ncdu -x /` |
| Big files | `sudo find / -xdev -type f -size +500M -exec ls -lh {} +` |
| Deleted but open | `sudo lsof +L1` → reload/restart, or `sudo truncate -s 0 /proc/PID/fd/N` |
| Hidden under mounts | `mount --bind / /mnt/rootview` → `du -xsh /mnt/rootview/…` |
| Journal | `journalctl --disk-usage` · `sudo journalctl --vacuum-size=500M` · `SystemMaxUse=1G` |
| Package cache | RHEL `sudo dnf clean all` · Ubuntu `sudo apt clean` |
| Old kernels | RHEL `sudo dnf remove --oldinstallonly` · Ubuntu `sudo apt autoremove --purge` |
| Containers | `docker system df` / `podman system df` · `podman system prune` · `docker image prune -a --filter until=168h` |
| Core dumps | `coredumpctl list` · `du -sh /var/lib/systemd/coredump /var/crash` |
| Reserved blocks (ext4) | `sudo tune2fs -l DEV \| grep -i reserved` · `sudo tune2fs -m 1 DEV` (data volumes) |
| Container real memory | `cat /sys/fs/cgroup/memory.current memory.max` (inside) · `podman stats` · `kubectl top pod` |

---

## Connections
- **Parent:** [[06 - Server Review]]
- **Sibling Sub-Nodes:** [[Uptime and Load]], [[Authentication Logs]], [[Services Running]]
- **Related Spine Notes:** [[11 - Disks and Filesystems]], [[04 - Working with Files]], [[16 - Containerization]]
