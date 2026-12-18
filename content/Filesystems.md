---
title: "Filesystems"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: medium
aliases:
  - "Filesystems (ext4, xfs, btrfs, tmpfs, Formatting, Repair & Online Resizing)"
tags: [devops, linux, rhcsa, linux-plus, filesystems, ext4, xfs, btrfs, mkfs, fsck, fstrim, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Filesystems (`ext4`, `xfs`, `btrfs`, `tmpfs`, Formatting, Repair & Online Resizing)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> A **filesystem** is the structure that turns a raw block device (a partition, an LVM volume, a disk image) into files and directories: it tracks inodes, free space, directories, and a **journal** for crash safety. Creating one is called **formatting** (`mkfs`). As an admin you choose a filesystem, create it, label it, mount it (see [[Mounts]]), check and repair it, and resize it. The rule to remember: **RHEL's default XFS can grow online but can never shrink; Ubuntu's default ext4 can grow online and shrink offline.** On the RHCSA, *"create, mount, unmount, and use vfat, ext4, and xfs file systems"* is an explicit objective.

> [!abstract] What you will be able to do after this note
> - Explain what a filesystem and a journal are, and pick between XFS, ext4, Btrfs, vfat, and tmpfs
> - Create filesystems with `mkfs` (with labels and sensible options), and wipe old signatures safely
> - Inspect and change **labels, UUIDs, and tuning** (`blkid`, `lsblk -f`, `tune2fs`, `xfs_admin`, `xfs_info`)
> - **Check and repair** ext4 (`e2fsck`) and XFS (`xfs_repair`) safely, including the root filesystem
> - **Grow** XFS and ext4 online, **shrink** ext4 offline, and handle the "XFS can't shrink" case
> - Understand **TRIM** (`fstrim`) and the special in-memory filesystems (`tmpfs`, `proc`, `sysfs`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create, mount, unmount, and use vfat, ext4, and xfs file systems*; *extend existing logical volumes* (with the filesystem); mount by UUID or label; troubleshooting boot problems caused by filesystems |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **5.2** Hardware, storage and OS issues. Topics: System Management: filesystem types, `mkfs`, `fsck`, `resize2fs`, `xfs_*` tools, `tune2fs`, quotas, storage troubleshooting |
> | **LPIC-1 (v5.0)** | **104.1** Create partitions and filesystems; **104.2** Maintain the integrity of filesystems. Topics: `mkfs`, ext4/XFS/Btrfs, `fsck`, `e2fsck`, `xfs_repair`, `tune2fs`, `df`, `du` |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems |

> [!warning] Exam tip
> Know the tools by heart: **`mkfs.xfs` / `mkfs.ext4` / `mkfs.vfat`**, **`xfs_growfs MOUNTPOINT`** vs. **`resize2fs DEVICE`**, and **`xfs_admin -L`** vs. **`e2label` / `tune2fs -L`** for labels. If a task asks for a specific label or type, check it with `lsblk -f` before you move on. Exam content is under NDA and changes; these skills are stable.

---

## 0. Set Up a Practice Area

Use a spare virtual disk (best) or **loop devices** backed by files:
```bash
truncate -s 1G /var/tmp/fs1.img /var/tmp/fs2.img
sudo losetup -fP --show /var/tmp/fs1.img      # prints e.g. /dev/loop0
sudo losetup -fP --show /var/tmp/fs2.img      # e.g. /dev/loop1
losetup -l                                    # list loop devices
sudo dnf install -y xfsprogs e2fsprogs dosfstools      # RHEL (usually installed)
sudo apt install -y xfsprogs e2fsprogs dosfstools      # Ubuntu (xfsprogs often missing)
```
Clean up: `sudo losetup -d /dev/loop0 /dev/loop1 && rm /var/tmp/fs*.img`. Snapshot your VMs before the repair and resize exercises.

---

## 1. What a Filesystem Is (and What a Journal Does)

> [!model] Mental model: an index on top of raw blocks, with a diary for crashes
> A disk is only numbered blocks. A filesystem adds an **index**: inodes for each file's metadata, directories that map names to inodes, and maps of free space. The **journal** is a diary of metadata changes written before they are applied, so after a crash the filesystem replays or discards half-finished changes in seconds instead of scanning the whole disk.

```layers
title: What a filesystem adds to a block device
directories | names mapped to inode numbers
inodes | owner, mode, size, timestamps, where the blocks are ;; journal | pending metadata changes, replayed after a crash
data blocks | file contents
block device | /dev/sdb1 or an LV: just numbered blocks
```

| Concept | Meaning |
| :--- | :--- |
| **Block** | The unit of allocation, usually **4 KiB** |
| **Superblock** | The filesystem's header: type, size, block size, UUID, label, state. ext4 keeps **backup copies** |
| **Inodes** | Per-file metadata records (see [[Inodes]]) |
| **Journal (log)** | Before changing metadata, the filesystem writes **what it's about to do** to a journal. After a crash or power loss, it **replays** the journal at mount time instead of scanning the whole disk. That's why modern systems boot quickly after a crash |
| **Copy-on-write (CoW)** | Btrfs (and ZFS) never overwrite data in place; they write new blocks and switch pointers, which makes snapshots cheap and checksums natural |
| **Signature** | The magic bytes that identify a filesystem; `blkid`, `lsblk -f`, and `wipefs` read them |

A journal protects the **filesystem's consistency**, not necessarily your **latest data**: data written by an application that didn't `fsync()` may still be lost in a crash.

---

## 2. Modern Linux Filesystem Comparison Matrix

| Filesystem | Default distro | Max volume / file size | Online grow? | Shrink? | Strengths & production use |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`xfs`** | **RHEL** (RHEL 7–10, Rocky, AlmaLinux, Amazon Linux, Oracle Linux) | **8 EiB** / **8 EiB** | **Yes** (`xfs_growfs`) | **No** (back up, recreate smaller, restore) | Parallel I/O through allocation groups, dynamic inodes, **reflinks** (on by default since RHEL 8), very good with large files, databases, and many-core systems |
| **`ext4`** | **Ubuntu** | **1 EiB** / **16 TiB** (4 KiB blocks) | **Yes** (`resize2fs`) | **Yes, offline only** (`umount` → `e2fsck -f` → `resize2fs`) | Mature, predictable, easy repair tools, resizable both ways; the safe general-purpose choice |
| **`btrfs`** | **Fedora** desktop editions (Workstation and spins since 33; Fedora Server stays on XFS + LVM), **openSUSE / SLES** (root) | **16 EiB** / **16 EiB** | **Yes** (`btrfs filesystem resize`) | **Yes, online** | CoW, subvolumes, cheap **snapshots** (`snapper`, rollback), transparent **compression** (`zstd`), data/metadata **checksums**, multi-device. **Not available in RHEL**: deprecated in RHEL 7, **removed in RHEL 8**; Red Hat points to XFS + LVM/Stratis instead |
| **`vfat`** (FAT32) | Universal | 2 TiB (512-byte sectors) / **4 GiB per file** | — (offline tools only) | — | **Required for the UEFI EFI System Partition** (`/boot/efi`); USB sticks and camera cards. No Unix permissions or ownership |
| **`exfat`** | Universal (removable) | Huge / huge | — | — | USB sticks/SD cards with files > 4 GiB; in-kernel driver since Linux 5.7 (`exfatprogs`) |
| **`tmpfs`** | All | Limited by RAM + swap | Yes (`mount -o remount,size=…`) | Yes (online) | RAM-based: `/run`, `/dev/shm`, often `/tmp`; very fast, **lost at reboot** |
| **`zfs`** | Ubuntu (optional, packaged); not in RHEL | Huge | Pools: yes | Limited | CoW, checksums, RAID-Z, snapshots, send/receive; popular for storage servers (OpenZFS). Licensing keeps it out of the mainline kernel |

### Which one do I choose?
- **RHEL family: XFS**, unless you know you'll need to **shrink** later (then ext4).
- **Ubuntu: ext4** (the default), or XFS for large data volumes/databases.
- **Small volumes that may shrink** (e.g. a VM's small data LV you might reclaim): ext4.
- **EFI System Partition / USB for other OSes:** vfat (or exFAT for large files).
- **Snapshots and checksums built in:** Btrfs (Fedora/SUSE) or ZFS (Ubuntu storage servers). On RHEL, use LVM snapshots or Stratis.
- **Scratch space that must be fast and needn't survive reboot:** tmpfs.

---

## 3. Formatting (`mkfs`)

> [!danger] `mkfs` destroys whatever is on the device
> Check the target **twice**: `lsblk -f` (is it the right disk? is it mounted? does it already have a filesystem?). Formatting `/dev/vda` instead of `/dev/vdb` is a classic career moment. Never format a **mounted** device; `mkfs` usually refuses, but don't rely on it.

```bash
lsblk -f                                       # look first: NAME, FSTYPE, LABEL, UUID, MOUNTPOINTS

# XFS (RHEL default) with a label (max 12 characters)
sudo mkfs.xfs -L app_data /dev/vdb1
sudo mkfs.xfs -f -L app_data /dev/vdb1         # -f: overwrite an existing filesystem signature

# ext4 (Ubuntu default) with a label (max 16 characters)
sudo mkfs.ext4 -L app_data /dev/vdb1           # asks before overwriting; -F forces

# vfat / FAT32 (EFI System Partition, USB)
sudo mkfs.vfat -F 32 -n EFI /dev/vdb2          # same as mkfs.fat; label (-n) max 11 chars; use UPPERCASE (lowercase is kept but warned about: not every OS handles it)

# exFAT (Ubuntu: exfatprogs; RHEL: from EPEL)
sudo mkfs.exfat -n USBSTICK /dev/sdc1

# Swap is not a filesystem, but formatted the same way:
sudo mkswap -L swap2 /dev/vdb3                  # see [[Swap]]

lsblk -f /dev/vdb && sudo blkid /dev/vdb1      # check type, label, UUID
```
- `mkfs -t xfs /dev/vdb1` is the generic front-end (it calls `mkfs.xfs`).
- **Old signatures:** a disk that previously held LVM, RAID, or another filesystem can confuse tools. Remove them first: `sudo wipefs /dev/vdb1` (list) → `sudo wipefs -a /dev/vdb1` (erase all signatures).
- **Useful options you'll see:**
  - ext4: `-m 1` (reserved blocks 1% instead of 5%; see Section 4), `-i` / `-N` (more inodes; see [[Inodes]]), `-E lazy_itable_init=0` (initialize everything now, e.g. before benchmarks), `-T largefile` (fewer inodes for big files).
  - XFS: `-m reflink=1` (default), `-b size=4096`, `-d su=…,sw=…` (RAID stripe alignment; usually detected automatically), `-n ftype=1` (default; required for container overlayfs).
- **Discard at mkfs:** both tools TRIM the whole device by default when it supports it (that can take a while on big thin-provisioned LUNs); `mkfs.xfs -K` / `mkfs.ext4 -E nodiscard` skip it.

---

## 4. Labels, UUIDs, and Tuning (`blkid`, `tune2fs`, `xfs_admin`, `xfs_info`)

```bash
sudo blkid /dev/vdb1                     # LABEL, UUID, TYPE, PARTUUID
lsblk -o NAME,FSTYPE,LABEL,UUID,FSAVAIL,FSUSE%,MOUNTPOINTS
findmnt -no SOURCE,FSTYPE /              # what / is
```

| Task | ext4 | XFS | vfat |
| :--- | :--- | :--- | :--- |
| Show details | `sudo tune2fs -l DEV` · `sudo dumpe2fs -h DEV` | `xfs_info MOUNTPOINT` (or `DEV`) | `sudo fsck.vfat -n DEV` · `blkid` |
| Set label | `sudo e2label DEV name` or `sudo tune2fs -L name DEV` (**works while mounted**) | `sudo xfs_admin -L name DEV`: unmounted on older xfsprogs; **xfsprogs 5.x and later (RHEL 9/10) also change it while mounted** (tested with 6.6). Online alternative: `sudo xfs_io -c 'label -s name' MOUNTPOINT` | `sudo fatlabel DEV NAME` |
| New random UUID | `sudo tune2fs -U random DEV` (unmounted; after `e2fsck -f`) | `sudo xfs_admin -U generate DEV` (unmounted) | `mkfs` again, or `fatlabel -i -r` (newer dosfstools) |
| Reserved blocks | `sudo tune2fs -m 1 DEV` | — (XFS has no root reserve; it reserves a small internal pool) | — |
| Max mount count / interval checks | `sudo tune2fs -c 0 -i 0 DEV` (disable periodic checks; already off by default on new filesystems) | — | — |

- **ext4 reserved blocks:** by default **5%** of the space is reserved for **root**, so services running as root (and you, logging in to fix things) can still write when users fill the disk. On a 10 TB **data** volume that's 500 GB; `tune2fs -m 1` (or `0` for pure data volumes) gives it back. **Keep the reserve on `/`.** This also explains why `df` sometimes shows `Use%` at 100% while `Avail` is still > 0 for root, or `Size ≠ Used + Avail`.
- **Cloned disks / restored images:** two filesystems with the **same UUID** confuse `mount UUID=…`, and XFS refuses to mount a duplicate UUID (`-o nouuid` mounts it once; `xfs_admin -U generate` fixes it permanently). After changing a UUID, **update fstab** (and GRUB/initramfs if it's a boot filesystem).

---

> [!lab] Lab `fs-image-mount`: Format and mount a disk image
> `/srv/images/backup.img` is an empty 256M image file. Give it an ext4 filesystem labelled `BACKUP`, mount it on `/backup`, and make the mount permanent in `/etc/fstab` (an image file needs the `loop` option).
>
> ```bash
> lab setup fs-image-mount
> lab shell
> lab check fs-image-mount
> ```
>
> - [ ] Lab `fs-image-mount` passed

## 5. Checking and Repairing (`fsck`, `e2fsck`, `xfs_repair`)

> [!danger] Never repair a mounted read-write filesystem
> Running `e2fsck` or `xfs_repair` on a filesystem that's **mounted read-write** can **corrupt it badly**. Unmount first. For the **root** filesystem, repair from emergency/rescue mode, the initramfs, or a live/rescue ISO. Before repairing a filesystem with **important data**, take an image or snapshot if at all possible: repair tools "fix" metadata, and sometimes that means discarding things.

### When do you need a repair?
- The kernel logs filesystem errors (`journalctl -k | grep -iE 'ext4|xfs|I/O error'`), or the filesystem was **remounted read-only** by itself (`EXT4-fs error … Remounting filesystem read-only`; `XFS … Corruption detected. Unmount and run xfs_repair`).
- Boot stops with an fsck failure in **emergency mode** (see [[Mounts]] Section 5).
- `dmesg` shows I/O errors: then the **disk** is likely failing. Check `smartctl -a /dev/sdX` (package `smartmontools`) or the cloud/hypervisor first, and copy data off before stressing it with repairs.

### ext4: `e2fsck` (`fsck.ext4`)
```bash
sudo umount /mnt/data
sudo e2fsck -n /dev/vdb1          # -n: check only, answer "no" to everything (a safe first look)
sudo e2fsck -f /dev/vdb1          # -f: force a full check even if marked clean; asks before each fix
sudo e2fsck -fy /dev/vdb1         # -y: answer yes to everything (common in practice, less control)
sudo e2fsck -fp /dev/vdb1         # -p: "preen", fix only safe problems automatically (what boot does)
sudo mount /mnt/data
```
**Exit codes** matter in scripts: `0` = no errors, `1` = errors fixed, `2` = fixed, reboot needed, `4` = errors left uncorrected, `8` = operational error.

**Damaged superblock?** ext4 keeps backups:
```bash
sudo dumpe2fs /dev/vdb1 | grep -i 'backup superblock'    # if readable; or: sudo mke2fs -n /dev/vdb1  (-n = DON'T format, just show)
sudo e2fsck -b 32768 /dev/vdb1                            # use a backup superblock
```
(`mke2fs -n` only prints what it *would* do. Leaving out `-n` reformats the device, so be careful.)

### XFS: `xfs_repair`
```bash
sudo umount /mnt/data
sudo xfs_repair -n /dev/vdb1      # -n: no-modify mode (check only)
sudo xfs_repair /dev/vdb1         # repair
```
- **XFS doesn't use a classic boot-time fsck**: it replays its log at mount time. `fsck.xfs` exists only so boot scripts don't fail; it does nothing (unless a forced check is requested). That's why XFS entries in fstab use **pass `0`**.
- If `xfs_repair` says the **log is dirty**, first **mount and unmount** the filesystem once (that replays the log), then run `xfs_repair` again.
- Only if the filesystem **can't be mounted** to replay the log: `sudo xfs_repair -L /dev/vdb1` **zeroes the log**. It's a last resort: the most recent metadata changes are lost, and files may end up in `lost+found`.
- `xfs_repair` needs RAM proportional to the filesystem's metadata; very large filesystems may need `-m` (memory limit) or a bigger rescue machine.

### The generic `fsck` and the root filesystem
```bash
sudo fsck /dev/vdb1                # front-end: detects the type, calls fsck.ext4/fsck.vfat/... 
sudo fsck.vfat -a /dev/vdb2        # repair FAT (e.g. a damaged EFI System Partition)
```
- **Force a check of `/` (ext4) at next boot:** add **`fsck.mode=force`** to the kernel command line for one boot (in GRUB press `e`; see [[GRUB]]). `fsck.repair=yes` answers yes automatically. (The old `touch /forcefsck` and `shutdown -F` methods don't work with systemd.)
- Which filesystems are checked at boot, and in which order, is set by the **6th fstab field** (see [[Mounts]] Section 3): `systemd-fsck@.service` runs the checks.
- **`lost+found`:** ext4 has a `lost+found` directory at the root of each filesystem; repairs put orphaned files there, named by inode number (see [[Inodes]]). Don't delete it. XFS creates it only when needed.

---

## 6. Resizing Filesystems (`resize2fs`, `xfs_growfs`)

| | **XFS** | **ext4** | **Btrfs** |
| :--- | :--- | :--- | :--- |
| Grow | **Online** (mounted): `xfs_growfs MOUNTPOINT` | **Online**: `resize2fs DEVICE` | Online: `btrfs filesystem resize max MOUNTPOINT` |
| Shrink | **Impossible** | **Offline**: `umount` → `e2fsck -f` → `resize2fs DEVICE SIZE` | Online: `btrfs filesystem resize -5G MOUNTPOINT` |
| Takes | the **mountpoint** | the **device** | the mountpoint |

### Growing (the device first, then the filesystem)
The **block device** must be bigger first (LV extended, partition grown, cloud disk enlarged), then the **filesystem** grows into it.
```bash
# With LVM: one command does both (see [[LVM]])
sudo lvextend -r -L +5G /dev/vg_data/lv_app

# Plain partition (e.g. after enlarging a cloud disk):
lsblk /dev/nvme1n1                       # disk bigger, partition not yet
sudo growpart /dev/nvme1n1 1             # grow partition 1 (RHEL: cloud-utils-growpart; Ubuntu: cloud-guest-utils)
sudo xfs_growfs /mnt/data                # XFS: takes the MOUNTPOINT
sudo resize2fs /dev/nvme1n1p1            # ext4: takes the DEVICE
df -hT /mnt/data
```
- `xfs_growfs -D SIZE_IN_BLOCKS` grows to a specific size; without it, it fills the device. `resize2fs DEV 20G` grows (or shrinks offline) to a specific size.

### Shrinking ext4 (offline, filesystem first)
```bash
sudo umount /mnt/data
sudo e2fsck -f /dev/vg_data/lv_app        # resize2fs insists on a fresh check
sudo resize2fs /dev/vg_data/lv_app 10G    # 1. shrink the FILESYSTEM to 10 GiB
sudo lvreduce -L 10G /dev/vg_data/lv_app  # 2. then shrink the DEVICE to the same size (or larger)
sudo mount /mnt/data
```
**Easier and safer with LVM:** `lvreduce -r -L 10G /dev/vg_data/lv_app` does both steps in the right order. If you shrink the device **below** the filesystem's size, the end of the filesystem is cut off and data is lost.

### "Shrinking" XFS
XFS can't shrink. The only way is: back up → recreate smaller → restore.

(Recent kernels and xfsprogs have an **experimental** shrink that can only remove unused space at the very end of the last allocation group. Tested: `xfs_growfs -D` with a smaller size printed `[EXPERIMENTAL] try to shrink unused space` and then failed with `Invalid argument`. Red Hat does not support it; treat XFS as grow-only.)
```bash
sudo xfsdump -l 0 -L full -M usb -f /backup/data.xfsdump /mnt/data   # XFS-native dump (keeps xattrs/ACLs/labels)
#   (or: sudo tar --xattrs --acls --selinux -cpzf /backup/data.tgz -C /mnt/data .)
sudo umount /mnt/data
sudo lvremove -y /dev/vg_data/lv_data && sudo lvcreate -L 10G -n lv_data vg_data
sudo mkfs.xfs -L data /dev/vg_data/lv_data
sudo mount /mnt/data
sudo xfsrestore -f /backup/data.xfsdump /mnt/data
# New filesystem = new UUID: update fstab if it used UUID=, then restorecon -R /mnt/data on RHEL if needed
```

---

## 7. SSD / Thin Storage Discard (`fstrim`)

When you delete files, the filesystem marks blocks as free, but the **SSD or thin-provisioned storage** (cloud disks, VMware/KVM thin disks, SAN LUNs, LVM thin pools) doesn't know they're free unless told. **TRIM / discard** tells it, which keeps SSD performance up and returns space to thin pools.
```bash
sudo fstrim -av                         # trim all mounted filesystems that support it, verbose
systemctl status fstrim.timer           # weekly timer
systemctl is-enabled fstrim.timer       # Ubuntu: enabled by default; RHEL: check, and enable if your storage benefits
sudo systemctl enable --now fstrim.timer
lsblk --discard                         # DISC-GRAN/DISC-MAX > 0 → the device supports discard
```
Prefer the **periodic timer** over the `discard` mount option (continuous discard can slow some devices). In VMs, discard only reaches the host if the virtual disk is configured to pass it through.

---

## 8. Special and Virtual Filesystems You'll See in `findmnt`

| Filesystem | Mounted at | What it is |
| :--- | :--- | :--- |
| `proc` | `/proc` | Processes and kernel settings as files (`/proc/PID/`, `/proc/sys/`) |
| `sysfs` | `/sys` | Devices, drivers, and kernel objects |
| `devtmpfs` | `/dev` | Device nodes created by the kernel, managed by udev |
| `tmpfs` | `/run`, `/dev/shm`, `/tmp` (sometimes), `/run/user/UID` | RAM-backed; contents vanish at reboot |
| `cgroup2` | `/sys/fs/cgroup` | Control groups (used by systemd and containers for resource limits) |
| `devpts`, `mqueue`, `securityfs`, `bpf`, `tracefs`, `debugfs` | various | Kernel interfaces |
| `squashfs` | `/snap/…` (Ubuntu) | Read-only compressed images (snaps, live media) |
| `overlay` | container roots | Layered filesystems for containers |
| `fuse.*` | various | Userspace filesystems (`sshfs`, `rclone`, `gvfsd-fuse`) |

These are created at boot by systemd/the kernel; you don't put them in fstab (except sometimes a sized `tmpfs`). `findmnt -t xfs,ext4,vfat,btrfs` hides them (see [[Mounts]]).

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Default root filesystem | **XFS** on LVM | **ext4** on LVM (Server) or plain partition (Desktop/cloud images) |
| `/boot` | XFS (separate partition) | ext4 (separate partition on LVM installs) |
| `/boot/efi` | vfat | vfat |
| Btrfs | **Not available** (removed in RHEL 8) | Available (`btrfs-progs`); not default |
| ZFS | Not shipped (third-party OpenZFS repo) | Packaged (`zfsutils-linux`); optional installer choice on Desktop |
| Packages | `xfsprogs`, `e2fsprogs`, `dosfstools` installed | `e2fsprogs`, `dosfstools` installed; **`xfsprogs` may need installing** |
| exFAT tools | `exfatprogs` (EPEL) | `exfatprogs` |
| XFS backup tools | `xfsdump` (`xfsdump`/`xfsrestore`) | `xfsdump` |
| `fstrim.timer` | Present; check if enabled | Enabled by default |
| Snapshots without LVM | Stratis (see [[LVM]]) | Btrfs / ZFS |
| Repairing `/` | Rescue mode from the install ISO, or `rd.break`/`emergency` (see [[GRUB]]) | Recovery mode in GRUB, or a live USB |

---

## 10. What You Will Run Into at Work

1. **A filesystem went read-only.** Apps fail with `Read-only file system`. ext4 does this on errors (`errors=remount-ro`); XFS shuts the filesystem down. Check `journalctl -k` for the cause (corruption? I/O errors from a failing disk or a storage-network blip?), plan downtime, unmount, repair, and fix the underlying problem.
2. **Cloud disk resizes:** enlarge the volume in the console, then `growpart` + `xfs_growfs`/`resize2fs` (or `pvresize` + `lvextend -r`). This is probably the most common filesystem task in cloud work.
3. **"We need to shrink this XFS volume"** (e.g. to free space for another LV): it means a backup/restore with downtime. This is why some teams pick ext4 for volumes whose size may change, or make LVs small and grow them as needed.
4. **Reserved blocks on huge ext4 data volumes:** `tune2fs -m 1` reclaims hundreds of GB without touching data.
5. **USB sticks and EFI partitions:** vfat can't store files > 4 GiB or Unix permissions; copying a 6 GB ISO to a FAT32 stick fails with `File too large`. Use exFAT, or `dd`/a USB writer for ISOs. A corrupted EFI System Partition (after a power loss) is fixed with `fsck.vfat -a`.
6. **Containers:** container storage (`/var/lib/containers`, `/var/lib/docker`) uses overlayfs, which needs XFS with `ftype=1` (default) or ext4. Running out of space or inodes there takes down every container on the host.
7. **Backups must keep metadata:** use `xfsdump`, `tar --xattrs --acls --selinux`, or `rsync -aAXH`, otherwise SELinux labels and ACLs are lost on restore.

---

## 11. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| ext2/ext3 on old servers | ext4 (or XFS) | Journaling, extents, speed; ext3 can be converted to ext4 |
| `touch /forcefsck`, `shutdown -F` | `fsck.mode=force` kernel parameter | systemd ignores the old methods |
| Periodic forced fsck every N mounts | Off (`tune2fs -c 0 -i 0`, default for new filesystems); check on errors, monitor kernel logs | Journals make routine full checks unnecessary |
| `discard` mount option everywhere | Weekly `fstrim.timer` | Batched TRIM, less overhead |
| Btrfs on RHEL 7 | XFS + LVM / Stratis | Btrfs was removed in RHEL 8 |
| `mkfs.xfs` without labels, raw `/dev/sdX` in fstab | Labels/UUIDs + `/dev/mapper` paths | Stable identification (see [[Mounts]]) |
| `xfs_repair -L` as a first step | Mount/umount to replay the log, `xfs_repair -n`, then `xfs_repair`; `-L` last | Avoid losing recent metadata |
| `dump`/`restore` for ext4 | `tar`/`rsync -aAXH`, backup tools (Borg, restic, vendor tools), snapshots | Maintained, flexible tools |
| Huge single filesystems for everything | Separate LVs/filesystems for `/var`, `/var/log`, `/home`, data | A full log volume doesn't kill `/` |

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Formatting the wrong device.** Always `lsblk -f` first.
> 2. **Running `e2fsck` / `xfs_repair` on a mounted filesystem.**
> 3. **Mixing up the resize tools:** `xfs_growfs` takes the **mountpoint**, `resize2fs` the **device**.
> 4. **Growing the filesystem before the device** (nothing happens) or **shrinking the device before the filesystem** (data loss).
> 5. **Trying to shrink XFS.** Plan sizes or use ext4 where shrinking is likely.
> 6. **Using `xfs_repair -L` first**, instead of replaying the log by mounting.
> 7. **Using `pass` 1 or 2 for XFS** in fstab (use `0`), or forgetting `pass` for ext4 data volumes (use `2`).
> 8. **Labels that are too long** (XFS: 12 characters, vfat: 11, ext4: 16; `e2label` silently truncates with a warning) or lowercase vfat labels (kept, but `mkfs.fat` warns that some systems mishandle them).
> 9. **Assuming vfat keeps permissions:** use `uid=`, `gid=`, `umask=` at mount time (see [[Mounts]]).
> 10. **Forgetting to update fstab** after reformatting (new filesystem = **new UUID**).
> 11. **Removing `tune2fs -m` reserve on `/`.**
> 12. **Repairing a filesystem on a dying disk** before copying the data off.

---

## 13. Hands-On Certification Checklist

**Create**
- [ ] Create XFS, ext4, and vfat filesystems on loop devices or partitions with labels; check with `lsblk -f` and `blkid`
- [ ] Mount each persistently by `LABEL=` or `UUID=` (vfat with `uid=`/`gid=`), `mount -a`, reboot, verify (see [[Mounts]])
- [ ] Run `wipefs` on a device with an old signature, then `wipefs -a`, and re-check with `lsblk -f`

**Inspect & tune**
- [ ] `tune2fs -l` on ext4 and `xfs_info` on XFS: find block size, inode count/size, reserved block count, and XFS allocation groups (`agcount`)
- [ ] Change labels on all three types (`e2label`, `xfs_admin -L`, `fatlabel`); try `xfs_admin -L` while mounted and see whether your xfsprogs allows it
- [ ] Set `tune2fs -m 1` on the ext4 test volume and compare `df -h` before and after
- [ ] Change the UUID of an ext4 and an XFS filesystem; see the fstab entry break; fix it

**Check & repair**
- [ ] `e2fsck -n`, then `e2fsck -f` on an unmounted ext4 volume; read the exit code (`echo $?`)
- [ ] `xfs_repair -n` and `xfs_repair` on an unmounted XFS volume; try `xfs_repair` on a **mounted** one and read the refusal
- [ ] (Lab only!) Corrupt a test ext4 superblock (`sudo dd if=/dev/zero of=/dev/loop0 bs=1024 seek=1 count=1`), see the mount fail, and recover with `e2fsck -b 32768`
- [ ] Boot once with `fsck.mode=force` on an ext4 root (Ubuntu VM) and find the check in `journalctl -b -u systemd-fsck-root`

**Resize**
- [ ] Grow an XFS and an ext4 filesystem online after enlarging the LV (`lvextend` **without** `-r`, then `xfs_growfs`/`resize2fs`)
- [ ] Shrink ext4 offline: `umount` → `e2fsck -f` → `resize2fs DEV SIZE` → `lvreduce`; then do it again with `lvreduce -r`
- [ ] Try `xfs_growfs` with a smaller size and read the error; then "shrink" XFS with `xfsdump` → recreate → `xfsrestore`
- [ ] Enlarge a VM disk with a plain partition and grow it with `growpart` + `xfs_growfs`/`resize2fs`

**TRIM**
- [ ] `lsblk --discard`, `sudo fstrim -av`, and check/enable `fstrim.timer` on both distros

---

## 14. Self-Check Questions

> [!question]- 1. What does a filesystem journal protect against?
> Metadata inconsistency after a crash: the journal is replayed at mount time instead of scanning the whole filesystem. It doesn't guarantee that unsynced application data survives.

> [!question]- 2. What are the default filesystems on RHEL and Ubuntu?
> RHEL: XFS. Ubuntu: ext4. `/boot/efi` is vfat on both.

> [!question]- 3. Which can grow online, and which can shrink?
> Both XFS and ext4 grow online. ext4 shrinks offline only. XFS can't shrink at all. Btrfs grows and shrinks online.

> [!question]- 4. How do you create an XFS filesystem labeled `web` on `/dev/vdb1`, overwriting an old filesystem?
> `sudo mkfs.xfs -f -L web /dev/vdb1`.

> [!question]- 5. How do you change a label on ext4 vs. XFS?
> ext4: `e2label DEV name` or `tune2fs -L name DEV` (works mounted). XFS: `xfs_admin -L name DEV` (unmounted on old xfsprogs; mounted works on RHEL 9/10), or `xfs_io -c 'label -s name' MOUNTPOINT`.

> [!question]- 6. Why must you never run `e2fsck` or `xfs_repair` on a mounted filesystem?
> The kernel is changing the same metadata at the same time; the repair can corrupt the filesystem.

> [!question]- 7. `xfs_repair` complains about a dirty log. What do you do?
> Mount and unmount the filesystem to replay the log, then run `xfs_repair` again. Use `xfs_repair -L` only if it can't be mounted.

> [!question]- 8. How do you force an fsck of the root filesystem at the next boot on a systemd system?
> Add `fsck.mode=force` to the kernel command line for that boot.

> [!question]- 9. Which arguments do `xfs_growfs` and `resize2fs` take?
> `xfs_growfs` the mountpoint; `resize2fs` the device (optionally a size).

> [!question]- 10. In which order do you shrink an ext4 filesystem on an LV?
> Unmount, `e2fsck -f`, `resize2fs` to the smaller size, then `lvreduce` (or `lvreduce -r` for both), then mount.

> [!question]- 11. How do you make an XFS volume smaller?
> Back it up (`xfsdump` or `tar` with xattrs/ACLs/SELinux), recreate the LV smaller, `mkfs.xfs`, restore, update fstab for the new UUID.

> [!question]- 12. What are ext4 reserved blocks, and when do you reduce them?
> Space (5% by default) only root can use, so the system keeps working on a full disk. Reduce them (`tune2fs -m 1`) on large data volumes, not on `/`.

> [!question]- 13. Why does vfat refuse a 6 GB file?
> FAT32 has a 4 GiB maximum file size. Use exFAT or another filesystem.

> [!question]- 14. What does `fstrim` do, and how is it usually scheduled?
> It tells SSDs/thin storage which blocks are free. The weekly `fstrim.timer`.

---

## 15. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> Internals, Btrfs and ZFS basics, quotas, freezing, and data-integrity features.

### A1. Journaling modes and mount behavior
- ext4 `data=ordered` (default: data written before the metadata that points to it), `data=writeback` (faster, less safe), `data=journal` (everything journaled; slow, safest).
- `errors=remount-ro|continue|panic` (ext4 behavior on errors; Ubuntu's root uses `remount-ro`). XFS shuts down the filesystem on serious errors.
- `commit=SECONDS` (ext4 journal commit interval, default 5). `barrier`/`nobarrier`: barriers are always on for modern kernels; old advice to disable them is dangerous.
- External journal/log devices: `mkfs.ext4 -J device=…`, `mkfs.xfs -l logdev=…` (rare; fast-SSD log for slow data disks).

### A2. Quotas (Linux+)
- **XFS:** enable with mount options `uquota`/`gquota`/`pquota` (prjquota) in fstab (for `/`, via the kernel parameter `rootflags=uquota`), then `xfs_quota -x -c 'limit bsoft=1g bhard=1200m alice' /home` and `xfs_quota -x -c 'report -h' /home`. **Project quotas** limit a directory tree regardless of owner.
- **ext4:** `tune2fs -O quota DEV` (or mount options `usrquota,grpquota` with the `quota` package), then `quotaon`, `edquota -u alice`, `setquota`, `repquota -a`, `quota -u alice`.
- Users see `Disk quota exceeded` (EDQUOT) instead of `No space left on device`.

### A3. Btrfs essentials (Fedora/SUSE, and Ubuntu if chosen)
```bash
sudo mkfs.btrfs -L pool /dev/vdb /dev/vdc -d raid1 -m raid1    # two-device mirror
sudo btrfs subvolume create /mnt/pool/@home
sudo btrfs subvolume snapshot -r /mnt/pool/@home /mnt/pool/@home-2026-11-28
sudo btrfs filesystem usage /mnt/pool                           # real usage (df is approximate on Btrfs)
sudo btrfs scrub start /mnt/pool                                # verify checksums
mount -o compress=zstd,subvol=@home /dev/vdb /home
```
Btrfs "full" problems are usually **metadata** space (`btrfs balance` helps). RAID5/6 in Btrfs is still not recommended for production.

### A4. ZFS on Ubuntu (storage servers)
`sudo apt install zfsutils-linux` → `zpool create tank mirror /dev/vdb /dev/vdc` → `zfs create -o compression=zstd tank/data` → `zfs snapshot tank/data@before` → `zfs send | zfs receive` for replication. ZFS manages its own mounts (not fstab) and its own RAID. Common on NAS/backup servers (TrueNAS, Proxmox).

### A5. Freezing, reflinks, and integrity features
- **Freeze** a filesystem for a consistent storage-level snapshot: `fsfreeze -f MOUNTPOINT` … `fsfreeze -u MOUNTPOINT` (`xfs_freeze` is the same). Cloud/backup agents do this for you; a frozen filesystem blocks all writes, so always unfreeze.
- **Reflinks** (XFS, Btrfs): `cp --reflink=always big.img copy.img` creates an instant copy that shares blocks until changed (CoW at file level). Coreutils 9+ uses `--reflink=auto` by default. `df` won't show the shared space twice.
- **Online scrub:** `xfs_scrub MOUNTPOINT` (newer XFS: checks metadata while mounted; `xfs_scrub_all.timer`). ext4: `e2scrub` (checks an LVM snapshot of a mounted ext4 volume).
- **Integrity:** `fs-verity` (read-only files with verified hashes), `dm-integrity`/`dm-verity` (block level), and Btrfs/ZFS checksums detect silent corruption ("bit rot"); XFS and ext4 checksum their **metadata** (on by default), not your data.

### A6. Converting and migrating
- ext3 → ext4 in place: `tune2fs -O extents,uninit_bg,dir_index DEV` then `e2fsck -fD DEV` (old files keep the old block layout).
- ext4 → XFS (or the reverse): there's no in-place conversion. Create the new filesystem and copy: `rsync -aAXHv --numeric-ids /old/ /new/`, then switch fstab and run `restorecon -R` on RHEL.
- Moving data with minimal downtime: `rsync` while running, then a final `rsync` with the service stopped, then switch mounts. Or use `pvmove` to change disks under the filesystem without touching it (see [[LVM]]).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| What's there | `lsblk -f` · `blkid DEV` · `df -hT` · `findmnt -t xfs,ext4,vfat` |
| Remove old signatures | `sudo wipefs DEV` (list) · `sudo wipefs -a DEV` (erase) |
| Create XFS | `sudo mkfs.xfs [-f] -L label DEV` (label ≤ 12) |
| Create ext4 | `sudo mkfs.ext4 -L label DEV` (label ≤ 16; `-m 1`, `-i 4096` options) |
| Create vfat / exFAT | `sudo mkfs.vfat -F 32 -n LABEL DEV` · `sudo mkfs.exfat -n LABEL DEV` |
| Details | ext4 `sudo tune2fs -l DEV` · XFS `xfs_info MOUNTPOINT` |
| Labels | ext4 `e2label DEV name` · XFS `xfs_admin -L name DEV` · vfat `fatlabel DEV NAME` |
| New UUID | ext4 `tune2fs -U random DEV` · XFS `xfs_admin -U generate DEV` → update fstab |
| Reserved blocks | `sudo tune2fs -m 1 DEV` (data volumes only) |
| Check only | `sudo e2fsck -n DEV` · `sudo xfs_repair -n DEV` |
| Repair ext4 | `umount` → `sudo e2fsck -f DEV` (`-y` all yes, `-p` safe auto) |
| Bad superblock | `sudo mke2fs -n DEV` (list backups, no format) → `sudo e2fsck -b 32768 DEV` |
| Repair XFS | `umount` → `xfs_repair DEV` · dirty log: mount+umount first · last resort `-L` |
| Repair vfat | `sudo fsck.vfat -a DEV` |
| Force root check | kernel parameter `fsck.mode=force` |
| Grow | XFS `sudo xfs_growfs MOUNTPOINT` · ext4 `sudo resize2fs DEVICE` · LVM `lvextend -r` |
| Grow partition | `sudo growpart DISK N` then grow the filesystem |
| Shrink ext4 | `umount` → `e2fsck -f` → `resize2fs DEV SIZE` → shrink device (or `lvreduce -r`) |
| "Shrink" XFS | `xfsdump` → recreate smaller → `mkfs.xfs` → `xfsrestore` → fix fstab |
| TRIM | `sudo fstrim -av` · `systemctl enable --now fstrim.timer` · `lsblk --discard` |
| Loop devices (lab) | `sudo losetup -fP --show FILE.img` · `losetup -l` · `sudo losetup -d /dev/loopN` |

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Inodes]], [[Mounts]], [[LVM]], [[Adding Disks]], [[Swap Space|Swap]]
- **Related Spine Notes:** [[Available Memory / Disk]], [[12 - Booting Linux]]
