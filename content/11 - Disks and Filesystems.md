---
title: "11 - Disks and Filesystems"
parent: "[[Linux Roadmap]]"
order: 11
status: core-concept
tags: [devops, linux, disks, filesystems, lvm, inodes, fstab, mount, swap]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Partition, format, mount and grow storage with LVM, fix full disks and inode exhaustion, and keep mounts working across reboots."
---

# 11 - Disks and Filesystems

**Parent:** [[Linux Roadmap]] | **Previous:** [[10 - Package Management]] | **Next:** [[12 - Booting Linux]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Storage outages—full root volumes, exhausted inodes, unmounted cloud block volumes after reboot, or misconfigured swap—take down production databases and container hosts faster than almost any other issue. Mastering block devices, **Inodes**, **`ext4`/`xfs`**, **LVM**, **`/etc/fstab`**, and **Swap** lets you expand storage online without downtime.

> [!tip] RHCSA (RHEL 10) storage tasks in this spine
> - **GPT partitions** with `parted`/`fdisk`/`gdisk`: [[Adding Disks]]
> - **PVs, VGs, LVs**, extending LVs, and adding swap non-destructively: [[LVM]], [[Swap Space|Swap]]
> - **vfat, ext4 and xfs** filesystems, mounted at boot **by UUID or label**: [[Filesystems]], [[Mounts]]
> - **NFS** mounts and **autofs**: [[Mounts]], [[NFS, autofs & Samba]]
> - Every task is checked **after a reboot**: test with `findmnt --verify`, `systemctl daemon-reload`, `mount -a` and `swapon -a` first.
>
> Not on the RHEL 9 or RHEL 10 exam, but useful at work: [[Software RAID (mdadm)]], [[LUKS Disk Encryption]], Stratis and VDO (see [[LVM]]).

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Inodes]]: Explain inodes, directory entries, and link counts, and how they relate to hard and soft links
1. [[Filesystems]]: Explain what a filesystem and a journal are, and pick between XFS, ext4, Btrfs, vfat, and tmpfs
1. [[Mounts]]: See what's mounted where, with which options (`findmnt`, `df -hT`, `lsblk -f`)
1. [[LVM]]: Explain PVs, VGs, LVs, and **physical extents (PEs)**
1. [[Swap Space]]: Explain what swap is, why it's useful even on servers with lots of RAM, and its limits
1. [[Adding Disks]]: Identify the **right** new disk with `lsblk` before touching anything, and rescan buses when a disk doesn't show up
1. [[Analyzing Disk Performance]]: Tell whether the **disk** is really the problem (load, `wa`, D-state, PSI) before you dig into it
1. [[NFS, autofs & Samba]]: Explain **NFS vs SMB** and pick the right one
1. [[Software RAID (mdadm)]]: RAID (Redundant Array of Independent Disks) combines multiple physical disks into one logical unit for redundancy, performance, or both
1. [[LUKS Disk Encryption]]: LUKS (Linux Unified Key Setup) is the standard way Linux encrypts block devices at rest — a partition, a whole disk, an LVM logical volume
1. [[Inodes (Links & Deleted Files)]]: Explain what an inode stores, and what it does not (the name)

## 1. Block Devices, Partitions & Filesystems (`lsblk`, `ext4`, `xfs`)

```bash
# Inspect all block devices, partitions, mountpoints, and filesystem UUIDs
lsblk -f

# View partition tables on attached disks
sudo fdisk -l
```

| Filesystem | Primary Strength & Typical Usage |
| :--- | :--- |
| **`ext4`** | Default general-purpose Linux filesystem (Ubuntu/Debian); supports both **growing AND shrinking** offline |
| **`xfs`** | High-performance 64-bit journaling filesystem (default on RHEL/Rocky/Alma); excels at large files and parallel I/O (**can grow online via `xfs_growfs`, cannot shrink**) |
| **`tmpfs`** | In-memory (RAM) ephemeral filesystem (`/dev/shm`, `/run`, often `/tmp`); ultra-fast, wiped on reboot |

---

## 2. Inodes (Index Nodes)

Every file and directory on a Linux filesystem consumes **1 Inode**, which stores all metadata (`UID`, `GID`, octal permissions, timestamps, hard link count, and pointers to disk data blocks)—**everything *except* the filename** (filenames live in parent directory entries pointing to Inode numbers):

```bash
ls -li /etc/nginx/nginx.conf    # Print exact Inode number in column 1
stat /etc/nginx/nginx.conf      # Inspect full Inode metadata (Access/Modify/Change timestamps)
df -i                           # Check free vs. used Inodes per filesystem
```

> [!warning] "No space left on device" with 50% Free Disk Space!
> If an application writes millions of tiny session or cache files, a partition can hit **100% Inode utilization (`IUse% = 100%`)** while `df -h` still shows gigabytes free. Find which directory holds millions of tiny files with:
> `sudo find /var -xdev -printf '%h\n' | sort | uniq -c | sort -nr | head -n 10`

---

## 3. Adding Disks, Formatting & Persistent Mounts (`/etc/fstab`)

When attaching a new cloud block volume (AWS EBS, GCP Persistent Disk, `/dev/nvme1n1`):

```bash
# 1. Format the disk/partition with ext4 or xfs
sudo mkfs.ext4 -L app-data /dev/nvme1n1

# 2. Create mount point & mount manually
sudo mkdir -p /mnt/data
sudo mount /dev/nvme1n1 /mnt/data

# 3. Retrieve immutable UUID (device names like /dev/sdb can shift across reboots!)
sudo blkid /dev/nvme1n1

# 4. Persist across reboots in /etc/fstab (ALWAYS include 'nofail' for secondary data disks!)
echo 'UUID=a1b2c3d4-5678-90ab-cdef-1234567890ab /mnt/data ext4 defaults,nofail 0 2' \
  | sudo tee -a /etc/fstab

# 5. CRITICAL: Test /etc/fstab BEFORE rebooting! (A bad fstab drops the server into Emergency Mode!)
sudo findmnt --verify && sudo systemctl daemon-reload && sudo mount -a
```

---

## 4. LVM (Logical Volume Manager)

**LVM** abstracts physical disks into flexible pools so you can resize volumes online or span multiple disks seamlessly:

```
  [ Physical Volumes (PV) ]   ──►  /dev/nvme1n1, /dev/nvme2n1  (pvcreate)
              │
              ▼
  [ Volume Group (VG) ]       ──►  vg_data (Combined storage pool: vgcreate / vgextend)
              │
              ▼
  [ Logical Volumes (LV) ]    ──►  /dev/vg_data/lv_postgres, /dev/vg_data/lv_logs (lvcreate)
              │
              ▼
  [ Filesystem (ext4 / xfs) ] ──►  Mounted at /var/lib/postgresql
```

### Online Storage Expansion Workflow (Zero Downtime!)
```bash
# Expand Logical Volume by +50GB AND automatically resize the underlying ext4/xfs filesystem (-r)!
sudo lvextend -r -L +50G /dev/vg_data/lv_postgres
```

---

## 5. Swap Space (`swapon`, `vm.swappiness`)

**Swap** provides overflow virtual memory on disk when physical RAM fills up (or holds inactive anonymous pages so RAM can cache hot disk files):

```bash
# Create and activate a 2GB swap file on a cloud VM (dd works on every filesystem;
# RHEL 10 / util-linux 2.40+ can also do: sudo mkswap --file --size 2G /swapfile)
sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap defaults 0 0' | sudo tee -a /etc/fstab
sudo swapon -a                      # test the fstab line (mount -a ignores swap)

# Verify active swap & check swappiness (10 is ideal for database/server workloads; default is 60)
swapon --show
cat /proc/sys/vm/swappiness
```
*(Note: On [[Kubernetes Basics|Kubernetes]] worker nodes, swap is traditionally disabled, or managed via `NodeSwap` (`LimitedSwap`, stable since v1.34), so `kubelet` enforces deterministic memory limits.)*

---

## 6. Hands-On Checklist
- [ ] Attach a secondary virtual disk (or loopback file via `losetup`), format it with `ext4` or `xfs`, add its `UUID` to `/etc/fstab` with `nofail`, and verify with `sudo mount -a`
- [ ] Create an LVM `PV → VG → LV` stack and practice extending the volume online with `lvextend -r`
- [ ] Inspect Inode usage with `df -i` and `stat` on a system file

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[10 - Package Management]] | **Next:** [[12 - Booting Linux]]
- **Related Notes:** [[01 - Navigation Basics]], [[04 - Working with Files]], [[06 - Server Review]], [[Kubernetes Basics|Kubernetes]]
