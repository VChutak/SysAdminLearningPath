---
title: "Soft Links / Hard Links"
parent: "[[04 - Working with Files]]"
status: sub-node
difficulty: medium
aliases:
  - "Soft Links - Hard Links"
tags: [devops, linux, symlinks, hardlinks, ln, inodes, deployments, filesystems, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Soft Links / Hard Links (`ln`, Inodes & Zero-Downtime Atomic Swaps)

**Parent:** [[04 - Working with Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Symbolic links (**soft links**) are everywhere in modern Linux: `/bin -> usr/bin`, `/etc/localtime`, `/etc/nginx/sites-enabled/` on Ubuntu, `/etc/alternatives/`, shared library versions (`libfoo.so -> libfoo.so.1`), systemd's "enabled" services, and zero-downtime application deployments (`/srv/app/current -> releases/v2.4.1`). **Hard links** are less visible but power space-saving backups and explain how files actually work on disk. Understanding that a **hard link is another name for the same inode** while a **soft link is a small file containing a path** prevents broken links, `Invalid cross-device link` errors, and the classic "deleted the whole release through a symlink" accident.

> [!abstract] What you will be able to do after this note
> - Explain **inodes**, and why a file can have several names
> - Create **hard links** and **symbolic links** with `ln` / `ln -s` (an RHCSA objective)
> - Tell them apart in `ls -l` / `ls -li`, and inspect them with `readlink`, `realpath`, `stat`
> - Choose **relative vs. absolute** symlinks, and avoid the classic "wrong relative path" mistake
> - Update a directory symlink safely (`ln -sfn`, or an **atomic** `mv -Tf` swap)
> - Remove symlinks **without** deleting what they point to
> - Find broken links and all names of a hard-linked file
> - Recognize the system's own symlinks (alternatives, systemd, nginx, libraries) on **RHEL and Ubuntu**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Create hard and soft links*. Also appears indirectly (systemd enable/mask symlinks, `alternatives`) |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **2.1** Files and directories. Topics: System Management: links, inodes, filesystem concepts |
> | **LPIC-1 (v5.0)** | **104.6** Create and change hard and symbolic links. Topics: `ln`, `ln -s`, inode sharing, dangling links |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/links && cd ~/lab/links
echo "original content" > target.txt
mkdir -p releases/v1 releases/v2
echo "version 1" > releases/v1/app.txt
echo "version 2" > releases/v2/app.txt
ls -li
```
`ls -i` shows the **inode number** in the first column. You'll use it constantly in this note.

---

## 1. First, What Is an Inode?

> [!model] Mental model: names are labels on a box
> The file itself is the **inode** (owner, permissions, size, where the data is) plus its **data blocks**. A file name is just a label in a directory that points at an inode. A **hard link** is a second label on the same box: both names are equal, and the box is thrown away only when the last label is removed. A **symbolic link** is a separate small box whose content is a *path*: follow the path and you may find the file, or nothing, if it moved.

```layers
title: Two hard links and a symlink to the same file
report.txt | name in docs/ ;; backup.txt | hard link, same inode ;; latest | symlink: its own inode
inode 1048601 | owner, mode, size, link count 2 ;; inode 1048777 | content: "report.txt"
data blocks | the actual bytes
```

A file on Linux has **two parts**:

| Part | Contains |
| :--- | :--- |
| **Inode** | Everything **about** the file: type, permissions, owner, size, timestamps, **link count**, and where the data blocks are. It has a number (unique **per filesystem**) but **no name** |
| **Directory entry** | A **name** in a directory, pointing to an inode number |

A filename is just a **label pointing to an inode**. That's what makes links possible:
- A **hard link** = a **second label** on the **same inode**
- A **soft link** = a **separate tiny file** whose content is a **path** to another name

```bash
ls -li target.txt          # 418 -rw-r--r--. 1 alice alice 17 ... target.txt
stat target.txt            # Inode: 418   Links: 1
df -i .                    # filesystems have a limited number of inodes (see [[Creating & Deleting Files - Dirs]])
```

**Practice:**

Do these in `~/lab/links` on **both** VMs.

- [ ] Try hard-linking a directory, and a file into `/tmp` if it's on a different filesystem (check with `df .` and `df /tmp`; `/dev/shm` is always separate)

---

## 2. Hard Links vs. Soft Links: Side by Side

```text
  HARD LINK  (ln target.txt hard.txt)              SOFT LINK  (ln -s target.txt soft.txt)
  ┌──────────────┐       ┌──────────────┐          ┌──────────────┐       ┌──────────────┐
  │  target.txt  │       │   hard.txt   │          │  target.txt  │       │   soft.txt   │
  │ (dir entry)  │       │ (dir entry)  │          │ (dir entry)  │       │ (dir entry)  │
  └──────┬───────┘       └──────┬───────┘          └──────┬───────┘       └──────┬───────┘
         └──────────┬───────────┘                         │                      ▼
                    ▼                                     │               ┌──────────────┐
           ┌─────────────────┐                            │               │  Inode #902  │
           │   Inode #418    │                            │               │ type: link   │
           │ Links: 2        │                            │               │ "target.txt" │
           │ Mode: 0644      │                            │               └──────┬───────┘
           │ [ data blocks ] │                            ▼                      │ resolved by
           └─────────────────┘                   ┌─────────────────┐             │ NAME at use time
                                                 │   Inode #418    │◄────────────┘
                                                 │ Links: 1        │
                                                 │ [ data blocks ] │
                                                 └─────────────────┘
```

| Property | **Hard link** (`ln TARGET LINK`) | **Soft / symbolic link** (`ln -s TARGET LINK`) |
| :--- | :--- | :--- |
| What it is | Another directory entry for the **same inode** | A separate inode whose content is a **path string** |
| `ls -li` | **Same inode number**; link count ≥ 2 | **Different inode**; shows `link -> target`; type `l` |
| Across filesystems/partitions? | ✗ **No** (`Invalid cross-device link`): inode numbers are unique only within one filesystem | ✓ **Yes** |
| To directories? | ✗ **No** (blocked by the kernel to prevent loops; only the system's own `.` and `..` are directory hard links) | ✓ **Yes**: very common |
| Original name deleted | Data **survives**; the link count drops (2 → 1). Space is freed only when the count reaches 0 (and no process has it open) | Becomes a **broken (dangling)** link: `No such file or directory` |
| Original moved/renamed | Still works (it's the same inode) | **Breaks** (it points to the old *name*) |
| Permissions in `ls -l` | Identical to the original: they **share** the inode, so `chmod` on either changes both | Always `lrwxrwxrwx` (a dummy value). Access is decided by the **target's** permissions |
| Size in `ls -l` | Size of the file | Length of the path string (e.g. `10` for `target.txt`) |
| Typical uses | Space-saving backups (`rsync --link-dest`), package/build tools, understanding the filesystem | Versions and "current" pointers, shortcuts, config enabling, compatibility paths, alternatives |

**Practice:**

- [ ] Append to `hard.txt` and read `target.txt`. Then `chmod 600 hard.txt` and check `target.txt`'s mode
- [ ] `rm target.txt`. Is `hard.txt` still readable? Check its link count; recreate `target.txt` afterwards

---

## 3. Creating Links with `ln`

```text
ln    [-s]  TARGET      LINK_NAME
            (existing)  (new name)      ← same order as cp: "source, then new thing"
```

```bash
cd ~/lab/links

# Hard link
ln target.txt hard.txt
ls -li target.txt hard.txt          # SAME inode, link count 2 on both

# Symbolic link
ln -s target.txt soft.txt
ls -li target.txt soft.txt          # different inode; soft.txt -> target.txt

# Symlink to a directory
ln -s releases/v1 current
ls -l current                       # current -> releases/v1
cat current/app.txt                 # version 1

# Several targets into a directory (creates links with the same names)
mkdir -p shortcuts
ln -s ~/lab/links/target.txt ~/lab/links/releases shortcuts/
ls -l shortcuts/

# Without a LINK_NAME: creates the link in the current dir with the target's name
cd shortcuts && ln -s /etc/hosts && ls -l hosts && cd ..
```

Useful options:

| Option | Meaning |
| :--- | :--- |
| `-s` | **Symbolic** link (without it: a hard link) |
| `-f` | **Force**: replace an existing file/link with that name |
| `-n` | Treat an existing symlink to a directory as a **file** (don't go into it). **Essential when updating directory links** (section 6) |
| `-r` | Make the symlink **relative** automatically (`ln -sr /srv/releases/v2 /srv/current` → `current -> releases/v2`) |
| `-v` | Verbose |
| `-i` | Ask before replacing |
| `-T` | LINK_NAME is always the link itself, never a directory to put it into |

> [!warning] Hard-link errors you'll see
> ```text
> ln: failed to create hard link 'x' => '/mnt/usb/file': Invalid cross-device link     ← different filesystem
> ln: releases/v1: hard link not allowed for directory                                 ← directories
> ln: failed to create hard link ... : Operation not permitted                         ← you don't own the file (Advanced A3)
> ```

**Practice:**

- [ ] Create `hard.txt` from `target.txt` and compare `ls -li` (same inode, count 2) and `stat`

---

## 4. Inspecting Links

```bash
ls -l soft.txt current          # soft.txt -> target.txt  (broken links are usually shown in red)
ls -li                          # compare inode numbers (hard links share one)
ls -lL soft.txt                 # -L: show info about the TARGET instead of the link
stat soft.txt                   # File: soft.txt -> target.txt; type: symbolic link
stat -L soft.txt                # stat of the target
file soft.txt                   # symbolic link to target.txt

readlink soft.txt               # the raw stored path: target.txt
readlink -f soft.txt            # FULL resolved absolute path (follows every link in the chain)
realpath current/app.txt        # same idea as readlink -f: canonical path
namei -l /usr/bin/java          # every step of a path, including each symlink hop (see [[Basic Commands]])

readlink -f /bin/sh
# /usr/bin/dash  (Ubuntu)
# /usr/bin/bash  (RHEL)
```

Find links:
```bash
find /etc -type l                          # all symlinks under /etc
find -L /etc -type l 2>/dev/null           # BROKEN symlinks (with -L, only dangling links are still 'type l')
find /etc -xtype l                         # same, GNU find shortcut
find / -xdev -samefile ~/lab/links/target.txt 2>/dev/null   # ALL hard links (names) of this file
find / -xdev -inum 418 2>/dev/null         # same, by inode number (same filesystem only!)
find . -type f -links +1                   # files that have more than one hard link
```

**Practice:**

- [ ] Find all names of a file with `find ~ -xdev -samefile ~/lab/links/hard.txt`
- [ ] Create `soft.txt -> target.txt` and inspect it with `ls -l`, `ls -lL`, `stat`, `file`, `readlink`, and `readlink -f`
- [ ] `mv target.txt renamed.txt`: is `soft.txt` broken? Find it with `find . -xtype l`, then move the file back
- [ ] Run `readlink -f /bin/sh` on both
- [ ] Trace `readlink -f "$(command -v python3)"` and `namei -l "$(command -v python3)"`
- [ ] `ls -l /dev/disk/by-uuid/` and match the links to `lsblk -f`

---

## 5. Relative vs. Absolute Symlinks (and the Classic Mistake)

The path stored in a symlink is resolved **relative to the directory where the link lives**, **not** relative to where you were when you created it.

```bash
cd ~/lab/links
ln -s target.txt /tmp/bad-link     # stores "target.txt"
cat /tmp/bad-link                  # ✗ No such file or directory, because it looks for /tmp/target.txt!
ls -l /tmp/bad-link                # /tmp/bad-link -> target.txt   (shown as broken)
rm /tmp/bad-link

ln -s ~/lab/links/target.txt /tmp/good-abs      # ✓ absolute target
ln -sr target.txt /tmp/good-rel                 # ✓ ln computes the right relative path for you
ls -l /tmp/good-abs /tmp/good-rel
```

| Type | Example | Advantage | Disadvantage |
| :--- | :--- | :--- | :--- |
| **Relative** | `cd /etc/nginx/sites-enabled && sudo ln -s ../sites-available/api.conf .` | Still works if the whole tree is moved or mounted elsewhere (`/mnt/rescue/`, a chroot, a container, a backup restore) | Breaks if **only the link** is moved |
| **Absolute** | `sudo ln -s /srv/releases/v2.4.1 /srv/current` | Works wherever the **link** is moved | Breaks if the target tree is mounted or restored at a different path |

> [!tip] Rule of thumb
> - Links **inside** a self-contained tree (a release, a package, a config directory) → **relative** (`ln -sr` makes it easy)
> - Links **across** unrelated locations (`/usr/local/bin/tool -> /opt/tool/bin/tool`) → **absolute**

---

> [!lab] Lab `links-basics`: Hard links and relative symlinks
> Create `/srv/data/report-latest.txt` as a hard link to `report-2026.txt`, and `/srv/docs/manual` as a relative symlink to `/srv/shared/manual-v2` (it must keep working if `/srv` is copied elsewhere). Compare inodes with `ls -li`.
>
> ```bash
> lab setup links-basics
> lab shell
> lab check links-basics
> ```
>
> - [ ] Lab `links-basics` passed

**Practice:**

- [ ] Reproduce the **relative-path mistake** (`ln -s target.txt /tmp/bad-link`), then fix it with `ln -sr`

## 6. Updating Directory Symlinks Safely

### 6.1 The `-n` trap (one of the most common deployment bugs)

```bash
cd ~/lab/links
ls -l current                     # current -> releases/v1
ln -sf releases/v2 current        # ✗ WITHOUT -n
ls -l current                     # still -> releases/v1  (!!)
ls -l releases/v1/                # a new link 'v2' appeared INSIDE releases/v1
```
Without `-n`, `ln` **follows** the existing `current` link into the directory it points to, and creates the new link **inside** it. Production stays on v1, and junk links pile up in old releases.

```bash
rm releases/v1/v2                 # clean up the mistake
ln -sfn releases/v2 current       # ✓ -n: replace the link itself
ls -l current                     # current -> releases/v2
```
**Always use `ln -sfn`** when replacing a symlink that points to a directory (or use the atomic swap below). On macOS/BSD, the equivalent of `-n` is `-h`.

### 6.2 The truly atomic swap (zero-downtime deployments)

`ln -sfn` **deletes** the old link and **then** creates the new one. For a tiny moment, `current` doesn't exist, and a request hitting the web server in that window fails. The atomic way uses `rename()` (see [[Moving Files / Directories]]):

```bash
cd /srv/app
ln -sfn releases/v2.5.0 current.tmp      # 1. build the new link under a temporary name
mv -Tf current.tmp current               # 2. atomically rename it over the old link
readlink -f current                      # 3. verify → /srv/app/releases/v2.5.0
```
- `mv -T` treats `current` as a **name to replace**, not a directory to move into. Without `-T`, `mv` would follow the old link and drop `current.tmp` **inside** the old release.
- **Rollback** = the same two commands pointing at the previous release.
- Deploy tools (Capistrano, Deployer, Ansible's `deploy_helper`) do exactly this.
- Running processes keep using the files they already opened. Most apps need a **reload** (`systemctl reload php-fpm`) to pick up the new release, and some (PHP OPcache, for example) cache resolved paths.

---

> [!lab] Lab `links-release`: Switch a release symlink safely
> `/opt/app/current` points to `releases/1.0`. Switch it to `releases/1.1`, relative, without ever having a moment where `current` is missing, and without creating a stray link inside `releases/1.0` (the classic `ln -sf` mistake).
>
> ```bash
> lab setup links-release
> lab shell
> lab check links-release
> ```
>
> - [ ] Lab `links-release` passed

**Practice:**

- [ ] Make a symlink loop and read the error; clean up
- [ ] Run `ln -s releases/v1 current`, then the **wrong** `ln -sf releases/v2 current`; inspect `releases/v1/`, clean up
- [ ] Do it right with `ln -sfn`, then with the atomic `ln -sfn releases/v1 current.tmp && mv -Tf current.tmp current`
- [ ] (Careful, lab only!) Recreate `current`, copy `releases/v1` to `releases/v1-copy`, point `current` at the copy, and run `rm -rf current/`. See what happened to `releases/v1-copy` and whether the link still exists

## 7. Removing Links Safely

```bash
rm soft.txt              # removes ONLY the symlink; the target is untouched
unlink soft.txt          # same, for exactly one file (can't accidentally recurse)
rm current               # removes the directory symlink, NOT the directory it points to
rm hard.txt              # removes one NAME; data stays while other hard links exist
```

> [!danger] Never add a trailing slash when deleting a directory symlink
> - `rm /srv/current` → removes **only the link** ✓
> - `rm -rf /srv/current/` → the slash makes the path mean **"the directory the link points to"**, so it **deletes the contents of the live release** (`/srv/releases/v2.5.0/...`) ✗
> - `rmdir current` fails (`Not a directory`), so use `rm` or `unlink` (without the slash).
>
> Tab completion **adds** that slash automatically for directory links, so **delete it before pressing Enter**.

What happens to the data when you delete things:

| You delete… | Result |
| :--- | :--- |
| A symlink | The link is gone; the target is unaffected |
| The target of a symlink | The link becomes **broken** |
| One hard link of a file with link count 2 | The data stays; the count becomes 1 |
| The last hard link | The data is freed (unless a process still has it open; see [[Creating & Deleting Files / Dirs]]) |

**Practice:**

- [ ] Remove `current` with `rm current` (no slash) and confirm `releases/v1/app.txt` still exists

---

## 8. Symlinks the System Uses (You'll Meet These Daily)

| Link | RHEL | Ubuntu | What it does |
| :--- | :--- | :--- | :--- |
| `/bin`, `/sbin`, `/lib` | `→ usr/bin`, `usr/sbin`, `usr/lib` | same | UsrMerge (see [[Directory Hierarchy Overview]]) |
| `/bin/sh` | `→ bash` | `→ dash` | Default POSIX shell (see [[Redirects]]) |
| `/var/run`, `/var/lock` | `→ ../run`, `../run/lock` | same | Legacy paths → `/run` |
| `/etc/localtime` | `→ ../usr/share/zoneinfo/Europe/...` | same | Time zone. Set with `timedatectl set-timezone`, which updates this link |
| `/etc/os-release` | `→ ../usr/lib/os-release` | same | OS identification |
| `/etc/mtab` | `→ ../proc/self/mounts` | same | Current mounts |
| `/etc/resolv.conf` | Usually a **regular file** written by NetworkManager | Usually `→ ../run/systemd/resolve/stub-resolv.conf` (systemd-resolved) | DNS config. **Don't** replace it blindly: on Ubuntu, editing it by hand gets overwritten |
| `/etc/systemd/system/*.wants/*.service` | `systemctl enable` creates links here | same | "Enabled" = a symlink. `systemctl mask` = a link to `/dev/null` |
| `/etc/nginx/sites-enabled/*` | (not used; RHEL uses `conf.d/*.conf`) | `→ ../sites-available/site` | Enable a site by symlinking it; disable by removing the link |
| `/etc/alternatives/*` | `alternatives` system | `update-alternatives` system | Choose between versions (section 9) |
| Shared libraries | `libfoo.so.1 → libfoo.so.1.2.3` | same | Version indirection, managed by `ldconfig` |
| `/dev/disk/by-uuid/*`, `/dev/disk/by-id/*` | `→ ../../sda1` etc. | same | Stable names for disks, created by udev (see [[11 - Disks and Filesystems]]) |
| `/proc/self`, `/proc/<PID>/exe`, `/proc/<PID>/fd/*` | magic links | same | The current process, its binary, its open files |

```bash
systemctl enable --now chronyd    # RHEL (Ubuntu: chrony): watch the "Created symlink ..." message
systemctl mask --now some.service      # Created symlink ... → /dev/null
ls -l /etc/systemd/system/multi-user.target.wants/
```

**Practice:**

- [ ] `ls -l /bin /sbin /lib /var/run /etc/localtime /etc/os-release /etc/mtab /etc/resolv.conf` and compare the two distros
- [ ] `sudo timedatectl set-timezone Europe/Chisinau`, then `ls -l /etc/localtime`
- [ ] `sudo systemctl enable <some service>` / `disable`, and watch the "Created symlink" / "Removed" messages; `ls -l /etc/systemd/system/multi-user.target.wants/`
- [ ] **Ubuntu:** look at `/etc/nginx/sites-enabled/` (if nginx is installed) or `/etc/apache2/sites-enabled/`

---

## 9. Alternatives: Managed Version Symlinks

When several versions of a tool are installed (`java`, `python`, `editor`, `iptables`), the system uses a **double symlink**:
```text
/usr/bin/java  →  /etc/alternatives/java  →  /usr/lib/jvm/java-21-openjdk-.../bin/java
```

| Task | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Command | `alternatives` (`update-alternatives` also exists) | `update-alternatives` |
| Interactive choice | `sudo alternatives --config java` | `sudo update-alternatives --config java` |
| Show details | `alternatives --display java` | `update-alternatives --display java` |
| List all | `alternatives --list` | `update-alternatives --get-selections` |
| Typical | `java`, `python` (RHEL 8 only; RHEL 9/10 ship `python3` directly), `mta`, `iptables` | `editor`, `java`, `iptables` (`iptables-nft` vs. `iptables-legacy`), `x-www-browser` |

> [!warning] Don't edit `/etc/alternatives/` links by hand
> The alternatives database tracks them. Manual changes get overwritten (or confuse it) on the next package update. Use the commands above.

**Practice:**

- [ ] **RHEL:** `alternatives --list | head`; **Ubuntu:** `update-alternatives --get-selections | head`; then `--display editor` (Ubuntu) or `--display java`/`--display mta` (RHEL, if present)

---

## 10. Production Pitfalls You Will Run Into at Work

### 10.1 Editing through links can silently break them

- **`sed -i` on a symlink** replaces the symlink with a **regular file** (it writes a new file and renames it into place). The real target stays unchanged, and the link is gone. Use `sed -i --follow-symlinks` or edit the real path (`readlink -f`).
- The same thing happens to **hard links**: tools that write a new file and rename it (`sed -i`, many editors, `cp` over a file in some modes, config management "atomic" writes) **break the hard link**. The two names now point to different inodes with different content. `vim` keeps hard links intact by default (`backupcopy=auto` detects them), but not every tool does.
- Atomic config replacement via temp file + `mv` (from [[Moving Files / Directories]]) also **replaces a symlink with a regular file**. Run it against the **resolved** path.

### 10.2 Copying, archiving, and syncing links

| Tool | Default with symlinks | Default with hard links |
| :--- | :--- | :--- |
| `cp` (single file) | **Follows** the link (copies the target's content) | Copies content |
| `cp -r` | Copies symlinks **as links** | Separate copies |
| `cp -a` | As links | **Preserved** |
| `rsync -a` | As links (`-L` follows, `--copy-unsafe-links` for links outside the tree) | Separate copies, **unless `-H`** |
| `tar` | As links (`-h` follows) | Preserved |
| `scp -r` | **Follows** (copies targets) | Separate copies |
| `zip` | Follows by default (`-y` stores links) | Separate copies |

See [[Copying and Renaming]] and [[Archiving and Compressing]].

### 10.3 Symlinks inside containers and build contexts

- A symlink pointing to an absolute host path (e.g. `/home/deploy/certs/tls.crt`) is **broken inside a container** unless that path is also mounted at the same location. Inside the container, `/` is the container's root.
- Container build tools (Docker, Podman/Buildah) can't follow symlinks pointing **outside the build context**. Copy the real files into the context instead.
- Kubernetes ConfigMaps and Secrets mounted as volumes are implemented with **symlinks** (`..data -> ..2026_11_27...`) that are atomically swapped on update. That's the same pattern as section 6.2, and the reason apps must re-read files rather than cache inodes.

### 10.4 Web servers and symlinks

- Nginx follows symlinks by default (`disable_symlinks off`). Apache requires `Options FollowSymLinks` (or `SymLinksIfOwnerMatch`).
- The web user needs **`x` on every directory along the resolved path** (check with `namei -l`), and the **target's** permissions apply (see [[File Permissions]]).
- **RHEL / SELinux:** the **target's** label must be correct. A symlink from `/var/www/html/data` to `/srv/data` needs `/srv/data` labeled `httpd_sys_content_t` (`semanage fcontext` + `restorecon`).

### 10.5 Symlink loops and long chains

```bash
ln -s loop-a loop-b; ln -s loop-b loop-a
cat loop-a        # Too many levels of symbolic links (ELOOP)
rm loop-a loop-b
```
The kernel gives up after about 40 links in a chain.

**Practice:**

- [ ] Create `cfg.real` and `cfg.link -> cfg.real`, run `sed -i 's/a/b/' cfg.link`, and check with `ls -l` (the link is now a regular file!). Repeat with `--follow-symlinks`
- [ ] Hard-link `h1`/`h2`, run `sed -i` on `h1`, and compare inodes with `ls -li` (no longer linked)
- [ ] Copy the lab directory with `cp -r`, `cp -a`, `rsync -a`, and `rsync -aH`, and compare hard-link counts and symlinks in each copy

---

## 11. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `/bin/sh` | → `bash` | → `dash` |
| Alternatives tool | `alternatives` | `update-alternatives` |
| Nginx enable pattern | `conf.d/*.conf` (no symlinks needed) | `sites-available` + **symlink** in `sites-enabled` |
| Apache enable pattern | `conf.d/*.conf` | `a2ensite`/`a2enmod` create symlinks in `*-enabled/` |
| `/etc/resolv.conf` | Regular file (NetworkManager) | Symlink to systemd-resolved stub |
| Default filesystem | XFS (hard links, symlinks as usual) | ext4 |
| SELinux and symlinks | The target's label matters; links have their own label too | N/A (AppArmor resolves paths, so profiles see the **target** path) |
| `fs.protected_symlinks` / `fs.protected_hardlinks` | `1` (enabled) | `1` (enabled) |

---

## 12. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `ln -sf newdir current` in deploy scripts | `ln -sfn` + `mv -Tf` atomic swap | No nested links, no downtime window |
| Copying whole releases over the live directory | Versioned release directories + a `current` symlink | Instant rollback, no half-updated state |
| Hand-made symlinks for "which Java" | `alternatives` / `update-alternatives`, or version managers | Package-aware, consistent |
| Hand-made links in `/etc/systemd/system/*.wants/` | `systemctl enable/disable/mask` | systemd manages its own links |
| Symlinked configs everywhere ("dotfiles" setups) | Fine on workstations (GNU Stow, chezmoi); on servers, **config management** templates | Servers should be reproducible |
| Hard links as "backups" (`ln file file.bak`) | A real copy (`cp -a`) or snapshots | A hard link is **the same data**: editing one "edits the backup" too, and deleting the data… is only partly protected |
| `find -L / -type l` across the whole system | Scope it, with `-xdev` | Avoids crawling `/proc` and network mounts |

---

## 13. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Reversing the arguments**: it's `ln -s TARGET LINK_NAME` (existing first, new second, like `cp`).
> 2. **Creating a relative symlink from the wrong directory** (`ln -s file.txt /tmp/link` → broken). Use an absolute target or `ln -sr`.
> 3. **`ln -sf` without `-n`** on a directory link: creates a link *inside* the old target.
> 4. **`rm -rf link/`** with a trailing slash: deletes the target's contents.
> 5. **Thinking a hard link is a backup.** It's the same data under another name.
> 6. **Trying to hard-link directories or across filesystems.**
> 7. **Moving a symlink's target** and wondering why the link broke.
> 8. **`sed -i` on a symlink**, which turns it into a regular file.
> 9. **Forgetting that the target's permissions (and SELinux label) apply**, not the link's `rwxrwxrwx`.
> 10. **Editing `/etc/alternatives/` or systemd `.wants/` links by hand.**

---

## 14. Self-Check Questions

> [!question]- 1. What is an inode, and what does a filename actually point to?
> The inode holds the file's metadata and the location of its data, but no name. A filename is a directory entry pointing to an inode number.

> [!question]- 2. How do you create a hard link and a soft link to `file.txt`?
> `ln file.txt hard.txt` and `ln -s file.txt soft.txt`.

> [!question]- 3. How can you tell in `ls -li` that two names are hard links of the same file?
> They have the same inode number, and a link count of 2 or more.

> [!question]- 4. What happens to a hard link and a symlink when the original name is deleted?
> The hard link still works (the data remains, and the count decreases). The symlink becomes broken.

> [!question]- 5. Why can't you hard-link across filesystems or to directories?
> Inode numbers are only unique within one filesystem. Directory hard links could create loops, so the kernel forbids them.

> [!question]- 6. You ran `cd ~ && ln -s notes.txt /tmp/n`, and `/tmp/n` is broken. Why?
> A relative target is resolved from the **link's** directory (`/tmp`), so it looks for `/tmp/notes.txt`. Use an absolute target or `ln -sr`.

> [!question]- 7. Why does `ln -sf releases/v2 current` sometimes not update `current`?
> Without `-n`, `ln` follows the existing directory link and creates the new link inside the old target. Use `ln -sfn`.

> [!question]- 8. How do you switch a `current` symlink atomically?
> `ln -sfn new-target current.tmp && mv -Tf current.tmp current`.

> [!question]- 9. What's the difference between `rm current` and `rm -rf current/` when `current` is a directory symlink?
> `rm current` deletes only the link. With the trailing slash, `rm -rf current/` acts on the target directory and deletes its contents.

> [!question]- 10. Which permissions apply when accessing a file through a symlink?
> The **target's** permissions (and on RHEL, the target's SELinux label). The link's `rwxrwxrwx` is meaningless.

> [!question]- 11. How do you find broken symlinks under `/etc`?
> `find /etc -xtype l` (or `find -L /etc -type l`).

> [!question]- 12. How do you find all names (hard links) of a file?
> `find / -xdev -samefile FILE` (or `-inum N` on the same filesystem).

> [!question]- 13. What does `systemctl enable` do at the filesystem level?
> It creates symlinks in `/etc/systemd/system/<target>.wants/` pointing to the unit file. `mask` links the unit name to `/dev/null`.

> [!question]- 14. Why can `sed -i` "break" a symlink or a hard link?
> It writes a new file and renames it over the name, replacing the link with a regular file (or giving that name a new inode).

---

## 15. Advanced (Read After You're Comfortable With Sections 1–15)

> [!info] This section is optional for now
> Kernel-level details, security protections, and specialized uses.

### A1. How the kernel resolves symlinks

- During path lookup, each symlink's content is **substituted** into the path, and the lookup continues. A relative content is resolved from the link's directory; an absolute content restarts from `/` (or from the process's root inside a chroot or container).
- Limits: about **40** symlink hops per lookup (`ELOOP`), and path length limits (`PATH_MAX` 4096).
- Many system calls have "no-follow" variants (`lstat`, `lchown`, `O_NOFOLLOW`). Commands expose them: `chown -h`, `touch -h`, `stat` vs. `stat -L`, `ls -l` vs. `ls -lL`.
- `chmod` on a symlink **always** affects the **target** (symlink modes are ignored on Linux). `chmod -R` doesn't follow symlinks found during recursion.
- Short symlink targets are stored **inside the inode itself** ("fast symlinks"), so they take no data block.

### A2. `..` and symlinked directories

```bash
cd ~/lab/links/current && cd .. && pwd     # logical: back to ~/lab/links
cd -P ~/lab/links/current && cd .. && pwd  # physical: ~/lab/links/releases
ls ~/lab/links/current/..                  # ls uses the PHYSICAL parent: lists releases/
```
The shell's `cd` tracks the **logical** path, while most programs (and `ls dir/..`) use the **physical** one. Scripts that do `cd "$DIR/.."` through symlinks can end up somewhere unexpected; `cd -P` and `pwd -P` (see [[Basic Commands]]) remove the ambiguity.

### A3. Security protections: `protected_symlinks`, `protected_hardlinks`

```bash
sysctl fs.protected_symlinks fs.protected_hardlinks fs.protected_regular fs.protected_fifos
```
- **`protected_symlinks=1`**: in sticky, world-writable directories (`/tmp`), a symlink is followed only if the follower owns it, or the directory owner owns it. This blocks the classic `/tmp` symlink race attacks against root scripts (see `mktemp` in [[Creating & Deleting Files / Dirs]]).
- **`protected_hardlinks=1`**: you can only hard-link files you **own** (or can read and write). This prevents users from pinning SUID binaries or sensitive files via hard links.
- `protected_regular` / `protected_fifos`: similar rules for opening existing files and FIFOs in sticky directories.
Both RHEL and Ubuntu enable these by default. Don't turn them off.

### A4. Hard links in backups and deduplication

- `rsync --link-dest` snapshot backups (see [[Copying and Renaming]]) store unchanged files as hard links to the previous snapshot.
- `cp -al src dst` makes a "hard-link copy" of a whole tree instantly (the files are shared, the directories are new).
- Tools like `hardlink` (util-linux; `hardlink -n` for a dry run) or `rdfind`/`jdupes` replace identical files with hard links to save space.
- Caveat: changing **metadata** (chmod/chown) on one name changes all of them, since they share an inode.

### A5. Hard links vs. reflinks vs. symlinks

| | Hard link | Reflink (CoW clone) | Symlink |
| :--- | :--- | :--- | :--- |
| Separate inode? | No | **Yes** | Yes |
| Independent content after edits? | No (shared) | **Yes** (copy-on-write) | No (points to the target) |
| Independent metadata? | No | Yes | Own metadata, but access uses the target's |
| Space | None extra | None until modified | Tiny |
| Cross-filesystem? | No | No | Yes |

Reflinks (`cp --reflink`; see [[Copying and Renaming]]) are what most people actually want when they think "instant copy".

### A6. Bind mounts: when a symlink isn't enough

Some programs refuse symlinks (security checks), chroots can't see targets outside them, and containers need host paths. A **bind mount** makes a directory appear at another path at the **mount** level:
```bash
sudo mount --bind /srv/data /var/www/html/data
# persistent: /etc/fstab →  /srv/data  /var/www/html/data  none  bind  0 0
```
This is covered in [[11 - Disks and Filesystems]]. On RHEL, SELinux labels of the **source** directory still apply.

### A7. Symlink-related vulnerabilities to know about

- **TOCTOU symlink races**: a root script checks `/tmp/report` then writes to it, and an attacker swaps in a symlink to `/etc/shadow` in between. Defenses: `mktemp`, `O_NOFOLLOW`, `protected_symlinks`, and never writing to predictable paths in shared directories.
- **Archive extraction through symlinks** ("zip slip"/tar symlink tricks): see [[Archiving and Compressing]].
- **Web servers following symlinks out of the web root**: restrict with `disable_symlinks if_not_owner` (nginx) or `SymLinksIfOwnerMatch` (Apache) on shared hosting.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Hard link | `ln target newname` |
| Symlink | `ln -s target linkname` |
| Relative symlink, computed for you | `ln -sr /abs/target /abs/linkname` |
| Replace a directory symlink | `ln -sfn newtarget link` |
| Atomic swap | `ln -sfn new cur.tmp && mv -Tf cur.tmp cur` |
| See links / inodes | `ls -l` · `ls -li` · `stat f` |
| Raw target / full resolution | `readlink link` · `readlink -f link` / `realpath link` |
| Trace a path | `namei -l /path` |
| Remove a link only | `rm link` · `unlink link` (**no trailing slash**) |
| Broken links | `find DIR -xtype l` |
| All names of a file | `find / -xdev -samefile f` · `-inum N` |
| Files with >1 hard link | `find DIR -type f -links +1` |
| Edit through a symlink | `sed -i --follow-symlinks ...` or edit `$(readlink -f link)` |
| Alternatives | RHEL `alternatives --config X` · Ubuntu `update-alternatives --config X` |
| Copy keeping hard links | `cp -a` · `rsync -aH` |

---

## Connections
- **Parent:** [[04 - Working with Files]]
- **Sibling Sub-Nodes:** [[File Permissions]], [[Archiving and Compressing]], [[Copying and Renaming]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[11 - Disks and Filesystems]], [[Moving Files / Directories]]
