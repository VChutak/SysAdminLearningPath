---
title: "Archiving and Compressing"
parent: "[[04 - Working with Files]]"
status: sub-node
difficulty: easy
aliases:
  - "Archiving and Compressing (tar, gzip, zstd, xz, zip)"
tags: [devops, linux, tar, gzip, zstd, xz, zip, archiving, compression, backups, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Archiving and Compressing (`tar`, `gzip`, `zstd`, `xz`, `zip`)

**Parent:** [[04 - Working with Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Following the Unix philosophy (*"do one thing well"*), Linux separates **archiving** (bundling many files, including directory structure, permissions, ownership, and symlinks, into **one** file, usually with `tar`) from **compressing** (making data smaller with `gzip`, `bzip2`, `xz`, or `zstd`). `tar` can call a compressor for you, which is where names like `.tar.gz` come from. Modern admins prefer **`zstd`** for speed, still use **`gzip`** for compatibility, preserve metadata when it matters, **list an archive before extracting it**, and remember that **an archive is not a backup until you've tested restoring it**.

> [!abstract] What you will be able to do after this note
> - Explain archiving vs. compression, and read file extensions (`.tar`, `.tar.gz`, `.tgz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`, `.zip`)
> - Create, list, and extract `tar` archives with any compressor
> - Compress and decompress single files (`gzip`, `bzip2`, `xz`, `zstd`) without accidentally deleting the original
> - Extract safely (no "tarbombs", no overwriting system files)
> - Back up with the right metadata (permissions, owners, ACLs, SELinux labels)
> - Search compressed logs without unpacking them
> - Copy directory trees between servers by streaming `tar` over SSH
> - Choose the right algorithm for the job

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Archive, compress, unpack, and uncompress files using `tar`, `star`, `gzip`, and `bzip2`* (RHEL 10 wording; `star` is covered in Section 6.1). Typical task: "Create `/root/backup.tar.bz2` containing `/usr/local`" |
> | **CompTIA Linux+ (XK0-006)** | **1.6** Backup and restore. Topics: System Management: archiving, compression, backup tools |
> | **LPIC-1 (v5.0)** | **103.3** Perform basic file management. Topics: `tar`, `cpio`, `dd`, `gzip`/`gunzip`, `bzip2`, `xz` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/archive && cd ~/lab/archive
mkdir -p project/{src,docs,logs}
cp -r /usr/share/doc/bash* project/docs/ 2>/dev/null       # some real text files
seq 1 2000000 > project/logs/big.log                       # ~15 MB of compressible text
echo 'echo hello' > project/src/run.sh && chmod 755 project/src/run.sh
ln -s src/run.sh project/run-link                          # a symlink, to see it preserved
du -sh project
```

Make sure the tools exist (most are installed by default; minimal installs may lack some):
```bash
# RHEL
sudo dnf install tar gzip bzip2 xz zstd zip unzip
# Ubuntu
sudo apt install tar gzip bzip2 xz-utils zstd zip unzip
```

---

## 1. Archiving vs. Compressing

> [!model] Mental model: bundling and shrinking are two separate jobs
> `tar` **bundles** many files (with names, owners, permissions) into one stream; it does not shrink anything. A compressor (`gzip`, `xz`, `zstd`) **shrinks** one stream; it knows nothing about files. `.tar.gz` is simply both, one after the other, and every option in this note belongs to one of the two jobs.

```flow
dir: right
title: How app.tar.zst is made
many files | names, modes, owners
-> tar
one stream | app.tar
-> zstd
smaller stream | app.tar.zst
```

| | **Archiving** (`tar`) | **Compressing** (`gzip`, `zstd`, …) |
| :--- | :--- | :--- |
| What it does | Bundles **many files** into **one** stream/file | Makes **one** stream/file **smaller** |
| Keeps structure? | Yes: directories, permissions, owners, timestamps, symlinks | No: it knows nothing about files and directories |
| Changes size? | Not really (a `.tar` is about the sum of the files) | Yes: text often shrinks by 70–95%; already-compressed data (JPEG, MP4, `.gz`) barely shrinks |

Combined: **`tar` bundles, then a compressor shrinks**:
```text
project/  ──tar──►  project.tar  ──gzip──►  project.tar.gz   (also written .tgz)
                                  ──bzip2─►  project.tar.bz2  (.tbz2)
                                  ──xz────►  project.tar.xz   (.txz)
                                  ──zstd──►  project.tar.zst  (.tzst)
```
`.zip` is different: one tool does **both**, per file, Windows-style (section 7).

> [!note] Extensions are only names
> Linux doesn't care about extensions. `file archive.bin` tells you what it really is (see [[Basic Commands]]), e.g. `gzip compressed data` or `Zstandard compressed data`.

**Practice:**

Do these in `~/lab/archive` on **both** VMs.

- [ ] Use `tar -caf project.tar.zst project/` (auto-compression by extension)
- [ ] If you have both VMs: stream `project/` from one to the other over SSH with zstd

---

## 2. `tar` Basics

### 2.1 The key options

| Option | Meaning | Memory aid |
| :--- | :--- | :--- |
| **`-c`** | **C**reate an archive | create |
| **`-x`** | E**x**tract | extract |
| **`-t`** | Lis**t** contents | table of contents |
| **`-f FILE`** | Archive **f**ile name (put it **last** in a group, right before the name) | file |
| `-v` | **V**erbose: show each file | verbose |
| `-z` | Use **gzip** (`.tar.gz`) | **z**ip |
| `-j` | Use **bzip2** (`.tar.bz2`) | |
| `-J` | Use **xz** (`.tar.xz`) | |
| `--zstd` | Use **zstd** (`.tar.zst`); GNU tar 1.31+ (RHEL 9, current Ubuntu) | |
| **`-a`** | **A**uto-pick the compressor from the file name's extension (when creating) | auto |
| **`-C DIR`** | **C**hange to DIR first (where to extract, or where to read from) | |
| `-p` | Preserve permissions on **extract** (the default when running as root) | |

The three you'll type constantly:
```bash
tar -czvf project.tar.gz project/      # CREATE (c) a gzip (z) archive, verbosely (v), into file (f)
tar -tzvf project.tar.gz               # LIST its contents
tar -xzvf project.tar.gz               # EXTRACT it (into the current directory!)
```

> [!warning] `-f` takes the next word as the file name
> `tar -cfz backup project/` creates an archive named **`z`**. Keep `f` at the **end** of the option group: `-czvf backup.tar.gz`.

> [!tip] Modern shortcuts
> - **Extracting:** GNU tar **auto-detects** the compression when reading from a file, so `tar -xf anything.tar.gz/.bz2/.xz/.zst` works without `-z`/`-j`/`-J`/`--zstd` (as long as the compressor program is installed).
> - **Creating:** `-a` picks the compressor from the extension: `tar -caf project.tar.zst project/`.
> - In the exam, using the explicit flags (`-z`, `-j`, `-J`) is fine and shows you know which is which.

### 2.2 Creating archives

```bash
cd ~/lab/archive
tar -cvf  project.tar      project/            # no compression
tar -czvf project.tar.gz   project/            # gzip
tar -cjvf project.tar.bz2  project/            # bzip2
tar -cJvf project.tar.xz   project/            # xz
tar --zstd -cvf project.tar.zst project/       # zstd
ls -lh project.tar*                            # compare sizes

tar -czf etc-backup-$(date +%F).tar.gz -C / etc/nginx etc/ssh   # date-stamped; paths stored as etc/...
tar -czf two-things.tar.gz file1.txt dir2/     # several sources at once
```

> [!tip] Store relative paths with `-C`
> `tar -czf b.tar.gz /etc/nginx` works, but tar prints `Removing leading '/' from member names` and stores `etc/nginx/...`. Cleaner: **`tar -czf b.tar.gz -C / etc/nginx`**. That's the same result, but explicit and without the warning, and you control exactly where the paths start.

### 2.3 Listing archives: always do this first

```bash
tar -tf project.tar.gz                 # names only
tar -tvf project.tar.gz                # like ls -l: permissions, owner, size, date
tar -tf project.tar.gz | head -20      # big archives: peek at the top
tar -tf project.tar.gz | grep nginx.conf
```

### 2.4 Extracting archives

```bash
mkdir -p /tmp/restore
tar -xvf project.tar.gz -C /tmp/restore                   # extract INTO a specific directory
tar -xvf project.tar.gz -C /tmp/restore project/src/run.sh   # only one file (use the exact name from -t)
tar -xvf project.tar.gz -C /tmp/restore project/docs         # only one directory
tar -xvf project.tar.gz --wildcards '*.sh' -C /tmp/restore   # by pattern
tar -xvf release.tar.gz --strip-components=1 -C /opt/app     # drop the top-level folder (app-1.2.3/...)
```

> [!danger] Extracting overwrites existing files without asking
> `tar -x` replaces files with the same names. Extracting an old backup **on top of** live data silently rolls those files back. Extract to a **scratch directory** first (`-C /tmp/restore`), compare, then copy what you need. Use `-k` (`--keep-old-files`) to refuse overwriting.

> [!warning] "Tarbombs" and absolute paths
> A **tarbomb** is an archive without a single top-level folder: `./bin`, `./config`, `./README` sit at its root. Extract it in `/etc` or `/usr/local` and hundreds of loose files land in a system directory. **Always** run `tar -tvf` first, and extract into an empty directory with `-C`. GNU tar strips leading `/` and `../` from member names by default (to prevent overwriting `/etc/passwd` or escaping the target directory), but archives from untrusted sources can still contain **symlink tricks**. See Advanced A5.

**Practice:**

- [ ] Create `project.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`, and `.tar.zst` from `project/`. Compare sizes with `ls -lh` and identify each with `file`
- [ ] List each with `tar -tvf`. Do the symlink and the `755` script look right?
- [ ] Extract `.tar.gz` into `/tmp/restore1` with `-C`, then only `project/src/run.sh` into `/tmp/restore2`
- [ ] Create an archive with `-C / etc/ssh` (as root) vs. `/etc/ssh`, and compare the member names and warnings
- [ ] Create a tarbomb (`cd project && tar -czf ../bomb.tar.gz *`), list it, and extract it safely into an empty directory
- [ ] Use `--strip-components=1` to extract `project/*` contents directly into `/tmp/flat`

---

## 3. Compressing Single Files

Each tool compresses **one file** (or a stream). They differ in whether they **delete the original**:

| Tool | Compress | Decompress | Keep original? | View without extracting |
| :--- | :--- | :--- | :--- | :--- |
| **gzip** | `gzip file` → `file.gz` | `gunzip file.gz` or `gzip -d` | **No: replaces it!** Use `-k` | `zcat`, `zless`, `zgrep` |
| **bzip2** | `bzip2 file` → `file.bz2` | `bunzip2` or `bzip2 -d` | **No.** Use `-k` | `bzcat`, `bzless`, `bzgrep` |
| **xz** | `xz file` → `file.xz` | `unxz` or `xz -d` | **No.** Use `-k` | `xzcat`, `xzless`, `xzgrep` |
| **zstd** | `zstd file` → `file.zst` | `unzstd` or `zstd -d` | **Yes** (use `--rm` to delete) | `zstdcat`, `zstdless`, `zstdgrep` |

```bash
cd ~/lab/archive
cp project/logs/big.log test.log
gzip -k test.log            # keep the original: test.log + test.log.gz
gzip -l test.log.gz         # ratio info
gzip -t test.log.gz && echo OK    # test integrity
gunzip -c test.log.gz > restored.log   # -c: to stdout; the .gz stays
gzip -9 test.log            # best (slowest) compression; -1 = fastest
```

> [!warning] `gzip dir/` doesn't work
> Compressors handle **files**, not directories. `gzip -r dir/` compresses **each file separately** in place, which is rarely what you want. To compress a directory, **tar it first**.

**Practice:**

- [ ] `gzip big.log` (original gone), then `gunzip`; then `gzip -k`. Repeat with `bzip2 -k`, `xz -k`, `zstd`
- [ ] Use `gzip -l` and `gzip -t`; `zcat file.gz | head`
- [ ] Extract an archive over existing modified files and see them overwritten; repeat with `-k`

---

## 4. Choosing the Right Algorithm

| Algorithm / extension | Tool | Speed vs. size | Where you'll see it |
| :--- | :--- | :--- | :--- |
| **Zstandard** (`.zst`) | `zstd` | **Very fast**, especially decompression; multi-threaded (`-T0`); better ratio than gzip at similar speed; tunable levels 1–19 (+ `--ultra`) | Ubuntu `.deb` packages, Arch packages, Fedora/RHEL RPM payloads (recent releases), Linux kernel/initramfs, filesystem compression (Btrfs), database and CI artifacts, increasingly container image layers |
| **gzip** (`.gz`, `.tgz`) | `gzip` / `pigz` | Moderate speed and ratio; single-threaded (`pigz` = multi-core) | **Universal**: works everywhere. Helm charts, release tarballs, log rotation, web compression |
| **xz / LZMA** (`.xz`) | `xz` | **Best ratio**, but **slow** to compress and memory-heavy; decompression OK | Linux kernel source tarballs, distro images, long-term archives |
| **bzip2** (`.bz2`) | `bzip2` | Legacy middle ground: slower than gzip, beaten by zstd and xz | Older archives and scripts. **Still on the RHCSA objectives** |
| **ZIP** (`.zip`) | `zip` / `unzip` | Per-file compression with an index; good for random access | Windows/macOS exchange, Java `.jar`/`.war`, AWS Lambda bundles, vendor downloads |

**Quick rule of thumb:**
- **Backups, CI caches, moving data around** → **zstd** (`-T0` for all cores)
- **Sharing with anyone, maximum compatibility** → **gzip**
- **Smallest possible file, time doesn't matter** → **xz**
- **Windows users / Java** → **zip**
- **Exam asks for bzip2** → `tar -cjf`

```bash
# Measure it yourself on your data:
time tar -czf t.gz  project/
time tar -cjf t.bz2 project/
time tar -cJf t.xz  project/
time tar -I 'zstd -T0' -cf t.zst project/
ls -lh t.*
```

**Practice:**

- [ ] Time all four algorithms (section 4) on `project/` and note the results in Obsidian

---

## 5. Inspecting Compressed Logs Without Unpacking (`zcat`, `zgrep`, `zless`)

Never decompress a 5 GB rotated log on a nearly full disk just to search it. These tools **stream** the decompressed data straight to the search, so nothing extra is written to disk:

```bash
zgrep -i "502 Bad Gateway" /var/log/nginx/access.log*.gz
zgrep -c "Failed password" /var/log/auth.log.*.gz          # Ubuntu: count per file
zless /var/log/syslog.2.gz                                  # Ubuntu
zcat /var/log/nginx/access.log.2.gz | awk '{print $1}' | sort | uniq -c | sort -rn | head
zstdcat /var/log/app.log.1.zst | tail -n 50
xzcat old-archive.log.xz | grep ERROR
```
`zgrep`/`zcat` also handle **uncompressed** files, so `zgrep pattern access.log*` searches both current and rotated logs in one go.

> [!note] Distro difference: rotated logs
> - **Ubuntu** compresses rotated logs: `syslog.1` (newest rotation, kept plain by `delaycompress`), then `syslog.2.gz`, `syslog.3.gz`…
> - **RHEL** names rotations by **date** (`messages-20261122`) and, by default, **doesn't compress** them (`#compress` is commented out in `/etc/logrotate.conf`).
>
> On both, much of the history lives in the **journal** (`journalctl`), which compresses internally. Log rotation itself is covered in later notes.

---

> [!lab] Lab `zgrep-logs`: Search rotated, compressed logs
> `/var/log/shop` holds `app.log`, `app.log.1` and older rotated logs compressed as `.gz`. Count the `ERROR payment timeout` lines across all of them and write the number to `/root/answers/errors.txt`, without unpacking anything (`zgrep`, `zcat -f`).
>
> ```bash
> lab setup zgrep-logs
> lab shell
> lab check zgrep-logs
> ```
>
> - [ ] Lab `zgrep-logs` passed

**Practice:**

- [ ] Search rotated logs: `sudo zgrep -i error /var/log/*.gz` (Ubuntu) or check `ls /var/log/messages-*` (RHEL, uncompressed)

## 6. Backups with the Right Metadata

A **user** running tar stores files they can read, and on extraction gives the files to **themselves**. **Root** stores and restores ownership. What gets preserved:

| Metadata | Stored by default? | Restored on extract? | Options |
| :--- | :--- | :--- | :--- |
| Permissions (mode) | Yes | As root: yes. As a user: minus your umask (add `-p`) | `-p` / `--same-permissions` |
| Owner/group | Yes (name + number) | **Only as root** | `--same-owner` (root default), `--no-same-owner` |
| Numeric UID/GID | Yes | By name if it exists, else by number | **`--numeric-owner`**: use numbers only (containers, NFS, rescue systems where names differ) |
| Timestamps (mtime) | Yes | Yes | `-m` to not restore mtimes |
| Symlinks | Yes, as links | Yes | `-h` to follow links and store the targets instead |
| **ACLs** | **No** | — | **`--acls`** (when creating **and** extracting) |
| **Extended attrs** (capabilities, etc.) | **No** | — | **`--xattrs`** |
| **SELinux labels** (RHEL) | **No** | — | **`--selinux`** (or `restorecon` afterwards) |

A full-fidelity system config backup on RHEL:
```bash
sudo tar --acls --xattrs --selinux -czpf /root/etc-$(date +%F).tar.gz -C / etc
sudo tar -tvf /root/etc-$(date +%F).tar.gz | head
```
And restoring to a scratch location:
```bash
sudo mkdir -p /root/restore
sudo tar --acls --xattrs --selinux -xpf /root/etc-*.tar.gz -C /root/restore
```
See [[File Permissions]] for why ACLs, capabilities, and SELinux labels matter.

### 6.1 `star`: the other archiver RHEL 10 names

RHEL 10's RHCSA objective reads *"using tar, **star**, gzip, and bzip2"*. `star` is an older, POSIX-focused tar implementation that Red Hat ships in AppStream. It was the traditional RHEL answer for archiving **ACLs and extended attributes** before GNU tar gained `--acls --xattrs --selinux`. Expect to read or write a basic `star` command; GNU `tar` remains the everyday tool.

```bash
sudo dnf install -y star                                       # not installed by default

# Create an archive that keeps ACLs and extended attributes (SELinux labels are xattrs)
star -c -f=/root/etc.star -xattr -acl -H=exustar -C / etc      # -H=exustar: the format that can hold them
star -t -f=/root/etc.star | head                               # list (always before extracting)
star -t -v -f=/root/etc.star | head                            # long listing
star -x -f=/root/etc.star -C /root/restore                     # extract into a scratch directory

# Compressed: -z (gzip) or -bz (bzip2), the same idea as tar -z / tar -j
star -c -z -f=/root/home.tar.gz -C / home
```

| Task | GNU `tar` | `star` |
| :--- | :--- | :--- |
| Create | `tar -cf a.tar dir` | `star -c -f=a.tar dir` |
| List | `tar -tf a.tar` | `star -t -f=a.tar` |
| Extract | `tar -xf a.tar -C dest` | `star -x -f=a.tar -C dest` |
| gzip / bzip2 | `-z` / `-j` | `-z` / `-bz` |
| ACLs, xattrs, SELinux | `--acls --xattrs --selinux` | `-acl -xattr -H=exustar` |

> [!warning] Note the syntax differences
> `star` writes options with a single dash and values with `=` (`-f=file`, `-H=exustar`). The archive it writes is a normal tar file: `tar -tf` can list it. Check `man star` on the exam system: it is installed with the package and is your reference.

> [!note] Not run in this sandbox
> `star` is not packaged for the Ubuntu sandbox these notes were tested in, and RHEL mirrors were not reachable, so the commands above follow `man star` and Red Hat's documentation but were not executed here. Run them once on a RHEL 10 (or Rocky/Alma 10) VM.

### Excluding noise

```bash
tar --exclude='.git' --exclude='node_modules' --exclude='*.log' --exclude='tmp/*' \
    -czf release.tar.gz -C /srv orders-api
tar --exclude-vcs -czf src.tar.gz project/            # skip .git, .svn, ...
tar -X exclude-list.txt -czf backup.tar.gz -C / srv   # patterns from a file, one per line
```
Put `--exclude` **before** the source paths. Newer GNU tar warns if an exclude comes after the paths and has no effect.

> [!danger] Don't `tar` a running database's data directory
> `tar -czf pg.tar.gz /var/lib/pgsql/data` (RHEL) or `/var/lib/postgresql` (Ubuntu) while PostgreSQL/MySQL is **running** produces an **inconsistent** copy, because files change mid-archive, and it may not restore. Use the database's own tools (`pg_dump`, `pg_basebackup`, `mysqldump`, `mariabackup`), stop the service first, or take a **filesystem/LVM snapshot**. The same applies to VM images and any app that writes continuously.

> [!important] An archive is not a backup until you've tested a restore
> - Check the archive: `tar -tzf backup.tar.gz > /dev/null && echo "archive OK"` (or `gzip -t` / `zstd -t`)
> - Record a checksum: `sha256sum backup.tar.gz > backup.tar.gz.sha256` → later `sha256sum -c backup.tar.gz.sha256`
> - **Periodically restore** into a scratch directory or test VM, and check the files
> - Keep copies **off the server** (the 3-2-1 rule: 3 copies, 2 media, 1 offsite)

---

> [!lab] Lab `tar-backup`: A tar backup you can restore
> Back up `/srv/project` to `/backup/project.tar.gz`: gzip-compressed, paths inside starting with `project/` (use `-C`), the hidden `.env` included, `cache.bin` excluded, permissions kept. List it with `tar -tzf` first, then restore it into `/restore` and check `.env` is still mode 600.
>
> ```bash
> lab setup tar-backup
> lab shell
> lab check tar-backup
> ```
>
> - [ ] Lab `tar-backup` passed

**Practice:**

- [ ] Back up a directory containing a file with an ACL (`setfacl -m u:nobody:r file`) with and without `--acls`, restore both, and compare with `getfacl`
- [ ] **RHEL:** back up `/etc/ssh` with and without `--selinux`, restore to `/root/restore`, compare `ls -Z`
- [ ] Extract an archive of root-owned files as a normal user, and check who owns the result
- [ ] Create `sha256sum` checksums for an archive, corrupt a copy (`truncate -s -100 copy.tar.gz`), and see `sha256sum -c` and `gzip -t` fail
- [ ] RHEL 10: install `star`, archive a directory that has an ACL (`setfacl -m u:nobody:r file`) with `star -c -f=/root/acl.star -acl -xattr -H=exustar -C / dir`, extract it to `/tmp/starcheck` and confirm the ACL with `getfacl`

## 7. ZIP Files

```bash
zip -r project.zip project/            # create (recursive)
unzip -l project.zip                   # list
unzip project.zip -d /tmp/unzipped     # extract into a directory
unzip project.zip 'project/src/*' -d /tmp/only-src
unzip -o bundle.zip                    # overwrite without asking
zip -r site.zip public/ -x '*.map' '*/.DS_Store'   # exclude patterns
```

- ZIP stores Unix permissions only partly, and **doesn't store ownership**. Use `tar` for Linux backups.
- `zip -e`/`-P` "password protection" uses weak legacy encryption. For real secrecy, encrypt properly (Advanced A7).
- On hosts without `unzip` but with Python: `python3 -m zipfile -e bundle.zip ./out/` (also `-l` to list, `-c` to create).
- `bsdtar` (package `bsdtar`/`libarchive-tools`) can read **almost any** format, including `.zip`, `.7z`, `.iso`, and `.cpio`: `bsdtar -xf file.zip`.

**Practice:**

- [ ] `zip -r`, `unzip -l`, `unzip -d`; extract with `python3 -m zipfile -e`

---

## 8. Streaming `tar` Over SSH (No Intermediate File)

When copying a directory tree to another server and there's no disk space for an archive (or you just want speed), stream it:
```bash
# Push /var/lib/app/data from here to prod-web-02 (compressed in transit)
tar -cf - -C /var/lib/app data | zstd -T0 | ssh deploy@prod-web-02 "zstd -d | tar -xf - -C /var/lib/app"

# Pull from a remote host into a local directory
ssh deploy@old-server "tar -czf - -C /srv site" | tar -xzf - -C /srv

# Local copy that preserves everything (an old-school alternative to cp -a)
tar -cf - -C /src . | tar -xpf - -C /dst
```
- `-f -` means "the archive is stdin/stdout" (see [[Redirects]]).
- Run the remote side with `sudo` if ownership must be restored (`ssh host "sudo tar -xpf - -C /dst"`; needs passwordless sudo or `ssh -t`).
- For repeated or resumable copies, **`rsync -a`** is usually better (see [[Moving Files / Directories]]). The tar pipe shines for **one-off bulk copies of many small files**, where it is often faster.

**Practice:**

- [ ] Stream-copy locally: `tar -cf - -C ~/lab/archive project | tar -xf - -C /tmp/streamed`

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Package names | `tar gzip bzip2 xz zstd zip unzip` | `tar gzip bzip2 xz-utils zstd zip unzip` |
| GNU tar version | RHEL 10: 1.35, RHEL 9: 1.34 (`--zstd` OK). RHEL 8: 1.30 (no `--zstd`; use `-I zstd`) | Current LTS: 1.34+ |
| SELinux labels in tar | `--selinux` matters | Not relevant (AppArmor) |
| Rotated logs | Date suffix, **uncompressed** by default (`messages-YYYYMMDD`) | Numbered, **gzip-compressed** (`syslog.2.gz`) |
| `pigz` (parallel gzip) | `dnf install pigz` | `apt install pigz` |
| `p7zip` / `7z` | EPEL (`p7zip`) or `7zip` package depending on release | `apt install 7zip` (newer) / `p7zip-full` (older) |
| Package payloads | RPM: inspect with `rpm2cpio pkg.rpm \| cpio -t` | DEB: `dpkg-deb -c pkg.deb`, extract with `dpkg-deb -x` |
| Bare-metal / system backup tool | **ReaR** (Relax-and-Recover), included in RHEL | ReaR also available; often cloud snapshots |

---

## 10. What You Will Run Into at Work (Legacy & Cross-Platform Quirks)

- **macOS archives (`bsdtar`).** Archives made on macOS can contain AppleDouble files (`._filename`) and `.DS_Store`, and produce `Ignoring unknown extended header keyword 'LIBARCHIVE.xattr...'` warnings on Linux. Silence them with `tar --warning=no-unknown-keyword -xf mac.tar.gz`, delete the junk with `find . -name '._*' -delete`, and ask Mac users to create archives with `COPYFILE_DISABLE=1 tar -czf ...`.
- **Single-threaded `gzip` bottlenecks.** Old backup cron jobs (`tar -czf backup.tar.gz /data`) max out **one** CPU core while the others sit idle. Switching to **`-I pigz`** (same `.gz` format) or **`-I 'zstd -T0'`** often cuts runtime by several times, depending on disk speed and core count.
- **Minimal containers missing tools.** Distroless, Alpine, and UBI-minimal images may lack `unzip`, `xz`, or even `tar`. Use `python3 -m zipfile`, `busybox tar`, or a multi-stage build that extracts in a fuller image.
- **"Argument list too long"** when archiving `*` in a directory with huge numbers of files. Archive the directory itself (`tar -cf x.tar dir/`), or feed names with `find ... -print0 | tar --null -T - -cf x.tar`.
- **Archives larger than the disk.** Stream directly to another host (section 8), to cloud storage (`tar ... | aws s3 cp - s3://bucket/backup.tar.zst`), or **split** them: `tar -czf - dir | split -b 4G - backup.tar.gz.part-`, rejoined with `cat backup.tar.gz.part-* | tar -xzf -`.
- **Modern backup tools.** In production, raw `tar` cron jobs are increasingly replaced by deduplicating, encrypted backup tools (**restic**, **BorgBackup**, **Kopia**), enterprise suites (Veeam, Commvault, Bacula/Bareos), or **snapshots** (LVM, ZFS/Btrfs, cloud volume snapshots). `tar` remains the universal format for **moving** and **packaging** files, and is the fallback that always works.

---

## 11. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tar -czf` on multi-core servers | `tar -I 'zstd -T0' -cf ...` or `-I pigz` | Uses all cores; zstd is also smaller and faster to decompress |
| `.tar.bz2` everywhere | `.tar.zst` (speed) or `.tar.xz` (size) | bzip2 is slower than both, with no advantage. Keep it for the exam and for old systems |
| Absolute paths in archives (`tar -czf b.tgz /etc`) | `-C / etc` | Explicit relative paths; no warnings; predictable restores |
| Extracting straight into place | Extract to a scratch dir, compare (`diff -r`), then copy | No accidental rollbacks or tarbombs |
| `zip -P password` / `tar` + nothing | `tar ... \| age -r <pubkey>` or `gpg --symmetric` | Real encryption |
| Nightly full `tar` backups, never tested | restic/borg/snapshots + **regular restore tests** | Deduplication, encryption, retention, verified recovery |
| `cpio` for everything (very old Unix) | `tar`; `cpio` survives in **initramfs** and **RPM payloads** | You'll still meet it when inspecting boot images and packages |
| `dd` of whole disks as "backups" | Filesystem-aware tools, snapshots, ReaR | `dd` copies empty space and live-changing data; still useful for images and disk cloning |

**Practice:**

- [ ] Without notes: create `/root/local.tar.bz2` containing `/usr/local`, verify it with `tar -tjf`, then extract it into `/tmp/check` and compare with `diff -r /usr/local /tmp/check/usr/local`
- [ ] Same with `/root/etc.tar.gz` containing `/etc`

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`tar -cfz`**: `f` must come last (the archive gets named `z`).
> 2. **Extracting without listing first**: tarbombs, overwritten files.
> 3. **Extracting a backup over live data** instead of into a scratch directory.
> 4. **`gzip file`** and being surprised that the original is gone (use `-k`).
> 5. **Trying to `gzip` a directory**: tar it first.
> 6. **Expecting a non-root extract to restore ownership.**
> 7. **Forgetting `--acls --xattrs --selinux`** for full-fidelity system backups (RHEL).
> 8. **Archiving a running database's data files.**
> 9. **Never testing a restore.**
> 10. **Wrong extension for the compression** (`tar -czf backup.tar.bz2`): misleading for the next admin and for exam checkers. Run `file` on it.
> 11. **Putting `--exclude` after the source paths.**

**Practice:**

- [ ] Make the `-cfz` mistake once and find the file named `z`

---

## 13. Self-Check Questions

> [!question]- 1. What's the difference between archiving and compressing?
> Archiving bundles many files (with structure and metadata) into one; compression makes a single stream or file smaller. `tar` archives, and `gzip`/`bzip2`/`xz`/`zstd` compress.

> [!question]- 2. Which `tar` options create, list, and extract? What does `-f` do?
> `-c` create, `-t` list, `-x` extract. `-f` names the archive file and must be followed directly by the file name.

> [!question]- 3. Which flags select gzip, bzip2, and xz?
> `-z` gzip, `-j` bzip2, `-J` xz (and `--zstd` for zstd).

> [!question]- 4. How do you extract an archive into `/opt/app` instead of the current directory?
> `tar -xf archive.tar.gz -C /opt/app`.

> [!question]- 5. What is a tarbomb, and how do you avoid it?
> An archive with no single top-level directory, so extraction scatters files everywhere. List it first with `tar -tf`, and extract into an empty directory with `-C`.

> [!question]- 6. You ran `gzip report.txt`. Where's your original?
> Gone, replaced by `report.txt.gz`. Use `gzip -k` to keep it, or `gunzip` to get it back.

> [!question]- 7. How do you search a compressed log without unpacking it?
> `zgrep pattern file.gz` (or `zcat file.gz | grep pattern`).

> [!question]- 8. Which algorithm would you pick for fast backups? For maximum compatibility? For the smallest file?
> zstd; gzip; xz.

> [!question]- 9. What extra options does a full-fidelity system backup need on RHEL?
> `--acls --xattrs --selinux` (run as root, with `-p` on extract).

> [!question]- 10. Why shouldn't you `tar` a running PostgreSQL data directory?
> The files change during archiving, so the copy can be inconsistent and fail to restore. Use `pg_dump`/`pg_basebackup`, stop the service, or use a snapshot.

> [!question]- 11. How do you check that an archive is readable without extracting it?
> `tar -tf archive > /dev/null && echo OK` (or `gzip -t` / `zstd -t`), plus a stored `sha256sum`.

> [!question]- 12. How do you copy a directory to another server without creating an archive file on disk?
> Stream it: `tar -cf - -C /src dir | ssh host "tar -xf - -C /dst"` (add a compressor in the pipe if useful).

> [!question]- 13. Why might a backup job using `tar -czf` be slow on a 16-core server, and how do you fix it?
> gzip uses one core. Use `-I pigz` or `-I 'zstd -T0'`.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> Formats, incremental backups, security, and package internals.

### A1. Tar formats

GNU tar writes the `gnu` format by default; `--format=posix` (pax) is the modern standard. It supports long file names, large files, sub-second timestamps, and the extended headers used for ACLs, xattrs, and SELinux. Use pax when archives must be portable to other tar implementations (bsdtar on macOS, BusyBox). `tar --show-defaults` shows your build's defaults.

### A2. Incremental backups with GNU tar

```bash
# Level 0 (full): creates/updates the snapshot file that records what was backed up
tar --listed-incremental=/var/backups/srv.snar -czf srv-full-$(date +%F).tar.gz -C / srv
# Later runs with the same .snar file store only what changed
tar --listed-incremental=/var/backups/srv.snar -czf srv-incr-$(date +%F).tar.gz -C / srv
# Restore: extract the full, then each incremental in order, with /dev/null as the snapshot file
tar --listed-incremental=/dev/null -xzf srv-full-....tar.gz -C /restore
```
This works, but it's fiddly. Dedicated tools (restic, borg) are simpler and safer for real backup schedules.

### A3. Compression tuning

- `zstd -T0` (all cores), levels `-1`…`-19`, `--ultra -22`; `--long` (bigger window) for huge, repetitive data; `--adapt` adjusts to the pipe speed. Training dictionaries (`zstd --train`) massively improve compression of many small, similar files.
- `xz -T0 -9e` (multi-threaded, maximum); watch memory use at high levels.
- `pigz -p 8` / `pbzip2` / `pixz`: parallel versions of gzip, bzip2, and xz.
- Pass options via `tar -I 'zstd -T0 -10'`, or the environment variables `ZSTD_CLEVEL`, `ZSTD_NBTHREADS`, `XZ_OPT='-T0 -6'`, `GZIP=-9` (the last is deprecated in newer gzip).
- Compression is pointless for already-compressed data (media, `.gz`, encrypted files). It just burns CPU. `tar -cf` without a compressor is fine there.

### A4. `cpio`, RPMs, DEBs, and initramfs

```bash
# RHEL: extract one file from a package without installing it
dnf download openssh-server
rpm2cpio openssh-server-*.rpm | cpio -idmv './etc/ssh/sshd_config'
# Ubuntu: same idea
apt download openssh-server
dpkg-deb -c openssh-server_*.deb          # list
dpkg-deb -x openssh-server_*.deb /tmp/pkg # extract
# Inspect the initramfs (the early boot image)
lsinitrd /boot/initramfs-$(uname -r).img | head      # RHEL (dracut)
lsinitramfs /boot/initrd.img-$(uname -r) | head      # Ubuntu
```
This is useful for recovering a default config file you deleted, or checking what ends up in the boot image.

### A5. Extracting untrusted archives safely

- GNU tar removes leading `/` and `../`, but an archive can contain a **symlink** (e.g. `link -> /etc`) followed by `link/passwd`. Modern GNU tar refuses to follow symlinks it extracted itself in dangerous ways, but other tools (and old versions) may not. Never extract untrusted archives **as root** into important places.
- As root, tar restores **ownership and SUID bits** from the archive. For untrusted input, use `--no-same-owner --no-same-permissions` (or extract as an unprivileged user).
- Zip archives have had "zip slip" path-traversal issues in many libraries and tools. The same rule applies: extract into an isolated, empty directory and inspect first.
- Decompression bombs (tiny files that expand to terabytes) exist. Check sizes with `tar -tvf` / `gzip -l` / `unzip -l` before extracting on small disks, or extract inside a quota-limited location.

### A6. Sparse files, hard links, and special files

- `-S` / `--sparse` stores sparse files (VM disk images, databases) efficiently instead of archiving gigabytes of zeros.
- tar stores **hard links** as links (once per inode), so restored hard links stay linked (see [[Soft Links / Hard Links]]).
- Device files, FIFOs, and sockets: tar archives device nodes and FIFOs (as root), and **skips sockets** (`socket ignored`), which is harmless. Exclude `/proc`, `/sys`, `/dev`, `/run`, and `/tmp` when archiving a whole system: `--one-file-system` stays on one filesystem.

### A7. Encrypting archives

```bash
# Modern: age (simple, public-key or passphrase)
tar -cf - -C /srv data | zstd -T0 | age -r age1examplepublickey... > data.tar.zst.age
age -d -i key.txt data.tar.zst.age | zstd -d | tar -xf - -C /restore

# Classic: GnuPG symmetric (passphrase)
tar -czf - -C /srv data | gpg --symmetric --cipher-algo AES256 -o data.tar.gz.gpg
gpg -d data.tar.gz.gpg | tar -xzf - -C /restore
```
`age` is in EPEL (RHEL) and the Ubuntu repos; `gpg` is installed on both. Encryption matters for backups that leave the server. In the EU, backups containing personal data fall under **GDPR**, so encryption at rest and controlled key handling are standard expectations.

### A8. `dd` for images

```bash
sudo dd if=/dev/vdb of=/root/vdb.img bs=4M status=progress conv=fsync   # raw disk image
sudo dd if=/dev/vdb bs=4M status=progress | zstd -T0 > vdb.img.zst      # compressed on the fly
xzcat ubuntu.img.xz | sudo dd of=/dev/sdX bs=4M status=progress conv=fsync   # write an image to a USB disk (CHECK sdX!)
```
`dd` copies **raw blocks**, including empty space and possibly inconsistent data if the device is mounted read-write. Double-check `of=`: writing to the wrong disk destroys it instantly. It's useful for disk images, cloning, and writing installers. See [[11 - Disks and Filesystems]].

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Create gzip / bzip2 / xz / zstd | `tar -czf a.tar.gz dir` · `-cjf a.tar.bz2` · `-cJf a.tar.xz` · `--zstd -cf a.tar.zst` |
| Create, compressor from extension | `tar -caf a.tar.zst dir` |
| Multi-core | `tar -I 'zstd -T0' -cf a.tar.zst dir` · `tar -I pigz -cf a.tar.gz dir` |
| Relative paths | `tar -czf a.tar.gz -C / etc/nginx` |
| List | `tar -tvf a.tar.gz` |
| Extract (auto-detect) into a dir | `tar -xf a.tar.gz -C /target` |
| Extract one file | `tar -xf a.tar.gz -C /tmp path/in/archive` |
| Drop the top folder | `--strip-components=1` |
| Don't overwrite | `-k` |
| Exclude | `--exclude='*.log' --exclude-vcs` (before the paths) |
| Full metadata (root) | `--acls --xattrs --selinux` · extract with `-p` · `--numeric-owner` |
| Compress / keep original | `gzip -k f` · `bzip2 -k f` · `xz -k f` · `zstd f` |
| Decompress | `gunzip` · `bunzip2` · `unxz` · `unzstd` (or `-d`) |
| Read compressed text | `zcat` / `zless` / `zgrep` · `bzcat` · `xzcat` · `zstdcat` |
| Test integrity | `tar -tf a > /dev/null` · `gzip -t` · `zstd -t` · `sha256sum -c` |
| ZIP | `zip -r a.zip dir` · `unzip -l a.zip` · `unzip a.zip -d dir` |
| Stream to another host | `tar -cf - -C /src d \| ssh h "tar -xf - -C /dst"` |
| What is this file? | `file archive` |

---

## Connections
- **Parent:** [[04 - Working with Files]]
- **Sibling Sub-Nodes:** [[File Permissions]], [[Copying and Renaming]], [[Soft Links / Hard Links]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[03 - Shell and Other Basics]], [[11 - Disks and Filesystems]], [[SSH & Tunneling|SSH]]
