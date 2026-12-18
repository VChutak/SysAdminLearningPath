---
title: "Inodes"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: medium
aliases:
  - "Inodes (stat, df -i, Directory Entries & Inode Exhaustion Forensics)"
tags: [devops, linux, rhcsa, linux-plus, inodes, filesystems, ext4, xfs, stat, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Inodes (`stat`, `df -i`, Directory Entries & Inode Exhaustion Forensics)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> Every file, directory, symlink, socket, FIFO, and device node on a Linux filesystem (ext4, XFS, Btrfs…) is described by an **inode** ("index node"): a numbered record holding the file's **metadata** (type, permissions, owner, size, timestamps, where the data lives). The one thing an inode does **not** hold is the **filename**. Names live in **directories**, which map names to inode numbers. That single idea explains hard links, why deleting an open file doesn't free space, why `mv` within a filesystem is instant, and the classic outage where `df -h` shows **plenty of free space** but every write fails with **`No space left on device`** because the filesystem has **run out of inodes**.

> [!abstract] What you will be able to do after this note
> - Explain inodes, directory entries, and link counts, and how they relate to hard and soft links
> - Read **`stat`** output: inode number, links, mode, owner, and the **atime / mtime / ctime / birth** timestamps
> - Diagnose **inode exhaustion** with `df -i`, find the directory responsible, and fix it
> - Understand ext4's **fixed** inode count vs. XFS's **dynamic** allocation, and choose `mkfs` options accordingly
> - Delete files with unprintable names by inode number; use inode **flags** (`chattr +i`, `lsattr`)
> - Find **deleted-but-open** files that still use space

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective, but underpins *create hard and soft links*, *diagnose and correct file permission problems*, file system troubleshooting, and `find` usage |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **2.1** Files and directories; **5.2** Hardware, storage and OS issues. Topics: System Management / Troubleshooting: inode exhaustion, `df -i`, `stat`, file attributes (`chattr`/`lsattr`), storage troubleshooting |
> | **LPIC-1 (v5.0)** | **104.2** Maintain the integrity of filesystems; **104.6** Create and change hard and symbolic links. Topics: `df -i`, `du`, `tune2fs`, `xfs_info`; hard and symbolic links |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems; Essential Commands: Troubleshoot diskspace issues |

> [!warning] Exam tip
> If you get `No space left on device` but `df -h` shows free space, run **`df -i`** next. It's a favorite troubleshooting question in Linux+ style exams, and a very real incident at work.

---

## 0. Set Up a Practice Area

You'll create a tiny **ext4 image** with very few inodes, so you can safely run it out of inodes.
```bash
mkdir -p ~/lab-inodes && cd ~/lab-inodes
truncate -s 64M /var/tmp/tiny-ext4.img
mkfs.ext4 -F -N 1000 -L tiny /var/tmp/tiny-ext4.img      # only ~1000 inodes (-F: it's a file, not a disk)
sudo mkdir -p /mnt/tiny
sudo mount -o loop /var/tmp/tiny-ext4.img /mnt/tiny
sudo chown "$USER": /mnt/tiny
df -hi /mnt/tiny
```
Clean up afterwards: `sudo umount /mnt/tiny && rm /var/tmp/tiny-ext4.img`.

---

## 1. Anatomy of a Linux Inode vs. Directory Entry

> [!model] Mental model: the name lives in the directory, everything else lives in the inode
> An inode holds everything about a file **except its name**: owner, mode, size, timestamps, link count, and where the data is. The name is an entry in a directory that points at the inode number. That split explains hard links (two names, one inode), and why `ls -i` and `find -inum` can find a file whose name you cannot type.

In Linux, a **directory** is a special file containing a table of **name → inode number** entries (directory entries, "dentries"):

```
  DIRECTORY (`/etc/nginx`)                 INODE TABLE (Inode #419283)              DATA BLOCKS ON DISK
  ┌──────────────────────────┐            ┌─────────────────────────────┐          ┌─────────────────────┐
  │ "."          -> #419200  │            │ Mode: 0644 (-rw-r--r--)     │          │ worker_processes 4; │
  │ ".."         -> #128     │            │ UID: 0 (root) | GID: 0      │          │ events { ... }      │
  │ "nginx.conf" -> #419283  │───────────►│ Size: 2,418 bytes           │─────────►│ http { ... }        │
  └──────────────────────────┘            │ Link Count: 1               │          └─────────────────────┘
                                          │ Timestamps: atime/mtime/ctime│
                                          │ Extent / Block Pointers     │
                                          │ (NO FILENAME STORED HERE!)  │
                                          └─────────────────────────────┘
```

### What is stored inside an inode?
- **File type and permissions:** regular file, directory, symlink, block/char device, FIFO, socket, plus `rwx` and the SUID/SGID/sticky bits (see [[File Permissions]]).
- **Ownership:** numeric **UID** and **GID** (names are looked up in `/etc/passwd` / `/etc/group` only when displayed).
- **Size and block count:** the length in bytes, and how many blocks are allocated (`stat` counts these in 512-byte units). These can differ: **sparse files** are big but use few blocks.
- **Link count:** how many directory entries (names) point to this inode.
- **Timestamps** (next section).
- **Where the data is:** extents (ext4, XFS) or block pointers (older ext2/3). Tiny files and short symlinks can be stored **inside** the inode itself.
- **Flags and extended attributes (xattrs):** e.g. the immutable flag, SELinux labels (`security.selinux`), POSIX ACLs (`system.posix_acl_access`). Small xattrs sit in the inode; larger ones get their own block.

### What's **not** in the inode
- **The filename.** It's in the directory entry.
- **The path.** A file can have several names (hard links) in different directories, or none at all (deleted but still open).

### Consequences you'll see every day

| Action | What happens to inodes | Why it matters |
| :--- | :--- | :--- |
| `mv a b` (same filesystem) | Only the **directory entry** changes; same inode, no data copied | Instant, even for 50 GB files |
| `mv a /other-fs/b` | **New inode** on the other filesystem, data **copied**, old one deleted | Slow; permissions/owner may change (see [[Moving Files / Directories]]) |
| `cp a b` | New inode, data copied | `b` is independent |
| `ln a b` (hard link) | New **name** for the **same inode**; link count +1 | Same file under two names; only within one filesystem (see [[Soft Links / Hard Links]]) |
| `ln -s a b` (symlink) | New inode whose content is the **path** `a` | Can cross filesystems; breaks if `a` moves |
| `rm a` | Removes the name; link count −1 | Data is freed only when the **link count is 0 and no process has it open** |

---

## 2. Timestamps: atime, mtime, ctime, and birth

```bash
stat /etc/hostname
```
```text
  File: /etc/hostname
  Size: 12        	Blocks: 8          IO Block: 4096   regular file
Device: fd00h/64768d	Inode: 16797762    Links: 1
Access: (0644/-rw-r--r--)  Uid: (    0/    root)   Gid: (    0/    root)
Context: system_u:object_r:hostname_etc_t:s0
Access: 2026-11-28 06:10:02.123456789 +0200
Modify: 2026-10-02 14:31:55.000000000 +0300
Change: 2026-10-02 14:31:55.000000000 +0300
 Birth: 2026-10-02 14:31:55.000000000 +0300
```

| Timestamp | Updated when… | Shown by | Can a user set it? |
| :--- | :--- | :--- | :--- |
| **atime** (access) | The **content is read** | `ls -lu`, `stat` | Yes (`touch -a`) |
| **mtime** (modify) | The **content changes** | `ls -l` (default), `stat` | Yes (`touch -m`, `touch -d`) |
| **ctime** (change) | The **inode changes**: `chmod`, `chown`, link count, rename on most filesystems, **and** content changes | `ls -lc`, `stat` | **Not with `touch`**: it's always set to "now" |
| **birth** (creation, "btime") | The file is created | `stat` (on ext4/XFS with modern coreutils, e.g. RHEL 9/10, Ubuntu 22.04+) | No |

- **ctime is not "creation time"**. That's a very common misunderstanding.
- **atime and `relatime`:** updating atime on every read would mean a disk write for every read. The default mount option `relatime` updates atime only if it's older than mtime/ctime or older than 24 hours (see [[Mounts]] Section 4). So atime is **approximate**.
- **Forensics:** because `touch` can't set ctime, a file whose mtime is old but whose ctime is recent was probably modified and "backdated". It's a clue, not proof: root can change the system clock or edit the inode directly with debug tools.

```bash
touch -d '2020-01-01 00:00' report.txt     # set mtime (and atime) to the past
stat -c 'mtime=%y  ctime=%z' report.txt    # ctime is still "now"
```

---

## 3. Inspecting Inodes (`ls -i`, `stat`, `find -inum`)

```bash
ls -li /etc/nginx/nginx.conf              # inode number in column 1, link count after the permissions
ls -lid /etc /tmp                         # -d: the directory itself, not its contents
stat /etc/nginx/nginx.conf                # all metadata
stat -c '%i %h %U:%G %a %n' /etc/passwd   # custom format: inode, links, owner, octal mode, name
stat -f /                                 # -f: info about the FILESYSTEM (block size, inodes total/free)

# Find all names (hard links) for the same inode, on the same filesystem:
find / -xdev -inum 16797762 2>/dev/null
find / -xdev -samefile /etc/hostname 2>/dev/null   # same, by example file

# Files with more than one hard link:
find /usr/bin -xdev -type f -links +1 -ls
```

> [!note] Inode numbers are only unique per filesystem
> Two files on different filesystems can both be inode `128`. To check whether two paths are really the **same file**, compare the **device ID and inode number** together: `stat -c '%d:%i %n' path1 path2`. (Btrfs subvolumes each have their own inode numbering and device ID.)

### Directories and link counts
A new empty directory has a link count of **2**: its name in the parent, plus its own `.` entry. Each **subdirectory** adds 1 (the subdirectory's `..` points back). So `ls -ld /etc` showing `links: 140` means roughly 138 subdirectories. (Btrfs always shows `1` for directories; this is a convention, not a rule.)

---

## 4. Inode Exhaustion: "No space left on device" With Free Space

### 4.1 Recognize it
```bash
touch /var/www/newfile
# touch: cannot touch '/var/www/newfile': No space left on device

df -h /var        # 42% used → it's NOT the space
df -i /var        # 100% IUse → it's the INODES
```
```text
Filesystem      Inodes    IUsed  IFree IUse% Mounted on
/dev/nvme0n1p1 3276800  3276800      0  100% /var
```
```bash
df -i -x tmpfs -x devtmpfs -x squashfs     # all real filesystems
df -hi                                     # human-readable counts (K/M)
```

### 4.2 Find the directory responsible
Typical culprits: application session or cache files (PHP sessions, `/tmp` junk), mail queues (`/var/spool/postfix/maildrop`), old kernels' module trees, container layers (`/var/lib/containers`, `/var/lib/docker`), build artifacts, `node_modules`, or a script creating a file per event.
```bash
# Inode usage per directory (GNU du 8.22+), staying on this filesystem
sudo du --inodes -x /var 2>/dev/null | sort -n | tail -20

# Number of files per *immediate* parent directory (finds the single directory with millions of files)
sudo find /var -xdev -printf '%h\n' | sort | uniq -c | sort -nr | head -n 15
```
These can take a while on millions of files, but they're read-only, so they're safe to run.

### 4.3 Fix it
```bash
# Delete old files safely: preview first, then delete
sudo find /var/lib/php/sessions -xdev -type f -mmin +1440 -print | head
sudo find /var/lib/php/sessions -xdev -type f -mmin +1440 -delete
df -i /var
```
- **Don't use `rm *` in a directory with millions of files.** The shell expands `*` into a giant argument list (`Argument list too long`). Use `find … -delete`.
- **Fix the cause:** a cron/systemd timer that cleans up, `systemd-tmpfiles` rules (`/etc/tmpfiles.d/*.conf`), log rotation, application configuration (e.g. PHP's session garbage collection), or container cleanup (`podman system prune`).
- **ext4 that keeps running out:** you can't add inodes to an existing ext4 filesystem in place, except that **growing** it (`lvextend -r`, see [[LVM]]) adds inodes in proportion to the new space. Otherwise back up, reformat with more inodes (Section 5), and restore. Or use XFS.

### 4.4 Practice it on the tiny image (Section 0)
```bash
cd /mnt/tiny
for i in $(seq 1 1200); do touch "f$i" || break; done   # stops at ~990 with ENOSPC
df -h /mnt/tiny      # lots of space free
df -i /mnt/tiny      # 100% inodes
find /mnt/tiny -name 'f*' -delete && df -i /mnt/tiny
```

---

## 5. ext4 Static Inodes vs. XFS Dynamic Inodes

| Filesystem | How inodes are allocated | Operational consequence |
| :--- | :--- | :--- |
| **ext4** *(default on Ubuntu/Debian)* | A **fixed** inode table created at `mkfs.ext4` time: by default **1 inode per 16 KiB** of space (`inode_ratio` in `/etc/mke2fs.conf`), 256 bytes each | The count is fixed. Many tiny files can exhaust inodes while space remains. Choose at format time: `mkfs.ext4 -i 4096` (one inode per 4 KiB) or `-N 5000000` (exact count), or `-T small` / `-T news` (preset usage types) |
| **XFS** *(default on RHEL/Rocky/Alma)* | **Dynamic**: inodes are created on demand in free space, in chunks of 64, up to a limit (`imaxpct`: by default 25% of space for filesystems under 1 TB, lower for bigger ones) | Running out of inodes is **rare**, but not impossible: when `imaxpct` is reached, or when free space is too fragmented to fit a new inode chunk. `xfs_growfs -m 50 /mountpoint` raises the limit online |
| **Btrfs** | Dynamic, stored in its metadata trees | Usually no inode limit; "full" problems are about metadata space instead |
| **tmpfs** | Limited by `nr_inodes` (default: half the RAM pages) | Set `nr_inodes=` in mount options if needed |

```bash
sudo tune2fs -l /dev/vdb1 | grep -iE 'inode count|free inodes|inode size|inodes per group'   # ext4
xfs_info /mnt/labdata | grep -E 'isize|imaxpct'                                                  # XFS
df -i /                                       # XFS: Inodes total shown is the current maximum, and changes
```

> [!tip] When to plan for inodes
> Mail servers (one file per message), caches, build servers, package mirrors, and backup targets with millions of small files. On ext4 format with a lower `-i` ratio; or use XFS. Inodes take space: more inodes = less space for data.

---

## 6. Inode Flags: `chattr` and `lsattr`

Besides permissions, ext4 and XFS store **flags** in the inode that even **root** must remove before a change:
```bash
sudo chattr +i /etc/resolv.conf       # immutable: no write, delete, rename, or link, even by root
lsattr /etc/resolv.conf               # ----i---------e------- /etc/resolv.conf
sudo rm /etc/resolv.conf              # rm: cannot remove ... Operation not permitted
sudo chattr -i /etc/resolv.conf       # remove the flag

sudo chattr +a /var/log/app/audit.log # append-only: can only be added to (useful for logs)
lsattr -d /some/dir                   # flags of the directory itself
```
| Flag | Meaning |
| :--- | :--- |
| `i` | Immutable |
| `a` | Append-only |
| `e` | Uses extents (ext4, normal; ignore) |
| `A` | Don't update atime |
| `C` | No copy-on-write (Btrfs; for VM images and databases) |

> [!warning] "Operation not permitted" as root
> If root gets `Operation not permitted` on a file that has normal permissions, check `lsattr`. An immutable flag left by a previous admin (or by malware, to protect itself) is a classic surprise. Also check SELinux (`ls -Z`, `ausearch -m avc`) and read-only mounts.

---

## 7. Deleted-But-Open Files (Space That `du` Can't Find)

When a process has a file open and you `rm` it, the **name** disappears (so `du` and `ls` don't see it), but the **inode and data stay** until the process closes it. The classic case: deleting a huge log file that the service is still writing to. `df` stays full.
```bash
sudo lsof +L1                        # open files with link count 0 (deleted)
sudo lsof -nP +L1 | grep -i deleted
# COMMAND   PID USER  FD  TYPE DEVICE  SIZE/OFF NLINK   NODE NAME
# java     1234 app   7w  REG  253,0  9663676416  0 1048601 /var/log/app/app.log (deleted)
```
Fix it:
- **Best:** restart or reload the service (it reopens its log files): `sudo systemctl restart app`.
- **Without a restart:** empty the file through the process's file descriptor: `sudo truncate -s 0 /proc/1234/fd/7`.
- **Prevention:** to empty a log that's in use, **truncate** it instead of deleting it (`sudo truncate -s 0 app.log` or `: > app.log`), and use logrotate with `copytruncate` or a postrotate reload (see [[Logs Location]], [[Creating & Deleting Files / Dirs]]).

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Default root filesystem | **XFS** (dynamic inodes, 512-byte inodes) | **ext4** (fixed inodes, 256-byte inodes) |
| Inode details | `xfs_info MOUNTPOINT`; `xfs_db` (Advanced) | `tune2fs -l DEV`; `dumpe2fs -h DEV`; `debugfs` |
| Inode count fixed at format? | No (`imaxpct` limit) | **Yes** (`-i` / `-N` at `mkfs.ext4`) |
| `stat` shows Birth | Yes (RHEL 9/10) | Yes (22.04+) |
| `stat` shows `Context:` | Yes (SELinux label) | No (unless SELinux is enabled) |
| `chattr` / `lsattr` | `e2fsprogs` (works on XFS for `i`, `a`, `A`) | `e2fsprogs` |
| Typical inode-heavy places | `/var/lib/containers`, `/var/cache/dnf`, `/var/spool` | `/var/lib/docker`, `/var/lib/php/sessions`, `/var/cache/apt`, old `/usr/src/linux-headers-*` |

---

## 9. What You Will Run Into at Work

1. **"Disk full" with free space.** Always check both `df -h` **and** `df -i`. Monitoring (Prometheus node_exporter: `node_filesystem_files_free`; Zabbix; Nagios `check_disk -W`) should alert on inode usage too, not only space.
2. **Old kernel headers on Ubuntu.** `/usr/src/linux-headers-*` holds tens of thousands of files per kernel. Small `/` or `/boot` filesystems run out of inodes after many kernel updates: `sudo apt autoremove --purge`.
3. **Deleted logs still filling the disk** (Section 7). `du` and `df` disagree: think `lsof +L1`.
4. **Files with impossible names** (a newline, a leading dash, control characters from a buggy script):
   ```bash
   ls -lib                                   # -b shows non-printable characters as escapes
   rm -- -weird-name                         # '--' ends options
   rm ./-weird-name                          # or give a path
   find . -maxdepth 1 -inum 419283 -ls       # check FIRST
   find . -maxdepth 1 -inum 419283 -delete   # then delete by inode
   ```
5. **Huge directories stay slow after cleanup.** On ext4, a directory that once held millions of entries **doesn't shrink** after the files are deleted; `ls -ld` may show a directory size of many MB, and listing stays slow. Fix by recreating it: `mkdir dir.new`, move the remaining entries over (use `find dir -mindepth 1 -maxdepth 1 -exec mv -t dir.new {} +`, since `mv dir/* …` misses hidden files and can hit "Argument list too long"), check ownership/permissions/SELinux labels (`chown --reference`, `restorecon`), then swap the names. Offline alternative: `e2fsck -fD` (optimizes directories). XFS handles this better.
6. **Hard links vs. copies in backups.** Tools like `rsync -H`, `cp -a`, and snapshot-style backups (`rsync --link-dest`) use hard links to save space; `du` counts each inode **once** per run, which surprises people comparing sizes.
7. **Containers and overlayfs.** Inode numbers inside containers may differ from the host, and overlayfs can report odd numbers; tools that compare inode numbers across layers may misbehave.

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `ls -lt` thinking it shows creation time | `stat` (Birth) | `ls -l` shows **mtime**; ctime isn't creation |
| `rm -rf dir/*` on millions of files | `find dir -mindepth 1 -delete` | No giant argument list |
| `find … -exec rm {} \;` | `find … -delete` (or `-exec rm {} +`) | One process instead of millions |
| Only monitoring disk space | Monitoring **space and inodes** | Inode exhaustion is a real outage |
| ext4 defaults for small-file workloads | `mkfs.ext4 -i …` / `-T small`, or XFS | Plan inodes at format time |
| Deleting a busy log file | `truncate -s 0` or logrotate with reload/`copytruncate` | Space is actually freed |
| Custom cleanup cron scripts | `systemd-tmpfiles` rules (`/etc/tmpfiles.d`) | Standard, declarative cleanup by age |
| `noatime` everywhere "for performance" | `relatime` (default) | Already efficient |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Thinking ctime is creation time.** It's the last inode change; creation is "Birth".
> 2. **Checking only `df -h`** when writes fail with "No space left on device".
> 3. **Assuming the filename is part of the file.** It's in the directory; the file is the inode.
> 4. **Comparing inode numbers across different filesystems** to decide whether two paths are the same file.
> 5. **Expecting `rm` to free space immediately** while a process still has the file open.
> 6. **`rm *` in a directory with millions of entries** ("Argument list too long").
> 7. **Deleting by inode number without checking first** with `-ls`, and without `-maxdepth 1` / `-xdev` to stay in the right place.
> 8. **Forgetting `chattr -i`** when even root can't change a file, or forgetting you set `+i` yourself.
> 9. **Formatting a small-file server with default ext4 settings**, then running out of inodes at 30% space usage.
> 10. **Expecting `touch` to change ctime to a chosen time.** It always sets ctime to now.

---

## 12. Hands-On Certification Checklist

- [ ] `ls -li` and `stat` on a file; find the inode number, link count, octal mode, and all four timestamps
- [ ] `chmod` a file and confirm **ctime** changes while **mtime** doesn't; edit the content and confirm both change; `cat` it and check atime (remember `relatime`)
- [ ] `touch -d '2020-01-01'` a file and show that ctime is still "now"
- [ ] Create a hard link and a symlink; compare inode numbers and link counts with `ls -li`; delete the original and see which still works (see [[Soft Links / Hard Links]])
- [ ] `mv` a large file within a filesystem (inode stays the same) and to another filesystem (new inode); compare with `ls -i`
- [ ] Count subdirectories from a directory's link count; confirm with `find DIR -mindepth 1 -maxdepth 1 -type d | wc -l`
- [ ] `df -i` on both distros; compare ext4 (fixed total) vs. XFS (`xfs_info … imaxpct`) vs. tmpfs
- [ ] Run the tiny ext4 image out of inodes (Section 4.4); diagnose with `df -h` vs. `df -i`; find the directory with `du --inodes` and the `find -printf '%h'` one-liner; clean up with `find -delete`
- [ ] Format a test filesystem with `mkfs.ext4 -i 4096` and compare its inode count with a default format of the same size (`tune2fs -l`)
- [ ] Create a file named `-rf` and one with a newline in its name; remove both safely (`rm --`, `rm ./`, `find -inum`)
- [ ] `chattr +i` a file, try to delete it as root, inspect with `lsattr`, remove the flag
- [ ] Start `tail -f bigfile &` (or `sleep 600 > bigfile &` after writing data), `rm` the file, see `df` unchanged and the file in `lsof +L1`; free it by stopping the process

---

## 13. Self-Check Questions

> [!question]- 1. What is an inode, and what is the one important thing it does not contain?
> A numbered metadata record for a file (type, permissions, owner, size, timestamps, data location). It doesn't contain the filename; names are in directory entries.

> [!question]- 2. What is a directory, in inode terms?
> A special file that maps names to inode numbers.

> [!question]- 3. What's the difference between atime, mtime, ctime, and birth time?
> atime: last read. mtime: last content change. ctime: last inode (metadata) change, including content changes. Birth: creation time.

> [!question]- 4. Which timestamp does `ls -l` show, and which one can't be set with `touch`?
> `ls -l` shows mtime. ctime can't be set with `touch`; it's always set to the current time.

> [!question]- 5. Writes fail with "No space left on device", but `df -h` shows 40% used. What do you check and how?
> Inode exhaustion: `df -i`. Then find the directory with many files (`du --inodes -x`, or the `find -printf '%h'` one-liner) and clean up with `find -delete`.

> [!question]- 6. Why is inode exhaustion more common on ext4 than on XFS?
> ext4 creates a fixed number of inodes at format time. XFS allocates inodes dynamically, up to a percentage of the space.

> [!question]- 7. How do you create an ext4 filesystem with more inodes?
> `mkfs.ext4 -i 4096 DEV` (one inode per 4 KiB) or `mkfs.ext4 -N COUNT DEV`, or a usage type like `-T small`.

> [!question]- 8. Why is `mv` within one filesystem instant, but slow across filesystems?
> Within one filesystem only the directory entry changes (same inode). Across filesystems a new inode is created and the data copied.

> [!question]- 9. You deleted a 10 GB log but `df` still shows the space used. Why, and how do you fix it?
> A process still has it open; the inode isn't freed until it's closed. Find it with `lsof +L1`, then restart/reload the service (or truncate via `/proc/PID/fd/N`).

> [!question]- 10. How do you check that two paths are the same file?
> Compare device and inode number: `stat -c '%d:%i' path1 path2`, or `find -samefile`.

> [!question]- 11. How do you delete a file whose name has unprintable characters?
> Find its inode with `ls -li`, check with `find . -maxdepth 1 -inum N -ls`, then `find . -maxdepth 1 -inum N -delete`.

> [!question]- 12. Root gets "Operation not permitted" deleting a file. What do you check?
> `lsattr` for the immutable (`i`) or append-only (`a`) flag (remove with `chattr -i`); also SELinux and read-only mounts.

> [!question]- 13. Why does a new empty directory have a link count of 2?
> One link from its name in the parent directory, and one from its own `.` entry.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Looking inside inodes with debug tools, on-disk details, and kernel caching.

### A1. Looking inside inodes with debug tools
```bash
# ext4 (read-only by default; never write with debugfs on a mounted fs)
sudo debugfs -R 'stat <16797762>' /dev/vdb1       # raw inode: extents, flags, xattrs, crtime
sudo debugfs -R 'ncheck 16797762' /dev/vdb1       # inode number → path(s)
sudo dumpe2fs -h /dev/vdb1                        # superblock: inode count, size, per-group

# XFS (on an unmounted fs, or -r for read-only)
sudo xfs_db -r -c 'inode 16797762' -c 'print' /dev/vdc1
```
`debugfs` can also recover recently deleted files on ext4 in some cases (`lsdel` on old ext2/3; ext4 zeroes extents, so recovery is mostly done with tools like `extundelete` or `photorec`, which rarely fully succeed). The real answer is backups.

### A2. Inode size, inline data, and extents
- ext4 inodes are 256 bytes by default (`-I` at mkfs); XFS uses 512 bytes. Larger inodes hold more inline xattrs (SELinux labels, ACLs) and nanosecond/birth timestamps. 128-byte ext4 inodes (very old filesystems) have the **year 2038 problem** for timestamps. XFS created by xfsprogs 5.15+ (RHEL 10, Ubuntu 24.04) has `bigtime=1` (check `xfs_info`), which extends timestamps to the year 2486; older XFS filesystems can be converted offline with `xfs_admin -O bigtime=1`.
- **Inline data:** very small files (`-O inline_data` on ext4; XFS for short symlinks and small directories) live inside the inode with no data block.
- **Extents** describe contiguous runs of blocks (`filefrag -v FILE` shows them); fragmented files have many extents.

### A3. XFS inode numbers and `inode64`
XFS inode numbers encode the inode's location on disk, so they can be very large (64-bit). Very old 32-bit applications and some NFS clients had problems with that; the old `inode32` mount option limited inodes to the first 1 TB. `inode64` has been the default for years; you'll mostly see this in old documentation.

### A4. Kernel caches: dentries and inodes
The kernel caches directory entries (dcache) and inodes in RAM (shown in `slabtop`, `/proc/sys/fs/inode-nr`, and as part of "buff/cache"/"SReclaimable" in `free` and `/proc/meminfo`, see [[Available Memory / Disk]]). Huge directory trees can make these caches use many GB; it's reclaimable memory, not a leak. `vm.vfs_cache_pressure` tunes how eagerly it's reclaimed. `echo 2 > /proc/sys/vm/drop_caches` frees it (for testing only, never as a "fix").

### A5. Inodes on network and virtual filesystems
- **NFS:** clients see the server's inode numbers (file handles); a "Stale file handle" error means the inode the client cached no longer exists on the server (deleted, or the export was recreated).
- **procfs/sysfs:** inodes are created on the fly; their numbers don't mean anything stable.
- **overlayfs** (containers): `xino` options keep inode numbers unique across layers; without them, `ls -i` may show the same number for different files.

### A6. `statx`, timestamps precision, and copying metadata
- `stat` uses the `statx()` system call to get the birth time; tools that use plain `stat()` can't see it.
- Timestamps have nanosecond precision on ext4 (256-byte inodes) and XFS; FAT has 2-second mtime precision, which is why `rsync` to a USB stick sees "changed" files (use `--modify-window=1`).
- `cp -a`, `rsync -a`, and `tar --xattrs --acls --selinux` copy permissions, owners, mtime, and (with options) xattrs, **but never ctime or birth time**: those are always new on the copy.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Inode number | `ls -li FILE` · `ls -lid DIR` · `stat -c %i FILE` |
| All metadata | `stat FILE` · filesystem info: `stat -f /` |
| Timestamps | `ls -l` (mtime) · `ls -lu` (atime) · `ls -lc` (ctime) · `stat` (all + Birth) |
| Same file? | `stat -c '%d:%i %n' A B` · `find / -xdev -samefile FILE` |
| Find by inode | `find . -xdev -inum N -ls` → `-delete` |
| Inode usage | `df -i` · `df -hi -x tmpfs -x devtmpfs -x squashfs` |
| Who uses inodes | `sudo du --inodes -x /var \| sort -n \| tail` · `sudo find /var -xdev -printf '%h\n' \| sort \| uniq -c \| sort -nr \| head` |
| Clean up many files | `find DIR -xdev -type f -mtime +7 -delete` |
| ext4 inode info | `sudo tune2fs -l DEV \| grep -i inode` |
| XFS inode info | `xfs_info MOUNTPOINT` · raise limit `sudo xfs_growfs -m 50 MOUNTPOINT` |
| More ext4 inodes | `mkfs.ext4 -i 4096 DEV` · `-N COUNT` · `-T small` |
| Weird filenames | `ls -lib` · `rm -- -name` · `rm ./-name` · `find -inum N -delete` |
| Inode flags | `lsattr FILE` · `sudo chattr +i FILE` / `-i` · `+a` append-only |
| Deleted but open | `sudo lsof +L1` → restart service or `truncate -s 0 /proc/PID/fd/N` |
| Empty a busy log | `sudo truncate -s 0 FILE` |

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Filesystems]], [[Mounts]], [[LVM]], [[Adding Disks]], [[Swap Space|Swap]]
- **Related Spine Notes:** [[Soft Links / Hard Links]], [[Available Memory / Disk]], [[Creating & Deleting Files / Dirs]]
