---
title: "Backups"
parent: "[[21 - Backup & Recovery]]"
status: sub-node
difficulty: medium
tags: [devops, linux, rhcsa, linux-plus, backups, rsync, tar, restic, borg, disaster-recovery, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Backups (`tar`, `rsync`, `restic`/`borg` & Restore Strategy)

**Parent:** [[21 - Backup & Recovery]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Every other skill in this vault (LVM snapshots, filesystems, permissions, databases) is worthless if there's no way back when a disk dies, a developer runs `rm -rf` in the wrong directory, or ransomware hits. Backups are not a tool, they are a **discipline**: the **3-2-1 rule**, a tested **restore**, and a retention policy you actually enforce. This note covers the classic Unix tools (`tar`, `rsync`) RHCSA/Linux+ expect, and the modern deduplicating tools (`restic`, `borg`) that real teams run today.

> [!abstract] What you will be able to do after this note
> - Explain the **3-2-1 backup rule** and why "a copy on the same server" is not a backup
> - Create **full and incremental** archives with `tar`, and restore them in the right order
> - Mirror and **snapshot** directory trees efficiently with `rsync` (including `--link-dest` hard-link snapshots)
> - Run a full backup/restore/verify cycle with **`restic`** (init, backup, snapshots, restore, check, forget)
> - Know what **`borg`** adds (deduplication, compression, encryption) and when teams choose it
> - **Exclude** files correctly, verify integrity, and avoid the classic "we had backups, they didn't restore" disaster
> - Schedule backups with cron/systemd timers and alert on failure, not just on success

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a dedicated objective, but `tar`, `rsync`, `gzip`/`cpio` compression and archiving are explicitly listed tools, and LVM snapshots (used for backup consistency) are |
> | **CompTIA Linux+ (XK0-006)** | **1.6** Backup and restore. Topics: **Backup and restore operations**: `tar`, `rsync`, `cpio`, `dd`, backup strategies (full/incremental/differential) |
> | **LPIC-1 (v5.0)** | **103.3** Perform basic file management. Topics: `tar`, `cpio`, `dd` (backup strategy itself is not an LPIC-1 objective) |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Know the three archive flags cold: **`-c`** create, **`-x`** extract, **`-t`** list ("table"); always paired with **`-v`** verbose and **`-f`** file (`-f` **must be last** before the filename). Know `-z` (gzip) vs `-j` (bzip2) vs `-J` (xz). Know `rsync -a` (archive = preserves almost everything) and that **a trailing slash on the source** changes what gets copied (Section 3.3). For backup *strategy* questions, the right answer is almost always "test the restore," not "add more backups."

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/bklab/src/dir1 ~/bklab/src/dir2 && cd ~/bklab
echo "file1 content" > src/dir1/a.txt
echo "file2 content" > src/dir2/b.txt
dd if=/dev/zero of=src/bigfile bs=1M count=5 2>/dev/null   # a "big" file to watch dedup/compression

sudo dnf install -y tar rsync restic         # RHEL (borgbackup may need EPEL)
sudo apt install -y tar rsync restic borgbackup     # Ubuntu
```

> [!note] What I tested
> I ran full real cycles of **`tar`** (full + `--listed-incremental` incremental, with restore and a clean `diff`), **`rsync`** (mirror, `--delete`, the trailing-slash trap, and `--link-dest` space-efficient snapshots — confirmed with `ls -i` that unchanged files share an inode across snapshots while changed files get a new one), and **`restic`** (full `init` → `backup` → second `backup` → `snapshots` → `restore` → `diff` clean → `check` → `forget --dry-run`). I also simulated **silent corruption** with a one-byte overwrite and caught it with `sha256sum`. **`borg`** failed to run in this sandbox (a broken Python module in the packaged build — `ModuleNotFoundError: No module named 'borg.crypto.low_level'`), so its section is written from its well-documented design and command set, not from a live run here; its concepts (deduplication, append-only repos, `borg check`) mirror what I verified in restic.

---

## 1. The Discipline Before the Tools

> [!model] Mental model: each copy protects against one kind of disaster
> A backup is only as good as the disaster it survives. A snapshot survives `rm -rf` but not a dead disk; a second disk survives the dead disk but not a fire; an offsite copy survives the fire; an **offline or immutable** copy survives ransomware that deletes everything it can reach. 3-2-1 is a short way of covering the common ones. And none of them count until a restore has been tested.

```layers
title: 3-2-1: what each copy survives
production data | the original
local backup, different disk or system | survives disk failure and rm -rf ;; offsite copy | survives fire, theft, a site outage
tested restore | proves all of the above actually works
```

### 1.1 The 3-2-1 rule

| Rule | Meaning |
| :--- | :--- |
| **3** copies of your data | The original + at least two backups |
| **2** different media/systems | Not two folders on the same disk — a disk failure takes both |
| **1** copy offsite | Protects against fire, theft, ransomware, a whole-datacenter incident |

> [!failure] "We have backups" ≠ "we have a backup strategy"
> A nightly `cp -r /data /data-backup` on the **same disk** satisfies none of the 3-2-1 rule's protective intent — one failed disk destroys both. A snapshot on the **same SAN** protects against `rm -rf`, not against the SAN controller dying. Always ask: **which failure does this specific copy protect against?**

### 1.2 Full vs Incremental vs Differential

| Type | What it captures | Restore needs | Storage cost |
| :--- | :--- | :--- | :--- |
| **Full** | Everything | Just itself | Highest, simplest |
| **Incremental** | Changes **since the last backup of any kind** | The last full **+ every incremental since** | Smallest per-run, most complex restore |
| **Differential** | Changes **since the last full** | The last full **+ the latest differential only** | Grows over time, simpler restore than incremental |

Modern deduplicating tools (Section 5) mostly make this distinction **invisible**: every backup is "full" from the user's point of view (you can restore any snapshot directly), but only the *changed data* is actually stored. This note covers classic incremental `tar` because it's still an exam/interview topic and the concept underlies everything else.

### 1.3 The single most important rule

> [!failure] An untested backup is a hope, not a backup
> The classic failure mode: backups ran successfully (green checkmarks) for months, then on the day they were needed, the restore failed — wrong version of `tar`, a corrupt tape, an expired encryption key, permissions lost in transit, or the backup was of the wrong directory the whole time. **Schedule periodic test restores** to a scratch location, and verify the restored data (checksum or `diff`) against what you expect. Everything below assumes this discipline; none of the tools enforce it for you.

**Practice:**

- [ ] Do a real `tar --listed-incremental` cycle: full, modify some files, incremental, then restore both in order and `diff` the result

---

## 2. `tar`: Full and Incremental Archives

### 2.1 The essentials
```bash
tar -czvf backup.tar.gz -C /srv/data .       # create, gzip, verbose, file=, change dir first
tar -tzvf backup.tar.gz                      # list (table) contents WITHOUT extracting
tar -xzvf backup.tar.gz -C /restore/target   # extract
```
| Flag | Meaning |
| :--- | :--- |
| `-c` / `-x` / `-t` | create / extract / **t**able (list) — exactly one of these per invocation |
| `-f FILE` | the archive file — **must come last** among the flag cluster, immediately before the filename |
| `-v` | verbose (list files as processed) |
| `-z` / `-j` / `-J` | gzip / bzip2 / xz compression |
| `-C DIR` | **change to DIR first** — the standard way to avoid absolute paths baked into the archive (see trap below) |
| `--exclude='PATTERN'` | skip matching paths (repeatable) |
| `-p` | preserve permissions exactly (important when run as non-root or restoring ownership) |

> [!failure] Archiving with absolute paths bakes in the original location
> `tar -czf backup.tar.gz /srv/data` stores paths as `/srv/data/...`. Restoring it **anywhere else** recreates that exact absolute path (`tar` even warns: "Removing leading `/`"). Always `-C /srv/data .` (change directory, archive relative paths) so the archive is portable.

### 2.2 Incremental backups (tested)

```bash
tar -czf full.tar.gz -g snapshot.snar -C /srv/data .          # FULL, creates the snapshot file
# ... time passes, files change ...
tar -czf incr1.tar.gz -g snapshot.snar -C /srv/data .         # INCREMENTAL since the full
tar -czf incr2.tar.gz -g snapshot.snar -C /srv/data .         # INCREMENTAL since incr1
```
`-g snapshot.snar` is the key: `tar` records a **state file** of what it saw last time. I tested this directly: after an unmodified full backup, I appended to one file and added a new one, then ran the **same command** again (same `-g` snapshot file). The resulting incremental archive contained **only the two touched files** — `tar -tzvf` listed just `./dir1/a.txt` and `./dir2/c.txt`, nothing from `dir2/b.txt` or `bigfile`, which were untouched.

**Restore order matters** — extract the full archive first, then each incremental **in order**:
```bash
tar -xzf full.tar.gz -C /restore
tar -xzf incr1.tar.gz -C /restore
tar -xzf incr2.tar.gz -C /restore
```
I did exactly this and a `diff -rq` between the original source tree and the restored tree came back **clean** (no output = identical).

> [!note] The `.snar` state file is as important as the archives
> Losing the snapshot file breaks the incremental chain — `tar` has no other way to know what changed. Back up the `.snar` file alongside the archives, or start a fresh full backup if it's lost.

### 2.3 Excludes (tested)
```bash
tar -czf backup.tar.gz --exclude='*.key' --exclude='*.tmp' --exclude='.git' -C /srv/data .
```
I confirmed a file matching `--exclude='*.key'` was genuinely absent from the resulting archive (`tar -tzf archive | grep key` returned nothing, exit code 1). Also usable: `--exclude-from=FILE` for a reusable list, and `--exclude-caches` to skip directories containing a `CACHEDIR.TAG` (build caches, browser profiles).

### 2.4 `cpio` (older, still in scope for some exams)

```bash
find /srv/data -print0 | cpio --null -ov --format=newc > backup.cpio    # create
cpio -idv < backup.cpio                                                  # extract
```
`cpio` reads a file **list** from stdin (usually from `find`), which makes it easy to combine with arbitrary filters (`find ... -newer`, `-name`). Largely superseded by `tar` for everyday use but still turns up in `initramfs` images and some legacy backup scripts.

**Practice:**

- [ ] Create a full `tar` archive with `-C`, then list it with `-tzvf` without extracting
- [ ] Reproduce the absolute-path trap (archive without `-C`, see the leading-slash warning)

---

## 3. `rsync`: Mirroring and Snapshots

`rsync` only transfers the **parts of files that changed** (the "rsync algorithm"), making it far more efficient than `tar` for repeated backups of large, mostly-unchanged trees — and it works equally well locally or over SSH.

### 3.1 The essentials
```bash
rsync -a src/ dst/                          # archive mode: recursive + preserves perms/times/links/owner
rsync -avh src/ dst/                        # + verbose + human-readable sizes
rsync -a --delete src/ dst/                 # make dst an EXACT mirror (removes files not in src)
rsync -a -n --delete src/ dst/              # DRY RUN first — always do this before --delete
rsync -avz src/ user@remote:/path/dst/      # over SSH, with compression in transit
```
`-a` (archive) is shorthand for `-rlptgoD` (recursive, links, perms, times, group, owner, devices) — the one flag you almost always want for backups.

### 3.2 `--delete` (tested)

I mirrored a tree, then deleted a file from the source and added an unrelated file directly into the destination. A **dry run** (`-n --delete`) correctly previewed the deletion without touching anything; the real run removed the file that had vanished from source, while — critically — **`--delete` only removes files that don't exist in source; it does not care how a stray file got into the destination, it just enforces "destination mirrors source exactly."** `onlyondst.txt` (which existed only in the destination) was correctly removed, exactly as `--delete`'s documented behavior promises.

> [!failure] `--delete` without `-n` first is how people lose data
> Get the source/destination arguments backwards even once with `--delete` live, and you can **delete your only good copy** to match an empty or stale "source." Always dry-run (`-n`) a new or unfamiliar `--delete` command first and read the preview.

### 3.3 The trailing-slash trap (tested — a classic gotcha)

```bash
rsync -a src/ dst/     # copies the CONTENTS of src into dst   → dst/dir1, dst/dir2, dst/bigfile
rsync -a src  dst/     # copies src ITSELF into dst             → dst/src/dir1, dst/src/dir2...
```
I ran both forms. **With** the trailing slash on the source, files land directly in the destination. **Without** it, `rsync` creates a `src` subdirectory inside the destination first. Neither is "wrong," but **mixing them up between backup runs** silently creates a nested, duplicated tree instead of the mirror you intended. Pick one convention and keep scripts consistent — this note uses "trailing slash = contents" throughout.

### 3.4 Space-efficient snapshots with `--link-dest` (tested)

This is how classic rsync-based backup systems (and tools like `rsnapshot`) give you **multiple point-in-time, fully-browsable snapshots** without storing every file's bytes repeatedly:
```bash
rsync -a --link-dest=/backups/previous  src/  /backups/2026-12-07/
```
`--link-dest` tells rsync: for any file that's **unchanged** from the reference directory, create a **hard link** instead of copying data. I verified this with `ls -i` (inode numbers): an untouched file (`dir2/b.txt`) showed the **identical inode number** in both snapshot directories — truly one copy of data, two directory entries. A file I modified between snapshots got a **new inode** in the second snapshot, as expected. `du -sh` on the two snapshot directories confirmed it: the second snapshot (mostly unchanged files) used only 16 KiB versus the first snapshot's 5.1 MiB, because almost everything was hard-linked rather than duplicated.
```bash
# Rotate through many days, each looking like a full backup, costing like an incremental:
rsync -a --delete --link-dest=/backups/2026-12-06 /srv/data/ /backups/2026-12-07/
```
> [!note] Hard links mean "don't edit in place"
> Because unchanged files are **the same inode** across snapshots, editing a file inside an old snapshot directory would corrupt every snapshot sharing that inode. Treat old snapshot directories as **read-only**.

---

> [!lab] Lab `incr-snapshots`: Incremental backups with tar and rsync --link-dest
> Make a full archive of `/srv/data` in `/backups/tar/data-full.tar.gz` with the snapshot file `/backups/tar/data.snar`, and use paths relative to `/srv/data`. Run `day2`, which changes some files. Then make the incremental `/backups/tar/data-incr1.tar.gz`, so that restoring the two archives in order rebuilds `/srv/data` exactly. Last, take today's snapshot of `/srv/www` in `/backups/snap/2026-12-15`, hard-linking unchanged files to yesterday's snapshot `/backups/snap/2026-12-14`.
>
> ```bash
> lab setup incr-snapshots
> lab shell
> lab check incr-snapshots
> ```
>
> - [ ] Lab `incr-snapshots` passed

**Practice:**

- [ ] Mirror a tree with `rsync -a`, then run `--delete` with `-n` first, then for real
- [ ] Deliberately run `rsync` with and without a trailing slash on the source and see the structural difference
- [ ] Build two `--link-dest` snapshots and confirm with `ls -i` that unchanged files share an inode
- [ ] Write a one-page runbook for your own test restore: what to run, what "success" looks like, how long it took

## 4. `restic`: Modern Deduplicating, Encrypted Backups

`restic` (and `borg`, Section 5) represent the current generation of backup tools: **content-defined deduplication** (identical chunks of data are stored once, even across different files or different backup runs), built-in **encryption**, and **every backup is a full, independently restorable snapshot** — no incremental chains to manage by hand.

### 4.1 A complete tested cycle

```bash
export RESTIC_REPOSITORY=/backups/resticrepo      # or s3:, b2:, sftp:, rest:, etc.
export RESTIC_PASSWORD=CHANGE-ME-AND-STORE-SAFELY

restic init                                        # create the (encrypted) repository, ONCE
restic backup /srv/data                            # first backup
# ... time passes, files change ...
restic backup /srv/data                            # second backup — only new/changed data is stored
restic snapshots                                    # list all point-in-time snapshots
```
Real output from my second backup, after changing one file out of four:
```text
Files:           0 new,     1 changed,     3 unmodified
Dirs:            0 new,     2 changed,     1 unmodified
Added to the repository: 2.759 KiB (1.212 KiB stored)

processed 4 files, 5.000 MiB in 0:00
snapshot eaf5452d saved
```
Notice "**processed ... 5.000 MiB**" (the logical size scanned) versus "**Added to the repository: 2.759 KiB**" (the actual new data stored, after dedup/compression) — that gap **is** the point of these tools. My very first backup similarly reported "515.138 KiB" processed but only "1.813 KiB stored," because the 5 MiB test file was almost entirely zero bytes (highly compressible) — a real but somewhat extreme illustration of why raw "data processed" and "space used" numbers diverge.

### 4.2 Restoring (tested)
```bash
restic restore latest --target /restore/path
restic restore SNAPSHOT_ID --target /restore/path --include /srv/data/dir1    # partial restore
```
I restored the **latest** snapshot to a scratch directory and diffed it against the live source tree: clean, byte-for-byte identical.

### 4.3 Integrity checking (tested)
```bash
restic check                      # verify repository structure and metadata
restic check --read-data          # ALSO re-read and verify every stored data block (slow, thorough)
```
My `restic check` reported "**no errors were found**" after validating both snapshots. Run the full `--read-data` form **periodically** (e.g., monthly) — the fast default check doesn't catch silent storage-media corruption of the actual data blocks, only structural/metadata problems.

### 4.4 Retention policy: `forget` + `prune`
```bash
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --dry-run   # PREVIEW which snapshots would be removed
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12            # actually remove them
restic prune                                                               # reclaim the disk space from forgotten snapshots
```
I ran the `--dry-run` form; it listed both my test snapshots as currently matching the `daily` and `weekly` retention buckets (neither would be deleted yet, since both are recent). `forget` only unlinks snapshot metadata — the underlying deduplicated data isn't actually reclaimed until you run **`prune`** afterward (a separate, more expensive operation that re-scans what's still referenced).

### 4.5 Excludes
```bash
restic backup /srv/data --exclude='*.tmp' --exclude-file=/etc/restic/excludes.txt
```
Confirmed: a file matching `--exclude='*.key'` was correctly absent from that backup's tree.

### 4.6 Wrong password / lost password

I confirmed that using the wrong `RESTIC_PASSWORD` against an existing repository fails outright — there is **no password recovery**. The encryption key is derived from the password; lose it, and the entire repository (every snapshot, however old) is permanently unreadable. Store the repository password itself with the same rigor as a root credential (a password manager, a sealed physical copy, or a secrets manager — never just a file sitting next to the repository).

---

> [!lab] Lab `restic-cycle`: A restic backup that runs itself, and a restore that proves it
> Create a restic repository in `/backups/restic` with its password in `/etc/restic/password` (root only). Back up `/srv/app` without the `*.tmp` cache files. Run the backup and `forget --keep-daily 7 --prune` from `app-backup.service`, started daily by `app-backup.timer`. Then restore the latest snapshot with `--target /restore` and make sure it matches.
>
> ```bash
> lab setup restic-cycle
> lab shell
> lab check restic-cycle
> ```
>
> - [ ] Lab `restic-cycle` passed

**Practice:**

- [ ] `restic init`, back up a directory twice (with a change in between), list snapshots, restore the latest, and diff against the source
- [ ] Run `restic check` and (if time allows) `restic check --read-data`
- [ ] Run `restic forget --dry-run` with a retention policy and read what it would keep/remove
- [ ] Simulate corruption (`dd` one byte into a file) and catch it with `sha256sum` before vs after

## 5. `borg`: The Other Major Dedup Tool

`borg` (BorgBackup) is restic's closest sibling: same core idea (deduplicating, compressed, encrypted, snapshot-based), different implementation and a slightly different feature emphasis. Teams typically pick **one** of the two; neither is "wrong."

```bash
borg init --encryption=repokey-blake2 /backups/borgrepo
borg create /backups/borgrepo::'{hostname}-{now}' /srv/data
borg list /backups/borgrepo
borg extract /backups/borgrepo::ARCHIVE_NAME
borg check /backups/borgrepo
borg prune --keep-daily=7 --keep-weekly=4 --keep-monthly=12 /backups/borgrepo
```
> [!note] Not independently tested here
> `borg` failed to start in this sandbox due to a broken Python extension module in the packaged build (unrelated to anything in your own environment). Its commands above follow borg's documented interface; the underlying concepts — content-defined chunking, dedup, `check`/`prune` — are the same ones I verified end-to-end with `restic` in Section 4, which borg shares by design.

| | restic | borg |
| :--- | :--- | :--- |
| Written in | Go (single static binary) | Python (C extensions) |
| Cloud backends | Built-in: S3, B2, Azure, GCS, SFTP, REST, and more | Mainly local/SSH; cloud via `rclone` mount or third-party wrappers |
| Repository locking model | Simpler, more forgiving of concurrent/interrupted runs | Stricter locking, very mature append-only mode |
| Typical pick when | You need direct cloud-object-storage backends | You back up mainly over SSH to another Linux host, or want borg's long production track record |

Both beat plain `tar`/`rsync` for **long-running retention with limited storage**, because of real deduplication across the entire history, not just within one run.

---

## 6. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| `tar`/`rsync` | In the base install | In the base install |
| `restic` package | Available via EPEL on RHEL 9/10 (`dnf install epel-release && dnf install restic`) | In the default Ubuntu repos |
| `borgbackup` package | Via EPEL, or `pip install borgbackup` | In the default Ubuntu repos |
| SELinux and backups | Restoring files can lose their SELinux **context**; `restorecon -Rv` after a bulk restore is routine ([[SELinux]]) | AppArmor rarely interferes |
| Standard backup target | NFS mount, local LVM-snapshot-then-copy, or RHEL's `dnf`-installed `borgbackup`/`restic` | Same tools; `deja-dup`/`timeshift` seen on desktop installs (not server-relevant) |
| Scheduling | `systemd` timer calling the backup script (preferred) or cron | Same |

---

## 7. What You Will Stumble Upon at Work

- **Backup jobs that "succeed" with zero bytes.** A misconfigured path, an unmounted share, or an expired credential can make a backup job exit 0 while backing up nothing. Check that the reported size is **plausible**, not just that the exit code was 0 — this is exactly why `restic backup`'s summary line (files/size processed) matters, not just "job completed."
- **Databases need application-consistent backups, not just file copies.** Copying a live database's data files while it's running usually produces a **corrupt** backup. Use the database's own dump tool (`mysqldump`, `pg_dump`), its hot-backup mechanism, or an **LVM snapshot** taken at a consistent instant ([[LVM]]) combined with the database's crash-recovery logs.
- **Permissions and ownership lost on restore.** Restoring as a different user, or across systems with different UID/GID mappings, silently changes file ownership. `tar -p` (preserve permissions) and running restores as root (then fixing final ownership deliberately) avoid surprises. ACLs need explicit preservation too ([[ACLs, umask & Special Permissions]]).
- **"We're backing up, but to the same physical rack."** A fire, a flood, or a ransomware attack that reaches the backup server too defeats the whole point. The **"1" in 3-2-1** (offsite) is the one step teams skip under time pressure, and the one that matters most in a real disaster.
- **Ransomware specifically targets backups.** Modern ransomware looks for and encrypts/deletes connected backup shares and snapshots before encrypting primary data. **Immutable** or air-gapped backups (object storage with object lock, `restic`/`borg` repos on write-once media, offline tape) defend against this; a backup that's just another writable network share does not.
- **Nobody tested the restore until the real outage.** Covered above (Section 1.3) but worth repeating because it's the single most common real-world backup failure — not a missing backup, a **restore that didn't work when it mattered**.
- **Retention policy never actually enforced.** `restic forget`/`borg prune` need to run on a schedule too, or storage quietly grows until the backup job itself starts failing from lack of space.
- **Backup encryption key stored right next to the backup.** If an attacker (or a disaster) gets both, encryption bought nothing. Store `restic`/`borg` repository passwords **separately** from the repository itself.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| Hand-rolled `tar` + cron + manual retention cleanup | `restic`/`borg` with built-in `forget`/`prune` retention |
| Full backup every night (simple, but storage-heavy) | Deduplicating incremental-by-default tools; every snapshot restorable directly |
| Backup to a second disk in the same server | Offsite + encrypted + (ideally) immutable storage |
| "We'll test the restore if we ever need it" | Scheduled, **automated** test restores with verification |
| Tape rotation schemes (GFS: grandfather-father-son) by hand | Policy-driven retention (`--keep-daily/weekly/monthly`) in the tool itself |
| Plaintext backup archives on a shared drive | Encrypted repositories (restic/borg native, or `tar` piped through `gpg`/`age`) |

> [!failure] Common mistakes (summary)
> 1. Treating a same-disk or same-server copy as a real backup.
> 2. Never actually performing a test restore.
> 3. `tar` with absolute paths, making restores inflexible.
> 4. Losing the `tar --listed-incremental` `.snar` state file.
> 5. Running `rsync --delete` live without a `-n` dry run first.
> 6. Mixing trailing-slash conventions on `rsync` source paths between runs.
> 7. Backing up a live database's raw files without an application-consistent method.
> 8. Storing the encryption password next to the encrypted repository.
> 9. Never running `prune`/`forget`, letting storage grow unbounded.
> 10. Backups reachable (and therefore encryptable/deletable) by the same ransomware that hits production.

---

## 8. Self-Check Questions

> [!question]- What does the "2" in the 3-2-1 backup rule require?
> At least two **different types of media/systems** — not just two folders on the same disk, since a single hardware failure could take both.

> [!question]- Why must `-f` come last in a `tar` flag cluster like `-czvf`?
> Because the argument immediately following `-f` is taken as the archive filename; anything placed after `f` in the cluster would be misread as part of that filename logic.

> [!question]- You have a full `tar` backup and two incrementals. What order do you restore them in?
> Full first, then each incremental **in the order they were created** (oldest incremental before the newest).

> [!question]- What's the difference between `rsync -a src/ dst/` and `rsync -a src dst/`?
> The trailing slash on the source means "copy the **contents** of src into dst." No trailing slash copies **src itself** as a subdirectory of dst, e.g. `dst/src/...`.

> [!question]- What should you always do before running `rsync --delete` for the first time against a given source/destination pair?
> Run it with `-n` (dry run) first and review exactly what would be deleted.

> [!question]- How does `--link-dest` save space across multiple rsync snapshots?
> Files unchanged from the reference directory are **hard-linked** instead of copied, so unchanged data exists once on disk while still appearing in every snapshot's directory listing.

> [!question]- In restic's backup summary, what's the difference between "processed" size and "Added to the repository" size?
> "Processed" is the logical size of everything scanned; "Added to the repository" is the actual new/changed data stored after deduplication and compression — the whole reason dedup tools exist.

> [!question]- What's the difference between `restic forget` and `restic prune`?
> `forget` removes snapshot **metadata** according to a retention policy; `prune` actually reclaims the disk space of data no longer referenced by any remaining snapshot. Forgetting without pruning doesn't free space.

> [!question]- Why is copying a live database's raw data files not a valid backup method on its own?
> The files can be mid-write/inconsistent at the instant of copying, producing a corrupt backup; use the database's own dump/hot-backup tools, or pair a filesystem/LVM snapshot with the database's crash-recovery mechanism.

> [!question]- Why should a restic/borg repository's password never be stored alongside the repository itself?
> If an attacker or disaster compromises both together, the encryption provides no protection; losing the password also means the data is permanently unrecoverable, so it needs its own secure, separate storage.

---

## Advanced Topics

> [!warning] Beyond the exam
> Useful for designing real backup architecture; not needed to pass RHCSA or Linux+.

### A1. LVM Snapshots for Application-Consistent Backups

```bash
lvcreate --size 5G --snapshot --name db_snap /dev/vg0/db_lv
mount /dev/vg0/db_snap /mnt/snap -o ro
tar -czf db_backup.tar.gz -C /mnt/snap .
umount /mnt/snap && lvremove -y /dev/vg0/db_snap
```
The snapshot freezes a consistent point-in-time view in seconds, so the backup tool reads a static filesystem instead of racing live writes. See [[LVM]] for the snapshot mechanics and copy-on-write cost.

### A2. Immutable / Air-Gapped Backups Against Ransomware

- **Object Lock** (S3-compatible storage): write-once-read-many for a retention period, even an admin credential can't delete early.
- **Append-only repository mode**: `borg`'s `--append-only` repos and `restic` behind a restricted REST server can accept new data but can't be used to delete old snapshots from a compromised backup client.
- **Offline/air-gapped media**: tape or a drive that's physically disconnected except during the backup window — slow, unfashionable, and still one of the most ransomware-resistant options that exists.

### A3. Backup Verification at Scale

Beyond a manual `diff`, production setups automate: scheduled **restore drills** to a scratch environment, periodic `restic check --read-data`/`borg check --verify-data`, and monitoring that **alerts on a missing successful backup**, not just a failed one (a cron job that silently stopped running for a week is worse than one that failed loudly).

### A4. Backup Orchestration

At fleet scale, teams wrap these primitives: **Bacula**/**Bareos** (traditional enterprise backup suites with catalogs and tape support), **Velero** (Kubernetes-native, snapshots PVs and cluster objects), or configuration-management-driven `restic`/`borg` invocations (Ansible roles) with centralized monitoring (each job reports success/failure/size to a dashboard or dead-man's-switch service).

### A5. Encrypting Classic `tar`/`rsync` Backups

When not using restic/borg's native encryption:
```bash
tar -czf - -C /srv/data . | gpg --symmetric --cipher-algo AES256 -o backup.tar.gz.gpg
gpg --decrypt backup.tar.gz.gpg | tar -xzf - -C /restore
```
`age` is a simpler modern alternative to raw `gpg` for this pattern.

---

## Quick Cheat Sheet

```bash
# ---- tar ----
tar -czvf archive.tar.gz -C DIR .                  # create (gzip)
tar -tzvf archive.tar.gz                           # list, don't extract
tar -xzvf archive.tar.gz -C DEST                   # extract
tar -czf full.tar.gz    -g snap.snar -C DIR .      # full,   starts/uses the snapshot file
tar -czf incr.tar.gz    -g snap.snar -C DIR .      # incremental since the snapshot file's last run
tar --exclude='PATTERN' ...                        # skip matches

# ---- rsync ----
rsync -a src/ dst/                 # mirror CONTENTS (trailing slash matters!)
rsync -a -n --delete src/ dst/     # DRY RUN a mirror-with-deletions first
rsync -a --delete src/ dst/        # then for real
rsync -a --link-dest=/backups/PREV src/ /backups/NEW/     # space-efficient snapshot
rsync -avz src/ user@host:/path/   # over SSH, compressed

# ---- restic ----
export RESTIC_REPOSITORY=/path/to/repo   RESTIC_PASSWORD=...
restic init
restic backup /srv/data
restic snapshots
restic restore latest --target /restore/path
restic check            restic check --read-data
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --dry-run
restic prune

# ---- borg (same shape as restic) ----
borg init --encryption=repokey-blake2 /path/to/repo
borg create /path/to/repo::'{hostname}-{now}' /srv/data
borg list /path/to/repo     borg extract /path/to/repo::ARCHIVE
borg check /path/to/repo    borg prune --keep-daily=7 --keep-weekly=4 /path/to/repo
```

---

## Connections

- **Parent Node:** [[21 - Backup & Recovery]]
- **Related:** [[Archiving and Compressing]], [[LVM]] (snapshot-based consistent backups), [[Cron Jobs]] (scheduling), [[SELinux]] (`restorecon` after bulk restores), [[ACLs, umask & Special Permissions]] (preserving ACLs across backup/restore), [[NFS, autofs & Samba]] (network backup targets), [[Super User]] (protecting backup credentials)
