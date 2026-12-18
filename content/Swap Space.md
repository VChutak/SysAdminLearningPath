---
title: "Swap Space"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: medium
aliases:
  - "Swap"
  - "Swap Space (mkswap, swapon, Swap Partitions vs. Swap Files, swappiness & zram)"
tags: [devops, linux, rhcsa, linux-plus, swap, mkswap, swapon, swappiness, zram, memory, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Swap Space (`mkswap`, `swapon`, Swap Partitions vs. Swap Files, `swappiness` & `zram`)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> **Swap** is disk (or compressed RAM) space the kernel can use to hold memory pages that don't fit in, or aren't worth keeping in, physical RAM. Adding **persistent** swap, either as a **partition / LVM volume** or as a **swap file**, is a classic **RHCSA** and **Linux+** task. In real operations you also need to understand **what swap does and doesn't do**: it gives the kernel room to move rarely used memory out of the way, but heavy swapping ("thrashing") makes systems crawl. You should know how **`vm.swappiness`** affects that, why swap files need **fully allocated** blocks, and what **zram/zswap** are.

> [!abstract] What you will be able to do after this note
> - Explain what swap is, why it's useful even on servers with lots of RAM, and its limits
> - Check current swap and memory usage, including **which processes** are swapped out
> - Create swap on a **partition**, an **LVM volume**, and a **file**, and make it **persistent** in `/etc/fstab`
> - **Test** the fstab entry safely (`swapon -a`) so a typo doesn't break the next boot
> - Use **priorities**, **extend** or **remove** swap, and tune **`vm.swappiness`**
> - Understand the distro defaults (RHEL LVM swap, Ubuntu `/swap.img`, cloud images without swap), plus **zram/zswap** and Kubernetes rules

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Add new partitions and logical volumes, and swap to a system non-destructively*; *configure systems to mount file systems at boot by UUID or label* (swap entries in `/etc/fstab`) |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **5.5** Performance issues. Topics: System Management: swap creation and management, memory troubleshooting |
> | **LPIC-1 (v5.0)** | **102.1** Design hard disk layout; **104.1** Create partitions and filesystems; **104.3** Control mounting and unmounting of filesystems. Topics: Swap sizing, `mkswap`, `swapon`, swap in `/etc/fstab` |
> | **LFCS** | Storage: Configure and manage swap space |

> [!warning] Exam tip
> Typical task: *"Add 512 MiB of swap to the system. It must be active after reboot. Don't change the existing swap."* That means: a **new** partition or LV (or file, if allowed) → `mkswap` → an **fstab line** (prefer `UUID=`) → **`swapon -a`** to test → `swapon --show`. Don't touch the existing swap entry. Then **reboot** and check again (`free -h`).

---

## 0. Set Up a Practice Area

```bash
free -h
swapon --show
cat /etc/fstab | grep -i swap
lsblk -f | grep -i swap
```
For partition/LV exercises, use the extra virtual disk from [[Adding Disks]] (e.g. `/dev/vdb`). Swap on **loop devices** works for quick tests, but isn't reliable at boot, so use a real virtual disk for persistence practice. **Snapshot the VM** first.

---

## 1. What Swap Is (and Isn't)

> [!model] Mental model: an overflow shelf on disk for memory nobody is touching
> When RAM runs short, the kernel can move **anonymous** memory (program data with no file behind it) that has not been used for a while to swap, freeing RAM for active work. Cached file data is not swapped: it is simply dropped and re-read later. A little swap use is healthy; constant swapping in and out (watch `si`/`so` in `vmstat`) means the machine needs more RAM.

The kernel manages memory in **pages** (usually 4 KiB). Two big kinds:
- **File-backed pages** (the **page cache**): cached file contents. They can simply be dropped and re-read from disk later.
- **Anonymous pages**: program memory (heap, stack) with **no file behind it**. To free one, the kernel must **write it somewhere first**, and swap is that somewhere.

So **without swap**, anonymous memory can never leave RAM. Under memory pressure the kernel can only shrink the page cache, and then the **OOM killer** kills processes.

### Why swap is useful, even on big servers

1. **Room for "cold" memory.** Programs often allocate memory at startup and rarely touch it again. With swap, the kernel can move those pages out and use the RAM for **hot** data and page cache (faster file and database access).
2. **A buffer against short memory spikes.** A brief spike can be absorbed instead of immediately killing a service, which buys time for alerts and humans.
3. **Hibernation** (suspend-to-disk) on laptops and desktops writes RAM into swap. Servers almost never use this.

### What swap doesn't do

- **It's not extra RAM.** Disk swap is thousands of times slower than RAM. If the **working set** (memory actively used) doesn't fit in RAM, the system starts **thrashing**: constantly swapping pages in and out, with everything slowing to a crawl. That can be worse than a clean OOM kill.
- Swap usage alone isn't a problem. **Constant swap activity** (`si`/`so` in `vmstat`) is.
- The real fix for a memory-starved server is more RAM, fixing a memory leak, or reducing workload. Swap only smooths edges.

> [!note] OOM kills
> When memory (RAM + swap) is exhausted, the kernel's **OOM killer** terminates a process (logged as `Out of memory: Killed process ...` in `journalctl -k`; see [[Checking Service Logs]]). In containers, a process killed for exceeding its memory limit typically exits with code **137** (128 + SIGKILL 9). Ubuntu also runs **`systemd-oomd`**, which kills earlier based on memory **pressure**, including swap pressure.

---

## 2. Checking Swap and Memory Usage

```bash
free -h                        # RAM and swap totals: used, free, buff/cache, AVAILABLE
swapon --show                  # active swap areas: name, type (partition/file), size, used, priority
cat /proc/swaps                # the same, from the kernel
cat /proc/meminfo | grep -Ei 'swap|memavailable'
vmstat 1 5                     # si/so columns = KB swapped IN/OUT per second (activity!)
sar -W 1 5                     # swap pages per second (sysstat package)
systemctl list-units --type=swap    # systemd's view (each active swap is a .swap unit)
```

```text
$ free -h
               total        used        free      shared  buff/cache   available
Mem:           3.8Gi       1.2Gi       1.4Gi        20Mi       1.4Gi       2.4Gi
Swap:          2.0Gi       156Mi       1.8Gi
```
- **`available`** is the important column: an estimate of memory usable for new work without swapping (free + reclaimable cache). See [[Available Memory / Disk]].
- Some **swap used** with **`si`/`so` near zero** in `vmstat` = healthy (cold pages parked).
- **`si`/`so` constantly high** = thrashing → investigate.

**Which processes are swapped out?**
```bash
for f in /proc/[0-9]*/status; do
  awk '/^Name/{n=$2} /^VmSwap/{if ($2>0) print $2, "kB", n}' "$f" 2>/dev/null
done | sort -rn | head
# or, if installed: smem -s swap -r | head
```

---

## 3. Creating Swap on a Partition or LVM Volume (RHCSA Standard)

### 3.1 On a new partition

```bash
# 1. Create a partition with type "Linux swap" (MBR code 82 / GPT alias 'swap'). See [[Adding Disks]].
sudo fdisk /dev/vdb      # n → +512M → t → swap → p → w
sudo partprobe /dev/vdb && sudo udevadm settle

# 2. Write the swap signature (it prints a UUID)
sudo mkswap -L swap2 /dev/vdb1
# Setting up swapspace version 1, size = 512 MiB (536866816 bytes)
# LABEL=swap2, UUID=3f8c9a1e-...

# 3. Activate now
sudo swapon /dev/vdb1

# 4. Make it persistent (UUID is the robust choice: device names can change)
sudo blkid /dev/vdb1                       # copy the UUID
echo 'UUID=3f8c9a1e-...  none  swap  defaults  0 0' | sudo tee -a /etc/fstab

# 5. TEST the fstab entry (see 3.3), then verify
sudo swapoff /dev/vdb1 && sudo swapon -a
swapon --show
free -h
```

### 3.2 On an LVM logical volume

```bash
sudo lvcreate -L 512M -n lv_swap2 vg_data          # see [[LVM]]
sudo mkswap /dev/vg_data/lv_swap2
sudo swapon /dev/vg_data/lv_swap2
echo '/dev/vg_data/lv_swap2  none  swap  defaults  0 0' | sudo tee -a /etc/fstab
sudo swapoff /dev/vg_data/lv_swap2 && sudo swapon -a && swapon --show
```
LVM paths (`/dev/VG/LV` or `/dev/mapper/VG-LV`) are stable, so they're fine in fstab; `UUID=` works too.

### 3.3 Testing fstab swap entries (don't skip this)

Swap lines in `/etc/fstab` look like this:
```text
# <device>                                  <mountpoint> <type> <options>  <dump> <fsck>
UUID=3f8c9a1e-5b2d-4c7a-9e1f-0123456789ab  none         swap   defaults   0      0
/dev/mapper/rhel-swap                       none         swap   defaults   0      0
/swapfile                                   none         swap   defaults   0      0
```
The mount point is **`none`** (Ubuntu often writes `sw` as the option instead of `defaults`; both work).

```bash
sudo systemctl daemon-reload     # systemd generates .swap units from fstab
sudo swapon -a                   # activate ALL swap entries in fstab (errors show typos NOW, not at boot)
swapon --show
```
`mount -a` does **not** activate swap; `swapon -a` does. A wrong UUID in fstab makes systemd wait for the device at boot (`A start job is running for dev-disk-by\x2duuid-...`, up to 90 s) and can drop you into emergency mode. `nofail` in the options avoids blocking the boot for non-essential swap. Full fstab details are in [[Mounts]].

---

## 4. Creating a Swap File

A swap file is a regular file on an existing filesystem. It needs no partitioning, so it's common on cloud VMs and Ubuntu.

> [!danger] Swap files need fully allocated blocks: use `dd` to be safe
> The kernel writes swap directly to the file's disk blocks, so the file must have **no holes** (sparse regions). `truncate` creates holes, so **never** use it for swap. **`fallocate`** is fast but creates "unwritten" extents, which **some filesystems and kernel versions reject** (`swapon: /swapfile: swapon failed: Invalid argument`, seen especially with XFS on older kernels). **`dd` from `/dev/zero` works everywhere** and is what Red Hat's documentation uses. Newer util-linux can also create the file itself (`mkswap --file`, see below).

```bash
# 1. Allocate 1 GiB of real, zeroed blocks
sudo dd if=/dev/zero of=/swapfile bs=1M count=1024 status=progress
# (on ext4, fallocate is fine and faster: sudo fallocate -l 1G /swapfile)

# 2. CRITICAL: only root may read it (swap contains copies of RAM: passwords, keys, session data)
sudo chmod 600 /swapfile

# 3. Format and activate
sudo mkswap /swapfile
sudo swapon /swapfile

# 4. Persist and TEST
echo '/swapfile  none  swap  defaults  0 0' | sudo tee -a /etc/fstab
sudo swapoff /swapfile && sudo systemctl daemon-reload && sudo swapon -a
swapon --show
```

> [!note] Newer shortcuts
> - util-linux **2.40+** (RHEL 10, Ubuntu 24.10+, Fedora 40+): `sudo mkswap --file --size 1G /swapfile` creates a correctly allocated file with the right permissions in one step. RHEL 9 (2.37) and Ubuntu 24.04 (2.39) don't have it (`mkswap: unrecognized option '--file'`), so use `dd` there.
> - **Btrfs** needs special handling (no copy-on-write, no compression): `sudo btrfs filesystem mkswapfile --size 1G /swap/swapfile` (btrfs-progs 6.1+).
> - **RHEL / SELinux:** a swap file should have the `swapfile_t` label. `mkswap` + `swapon` normally work, but if you see AVC denials, run `sudo restorecon -v /swapfile` (or `semanage fcontext -a -t swapfile_t '/swapfile'` first).

### Swap partition/LV vs. swap file

| | Partition / LV | Swap file |
| :--- | :--- | :--- |
| Setup | Needs free disk space / VG space | Any filesystem with free space |
| Resize | LV: `swapoff` → `lvextend` → `mkswap` → `swapon`; partition: harder | Create a new file (or recreate it) |
| Performance | Equal for practical purposes on modern kernels | Equal (on ext4/XFS) |
| Typical | **RHEL default** (`rhel-swap` LV), RHCSA tasks | **Ubuntu Server default** (`/swap.img`), cloud VMs |
| Pitfalls | Wrong partition, wrong fstab UUID | Holes (`fallocate`/`truncate`), permissions, Btrfs/CoW |

---

> [!lab] Lab `swap-add`: Add swap that survives a reboot [VM]
> Add a 512 MiB swap file `/swapfile` with safe permissions, turn it on, and make it permanent.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup swap-add
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check swap-add
> ```
>
> - [ ] Lab `swap-add` passed

## 5. Priorities, Extending, and Removing Swap

### 5.1 Priorities

When several swap areas exist, the kernel uses the **highest priority first**. Equal priorities are used **round-robin**, which spreads the I/O like a stripe across disks:
```text
UUID=aaaa...   none  swap  defaults,pri=100  0 0      # fast NVMe: used first
/swapfile      none  swap  defaults,pri=10   0 0      # fallback
```
```bash
sudo swapon -p 100 /dev/vdb1          # set the priority when activating by hand
swapon --show                         # PRIO column
```
Without `pri=`, the kernel assigns **negative** priorities in activation order (`-2`, `-3`, …). User values range from `0` to `32767`.

### 5.2 Extending swap

```bash
# LVM swap volume (RHCSA-style, e.g. the default rhel-swap)
sudo swapoff /dev/rhel/swap
sudo lvextend -L +1G /dev/rhel/swap
sudo mkswap /dev/rhel/swap            # (!) creates a NEW UUID: update fstab if it uses UUID=
sudo swapon /dev/rhel/swap
swapon --show

# Or simply ADD another swap area (file or partition) with its own fstab line (non-destructive)
```
`swapoff` needs enough free RAM to take back everything currently in that swap area. On a busy server it can take long or fail. Check `free -h` first, and do it off-peak.

### 5.3 Removing swap cleanly

```bash
sudo swapoff /swapfile                       # 1. deactivate (pages move back into RAM)
sudo sed -i '\|^/swapfile|d' /etc/fstab      # 2. remove its fstab line (or edit with sudoedit)
sudo systemctl daemon-reload
sudo rm -f /swapfile                         # 3. delete the file (or: wipefs -a / lvremove the partition/LV)
swapon --show
```
On RHEL, if you remove the **default** `rhel-swap` LV, also remove `rd.lvm.lv=rhel/swap` (and any `resume=`) from the kernel command line (`grubby --update-kernel=ALL --remove-args=...`; see [[GRUB]]). Otherwise the boot waits for the missing LV.

---

## 6. Tuning: `vm.swappiness` and Friends

`vm.swappiness` (range **0–200**, kernel default **60**) sets how willing the kernel is to **swap anonymous memory** compared with **dropping page cache** when it needs to reclaim memory:
- **Low (1–10):** keep application memory in RAM; drop cache first. Often recommended for **databases** (PostgreSQL, MySQL/MariaDB, Elasticsearch/OpenSearch) and latency-sensitive services.
- **60:** the general-purpose default.
- **High (100+):** swap more readily (useful with fast swap like **zram**).
- **`0` does not disable swap.** It only makes the kernel avoid it until memory is very low. To disable swap, use `swapoff`.

```bash
sysctl vm.swappiness                     # current value
cat /proc/sys/vm/swappiness
sudo sysctl -w vm.swappiness=10          # change NOW (lost at reboot)
echo 'vm.swappiness = 10' | sudo tee /etc/sysctl.d/90-swappiness.conf
sudo sysctl --system                     # apply all sysctl files (persistent)
```

> [!warning] RHEL: `tuned` may set swappiness for you
> RHEL runs **`tuned`** with a profile chosen for the hardware. On VMs, the **`virtual-guest`** profile sets `vm.swappiness = 30`, and `throughput-performance` sets `10`. So `sysctl vm.swappiness` often shows **30**, not 60. Check with `tuned-adm active`. Your `/etc/sysctl.d/` file may be **overridden** by tuned, depending on load order. To change it reliably on RHEL, use a **custom tuned profile** (`/etc/tuned/myprofile/tuned.conf` with `include=virtual-guest` and a `[sysctl]` section), or check after reboot that your value stuck.

Related settings you'll see in tuning guides:

| Setting | Effect |
| :--- | :--- |
| `vm.vfs_cache_pressure` | How aggressively the kernel reclaims directory/inode caches (default 100) |
| `vm.min_free_kbytes` | Memory reserve kept free for emergencies |
| `vm.overcommit_memory` / `vm.overcommit_ratio` | Whether the kernel allows allocating more memory than RAM + swap (databases like Redis have specific advice) |
| `vm.page-cluster` | How many pages are swapped in at once (set to 0 for zram) |
| Per-service: `MemorySwapMax=` (systemd) | Limit swap use of one service (see [[Creating New Services]]) |

---

## 7. Sizing Swap: Rules of Thumb

There's no single right answer. Red Hat's documented guidance for RHEL:

| RAM | Recommended swap | With hibernation |
| :--- | :--- | :--- |
| ≤ 2 GB | 2 × RAM | 3 × RAM |
| > 2 GB – 8 GB | = RAM | 2 × RAM |
| > 8 GB – 64 GB | at least 4 GB | 1.5 × RAM |
| > 64 GB | at least 4 GB (workload-dependent) | not recommended |

Practical server reality: a **modest** swap (1–4 GB, or 25% of RAM on small VMs) as a safety buffer, plus **monitoring of memory and swap activity**, is common. Some workloads have their own rules (Kubernetes nodes: usually none; some databases: little or none, with low swappiness). Follow the vendor's guidance for the software you run.

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Default swap (installed system) | **LVM volume** `/dev/mapper/rhel-swap` (+ `rd.lvm.lv=rhel/swap` on the kernel line) | **Swap file `/swap.img`** (Server installer); desktops: `/swapfile` |
| Cloud images | Often **no swap** | Often **no swap** |
| fstab option style | `defaults` | often `sw` |
| Effective swappiness | Often **30** or **10** (set by `tuned` profiles) | 60 (kernel default) |
| Default filesystem for swap files | XFS: use **`dd`** (RHEL 10 also has `mkswap --file`) | ext4: `fallocate` works; `mkswap --file` from Ubuntu 24.10 (util-linux 2.40+) |
| SELinux label | `swapfile_t` (`restorecon -v /swapfile`) | — |
| zram | Not enabled by default; `zram-generator` available | Not enabled by default on Server; `systemd-zram-generator` / `zram-config` available |
| zswap | Built into the kernel (off by default; `zswap.enabled=1`) | same |
| Memory-pressure killer | Kernel OOM killer | Kernel OOM + **`systemd-oomd`** |
| Persistent sysctl | `/etc/sysctl.d/*.conf` (watch out for tuned) | `/etc/sysctl.d/*.conf` |

---

## 9. What You Will Run Into at Work

1. **zram: compressed swap in RAM.** **zram** creates a block device in RAM (`/dev/zram0`) that **compresses** pages (zstd/lz4, often 2–3× compression) and uses it as swap: much faster than disk, at the cost of some CPU. It's the **default on Fedora**, and common on laptops, small VMs, Raspberry Pi-class boards, ChromeOS, and Android. On RHEL/Ubuntu it's available but **not** on by default.
   ```bash
   zramctl                        # zram devices, algorithm, original vs. compressed size
   swapon --show                  # /dev/zram0 appears with a high priority
   # enable via systemd's generator (Fedora-style): /etc/systemd/zram-generator.conf
   #   [zram0]
   #   zram-size = ram / 2
   #   compression-algorithm = zstd
   ```
2. **zswap: a compressed cache in front of disk swap.** **zswap** keeps compressed pages in RAM and writes to the real swap device only when that cache is full. It's built into the kernel (`zswap.enabled=1` on the kernel command line, or `/sys/module/zswap/parameters/enabled`). Use **zram or zswap, not both** on the same system.
3. **Swap on Kubernetes worker nodes.** Historically, `kubelet` **refused to start** with swap enabled (`failSwapOn: true`), because swap makes memory limits and OOM behavior unpredictable. Kubernetes now supports swap on Linux nodes (the `NodeSwap` feature with `swapBehavior: LimitedSwap`, stable since v1.34), but many production clusters still **disable swap on workers**:
   ```bash
   sudo swapoff -a
   sudo sed -i '/\sswap\s/ s/^/#/' /etc/fstab      # comment out swap lines
   # Ubuntu: also check /swap.img; RHEL: the rhel-swap LV (and rd.lvm.lv=rhel/swap on the kernel line)
   ```
4. **"The server is slow and swap is full."** Check `vmstat 1` (`si`/`so`), find the biggest memory users (`ps aux --sort=-rss | head`, the VmSwap loop in section 2), look for OOM kills (`journalctl -k -g oom`), and check for memory leaks (memory growing steadily over days). Adding swap only delays the problem.
5. **Cloud VMs without swap.** Small instances (1–2 GB RAM) with no swap get OOM kills during package updates or builds. Adding a small swap file is a common, cheap stability fix.
6. **Security: swap contains RAM contents.** Passwords, keys, and decrypted data can end up on the swap disk and survive reboots. Mitigations: **full-disk encryption** (LUKS, which covers the swap LV on default encrypted installs), **encrypted swap with a random key** (Advanced A3), zram (RAM only), and `chmod 600` on swap files.

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| "Swap = 2 × RAM" on every server | Size by workload (section 7) + monitoring | Huge swap on big-RAM servers just prolongs thrashing |
| `/dev/sdb2 none swap ...` in fstab | `UUID=…` or LVM paths | Device names change |
| `fallocate` swap files everywhere | `dd`, or `mkswap --file` on util-linux 2.40+ (RHEL 10) | Avoids holes/unwritten-extent failures |
| Swap files with default `644` permissions | `chmod 600` (mkswap warns about insecure permissions) | Swap holds sensitive memory |
| `vm.swappiness=0` to "disable swap" | `swapoff` + remove fstab entries (or low swappiness to just discourage it) | 0 doesn't disable swap |
| Disk-only swap on laptops and small VMs | zram or zswap | Much faster; less disk I/O |
| Hard-coded sysctl edits in `/etc/sysctl.conf` | Drop-ins in `/etc/sysctl.d/`; on RHEL, tuned profiles | Upgrade-safe, no conflicts |
| Manual swap setup per server | Ansible (`community.general.filesystem` with `fstype: swap`, `ansible.posix.mount`, or a swap role), cloud-init `swap:` | Consistent fleets |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `mkswap`**: `swapon` fails with `read swap header failed`.
> 2. **No fstab entry**: the swap is gone after reboot (exam failure).
> 3. **A typo or wrong UUID in fstab**, and not testing with `swapon -a`, so the boot hangs or lands in emergency mode.
> 4. **Using `mount -a` to test swap**: it ignores swap. Use `swapon -a`.
> 5. **`truncate` (or sometimes `fallocate`) for swap files** → `Invalid argument`. Use `dd`.
> 6. **Swap file without `chmod 600`.**
> 7. **Re-running `mkswap` on an existing swap and forgetting that the UUID changed** in fstab.
> 8. **Modifying or deleting the existing swap** when the task says to *add* swap.
> 9. **Wrong partition type** (Linux filesystem instead of swap). It still works, but it's sloppy, and checkers may look for it.
> 10. **`swapoff` on a busy server without enough free RAM.**
> 11. **Thinking swap usage alone means a problem**: look at swap **activity** (`si`/`so`).
> 12. **Setting swappiness in `/etc/sysctl.d/` on RHEL and wondering why tuned shows something else.**

---

## 12. Hands-On Certification Checklist

Snapshot your VMs first.

**Observe**
- [ ] `free -h`, `swapon --show`, `cat /proc/swaps`, `grep -i swap /etc/fstab`, `lsblk -f` on both distros: what kind of swap does each use by default?
- [ ] `vmstat 1 5`: note the `si`/`so` columns
- [ ] Run the VmSwap loop from section 2 to find the processes using swap
- [ ] RHEL: `tuned-adm active` and `sysctl vm.swappiness`; Ubuntu: `sysctl vm.swappiness`

**Swap partition (RHCSA)**
- [ ] On `/dev/vdb`: create a 512 MiB partition of type swap, `mkswap -L`, `swapon`, add a `UUID=` line to fstab, then `swapoff` + `systemctl daemon-reload` + `swapon -a`, and check `swapon --show`
- [ ] Reboot and confirm it's active (`free -h`)
- [ ] Break the UUID in fstab (lab!), run `swapon -a` and read the error; fix it before rebooting

**Swap LV**
- [ ] Create `lv_swap2` (see [[LVM]]), make it swap, persist it with its `/dev/VG/LV` path, and test
- [ ] Extend it by 256 MiB (`swapoff` → `lvextend` → `mkswap` → `swapon`), and check the size and whether fstab still matches (UUID vs. path)

**Swap file**
- [ ] Create a 512 MiB `/swapfile` with `dd`, `chmod 600`, `mkswap`, `swapon`, add it to fstab, and test
- [ ] Try `truncate -s 512M /tmp/badswap && chmod 600 /tmp/badswap && sudo mkswap /tmp/badswap && sudo swapon /tmp/badswap` and read the error; delete it
- [ ] On ext4 (Ubuntu): try `fallocate`; on XFS (RHEL): try `fallocate`. Did `swapon` accept it on your kernel?
- [ ] RHEL 10 or Ubuntu 24.10+: `sudo mkswap --file --size 256M /swapfile2`, then `swapon`; check the permissions
- [ ] RHEL: `ls -Z /swapfile`; run `restorecon -v` if needed

**Priorities**
- [ ] Give the partition `pri=100` and the file `pri=10` in fstab, reactivate them, and check the `PRIO` column

**Tuning**
- [ ] Set `vm.swappiness = 10` persistently via `/etc/sysctl.d/`, run `sysctl --system`, reboot, and check the value (on RHEL: did tuned override it?)

**zram (optional)**
- [ ] Install `zram-generator` (RHEL/Fedora) or `systemd-zram-generator` (Ubuntu), configure `/etc/systemd/zram-generator.conf`, reboot, and inspect with `zramctl` and `swapon --show`

**Removal**
- [ ] Remove everything you added: `swapoff`, delete the fstab lines, `daemon-reload`, delete the file/LV/partition, `swapon --show`
- [ ] (Kubernetes practice, lab only) Disable **all** swap persistently and verify after reboot that `swapon --show` is empty

---

## 13. Self-Check Questions

> [!question]- 1. What is swap used for?
> Holding memory pages (mainly anonymous program memory) moved out of RAM, so RAM can be used for active data and cache; buffering short memory spikes; and hibernation.

> [!question]- 2. Why can swap make a system slower?
> Disk is far slower than RAM. When the actively used memory doesn't fit in RAM, constant swapping in and out (thrashing) slows everything down.

> [!question]- 3. How do you see active swap areas and their usage?
> `swapon --show` (or `cat /proc/swaps`) and `free -h`.

> [!question]- 4. How do you tell whether swap is actively being used (rather than just holding old pages)?
> `vmstat 1`: watch the `si`/`so` columns. Sustained non-zero values mean active swapping.

> [!question]- 5. What are the steps to add swap on a new partition persistently?
> Create a swap-type partition → `mkswap` → `swapon` → add `UUID=... none swap defaults 0 0` to `/etc/fstab` → test with `swapon -a` → verify with `swapon --show`.

> [!question]- 6. Which command activates all swap entries from `/etc/fstab`?
> `swapon -a` (`mount -a` doesn't handle swap).

> [!question]- 7. Why should a swap file be created with `dd` rather than `truncate`?
> Swap files must have no holes. `truncate` creates a sparse file, and `fallocate` creates unwritten extents some filesystems reject. `dd` writes real blocks.

> [!question]- 8. Why must a swap file be mode `600`?
> It contains copies of RAM (passwords, keys), which only root should be able to read.

> [!question]- 9. How do you extend a swap LV?
> `swapoff` → `lvextend -L +SIZE` → `mkswap` (new UUID: update fstab if needed) → `swapon`.

> [!question]- 10. What does `vm.swappiness` control, and does `0` disable swap?
> The kernel's preference for swapping anonymous memory versus dropping page cache. `0` doesn't disable swap; it just makes swapping a last resort.

> [!question]- 11. Why might `vm.swappiness` show 30 on a RHEL VM?
> The `tuned` `virtual-guest` profile sets it.

> [!question]- 12. What's the difference between zram and zswap?
> zram is a compressed RAM block device used **as** swap. zswap is a compressed RAM **cache in front of** a regular swap device.

> [!question]- 13. Why do Kubernetes worker nodes usually run without swap?
> Swap makes container memory limits and OOM behavior unpredictable. Historically kubelet refused to start with swap on, and most clusters still disable it.

> [!question]- 14. With two swap areas at priorities 100 and 10, which is used first?
> The one with priority 100. Equal priorities are used round-robin.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Swap internals, encryption, cgroups, and pressure-based tools.

### A1. How the kernel decides what to reclaim

- Memory pages sit on **LRU lists** (active/inactive, separately for anonymous and file pages). Under pressure, `kswapd` and direct reclaim scan the inactive lists.
- `swappiness` weights how much anonymous vs. file memory gets reclaimed. With no swap, only file pages (and clean caches) can be reclaimed.
- Newer kernels use **MGLRU** (multi-generational LRU), which is enabled in many distro kernels. It improves which pages count as "cold" (`cat /sys/kernel/mm/lru_gen/enabled`).
- **Memory pressure (PSI)**: `cat /proc/pressure/memory` shows how much time tasks stall waiting for memory. It's a better health signal than "swap used", and it's what `systemd-oomd` uses.

### A2. Swap and cgroups / systemd

- cgroups v2 controls per service and container: `memory.swap.max`, `memory.swap.current` (`/sys/fs/cgroup/system.slice/<unit>/`).
- systemd: `MemorySwapMax=0` in a unit means "this service may not use swap" (e.g. for latency-critical daemons), and `MemoryMax=`/`MemoryHigh=` set the RAM limits (see [[Managing Permissions]] section 5).
- Podman/Docker: `--memory-swap` (total RAM + swap) and `--memory-swappiness`.

### A3. Encrypted swap

Swap on an encrypted LUKS volume (the default when you choose disk encryption at install) protects swapped data **at rest**. For a standalone swap partition, use a **random key on every boot** (no hibernation possible):
```text
# /etc/crypttab
cryptswap  /dev/disk/by-partuuid/<PARTUUID>  /dev/urandom  swap,cipher=aes-xts-plain64,size=512
# /etc/fstab
/dev/mapper/cryptswap  none  swap  defaults  0 0
```
**Warning:** Use a **stable identifier** (PARTUUID/by-id), because the `swap` option re-formats the device at every boot, and a wrong device name could destroy data.

### A4. Hibernation and `resume=`

Hibernation writes RAM to swap, and at boot the kernel looks for an image on the device in `resume=` (on the kernel command line). The swap must be **at least** as large as used RAM, and secure boot / lockdown may block hibernation. Servers essentially never use it. On RHEL, a stale `resume=` argument pointing to a deleted swap LV slows or breaks boot, so remove it with `grubby` (see [[GRUB]]).

### A5. Early OOM handling

- **`systemd-oomd`** (Ubuntu, Fedora): kills whole cgroups based on memory/swap pressure before the system freezes. Configure in `/etc/systemd/oomd.conf`; `oomctl` shows its state.
- **earlyoom** (a package on both distros): a simpler userspace killer.
- Per-process OOM preference: `oom_score_adj` (`/proc/PID/oom_score_adj`, or `OOMScoreAdjust=` in systemd units) protects critical services (e.g. sshd) or sacrifices less important ones first.

### A6. Swap on SSDs and in the cloud

- Modern SSDs handle swap writes fine. Discard/TRIM for swap can be enabled with the `discard` option (`defaults,discard` in fstab) on devices that benefit.
- Cloud block storage charges for IOPS on some volume types, and heavy swapping can be expensive and throttled. Instance-store (local) disks or zram are better places for swap on such platforms.
- Never put swap on network filesystems (NFS) or on storage that itself depends on memory being available.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Show memory / swap | `free -h` · `swapon --show` · `cat /proc/swaps` |
| Swap activity | `vmstat 1` (`si`/`so`) · `sar -W 1` |
| Swap per process | `grep VmSwap /proc/*/status` (loop in section 2) |
| Partition type | MBR `82` · GPT `swap` (fdisk `t`) |
| Format swap | `sudo mkswap [-L label] DEVICE_OR_FILE` |
| Activate / deactivate | `sudo swapon DEV` · `sudo swapoff DEV` · all: `swapon -a` / `swapoff -a` |
| fstab line | `UUID=…  none  swap  defaults  0 0` (file: `/swapfile none swap defaults 0 0`) |
| Test fstab | `sudo systemctl daemon-reload && sudo swapon -a && swapon --show` |
| Swap file | `sudo dd if=/dev/zero of=/swapfile bs=1M count=1024` → `chmod 600` → `mkswap` → `swapon` |
| util-linux 2.40+ (RHEL 10) | `sudo mkswap --file --size 1G /swapfile` |
| Priority | fstab `pri=100` · `swapon -p 100 DEV` |
| Extend swap LV | `swapoff` → `lvextend -L +1G LV` → `mkswap LV` → `swapon LV` (check the fstab UUID) |
| Remove | `swapoff` → delete the fstab line → `daemon-reload` → delete the file/LV |
| Swappiness | `sysctl vm.swappiness` · `/etc/sysctl.d/90-swappiness.conf` + `sysctl --system` (RHEL: check tuned) |
| zram | `zramctl` · `/etc/systemd/zram-generator.conf` |
| Memory pressure | `cat /proc/pressure/memory` |
| OOM kills | `journalctl -k -g "out of memory\|oom"` |

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Inodes]], [[Filesystems]], [[Mounts]], [[LVM]], [[Adding Disks]]
- **Related Spine Notes:** [[Available Memory / Disk]], [[Kubernetes Basics|Kubernetes]], [[16 - Containerization]]
