---
title: "sort"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, sort, locale, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# sort

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `sort` orders lines. That sounds trivial, but it is one of the workhorses of log analysis: every "top N" report is `sort | uniq -c | sort -rn | head`, `join` needs sorted input, and `uniq` only works on sorted input. The two things that trip up beginners are **how it compares** (text order vs. numeric order: `10` sorts before `9` as text) and **which field it sorts on** (`-k` has subtle rules). A third, hidden factor is the **locale**: the same `sort` command can give different results on different servers. This note covers the options you need, the key (`-k`) syntax, and the locale and performance traps.

> [!abstract] What you will be able to do after this note
> - Sort alphabetically, numerically (`-n`), by human sizes (`-h`), by version (`-V`), and in reverse (`-r`)
> - Sort by a **column** (`-t` and `-k`) and by **several keys**, and use `-u` for unique lines
> - Build "top N" reports and sort `du`, `ps`, IP addresses, and version lists
> - Understand **locale** effects (`LC_ALL=C`), stability, and performance on big files (`-S`, `-T`, `--parallel`)
> - Check and merge sorted files (`-c`, `-m`) and sort a file **in place** safely (`-o`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Analyzing text/command output: sorting is part of many tasks |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `sort`, `uniq`, `cut`, `awk`, `grep` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`sort`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Remember `sort -n` for numbers (without it `100` sorts before `9`), `-r` for reverse, `-u` for unique, and `-t: -k3 -n` for "sort `/etc/passwd` by UID". Always put **`uniq` after `sort`**.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
cp /etc/passwd passwd.copy
printf '10\n9\n100\n1\n' > nums.txt
printf 'b 2\na 10\nc 1\na 10\n' > pairs.txt
```

---

## 1. Basic Sorting

> [!model] Mental model: sort compares one key per line, as text, unless told otherwise
> `sort` decides the order by comparing a **key** from each line. With no options the key is the whole line, compared **character by character** (so `10` comes before `9`). `-n` compares the key as a number, `-k` picks which field is the key, `-t` says what separates the fields, and `-r` flips the result. Most sort bugs are one of these four defaults.

Try it on `/etc/passwd`-style lines: sort by UID with `-t ':' -k 3` and see "999" jump around, then add `-n`.

```explore text sort cut uniq grep
alice:x:1001:1001:Alice Ng:/home/alice:/bin/bash
bob:x:1002:1002:Bob Ruiz:/home/bob:/bin/zsh
carol:x:1003:1001:Carol Ito:/home/carol:/bin/bash
dave:x:999:999:backup service:/var/backups:/usr/sbin/nologin
erin:x:1010:1001:Erin Wu:/home/erin:/bin/bash
frank:x:1004:1002:Frank Ode:/home/frank:/bin/zsh
```

```bash
sort pairs.txt                  # alphabetical by whole line
sort -r pairs.txt               # reverse
sort nums.txt                   # TEXT order:   1 10 100 9
sort -n nums.txt                # NUMERIC:      1 9 10 100
sort -nr nums.txt               # numeric, largest first
sort -u pairs.txt               # sort and drop duplicate lines
sort -f names.txt               # fold case (case-insensitive)
sort -h sizes.txt               # human-readable numbers: 500 < 1K < 2M < 3G   (du -h output)
sort -V versions.txt            # version order: 1.2 < 1.9 < 1.10 (also 10.0.1.9 < 10.0.1.10)
sort -M months.txt              # month names Jan < Feb < … (3-letter abbreviations)
sort -R file                    # random order (shuf is better)
sort -o file file               # write the result back safely INTO the same file (see Section 5)
```
| Option | Meaning |
| :--- | :--- |
| `-n` | **Numeric** (leading blanks ignored; whole-number and decimal prefix) |
| `-g` | General numeric (floats, scientific notation like `1e3`); slower |
| `-h` | Human numbers (`1K`, `2M`, `3G`) |
| `-V` | Version sort |
| `-r` | Reverse |
| `-u` | Output only the first of equal lines (by the sort key) |
| `-f` | Ignore case |
| `-b` | Ignore leading blanks (use with `-k`) |
| `-d` | Dictionary order (only letters, digits, blanks) |
| `-s` | **Stable**: equal lines keep their input order |
| `-k` / `-t` | Key (field) / field separator: next section |
| `-c` / `-C` | Check if sorted (message / silent); exit 1 if not |
| `-m` | Merge already sorted files |
| `-z` | NUL-separated records |
| `-o FILE` | Output file (may be the input) |
| `--debug` | **Shows the key it uses for each line** (great for learning) |

**Practice:**

- [ ] `sort nums.txt` vs `sort -n nums.txt` vs `sort -nr nums.txt`
- [ ] Show that `sort nums.txt > nums.txt` empties the file; fix it with `-o`

---

## 2. Sorting by Column: `-t` and `-k`

`-t` sets the field separator (default: **blank-to-nonblank transitions**, i.e. whitespace), `-k START,END` selects the key.
```bash
sort -t: -k3 -n passwd.copy                 # /etc/passwd by UID (field 3), numeric
sort -t: -k3,3n passwd.copy                 # the SAME but better: key ends at field 3 (see below)
sort -t: -k3,3nr passwd.copy | head -3      # highest UIDs first
sort -t: -k7,7 -k1,1 passwd.copy            # by shell, then by user name
sort -k2,2n pairs.txt                       # by 2nd whitespace-separated field, numeric
sort -k2,2nr -k1,1 pairs.txt                # count descending, then name ascending
sort -t, -k2,2 team.csv                     # CSV by 2nd column (no quoted commas!)
sort -k9,9n access.log                      # access.log by HTTP status
sort -k1,1 -u access.log                    # one line per client IP (the first seen)
```
> [!important] Always end the key: `-k2,2`, not `-k2`
> `-k2` means "from field 2 **to the end of the line**", so later fields influence the order and options apply to the whole rest. **`-k2,2`** restricts the comparison to field 2. Put per-key options (`n`, `r`, `b`, `f`) right after the number: `-k3,3nr`.
> With the default separator, **leading blanks belong to the field**. If columns are aligned with different numbers of spaces, add **`-b`** (`-k2,2b`) or the comparison may look wrong. Use `sort --debug` to see exactly what is compared.

### Useful real-world sorts
```bash
du -sh /var/* 2>/dev/null | sort -rh | head -n 5             # biggest directories (human sizes)
du -ak /var/log | sort -rn | head                            # same with plain KB numbers
ps -eo pid,comm,%mem --sort=-%mem | head                     # ps can sort itself
ls -l | sort -k5,5nr | head                                  # biggest files in a directory (or: ls -lS)
printf '10.0.1.10\n10.0.1.9\n10.0.1.100\n' | sort -V         # IPs in natural order (also: sort -t. -k1,1n -k2,2n -k3,3n -k4,4n)
rpm -qa --last | head ; rpm -qa | sort -V                    # package lists
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn         # top clients
```

**Practice:**

- [ ] Sort `/etc/passwd` by UID, by shell then user, and print the 3 highest UIDs
- [ ] Use `sort --debug -k2,2n pairs.txt` to see the key; try `-k2` and `-k2,2` and compare
- [ ] `du -sh /var/* | sort -rh | head -5`
- [ ] Top 3 clients and status-code distribution from `access.log`
- [ ] Sort a CSV keeping its header line on top

---

## 3. The Locale Trap (`LC_ALL=C`)

`sort` follows the **locale's collation rules**: the same input can sort differently on two servers.
```bash
printf 'b\nA\na\nB\n' | LC_ALL=C sort            # A B a b     (C locale: plain byte order, uppercase first)
printf 'b\nA\na\nB\n' | LC_ALL=en_US.UTF-8 sort  # a A b B     (language rules: case and punctuation are mostly ignored at first)
```
| Effect | Why it matters |
| :--- | :--- |
| Different order on different machines | Scripts and reports that sort IDs, names, or hostnames behave differently on RHEL (`en_US.UTF-8`) and containers (`C`/`POSIX`) |
| `join`, `comm`, `uniq` **require the same order** | Sort with the **same locale** as the later tool, or you get `join: input is not in sorted order` |
| Speed | `LC_ALL=C sort` is **often several times faster** on big files |
| Numbers | `-n` also uses the locale's decimal separator |

**Rule for scripts:** put `export LC_ALL=C` at the top (or `LC_ALL=C sort …`) when order must be **deterministic** and the data is ASCII; use a UTF-8 locale when you must sort accented text properly.

**Practice:**

- [ ] Reproduce the locale difference with `LC_ALL=C` vs `LC_ALL=en_US.UTF-8` (install the locale if needed: `locale -a`)
- [ ] Time a big sort (`seq 5000000 | shuf`) with and without `LC_ALL=C`

---

## 4. Checking, Merging, and Big Files

```bash
sort -c file; echo $?                         # 0 = already sorted;  otherwise "sort: file:3: disorder: …" and exit 1
sort -m a.sorted b.sorted > merged            # merge two already-sorted files: fast, no full re-sort
LC_ALL=C sort -S 50% -T /var/tmp --parallel=4 -u huge.log > out     # large inputs: use 50% of RAM, temp files in /var/tmp, 4 threads
sort --batch-size=64 …                        # merge more temp files at once
```
- `sort` uses **disk temp files** when the data doesn't fit in memory. They go to **`$TMPDIR`, default `/tmp`**, which may be a small tmpfs or a small partition: a big `sort` can fill it. Point `-T` at a big disk.
- `-S SIZE` caps memory (`1G`, `50%`).
- `sort` is **stable only with `-s`** (or when keys are fully specified): GNU `sort` by default breaks ties by comparing the **whole line** (last-resort comparison), which is why lines with equal keys still come out in a deterministic order; `-s` turns that off.

**Practice:**

- [ ] `sort -c` on sorted and unsorted data; read the exit code
- [ ] Merge two pre-sorted files with `sort -m`

---

## 5. Sorting a File in Place

```bash
sort file > file          # ✗ the shell truncates 'file' BEFORE sort reads it: the file is now empty!
sort -o file file         # ✓ sort reads everything first, then writes
sort file | sponge file   # ✓ (moreutils)
sort file > file.tmp && mv file.tmp file      # ✓ explicit
```

---

> [!lab] Lab `sort-columns`: Sort a server list by two keys
> `/srv/text/servers.txt` has `name ram_gb disk_gb`. Write it to `/root/answers/sorted.txt` sorted by RAM, biggest first (numerically), and servers with the same RAM by name A to Z.
>
> ```bash
> lab setup sort-columns
> lab shell
> lab check sort-columns
> ```
>
> - [ ] Lab `sort-columns` passed

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `sort` | GNU coreutils (8.x) | GNU coreutils (8.x/9.x) |
| Default locale | `en_US.UTF-8` | `C.UTF-8` (cloud/server) or `en_US.UTF-8`: **check with `locale`** |
| Order of `A a B b` in default locale | `a A b B` | `A B a b` under `C.UTF-8`; `a A b B` under `en_US.UTF-8` |
| `sort -V`, `-h`, `--debug`, `--parallel` | Supported (RHEL 9 and 10) | Supported |
| Temp directory | `/tmp` (a disk directory by default); `TMPDIR` | `/tmp` (disk); `TMPDIR` |
| Sorting package/kernel versions | `rpm -qa \| sort -V` · `rpmdev-vercmp` | `dpkg -l`, `sort -V`, `dpkg --compare-versions` |
| BusyBox `sort` (Alpine, rescue) | Lacks `-h`, `-V` in some builds | same |

**Practice:**

- [ ] Sort IP addresses and software versions with `-V`

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **`sort` without `-n` on numbers**: `10` before `9`. The classic.
2. **`-k2` instead of `-k2,2`**: unexpected tie-breaking and per-key options applied to the rest of the line.
3. **Locale differences** between your laptop, servers, containers, and cron (cron often has `LANG` unset → `C`). Scripts give different orders in different places. Set `LC_ALL=C`.
4. **`sort file > file`** destroys the file. Use `-o`.
5. **`sort | uniq` for deduplication** is `sort -u`. But `uniq` compares whole lines; `sort -u -k1,1` keeps the first line per key.
6. **`join` or `comm` on unsorted or differently sorted input** gives silent wrong answers or errors. Sort both with the same options and locale ([[join]]).
7. **A full `/tmp`** during a big sort: `sort: write failed: /tmp/sortXXXX: No space left on device`. Use `-T`.
8. **Memory:** sorting gigabytes with default settings is slow; use `LC_ALL=C`, `-S`, `--parallel`, or a smarter tool (`awk` counting instead of sort).
9. **Numeric fields with commas or currency signs** (`1,234` or `$5`) don't sort numerically. Strip them first (`tr -d ',$'`).
10. **Leading whitespace / alignment**: `-b`, or `--debug`.
11. **Headers sorted into the data.** Keep the header out: `{ head -n1 f; tail -n +2 f | sort; }`.
12. **Time-based sorting of log lines** needs ISO dates (`2026-11-28 10:01`) to sort alphabetically; `28/Nov/2026` does not (use `-k` with `-M` or convert with `date`/`awk`).

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `sort \| uniq` | `sort -u` | One process |
| `sort -t. -k1,1n -k2,2n …` for IPs | `sort -V` (or `ip` tools / `ipcalc`) | Simpler |
| `sort -rn` on `du -k` output | `du -h … \| sort -rh` | Human sizes work with `-h` |
| `ls -l \| sort -k5 -n` | `ls -lS` | Built in |
| `ps aux \| sort -k4 -nr` | `ps aux --sort=-%mem` | `ps` sorts natively |
| Sorting then counting with pipes for big logs | `awk '{c[$1]++} END{…}'` then sort the small result | No giant sort ([[awk]]) |
| `sort` of JSON/CSV by hand | `jq 'sort_by(.name)'`, `csvsort`, `mlr sort -f` | Structure-aware |
| `sort -R` for randomness | `shuf` | Real shuffle |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `-n`.**
> 2. **`-k2` without `,2`.**
> 3. **`sort f > f`.**
> 4. **`uniq` without `sort`.**
> 5. **Not thinking about locale** when results differ between machines.
> 6. **Using `-n` on versions or IPs** (use `-V`).
> 7. **Sorting the header with the data.**
> 8. **Using `-u` when you wanted counts** (use `uniq -c`).

---

## 10. Self-Check Questions

> [!question]- 1. Why does `sort` put `10` before `9`?
> It compares text. Use `sort -n` for numbers.

> [!question]- 2. How do you sort `/etc/passwd` numerically by UID?
> `sort -t: -k3,3n /etc/passwd`.

> [!question]- 3. What is the difference between `-k2` and `-k2,2`?
> `-k2` uses field 2 through the end of the line; `-k2,2` uses only field 2.

> [!question]- 4. How do you list the 5 biggest directories?
> `du -sh /var/* | sort -rh | head -n 5`.

> [!question]- 5. Why does `uniq` need sorted input?
> It only collapses adjacent duplicate lines.

> [!question]- 6. What does `LC_ALL=C` change?
> Sorting uses plain byte order (uppercase before lowercase), identical on every machine, and is faster.

> [!question]- 7. What happens with `sort file > file`?
> The shell empties `file` first, so the data is lost. Use `sort -o file file`.

> [!question]- 8. How do you sort version numbers like 1.9 and 1.10 correctly?
> `sort -V`.

> [!question]- 9. How do you check whether a file is sorted?
> `sort -c file` (exit status 0 if sorted).

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Stability, multi-key sorts with different orders, NUL data, and alternatives.

### A1. Mixed ascending/descending keys
```bash
sort -k3,3nr -k1,1 file                         # key 3 numeric descending, then key 1 ascending
sort -t, -k2,2 -k3,3nr file.csv
```

### A2. Sort dates and times
```bash
sort -k1,1 -k2,2 log-with-iso-dates             # ISO (2026-11-28 10:01:02) sorts correctly as text
sort -t/ -k3,3n -k2,2M -k1,1n dates.txt         # 28/Nov/2026 style: year numeric, month by name, day numeric
awk '{ cmd="date -d \""$1"\" +%s"; … }'          # or convert to epoch seconds first
```

### A3. NUL-safe sorting of file names
```bash
find . -type f -print0 | sort -z | xargs -0 ls -ld          # names with spaces or newlines
```

### A4. Count frequencies without a huge sort
```bash
awk '{c[$1]++} END{for(k in c) print c[k], k}' huge.log | sort -rn | head      # sort only the small summary
```

### A5. `sort -u` with a key, and "keep the last, not the first"
```bash
sort -u -k1,1 file                               # first line per key (by sort order, ties resolved by whole line)
tac file | sort -s -u -k1,1 | tac                # roughly: keep the LAST occurrence (use awk for full control)
awk '{a[$1]=$0} END{for(k in a) print a[k]}' file    # keep the last line per key, no sort needed
```

### A6. Performance and parallelism
`LC_ALL=C sort -S 50% -T /fast/disk --parallel=$(nproc) --compress-program=lz4 …`. For truly huge datasets: split → sort each → `sort -m`, or use a database/`duckdb`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Alphabetical / reverse | `sort f` · `sort -r f` |
| Numeric / reverse numeric | `sort -n f` · `sort -nr f` |
| Human sizes | `sort -h` · `du -sh * \| sort -rh` |
| Versions / IPs | `sort -V` |
| Unique | `sort -u f` |
| Case-insensitive | `sort -f f` |
| By field | `sort -t: -k3,3n f` |
| Several keys | `sort -k2,2nr -k1,1 f` |
| Ignore leading blanks | `sort -b -k2,2` |
| Check / merge | `sort -c f` · `sort -m a b` |
| In place | `sort -o f f` |
| Deterministic & fast | `LC_ALL=C sort …` |
| Big data | `-S 50% -T /dir --parallel=N` |
| See the key used | `sort --debug …` |
| Top-N | `… \| sort \| uniq -c \| sort -rn \| head` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[uniq]], [[join]], [[cut]], [[head]], [[awk]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Users and Groups]]
