---
title: "Inodes (Links & Deleted Files)"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Inodes (File Metadata, Hard & Symbolic Links, Inode Exhaustion, Deleted-but-Open Files)"
  - "Inodes 2"
tags: [devops, linux, rhcsa, linux-plus, storage, filesystems, inodes, links, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Inodes (File Metadata, Hard & Symbolic Links, Inode Exhaustion, Deleted-but-Open Files)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + LPIC-1)
> An **inode** is the filesystem's record for one file: who owns it, its permissions, its size, its timestamps, and where its data lives on disk. It does **not** contain the file name or the data itself. Understanding inodes explains three things every administrator meets: how **hard links and symbolic links** really work, why a disk can report **"No space left on device" while `df -h` shows free space**, and why deleting a huge log **does not free the space**.
>
> **Novice reading path:** sections 0-5 cover the exams. Sections 6-7 are the production problems. Internals and tuning are in the **Advanced** section.

> [!abstract] What you will be able to do after this note
> - Explain what an inode stores, and what it does not (the name)
> - Read inode numbers and link counts with `ls -i`, `stat` and `find -inum`
> - Create hard links and symbolic links and predict what happens when the original is deleted
> - Diagnose **inode exhaustion** with `df -i` and find the directory that caused it
> - Find files that are deleted but still held open (`lsof +L1`) and reclaim their space
> - Choose an inode ratio when creating ext4, and explain why XFS rarely runs out

> [!tip] Certification mapping
> | Exam | Where this note applies |
> | :--- | :--- |
> | **RHCSA (EX200)** | Create hard and soft links; list and identify file attributes; diagnose and correct problems with file systems and disk space |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **2.1** Files and directories; **5.2** Hardware, storage and OS issues. Topics: System Management (storage): `df`, `du`, inodes, hard vs symbolic links, `ln`, `stat`, `lsof`; troubleshoot "disk full" with free blocks versus free inodes |
> | **LPIC-1 (v5.0)** | **104.2** Maintain the integrity of filesystems; **104.6** Create and change hard and symbolic links. Topics: `df -i`, `du`, `dumpe2fs`, `tune2fs`, `debugfs`; hard and symbolic links |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems; Essential Commands: Troubleshoot diskspace issues |

> [!warning] Exam tip
> "The disk is full but `df -h` shows space" is **inodes**: run `df -i`. And "I deleted the file but the space is not back" is a **process still holding it open**: run `lsof +L1`. Both are classic scenario questions.

---

## 0. Practice Area (5 minutes)

You need a root shell and a throwaway filesystem you can fill completely. Never test inode exhaustion on a real server. A small **loopback image** is perfect and works on RHEL and Ubuntu:

```bash
mkdir -p ~/lab-inodes && cd ~/lab-inodes
truncate -s 16M small.img                    # a 16 MiB "disk" stored in a normal file
mkfs.ext4 -q -F -N 1200 small.img            # -N 1200: only 1200 inodes (tiny on purpose)
mkdir -p sm && sudo mount -o loop small.img sm
df -h sm; df -i sm                           # space and inodes, side by side
```

When you finish: `sudo umount sm`. If `mount -o loop` is not allowed on your system, use a VM; the commands are identical.

---

## 1. What Is an Inode?

> [!model] Mental model: a filesystem has two budgets: space and inodes
> Every file needs one inode as well as data blocks. ext4 creates a **fixed** number of inodes at `mkfs` time, so millions of tiny files (sessions, cache, mail) can use them all up while gigabytes are still free: `df -h` looks fine, `df -i` shows 100%, and writes fail with "No space left on device". XFS allocates inodes as needed, so it rarely runs out.

Every file and directory is two things on disk:

1. **Data blocks** (the content).
2. **An inode** (a small fixed-size record, usually 256 bytes on ext4) that describes the file.

An inode stores:

| Stored in the inode | NOT stored in the inode |
| :--- | :--- |
| Type (file, directory, symlink, device…) | **The file name** |
| Permissions (mode), owner (UID), group (GID) | The data itself (only pointers to it) |
| Size, and the location of the data blocks (extents) | |
| Timestamps: access, modify, inode-change (and creation on newer filesystems) | |
| **Link count** (how many names point to this inode) | |

The **name** lives in the **directory**. A directory is simply a table of `name → inode number`. This one design decision explains hard links, renames, and deletion:

```text
directory /home/alice:       name        inode
                            report.txt  12   ─┐
                            backup.txt  12   ─┴─> inode 12 ──> data blocks   (link count = 2)
```

- **`mv` inside one filesystem** only edits directory entries; the inode and data do not move, so renaming a 50 GB file is instant.
- **`rm`** removes a name and decrements the link count. The inode and data are freed only when the count reaches **0 and no process has the file open**.
- Inode numbers are **unique per filesystem**, not globally. Inode `12` on `/` and inode `12` on `/data` are different files.

---

## 2. Looking at Inodes

```bash
ls -i file                    # inode number next to the name
ls -li                        # long listing; the 3rd column is the link count
stat file                     # everything in the inode
df -i                         # inode usage per filesystem  (IUse% is the one to watch)
find / -xdev -inum 12         # every name that points to inode 12 (on this filesystem only)
```

Output from my test, on the lab image (ext4):

```text
orig inode=12 links=2 type=regular file
hard inode=12 links=2 type=regular file       <- same inode as orig
soft inode=13 links=1 type=symbolic link      <- its own inode
```

`stat` custom format: `stat -c '%n inode=%i links=%h type=%F' file`. `stat -f /mount` shows filesystem-level numbers (free inodes, block size).

`df -i` columns: **Inodes** (total), **IUsed**, **IFree**, **IUse%**. On a fresh lab image I got `1200 total, 11 used`.

---

## 3. Hard Links vs Symbolic (Soft) Links

```bash
echo data > orig
ln orig hard            # hard link: a second NAME for the same inode
ln -s orig soft         # symbolic link: a tiny file whose content is the PATH "orig"
```

| | Hard link | Symbolic (soft) link |
| :--- | :--- | :--- |
| What it is | Another directory entry pointing to the **same inode** | A separate file (own inode) containing a path |
| Inode number | **Same** as the original | Different |
| Original deleted | Data survives (link count drops 2 → 1) | Link **dangles** (`No such file or directory`) |
| Across filesystems | **No** | Yes |
| To a directory | **No** | Yes |
| Relative path pitfalls | None | Relative target is resolved from the link's own directory |
| Shows in `ls -l` | Looks like a normal file, link count > 1 | `l` type, `->` arrow |

I tested the limits on ext4:

```text
ln /etc/hostname ./x   -> ln: failed to create hard link: Invalid cross-device link
ln . dirlink           -> ln: .: hard link not allowed for directory
rm orig; cat hard      -> data              (hard link still works, link count now 1)
rm orig; cat soft      -> No such file or directory   (dangling symlink)
```

> [!tip] Why directories show a link count of 2 or more
> A directory's own name, its `.` entry, and each subdirectory's `..` entry are all hard links to it. An empty directory has count `2`; each subdirectory adds 1. This is the only place the system uses hard links on directories.

Practical uses: a **hard link** gives two paths to one file without copying (backup tools such as `rsync --link-dest` use it for space-saving snapshots). A **symlink** is the everyday tool for version switching (`/opt/app -> /opt/app-2.4`) and for pointing to files on other filesystems. Check where a symlink goes with `readlink -f link`; find dangling ones with `find /path -xtype l`.

---

## 4. Time Stamps in the Inode

```bash
stat file                 # Access / Modify / Change (/ Birth on newer systems)
```

| Time | Changes when | Shown by |
| :--- | :--- | :--- |
| **mtime** (Modify) | The **content** changes | `ls -l` (default) |
| **ctime** (Change) | The **inode** changes: permissions, owner, link count, rename, or content | `ls -lc` |
| **atime** (Access) | The file is read (heavily reduced by mount options `relatime` / `noatime`) | `ls -lu` |

**ctime is not creation time.** It cannot be set by `touch`, which makes it useful in forensics. Mount options that control atime are in [[Mounts]].

---

## 5. Inodes per Filesystem Type

| Filesystem | Inode allocation | Can you run out? |
| :--- | :--- | :--- |
| **ext4** (Ubuntu default) | **Fixed at `mkfs` time** (one inode per N bytes, default 16 KiB) | **Yes**, a real risk with millions of small files |
| **XFS** (RHEL default) | **Dynamic**: allocated as needed, limited by `imaxpct` (default 25% of space below 1 TiB, 5% up to 50 TiB, 1% above) | Very rarely |
| **Btrfs** | Dynamic, no fixed table | No fixed limit |
| tmpfs | Limited by `nr_inodes` mount option (default is half the number of RAM pages) | Possible |

On ext4 I confirmed the default ratio: a 1 GiB filesystem gets **65,536 inodes** (one per 16 KiB). View yours with `sudo tune2fs -l /dev/sdb1 | grep -i inode`; the numbers to read are `Inode count`, `Free inodes`, and `Inode size`.

You choose the ratio at creation only:

```bash
sudo mkfs.ext4 -N 2000000 /dev/vdb1            # ask for a specific number of inodes
sudo mkfs.ext4 -i 4096 /dev/vdb1               # one inode per 4 KiB (more inodes, bigger table)
sudo mkfs.ext4 -T news /dev/vdb1               # use a profile from /etc/mke2fs.conf (news = many small files)
sudo mke2fs -t ext4 -n /dev/vdb1               # -n: DRY RUN, prints what it would create
```

**You cannot add inodes to an existing ext4 filesystem.** `resize2fs` grows the inode count in proportion when the filesystem grows, but the fix for a full inode table is normally to delete files or recreate the filesystem. More inodes also cost disk space for the inode table, which is why the default is conservative.

---

## 6. Inode Exhaustion: "No Space Left on Device" With Free Space

### Reproduce it (lab image from section 0)

```bash
cd sm
for i in $(seq 1 1300); do : > f$i || break; done     # create empty files until it fails
```

My run stopped at file **1190** with:

```text
bash: f1190: No space left on device
```

and the numbers told the whole story:

```text
$ df -h sm                          $ df -i sm
Size  Used Avail Use%               Inodes IUsed IFree IUse%
 12M   44K  11M    1%                1200  1200     0  100%
```

**99% of the space was free and nothing could be created.** Every file needs an inode, even an empty one.

### Diagnose in 3 steps

```bash
df -h /var            # 1. is it space?       Use% high -> normal full disk
df -i /var            # 2. is it inodes?      IUse% 100% -> inode exhaustion
sudo find /var -xdev -type f -printf '%h\n' | sort | uniq -c | sort -nr | head
                      # 3. which directory holds the most files?
```

Step 3 prints a count per directory; the top line is almost always your culprit. (`-xdev` keeps `find` on one filesystem, `%h` prints each file's directory.)

### Typical culprits at work

- **PHP session files** (`/var/lib/php/sessions`) or application cache directories that are never cleaned
- **Mail queues** (`/var/spool/postfix/maildrop`, `/var/spool/clientmqueue`) after a spam wave or a broken relay
- **Millions of tiny temp or report files** in `/tmp`, `/var/tmp`, or an app's `tmp` directory
- Container layers and build caches under `/var/lib/containers` or `/var/lib/docker` (see [[Podman]])
- Package or monitoring agents that write one file per metric

### Fix and prevent

```bash
# Deleting millions of files: 'rm -rf dir/*' can fail with "Argument list too long".
sudo find /var/lib/php/sessions -type f -mtime +2 -delete     # delete only old ones, no giant argument list
```

- **Fix the cause** (the cron cleanup that stopped, the app that leaks files), not just the symptom.
- Add a **monitoring alert on `IUse%`**, exactly like disk space. Most monitoring agents expose `df -i` data.
- For new filesystems that will hold millions of small files, create them with more inodes (`-N`, `-i`, `-T news`), or use **XFS**.

---

## 7. Deleted but Still Open: Space Not Freed

When a process still has a file open, `rm` removes only the **name**. The inode stays alive and **keeps its disk space** until the process closes it. This is the classic result of `rm /var/log/app.log` on a busy server.

I reproduced it on the lab image:

```bash
dd if=/dev/zero of=sm/big bs=1M count=8       # 8 MiB file
exec 7< sm/big                                # simulate a process holding it open
rm sm/big
df -h sm                                      # Used is STILL 8.1M
lsof +L1 sm                                   # lists files with link count < 1 ("deleted")
ls -l /proc/$$/fd/7                           # -> /…/big (deleted)
```

```text
bash  639  root  7r  REG  7,2  8388608  0  14  /…/lab/sm/big (deleted)
```

### How to reclaim the space

| Method | Command | When |
| :--- | :--- | :--- |
| **Restart or reload the service** | `sudo systemctl restart appname` (or a reload that reopens logs) | Preferred and safest |
| **Truncate through `/proc`** | `: > /proc/PID/fd/N` (PID and N from `lsof`) | Cannot restart now. I tested it: used space dropped from 8.1M to 48K at once |
| Close the descriptor | Stop the process | After that the space returns automatically |

**Prevention:** to empty a log that is in use, **truncate** it (`: > file` or `truncate -s 0 file`) instead of `rm`. Better still, use logrotate with `copytruncate` or a `postrotate` reload; see [[Log Rotation|Log Rotation (logrotate)]].

A related symptom: **`df` and `du` disagree.** `du` adds up the names it can see; `df` asks the filesystem. A large gap is almost always deleted-but-open files (or a mount hiding data underneath; see [[Mounts]]).

---

## RHEL vs Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default filesystem | **XFS** (dynamic inodes) | **ext4** (fixed inodes) |
| Inode info for the FS | `xfs_info /mount` (`imaxpct`) | `tune2fs -l /dev/DEV` |
| Dry run for mkfs | `mkfs.xfs -N` (dry run) | `mke2fs -n` |
| Where inode exhaustion shows up | Rare | Common on `/var`, `/tmp`, mail and cache directories |
| `df -i` available | Yes (coreutils) | Yes |
| `lsof` preinstalled | Often not minimal: `dnf install lsof` | Often not minimal: `apt install lsof` |

---

## What You Will Stumble Upon at Work

1. **"No space left on device" but `df -h` looks fine.** Check `df -i` first.
2. **Deleted a 20 GB log, nothing was freed.** A process still holds it: `lsof +L1`, then restart or truncate via `/proc`.
3. **`rm -rf /var/spool/*/*` says "Argument list too long".** Use `find … -delete`.
4. **`ls` on a directory with millions of files hangs.** It sorts everything; use `ls -f` (unsorted) or `find`.
5. **`du` and `df` disagree.** Open deleted files, or a mount shadowing a directory.
6. **A backup "restores" hard links as separate copies** and the destination fills up. Use tools that preserve hard links (`rsync -H`, `tar` does by default).
7. **Two paths, same file.** Editing one changes the other; some editors replace the file (new inode) and silently break the link.
8. **A symlink works from one directory and not another.** The target was relative; use absolute targets or `ln -sr`.
9. **`ln` between `/` and `/data` fails** with "Invalid cross-device link": different filesystems, use `ln -s`.
10. **Inode-heavy filesystems from containers.** Overlay layers and build caches can eat inodes long before space.
11. **Cloned XFS disks refuse to mount** (duplicate UUID): `mount -o nouuid`; see [[Filesystems]].
12. **A cron `find /tmp -delete` job never ran** and `/tmp` filled with session files.

---

## Legacy vs Modern

| Legacy habit | Modern replacement |
| :--- | :--- |
| `rm bigfile` on a live log | Truncate (`: > file`), or logrotate with a reload |
| `rm -rf dir/*` for huge directories | `find dir -type f -delete` |
| `ls -l` to find "who owns inode X" | `find -xdev -inum X` and `stat` |
| Fixed-size ext3/ext4 with default inode ratio for mail/cache | XFS, or ext4 created with `-T news` / `-N` |
| Watching only `df -h` | Alert on both `df -h` and `df -i` |
| Guessing with `du -sh *` | `find … -printf '%h\n' \| sort \| uniq -c` for **count** hotspots |

---

> [!failure] Common beginner mistakes
> - Checking only `df -h` and concluding the disk "must be fine"
> - Deleting a log file instead of truncating it while a service writes to it
> - Trying to hard-link directories or across filesystems
> - Assuming a symlink is a copy (it breaks when the target moves)
> - Using `find /` without `-xdev` and crawling network and virtual filesystems
> - Trying to add inodes to a live ext4 filesystem
> - Confusing ctime (inode change) with creation time

---

## Hands-On Certification Checklist
- [ ] Create `orig`, a hard link and a symlink; show with `ls -li` and `stat` which share an inode
- [ ] Delete `orig` and show what survives and what dangles; explain why
- [ ] Try to hard-link across filesystems and to a directory; read the errors
- [ ] Build the 1200-inode lab image, exhaust the inodes, and prove it with `df -h` and `df -i`
- [ ] Find the directory that holds the most files with `find … -printf '%h\n' | sort | uniq -c | sort -nr`
- [ ] Hold a deleted file open, find it with `lsof +L1`, and reclaim the space two ways
- [ ] Use `tune2fs -l` to read the inode count and size of an ext4 filesystem, and `xfs_info` for XFS
- [ ] Find dangling symlinks with `find . -xtype l`

---

## Self-Check Questions

> [!question]- What does an inode store, and what does it not?
> It stores type, permissions, owner, size, timestamps, link count and the location of the data. It does **not** store the file name (the directory does) and not the data itself.

> [!question]- Why does `df -h` show free space but you cannot create a file?
> The filesystem ran out of **inodes**. Confirm with `df -i` (IUse% 100%).

> [!question]- What happens to a hard link and a symlink when the original is deleted?
> The hard link keeps working (link count drops by one; data stays until the last name is gone). The symlink dangles because it only stored the path.

> [!question]- Why can't you hard-link across filesystems?
> Inode numbers are only unique inside one filesystem, and a hard link is just a directory entry pointing at an inode number.

> [!question]- You deleted a huge log but `df` shows no change. What do you do?
> A process still has it open. `lsof +L1` (or `ls -l /proc/PID/fd`) finds it; restart the service, or truncate it with `: > /proc/PID/fd/N`.

> [!question]- Which is more likely to run out of inodes, XFS or ext4, and why?
> ext4: the inode table is fixed at `mkfs` time. XFS allocates inodes dynamically (bounded by `imaxpct`).

> [!question]- How do you find which directory is eating your inodes?
> `find /var -xdev -type f -printf '%h\n' | sort | uniq -c | sort -nr | head`

> [!question]- What does `ctime` mean?
> The time the **inode** last changed (permissions, owner, link count, rename, content). It is not creation time and cannot be set by `touch`.

---

## Advanced

### A1. Reading an inode directly with `debugfs` (ext4)
```bash
sudo debugfs -R "stat <12>" /dev/vdb1      # inode 12, read-only by default
sudo debugfs -R "ls -l /" /dev/vdb1         # directory entries with inode numbers
```
Example from my lab image for the root inode: `Inode: 2   Type: directory    Mode:  0755`. Inode **2** is always the root directory of an ext4 filesystem; inode **11** is `lost+found`. Use `debugfs` read-only; writing with `-w` on a mounted filesystem corrupts it.

### A2. ext4 layout and inode features
- **Inode size 256 bytes** (default) leaves room for nanosecond timestamps (the year-2038 fix), extended attributes (SELinux labels live here), and tiny files stored **inline**.
- **Extents** replace the old block lists and keep large files compact.
- **`dir_index` (htree)** makes lookups in huge directories fast; very large directories remain slow to list and to `rm`.
- Inode tables are initialised lazily at first mount (`lazy_itable_init`), which is why a new big filesystem keeps writing in the background.
- `tune2fs -l` shows `Inode size`, `Inodes per group` and the features list.

### A3. XFS inode behaviour
XFS splits the disk into **allocation groups**; inodes are created in chunks inside them as files are made. `imaxpct` caps the percentage of space usable for inodes (`xfs_info` shows it; on filesystems larger than about 1 TiB the default is lower). Run `xfs_growfs -m 30 /mount` to raise it. `inode64` (default on modern kernels) lets inodes live anywhere on large filesystems. `df -i` on XFS therefore reports "total" that is an estimate that grows with use.

### A4. Deleting millions of files fast
```bash
sudo find /var/spool/junk -type f -delete                     # simple and safe
mkdir /tmp/empty && sudo rsync -a --delete /tmp/empty/ /var/spool/junk/   # classic trick for huge directories
```
Delete **inside** the directory (not `rm -rf dir` first) so you can stop and resume. On ext4 the directory itself never shrinks afterwards; recreate it if it stays slow.

### A5. Hard-link-aware tools and snapshots
`rsync -aH` and `cp -al` preserve or create hard links; `rsync --link-dest=PREV` builds dated snapshots where unchanged files are hard links to the previous snapshot (each snapshot looks complete but costs almost no extra space). `find -links +1 -type f` lists files with more than one name; `hardlink` / `jdupes` can deduplicate.

### A6. Inode reuse and security
An inode number can be **reused** after the file is deleted, so never use inode numbers as long-term identifiers. Sticky and hard-link protections (`fs.protected_hardlinks`, `fs.protected_symlinks`, both `1` on modern distributions) stop unprivileged users from linking to files they do not own, which closes a class of `/tmp` race attacks.

---

## Quick Cheat Sheet

```bash
ls -i file ; ls -li ; stat file ; stat -f /mount     # inode info
df -i                                                # inode usage (IUse%)
find /mnt -xdev -inum N                              # all names of inode N
ln orig hard ; ln -s target soft ; readlink -f soft  # links
find . -xtype l                                      # dangling symlinks
find /var -xdev -type f -printf '%h\n' | sort | uniq -c | sort -nr | head   # file-count hotspots
sudo lsof +L1                                        # deleted-but-open files
: > /proc/PID/fd/N                                   # reclaim space from one
sudo tune2fs -l /dev/DEV | grep -i inode             # ext4 inode numbers
mkfs.ext4 -N 2000000 | -i 4096 | -T news             # set inodes at mkfs time
```

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Filesystems]], [[Mounts]], [[LVM]], [[Adding Disks]], [[Swap Space|Swap]]
- **Related Spine Notes:** [[Analyzing Disk Performance]], [[Log Rotation|Log Rotation (logrotate)]], [[Podman]], [[Reading & Filtering Logs]]
