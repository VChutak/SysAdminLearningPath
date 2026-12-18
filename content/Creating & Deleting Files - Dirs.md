---
title: "Creating & Deleting Files / Dirs"
parent: "[[01 - Navigation Basics]]"
status: sub-node
difficulty: easy
aliases:
  - "Creating - Deleting Files - Dirs"
tags: [devops, linux, mkdir, touch, rm, rmdir, shred, inodes, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Creating & Deleting Files / Dirs

**Parent:** [[01 - Navigation Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Creating files and directories is easy. **Deleting** them safely on a production server takes discipline. Linux has **no Recycle Bin** on servers: `rm` removes the name immediately, and once nothing references the file any more, its disk space is reused. Good sysadmins create things **repeatably** (`mkdir -p`), use **safe temporary files** (`mktemp`), and delete **defensively** (preview first, quote variables, never guess).

> [!abstract] What you will be able to do after this note
> - Create empty files, files with content, and whole directory trees in one command
> - Write to system files correctly with `sudo` (and know why `sudo echo ... > file` fails)
> - Understand default permissions for new files (`umask`)
> - Delete files and directories safely: `rm`, `rmdir`, `find -delete`
> - Avoid the classic "I deleted the wrong thing" disasters
> - Solve the famous **"I deleted a huge log but the disk is still full"** incident
> - Know what is (and isn't) recoverable after deletion

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create, delete, copy, and move files and directories*; *Use input-output redirection (`>`, `>>`, `\|`, `2>`)*; default permissions. Red Hat's training also covers `systemd-tmpfiles` |
> | **CompTIA Linux+ (XK0-006)** | **2.1** Files and directories; **5.2** Hardware, storage and OS issues. Topics: System Management (file operations) and Troubleshooting (disk full, open deleted files) |
> | **LPIC-1 (v5.0)** | **103.3** Perform basic file management; **103.4** Use streams, pipes and redirects. Topics: `touch`, `mkdir`, `rm`, `rmdir`, globbing, redirects |
> | **LFCS** | Essential Commands: Troubleshoot diskspace issues |

---

## 0. Set Up a Safe Practice Area

**Practice deletion only in a sandbox.** Run this on **both** VMs:

```bash
mkdir -p ~/lab/create
cd ~/lab/create
pwd                     # ALWAYS confirm where you are before deleting anything
```

If you make a mess: `cd ~ && rm -rf ~/lab/create && mkdir -p ~/lab/create`.

---

## 1. Creating Files

> [!model] Mental model: a file name is a label; the data goes when the last label and the last user are gone
> A directory is a list of names, each pointing at an inode (the file's data and metadata). `rm` removes a **name**, not the data. The kernel frees the space only when no names point at the inode **and** no process still has the file open. That one rule explains both why hard links survive `rm` and the classic "I deleted the huge log but the disk is still full".

### 1.1 `touch`: empty files and timestamps

```bash
touch notes.txt                    # creates an empty file if it doesn't exist
touch a.txt b.txt c.txt            # several at once
touch file{1..5}.txt               # brace expansion → file1.txt ... file5.txt
touch notes.txt                    # if it EXISTS: content untouched, timestamps updated to "now"
ls -l notes.txt
```

More `touch` options:
```bash
touch -m file                                   # update ONLY modification time
touch -a file                                   # update ONLY access time
touch -r /etc/nginx/nginx.conf nginx.conf.bak   # copy timestamps from a reference file
touch -d "45 days ago" old-test.log             # set a specific time (great for testing cleanup jobs!)
touch -d "2026-01-15 08:30" report.log
```

> [!example] Day-to-day use: marker / flag files
> Scripts often create empty files to signal state, such as `touch /run/myapp/ready` ("startup finished") or `touch /var/lib/myapp/.migrated` ("don't run the migration again"). The file's **existence** is the information.

### 1.2 Redirection: files with content

```bash
echo "Hello" > greeting.txt        # >  CREATE or OVERWRITE (truncate) the file
echo "World" >> greeting.txt       # >> APPEND to the end (creates it if missing)
cat greeting.txt

cat > list.txt                     # type lines, then press Ctrl+D on an empty line to save
> empty.txt                        # creates (or EMPTIES!) a file
```

Multi-line content with a **here-document** (very common in scripts and docs):
```bash
cat > app.conf <<'EOF'
port=8080
log_level=info
EOF
```
The quotes in `<<'EOF'` stop the shell from expanding `$variables` inside the text.

> [!danger] `>` destroys existing content without asking
> `echo "x" > important.conf` wipes the whole file. Double-check `>` vs `>>`. As a safety net in your interactive shell, you can run `set -o noclobber`. After that, `>` refuses to overwrite an existing file, and `>|` forces it.

### 1.3 Writing system files with `sudo`: the classic trap

```bash
sudo echo "nameserver 1.1.1.1" > /etc/resolv.conf
# bash: /etc/resolv.conf: Permission denied
```
Why? The **redirection (`>`) is done by your shell**, which runs as *you*, before `sudo` even starts. Only `echo` ran as root.

The correct ways:
```bash
echo "line" | sudo tee /etc/myapp.conf          # overwrite (tee also prints to screen)
echo "line" | sudo tee -a /etc/myapp.conf       # append
echo "line" | sudo tee /etc/myapp.conf > /dev/null   # overwrite silently

sudo tee /etc/myapp.conf > /dev/null <<'EOF'
key=value
EOF

sudo bash -c 'echo "line" >> /etc/myapp.conf'   # also works
```

### 1.4 Editors

For anything more than a line or two, use an editor:

| Editor | RHEL | Ubuntu | Notes |
| :--- | :--- | :--- | :--- |
| **`vim` / `vi`** | Installed (`vi`; full `vim` via `dnf install vim-enhanced`) | Installed (`vim.tiny`) | Present on almost every server. **Learn the basics for RHCSA** |
| **`nano`** | `sudo dnf install nano` | Installed by default | Beginner-friendly; shortcuts shown at the bottom |

`sudoedit /etc/file` (or `sudo -e`) edits a system file safely: it opens a temp copy in your editor *as you* and writes it back as root.

**Practice:**

Do these in `~/lab/create` on **both** VMs unless noted.

- [ ] Create files with `touch`, `echo >`, `echo >>`, `cat >` (Ctrl+D), and a here-document. Check each with `cat`
- [ ] Run `touch` on an existing file and compare `stat` output before and after
- [ ] Turn on `set -o noclobber`, try `echo x > existing.txt`, then use `>|`. Turn it off with `set +o noclobber`
- [ ] Try `sudo echo test > /etc/lab-test.conf` and read the error. Then do it correctly with `sudo tee`, and remove the file afterwards
- [ ] Create a directory containing only a hidden file. Watch `rmdir` fail, then find the cause with `ls -A`

---

## 2. Creating Directories (`mkdir`)

```bash
mkdir projects                          # one directory
mkdir dir1 dir2 dir3                    # several
mkdir projects/web/css                  # FAILS if projects/web doesn't exist yet
mkdir -p projects/web/css               # -p creates all missing parents
mkdir -p projects/web/css               # run again: no error (-p is "idempotent")
mkdir -pv /srv/orders-api/{bin,config,logs,tmp}   # brace expansion + -v shows what was created
tree projects                           # visualize (install tree if missing)
```

Set permissions at creation time:
```bash
mkdir -m 0750 private
sudo mkdir -p -m 0750 /var/log/orders-api
```

> [!warning] `mkdir -p -m` applies the mode only to the LAST directory
> In `mkdir -p -m 0700 a/b/c`, only `c` gets `0700`. `a` and `b` get the default permissions (from your `umask`). If you need every level restricted, create them separately or use `install -d` (section 4).

> [!note] Brace expansion rules
> No spaces inside the braces: `{bin,config,logs}` works, `{bin, config}` does not. Braces can be nested and combined: `mkdir -p app/{src/{api,ui},tests}`. Preview what a pattern expands to with `echo app/{src/{api,ui},tests}`.

**Practice:**

- [ ] Create `file{1..10}.txt` and a tree with `mkdir -p project/{src/{api,ui},docs,tests}`, then view it with `tree`
- [ ] Run `mkdir -p -m 0700 a/b/c`, then `ls -ld a a/b a/b/c`. Which directories got `0700`?

---

## 3. Default Permissions for New Files (`umask`)

New files don't get random permissions. The system starts from a base and **removes** the bits in your **umask**:

| | Base | umask `0022` | umask `0002` |
| :--- | :--- | :--- | :--- |
| New **file** | `0666` (rw-rw-rw-) | `0644` (rw-r--r--) | `0664` (rw-rw-r--) |
| New **directory** | `0777` (rwxrwxrwx) | `0755` (rwxr-xr-x) | `0775` (rwxrwxr-x) |

```bash
umask          # show your current umask, e.g. 0022 or 0002
umask -S       # symbolic form, e.g. u=rwx,g=rx,o=rx
touch t.txt; mkdir d; ls -ld t.txt d
```

- On both **RHEL and Ubuntu**, root normally has `0022`. Regular users often have `0002`, because each user has their own private group. Always check with `umask` instead of assuming.
- New files are **never executable** by default. You add that with `chmod +x`.
- Permissions are covered fully in [[04 - Working with Files]].

> [!note] RHEL: new files get the right SELinux label automatically
> A file **created** inside a directory inherits that directory's default SELinux label (e.g. a file created directly in `/var/www/html` gets `httpd_sys_content_t`). Problems come from **moving** files in from elsewhere (see [[Moving Files / Directories]]). So when possible, create files where they will live.

**Practice:**

- [ ] Check `umask`, create a file and a directory, and confirm the permissions match the table in section 3
- [ ] **RHEL:** create a file directly in `/var/www/html` (install `httpd`) and check its label with `ls -Z`. It's correct without `restorecon`

---

## 4. Creating Files with Exact Permissions (`install`, `mktemp`)

### `install`: create + set owner + set mode in one command

In scripts, Dockerfiles, and setup docs, `install` replaces the four-step `mkdir`/`cp` + `chmod` + `chown` routine:

```bash
# Directory owned by root, mode 0755 (used in official Docker/apt repo setup instructions)
sudo install -d -m 0755 -o root -g root /etc/apt/keyrings

# Copy a file into place with owner and mode set
sudo install -m 0644 -o root -g root ./myapp.conf /etc/myapp/myapp.conf

# Create an EMPTY secret file that is 0600 from the start
sudo install -m 0600 -o root -g root /dev/null /etc/app/secrets.env
```

Then add content. **Because of the sudo redirection trap (1.3), use `tee`.** Writing into an existing file keeps its `0600` mode:
```bash
sudo tee /etc/app/secrets.env > /dev/null <<'EOF'
DB_PASSWORD=change-me
EOF
sudo ls -l /etc/app/secrets.env     # -rw------- 1 root root ...
```

> [!warning] Why not `touch` + `chmod 600`?
> Between creating a file with `0644` and running `chmod`, the file is briefly **world-readable**. If you write the secret first, anyone can read it in that window. Creating it as `0600` first closes the gap. Also note that secrets typed into a here-document can end up in your **shell history**. For real secrets, prefer a secrets manager or config management (Ansible Vault, etc.).

### `mktemp`: safe temporary files in scripts

Never hard-code predictable temp names like `/tmp/deploy.tmp`. Two runs at once will collide, and on a shared system another user could pre-create that path as a symlink to trick your script (a "symlink race", CWE-377).

```bash
TMP_FILE=$(mktemp)                          # e.g. /tmp/tmp.k3J9xQ2bLm (mode 0600)
TMP_DIR=$(mktemp -d)                        # e.g. /tmp/tmp.Zp81WcQ0aa (mode 0700)
TMP_DIR=$(mktemp -d -t deploy.XXXXXXXXXX)   # named template; respects $TMPDIR

trap 'rm -rf -- "$TMP_DIR"' EXIT            # auto-cleanup when the script exits, even on errors
```

**Practice:**

- [ ] Use `sudo install -m 0600 -o root -g root /dev/null /etc/lab-secret.env`, fill it with `sudo tee`, verify it is `0600`, then remove it
- [ ] Write a tiny script that uses `mktemp -d` with `trap 'rm -rf -- "$TMP_DIR"' EXIT`, prints the path, and exits. Confirm the directory is gone afterwards

---

## 5. Deleting Files & Directories

### 5.1 The basics

```bash
rm notes.txt                 # delete a file
rm a.txt b.txt               # several files
rm *.log                     # by pattern. Run 'ls *.log' FIRST to see what matches!
rm -i *.txt                  # ask before each file
rm -I *.txt                  # ask ONCE if deleting more than 3 files or recursing (good middle ground)
rm -v old.txt                # verbose: show what was removed

rmdir emptydir               # delete an EMPTY directory only (fails safely otherwise)
rmdir -p a/b/c               # remove c, then b, then a, if each becomes empty
rm -d emptydir               # same as rmdir

rm -r projects/              # delete a directory and EVERYTHING inside (recursive)
rm -rf projects/             # recursive + force (no prompts, no errors for missing files)
```

### 5.2 Safe deletion hierarchy (least → most destructive)

| Command | What it does | When to use |
| :--- | :--- | :--- |
| **`rmdir dir`** | Deletes only **empty** directories; fails if even a hidden file remains | Cleaning up structure you know should be empty |
| **`rm -i file`** | Prompts per file | Interactive, when unsure |
| **`rm -I files`** | One prompt for big/recursive deletes | Everyday interactive use |
| **`rm -f file`** | No prompts; **no error if the file doesn't exist** (exit code 0) | Scripts (makes reruns safe) |
| **`rm -rf -- dir`** | Deletes the whole tree, no questions | Only when you've **verified the exact path** |

> [!danger] There is no undo
> `rm` does not move files to a trash folder. On a server, recovery means **restoring from backups or snapshots**. Undelete tools for ext4/XFS are unreliable and not something to count on. Before any `rm -r`, run `pwd` and `ls` on the exact path.

### 5.3 Messages that confuse beginners

| Message | Meaning | Fix |
| :--- | :--- | :--- |
| `rm: cannot remove 'dir': Is a directory` | `rm` needs `-r` for directories | `rm -r dir` (or `rmdir` if empty) |
| `rmdir: failed to remove 'dir': Directory not empty` | Something is inside, maybe a hidden file | `ls -A dir` |
| `rm: remove write-protected regular file 'x'?` | You can delete it (you have rights on the directory), but the file itself is read-only | Answer `y`, or use `-f` |
| `rm: cannot remove 'x': Permission denied` | You lack **write + execute on the directory** (or `/tmp` sticky bit: not your file) | `sudo`, or check `ls -ld` of the parent |
| `rm: cannot remove 'x': Operation not permitted` (even as root!) | The file is marked **immutable** (`chattr +i`) | `lsattr x`; `sudo chattr -i x` (only if you know why it was set) |
| `bash: /usr/bin/rm: Argument list too long` | `rm *` expanded to too many filenames | Use `find ... -delete` (5.5) |

> [!note] Deleting is a directory operation
> As with moving (see [[Moving Files / Directories]]), deleting a file needs **write + execute permission on the directory**, not on the file itself.

### 5.4 Weird filenames

```bash
rm -- -weird-filename.txt       # '--' = end of options
rm ./-weird-filename.txt        # or give a path, so it no longer starts with '-'
rm "file with spaces.txt"       # quote names with spaces
rm -i -- *strange*              # pattern + confirmation for names you can't type
```

### 5.5 Deleting by age/pattern with `find` (the sysadmin way)

```bash
# STEP 1: preview: just list what matches
find /var/log/app -type f -name "*.log.gz" -mtime +30

# STEP 2: count it, sanity-check
find /var/log/app -type f -name "*.log.gz" -mtime +30 | wc -l

# STEP 3: delete
find /var/log/app -type f -name "*.log.gz" -mtime +30 -delete
```
- `-type f`: files only (not directories)
- `-mtime +30`: modified more than 30 days ago
- `-delete` must be the **last** thing on the line

> [!danger] Order matters: `-delete` acts at the position where it appears
> `find /var/log/app -delete -name "*.gz"` deletes **everything** under `/var/log/app`, because `-delete` runs before the name test. Always put `-delete` last, and always run the command without it first.

Try it before you delete anything: fill in tests and see which files in this sample directory would match.

```explore find
```

**Practice:**

- [ ] Practice `rm`, `rm -i`, `rm -I`, `rm -v`, `rmdir`, `rmdir -p`, and `rm -r` on sandbox files
- [ ] Make files with `touch -d "60 days ago"`, preview them with `find . -mtime +30`, count them with `wc -l`, then delete them with `-delete`
- [ ] As root: `touch /root/imm.txt && chattr +i /root/imm.txt`, try `rm`, inspect with `lsattr`, then `chattr -i` and delete

---

## 6. Production Guardrails Against Catastrophic `rm -rf`

GNU `rm` has `--preserve-root` **on by default**, which blocks `rm -rf /`. **It does not protect you from:**
- `rm -rf /*` (the shell expands `*` to `/bin /etc /home ...`)
- `rm -rf /etc/*`
- `rm -rf $UNSET_VAR/`, which becomes `rm -rf /` with a trailing slash in older versions, or `rm -rf /*` with a glob

```bash
# 1. ALWAYS quote variables, and make the script stop if the variable is empty (:?)
rm -rf -- "${BUILD_ARTIFACT_DIR:?}/"
# If BUILD_ARTIFACT_DIR is unset/empty → "BUILD_ARTIFACT_DIR: parameter null or not set" and nothing is deleted

# 2. Make scripts strict: exit on errors and on unset variables
set -euo pipefail

# 3. Change into the directory and STOP if that fails, never delete "wherever you are"
cd /srv/app/cache || exit 1
rm -rf -- ./*

# 4. Prefer tools with a target you can see: find ... (preview) then -delete
```

> [!example] Day-to-day habits of experienced admins
> - Type `ls /path/to/delete` first, check the output, then press **↑** and replace `ls` with `rm -r`. You delete **exactly** what you just looked at.
> - Avoid `rm -rf` as root at 3 a.m. during an incident: move suspicious things aside instead (`mv bigdir bigdir.delete-me`) and delete later.
> - Before deleting data, ask: **is there a backup or snapshot?** (LVM, Btrfs/ZFS snapshots, cloud volume snapshots)
> - Watch the prompt: `#` + production hostname = slow down.

---

> [!lab] Lab `creating-deleting-tree`: Build a tree, delete all but one file
> Create `/srv/project/src`, `docs` and `tests`, each with an empty `README.md`, plus `/srv/project/secrets` with mode 700 from the start. Then empty `/srv/junk` completely, hidden files and the file named `-rf` included, except `keep.conf`.
>
> ```bash
> lab setup creating-deleting-tree
> lab shell
> lab check creating-deleting-tree
> ```
>
> - [ ] Lab `creating-deleting-tree` passed

**Practice:**

- [ ] Create and delete a file named `-rf` using `--` and `./`

## 7. "I Deleted a Huge Log but the Disk Is Still Full" (Deleted-but-Open Files)

This is one of the most common real production incidents, and a favorite interview question.

### Why it happens
A file's data stays on disk as long as **either**:
- it still has a **name** (a hard link) somewhere, **or**
- a running process still has it **open**.

If you `rm /var/log/nginx/access.log` while nginx is writing to it:
- `ls` no longer shows the file (the name is gone)
- **`df -h` shows no space freed**: nginx still has the file open and keeps writing into an invisible, "deleted" file

### How to find and fix it

```bash
df -h /var                      # still 100%...
sudo lsof +L1                   # list open files with link count < 1 (= deleted but still open)
# COMMAND  PID USER     FD  TYPE DEVICE    SIZE/OFF NLINK   NODE NAME
# nginx   1422 www-data  5w  REG  259,1 48318382080     0 131094 /var/log/nginx/access.log (deleted)
```
(The nginx user is `www-data` on Ubuntu and `nginx` on RHEL. If `lsof` is missing: `sudo dnf install lsof` / `sudo apt install lsof`.)

Then make the process **let go** of the file:
```bash
sudo systemctl reload nginx     # most services reopen log files on reload
sudo nginx -s reopen            # nginx-specific: reopen logs without dropping connections
# (same as: sudo kill -USR1 "$(cat /run/nginx.pid)")
sudo systemctl restart myapp    # last resort if the app can't reopen logs
```

### Do it right the first time: empty a log, don't delete it

If you need to free space from a log that a service is actively writing to, **truncate** it (set its size to zero) instead of deleting it:
```bash
sudo truncate -s 0 /var/log/app.log
# or
: | sudo tee /var/log/app.log      # (plain ': > file' only works if you're already root)
```
The file keeps its name and the process keeps writing to it, but the space is freed. Long term, configure **logrotate** or **journald** retention so this doesn't happen again.

> [!tip] Disk full, but you can't find big files? Check three things
> 1. Deleted-but-open files → `sudo lsof +L1`
> 2. **Inodes** exhausted (millions of tiny files) → `df -i`
> 3. Where the space actually is → `sudo du -xh --max-depth=1 / | sort -h` (`-x` stays on one filesystem)

**Practice:**

- [ ] Simulate a deleted-but-open file: `while true; do date >> /tmp/held.log; sleep 1; done &` → `rm /tmp/held.log` → `sudo lsof +L1` (find it) → `kill %1` (stop the background job) → confirm with `lsof +L1` that it's gone
- [ ] Repeat, but free the space with `truncate -s 0` instead of `rm`, and see that the file keeps growing from 0
- [ ] Run `df -h` and `df -i` and explain what each shows

---

## 8. Files That Create and Delete Themselves (`/run`, `/tmp`, `systemd-tmpfiles`)

- **`/run`** (and the old path **`/var/run`**, which is now a symlink to it) is a **tmpfs** in RAM. Everything there **disappears at reboot**, so a file you `touch` there by hand won't survive a restart.
- **`/tmp`** is cleaned automatically by **`systemd-tmpfiles`** (old files are removed periodically, and depending on the distro, it may be emptied at boot). **Don't store anything important in `/tmp`.** Use `/var/tmp` for temp data that must survive a reboot (it is also cleaned, just less often).
- Modern services don't create their runtime directories by hand. Either the unit file says `RuntimeDirectory=myapp` (systemd creates `/run/myapp` with the right owner on start), or a rule lives in `/etc/tmpfiles.d/`:

```bash
# /etc/tmpfiles.d/myapp.conf
# Type  Path          Mode  User   Group  Age
d       /run/myapp    0755  myapp  myapp  -
d       /var/tmp/myapp 0750 myapp  myapp  10d     # also delete contents older than 10 days

sudo systemd-tmpfiles --create /etc/tmpfiles.d/myapp.conf    # apply now
man tmpfiles.d                                               # full syntax
```

The distro defaults live in `/usr/lib/tmpfiles.d/`. Files in `/etc/tmpfiles.d/` with the same name **override** them, which is the general systemd pattern for configuration.

**Practice:**

- [ ] Run `ls -ld /run /var/run /tmp /var/tmp` and `findmnt /run`. Which are tmpfs or symlinks?
- [ ] Read `man tmpfiles.d` and look at `/usr/lib/tmpfiles.d/tmp.conf`
- [ ] Create `/etc/tmpfiles.d/lab.conf` with `d /run/lab 0755 root root -`, apply it with `systemd-tmpfiles --create`, and verify the directory. Reboot and confirm it is recreated

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `rm -i` alias for root | Yes (`/root/.bashrc`) | No, `rm` deletes immediately |
| Default editor present | `vi` (vim-minimal) | `nano` and `vim.tiny` |
| nginx worker user (for `lsof` output) | `nginx` | `www-data` |
| Apache config/log dirs | `/etc/httpd`, `/var/log/httpd` | `/etc/apache2`, `/var/log/apache2` |
| New file SELinux label | Inherited from the parent directory | N/A (AppArmor) |
| `/tmp` cleanup | `systemd-tmpfiles` rules | `systemd-tmpfiles` rules |
| Default umask | Check with `umask` (root typically 0022) | Check with `umask` (root typically 0022) |

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `shred -u -z secret.key` in old procedures | **Full-disk encryption (LUKS, cloud KMS-encrypted volumes)**; keep short-lived secrets on **tmpfs** | `shred` only works reliably on old spinning disks. SSDs/NVMe (wear-leveling), copy-on-write filesystems (Btrfs, ZFS), journaling, and cloud volumes write new data to *new* physical locations, so the old data may survive |
| `mkdir` + `chmod` + `chown` in scripts | `install -d -m ... -o ... -g ...`, or Ansible's `file`/`copy` modules | One command, no insecure in-between state, repeatable |
| `/tmp/myscript.tmp` | `mktemp` + `trap ... EXIT` | No collisions, no symlink attacks, auto-cleanup |
| Cron job: `find /tmp -mtime +7 -delete` | `systemd-tmpfiles` age rules | Built in, declarative, consistent |
| Init scripts doing `mkdir /var/run/myapp` | `RuntimeDirectory=` in the systemd unit | Created with the right owner on every start |
| `rm` of logs to free space | `truncate -s 0`, logrotate, journald limits (`SystemMaxUse=`) | Avoids deleted-but-open files |
| `safe-rm` / `trash-cli` on shared jump hosts | Still used. `safe-rm` blocks deleting listed critical paths; `trash-cli` gives a recycle bin. **Plus backups/snapshots** | Guardrails help, but backups are the real safety net |
| `rm -rf` on a directory with millions of files (slow) | `find dir -delete`, or remove the whole filesystem/volume if it's dedicated | Faster, with fewer surprises |

**Practice:**

- [ ] Use `chmod a-w` on a file and `rm` it. Read the prompt

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`>` instead of `>>`**: wipes the file you meant to append to.
> 2. **`sudo echo ... > /etc/file`**: fails, because the redirect isn't run as root. Use `sudo tee`.
> 3. **Running `rm -r` without checking `pwd`**: you delete in the wrong directory.
> 4. **A space in the wrong place**: `rm -rf / tmp/old` (note the space) means "delete `/`" *and* "delete `tmp/old`". Read your command before pressing Enter.
> 5. **Unquoted or empty variables in scripts**: `rm -rf $DIR/*`. Use `"${DIR:?}"`.
> 6. **`-delete` not at the end** of a `find` command.
> 7. **Deleting an active log file** instead of truncating it → the disk stays full.
> 8. **Assuming hidden files are gone**: `rm -r dir/*` leaves dotfiles; `rmdir` then fails.
> 9. **Storing important files in `/tmp` or `/run`**: they vanish on cleanup or reboot.
> 10. **Expecting a recycle bin.** There isn't one. Back up first.

---

## 12. Self-Check Questions

> [!question]- 1. What does `touch` do to an existing file?
> It updates the file's access and modification timestamps to "now". The content is not changed.

> [!question]- 2. What is the difference between `>` and `>>`?
> `>` creates or **overwrites** the file. `>>` **appends** to it (and creates it if it's missing).

> [!question]- 3. Why does `sudo echo "x" > /etc/file` fail, and what should you use instead?
> The redirection is performed by your own (non-root) shell before `sudo` runs. Use `echo "x" | sudo tee /etc/file`.

> [!question]- 4. Your umask is `0022`. What permissions do a new file and a new directory get?
> File `0644` (`rw-r--r--`), directory `0755` (`rwxr-xr-x`).

> [!question]- 5. What does `-p` do for `mkdir`?
> It creates any missing parent directories and doesn't error if the directory already exists.

> [!question]- 6. `rmdir mydir` says "Directory not empty", but `ls mydir` shows nothing. Why?
> It contains hidden files. Check with `ls -A mydir`.

> [!question]- 7. What does `"${DIR:?}"` protect against?
> If `DIR` is unset or empty, the shell stops with an error instead of running the command with an empty value (which could turn `rm -rf "$DIR/"` into `rm -rf /`).

> [!question]- 8. You deleted a 40 GB log file, but `df` shows no free space. Why, and how do you fix it?
> A process still has the file open. Find it with `sudo lsof +L1`, then reload or restart the service so it closes the file. Next time, use `truncate -s 0` instead of `rm`.

> [!question]- 9. What's wrong with `find /data -delete -name "*.tmp"`?
> `-delete` comes before `-name`, so it deletes **everything** under `/data`. `-delete` must be last.

> [!question]- 10. Why is `shred` not reliable on modern SSDs or cloud disks?
> Wear-leveling and copy-on-write mean new writes go to different physical locations, so the old data can remain. Full-disk encryption is the modern answer.

> [!question]- 11. Root gets "Operation not permitted" when deleting a file. What's a likely cause?
> The file has the immutable attribute (`chattr +i`). Check with `lsattr`.

> [!question]- 12. Where should a service's runtime directory under `/run` come from on a modern system?
> From systemd: `RuntimeDirectory=` in the unit file, or a rule in `/etc/tmpfiles.d/`. `/run` is wiped at every boot.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> These are the internals and edge cases behind the commands above.

### A1. What "deleting" really means: inodes and links

- A file's data and metadata live in an **inode**. A filename is just a **directory entry** (a "hard link") pointing to that inode.
- `rm` calls `unlink()`, which removes **one name** and decrements the inode's **link count** (the number in the second column of `ls -l`).
- The space is freed only when **link count = 0 and no process has the file open**.
- So if a file has another hard link (`ln file other`), `rm file` doesn't free anything; `other` still has the data. Links are covered in [[04 - Working with Files]].
- A directory's link count is `2 + number of subdirectories` (its own name, its `.`, plus each child's `..`).

### A2. Emergency: free space from a deleted file without restarting the process

If the process can't be reloaded or restarted right now, truncate the open file through `/proc`:
```bash
sudo lsof +L1                                   # note the PID and FD number, e.g. 1422 and 5w
sudo ls -l /proc/1422/fd/5                      # → /var/log/nginx/access.log (deleted)
: | sudo tee /proc/1422/fd/5                    # truncates the file to 0 bytes, space is freed
```
The process keeps writing, starting from the new (small) size. Use this sparingly: it works for logs, but truncating a database or data file the process relies on can corrupt it. You can also **recover** a file deleted by mistake that is still open: `sudo cp /proc/PID/fd/N /root/recovered-file`.

Without `lsof`: `sudo find /proc/*/fd -ls 2>/dev/null | grep '(deleted)'`.

### A3. Why `rm -rf $VAR/` is so dangerous, and the guardrails

- Unquoted variables undergo **word splitting and globbing**. `DIR="my dir"` turns `rm -rf $DIR` into `rm -rf my dir`, which deletes two different things.
- An empty variable turns `rm -rf "$DIR/"*` into `rm -rf /*`. `--preserve-root` only blocks the literal `/`, not the expanded list.
- Strict mode `set -u` makes **unset** variables an error (but not empty ones, which is why `:?` is still needed). `set -e` stops on the first failed command (so a failed `cd` doesn't lead to deleting in the wrong place).
- `rm --one-file-system -rf dir` refuses to cross into other mounted filesystems. This is useful when cleaning a directory that might contain bind mounts (e.g. container roots), where you could otherwise delete the *host's* data through a mount.
- `rm -rf` doesn't follow symlinks to directories: it deletes the **link**, not the target. But `rm -rf link/` (trailing slash) or `rm -rf link/*` **does** act on the target's contents.

### A4. Deleting huge directory trees fast

- `rm -rf` on millions of files is limited by metadata operations, and both `rm -rf` and `find -delete` are reasonably efficient on modern GNU systems. The "`rsync -a --delete empty/ target/`" trick you'll read about online is rarely faster today.
- `rm *` fails with **"Argument list too long"** because the expanded glob exceeds the kernel's argument size limit (`getconf ARG_MAX`). `find -delete` and `find ... -exec rm {} +` avoid it.
- If a directory is on its own filesystem/volume (e.g. a cache), recreating the filesystem or deleting the volume is fastest.
- `ionice -c3 rm -rf bigdir` (idle I/O priority) reduces the impact on a busy production server.

### A5. Secure deletion in depth

- `shred` overwrites a file's blocks in place. That assumption breaks on SSDs (the controller remaps writes), on copy-on-write filesystems (Btrfs, ZFS write new blocks), on journaled data, in snapshots and backups, and on cloud block storage.
- **Whole-device** sanitization for SSDs uses the drive's own commands: `blkdiscard` (TRIM everything; not a guaranteed erase), `nvme format --ses=1` (NVMe secure erase), or `hdparm --security-erase` (SATA). For cloud volumes, the provider's deletion plus encryption key destruction is the control.
- **Crypto-shredding**: if the data is encrypted (LUKS), destroying the key (`cryptsetup luksErase`) makes the data unreadable instantly. This is why encryption at rest is the standard recommendation, and it appears in compliance frameworks (ISO 27001, GDPR data-erasure discussions in the EU).

### A6. `touch` and timestamps details

- You can't set **ctime** with `touch`. It's always "now" when metadata changes (useful in forensics: a faked mtime still leaves an honest ctime).
- `touch -h symlink` changes the timestamps of the **link itself**, not its target.
- `touch -c file` ("no create") updates timestamps only if the file already exists.

### A7. `mktemp` and `trap` in more depth

```bash
#!/bin/bash
set -euo pipefail
TMP_DIR=$(mktemp -d -t build.XXXXXXXXXX)
cleanup() { rm -rf -- "${TMP_DIR:?}"; }
trap cleanup EXIT                  # runs on normal exit and after 'set -e' failures
# trap cleanup EXIT INT TERM       # some admins add signals explicitly; in bash, EXIT already covers them in most cases
cd "$TMP_DIR"
# ... work ...
```
- `mktemp` creates files with mode `0600` and directories with `0700` regardless of umask, so they're private to you.
- `$TMPDIR` lets users or systemd units (`PrivateTmp=yes`) redirect temp files. `mktemp -t` respects it, while a hard-coded `/tmp/...` doesn't.
- `PrivateTmp=yes` in systemd units gives a service its own private `/tmp`. If a service "can't see" a file you put in `/tmp`, this is why. RHEL enables it for many packaged services (e.g. `httpd`).

### A8. `install` vs. `cp` in detail

- `install` always creates a **new file** (unlinks the old one, like an atomic-ish replace) and sets mode `0755` by default unless you pass `-m`, so always pass `-m` for non-executables.
- `install -D src /deep/path/dst` creates missing parent directories too.
- `install -C` (compare) skips the copy if the content is identical, which is useful for idempotent scripts.
- On RHEL, `install -Z` sets the default SELinux context for the destination.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Empty file / update timestamp | `touch file` |
| File with content | `echo "x" > file` · append: `>>` |
| Multi-line content | `cat > file <<'EOF' ... EOF` |
| Write a root-owned file | `echo "x" \| sudo tee /etc/file` (`-a` to append) |
| Nested directories | `mkdir -p a/b/c` |
| Several dirs at once | `mkdir -p app/{bin,conf,logs}` |
| Create with owner+mode | `sudo install -d -m 0750 -o app -g app /srv/app` |
| Secret file, private from start | `sudo install -m 0600 /dev/null /etc/app/secret` |
| Safe temp dir in scripts | `D=$(mktemp -d); trap 'rm -rf -- "$D"' EXIT` |
| Show default perms | `umask` |
| Delete file / empty dir | `rm file` / `rmdir dir` |
| Delete tree | `rm -r dir` (`-f` = no prompts) |
| Prompt once for big deletes | `rm -I` |
| Weird filename | `rm -- -name` or `rm ./-name` |
| Delete by age (preview first!) | `find DIR -type f -mtime +30` → then add `-delete` |
| Safe variable in rm | `rm -rf -- "${DIR:?}/"` |
| Disk full after delete | `sudo lsof +L1` → reload the service |
| Free space from a live log | `sudo truncate -s 0 file` |
| Inode usage | `df -i` |

---

## Connections
- **Parent:** [[01 - Navigation Basics]]
- **Sibling Sub-Nodes:** [[Basic Commands]], [[Moving Files / Directories]], [[Directory Hierarchy Overview]]
- **Related Spine Notes:** [[04 - Working with Files]], [[06 - Server Review]], [[11 - Disks and Filesystems]]
