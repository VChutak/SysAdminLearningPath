---
title: "split"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, split, large-files, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# split

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `split` cuts one big file (or stream) into **smaller pieces**: by number of lines, by size, or into N equal parts. Sysadmins use it to break a huge log or database dump into chunks that can be opened, uploaded, emailed, or processed in parallel, and to put a large archive on size-limited media. The pieces are put back together with plain **`cat`**. It is a small tool with one subtle point: the **naming of the output files** (prefix and suffix), because `split` happily overwrites existing files with the same names.

> [!abstract] What you will be able to do after this note
> - Split by lines (`-l`), by size (`-b`, `-C`), and into N parts (`-n`)
> - Control the output **names**: prefix, numeric suffixes (`-d`), suffix length (`-a`), extension (`--additional-suffix`)
> - Split a **stream** from a pipe (backups, dumps) and reassemble with `cat`
> - Process pieces in parallel and verify that a rejoined file is identical (checksums)
> - Run a command on each piece with `--filter`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing and moving large files; archives |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text and file utilities: `split`, `cat`, `cut`, `wc` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`split`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `split` writes to files named **`PREFIXaa`, `PREFIXab`, …** (default prefix `x`). Reassemble with `cat PREFIX* > original`: the shell's glob sorts the names in the right order. Learn `-l` (lines), `-b` (bytes) and `-d` (numeric suffixes).

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-text/split && cd ~/lab-text/split        # work in a SEPARATE directory: split creates many files
seq 1 10 > ten.txt
head -c 5000 /dev/urandom > blob.bin                   # a 5000-byte binary file
```

---

## 1. Split by Lines, Bytes, or Number of Parts

> [!model] Mental model: cut into numbered pieces that cat puts back together
> `split` cuts one file or stream into pieces named so that they sort in the right order (`part_aa`, `part_ab` …). Joining them back is just `cat part_* > whole`, because the shell sorts the glob. A checksum of the original and the rebuilt file proves nothing was lost.

```bash
split -l 4 ten.txt                  # 4 lines per piece → xaa (1-4)  xab (5-8)  xac (9-10)
split -l 4 ten.txt part_            # choose a PREFIX → part_aa part_ab part_ac
split -b 1000 blob.bin              # pieces of 1000 bytes (suffixes: 1K=1024, 1KB=1000, 1M, 1G)
split -b 2K blob.bin chunk_         # 2048-byte pieces
split -C 20 file                    # at most 20 bytes per piece but only at LINE boundaries (never cut a line)
split -n 3 ten.txt                  # exactly 3 pieces of (nearly) equal BYTE size: lines can be cut in half!
split -n l/3 ten.txt                # 3 pieces of similar size, split only at line boundaries (l/ = lines)
split -n 2/3 ten.txt                # print only the 2nd of 3 pieces to stdout (no files written)
```
| Option | Meaning |
| :--- | :--- |
| `-l N` | **N lines** per file (default 1000) |
| `-b SIZE` | **SIZE bytes** per file (`K`, `M`, `G`) |
| `-C SIZE` | At most SIZE bytes of **whole lines** per file |
| `-n N` | **N** output files, equal bytes |
| `-n l/N` | N files, **line-aligned** |
| `-n K/N` | Output only piece **K** of N, to stdout |
| `-d` | **Numeric** suffixes (`00`, `01`, …) instead of `aa`, `ab` |
| `-x` | Hexadecimal suffixes |
| `-a N` | Suffix **length** (default 2) |
| `--additional-suffix=EXT` | Add an extension: `part_00.txt` |
| `-e` | Don't create empty files with `-n` |
| `--filter=CMD` | Pipe each piece through a command (`$FILE` = the output name) |
| `-u` | Unbuffered output |

**Practice:**

- [ ] Try `-b`, `-C`, `-n 3`, `-n l/3`, and `-n 2/3` on `ten.txt` or `blob.bin`; compare how lines are cut
- [ ] Add the header line back to each piece of a CSV

---

## 2. Output Names and the Suffix Limit

```bash
split -l 4 -d ten.txt part_                           # part_00 part_01 part_02
split -l 4 -d --additional-suffix=.txt ten.txt part_  # part_00.txt part_01.txt part_02.txt
split -l 1 -a 4 -d ten.txt line_                      # 4-digit suffixes: line_0000 …
```
- With a fixed suffix length of 2 you get **26×26 = 676** letter-suffixed pieces, or **100** with `-d`. If you set the length yourself (`-a 2`) and `split` runs out, it **fails** with `output file suffixes exhausted`. Recent GNU `split` (RHEL 8/9, Ubuntu 20.04+) **auto-grows** the suffix when you don't pass `-a` (with `-d` you will see names like `x90 … x99, x9000 …`, which sort correctly but look odd). In scripts, **choose `-a` big enough yourself** (`-a 4`) so names are predictable.
- **Overwrites silently.** If `part_00` exists it is replaced. Always run in an empty directory.
- Reading from a **pipe**: use `-` as the input: `seq 100 | split -l 10 - chunk_`.

**Practice:**

- [ ] Use `-d`, `-a 3`, and `--additional-suffix=.txt`
- [ ] Split a pipe input: `seq 100 | split -l 25 - chunk_`
- [ ] Reproduce `output file suffixes exhausted` with `seq 150 | split -l 1 -d -a 2 -` and fix it with `-a 3`; then drop `-a` and look at the auto-grown names

---

## 3. Reassemble and Verify

```bash
cat part_* > rebuilt.txt                     # the glob is sorted alphabetically = the correct order (aa < ab < …, 00 < 01 < …)
cmp ten.txt rebuilt.txt && echo identical    # byte-for-byte check
sha256sum blob.bin                           # compare checksums before/after
split -b 1000 blob.bin blob_ ; cat blob_* | sha256sum        # same hash as the original
```
The order of the glob matters: with `-d` and **different suffix lengths** (`part_9`, `part_10`) `*` would sort `part_10` before `part_9`. `split` always pads (`part_09`, `part_10`), so keep its generated names.

**Practice:**

- [ ] `split -l 4 ten.txt` and `cat x*`; compare with `cmp`
- [ ] Split `blob.bin` and prove the rebuilt file has the same `sha256sum`

---

## 4. Practical Uses

```bash
split -l 100000 -d --additional-suffix=.log -a 3 /var/log/big.log big_      # huge log → manageable files for an editor or parallel analysis
mysqldump db | gzip | split -b 1G - dump.sql.gz.                            # dump a database straight into 1 GB pieces (no temp file)
cat dump.sql.gz.* | gunzip | mysql db                                       # restore from the pieces
tar -czf - /home/data | split -b 650M - backup.tgz.                          # an archive in 650 MB pieces for size-limited storage
cat backup.tgz.* | tar -xzf -                                               # restore
split -n l/4 -d access_big.log shard_ && for f in shard_*; do ( LC_ALL=C grep -c ' 500 ' "$f" > "$f.cnt" ) & done; wait; cat shard_*.cnt     # crude parallel processing
```
Run `split --filter` to compress each piece as it is written:
```bash
split -l 1000000 --filter='gzip > $FILE.gz' hugefile.txt out_       # out_aa.gz out_ab.gz …  (single quotes: $FILE is expanded by split, not your shell)
```
Split a file by a **content** value (for example one file per status) is not `split`'s job:
```bash
awk '{print > ("status_" $9 ".log")}' access.log        # one file per HTTP status code: status_200.log, status_404.log, …  ([[awk]])
csplit file '/^START/' '{*}'                            # split at lines matching a pattern (csplit)
```

---

> [!lab] Lab `split-reassemble`: Split a big file and put it back together
> Split `/srv/text/big.bin` into 1 MiB pieces in `/root/practice/parts`, named `part_00`, `part_01` and so on. Then reassemble them into `/root/practice/restored.bin` and prove with `sha256sum` that it is identical.
>
> ```bash
> lab setup split-reassemble
> lab shell
> lab check split-reassemble
> ```
>
> - [ ] Lab `split-reassemble` passed

**Practice:**

- [ ] Make a tar archive of `/etc`, split it in 100 KB pieces and restore it from the pieces
- [ ] Use `--filter='gzip > $FILE.gz'` and list the compressed pieces
- [ ] Split `access.log` into one file per status with `awk`, and by pattern with `csplit`

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `split` | GNU coreutils (supports `-d`, `-n`, `--filter`) | GNU coreutils |
| BusyBox `split` (Alpine/rescue) | Fewer options; no `-n` or `--filter` | same |
| `csplit` | coreutils | coreutils |
| Large dumps/backups | `tar`, `xz -T0`, `zstd -T0` (zstd in the base repos) | same (`apt install zstd`) |
| Free space check before splitting | `df -h .` | `df -h .` |
| Temp/work directory | Use a filesystem with room, not `/tmp` (often small/tmpfs) | same |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **Cutting a line in half** with `-b` or `-n N`. For text always use `-l`, `-C`, or `-n l/N`.
2. **Not enough disk space**: the pieces **plus** the original need twice the space. Splitting a stream (`… | split -`) avoids the temp file.
3. **Running in a directory with other files** named `x*`: you can overwrite or glob them by accident (`cat x*` also picks up unrelated files). Use a clean directory and a clear prefix.
4. **Suffixes exhausted** (fixed `-a 2`: 676 letter pieces or 100 numeric) or **odd auto-grown names** like `x9000`. Set `-a 4` explicitly.
5. **Headers in CSV chunks.** Only the first piece has the header line. Add it to each piece: `for f in part_*; do { head -n1 orig.csv; cat "$f"; } > ...` (and don't duplicate it in the first).
6. **Reordering mistakes** when reassembling with a hand-typed file list.
7. **Mixing `-b` units:** `1K`=1024, `1KB`=1000.
8. **Binary vs text:** `cat` is fine for both; `split -l` on binary files is meaningless.
9. **Checksums skipped:** always verify transfers of reassembled files.
10. **Modern alternatives** often make splitting unnecessary: `rsync`, `scp`, object storage multipart uploads and `zstd`/`xz` streaming.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Split big files to fit FAT32/email limits | Object storage, `rsync`, `scp`, cloud links | No 4 GB / attachment limits |
| `split -b 650M` for CD/DVD backups | Backup tools (restic, borg, Bacula), snapshots, object storage | Dedup, encryption, retention |
| `split` + `cat` to move large files over flaky links | `rsync --partial --append-verify`, `curl -C -` | Resumable |
| `split` to parallelize `grep` | `GNU parallel --pipepart`, `xargs -P`, `ripgrep`, `ugrep` | Parallel without temp files |
| `split` of DB dumps | `mysqldump --single-transaction`, `pg_dump -Fd -j`, physical backups | Consistent, parallel, restorable |
| Manual log chunking | `logrotate` with `maxsize`/`size`, `journalctl --vacuum-size` | Rotate at the source |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Splitting in a crowded directory** and overwriting files.
> 2. **Using `-b` on text** and breaking lines.
> 3. **Forgetting the prefix** and getting `xaa`, `xab`.
> 4. **Not verifying** the rejoined file with a checksum.
> 5. **Hitting the suffix limit** (or relying on auto-grown names).
> 6. **Expecting `split` to split by content** (use `awk` or `csplit`).
> 7. **Running out of disk space.**

---

## 9. Self-Check Questions

> [!question]- 1. How do you split a file into 1000-line pieces?
> `split -l 1000 file prefix_`.

> [!question]- 2. What are the default output names?
> `xaa`, `xab`, `xac`, …

> [!question]- 3. How do you put the pieces back together?
> `cat prefix_* > original`.

> [!question]- 4. What is the difference between `-b` and `-C`?
> `-b` cuts at exact byte counts (possibly mid-line); `-C` limits bytes but keeps whole lines.

> [!question]- 5. How do you get numeric suffixes?
> `split -d` (and `-a N` for more digits).

> [!question]- 6. How can you split a database dump into 1 GB gzip pieces without a temp file?
> `dump_cmd | gzip | split -b 1G - dump.sql.gz.`

> [!question]- 7. What does `split -n l/3 file` do?
> Makes 3 pieces of similar size without cutting any line.

> [!question]- 8. How do you verify that the rebuilt file is correct?
> Compare checksums (`sha256sum`) or use `cmp`.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Streaming, parallelism, and content-based splitting.

### A1. Stream a backup to a remote site in pieces
```bash
tar -czf - /srv/data | split -b 500M --filter='ssh backup@host "cat > /backups/data.tgz.$(date +%F).$FILE"' - part_ 
```
(`$FILE` must be escaped from the outer shell: put the command in single quotes, as above. Test with a small directory first.)

### A2. Parallel processing without temp files
```bash
parallel --pipepart -a huge.log --block 100M 'grep -c " 500 "' | paste -sd+ | bc      # GNU parallel reads blocks of the file directly
```

### A3. Split at a pattern with `csplit`
```bash
csplit -z -f sec_ -b '%02d.txt' file '/^## /' '{*}'        # one file per section starting with "## "
```

### A4. Round-robin distribution to N workers
`split -n r/4 file shard_` deals lines **round-robin** into 4 files (r/ = round robin), useful for balancing work.

### A5. Resumable transfers
Prefer `rsync -avP --append-verify big.iso host:/dst/` or `curl -C - -O URL` to chunking by hand.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Every N lines | `split -l N file prefix_` |
| Every N bytes | `split -b 100M file prefix_` |
| Whole lines, ≤ size | `split -C 100M file prefix_` |
| N pieces | `split -n 4 file` · line-aligned `split -n l/4 file` |
| Round-robin lines | `split -n r/4 file` |
| Numeric suffixes | `split -d -a 3 …` |
| Extension | `--additional-suffix=.txt` |
| From a pipe | `cmd \| split -b 1G - prefix.` |
| Compress each piece | `--filter='gzip > $FILE.gz'` |
| Reassemble | `cat prefix_* > file` |
| Verify | `sha256sum` / `cmp` |
| Split by content | `awk '{print > $1".txt"}'` · `csplit` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[head]], [[tail]], [[wc]], [[awk]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Filesystems]]
