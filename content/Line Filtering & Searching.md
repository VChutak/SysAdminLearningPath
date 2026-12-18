---
title: "Line Filtering & Searching"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Line Filtering  Searching grep  head  tail  wc  nl"
  - "Line Filtering & Searching (grep, head, tail, wc, nl)"
tags: [devops, linux, grep, ripgrep, head, tail, wc, nl, logs, sysadmin]
category: Linux Roadmap
verified: 2026-12-18
---

# Line Filtering & Searching (`grep`, `head`, `tail`, `wc`, `nl`)

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> During an incident, production servers hold gigabytes of `/var/log/` files and nested `/etc/` configuration trees. Mastering **`grep`**, **`head`**, **`tail`**, **`wc`**, and **`nl`**—including **log-rotation resilience (`tail -F`)**, **context lines (`-C`)**, **offset slicing (`tail -n +2`)**, and **fast ASCII locale searching (`LC_ALL=C grep`)**—lets you isolate root causes in seconds without exhausting host RAM.

---

## 1. `grep`: Pattern Searching & Regex Filtering

> [!model] Mental model: pick rows, then count them
> These tools work on whole lines. `grep` keeps lines that **match** a pattern, `head` and `tail` keep lines by **position**, and `wc` and `nl` **count** or number what is left. Chain them in that order: narrow the lines down first, then measure.

GNU `grep` supports three regex engines:
- **Basic Regular Expressions (BRE — default):** Requires escaping `+`, `?`, `|`, `(`, `)`.
- **Extended Regular Expressions (`grep -E` — modern standard, replaces legacy `egrep`):** Clean regex syntax (`error|fatal|panic`, `50[0-4]`).
- **Fixed Literal Strings (`grep -F` — replaces legacy `fgrep`):** Treats dots `.`, brackets `[`, and asterisks `*` as literal characters and runs **orders of magnitude faster** when searching exact IPs or UUIDs!

```bash
# 1. Production incident log search: case-insensitive (-i), extended regex (-E), line numbers (-n),
#    plus 3 lines BEFORE and AFTER each match (-C 3) to see stack traces & request context!
grep -iEn -C 3 "connection refused|timeout|deadlock" /var/log/orders-api/app.log

# 2. Invert match (-v): Strip comments (#) and blank lines to read clean active configuration!
grep -Ev '^\s*(#|$)' /etc/ssh/sshd_config

# 3. Recursive search (-r) across /etc excluding noisy binary/git directories:
grep -rn --exclude-dir={.git,node_modules} "10.240.12.8" /etc/

# 4. Fixed literal string search (-F) — safe for IP addresses & regex metacharacters:
grep -F "10.0.14.22" /var/log/nginx/access.log

# 5. Count matching lines (-c) or list ONLY filenames containing a match (-l):
grep -rl "tls_cert_path" /etc/nginx/
```

> [!tip] Performance Boost on Multi-Gigabyte Logs (`LC_ALL=C grep`)
> By default, `grep` parses UTF-8 multi-byte character tables on every line. Prefixing **`LC_ALL=C grep -F "trace_id_9812"`** forces single-byte ASCII matching and routinely accelerates searches across multi-gigabyte log files by **5x–15x**.

### The Options You Will Use Every Week

| Option | Effect | Typical use |
| :--- | :--- | :--- |
| `-i` | Ignore case | `grep -i error` also finds `ERROR`, `Error` |
| `-v` | Keep lines that do **not** match | Strip comments, drop health-check noise |
| `-n` | Prefix the line number | Jump to the line in an editor |
| `-c` | Count **matching lines** (not matches) | Quick totals |
| `-o` | Print only the matched part, one per line | Extract IPs, status codes, IDs |
| `-w` / `-x` | Match whole words only / the whole line only | `grep -w 50` skips `500` |
| `-m N` | Stop after N matching lines | First occurrence in a huge file |
| `-A N` / `-B N` / `-C N` | N lines after / before / around each match | Stack traces, request context |
| `-l` / `-L` | List files that match / that do not match | Which configs mention a host |
| `-h` / `-H` | Hide / show the file name on each line | Clean output from many files |
| `-r` + `--include='*.conf'` / `--exclude-dir=.git` | Recursive, filtered by name | Search `/etc` without noise |
| `-e PAT -e PAT` / `-f FILE` | Several patterns / patterns from a file | A list of bad IPs |
| `-q` | Print nothing; only set the exit status | `if grep -q ...; then` in scripts |
| `-s` | Silence "No such file" messages | Globs that may match nothing |
| `-a` | Treat a binary file as text | Logs with stray NUL bytes |
| `-P` | Perl-compatible regex (`\d`, lookahead) | GNU grep only, not portable |

Patterns that start with `-` need `--` before them, or grep reads them as options: `grep -- -v file`.

### Counting Matches vs Counting Lines

`grep -c` counts **lines that contain a match**. A line with the pattern three times counts once:

```bash
printf 'GET /a 200\nGET /b 500\nPOST /c 500 500\n' > a.log
grep -c 500 a.log            # 2   (two lines)
grep -o 500 a.log | wc -l    # 3   (three occurrences)
grep -oE '[0-9]{3}$' a.log | sort | uniq -c    # a quick frequency table
```

### Exit Status: `grep` in Scripts

| Exit code | Meaning |
| :--- | :--- |
| `0` | At least one line matched |
| `1` | Nothing matched (not an error) |
| `2` | A real error: missing file, bad regex, unreadable directory |

```bash
if grep -q '^PermitRootLogin no' /etc/ssh/sshd_config; then
    echo "root login is off"
fi
```

> [!warning] `set -e` and a grep that finds nothing
> Under `set -e`, a `grep` that matches nothing returns 1 and **ends the script**, even though nothing went wrong. Where "no match" is a normal result, write `grep PATTERN file || true`, or test it in an `if`. Under `set -o pipefail`, the same applies to a `grep` in the middle of a pipeline.

### The `ps | grep` Trap

`ps aux | grep sleep` also lists the `grep sleep` process itself, so a count is always one too high and "is it running?" is always yes. Use `pgrep`, which never matches itself:

```bash
pgrep -a sleep               # PIDs and command lines
pgrep -c nginx               # how many
ps aux | grep '[s]leep'      # the old trick: the regex [s]leep does not match the text "[s]leep"
```

### Binary Files and Compressed Logs

When a file contains NUL bytes, grep prints `grep: FILE: binary file matches` instead of the line. Logs sometimes get a NUL byte after a crash. `grep -a` prints the lines anyway. Rotated logs are usually gzipped, so search them with `zgrep` (same options as grep) or `zcat file.gz | grep`.

**Practice:**

- [ ] Strip all comments and blank lines from `/etc/ssh/sshd_config` using `grep -Ev '^\s*(#|$)'`
- [ ] Count the lines and then the individual occurrences of one status code in a web log, and explain why the numbers differ
- [ ] Write a three-line script that uses `grep -q` and prints whether a user exists in `/etc/passwd`, and check its exit status with `echo $?`

---

## 2. `head` & `tail`: Slicing Top/Bottom Boundaries & Live Log Streaming

### Crucial Distinction: `tail -f` vs. `tail -F` (Log Rotation Survival!)
- **`tail -f /var/log/nginx/access.log`:** Tracks the file by **Inode**. At midnight when `logrotate` renames `access.log` → `access.log.1` and creates a brand-new `access.log`, **`tail -f` goes completely silent** (still watching the rotated Inode)!
- **`tail -F /var/log/nginx/access.log` (`--follow=name --retry`):** Tracks by **filename** and automatically reopens the new file after `logrotate` swaps it (or even if the file doesn't exist yet when a service starts). **Always use `tail -F` on production servers!**

```bash
# Follow multiple log files simultaneously with live headers:
sudo tail -F /var/log/nginx/error.log /var/log/orders-api/app.log

# Print the last 200 lines of a massive log file quickly:
tail -n 200 /var/log/syslog

# Skip header row(s) using '+N' offset (prints from line 2 to EOF — essential for CSV/ps/df!):
ps aux | tail -n +2 | wc -l

# Inspect lines 100 through 120 of a file (combining tail + head):
tail -n +100 /etc/nginx/nginx.conf | head -n 21
```

### More Slicing Tricks

```bash
head -n -5 file              # everything EXCEPT the last 5 lines (GNU)
head -c 512 file | xxd       # the first 512 bytes: is this really a gzip, an ELF, an HTML error page?
tail -c 2000 file            # the last 2000 bytes of a log with very long lines
sed -n '100,120p' file       # lines 100-120 in one command (an alternative to tail | head)
```

### Following a Log Through a Pipe

`tail -F app.log | grep ERROR | tee errors.txt` can look stuck: when grep writes into a pipe instead of a terminal, it buffers its output in blocks. `--line-buffered` makes it pass each line on at once:

```bash
tail -F /var/log/nginx/access.log | grep --line-buffered ' 50[0-9] ' | tee /tmp/5xx.log
```

For services that log to the journal rather than to a file, the equivalent of `tail -F` is `journalctl -fu SERVICE`, and `journalctl -u SERVICE -g PATTERN` greps it (see [[System Logging]]).

**Practice:**

- [ ] Compare `tail -f` vs. `tail -F` by moving/recreating a test log file while streaming it in another terminal
- [ ] Follow a log with `tail -F | grep --line-buffered` into `tee`, and compare it with the same pipeline without `--line-buffered`

---

## 3. `wc` & `nl`: Counting Metrics & Numbering Lines

```bash
# Count lines (-l), words (-w), and bytes (-c):
wc -l /var/log/nginx/access.log

# Quick incident rate check: how many 5xx errors occurred in the last 10,000 requests?
tail -n 10000 /var/log/nginx/access.log | grep -c '"status":5'

# Number all non-empty lines (-ba numbers ALL lines including blank lines):
nl -ba /etc/systemd/system/orders-api.service | sed -n '15,30p'
```

### Two `wc` Surprises

- `wc -l` counts **newline characters**, not lines. A file whose last line has no trailing newline shows one line fewer: `printf 'x\ny' | wc -l` prints `1`.
- `wc -c` counts bytes, `wc -m` counts characters. They differ on UTF-8 text. `wc -L` prints the length of the longest line, which helps find the one giant JSON line in a log.

`nl -ba`, `cat -n` and `grep -n ''` all number every line. Plain `nl` skips blank lines, so its numbers do not match an editor's line numbers.

**Practice:**

- [ ] Slice lines `50` to `75` of a system config file using `nl -ba` and `tail -n +50 | head -n 26`

---

## 4. Legacy vs. Modern Patterns You Will Stumble Upon at Work

- **`egrep` & `fgrep` Deprecation Warnings:** Upstream GNU `grep` 3.8+ (Fedora 37+, RHEL 10) emits `egrep: warning: egrep is obsolescent; using grep -E` on `stderr` (RHEL 9 ships grep 3.6, so no warning; Debian and Ubuntu patch the warning out: tested silent on Ubuntu 24.04 with grep 3.11)—which can corrupt scripts that merge `2>&1`! Always write **`grep -E`** and **`grep -F`**.
- **Modern Rust Alternative — Ripgrep (`rg`):** On developer laptops, CI runners, and modern bastion hosts, **`rg "pattern"`** is ubiquitous because it automatically respects `.gitignore`, skips binary files, and parallelizes directory traversal across all CPU cores. Keep using POSIX `grep -E` inside portable server scripts, and `rg` for fast interactive searches where installed.
- **`zgrep` for Rotated Logs:** Never forget that `/var/log/` rotates older logs to `.gz`—`zgrep -E "OOM|OutOfMemory" /var/log/syslog*` searches both uncompressed current logs and `.gz` archives seamlessly.

**Practice:**

- [ ] Benchmark `grep` vs. `LC_ALL=C grep -F` on a large log file in `/var/log/`

## 5. What You Will Actually Encounter at Work

- **"How many errors since the deploy?"** Combine a time window and a pattern: `journalctl -u orders-api --since "10:30" | grep -c ERROR`, or for a file, `awk '$4 >= "[18/Dec/2026:10:30"' access.log | grep -c ' 500 '` (a string comparison, so it only works within one day).
- **A monitoring check that always says "running".** It was written as `ps aux | grep myapp | wc -l` and counts its own grep. Replace it with `pgrep -x myapp` and its exit status.
- **A cron script that dies halfway on a quiet day.** It runs under `set -e`, and a `grep` that found nothing returned 1. Make "no match" an expected outcome.
- **The live log view went silent at midnight.** Someone used `tail -f` and logrotate swapped the file. Use `tail -F`.
- **Searching a whole week of logs.** Today's log is plain text and the older ones are `.gz`: `zgrep -h 'trace_id=9812' /var/log/orders-api/app.log*` covers all of them.

**Practice:**

- [ ] Find which of your services logged the most errors in the last day, using `journalctl -p err --since yesterday` and a `grep -o`/`sort`/`uniq -c` chain

---

## Read the Output

Real output from the commands in this note. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The search ran on the right file. Why is there no line, and what do you add?
> ```text
> $ grep 500 b.bin
> grep: b.bin: binary file matches
> ```
> The file contains at least one NUL byte, so grep treats it as binary and only reports that something matched. `grep -a 500 b.bin` prints the matching lines as text.

> [!output] The file has three lines. Why does `wc -l` say 2?
> ```text
> $ cat notes.txt
> first
> second
> third$ wc -l notes.txt
> 2 notes.txt
> ```
> The shell prompt appears right after `third`: the last line has no trailing newline. `wc -l` counts newline characters, so it reports 2, not 3. Add the newline, or count with `grep -c '' notes.txt`, which counts the last line too.

> [!output] Two numbers for "how many 500s": which one answers which question?
> ```text
> $ grep -c 500 a.log
> 2
> $ grep -o 500 a.log | wc -l
> 3
> ```
> `-c` counts lines containing `500`; one line has it twice. Requests with status 500: count lines (and match the status field precisely, e.g. `-w` or a field-aware `awk`). Every occurrence of the string: the second command.

---

## Self-Check Questions

> [!question]- 1. When do you use `grep -E`, `grep -F` and plain `grep`?
> `-E` for extended regex without backslashes (`error|fatal`, `50[0-4]`). `-F` for literal text such as an IP or a UUID, which is safer (dots are literal) and faster. Plain `grep` uses basic regex, where `+`, `?`, `|` and parentheses need backslashes.

> [!question]- 2. Which command shows the active lines of `sshd_config` without comments or blank lines?
> `grep -Ev '^\s*(#|$)' /etc/ssh/sshd_config`.

> [!question]- 3. What is the difference between `grep -c PAT` and `grep -o PAT | wc -l`?
> `-c` counts matching lines; `-o | wc -l` counts every occurrence, so a line with two matches counts twice.

> [!question]- 4. What do grep's exit codes 0, 1 and 2 mean?
> 0: something matched. 1: nothing matched, which is not an error. 2: a real error such as a missing file or a bad regex.

> [!question]- 5. Why might a `set -e` script stop at a grep, and how do you fix it?
> A grep with no match returns 1, which `set -e` treats as failure. Use `grep ... || true` where no match is normal, or put the grep in an `if`.

> [!question]- 6. Why is `ps aux | grep nginx | wc -l` wrong, and what replaces it?
> It counts the grep process too. Use `pgrep -c nginx` (or `pgrep -x nginx` and its exit status).

> [!question]- 7. Why does `tail -f` go quiet after log rotation, and what does `-F` change?
> `-f` follows the open file (the inode), which logrotate renamed. `-F` follows the name and reopens the new file, and waits for a file that doesn't exist yet.

> [!question]- 8. How do you print a file without its header line, and everything except the last 5 lines?
> `tail -n +2 file` starts at line 2. `head -n -5 file` drops the last 5 lines.

> [!question]- 9. `tail -F log | grep ERROR | tee out.txt` shows nothing for minutes. Why?
> grep buffers its output in blocks when writing into a pipe. Add `--line-buffered`.

> [!question]- 10. How do you search the current log and its gzipped rotations in one command?
> `zgrep PATTERN /var/log/app.log*` (it reads plain and `.gz` files alike).

> [!question]- 11. Why can `wc -l` report one line fewer than an editor shows?
> It counts newline characters, and the last line has no trailing newline.

> [!question]- 12. How do you make a multi-gigabyte search much faster when the pattern is plain ASCII?
> `LC_ALL=C grep -F 'text' file`: byte matching with a literal pattern skips the UTF-8 and regex work.

> [!question]- 13. How do you search for the literal string `-v` in a file?
> `grep -- -v file` (or `grep -e -v file`); the `--` ends option parsing.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Case-insensitive, numbered, with context | `grep -inE -C 3 'timeout\|refused' FILE` |
| Literal text, fast | `LC_ALL=C grep -F '10.0.14.22' FILE` |
| Active config only | `grep -Ev '^\s*(#\|$)' FILE` |
| Whole word / first match only | `grep -w 50 FILE` · `grep -m1 PAT FILE` |
| Extract and count values | `grep -oE '[0-9]{3}' FILE \| sort \| uniq -c \| sort -rn` |
| Recursive, filtered | `grep -rn --include='*.conf' --exclude-dir=.git PAT /etc` |
| Which files match | `grep -rl PAT DIR` · `grep -rL PAT DIR` |
| Test in a script | `if grep -q PAT FILE; then ...; fi` |
| Is it running | `pgrep -a NAME` · `pgrep -c NAME` |
| Gzipped logs | `zgrep PAT /var/log/app.log*` |
| Binary-looking file | `grep -a PAT FILE` · `head -c 64 FILE \| xxd` |
| Follow a rotating log | `tail -F FILE` · `tail -F FILE \| grep --line-buffered PAT` |
| Journal instead of files | `journalctl -fu SVC` · `journalctl -u SVC -g PAT` |
| Slice lines | `tail -n +2` · `head -n -5` · `sed -n '100,120p'` |
| Count | `wc -l` · `grep -c ''` · `wc -L` (longest line) |
| Number lines | `nl -ba FILE` · `grep -n '' FILE` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Standard Streams, Pipes & tee]], [[Column & Field Manipulation|Column & Field Manipulation (cut, paste, join, split, tr, expand)]], [[Sorting, Deduplication & awk Processing|Sorting, Deduplication & Awk Processing (sort, uniq, awk)]]
- **Related Spine Notes:** [[06 - Server Review]], [[14 - Logs Management]], [[17 - Shell Programming]]
