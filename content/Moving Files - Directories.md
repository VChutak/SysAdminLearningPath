---
title: "Moving Files / Directories"
parent: "[[01 - Navigation Basics]]"
status: sub-node
difficulty: easy
aliases:
  - "Moving Files - Directories"
tags: [devops, linux, mv, rename, rsync, atomic-operations, filesystems, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Moving Files / Directories

**Parent:** [[01 - Navigation Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Moving or renaming data on Linux looks simple (`mv src dst`). Under the hood, though, it behaves completely differently depending on whether the source and destination are on the **same filesystem** or **different filesystems**. Knowing this, plus a few defensive habits, prevents overwritten configs, half-copied files, and "where did my directory go?" moments in production.

> [!abstract] What you will be able to do after this note
> - Move and rename files and directories with `mv`
> - Avoid the classic mistakes: silent overwrites, moving a directory *into* another by accident, missing hidden files
> - Use safety flags (`-i`, `-n`, `-b`, `-v`, `-t`, `-T`)
> - Rename many files at once safely, on both **RHEL** and **Ubuntu** (their `rename` commands are different!)
> - Know when `mv` is instant and when it is a slow copy, and when to use `rsync` instead
> - Replace a live config file safely, including the **SELinux** trap on RHEL

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create, delete, copy, and move files and directories*; also SELinux context behavior when moving files |
> | **CompTIA Linux+ (XK0-006)** | **2.1** Files and directories. Topics: System Management domain: file and directory operations |
> | **LPIC-1 (v5.0)** | **103.3** Perform basic file management. Topics: `mv`, globbing |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

---

## 0. Set Up a Safe Practice Area

Never practice `mv` on real system files. Create a sandbox in your home directory on **both** VMs:

```bash
mkdir -p ~/lab/move/{src,dst,archive}
cd ~/lab/move
touch src/report.txt src/notes.txt src/.hidden.conf src/photo1.jpeg src/photo2.jpeg
mkdir -p src/project/docs
ls -lA src
```

Everything below can be run inside `~/lab/move`. If you break something, `rm -rf ~/lab/move` and run the block again.

---

## 1. `mv` Basics: Move and Rename Are the Same Thing

> [!model] Mental model: on one filesystem, mv only rewrites a label
> Inside one filesystem, `mv` does not touch the data: it removes the name from one directory and adds it to another, which is why moving a 50 GB file is instant and keeps its inode. Across filesystems that is impossible, so `mv` quietly **copies, then deletes** the original: slow, and interrupted halfway it can leave two partial copies. Check with `df` whether source and target are on the same filesystem before moving anything large.

Linux has **no separate "rename" command for a single file**. Renaming is just moving a file to a new name in the same directory.

```bash
mv report.txt summary.txt          # RENAME in the same directory
mv summary.txt archive/            # MOVE into another directory (keeps the name)
mv notes.txt archive/notes-old.txt # MOVE and RENAME in one step
mv project/ archive/               # Directories move the same way (no -r needed!)
mv a.txt b.txt c.txt archive/      # Move several files: the LAST argument must be a directory
mv *.jpeg archive/                 # Move everything matching a pattern (glob)
```

> [!note] `mv` vs. `cp` with directories
> `cp` needs `-r` to copy a directory. `mv` does **not** need `-r`; it moves directories as-is.

### Syntax rule to remember

```text
mv [options] SOURCE DESTINATION
mv [options] SOURCE1 SOURCE2 ... DIRECTORY
```

- If DESTINATION is an **existing directory**, the source goes **inside** it.
- If DESTINATION **doesn't exist**, the source is **renamed** to that name.
- If DESTINATION is an **existing file**, it gets **overwritten without warning** (unless you use a safety flag).

> [!danger] `mv` overwrites silently by default
> `mv new.conf app.conf` destroys the old `app.conf` with **no prompt and no undo**. There is no Recycle Bin on a server. This is the #1 reason to learn the flags in section 3.

### Hidden files are not matched by `*`

```bash
mv src/* dst/       # moves report.txt, photo1.jpeg ... but NOT .hidden.conf!
ls -A src           # .hidden.conf is still here
```
To move a directory's full contents, including dotfiles, the simplest correct way is to move the **directory itself**, or see the Advanced section (`shopt -s dotglob`).

**Practice:**

Do these in `~/lab/move` on **both** VMs.

- [ ] Rename a file, move it into a directory, then move and rename it in one command
- [ ] Move a whole directory with `mv` (notice: no `-r`)
- [ ] Run `mv src/* dst/`, then `ls -A src`. Which file was left behind and why?

---

## 2. Permissions: What You Need to Move a File

This surprises beginners: to move or rename a file, you need permission on the **directories**, not on the file itself.

| You need | On which object |
| :--- | :--- |
| **Write + execute** (`wx`) | The **source** directory (you are removing an entry from it) |
| **Write + execute** (`wx`) | The **destination** directory (you are adding an entry to it) |
| Nothing special | The file itself (for a same-filesystem move) |

```bash
mv /etc/hosts ~/        # mv: cannot move '/etc/hosts' to '/home/deploy/hosts': Permission denied
sudo mv /etc/myapp.conf.old /root/   # system dirs need sudo
```

> [!note] The sticky bit on `/tmp`
> `/tmp` lets everyone create files, but its **sticky bit** (the `t` in `drwxrwxrwt`) means you can only move or delete **your own** files there, even though the directory is world-writable. Permissions are covered in [[04 - Working with Files]].

---

## 3. Essential `mv` Flags & Defensive Habits

```bash
# -i  Interactive: ask before overwriting an existing file
mv -i nginx.conf /etc/nginx/nginx.conf
# mv: overwrite '/etc/nginx/nginx.conf'? (y/n)

# -n  No-clobber: NEVER overwrite; quietly skips if the destination exists
mv -n incoming-logs.tar.gz /var/backups/

# -b  Backup: keep the old destination as name~ before overwriting
mv -b new-config.yaml /etc/app/config.yaml
# result: config.yaml (new) + config.yaml~ (old)
mv --backup=numbered new-config.yaml /etc/app/config.yaml   # config.yaml.~1~, .~2~ ...

# -u  Update: move only if the source is NEWER than the destination (or dest missing)
mv -u ./build/*.whl /srv/pypi/packages/

# -v  Verbose: print every action (great for audit trails in scripts and tickets)
mv -v /var/log/app/*.gz /mnt/archive/2026-11/
# renamed '/var/log/app/app.log.1.gz' -> '/mnt/archive/2026-11/app.log.1.gz'

# -f  Force: overwrite without asking (overrides an earlier -i, e.g. from an alias)
mv -f app.conf.tmp app.conf
```

> [!tip] Recommended habit for beginners
> Use **`mv -iv`** interactively. You get a prompt before overwrites and a printout of what happened. Many admins add `alias mv='mv -i'` to their own `~/.bashrc`.

> [!warning] Day-to-day: RHEL root already has `mv -i`
> On **RHEL**, root's `~/.bashrc` contains `alias mv='mv -i'` (and the same for `cp` and `rm`), so root gets prompted. On **Ubuntu** there is no such alias, so the same command overwrites silently. As covered in [[Basic Commands]], check with `type mv` and never rely on the alias.

> [!note] Modern spelling of `-n` and `-u`
> Newer GNU coreutils (9.3+, e.g. current Ubuntu and RHEL 10) add clearer long options: `--update=none` (same as `-n`), `--update=older` (same as `-u`), and on 9.5+ `--update=none-fail` (refuse **and report an error** if the destination exists, which is better for scripts). Older systems such as **RHEL 9 (coreutils 8.32)** don't have these, so `-n`/`-u` remain the portable choice.

**Practice:**

- [ ] Use `mv -v` and read its output

---

## 4. Trailing Slashes & Directory Pitfalls (Common Production Bugs!)

The **same command** does different things depending on whether the destination already exists:

| Command | Destination `/opt/backup` does NOT exist | Destination `/opt/backup` ALREADY exists (directory) |
| :--- | :--- | :--- |
| **`mv /opt/app /opt/backup`** | Renames `/opt/app` → `/opt/backup` | Moves it **inside**: `/opt/backup/app` (!) |
| **`mv report.txt /opt/backup/`** (file + trailing `/`) | **Fails** (`Not a directory`) ✓ protects you | Moves into `/opt/backup/report.txt` |
| **`mv report.txt /opt/backup`** (file, no `/`) | Renames the file to a **file** called `backup` (!) | Moves into `/opt/backup/report.txt` |
| **`mv -T /opt/app /opt/backup`** | Renames `/opt/app` → `/opt/backup` | Replaces it only if `/opt/backup` is **empty**; otherwise fails (`Directory not empty`) |

> [!example] The "where did my directory go?" bug
> You run the same deploy step twice: `mv /opt/app-new /opt/app`.
> - 1st run: `/opt/app` doesn't exist → rename ✓
> - 2nd run: `/opt/app` exists → you now have `/opt/app/app-new`
>
> Fix: use `mv -T` ("treat destination as a normal name, never go inside"), or check first.

> [!tip] Habit: end directory destinations with `/`
> When you mean "put this **into** a directory", write the trailing slash: `mv report.txt /var/archive/`. If the directory is missing or misspelled, `mv` errors out instead of silently creating a file named `archive`.

> [!tip] Defensive flag for scripts: `mv -t <target_dir> <sources...>`
> When moving files dynamically inside [[17 - Shell Programming]] scripts or with `find -exec`, put the target directory first with **`-t`** (`mv -t /var/archive/ file1 file2`). If `/var/archive/` doesn't exist or is a regular file, `mv -t` fails immediately instead of accidentally renaming `file1` to `file2`.
> ```bash
> find /var/log/app -name '*.gz' -mtime +30 -exec mv -t /mnt/archive/ {} +
> ```

**Practice:**

- [ ] Reproduce the table in section 4: run `mv dirA dirB` when `dirB` doesn't exist, then again when it does. Where did `dirA` end up?
- [ ] Try `mv file.txt nonexistent/` (with slash) vs. `mv file.txt nonexistent` (without). Compare results
- [ ] Use `mv -t dst/ file1 file2` and `mv -T dirA dirB`
- [ ] Run `stat -c '%i %n' file1`, then `mv file1 file2`, then `stat -c '%i %n' file2`: same inode

---

## 5. Same Filesystem vs. Different Filesystem (Why `mv` Is Sometimes Instant, Sometimes Slow)

A **filesystem** is a formatted area of storage that is **mounted** at a directory (e.g. `/`, `/home`, `/var`, a USB drive at `/mnt/usb`). One server often has several. See [[11 - Disks and Filesystems]].

```bash
df -hT /etc /home /tmp /dev/shm      # which filesystem is each path on?
findmnt -T /var/log                  # which mount contains this path?
```

### Case A: Same filesystem → instant "rename"

Moving `/home/deploy/app.conf` to `/home/deploy/configs/app.conf` (both on the same filesystem):
1. Linux makes a single **`rename()` system call**.
2. **No data is copied.** Only the directory entry (the "name tag") changes.
3. The file keeps the **same inode number**, permissions, owner, and timestamps.
4. It is **atomic**: any program opening the destination sees either the complete old file or the complete new one, never something half-written.

A 50 GB file moves in milliseconds.

### Case B: Different filesystems → copy, then delete

Moving `/tmp/large-dump.sql` to `/mnt/data/large-dump.sql` (different mounts):
1. `rename()` fails with `EXDEV` ("Invalid cross-device link").
2. `mv` **silently falls back** to: copy every byte → new inode at the destination → delete the source.
3. It takes as long as a copy, and it is **not atomic**.
4. If it is interrupted (`Ctrl+C`, SSH drop, disk full), the source is still intact, but the **destination is a partial, truncated file** that looks real.

> [!warning] For big cross-filesystem moves, use `rsync`
> ```bash
> rsync -a --partial --progress --remove-source-files /tmp/large-dump.sql /mnt/data/
> ```
> - `-a` keeps permissions, timestamps, symlinks (and ownership when run as root)
> - `--partial` keeps a partial file, so re-running **resumes** instead of starting over
> - `--progress` shows speed and remaining time
> - `--remove-source-files` deletes each source file **only after** it transferred successfully. Empty source *directories* are left behind; remove them afterwards
>
> Run long transfers inside **`tmux`** (or `screen` on older hosts) so an SSH disconnect doesn't kill them. `rsync` is not always on minimal installs: `sudo dnf install rsync` / `sudo apt install rsync`.

> [!note] Is `/tmp` a separate filesystem?
> It depends on the distro and version: Fedora and recent Debian put `/tmp` on **tmpfs** (RAM); RHEL 9 and older Ubuntu keep it on disk. Don't guess: check with `findmnt /tmp`. **`/dev/shm`** is tmpfs on both RHEL and Ubuntu, so it's the reliable choice for the cross-filesystem experiment in the checklist.

**Practice:**

- [ ] Run `df -hT ~ /dev/shm` to confirm they're different filesystems, then move a file to `/dev/shm` and compare the inode number (it changes because the file was copied)
- [ ] Create a 1 GB test file (`fallocate -l 1G big.img`) and move it within your home dir (instant), then to `/dev/shm` (slower). Use `time mv ...` to compare. Delete it afterwards

---

## 6. Batch Renaming Multiple Files Safely

`mv` renames **one** thing at a time (it can't do "change every `.jpeg` to `.jpg`"). Your options:

### Method 1: Bash loop (works on every distro, nothing to install)

```bash
# Step 1: PREVIEW with echo, which prints the commands without running them
for f in /etc/nginx/conf.d/*.conf.bak; do
  [ -e "$f" ] || continue          # skip if the glob matched nothing
  echo mv -v -- "$f" "${f%.bak}"
done

# Step 2: if the preview looks right, remove 'echo' and run again
for f in /etc/nginx/conf.d/*.conf.bak; do
  [ -e "$f" ] || continue
  mv -v -- "$f" "${f%.bak}"
done
```

What the pieces mean:
- `"$f"`: **always quote** variables, so filenames with spaces stay as one argument
- `${f%.bak}`: the value of `f` with `.bak` cut off the **end** (`app.conf.bak` → `app.conf`)
- `--`: "end of options", so a file named `-weird.txt` isn't mistaken for a flag
- `[ -e "$f" ] || continue`: if no files match, Bash leaves the literal `*.conf.bak`; this skips it

Another common pattern, changing an extension:
```bash
for f in *.jpeg; do [ -e "$f" ] || continue; mv -v -- "$f" "${f%.jpeg}.jpg"; done
```

### Method 2: The `rename` command (different on each distro!)

| | **Ubuntu** | **RHEL** |
| :--- | :--- | :--- |
| Implementation | Perl `rename` (aka `file-rename`) | `util-linux` rename |
| Installed by default? | No: `sudo apt install rename` | Yes |
| Syntax | Perl regex: `rename 's/OLD/NEW/' files` | Literal text: `rename OLD NEW files` |
| Dry run | `rename -n 's/\.jpeg$/.jpg/' *.jpeg` | `rename -n .jpeg .jpg *.jpeg` (`-n`/`--no-act`) |
| Run | `rename -v 's/\.jpeg$/.jpg/' *.jpeg` | `rename -v .jpeg .jpg *.jpeg` |

> [!warning] Check which `rename` you have before using it on an unfamiliar server
> `rename --version` tells you: the util-linux version prints `rename from util-linux 2.x`. Running Perl syntax on the util-linux version (or vice versa) does nothing or renames the wrong thing. On Ubuntu, the util-linux variant is also available as **`rename.ul`**. util-linux `rename` replaces only the **first** match in each name.

> [!tip] Always dry-run first
> Whatever tool you use, **preview** (`echo`, `-n`) before running a batch rename. One wrong pattern can rename hundreds of files, and there is no undo.

> [!note] Modern helpers you may meet on workstations
> `vidir` (from the `moreutils` package) opens a list of filenames in your editor: edit the names, save, and they're renamed. `mmv` does pattern moves. They're handy on your own machine; on servers and in exams, stick with loops and `rename`.

---

> [!lab] Lab `moving-files-batch`: Move and rename a messy batch
> In `/srv/photos`: move the `.JPG` photos at the top level (their names have spaces) into a new `/srv/archive/2026/` with names unchanged, but leave the one in `sub/` alone. Rename `notes.TXT` to `notes.txt`. Move the file called `-draft.txt` into `/srv/archive/`.
>
> ```bash
> lab setup moving-files-batch
> lab shell
> lab check moving-files-batch
> ```
>
> - [ ] Lab `moving-files-batch` passed

**Practice:**

- [ ] Rename `photo*.jpeg` → `.jpg` with a Bash loop, previewing with `echo` first

## 7. Safely Replacing a Live Config File (Atomic Update)

**Don't** overwrite a live config directly (`cat > /etc/nginx/nginx.conf`, or editing in place over a slow link). A service reading the file mid-write, or your SSH session dying, can leave a broken file.

The safe pattern:

```bash
# 1. Keep a backup
sudo cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak-$(date +%F)

# 2. Write the new version to a temp file on the SAME filesystem (same directory = guaranteed)
sudo cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.tmp
sudo vi /etc/nginx/nginx.conf.tmp          # or: sudo nano ...

# 3. Validate before switching
sudo nginx -t -c /etc/nginx/nginx.conf.tmp

# 4. Atomically swap it into place (same filesystem → instant rename)
sudo mv -f /etc/nginx/nginx.conf.tmp /etc/nginx/nginx.conf

# 5. RHEL only: make sure the SELinux label is correct (harmless if it already is)
sudo restorecon -v /etc/nginx/nginx.conf

# 6. Reload the service
sudo systemctl reload nginx
```

Why `cp -a` in step 2: the temp file starts with the **same owner, permissions** (and on RHEL, the correct SELinux label), so the swapped-in file looks exactly like the old one.

> [!danger] The RHEL SELinux trap: `mv` keeps the label, `cp` doesn't
> On RHEL, every file has an SELinux label (context).
> - **`cp`** creates a new file, which gets the **destination directory's** default label ✓
> - **`mv`** (same filesystem) **keeps the original label** from where the file was created (!)
>
> If you create `index.html` in your home directory and `mv` it into `/var/www/html/`, it keeps the `user_home_t` label. Apache is then **denied** access and serves **403 Forbidden**, even though `ls -l` permissions look perfect.
> ```bash
> ls -Z /var/www/html/index.html        # unconfined_u:object_r:user_home_t:s0  ← wrong
> sudo restorecon -v /var/www/html/index.html
> ls -Z /var/www/html/index.html        # system_u:object_r:httpd_sys_content_t:s0  ← fixed
> ```
> This is a **classic RHCSA scenario**. Ubuntu uses AppArmor, which works on paths, so this specific problem doesn't occur there.

> [!warning] Files with dedicated editors: don't `mv` over them
> - `/etc/sudoers` → use **`sudo visudo`** (it validates syntax; a broken sudoers can lock you out of sudo)
> - `/etc/passwd`, `/etc/group` → use `useradd`/`usermod` (or `vipw`/`vigr`)
> - crontabs → use `crontab -e`

**Practice:**

- [ ] Do the atomic config swap from section 7 on a test file (or nginx if installed)
- [ ] **RHEL:** create `~/index.html`, `sudo mv` it to `/var/www/html/` (install `httpd` first), compare `ls -Z` before and after `sudo restorecon -v`. Then repeat using `sudo cp` and see that the label is correct immediately

---

## 8. Moving Files That Are In Use (Logs!)

When a program has a file **open**, it holds the file's **inode**, not its name. If you `mv` a log file on the same filesystem:

```bash
sudo mv /var/log/myapp/app.log /var/log/myapp/app.log.old
ls /var/log/myapp/        # app.log is gone... but the app is STILL writing into app.log.old!
```

The app keeps writing to the renamed file until it **reopens** its log, usually after `systemctl reload myapp` (or a `SIGHUP` signal). This is exactly what **logrotate** handles for you: it renames the log and then tells the service to reopen it (or, with `copytruncate`, copies and truncates instead).

> [!tip] Day-to-day
> "I moved the log but the disk is still filling up" → the process still holds the old file. Find it with `sudo lsof | grep deleted` (for deleted files) or check what the process has open with `sudo lsof -p <PID>`. On modern systemd services, many apps log to the **journal** (`journalctl -u myapp`) instead of files.

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `mv -i` alias for root | Yes (`/root/.bashrc`) | No |
| `rename` command | util-linux, literal: `rename .jpeg .jpg *` | Perl (install `rename`): `rename 's/\.jpeg$/.jpg/' *` |
| Label/security after `mv` | SELinux label **travels with the file** → `restorecon` | AppArmor is path-based; no relabel needed |
| `rsync` installed | Usually; install with `dnf` if missing | Usually; install with `apt` if missing |
| coreutils version | RHEL 9: 8.32 (no `--update=none`); RHEL 10: newer | Current LTS: 9.x |
| `/tmp` on tmpfs? | Check `findmnt /tmp` | Check `findmnt /tmp` |

> [!note] Ubuntu's coreutils is changing
> Recent Ubuntu releases have started shipping **uutils**, a Rust rewrite of coreutils, as the default `mv`, `cp`, `ls`, etc. It aims to behave like GNU, but rare edge-case differences in flags or messages exist. If something behaves oddly, `mv --version` tells you which implementation you're running.

**Practice:**

- [ ] On RHEL: `rename -n .jpeg .jpg *.jpeg`, then run it for real
- [ ] On Ubuntu: install `rename`, then `rename -n 's/\.jpeg$/.jpg/' *.jpeg`, then run it for real
- [ ] Run `rename --version` on both and note the difference

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `mv` of huge files between disks or over NFS | `rsync -a --partial --progress --remove-source-files` | Resumable, shows progress, deletes the source only on success |
| `scp` to move files between servers, then `rm` | `rsync -a` over SSH (`rsync -a src/ user@host:/dst/`) | Resumable, only transfers differences. Modern `scp` uses the SFTP protocol internally anyway |
| Editing live configs in place | Temp file + validate + `mv` (section 7), or config management (**Ansible**'s `template`/`copy` modules do this atomically and can validate with `validate:`) | No half-written files; repeatable |
| `ln -sf new current` to switch releases | `ln -sfn` to a temp link + **`mv -Tf`** (Advanced A3) | `ln -sf` alone briefly removes the link, so it isn't atomic |
| Two different `rename` tools | Check `rename --version`, or just use a Bash loop | Avoid wrong-syntax surprises |
| Hand-moving old logs to archive | `logrotate` / `journald` retention | Handles reopening logs and compression |

**Practice:**

- [ ] Move a file across filesystems with `rsync -a --partial --progress --remove-source-files`

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Silent overwrite**: `mv new.conf app.conf` replaces app.conf forever. Use `-i`, `-n`, or `-b`.
> 2. **Moving a directory *into* another by accident** when the destination already exists. Use `-T`, or check with `ls -ld dest` first.
> 3. **Destination typo**: `mv report.txt /var/archvie` creates a file named `archvie` in `/var`. End directory targets with `/`.
> 4. **Forgetting hidden files**: `mv dir/* other/` leaves dotfiles behind.
> 5. **Unquoted variables in loops**: `mv $f ...` breaks on spaces. Always write `"$f"`.
> 6. **Batch renaming without a dry run.**
> 7. **Using `mv` for a huge cross-disk transfer over a flaky SSH session**: use `rsync` inside `tmux`.
> 8. **On RHEL, moving web/content files from home dirs without `restorecon`** → 403 errors.
> 9. **Using the wrong `rename` syntax** for the distro you're on.

**Practice:**

- [ ] Create two files with different content, then try `mv -i`, `mv -n`, and `mv -b`. Inspect the results (and the `~` backup) with `ls -l` and `cat`

---

## 12. Self-Check Questions

> [!question]- 1. How do you rename a file in Linux?
> With `mv`: `mv oldname newname`. There's no separate command for renaming a single file.

> [!question]- 2. `/opt/backup` already exists as a directory. What does `mv /opt/app /opt/backup` do?
> It moves `app` **inside** it: `/opt/backup/app`. To rename/replace instead, use `mv -T` (works only if `/opt/backup` is empty).

> [!question]- 3. What is the difference between `mv -n` and `mv -i`?
> `-n` never overwrites and doesn't ask. `-i` asks you before each overwrite.

> [!question]- 4. Why is moving a 50 GB file sometimes instant and sometimes very slow?
> On the same filesystem, `mv` just renames (no data copied). Across filesystems, it must copy every byte and then delete the source.

> [!question]- 5. A cross-filesystem `mv` was interrupted. What state are the files in?
> The source is still intact, but the destination may be a **partial** file. Delete the partial file and redo the move, preferably with `rsync --partial`.

> [!question]- 6. Why does `mv dir/* other/` not move everything?
> The `*` glob doesn't match hidden files (names starting with `.`).

> [!question]- 7. What does `${f%.bak}` do?
> It returns the value of `$f` with `.bak` removed from the end.

> [!question]- 8. You `mv`'d an HTML file from your home dir to `/var/www/html` on RHEL and Apache returns 403. Permissions look fine. Why, and what's the fix?
> `mv` kept the file's original SELinux label (`user_home_t`). Run `sudo restorecon -v /var/www/html/index.html`.

> [!question]- 9. What permissions do you need to rename a file?
> Write and execute permission on the **directory** that contains it (and on the destination directory, if different). Permissions on the file itself don't matter for a same-filesystem move.

> [!question]- 10. You renamed `app.log` but the app keeps writing to the renamed file. Why?
> The process has the file open by inode, not by name. It continues writing until it reopens its log (usually after a reload/`SIGHUP`).

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> These details matter for scripting, deployments, and troubleshooting. Come back to them later.

### A1. What `rename()` guarantees, and what it doesn't

- `rename(2)` is atomic **for the name**: a reader sees the old file or the new one, never a mix. When it replaces an existing file, the old file's inode lives on for processes that already have it open.
- Atomicity is **not durability**. After a crash, a freshly written temp file might not be on disk yet. Robust tools write the temp file, call `fsync()` on it, rename it, then `fsync()` the directory. `mv` doesn't do the fsync for you; for critical data, tools like `install`, Ansible, or application code handle it. `sync` forces it manually.
- The temp file must be on the **same filesystem** as the target, which is why we create it in the **same directory**, not in `/tmp`.
- Replacing a file this way gives the path a **new inode**. Hard links to the old file still point at the old content, and some tools that watch inodes (inotify watchers, some config reloaders) need to re-watch the path. Editors like `vim` handle this through their `backupcopy` setting.
- Bind mounts: a file bind-mounted on its own (e.g. a Docker/Kubernetes single-file mount) **can't be replaced by rename**; you'll get `Device or resource busy`. The atomic-swap pattern works on directories, not single-file mounts.

### A2. What a cross-filesystem `mv` preserves

GNU `mv` falling back to copy behaves like `cp -a`: it preserves mode, timestamps, and symlinks, and also ownership **when run as root**. As a normal user, files become owned by you. Extended attributes and ACLs are preserved when the destination filesystem supports them. SELinux: `mv` tries to keep the label; `mv -Z` sets the **destination's default** label instead (RHEL), which is an alternative to running `restorecon` afterwards.

### A3. Atomic symlink swaps for zero-downtime releases

Deploy tools stage each release in its own directory and point a `current` symlink at the live one:

```bash
# releases/2026-11-27-a4f1c is the new release
ln -sfn releases/2026-11-27-a4f1c /srv/app/current.tmp   # create a NEW temp link
mv -Tf /srv/app/current.tmp /srv/app/current             # atomically replace the old link
readlink -f /srv/app/current                             # verify
```
- `ln -s`: symbolic link; `-f`: replace if it exists; `-n`: don't follow an existing link that points to a directory
- `mv -T`: treat `current` as a name to **replace**, not a directory to move **into** (without `-T`, `mv` would follow the symlink and drop `current.tmp` inside the old release directory!)
- Running `ln -sfn` directly on `current` unlinks it and then creates it again, which leaves a tiny gap where it doesn't exist. The rename is the atomic step.
- Rollback = point the link back at the previous release using the same two commands.

### A4. Swapping two paths atomically: `mv --exchange`

Newer GNU coreutils (9.5+) offers `mv --exchange a b`, which uses `renameat2(RENAME_EXCHANGE)` to swap two files or directories in one atomic step (e.g. swapping a whole `config/` directory). It's not available on RHEL 9 or older Ubuntu, and not on every filesystem. Know it exists, and check `mv --help` before relying on it.

### A5. Moving every entry, including dotfiles

```bash
shopt -s dotglob nullglob     # make * match dotfiles; make empty globs expand to nothing
mv -t /dst/ /src/*
shopt -u dotglob nullglob     # turn them back off
```
Avoid `mv /src/.* /dst/`: in older Bash versions, `.*` also matches `.` and `..`.

### A6. Robust bulk moves with `find`

```bash
# Archive .gz logs older than 30 days, handling any filename safely
find /var/log/app -type f -name '*.gz' -mtime +30 -print0 \
  | xargs -0 -r mv -v -t /mnt/archive/

# Same thing without xargs
find /var/log/app -type f -name '*.gz' -mtime +30 -exec mv -v -t /mnt/archive/ {} +
```
`-print0` / `-0` separate names with a NUL byte, so names with spaces or newlines are safe. `-r` (GNU xargs) avoids running `mv` with no files. Always run the `find` part alone first to see what matches.

### A7. Resolving name collisions during batch moves

When flattening files from many directories into one, names can collide. Options:
- `mv --backup=numbered` keeps every version (`file.~1~`, `file.~2~`)
- `mv -n` plus a later check for leftovers: anything still in the source collided
- Include a unique part in the new name: `mv -- "$f" "/dst/$(basename "$(dirname "$f")")-$(basename "$f")"`

### A8. Network filesystems and containers

- **NFS/SMB**: `rename` is atomic within the same export, but caching on other clients can show stale content for a moment. Moving between two different exports is always copy+delete.
- **Containers (overlayfs)**: renaming a *directory* that came from a lower image layer is handled by "redirect" or a copy-up, depending on kernel settings. It can fail with `EXDEV` or be slow inside containers. That's why some tools inside containers fall back to copying.
- **Btrfs / ZFS**: moving between subvolumes/datasets is a **cross-filesystem** move (copy+delete), even though they share the same disk pool.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Rename | `mv old new` |
| Move into a dir | `mv file dir/` |
| Move several files | `mv a b c dir/` or `mv -t dir/ a b c` |
| Ask before overwrite | `mv -i` |
| Never overwrite | `mv -n` |
| Keep a backup of overwritten file | `mv -b` / `--backup=numbered` |
| Show what happened | `mv -v` |
| Replace, never move *into* | `mv -T src dst` |
| Big/cross-disk move | `rsync -a --partial --progress --remove-source-files src dst/` |
| Batch rename (any distro) | `for f in *.a; do mv -- "$f" "${f%.a}.b"; done` |
| Batch rename RHEL | `rename -n .a .b *.a` |
| Batch rename Ubuntu | `rename -n 's/\.a$/.b/' *.a` |
| Fix SELinux label after mv (RHEL) | `restorecon -v path` |
| Atomic symlink switch | `ln -sfn target cur.tmp && mv -Tf cur.tmp cur` |

---

## Connections
- **Parent:** [[01 - Navigation Basics]]
- **Sibling Sub-Nodes:** [[Basic Commands]], [[Creating & Deleting Files / Dirs]], [[Directory Hierarchy Overview]]
- **Related Spine Notes:** [[04 - Working with Files]], [[11 - Disks and Filesystems]], [[17 - Shell Programming]]
