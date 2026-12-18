---
title: "Analyzing Disk Performance"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "Analyzing Disk Performance (iostat -xz, iotop, pidstat -d & Storage Latency Bottlenecks)"
tags: [devops, linux, rhcsa, linux-plus, iostat, iotop, fio, disk-performance, iops, latency, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Analyzing Disk Performance (`iostat -xz`, `iotop`, `pidstat -d` & Storage Latency Bottlenecks)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node Scope & Production SRE Philosophy
> When `uptime` shows high load average and `top`/`vmstat` shows elevated **`wa` (`iowait`)** alongside processes stuck in **`D` (uninterruptible sleep)** state, your storage subsystem is bottlenecked. Mastering **`iostat -xz`** to distinguish **IOPS exhaustion**, **throughput saturation**, and **high device latency (`await`)**—and using **`iotop -o`** / **`pidstat -d`** to pinpoint the exact offending process—is essential for database and cloud operations.
>
> The discipline that separates a production SRE from someone reading numbers off a screen is **knowing which metric is the actual bottleneck**. A disk at 100% `%util` with 0.5 ms `await` is fine. A disk at 40% `%util` with 80 ms `await` is on fire. Always triangulate between IOPS, throughput, queue depth, and latency before drawing a conclusion—and never benchmark a live disk in a way that can corrupt it.

> [!abstract] What you will be able to do after this note
> - Tell whether the **disk** is really the problem (load, `wa`, D-state, PSI) before you dig into it
> - Read `iostat -x` column by column and classify a workload as **IOPS-, throughput- or latency-bound**
> - Find the **process** responsible with `iotop`, `pidstat -d`, and `/proc/PID/io`
> - Benchmark safely with **`fio`** (and know what *not* to run on a live disk)
> - Recognize the classic traps: cloud burst throttling, `%util` on NVMe, schedulers, writeback and `sync`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective. Supports *identify CPU/memory intensive processes and kill processes*, *adjust process scheduling* and *manage tuning profiles* (`tuned`); processes stuck in D state |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **5.2** Hardware, storage and OS issues; **5.5** Performance issues. Topics: **Troubleshooting storage and performance**: `iostat`, `iotop`, `vmstat`, `sar`, `lsof`, `dd`, I/O scheduler, high iowait |
> | **LPIC-1 (v5.0)** | Not tested: LPIC-1 has no performance objective; `vmstat`/`iostat`/`sar` and capacity planning are LPIC-2 (200.1) |
> | **LFCS** | Storage: Monitor storage performance; Essential Commands: Monitor and troubleshoot system performance and services |

> [!warning] Exam tip
> Know the *names and meaning* of `iowait`, `D` state, `await`, `%util`, queue depth, IOPS vs throughput, and which package provides the tools (**`sysstat`** gives `iostat`, `pidstat`, `sar`, `mpstat`). On a hands-on exam the quick path is usually `uptime` → `vmstat 1` → `iostat -xz 1` → `iotop`/`pidstat -d` → fix (stop/renice/`ionice` the offender, free space, correct a mount option).

---

## 0. Set Up a Practice Area (Generate Some I/O to Look At)

```bash
# Tools (sysstat = iostat, pidstat, sar;  fio = benchmark;  iotop = per-process I/O)
sudo dnf install -y sysstat iotop fio          # RHEL   (fio, iotop may need AppStream/EPEL depending on release)
sudo apt install -y sysstat iotop fio          # Ubuntu

# A scratch directory on the filesystem you want to test (NOT a system-critical one):
mkdir -p ~/iolab && cd ~/iolab
df -h .                                        # which disk is this? check free space (the test below needs ~1 GB)

# Terminal 1: create steady write load (1 GiB, bypassing the page cache so the disk really works):
dd if=/dev/zero of=./big.bin bs=1M count=1024 oflag=direct status=progress
# Terminal 2, at the same time:
iostat -xz 1 5
```
Clean up: `rm -f ~/iolab/big.bin`. Always **delete test files** and run load tests off-peak on production hosts.

---

## 1. First Question: Is Storage Even the Problem?

> [!model] Mental model: prove it is the disk, then name the pattern, then find the process
> Slow systems are often blamed on storage without proof. Work in three steps: first confirm storage is the bottleneck (iowait, tasks in `D` state, I/O pressure in PSI); then classify the workload, because a disk can be limited by **IOPS** (many small requests), **throughput** (MB/s) or **latency** (each request is slow); and only then find which process is responsible.

Don't start with `iostat`. Confirm the symptoms:
```bash
uptime                                   # load average vs. number of CPUs (nproc)
vmstat 1 5                               # column "b" = processes blocked on I/O;  "wa" = CPU % idle waiting for I/O;  "bi"/"bo" = blocks in/out
cat /proc/pressure/io                    # PSI: "some avg10=…" = % of time at least one task stalled on I/O (kernel 4.20+; on RHEL kernels PSI can be off by default: if `/proc/pressure` is missing, add `psi=1` to the kernel command line)
ps -eo stat | grep -c '^D'               # tasks in uninterruptible sleep right now
```
- **High `wa` + several `D` tasks + PSI `some` above a few percent** ≈ storage is the bottleneck.
- **High load but low `wa`, no `D` tasks** → look at CPU first ([[Uptime and Load]], [[Using top & htop]]).
- **`wa` only means "CPU had nothing to do while I/O was pending".** A busy CPU hides iowait, so low `wa` doesn't prove the disk is fine, and high `wa` on an otherwise idle box isn't always a problem.

> [!note] Linux load average counts `D` tasks
> Load average includes tasks in `D` state, not just runnable ones. A 4-core VM with load 12 and almost 0 % CPU usually has several tasks stuck waiting for storage (disk or **NFS**).

---

## 2. Block-Device Latency & Queue Analysis (`iostat -xz 1`)

Always skip the first summary report of `iostat` (which averages metrics since boot) by running **`iostat -xz 1 5`** (`-x` = extended metrics, `-z` = omit idle devices). Even simpler: add **`-y`** to omit the since-boot report entirely: `iostat -xyz 1 5`.

```bash
iostat -xz 1 3
# Device            r/s     rkB/s   rrqm/s  %rrqm r_await rareq-sz     w/s     wkB/s   wrqm/s  %wrqm w_await wareq-sz  aqu-sz  %util
# nvme0n1        412.50  18420.00     0.00   0.00    0.42    44.65 1890.00  94500.00    12.00   0.63   18.75    50.00   36.40  98.20
```

The first line of output from `iostat` is a cumulative average since boot and is almost never what you want during an active incident. The live interval reports that follow are what tell you what the disk is doing right now. Running `iostat -xz 1 3` gives you three one-second samples, which is enough to see whether the situation is sustained or a transient spike.

### Decoding the 6 Most Important `iostat -xz` Columns

| Column | Metric | Healthy Baseline vs. Bottleneck Red Flag |
| :--- | :--- | :--- |
| `r/s` & `w/s` | Read & Write **IOPS** | Compare against cloud disk provisioned IOPS (e.g., AWS gp3 baseline = 3,000 IOPS; hitting 3,000 causes cloud throttling!) |
| `rkB/s` & `wkB/s` | Read & Write **throughput** | Divide by 1024 for MiB/s; compare against the cloud EBS throughput cap (e.g., gp3 baseline = 125 MiB/s) |
| `r_await` & `w_await` | Average I/O **latency** (ms), queue wait + service time | NVMe SSD: < 1–2 ms healthy; > 10 ms = severe latency bottleneck! Cloud EBS / SAN: 1–5 ms healthy; > 20 ms = saturated or throttled storage |
| `rareq-sz` & `wareq-sz` | Average I/O **request size** (KiB) | 4–16 KiB = random database/OLTP I/O (IOPS-bound); 128–1024 KiB = sequential backup/streaming I/O (throughput-bound) |
| `aqu-sz` | Average **queue depth** | Number of I/O requests waiting in flight; `aqu-sz` > 4 on a single spinning disk indicates requests are backing up (NVMe and cloud volumes are *designed* to run deeper queues) |
| `%util` | Device **busy percentage** | 95–100% = single-queue saturation (Note: on multi-queue NVMe and RAID arrays, `%util` can hit 100% before maximum parallel IOPS is reached; always trust `await` latency first!) |

Other columns: `rrqm/s`, `wrqm/s`, `%rrqm`, `%wrqm` = requests **merged** by the block layer (high merging = sequential access); `d/s`, `dkB/s`, `d_await` = discards/TRIM (newer `sysstat`); `f/s`, `f_await` = flushes (sysstat 12.5+). Older `sysstat` (RHEL 7, Ubuntu 16.04) shows `await`, `avgrq-sz`, `avgqu-sz`, `svctm` instead; **`svctm` is obsolete and unreliable**, ignore it.

### Worked Example: Read the Sample Line

From the output above:
- **IOPS:** 412.5 + 1890 = **~2,300 IOPS**. Writes dominate (82 %).
- **Throughput:** (18,420 + 94,500) kB/s ≈ 113,000 kB/s ≈ **110 MiB/s**.
- **Request sizes:** 44.65 KiB reads, 50 KiB writes: **medium-sized**, neither pure OLTP nor pure streaming.
- **Latency:** reads 0.42 ms (excellent), writes **18.75 ms** (poor for NVMe).
- **Queue:** `aqu-sz` 36.4, `%util` 98 %.

**Little's Law** ties these together: *average queue length ≈ IOPS × latency*. Here: 1,890 × 0.01875 s + 412.5 × 0.00042 s ≈ 35.6, matching the reported 36.4. That is a good sanity check: it shows the queue is long **because writes are slow**, not because the host sends too much.

**Conclusion:** the reads are fine; the write path is slow with a deep queue while moving ~110 MiB/s. On a cloud volume with a 125 MiB/s cap this is a **throughput ceiling** (writes are throttled); on a local NVMe it points to **a write-heavy neighbour, a full SSD with garbage-collection stalls, or a failing device**. Next step: find the process (Section 3), then check the storage layer.

### The Bottleneck Triangulation Method

The single most common analytical mistake is reading a single column and drawing a conclusion. Three distinct failure modes look similar in `vmstat` but are very different in `iostat -xz`:

1. **IOPS exhaustion**: `r/s + w/s` is at or above the provisioned ceiling, `rareq-sz` / `wareq-sz` is small (4–16 KiB), and `await` is climbing. The disk is refusing to accept more operations, even though each one is small. The fix is usually to reduce the number of operations (batching, caching, index tuning) or upgrade the volume class.
2. **Throughput saturation**: `rkB/s + wkB/s` is at the provisioned cap, request sizes are large (128 KiB+), and `await` is climbing. The disk is moving as much data as it can but each operation takes longer because it's bigger. The fix is usually to compress, deduplicate, or move the workload off-band (schedule backups elsewhere, throttle with `ionice`, use a faster volume).
3. **Latency degradation**: `r/s`, `w/s`, `rkB/s`, and `wkB/s` are all below provisioned limits, but `await` is high and `aqu-sz` is growing. The disk is not being asked for more than it can handle; it is responding slowly. This is the signature of cloud throttling (burst credit exhaustion), SAN congestion, or an underlying hardware fault. Do not respond by tuning the application — respond by investigating the storage layer.

A useful quick check for distinguishing them:

```bash
# Watch the signals together over 10 seconds (-y skips the since-boot report):
iostat -xyz 1 10 | awk '/^(Device|nvme|sd|vd|xvd|md|dm)/ {print}'
```

If `%util` is near 100% and `await` is high and `aqu-sz` is climbing, the queue is backed up and you're genuinely saturated. If `%util` is low but `await` is high, something between the kernel and the physical medium is delaying completion—which is exactly the pattern of EBS burst depletion, SAN fabric congestion, or a failing drive.

### Reading `/proc/diskstats` Underneath

Every column in `iostat -xz` is derived from `/proc/diskstats`, which is worth knowing because it's what you'll reach for when `iostat` isn't installed or when you're in a minimal container:

```bash
grep -E 'nvme0n1|sda' /proc/diskstats
# Field 1-2: major, minor        Field 3: device name
# Fields 4-7: reads completed, reads merged, sectors read, ms spent reading
# Fields 8-11: writes completed, writes merged, sectors written, ms spent writing
# Fields 12-13: I/Os currently in progress, ms spent doing I/O
# Fields 14-17: weighted ms spent doing I/O, discards completed, discards merged, sectors discarded
# Fields 18-20: ms spent discarding, flush requests completed, ms spent flushing
```

The counters are **cumulative since boot**; `iostat` takes two samples and divides the **difference** by the interval. The `await` figure is literally (Δ ms spent reading or writing) / (Δ reads or writes completed). Understanding that makes it easier to see why a low-throughput workload with slow responses shows high `await`—the numerator grows while the denominator doesn't. A **sector** here is always 512 bytes, whatever the disk's real block size.

---

## 3. Pinpointing Which Process Is Hammering the Disk (`iotop` & `pidstat -d`)

Once `iostat -xz 1` confirms storage saturation, identify the exact culprit process:

```bash
# 1. Interactive live per-process disk I/O monitor (-o = ONLY show processes actively doing I/O right now,
#    -P = show processes rather than individual threads, -a = accumulated I/O since iotop started):
sudo iotop -oPa

# 2. Non-interactive scriptable per-process disk I/O (from 'sysstat' package):
pidstat -d 1 5
# Columns: kB_rd/s, kB_wr/s, kB_ccwr/s (cancelled writes), iodelay (clock ticks spent waiting on block/swap I/O!)

# 3. List all processes currently frozen in uninterruptible 'D' (disk/NFS sleep) state + exact kernel wait function:
ps -eo pid,user,stat,wchan:24,comm | awk '$3 ~ /D/'
```

### Which Tool to Reach For

Each of the three tools above answers a different question, and knowing which to reach for saves minutes during an incident:

- **`iotop -oPa`** is for interactive exploration on a live box. `-o` filters to processes actively doing I/O (otherwise most rows are zero), `-P` shows processes rather than threads (which collapses a 32-thread JVM into one row), and `-a` shows accumulated rather than instantaneous rates. It requires root and it requires the kernel's `TASK_DELAY_ACCT` and `TASK_IO_ACCOUNTING` options (present on RHEL/Rocky/Ubuntu kernels, but not always on embedded or container-optimized ones). On recent kernels delay accounting is also **off at runtime** unless enabled: `sudo sysctl kernel.task_delayacct=1` (or boot with `delayacct`), otherwise the `IO>` and `SWAPIN` columns stay empty.
- **`pidstat -d`** is for scripts and log collection. It's part of the `sysstat` package and its output is column-stable, which is why it ends up in monitoring agents and incident runbooks. The `iodelay` column is the killer feature: it shows the number of clock ticks the process spent blocked waiting on I/O, not just the number of bytes it moved. A process with low `kB_wr/s` but high `iodelay` is waiting on slow storage—which is a totally different story from a process with high `kB_wr/s`.
- **`ps -eo … wchan`** is for identifying D-state processes. A process stuck in D state will usually not respond to `SIGKILL` and will not show up in `top` as a normal hot process—it just sits there. The `wchan` field tells you which kernel function it's sleeping in (`io_schedule`, `blk_mq_get_request`, `nfs_wait_on_request`, etc.), which tells you whether it's waiting on local disk, the block layer, or a network filesystem. (Tasks waiting in some NFS paths are *killable* and do respond to `SIGKILL`.)

More per-process views that need no extra packages:
```bash
cat /proc/PID/io                         # rchar/wchar (all read/write calls), read_bytes/write_bytes (bytes that really hit storage), cancelled_write_bytes
sudo lsof -p PID | grep -E 'REG|DIR'     # which files is it touching?
sudo ls -l /proc/PID/fd                  # open files by descriptor
sudo iotop-c -oP                         # "iotop-c": a faster C implementation (package iotop-c) with a similar interface
systemd-cgtop -m                         # per-service memory; with cgroup v2 IO accounting: cat /sys/fs/cgroup/<unit>/io.stat
```

### Example: Correlating the Two

If `iostat -xz` shows `w_await` at 40 ms on `nvme0n1` and `iotop -oPa` shows a single process writing at 900 MB/s, you have a throughput-bound problem where one process is consuming the entire disk's capacity. If `iostat -xz` shows `w_await` at 40 ms but `iotop -oPa` shows nothing above a few hundred KB/s, you have a latency problem that is not caused by any visible process—check for kernel threads (`[kworker/*]`, `[jbd2/*]`, `[xfsaild/*]`, writeback flushers), NFS traffic (`nfsd`), or hypervisor-level contention (which `iotop` cannot see from inside the guest).

That last case is a classic cloud trap: a database doing 50 IOPS with 200 ms `await` is not a database problem. Something upstream of the guest is throttling, and no amount of `iotop` sleuthing will find it because the guest kernel never sees the delay as a process-level wait.

### Why D State Is the Real Symptom

High load average on Linux counts D-state tasks, not just runnable ones. A system with load average 12 on a 4-core VM but 0% CPU usage is very often a system where 8 processes are stuck in D waiting for storage. This is why the first diagnostic sequence for "the server is slow" is:

```bash
uptime                                   # load average > CPU count?
ps -eo stat | grep -c '^D'              # are there stuck processes?
iostat -xz 1 3                           # is the storage the cause?
pidstat -d 1 5                           # which process is responsible?
```

Run the D-state count **several times** (`watch -n1`): a task is only in D for milliseconds in a healthy system, and a **single** snapshot can miss it. Persistently seeing D tasks is the signal. The other direction is also not absolute: **asynchronous I/O** (`io_uring`, `libaio`) can saturate a disk with few or no D-state tasks, so use `iostat` and PSI as well, not D-state alone.

---

## 4. Safe Non-Destructive Read Latency & Storage Benchmarking (`fio`)

Never benchmark live disks with destructive `dd of=/dev/nvme1n1` commands, and never point `fio` at a raw device that holds data with a **write** workload (it overwrites the contents). Use `fio` (Flexible I/O Tester) against a temporary file **on the filesystem you want to measure** (not `/tmp`, unless `/tmp` lives on that disk):

```bash
# Test 4K random read/write IOPS and latency (simulates PostgreSQL / OLTP database workload):
mkdir -p /mnt/data/fiotest      # a directory on the target filesystem
fio --name=randrw-test --directory=/mnt/data/fiotest --size=512M --bs=4k --rw=randrw --rwmixread=70 \
    --ioengine=libaio --direct=1 --numjobs=4 --iodepth=16 --time_based --runtime=15 --group_reporting
rm -rf /mnt/data/fiotest
```

(Notice `--direct=1` (`O_DIRECT`)—this bypasses the Linux RAM page cache so you measure real underlying disk IOPS rather than 10 GB/s RAM speed!)

> [!warning] "Non-destructive" does not mean "harmless"
> A file-based `fio` test does not damage your data, but it **generates heavy I/O** that slows everything else on that disk, uses `numjobs × size` of free space (here 4 × 512 MiB = 2 GiB), and on a cloud volume it **burns burst credits and may cost money** (provisioned IOPS, throughput). Run it off-peak, on a test volume if possible, and be ready to stop with `Ctrl+C`.

### Reading `fio` Output Like a Storage Engineer

The three values that matter in the `fio` report are **IOPS**, **BW** (bandwidth), and **clat** (completion latency, usually reported with percentiles). The critical habit is to look at the percentile latencies (`clat percentiles (usec)`) rather than the mean, because a workload with 1 ms mean and 400 ms p99 will feel broken to a database even though the average looks fine. `slat` is submission latency, `lat` is the total. Add `--output-format=json` for machine-readable results or `--lat_percentiles=1` for total-latency percentiles.

### Interpreting the Flags

- `--bs=4k`: block size. 4 KiB is the classic database page size. If you're benchmarking a backup workload, you want `--bs=1M` or larger. If you're testing a cloud volume's IOPS ceiling, 4 KiB is what the cloud provider uses to define IOPS.
- `--rw=randrw --rwmixread=70`: random read/write mix. `randread` alone tests read IOPS; `randwrite` alone tests write IOPS; `randrw` with a mix tests what databases actually do.
- `--iodepth=16`: how many outstanding I/Os `fio` keeps in flight per job. Higher depth reveals whether the disk can be saturated by parallelism; a disk that shows 500 IOPS at depth 1 but 5,000 IOPS at depth 32 is a disk that benefits from queue depth.
- `--numjobs=4`: number of separate processes. Combined with `--iodepth=16`, this produces a total queue depth of 64, which is what `aqu-sz` in `iostat` measures.
- `--direct=1`: bypass the page cache. Without this, `fio` measures your RAM.
- `--time_based --runtime=15`: run for 15 seconds rather than until the file is exhausted. (15 s is a smoke test; use 60 s+ and `--ramp_time=10` for numbers you will quote.)
- `--ioengine=libaio`: Linux asynchronous I/O; modern alternative `io_uring`. The default `psync` engine can't keep a deep queue.

### Benchmarking the Four Corners

A single `fio` run tells you about one workload shape. Real storage characterization tests four:

```bash
# 4K random read (database index lookup):
fio --name=rr --directory=/mnt/data/fiotest --size=512M --bs=4k --rw=randread --ioengine=libaio --direct=1 --numjobs=4 --iodepth=16 --time_based --runtime=15 --group_reporting

# 4K random write (database transaction log / WAL):
fio --name=rw --directory=/mnt/data/fiotest --size=512M --bs=4k --rw=randwrite --ioengine=libaio --direct=1 --numjobs=4 --iodepth=16 --time_based --runtime=15 --group_reporting

# 1M sequential read (backup restore, table scan):
fio --name=sr --directory=/mnt/data/fiotest --size=512M --bs=1M --rw=read --ioengine=libaio --direct=1 --numjobs=1 --iodepth=4 --time_based --runtime=15

# 1M sequential write (backup creation, log shipping):
fio --name=sw --directory=/mnt/data/fiotest --size=512M --bs=1M --rw=write --ioengine=libaio --direct=1 --numjobs=1 --iodepth=4 --time_based --runtime=15
```

Comparing the four results is what tells you whether a cloud volume is a good fit for a given workload. A volume that performs well on 4K randread but badly on 1M seqwrite is fine for an OLTP database and bad for a backup target.

### The `--direct=1` Caveat

`O_DIRECT` is not supported on all filesystems (notably, it's awkward or unsupported on some overlay and `tmpfs` configurations; `fio` then fails with `Invalid argument`), and it does not always bypass the page cache on all storage stacks. If results with `--direct=1` look implausibly fast (e.g. GB/s on a cloud disk), `O_DIRECT` may have been silently ignored or you are measuring a RAM-backed or cached layer. You can confirm by re-running with `--invalidate=1` and comparing, and by watching `iostat` in a second terminal: **if `iostat` shows no device activity, you are not testing the disk.**

Additionally, `--direct=1` on a file inside a filesystem still goes through the filesystem's block allocation layer, which adds overhead the raw device doesn't have. For a truly bare-metal measurement, use a **spare, unused disk or volume** (never a mounted live filesystem). Reads are safe there with `--readonly`; **writes destroy its contents**. A loopback device is **not** a substitute for this: it sits on top of a file in another filesystem, so you measure the loop driver plus the page cache of the backing file, not the disk.

---

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package for `iostat`/`pidstat`/`sar` | `sysstat` | `sysstat` |
| Enable historical collection (`sar`) | `sudo systemctl enable --now sysstat` (timers `sysstat-collect`/`-summary` on RHEL 8/9); data in `/var/log/sa/` | Set `ENABLED="true"` in `/etc/default/sysstat`, then `sudo systemctl enable --now sysstat`; data in `/var/log/sysstat/` |
| `iotop` | `iotop` (python) in AppStream; `iotop-c` from EPEL on some releases | `iotop` (python) and `iotop-c` in universe |
| `fio` | `fio` (AppStream/EPEL) | `fio` (universe) |
| Default I/O scheduler | `mq-deadline` for SCSI/SATA, `none` for NVMe/virtio | same pattern; check `/sys/block/DEV/queue/scheduler` |
| Performance profiles | **`tuned`** (`tuned-adm profile throughput-performance` / `latency-performance` / `virtual-guest`) | `tuned` is available but not default; `systemd`/udev rules, `sysctl` |
| Persistent scheduler / `sysctl` change | udev rule or `tuned`; `/etc/sysctl.d/*.conf` | udev rule in `/etc/udev/rules.d/`; `/etc/sysctl.d/*.conf` |
| Default new filesystem | XFS (`xfs_info`, `xfs_db`, mount options `noatime`, `logbsize`) | ext4 (`tune2fs -l`, mount options `noatime`, `commit=`) |
| Cgroup version | v2 by default (RHEL 9) | v2 by default (22.04+) |
| `ionice` | `util-linux` (works with `bfq`/`mq-deadline` priorities, **ignored by `none`**) | same |
| Journal of disk errors | `journalctl -k \| grep -iE 'I/O error\|nvme\|ata\|blk_update'` | same |
| Security/audit | SELinux can slow nothing here, but `auditd` heavy logging can create I/O | `auditd` optional |

---

## 6. What You Will Stumble Upon at Work (Cloud & Kernel Storage Traps)

1. **AWS EBS gp2 / t3 Burst Credit Exhaustion:**
   - Legacy gp2 EBS volumes burst up to 3,000 IOPS using a burst balance (volumes under 1 TiB)—when depleted on a busy database, throughput throttles abruptly down to the baseline of 3 IOPS per GB (e.g., 150 IOPS on a 50 GB volume!), spiking `w_await` to 200+ ms. Migrate gp2 volumes online to gp3 (guaranteed 3,000 baseline IOPS and 125 MiB/s at lower cost) with `aws ec2 modify-volume --volume-type gp3`.
   - The burst credit mechanism is invisible from inside the guest: `iostat` shows the latency spike but nothing in the guest explains why. The signal to look for is a sudden cliff—latency jumps from 2 ms to 200 ms over a few seconds and stays there, while the actual workload is unchanged. Check the `VolumeQueueLength` and `BurstBalance` CloudWatch metrics on the host side. t3 CPU instances have an analogous credit system (`CPUCreditBalance`), and it is common to have both the CPU and the EBS burst credits deplete on the same workload, producing a compound bottleneck that looks like one. (Similar limits exist on Azure, GCP and VMware datastores: always check the platform's per-disk and per-VM IOPS/throughput caps.)
2. **Linux I/O Schedulers (`none` vs. `mq-deadline` vs. `bfq`):**
   - Inspect active block schedulers via `cat /sys/block/nvme0n1/queue/scheduler`. Modern cloud NVMe drives default to `none` (multi-queue direct pass-through), while virtualized SCSI/SATA disks typically use `mq-deadline` to prevent read starvation during heavy sequential writes.
   - The bracket characters `[none]` in the scheduler file indicate the active scheduler. To change it (rarely necessary on modern kernels, and often not supported by the driver), write a value from the list to the file: `echo mq-deadline | sudo tee /sys/block/sda/queue/scheduler`. **That change is lost at reboot**; make it permanent with a udev rule (`ACTION=="add|change", KERNEL=="sd[a-z]", ATTR{queue/scheduler}="mq-deadline"`) or a `tuned` profile. `bfq` is designed for interactive workloads and low-throughput devices; it is the wrong choice for NVMe.
   - The `none` scheduler does not mean "no scheduling"—it means the block layer hands the I/O to the device's native multi-queue hardware, which has its own internal scheduling. On NVMe with `none`, `%util` can sit at 100% while the device is still accepting more parallel I/O, which is the reason the table above says trust `await` first.
3. **Flushing Dirty Page Cache Buffers Before Unmounting or Maintenance (`sync`):**
   - Linux buffers asynchronous file writes in RAM (`Dirty:` in `/proc/meminfo`) before flushing to disk. Run `sync` (and check `grep -E "Dirty|Writeback" /proc/meminfo`) when verifying pending disk writes.
   - **`sync` blocks until the kernel has written the dirty data out to the devices** (and asked them to flush their write caches); it is not "just queued". It cannot guarantee anything for data an application hasn't yet passed to `write()` (the application's own buffers), and other processes may keep creating new dirty data while it runs, so `Dirty:` rarely reads exactly zero on a busy system. Better for a specific filesystem: **`sync -f /mnt/data`** (coreutils 8.24+) syncs only that filesystem; `sync -d file` syncs file data only. Before removing a disk, **unmount it** (`umount` flushes and detaches cleanly) rather than relying on `sync` alone.
   - The `Writeback:` and `Dirty:` counters in `/proc/meminfo` are related but distinct: `Dirty` is data in memory not yet written; `Writeback` is data actively being written to disk. A large `Dirty` value that never decreases is a sign of a stalled writeback due to storage saturation, not a sign that `sync` is broken. When `Dirty` reaches `vm.dirty_ratio` of memory, **writing processes are throttled and stall**: a classic cause of "the app freezes for seconds during big copies".
4. **Not the disk at all:** `nfs` (look at `nfsiostat`, `mountstats`, `nfsstat -c`), **full or fragmented filesystems** (`df -h`, `df -i`), **swap thrashing** (`vmstat` `si/so` columns, see [[Available Memory / Disk]]), **RAID rebuilds/scrubs** (`cat /proc/mdstat`), **LVM snapshots** (copy-on-write slows writes), **SSD ~full or worn** (garbage collection; `nvme smart-log`, `smartctl -a`), **antivirus/backup/indexing agents**, and **`journald`/`auditd` log floods**.
5. **`%util` in virtualized and multi-queue devices:** values at 100% on NVMe, LVM (`dm-*`), software RAID, or virtio devices don't necessarily mean saturation; use latency and queue depth.
6. **`await` includes queue time:** a slow `await` with a huge `aqu-sz` means requests are waiting in line (too much load); a slow `await` with a tiny `aqu-sz` means the device itself is slow.
7. **Short samples lie:** a 1-second sample can miss spikes. Capture longer (`iostat -xyzt 5 60 > /tmp/io.log`) or use `sar -d` for history.
8. **`iostat` inside a container** shows the **host's** devices; per-container numbers come from cgroups (`io.stat`) or the runtime's metrics.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `iostat -x` reading `svctm`/`%util` as truth | `await`, `aqu-sz`, percentiles, PSI (`/proc/pressure/io`) | `svctm` was removed; `%util` misleads on parallel devices |
| `hdparm -tT /dev/sda` as a "benchmark" | `fio` with a realistic workload | `hdparm` measures cache and sequential reads only |
| `dd if=/dev/zero of=file bs=1M` for speed tests | `fio --direct=1` (or `dd … oflag=direct`) | `dd` without `direct` measures the page cache |
| Tuning schedulers by hand on every host | `tuned` profiles, defaults (`none`/`mq-deadline`) | Consistent, supported |
| Logging into servers to run `iostat` | Metrics: Prometheus `node_exporter` (`node_disk_io_time_seconds_total`, etc.), Grafana, cloud monitoring; `sar` history | Trends, alerts, history |
| `iotop` only | `pidstat -d`, `iotop-c`, eBPF tools (`biolatency`, `biosnoop`, `iosnoop` from `bcc-tools`/`bpftrace`) | Per-request latency, no sampling blind spots |
| gp2 volumes / fixed-size thinking | gp3/io2 with provisioned IOPS, monitor `BurstBalance` | Predictable performance |
| Guessing from load average alone | PSI (`/proc/pressure/{cpu,memory,io}`), `vmstat`, `iostat` together | Says *which* resource is stalled |
| Manual `echo 3 > /proc/sys/vm/drop_caches` "to speed up" | Leave the page cache alone; fix the workload | The cache is helping you |
| Ad-hoc `fio` job strings | `fio` job files (`.fio`) in version control, or `kdiskmark`/`ioping` for quick checks | Repeatable results |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Reading the first `iostat` report** (the average since boot).
> 2. **Calling a disk "saturated" because `%util` is 100%**, especially on NVMe or RAID.
> 3. **Judging by throughput only** and missing small-I/O (IOPS) or latency problems.
> 4. **Blaming the application** when `await` is high but IOPS are low (look at the storage layer or the cloud).
> 5. **Benchmarking with `dd` without `oflag=direct`**, or with `fio` and no `--direct=1`.
> 6. **Running write benchmarks on a raw device holding data.**
> 7. **Benchmarking `/tmp`** (RAM-backed on some systems) instead of the target filesystem.
> 8. **Using a loopback file as a "disk benchmark".**
> 9. **Forgetting `sudo`** for `iotop`.
> 10. **Looking at averages** instead of p95/p99 latency.
> 11. **Trying to `kill -9` a D-state process** instead of fixing what it waits for (dead NFS server, failing disk).
> 12. **Leaving test files** (`big.bin`, fio data) behind and filling the disk.

---

## 9. Hands-On Certification Checklist

- [ ] Run `iostat -xz 1 3` on a Linux host and inspect `r/s`, `w/s`, `r_await`, `w_await`, `aqu-sz`, and `%util`; repeat with `-y` and explain the difference
- [ ] Run `pidstat -d 1 3` (or `sudo iotop -oPa`) while copying a large file to observe live per-process disk write throughput
- [ ] Inspect `/sys/block/<device>/queue/scheduler` and `grep -E "Dirty|Writeback" /proc/meminfo`
- [ ] Using `iostat -xz` output, classify a given workload as IOPS-bound, throughput-bound, or latency-bound, and explain the classification from the columns (do not guess from `%util`)
- [ ] Verify Little's Law on your sample: compare `aqu-sz` with `(r/s × r_await + w/s × w_await) / 1000`
- [ ] Parse `/proc/diskstats` and manually recompute `r/s`, `w/s`, and `await` for one device over a 1-second interval, then compare to `iostat`
- [ ] Run the four `fio` workloads (4K randread, 4K randwrite, 1M seqread, 1M seqwrite) in a test directory on the target filesystem (or a spare disk) and compare the IOPS-versus-bandwidth tradeoff each produces; watch `iostat` in a second terminal to confirm the disk is being exercised
- [ ] Trigger a D-state process (e.g., `find / -xdev` on a slow mount, or a big `dd oflag=direct`) and use `ps -eo pid,user,stat,wchan:24,comm | awk '$3 ~ /D/'` to identify it and its kernel wait function
- [ ] Read `/proc/pressure/io` before, during and after a load test
- [ ] Lower an offender's priority with `ionice -c3 -p PID` (idle class) and observe the effect
- [ ] Enable `sysstat` history and read yesterday's disk activity with `sar -d -p`
- [ ] On a cloud instance, correlate a sudden `w_await` spike with a `BurstBalance` drop in CloudWatch (or explain how you would verify it if you don't have console access)

---

## 10. Self-Check Questions

> [!question]- 1. What does high `wa` in `top`/`vmstat` mean, and what does it not prove?
> The CPU was idle while I/O was outstanding. It points to storage waits, but a busy CPU can mask iowait and `wa` alone doesn't say which device or why.

> [!question]- 2. Why should you ignore the first report of `iostat`?
> It averages everything since boot. Use `iostat -xz 1 5` and read the later reports, or add `-y`.

> [!question]- 3. A disk shows 100% `%util` and 0.5 ms `await`. Is it a problem?
> Probably not: requests complete quickly. `%util` alone (especially on NVMe) doesn't indicate saturation.

> [!question]- 4. How do you recognize an IOPS-bound vs. a throughput-bound workload?
> IOPS-bound: high `r/s+w/s` at the ceiling with small requests (4–16 KiB). Throughput-bound: `kB/s` at the cap with large requests (128 KiB+).

> [!question]- 5. What pattern suggests cloud throttling or a failing disk rather than an application problem?
> Low IOPS and throughput, but high `await` and a growing queue, and no process in `iotop` accounting for it.

> [!question]- 6. What is Little's Law and how do you use it with `iostat`?
> Average queue ≈ IOPS × latency. It lets you check that `aqu-sz`, `r/s`/`w/s` and `await` agree, and shows whether a long queue comes from too many requests or slow completion.

> [!question]- 7. Which tool shows the time a process spent *waiting* for I/O rather than bytes moved?
> `pidstat -d` (`iodelay`); `iotop` shows `IO>` percentage.

> [!question]- 8. Why use `--direct=1` in `fio`?
> To bypass the page cache so the disk, not RAM, is measured.

> [!question]- 9. Why is benchmarking `/tmp` often wrong?
> `/tmp` may be `tmpfs` (RAM) or on a different disk than the one you want to test.

> [!question]- 10. What does `sync` guarantee, and what is the safest way to remove a disk?
> It writes dirty buffered data to the devices; unmount the filesystem (`umount`) before removing the disk.

> [!question]- 11. How do you permanently change an I/O scheduler?
> A udev rule or a `tuned` profile; `echo … > /sys/block/…/queue/scheduler` is temporary.

> [!question]- 12. What are PSI files and why are they useful?
> `/proc/pressure/{cpu,memory,io}` report the share of time tasks were stalled on a resource, giving a direct "is I/O stalling work?" answer.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> History with `sar`, eBPF latency tools, writeback tuning, and filesystem/RAID-level checks.

### A1. History and trends with `sar`
```bash
sar -d -p                     # disk activity today (device names, e.g. nvme0n1)
sar -d -p -f /var/log/sa/sa28 # a past day on RHEL (Ubuntu: /var/log/sysstat/sa28)
sar -b                        # overall I/O: tps, bread/s, bwrtn/s
sar -q                        # load average & blocked tasks over time
sar -B                        # paging; sar -u: CPU incl. %iowait
```
Seeing *when* latency started is often the key to correlating with a deployment, backup job, cron job, or a cloud event.

### A2. eBPF latency tools (`bcc-tools` / `bpftrace`)
```bash
sudo biolatency -D 10 1       # histogram of block I/O latency per disk, 10 s  (RHEL: dnf install bcc-tools → /usr/share/bcc/tools/; Ubuntu: apt install bpfcc-tools → biolatency-bpfcc)
sudo biosnoop                 # every block I/O: process, device, size, latency
sudo ext4slower 10            # ext4 operations slower than 10 ms   (xfsslower for XFS)
sudo filetop                  # busiest files by process
```
These show per-request latency and the process behind it, which `iostat` averages away.

### A3. Writeback tuning (use with care)
```bash
sysctl vm.dirty_ratio vm.dirty_background_ratio vm.dirty_bytes vm.dirty_background_bytes vm.dirty_expire_centisecs
# Typical hardening for latency-sensitive servers with lots of RAM: use *_bytes instead of ratios (e.g. background 256 MiB, hard limit 1 GiB)
echo 'vm.dirty_background_bytes = 268435456' | sudo tee /etc/sysctl.d/90-dirty.conf
echo 'vm.dirty_bytes = 1073741824'          | sudo tee -a /etc/sysctl.d/90-dirty.conf
sudo sysctl --system
```
Lower limits mean smaller, more frequent flushes and fewer long stalls; **test before changing production**, and note that `tuned` profiles may override these values.

### A4. Per-process limits instead of killing things
```bash
sudo ionice -c2 -n7 -p PID               # best-effort, lowest priority (needs bfq or mq-deadline; ignored on 'none')
sudo ionice -c3 -p PID                   # idle class: only uses idle disk time
systemd-run --scope -p IOWeight=10 -p IOReadBandwidthMax="/dev/nvme0n1 50M" backup.sh     # cgroup v2 I/O limits
# in a unit file:  IOWeight=, IOReadBandwidthMax=, IOWriteBandwidthMax=, IOReadIOPSMax=
```
For recurring heavy jobs (backups, `rsync`, `updatedb`, DB dumps), put the limit into the unit or cron wrapper.

### A5. Storage layers: RAID, LVM, filesystems
- **`mdadm`:** `cat /proc/mdstat`; resync/rebuild speed limits `dev.raid.speed_limit_min/max`.
- **LVM:** `dmsetup status`, `lvs -a -o+devices`; thin pool full or snapshot COW can spike latency; `iostat -xN` shows LVM names.
- **XFS/ext4:** misaligned partitions, `noatime`, journal on slow device, `fstrim` (`systemctl enable --now fstrim.timer`) for SSDs/thin volumes; `xfs_info`, `tune2fs -l`.
- **Alignment:** a partition starting off a 1 MiB boundary hurts (see [[Adding Disks]]).

### A6. NFS and network storage
`nfsiostat 5`, `mountstats /mnt/nfs`, `nfsstat -c`; check `retrans`, RTT, and mount options (`hard,vers=4.2,rsize,wsize`). iSCSI/FC/multipath: `multipath -ll`, `iscsiadm -m session -P3`, and the SAN's own dashboards.

### A7. Disk health
```bash
sudo smartctl -a /dev/sda                # SMART: reallocated/pending sectors, wear level, errors
sudo nvme smart-log /dev/nvme0           # critical warnings, media errors, percentage used
dmesg -T | grep -iE 'I/O error|blk_update_request|nvme|ata[0-9]'
```
Rising errors plus rising latency means replace the disk; migrate data first.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Is it I/O? | `uptime` · `vmstat 1` (`wa`, `b`) · `cat /proc/pressure/io` · `ps -eo stat \| grep -c '^D'` |
| Device view (skip since-boot) | `iostat -xyz 1 5` |
| Key columns | `r/s w/s` IOPS · `rkB/s wkB/s` throughput · `*_await` latency · `aqu-sz` queue · `%util` busy |
| Little's Law check | `aqu-sz ≈ IOPS × await(s)` |
| Per-process (live) | `sudo iotop -oPa` · `sudo iotop-c -oP` |
| Per-process (scripted) | `pidstat -d 1 5` · `cat /proc/PID/io` |
| D-state + wait function | `ps -eo pid,user,stat,wchan:24,comm \| awk '$3 ~ /D/'` |
| History | `sar -d -p` · `sar -b` · `sar -q` |
| Safe benchmark | `fio --directory=<target-fs> --direct=1 --ioengine=libaio …` (then `rm`) |
| Four corners | 4K randread · 4K randwrite · 1M read · 1M write |
| Scheduler | `cat /sys/block/DEV/queue/scheduler` (persist via udev/`tuned`) |
| Dirty/Writeback | `grep -E 'Dirty\|Writeback' /proc/meminfo` · `sync -f /mnt/data` |
| Lower priority | `ionice -c3 -p PID` · `systemd-run -p IOWeight=10 …` |
| Cloud check | CloudWatch `BurstBalance`, `VolumeQueueLength`, provisioned IOPS/throughput |
| Raw counters | `grep DEV /proc/diskstats` (sector = 512 B) |

---

## Connections

- Parent: [[15 - Troubleshooting]]
- Sibling Sub-Nodes: [[Diagnosing System Issues]], [[Using top & htop]], [[Network Troubleshooting]]
- Related Spine Notes: [[Uptime and Load]], [[Filesystems]], [[Available Memory / Disk]]
