---
title: "Copying and Renaming"
parent: "[[04 - Working with Files]]"
status: sub-node
difficulty: easy
aliases:
  - "Copying and Renaming (cp, rsync, install & Safe Cloning)"
tags: [devops, linux, cp, mv, rsync, scp, backups, filesystems, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Copying and Renaming (`cp`, `rsync`, `install` & Safe Cloning)

**Parent:** [[04 - Working with Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Copying files on a server isn't just duplicating bytes. It's about deciding **what to keep**: permissions, ownership, timestamps, symlinks, hard links, ACLs, SELinux labels, sparse regions. It's also about **not overwriting** something by accident and **not leaving half-copied files** behind. Modern admins know when to use plain `cp`, archive copies (`cp -a`), instant copy-on-write clones (`--reflink`), resumable and remote syncs (`rsync -aHAX`), and how to name backup copies so they don't accidentally become **active configuration**.

> [!abstract] What you will be able to do after this note
> - Copy files and directories with `cp`, and know exactly what plain `cp`, `cp -p`, and `cp -a` keep or lose
> - Avoid silent overwrites (`-i`, `-n`, `-b`) and the "copied into a subdirectory" surprise
> - Copy directory **contents** including hidden files, the right way
> - Use **`rsync`** for big, resumable, remote, and mirror copies, including the trailing-slash rule
> - Make instant clones on XFS/Btrfs (`--reflink`) and handle sparse files
> - Copy files between servers (`scp`, `sftp`, `rsync`)
> - Name backup copies so they don't get loaded from `.d/` directories
> - Verify that a copy is complete and identical

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create, delete, copy, and move files and directories*; copying files between systems securely (`scp`/`sftp`/`rsync` over SSH); SELinux labels after copying |
> | **CompTIA Linux+ (XK0-006)** | **1.6** Backup and restore; **2.1** Files and directories. Topics: System Management: file operations, `rsync`, `scp`, backups |
> | **LPIC-1 (v5.0)** | **103.3** Perform basic file management. Topics: `cp`, `mv`, globbing |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/copy && cd ~/lab/copy
mkdir -p src/conf src/bin
echo "port=8080"   > src/conf/app.conf
echo "SECRET=x"    > src/.env                       # hidden file
echo 'echo run'    > src/bin/run.sh && chmod 755 src/bin/run.sh
chmod 600 src/.env
touch -d "2024-01-15 10:00" src/conf/app.conf       # old timestamp
ln -s conf/app.conf src/current.conf                # symlink
ln src/conf/app.conf src/conf/app-hardlink.conf     # hard link (see [[Soft Links - Hard Links]])
truncate -s 1G src/sparse.img                       # 1 GB "sparse" file that uses ~0 disk space
ls -la src src/conf; du -sh src
```

Install `rsync` if it's missing (minimal installs):
```bash
sudo dnf install rsync      # RHEL
sudo apt install rsync      # Ubuntu
```

---

## 1. `cp` Basics

> [!model] Mental model: a copy is a new file, and it only keeps what you ask for
> `cp` creates a **new** file: new inode, owned by you, with the current time, unless you ask it to keep metadata (`-p` keeps modes and times, `-a` keeps everything including links and ownership). `rsync` adds a second idea: compare source and target and transfer **only what differs**, which is what makes large, repeated or remote copies fast and resumable.

```bash
cp file.txt copy.txt                 # copy a file under a new name
cp file.txt /tmp/                    # copy INTO a directory (keeps the name)
cp a.txt b.txt c.txt /tmp/           # several files: the LAST argument must be a directory
cp -r src/ /tmp/src-copy             # a directory needs -r (or -R)
cp -v file.txt /tmp/                 # verbose: 'file.txt' -> '/tmp/file.txt'
cp *.conf /tmp/backup/               # glob (doesn't match hidden files!)
```

Destination rules (the same as `mv`, see [[Moving Files / Directories]]):
- Destination is an **existing directory** → the copy goes **inside** it
- Destination **doesn't exist** → the copy gets **that name**
- Destination is an **existing file** → it's **overwritten without warning**

> [!danger] `cp` overwrites silently
> `cp new.conf /etc/app/app.conf` replaces the old file with no prompt and no undo. On **RHEL**, root has `alias cp='cp -i'` (so you get asked); on **Ubuntu**, there's no such alias (see [[Basic Commands]]). Don't rely on aliases. Use the flags in section 3, and **back up first**.

> [!example] Running the same copy twice
> `cp -r src /tmp/backup`. 1st run: `/tmp/backup` doesn't exist → it's created as a copy of `src`. 2nd run: it exists → you get **`/tmp/backup/src`**. Same command, different result. Use `cp -rT src /tmp/backup` (treat the destination as the target name, never go inside) when you need it repeatable.

**Practice:**

Do these in `~/lab/copy` on **both** VMs.

- [ ] Copy a file to a new name, into a directory, and several files into a directory
- [ ] Change one file, rerun, and see only that file transferred

---

## 2. What `cp` Keeps and What It Loses

This is the most important thing to understand about `cp`:

| Attribute | `cp` / `cp -r` | `cp -p` | **`cp -a`** |
| :--- | :--- | :--- | :--- |
| Content | ✓ | ✓ | ✓ |
| Permissions (mode) | Source mode **filtered by your umask** (an existing destination keeps **its own** mode) | ✓ exact | ✓ exact |
| Owner / group | ✗ becomes **you** (the person copying) | ✓ (only if root) | ✓ (only if root) |
| Timestamps | ✗ set to **now** | ✓ | ✓ |
| Symlinks **inside** a copied directory (`-r`) | Copied **as symlinks** | as symlinks | as symlinks |
| Symlink given **directly** as the source (no `-r`) | ✗ **Follows it**: copies the target's content | follows | ✓ copies the **link itself** |
| Hard links between files | ✗ become separate copies | ✗ | ✓ kept |
| ACLs, xattrs, SELinux labels | ✗ | ✗ | ✓ (as far as the destination supports) |

**`cp -a`** ("archive") = `-dR --preserve=all`: recursive, don't follow symlinks, and keep everything. Use it for **backups of configs and application directories**:
```bash
sudo cp -a /etc/nginx /etc/nginx.backup.$(date +%F)
sudo cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.bak.$(date +%F_%H%M%S)
```

Test it on the lab tree:
```bash
cp -r src copy-r
cp -a src copy-a
ls -la src/conf copy-r/conf copy-a/conf        # compare dates and modes
stat -c '%h %i %n' copy-r/conf/* copy-a/conf/* # hard-link counts and inodes
```

> [!warning] RHEL / SELinux: `cp` vs. `cp -a` labels
> - **Plain `cp`** gives the new file the **destination directory's default** label ✓ (usually what you want)
> - **`cp -a`** (or `--preserve=context`) **copies the source's label** (!), just like `mv`
>
> So `cp -a ~/site/* /var/www/html/` brings `user_home_t` labels into the web root and causes **403 Forbidden**. After copying *into* system directories, run `sudo restorecon -Rv /var/www/html` (see [[File Permissions]]). Or copy without `-a` when labels should follow the destination.

**Practice:**

- [ ] Run `cp -r src copy-r` and `cp -a src copy-a`, then compare with `ls -la` (timestamps, the `600` on `.env`), `stat`, and `ls -li` (the hard link)
- [ ] Copy `src/current.conf` (the symlink) with `cp` and with `cp -a`. Which one is a link? Check with `ls -l`
- [ ] As root, copy a file owned by another user with `cp` and `cp -a`, and compare the owners
- [ ] Run `cp -r src /tmp/twice` two times and inspect `/tmp/twice`; repeat with `cp -rT`
- [ ] Run `rsync -aHAX` vs. `rsync -a` on the lab tree and compare hard links (`ls -li`)
- [ ] **RHEL:** create `~/index.html`, then `sudo cp` it to `/var/www/html/a.html` and `sudo cp -a` it to `/var/www/html/b.html`. Compare `ls -Z`, then `restorecon -v`

---

## 3. Safety Flags

```bash
cp -i new.conf app.conf                 # ask before overwriting
cp -n new.conf app.conf                 # never overwrite (silently skip if it exists)
cp -u src/*.conf /etc/app/              # only if the source is NEWER (or the destination is missing)
cp --backup=numbered new.conf /etc/nginx/nginx.conf   # keep the old one as nginx.conf.~1~, .~2~ ...
cp -b new.conf app.conf                 # simple backup: app.conf~
cp -t /backup/ file1 file2              # target directory FIRST: fails clearly if it doesn't exist (good in scripts)
cp -T srcdir dstdir                     # never copy INTO dstdir, treat it as the target name
cp --parents conf/app.conf /backup/     # recreate the path: /backup/conf/app.conf
```

> [!note] Newer coreutils spellings
> Newer GNU coreutils (9.3+, e.g. current Ubuntu, RHEL 10) add `--update=none` (= `-n`), `--update=older` (= `-u`), and on 9.5+ `--update=none-fail` (refuse **with an error**, which suits scripts). RHEL 9 (coreutils 8.32) doesn't have them, so `-n`/`-u` remain the portable choice.

**Practice:**

- [ ] Try `cp -i`, `cp -n`, `cp -u`, `cp -b`, and `cp --backup=numbered` on an existing file, and check the results
- [ ] Use `cp -t /tmp/missing-dir/ file` and read the error
- [ ] Try `cp --parents conf/app.conf /tmp/p/` from inside `src`

---

## 4. Copying Directory Contents (Including Hidden Files)

Trailing slashes and dots behave **differently** in `cp` and `rsync`, a classic source of nested-directory bugs (`/srv/backup/app/app/`):

| Command (`/srv/backup` exists) | Result |
| :--- | :--- |
| **`cp -a /srv/app /srv/backup`** | Copies the directory itself → **`/srv/backup/app/...`** |
| **`cp -a /srv/app/ /srv/backup`** | Same as above: **for `cp`, a trailing slash on the source changes nothing** |
| **`cp -a /srv/app/. /srv/backup/`** | Copies only the **contents**, **including dotfiles** → **`/srv/backup/...`** |
| **`rsync -a /srv/app /srv/backup`** (no slash on source) | Copies the directory itself → **`/srv/backup/app/...`** |
| **`rsync -a /srv/app/ /srv/backup/`** (slash on source) | Copies only the **contents** → **`/srv/backup/...`** |

> [!warning] Never use `cp -a /srv/app/* /srv/backup/`
> The `*` glob **skips hidden files** (`.env`, `.htaccess`, `.gitignore`, `.ssh/`). Use **`cp -a /srv/app/. /srv/backup/`** or **`rsync -a /srv/app/ /srv/backup/`** so hidden configuration is never left behind. (Also, `*` can hit "Argument list too long" in huge directories.)

> [!tip] rsync memory aid
> Read a trailing slash on the **rsync source** as "**the contents of**". `rsync -a app/ dst/` = "the contents of app, into dst". No slash = "app itself, into dst". A trailing slash on the **destination** doesn't matter.

---

> [!lab] Lab `copy-preserve`: Copy a tree and keep everything
> Copy `/srv/app-data` to `/backup/app-data` so that owners, modes, timestamps, the hidden `.env` and the symlink `current-env` all come across unchanged. Then check that you did not end up with `/backup/app-data/app-data`.
>
> ```bash
> lab setup copy-preserve
> lab shell
> lab check copy-preserve
> ```
>
> - [ ] Lab `copy-preserve` passed

## 5. Instant Clones and Sparse Files

### 5.1 Copy-on-write reflinks

On filesystems with **reflink** support, a copy can **share** the original's data blocks. It's **instant** and uses **no extra space** until either file is modified, at which point only the changed blocks are copied.

```bash
cp --reflink=auto big.img big-clone.img       # reflink if possible, normal copy otherwise
cp --reflink=always big.img big-clone.img     # reflink or FAIL (proves it worked)
df -h .                                       # space barely changes after a reflink copy
```

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Default filesystem | **XFS**, reflink enabled by default since RHEL 8 (`xfs_info / \| grep reflink`) | **ext4**: **no** reflink support |
| `cp` default | coreutils 8.32 (RHEL 9): **no** reflink unless you ask (`--reflink=auto`). RHEL 10 (coreutils 9.x): `--reflink=auto` is the default, and XFS supports it, so a large `cp` on RHEL 10 is a near-instant shared-extent copy | coreutils 9.x: `--reflink=auto` **is the default** (useful only on Btrfs/XFS) |

> [!danger] Cloning a running database is still a bad copy
> A reflink copy is just as **inconsistent** as a normal copy if the source is changing (PostgreSQL, MySQL, VM disks in use). **Stop the service first**, or use a snapshot or the database's own backup tools (see [[Archiving and Compressing]]).

### 5.2 Sparse files

A **sparse** file has "holes", regions of zeros that aren't actually stored (VM disk images, some databases). `ls -l` shows the apparent size; `du` shows real disk use:
```bash
ls -lh src/sparse.img       # 1.0G
du -h  src/sparse.img       # 0
cp src/sparse.img /tmp/s1.img                      # GNU cp detects holes by default (--sparse=auto)
cp --sparse=always src/sparse.img /tmp/s2.img      # also turn any zero runs into holes
du -h /tmp/s1.img /tmp/s2.img
```
Tools that **don't** handle sparseness (some `scp` versions, naive scripts, Windows shares) may expand a 100 GB sparse image to 100 GB of real data. Use `rsync -S` (`--sparse`) or `cp --sparse=always` for VM images.

**Practice:**

- [ ] **RHEL (XFS):** `xfs_info / | grep reflink`, then `cp --reflink=always` a large file and compare `df` before and after
- [ ] **Ubuntu (ext4):** `cp --reflink=always` fails; `--reflink=auto` falls back to a normal copy
- [ ] Check `ls -lh` and `du -h` on `sparse.img` and its copies; try `cp --sparse=never` and compare `du`

---

## 6. `rsync`: The Sysadmin's Heavy-Duty Copy and Sync Tool

Use `rsync` instead of `cp` when copying **large trees**, **resuming** interrupted copies, **repeating** a copy (it only transfers differences), **mirroring**, or copying to **another server** over [[SSH & Tunneling|SSH]].

```bash
# 1. Local archive copy with progress and resume support
rsync -avhP /srv/releases/v2.5.0/ /srv/current/
# -a  archive: recursive, symlinks, permissions, times, group, owner (owner/group only as root), devices
# -v  verbose     -h  human-readable sizes
# -P  = --partial --progress: keep partial files on disconnect + show progress

# 2. Exact mirror (--delete removes destination files that are no longer in the source)
#    ALWAYS dry-run (-n) FIRST before using --delete!
rsync -avhn --delete /srv/staging-assets/ /var/www/assets/      # shows what WOULD happen
rsync -avh  --delete /srv/staging-assets/ /var/www/assets/      # do it

# 3. Full-fidelity copy (hard links -H, ACLs -A, xattrs incl. SELinux labels/capabilities -X)
sudo rsync -aHAX --info=progress2 /var/lib/docker/ /mnt/new-ssd/docker/

# 4. To/from another server over SSH (rsync must be installed on BOTH ends)
rsync -avzP ./dist/ deploy@prod-web-01:/srv/app/
rsync -avzP -e "ssh -p 2222 -i ~/.ssh/deploy_ed25519" ./dist/ deploy@prod-web-01:/srv/app/
rsync -avP deploy@prod-web-01:/var/log/nginx/ ./nginx-logs/          # pull

# 5. Useful extras
rsync -av --exclude='.git' --exclude='node_modules/' src/ dst/       # exclusions
rsync -av --exclude-from=excludes.txt src/ dst/
rsync -a --backup --backup-dir=/srv/backup/$(date +%F) src/ dst/     # keep overwritten/deleted files
rsync -a --bwlimit=20M src/ host:/dst/                               # limit bandwidth (MB/s)
rsync -a --mkpath src/ host:/new/deep/path/                          # create missing dest dirs (rsync 3.2.3+)
```

> [!danger] `--delete` + a wrong path = data loss
> `rsync -a --delete empty-dir/ /srv/data/` **deletes everything** in `/srv/data`. A missing trailing slash, a typo, or an unset variable (`rsync -a --delete "$SRC/" /srv/data/` with `$SRC` empty → copies `/`!) can be catastrophic. **Dry-run with `-n`**, read the output, and use `${SRC:?}` in scripts (see [[Creating & Deleting Files / Dirs]]).

> [!note] `-z` (compression) isn't always faster
> `-z` helps over slow WAN links with compressible data. On a fast LAN, or with already-compressed files (`.gz`, images, video), it **wastes CPU**. Measure it, or leave it off.

> [!tip] Copying as root on the remote side
> To write root-owned files remotely without logging in as root: `rsync -a --rsync-path="sudo rsync" src/ admin@host:/etc/app/`. This needs a sudo rule that allows `rsync` for that user without an interactive password prompt (see [[Super User]]). Note that a sudo rule for `rsync` is effectively full root, since it can overwrite any file.

---

> [!lab] Lab `rsync-mirror`: Mirror a directory with rsync
> Make `/var/www/mirror` an exact copy of `/srv/site`: update changed files, delete what no longer exists in the source, and leave out every `*.tmp` file. Run it with `-n` (dry run) first. Watch the trailing slash on the source.
>
> ```bash
> lab setup rsync-mirror
> lab shell
> lab check rsync-mirror
> ```
>
> - [ ] Lab `rsync-mirror` passed

**Practice:**

- [ ] Run `rsync -avhP src/ /tmp/rs/` twice: the second run transfers nothing
- [ ] Delete a file in `src`, then `rsync -avhn --delete src/ /tmp/rs/` (dry run), then for real
- [ ] `rsync -avzP` a directory to the other VM, interrupt it with `Ctrl+C`, and rerun to see it resume

## 7. Copying Between Servers: `scp`, `sftp`, `rsync`

| Tool | Best for | Notes |
| :--- | :--- | :--- |
| **`scp`** | Quick one-off file copies | `scp file user@host:/path/` · `scp -r dir user@host:/path/` · `scp -P 2222` (capital P for the port!) · `scp user@host:/remote/file .` |
| **`sftp`** | Interactive browsing, restricted file-transfer-only accounts | `sftp user@host` → `ls`, `cd`, `get`, `put`, `bye` · batch mode: `sftp -b cmds.txt host` |
| **`rsync`** | Directories, big files, repeated copies, resume, mirrors | Needs `rsync` on both sides |

```bash
scp ./report.pdf alice@server1:/home/alice/
scp alice@server1:/var/log/app.log ./
scp -r ./site alice@server1:/tmp/
scp -3 host1:/etc/hosts host2:/tmp/        # remote → remote, routed through your machine
```

> [!note] `scp` has changed under the hood
> With newer OpenSSH (9.0+, as shipped on **Ubuntu 22.10+/24.04**; **RHEL 9** also switched its default), `scp` uses the **SFTP protocol** internally instead of the old SCP protocol, which fixes long-standing security issues. Two side effects you may meet: remote paths with wildcards or `~` expansion can behave slightly differently, and very old servers may need `scp -O` (force the legacy protocol).
> For directories, symlinks, and large files, **`rsync -avP` remains better**: it resumes, transfers only differences, and keeps symlinks as links. **`scp -r` follows symlinks**, copying their targets as full files.

**Practice:**

- [ ] Use `sftp` interactively: `ls`, `get`, `put`, `bye`

---

## 8. Renaming Strategies and Backup Naming

Renaming is done with `mv` (single files, batch renames, `rename` differences between RHEL and Ubuntu are covered in [[Moving Files / Directories]]). The copy-related skill is **naming backup copies**.

### 8.1 Timestamped backups before editing

```bash
sudo cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.bak.$(date +%F_%H%M%S)
# → /etc/ssh/sshd_config.bak.2026-11-27_181500
```
Many admins keep this as a habit (or a small shell function). With **config management** (Ansible `backup: yes` on `copy`/`template`/`lineinfile`), it's done automatically.

### 8.2 Watch out for `.d/` drop-in directories

Directories like `/etc/nginx/conf.d/`, `/etc/sudoers.d/`, `/etc/sysctl.d/`, `/etc/profile.d/`, and `/etc/yum.repos.d/` **load files automatically**, and each has its **own rules** about which names count:

| Directory | Loaded files | A backup named like this is… |
| :--- | :--- | :--- |
| `/etc/nginx/conf.d/` | `*.conf` (per the `include` line in nginx.conf) | `api.conf.bak` → ignored ✓ · `api.bak.conf` → **LOADED** ✗ (duplicate server blocks!) |
| `/etc/httpd/conf.d/` (RHEL Apache) | `*.conf` | same rule as nginx |
| `/etc/sudoers.d/` | Every file whose name has **no `.`** and doesn't end in `~` | `10-custom.bak` → ignored ✓ · `10-custom-old` → **LOADED** ✗ |
| `/etc/sysctl.d/`, `/etc/modprobe.d/`, `/etc/tmpfiles.d/` | `*.conf` | `x.conf.bak` → ignored · `x-old.conf` → **LOADED** |
| `/etc/profile.d/` | `*.sh` | `proxy.sh.bak` → ignored · `proxy-old.sh` → **LOADED** |
| `/etc/yum.repos.d/` (RHEL) | `*.repo` | `epel.repo.bak` → ignored |
| `/etc/apt/sources.list.d/` (Ubuntu) | `*.list`, `*.sources` | `x.list.bak` → ignored (apt prints a "has an invalid filename extension" notice) |
| `/etc/systemd/system/` | Unit names (`*.service`, ...) | `app.service.bak` → ignored. But a copy named `app2.service` is a **new unit** |
| `/etc/cron.d/` | **Ubuntu:** names without dots only (run-parts rules) · **RHEL:** all files except `~`/`.rpmsave`-style names | Behaves differently per distro, so keep backups **out** |

> [!danger] Cron: the famous Ubuntu "my script never runs" gotcha
> On **Ubuntu**, `/etc/cron.daily/`, `cron.hourly/`, etc. are run by `run-parts`, which **ignores files containing a dot**. `/etc/cron.daily/backup.sh` **never runs**; name it `backup`. On **RHEL**, `backup.sh` runs fine. Test on Ubuntu with `run-parts --test /etc/cron.daily`.

**Rule:** keep backups and disabled configs **outside** `.d/` directories (e.g. `/root/backups/` or `/etc/nginx/disabled/`), or use a suffix that is **guaranteed** not to match, such as `.disabled` or `.bak` **at the very end** of the name. Then validate: `nginx -t`, `visudo -c`, `sysctl --system`, `apachectl configtest`.

**Practice:**

- [ ] Create `/etc/sysctl.d/99-lab.conf` and a backup named `99-lab-old.conf` (bad) vs. `99-lab.conf.bak` (good); check which are applied with `sudo sysctl --system | grep lab`. Clean up afterwards
- [ ] **Ubuntu:** create `/etc/cron.daily/lab.sh` and `/etc/cron.daily/lab` (both executable, both just `logger lab-cron`) and check `run-parts --test /etc/cron.daily`. Remove both afterwards

---

## 9. Verifying a Copy

```bash
diff -r src/ dst/ && echo "identical"                     # compare trees (content)
rsync -rnc --delete src/ dst/                              # -c checksum, -n dry-run: lists anything that differs
sha256sum bigfile /mnt/backup/bigfile                      # compare checksums of single files
(cd src && find . -type f -exec sha256sum {} + | sort -k2) > /tmp/src.sum
(cd dst && sha256sum -c /tmp/src.sum --quiet) && echo "all files match"
```
`diff -r` and `rsync -c` check **content**. Metadata (owners, modes) needs `ls -l`/`stat`, or `rsync -an --itemize-changes`, which reports exactly which attributes differ.

**Practice:**

- [ ] Verify with `diff -r` and `rsync -rnc --delete src/ /tmp/rs/`

---

## 10. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `cp -i` alias for root | Yes | No |
| coreutils / `cp` | RHEL 9: 8.32 (no `--update=none`, no default reflink); RHEL 10: 9.x (reflink by default, `--update=` options) | 9.x: `--reflink=auto` default, `--update=` options |
| Reflink-capable default FS | **XFS** (yes) | ext4 (no) |
| SELinux labels on copy | `cp` → destination default; `cp -a`/`rsync -X` → source label (then `restorecon`) | N/A (AppArmor) |
| `rsync` | Install if missing (`dnf install rsync`) | Usually installed |
| `scp` default protocol | SFTP (RHEL 9) | SFTP (22.10+/24.04); legacy SCP on 22.04 |
| `cron.daily` script names | `backup.sh` works | **No dots allowed** (`backup`) |
| Web content user | `apache` / `nginx` | `www-data` |
| `install` for files with exact owner/mode | Same | Same (see [[Creating & Deleting Files / Dirs]]) |

---

## 11. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cp -r` for backups | `cp -a` (or `rsync -aHAX`) | Keeps owners, modes, timestamps, links |
| `cp -a src/* dst/` | `cp -a src/. dst/` or `rsync -a src/ dst/` | Includes hidden files |
| `scp -r` for big trees | `rsync -avP` | Resume, deltas, symlinks preserved |
| Legacy SCP protocol | SFTP-based `scp` (default in new OpenSSH) | Security fixes; use `-O` only for ancient servers |
| Copying VM images/DB dirs while running | Stop the service, snapshot, or use the DB's backup tools | Consistent copies |
| Full copies for "snapshots" | `cp --reflink` (XFS/Btrfs), filesystem snapshots | Instant, space-efficient |
| Hand-rolled `rsync --link-dest` backup scripts | Still common (and fine); or restic/borg | Deduplicated history (see Advanced A3) |
| Manually copying configs to many servers | **Ansible** `copy`/`template`/`synchronize` modules | Repeatable, with backups and validation built in |
| `cp` then `chmod` then `chown` | `install -m 0640 -o root -g app src dst` | One atomic-ish step, no insecure window |

**Practice:**

- [ ] Compare `cp -a src/* dst1/`, `cp -a src/. dst2/`, and `rsync -a src/ dst3/`. Which one is missing `.env`?
- [ ] Compare `rsync -a src dst4/` vs. `rsync -a src/ dst5/`

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Overwriting a file with `cp`** without a backup or `-i`/`-n`.
> 2. **`cp -r` for backups**: loses owners and timestamps.
> 3. **`cp -a dir/* dst/`**: misses hidden files.
> 4. **Running the same `cp -r dir dst` twice** and getting `dst/dir`.
> 5. **Confusing the trailing-slash rules** of `cp` and `rsync`.
> 6. **`rsync --delete` without a dry run.**
> 7. **`scp -P` vs. `ssh -p`**: scp uses a **capital** P for the port.
> 8. **Copying into `/var/www` with `cp -a` on RHEL** and forgetting `restorecon`.
> 9. **Leaving backup copies inside `.d/` directories** with a name that still matches.
> 10. **Naming Ubuntu cron scripts `*.sh`** in `cron.daily`.
> 11. **Copying a live database or VM disk** and calling it a backup.
> 12. **Assuming a copy worked** without verifying it (`diff -r`, checksums).

**Practice:**

- [ ] `scp` a file and a directory from RHEL to Ubuntu and back (use `-P` if SSH runs on another port)

---

## 13. Self-Check Questions

> [!question]- 1. What does `cp -a` preserve that `cp -r` doesn't?
> Owner/group (as root), exact permissions, timestamps, hard links, ACLs/xattrs/SELinux labels, and symlinks given directly as the source.

> [!question]- 2. With plain `cp`, what permissions and owner does the new file get?
> The owner is **you**, and the permissions are the source's mode filtered by your umask. If the destination already existed, it keeps its own mode.

> [!question]- 3. How do you copy a directory's contents, including hidden files, into another directory?
> `cp -a src/. dst/` or `rsync -a src/ dst/`.

> [!question]- 4. What's the difference between `rsync -a app dst/` and `rsync -a app/ dst/`?
> Without the trailing slash, rsync copies the directory itself (`dst/app/`). With it, rsync copies only the contents into `dst/`.

> [!question]- 5. Why run `rsync --delete` with `-n` first?
> `-n` is a dry run: it shows what would be deleted or copied without doing it. A wrong path with `--delete` can wipe the destination.

> [!question]- 6. What do `-H`, `-A`, and `-X` add to `rsync -a`?
> Hard links, ACLs, and extended attributes (including SELinux labels and file capabilities).

> [!question]- 7. What is a reflink copy, and where does it work by default?
> A copy-on-write clone that shares data blocks until modified: instant and space-free. It works on XFS with reflink (the RHEL default) and Btrfs, but not on ext4 (the Ubuntu default).

> [!question]- 8. Which option sets the port for `scp`, and which for `ssh`?
> `scp -P 2222` (capital) vs. `ssh -p 2222` (lowercase). With rsync: `-e "ssh -p 2222"`.

> [!question]- 9. Why can `cp -a` into `/var/www/html` break a website on RHEL, but plain `cp` doesn't?
> `cp -a` keeps the source's SELinux label (e.g. `user_home_t`); plain `cp` applies the destination's default label. Fix with `restorecon -Rv`.

> [!question]- 10. Why is `/etc/nginx/conf.d/api.bak.conf` dangerous, but `api.conf.bak` safe?
> nginx loads `conf.d/*.conf`. `api.bak.conf` still ends in `.conf`, so it's loaded (duplicate config); `api.conf.bak` isn't.

> [!question]- 11. Your `/etc/cron.daily/cleanup.sh` never runs on Ubuntu. Why?
> Ubuntu's `run-parts` ignores file names containing a dot. Rename it to `cleanup`.

> [!question]- 12. How do you check that two directory trees have identical content?
> `diff -r a/ b/`, or `rsync -rnc --delete a/ b/` (no output = identical), or compare checksum lists.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> rsync internals, snapshot-style backups, and low-level copy details.

### A1. How rsync decides what to copy

- By default, rsync skips files whose **size and modification time** match (the "quick check"). `-c` (`--checksum`) compares content instead, which is slower but catches same-size, same-time differences.
- Changed files are sent with the **delta-transfer algorithm**: only changed blocks travel over the network. For **local** copies, rsync uses `--whole-file` automatically, since deltas don't help on a local disk.
- `--itemize-changes` (`-i`) explains every action: `>f.st......` means a file sent because its size and time changed. It's great for audits and dry runs.
- `--inplace` updates files in place (useful for huge VM images and append-only logs), but a reader may see a half-updated file. The default writes a temp file and renames it (atomic per file; see [[Moving Files / Directories]]).

### A2. rsync filters in depth

```bash
rsync -av --include='*/' --include='*.conf' --exclude='*' /etc/ /backup/etc-confs/   # only .conf files, keeping dirs
rsync -av --filter='merge rsync-filter.txt' src/ dst/
rsync -av --delete-excluded --exclude='cache/' src/ dst/    # also delete excluded items on the dest
rsync -a --max-size=100M --min-size=1k src/ dst/
```
The **first matching rule wins**. The `--include='*/'` line keeps rsync descending into directories.

### A3. Snapshot-style backups with `--link-dest`

```bash
TODAY=/backups/$(date +%F)
rsync -aHAX --delete --link-dest=/backups/latest /data/ "$TODAY/"
ln -sfn "$TODAY" /backups/latest
```
Unchanged files are **hard-linked** to the previous snapshot, so each daily folder looks like a full copy, but only changed files use new space (see [[Soft Links / Hard Links]]). You'll find this pattern in many company scripts and tools (`rsnapshot`). Caveats: hard links only work within one filesystem, metadata-only changes still create new copies, and deleting old snapshots must not break the chain (it doesn't: hard links are independent).

### A4. rsync daemon mode and `rsync://`

`rsync` can run as a service (`rsyncd`, port 873) serving "modules" without SSH. It's used for package mirrors (e.g. distribution mirrors) and legacy backup setups. It's **unencrypted** by default, so only use it on trusted networks or for public data. On RHEL, SELinux has booleans for it (`rsync_full_access`, `rsync_export_all_ro`).

### A5. Copying with progress and throttling

- `rsync --info=progress2` gives one overall progress line
- `pv` shows a progress bar for streams: `pv big.img > /mnt/backup/big.img` or `tar -cf - dir | pv | ssh host 'tar -xf - -C /dst'`
- `ionice -c3 nice -n19 rsync ...` reduces the impact on a busy production server
- The `progress` tool can show the progress of an already-running `cp`/`mv`

### A6. Special files and odd cases

- `cp -a` copies device files and FIFOs as special files (root only), while `rsync -a` includes `-D` (devices + specials). Neither copies sockets meaningfully.
- Copying **from** `/proc` or `/sys` gives odd results (zero-size files with dynamic content). Read them instead of copying.
- Files changing during a copy (logs, DBs): rsync warns `file has vanished` or `file changed as we read it`. That's harmless for logs, but **not** for databases.
- Very long paths or odd file names (newlines, invalid UTF-8): `rsync` and `cp` handle them. Scripts parsing `ls` don't (use `find -print0`; see [[Moving Files / Directories]]).
- **Case-insensitive destinations** (some network shares, macOS/Windows file systems): `File.txt` and `file.txt` collide.

### A7. `cp` internals worth knowing

- Since coreutils 9, `cp` uses `copy_file_range()`, which allows **server-side copies** on NFS 4.2/SMB and reflinks on supported filesystems. It's much faster for big files on modern storage.
- `cp --preserve=xattr,context,links,mode,ownership,timestamps` picks exactly what to keep. `--no-preserve=mode,ownership` drops it (e.g. when copying out of a container or a tarball with odd owners).
- `cp -l` creates **hard links** instead of copies, and `cp -s` creates **symlinks**: quick ways to build link trees.
- `cp -x` (`--one-file-system`) stays on one filesystem, like `rsync -x`. Use it when copying `/` to avoid descending into `/proc`, `/sys`, or mounted volumes.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Copy a file / into a dir | `cp f new` · `cp f dir/` |
| Copy a directory | `cp -r dir new` (`-T`: never copy into an existing dir) |
| Backup copy, keep everything | `sudo cp -a src dst` |
| Timestamped config backup | `sudo cp -a f f.bak.$(date +%F_%H%M%S)` |
| Don't overwrite / ask / backup | `cp -n` · `cp -i` · `cp --backup=numbered` |
| Contents incl. dotfiles | `cp -a src/. dst/` · `rsync -a src/ dst/` |
| Instant clone (XFS/Btrfs) | `cp --reflink=auto big big.clone` |
| Sparse-aware | `cp --sparse=always` · `rsync -S` |
| Sync with progress/resume | `rsync -avhP src/ dst/` |
| Mirror (dry run first!) | `rsync -avhn --delete src/ dst/` → then without `-n` |
| Full fidelity | `sudo rsync -aHAX src/ dst/` |
| Remote | `rsync -avzP src/ user@host:/dst/` · `-e "ssh -p 2222"` |
| One-off remote copy | `scp f user@host:/path/` · `scp -P 2222` · `scp -r dir host:/p/` |
| Interactive transfer | `sftp user@host` |
| Verify | `diff -r a b` · `rsync -rnc --delete a/ b/` · `sha256sum` |
| Fix SELinux labels after copy (RHEL) | `sudo restorecon -Rv /dest` |
| Disabled configs | Keep them **outside** `.d/` dirs, or use a non-matching suffix (`.disabled`) |

---

## Connections
- **Parent:** [[04 - Working with Files]]
- **Sibling Sub-Nodes:** [[File Permissions]], [[Archiving and Compressing]], [[Soft Links / Hard Links]]
- **Related Spine Notes:** [[Moving Files / Directories]], [[01 - Navigation Basics]], [[11 - Disks and Filesystems]], [[SSH & Tunneling|SSH]]
