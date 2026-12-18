---
title: "wc"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, wc, counting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# wc

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `wc` ("word count") counts **lines, words, characters, and bytes**. In practice sysadmins use it almost only as the last stage of a pipeline: *how many users are logged in, how many files match, how many failed logins, how many lines in this config?* It is simple, but its details (what exactly counts as a line, bytes vs characters, why the file name appears or not) cause real mistakes in scripts and exam answers.

> [!abstract] What you will be able to do after this note
> - Count lines, words, bytes, characters, and the longest line (`-l -w -c -m -L`)
> - Use `wc` in pipelines (`ls | wc -l`, `grep -c` vs `grep | wc -l`) and get a **clean number** in scripts (`wc -l < file`)
> - Avoid off-by-one surprises (a missing final newline) and character/byte confusion
> - Count many files safely (`find … | wc -l`, `--files0-from`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Analyzing text and command output; counting results in scripts |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `wc` with `cut`, `sort`, `uniq`, `grep` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`wc`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> In a script, capture a count **without the file name**: `n=$(wc -l < file)`. `wc -l file` prints `8 file`, which breaks arithmetic. For "how many lines match", `grep -c pattern file` is shorter and avoids a pipeline.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
printf 'one two\nthree\n' > two-lines.txt
printf 'no newline at end' > no-eol.txt
```

---

## 1. What It Counts

> [!model] Mental model: wc -l counts newline characters, not lines
> `wc` counts what is actually in the bytes: `-l` counts newline characters, `-c` bytes, `-m` characters. A file whose last line has no trailing newline therefore reports one line fewer than you see, and `-c` and `-m` differ as soon as the text contains multibyte characters such as é.

```bash
wc access.log            #   8  80 636 access.log      lines, words, bytes, name
wc -l access.log         # lines (number of newline characters)
wc -w access.log         # words (runs of non-whitespace)
wc -c access.log         # bytes
wc -m access.log         # characters (depends on locale; same as -c in the C locale)
wc -L access.log         # length of the LONGEST line (display width)
wc -l a.txt b.txt        # several files: one line each, plus a "total" line
wc -l < access.log       # reading stdin: prints only the number (no file name)
```
Output order is always **lines, words, characters, bytes, max line length**, whatever order you type the options.

| Option | Counts | Typical use |
| :--- | :--- | :--- |
| **`-l`** | Newline characters (lines) | `who \| wc -l`, `ls \| wc -l` |
| `-w` | Words | Rarely, for text |
| **`-c`** | **Bytes** | File size (`stat -c %s` is more direct) |
| `-m` | **Characters** (multibyte-aware in UTF-8 locales) | `wc -m <<< "héllo"` → 6 (with newline) |
| `-L` | Longest line | Find unusually long lines in configs/logs |
| `--files0-from=F` | Read NUL-separated file names from `F` (`-` = stdin) | Huge file lists: `find … -print0 \| wc -l --files0-from=-` |

**Practice:**

- [ ] Run `wc`, `wc -l`, `wc -w`, `wc -c`, `wc -m`, `wc -L` on `access.log`
- [ ] Compare `wc -l access.log` with `wc -l < access.log`; capture the number into a variable

---

## 2. Everyday Counting Patterns

```bash
who | wc -l                                  # logged-in sessions
ls /etc | wc -l                              # entries in a directory (hidden files NOT included)
ls -A /etc | wc -l                           # include hidden files
find /var/log -type f | wc -l                # files, recursively (safe even with odd names? see Traps)
grep -c ' 404 ' access.log                   # lines matching: simpler than grep | wc -l
grep ' 404 ' access.log | wc -l              # same result, one more process
grep -v '^#' /etc/ssh/sshd_config | grep -vc '^$'     # active config lines (not comments, not blank)
cut -d: -f1 /etc/passwd | sort -u | wc -l    # distinct values
rpm -qa | wc -l                              # installed packages (RHEL);  dpkg -l | grep -c '^ii'  (Ubuntu)
ps -e --no-headers | wc -l                   # processes;   ps -eLf | wc -l  → threads
journalctl -u sshd --since today | grep -c 'Failed password'
awk 'END{print NR}' file                     # counts even a last line with no newline
```
**In scripts:**
```bash
count=$(wc -l < access.log)                  # 8   (no file name, no leading spaces on GNU wc)
(( count > 5 )) && echo "busy"
if [ "$(grep -c ERROR app.log)" -gt 0 ]; then echo "errors found"; fi
```
`grep -c` **exits 1 when the count is 0** (no match), which can trigger `set -e`: `count=$(grep -c x f || true)`.

**Practice:**

- [ ] Count users logged in, files in `/etc` (with and without hidden), and installed packages on RHEL and Ubuntu
- [ ] Count active (non-comment, non-blank) lines in `/etc/ssh/sshd_config`
- [ ] Find the longest line in `/etc/passwd` with `wc -L`
- [ ] Write a script that warns if `/var/log/messages` (or `syslog`) has more than N lines today

---

## 3. The Gotchas (Why Counts Look Wrong)

| Surprise | Why | Fix |
| :--- | :--- | :--- |
| A file with 2 visible lines shows **1** | The last line has **no trailing newline**; `wc -l` counts newline characters (`printf 'a\nb' \| wc -l` → 1) | `awk 'END{print NR}'`, or `grep -c ''`, or fix the file |
| Output is `8 access.log`, not `8` | `wc` shows the name when given a file argument | `wc -l < file` |
| Leading spaces in `wc -l` output on some systems (BSD/macOS) | Padding | `$(( $(wc -l < f) ))` or `tr -d ' '` |
| `ls \| wc -l` is off | Hidden files omitted; names with **newlines** count as several lines; `ls` adds a "total" line only with `-l` | `ls -A`, or `find . -mindepth 1 -maxdepth 1 \| wc -l`; for odd names count with `-print0` and `tr -cd '\0' \| wc -c` |
| `wc -c` vs file size | `wc -c` counts bytes read; on a **sparse** or growing file it differs from disk usage | `du`, `stat -c %s` |
| `wc -m` equals `wc -c` | The locale is `C`/`POSIX`, so characters are bytes | `export LANG=en_US.UTF-8` or `C.UTF-8` |
| `wc -w` count differs from what you expect | Words are runs of non-space; punctuation attached to words counts as part of them | Use `grep -o` / `tr` first ([[tr]]) |
| `grep -c` with several files prints one count per file | `grep -c` counts per file | `cat files \| grep -c pat`, or `grep -h pat files \| wc -l` |
| `wc -l` on a binary file | Counts `\n` bytes | Meaningless; use `wc -c` |

**Practice:**

- [ ] Compare `wc -l` and `awk 'END{print NR}'` on `no-eol.txt`

---

## 4. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `wc` | GNU coreutils | GNU coreutils |
| Count installed packages | `rpm -qa \| wc -l` · `dnf list --installed \| wc -l` | `dpkg -l \| grep -c '^ii'` · `apt list --installed 2>/dev/null \| wc -l` |
| Count users / groups | `getent passwd \| wc -l` | same |
| Default locale | `LANG=en_US.UTF-8` | `LANG=C.UTF-8` / `en_US.UTF-8` |
| Count failed logins | `grep -c 'Failed password' /var/log/secure` | `grep -c 'Failed password' /var/log/auth.log` |
| Count running services | `systemctl list-units --type=service --state=running --no-legend \| wc -l` | same |

---

## 5. What You Will Stumble Upon at Work (Real-World Traps)

1. **File names containing spaces or newlines** inflate `find | wc -l` / `ls | wc -l` counts. Use `find … -print0 | tr -cd '\0' | wc -c`, or `find … -printf '.' | wc -c`.
2. **`wc -l` on a log that is being written** gives a moving number. Take a snapshot (`cp`) first, or accept approximate counts.
3. **A count compared as a string** in scripts: `[ "$(wc -l < f)" = "8" ]` works, but with BSD padding it doesn't. Compare numerically with `-eq`.
4. **A count of 0 returned as exit status 1** by `grep -c` under `set -e`.
5. **Counting lines in compressed logs**: `zcat access.log.2.gz | wc -l` (or `zgrep -c`).
6. **Huge files** are fine (`wc -l` streams), but `wc -w` on gigabytes takes time; `pv file | wc -l` shows progress.
7. **Counting processes with `ps aux | grep x | wc -l`** includes the `grep` itself. Use `pgrep -c x`.
8. **Confusing lines and records** in multiline log entries (stack traces): count entries with a pattern (`grep -c '^2026-'`) instead.

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cat f \| wc -l` | `wc -l < f` | No extra process, no file name |
| `grep x f \| wc -l` | `grep -c x f` | One process |
| `ps aux \| grep x \| wc -l` | `pgrep -c x` | Not counting `grep` itself |
| `ls \| wc -l` for scripts | `find … -printf '.' \| wc -c`, or a bash array `files=(*); ${#files[@]}` | Robust to odd names |
| Parsing `wc` output with `awk '{print $1}'` | `wc -l < file` | Simpler |
| Counting log events with `wc` | `journalctl … \| wc -l`, or metrics and monitoring (Prometheus, `node_exporter`) | Counts over time, alerting |

**Practice:**

- [ ] Create a file named `a b` and one containing a newline in its name (`touch $'x\ny'`); compare `ls | wc -l` with the `-printf '.'` method

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Using `wc -l file` in arithmetic** (the file name comes along).
> 2. **Trusting `wc -l` when the last line has no newline.**
> 3. **`wc -c` to mean "characters"** (it counts bytes).
> 4. **`ls | wc -l` with hidden files or odd names.**
> 5. **Counting with `grep | wc -l` where `grep -c` is simpler.**
> 6. **Forgetting `-v` to exclude comment and blank lines** when counting config lines.
> 7. **Expecting `wc` to understand records**, not just lines.

---

## 8. Self-Check Questions

> [!question]- 1. Which option counts lines? Words? Bytes? Characters?
> `-l`, `-w`, `-c`, `-m`.

> [!question]- 2. How do you get just the number of lines of a file?
> `wc -l < file`.

> [!question]- 3. A file's last line has no newline. What does `wc -l` report?
> One fewer than the visible number of lines.

> [!question]- 4. What is the difference between `grep -c pat file` and `grep pat file | wc -l`?
> The result is the same; `grep -c` is one process (but `grep -c` with several files prints a count per file).

> [!question]- 5. Why can `ls | wc -l` be wrong?
> Hidden files are skipped and file names with newlines count as several lines.

> [!question]- 6. How do you find the longest line in a file?
> `wc -L file`.

> [!question]- 7. What does `wc -l` print when reading from a pipe?
> Only the number, with no file name.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Counting structured things and large sets.

### A1. Count thousands of files without argument-length limits
```bash
find /var -type f -print0 | wc -l --files0-from=-      # per-file counts + total for NUL-separated names
find /var -type f -printf '.' | wc -c                  # just the number of files, robust to any name
```

### A2. Count occurrences, not lines
```bash
grep -o ' 200 ' access.log | wc -l                     # every match, even several per line
tr -cd 'e' < file | wc -c                              # count a single character ([[tr]])
```

### A3. Frequency tables instead of single counts
`sort | uniq -c | sort -rn` gives counts **per distinct value** ([[uniq]]). `awk '{c[$1]++} END{…}'` does it in one pass ([[awk]]).

### A4. Count in compressed or remote data
```bash
zcat /var/log/nginx/access.log.*.gz | wc -l
ssh host 'wc -l /var/log/app.log'
```

### A5. Use counts for monitoring
Simple checks in cron or a monitoring agent: `[ "$(find /var/spool/mail -type f | wc -l)" -lt 100 ] || alert`. For trends, expose real metrics (`node_exporter` textfile collector, Prometheus) rather than parsing counts.

**Practice:**

- [ ] `grep -c ' 200 ' access.log` vs `grep ' 200 ' access.log | wc -l`
- [ ] Count lines in a rotated, compressed log with `zcat … | wc -l`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Lines / words / bytes | `wc -l f` · `wc -w f` · `wc -c f` |
| Characters / longest line | `wc -m f` · `wc -L f` |
| Number only | `wc -l < f` |
| Count in a variable | `n=$(wc -l < f)` |
| Matching lines | `grep -c pat f` |
| Files in a directory (incl. hidden) | `ls -A d \| wc -l` |
| Robust file count | `find d -type f -printf '.' \| wc -c` |
| Processes by name | `pgrep -c name` |
| Count in `.gz` | `zcat f.gz \| wc -l` |
| Distinct values | `sort -u \| wc -l` |
| Line count that includes last line | `awk 'END{print NR}' f` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[grep]], [[sort]], [[uniq]], [[head]], [[tail]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Redirects]]
