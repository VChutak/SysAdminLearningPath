---
title: "Sorting, Deduplication & awk Processing"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Sorting  Deduplication  Awk Processing sort  uniq  awk"
  - "Sorting, Deduplication & awk Processing (sort, uniq, awk)"
tags: [devops, linux, sort, uniq, awk, log-analysis, text-processing, sysadmin]
category: Linux Roadmap
verified: 2026-12-18
---

# Sorting, Deduplication & `awk` Processing (`sort`, `uniq`, `awk`)

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Combining **`sort`**, **`uniq`**, and **`awk`** turns any Linux terminal into an instant streaming analytics engine—capable of aggregating top offending IP addresses from a 10 GB Nginx log, summing memory consumption per user, or filtering malformed CSV/log rows without installing Python or shipping logs to an external database.

---

## 1. `sort` & `uniq`: Frequency Counting & Multi-Key Ordering

> [!model] Mental model: uniq only sees neighbours, so sort first
> `uniq` compares each line only with the one right before it, so duplicates that are not adjacent survive. Sorting puts equal lines next to each other, which is why almost every frequency count is the same four-step pipeline.

```flow
dir: right
title: The top-N pipeline: most frequent client IPs
awk '{print $1}' | one IP per line
->
sort | equal IPs side by side
->
uniq -c | count each run
->
sort -rn | biggest count first
->
head | top 10
```

### The Golden Rule of `uniq`: Input MUST Be Sorted First!
`uniq` **only compares adjacent lines**. Running `uniq` on an unsorted file fails to deduplicate non-adjacent identical lines! Always pair **`sort | uniq -c | sort -nr`**.

```bash
# 1. Classic Incident Triage Pattern: Top 15 client IPs hitting an API in Nginx logs:
awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 15

# 2. Sort numerically (-n) vs. Human-readable sizes (-h: 512K, 14M, 2.3G!) in reverse (-r):
du -sh /var/log/* 2>/dev/null | sort -hr

# 3. Sort on a specific column (-k) with custom delimiter (-t):
#    Sort /etc/passwd numerically by UID (column 3):
sort -t ':' -k 3,3n /etc/passwd

# 4. Sort IPv4 addresses properly in octet order (-V version sort or -t. -k1,1n -k2,2n -k3,3n -k4,4n):
sort -V ip-list.txt | uniq

# 5. Deduplicate preserving original order (without sorting!) using awk:
awk '!seen[$0]++' unsorted-paths.txt
```

### Useful `uniq` Flags
- **`uniq -c`:** Prefix each line with its occurrence count.
- **`uniq -d`:** Print **only duplicate** lines (appearing 2+ times).
- **`uniq -u`:** Print **only unique** lines (appearing exactly once).
- **`uniq -i`:** Case-insensitive comparison.

### Sort Keys, Precisely

`-k` takes a **start and an end** field. `-k2` means "from field 2 to the end of the line", not "field 2":

```bash
printf 'b 2 x\na 10 y\nc 2 a\n' > k.txt
sort -k2 k.txt         # compares "10 y", "2 a", "2 x" as text: a 10 y first
sort -k2,2n k.txt      # only field 2, numerically: 2, 2, 10
sort -k2,2n -k1,1 k.txt    # ties on field 2 broken by field 1
sort -t: -k3,3n /etc/passwd    # -t sets the separator
```

| Option | Effect |
| :--- | :--- |
| `-n` / `-h` / `-V` | Numeric / human sizes (`4K`, `2.3G`) / version order (`1.9` < `1.10`, IPs) |
| `-r` | Reverse |
| `-k2,2nr` | Options can go on a key: field 2, numeric, reversed |
| `-s` | Stable: lines with equal keys keep their input order |
| `-u` | Keep the first line of each group of equal **keys** (with `-k`, the rest of the line is ignored) |
| `-c` | Check only: exit 1 and name the first line out of order |
| `-o FILE` | Write to FILE; safe even when FILE is also the input |

> [!warning] `sort file > file` empties the file
> The shell truncates `file` before `sort` starts reading, so the result is an empty file. Use `sort -o file file`, or write to a temporary file and move it into place.

### Comparing Two Lists: `comm`

`comm` compares two **sorted** files and prints three columns: lines only in the first, only in the second, and in both. Suppress the columns you don't want:

```bash
comm -23 <(sort expected-users.txt) <(sort actual-users.txt)   # expected but missing
comm -13 <(sort expected-users.txt) <(sort actual-users.txt)   # present but not expected
comm -12 <(sort a.txt) <(sort b.txt)                           # in both
```

**Practice:**

- [ ] Aggregate the top 10 most frequent HTTP status codes or client IPs from an access log using `awk`, `sort`, and `uniq -c`
- [ ] Practice deduplicating an unsorted file **without changing line order** using `awk '!seen[$0]++'`
- [ ] Sort `/etc/passwd` by UID with `-k3,3n`, then try `-k3` without the end field and explain the difference
- [ ] Use `comm` to list the users in one file that are missing from another

---

## 2. `awk`: Programmable Field Processing & Aggregation

**`awk`** processes input line-by-line, automatically splitting each line into fields (`$1`, `$2`, ..., `$NF` = last field, `$0` = entire line) using whitespace (or `-F '<delim>'`):

### Structure of an `awk` Program
```awk
BEGIN { /* Runs once BEFORE reading first line (set FS/OFS, init counters) */ }
/pattern/ || $3 >= 500 { /* Runs on every matching line */ }
END   { /* Runs once AFTER last line (print totals, averages, summaries) */ }
```

### High-Value Production `awk` One-Liners
```bash
# 1. Print specific columns cleanly (handles arbitrary runs of spaces/tabs automatically!):
ps aux | awk '$3 > 5.0 {printf "%-10s PID=%-7s CPU=%s%% CMD=%s\n", $1, $2, $3, $11}'

# 2. Custom field separator (-F): List all human users (UID >= 1000) from /etc/passwd:
awk -F ':' '$3 >= 1000 && $1 != "nobody" {print $1, $6, $7}' /etc/passwd

# 3. Sum total resident memory (RSS in KiB -> MiB) across all worker processes of 'nginx':
ps -C nginx -o rss= | awk '{sum += $1} END {printf "Total Nginx RSS: %.2f MiB\n", sum/1024}'

# 4. Count HTTP status code distribution (200, 404, 502, etc.) from Nginx access logs in one pass:
awk '{status[$9]++} END {for (code in status) print code, status[code]}' /var/log/nginx/access.log | sort -k2 -nr

# 5. Calculate average upstream response time ($NF) for 5xx responses:
awk '$9 >= 500 {sum += $NF; count++} END {if (count>0) printf "5xx=%d AvgLatency=%.3fs\n", count, sum/count}' access.log

# 6. Safely pass a Bash variable into awk using '-v' (NEVER interpolate raw $BASH_VAR inside single/double quotes!):
THRESHOLD=1000
awk -v min_uid="$THRESHOLD" -F ':' '$3 >= min_uid {print $1}' /etc/passwd
```

### Built-in Variables and Functions

| Name | Meaning |
| :--- | :--- |
| `NR` / `FNR` | Line number across all input / within the current file |
| `NF` | Number of fields on this line (`$NF` is the last field, `$(NF-1)` the one before) |
| `FS` / `OFS` | Input / output field separator (`-F` sets `FS`; `-v OFS=,` sets `OFS`) |
| `length(s)`, `substr(s,i,n)`, `tolower(s)` | String length, part of a string, lower case |
| `split(s, arr, sep)` | Split a string into an array; returns the number of parts |
| `sub(/re/, "x")`, `gsub(/re/, "x")` | Replace the first / every match in `$0` (or in a named variable) |
| `printf` | Formatted output, as in C and the shell (`%-10s`, `%5.2f`) |

```bash
echo 'user=bob;id=7' | awk -F'[=;]' '{print $2, $4}'      # -F takes a regex: prints "bob 7"
echo 'a b c' | awk -v OFS=, '{$1=$1; print}'              # a,b,c   ($1=$1 rebuilds the line with OFS)
awk 'NF' file                                           # drop blank lines (NF is 0 on them)
awk 'NR>1' file.csv                                     # skip the header
awk '/^START/,/^END/' file                              # print a block from START to END
awk 'length > 200' app.log                              # find suspiciously long lines
```

### Two Files at Once: `NR==FNR`

While awk reads the first file, `NR` equals `FNR`. That lets you load the first file into an array, then filter the second:

```bash
# Lines of users.txt whose first field appears in wanted.txt (a join):
awk 'NR==FNR {want[$1]; next} $1 in want' wanted.txt users.txt
# The opposite: users NOT in wanted.txt:
awk 'NR==FNR {want[$1]; next} !($1 in want)' wanted.txt users.txt
```

### Where `awk` Stops Being the Right Tool

`awk -F,` splits on **every** comma, including commas inside quoted CSV fields: for `"a,b",c` it reports `$2` as `b"`. For real CSV, use a CSV-aware tool (`mlr`, `csvkit`, or Python's `csv` module). The same goes for JSON: use `jq`.

**Practice:**

- [ ] Sum total memory (`rss`) consumed by a multi-process service (e.g., `sshd` or `systemd`) using `ps` and `awk 'END {print sum}'`
- [ ] Use the `NR==FNR` pattern to print the lines of `/etc/passwd` for the users listed in a file of your own
- [ ] Print every field of `/etc/passwd` separated by commas using `-F:` and `OFS`

---

## 3. Production Pitfalls & Legacy Quirks You Will Stumble Upon at Work

### 1. Locale Sorting Gotchas (`LC_ALL=C sort`)
- Under `LANG=en_US.UTF-8`, GNU `sort` ignores punctuation and case in unexpected ways (interleaving `.env`, `app.conf`, and `App.conf`) and runs noticeably slower due to Unicode collation rules.
- In scripts, prefix **`LC_ALL=C sort`** for deterministic ASCII byte-order sorting and up to **10x faster throughput** on multi-million-line datasets (also required before `join` and `comm`!).

### 2. Three Different `awk` Implementations Across Linux Distros!
- **`gawk` (GNU Awk):** Installed by default on RHEL, Rocky, Alma and Fedora; supports advanced extensions (`strftime()`, `asorti()`, multi-dimensional arrays).
- **`mawk`:** Installed by default on Ubuntu/Debian! `mawk` is bytecode-compiled and **significantly faster** than `gawk` on simple field extractions, **but lacks GNU-specific extensions** like `strftime()` or `gensub()`. If your script relies on GNU extensions on Ubuntu/Debian, explicitly install `gawk` or stick to portable POSIX `awk`.
- **BusyBox `awk`:** Minimal implementation on Alpine Linux containers.

### 3. `sort -u` vs. `sort | uniq`
- `sort -u` deduplicates directly during the sort pass without spawning a second `uniq` process—use `sort -u` whenever you don't need `-c` counts!

**Practice:**

- [ ] Compare `sort` vs. `LC_ALL=C sort` on mixed-case and dotfile filenames to observe UTF-8 collation vs. ASCII byte order

## 4. What You Will Actually Encounter at Work

- **"Who is hammering us?"** The top-N pipeline on the access log (`awk '{print $1}' | sort | uniq -c | sort -rn | head`) is the first command of many incidents. Swap `$1` for the URL field or the user agent to answer the next question.
- **Disk-space hunts.** `du -xh /var --max-depth=2 2>/dev/null | sort -h | tail -20` shows the biggest directories last, right above your prompt.
- **Reconciling two lists.** HR's list of leavers against `getent passwd`, or the servers in the inventory against the ones in monitoring: `comm` on two sorted lists, or the `NR==FNR` join in awk.
- **A script that works on RHEL and breaks on Ubuntu.** It uses `strftime()` or `gensub()`, which `mawk` (Ubuntu's default `awk`) doesn't have. Call `gawk` explicitly, or stay with POSIX awk.
- **Order that changes between machines.** The same `sort` gives different output under different locales. Put `LC_ALL=C` in front of `sort`, `uniq` and `comm` in scripts.

**Practice:**

- [ ] Find the ten largest directories under `/var` with `du` and `sort -h`, and the five most common words in a log with `tr`, `sort` and `uniq -c`

---

## Read the Output

Real output from the commands in this note. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The admin wanted the file sorted by the number in field 2. What went wrong?
> ```text
> $ sort -k2 k.txt
> a 10 y
> c 2 a
> b 2 x
> ```
> `-k2` sorts from field 2 to the end of the line, as text, so `10 y` comes before `2 a` (the character `1` sorts before `2`). `sort -k2,2n k.txt` limits the key to field 2 and compares it as a number.

> [!output] Why is the sorted file now 0 bytes?
> ```text
> $ sort k2.txt > k2.txt
> $ wc -c k2.txt
> 0 k2.txt
> ```
> The shell opened `k2.txt` for writing, which truncated it, before `sort` read it. `sort` got an empty file. Use `sort -o k2.txt k2.txt`.

> [!output] This CSV line has two fields. Why does awk print `b"`?
> ```text
> $ echo '"a,b",c' | awk -F, '{print $2}'
> b"
> ```
> `-F,` splits on every comma, including the one inside the quoted field, so awk sees three fields: `"a`, `b"` and `c`. awk doesn't understand CSV quoting; use a CSV-aware tool.

---

## Self-Check Questions

> [!question]- 1. Why must the input to `uniq` be sorted?
> `uniq` compares each line only with the line right before it, so duplicates that are not next to each other survive.

> [!question]- 2. Write the pipeline that lists the 10 most frequent client IPs in an access log.
> `awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -n 10`.

> [!question]- 3. What is the difference between `sort -k2` and `sort -k2,2n`?
> `-k2` sorts from field 2 to the end of the line, as text. `-k2,2n` uses only field 2, compared as a number.

> [!question]- 4. Which `sort` options handle `du -h` sizes and version numbers?
> `-h` for human sizes (`512K`, `2.3G`), `-V` for versions (`1.9` before `1.10`) and IP-like strings.

> [!question]- 5. Why does `sort file > file` destroy the file, and what is the safe form?
> The shell truncates the output file before `sort` reads it. Use `sort -o file file`.

> [!question]- 6. How do you remove duplicate lines but keep the original order?
> `awk '!seen[$0]++' file`. The line prints only the first time its count is zero.

> [!question]- 7. What do `uniq -c`, `-d` and `-u` print?
> `-c`: each line with its count. `-d`: only lines that appear more than once. `-u`: only lines that appear exactly once.

> [!question]- 8. How do you list the lines that are in file A but not in file B?
> `comm -23 <(sort A) <(sort B)`, or `awk 'NR==FNR {b[$0]; next} !($0 in b)' B A`.

> [!question]- 9. What are `NR`, `NF` and `$NF` in awk?
> `NR`: the current line number. `NF`: the number of fields on this line. `$NF`: the last field.

> [!question]- 10. How do you pass a shell variable into awk safely?
> `awk -v limit="$LIMIT" '$3 >= limit' file`. Don't splice the shell variable into the awk program text.

> [!question]- 11. Why does `echo 'a b c' | awk -v OFS=, '{print}'` still print spaces?
> awk only rebuilds `$0` with `OFS` after a field is changed. Add `$1=$1` before `print` (or print the fields: `print $1, $2, $3`).

> [!question]- 12. A script that uses `strftime()` works on Rocky but fails on Ubuntu. Why?
> Rocky's `awk` is `gawk`; Ubuntu's default is `mawk`, which lacks GNU extensions. Install and call `gawk`, or avoid the extension.

> [!question]- 13. Why put `LC_ALL=C` in front of `sort` in a script?
> It sorts by byte value, so the order is the same on every machine and the sort is much faster. `comm` and `join` also need input sorted the same way.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Top N values | `awk '{print $1}' F \| sort \| uniq -c \| sort -rn \| head` |
| Biggest directories | `du -xh DIR --max-depth=1 \| sort -h` |
| Sort by one numeric field | `sort -t: -k3,3n /etc/passwd` |
| Reverse numeric, tie-break | `sort -k2,2nr -k1,1 F` |
| Sort in place | `sort -o F F` |
| Is it sorted | `sort -c F` |
| Dedupe | `sort -u F` · keep order: `awk '!seen[$0]++' F` |
| Only duplicates / only singles | `sort F \| uniq -d` · `sort F \| uniq -u` |
| In A, not in B | `comm -23 <(sort A) <(sort B)` |
| Columns with a separator | `awk -F: '{print $1, $7}' /etc/passwd` |
| Filter on a field | `awk '$9 >= 500' access.log` |
| Sum / average | `awk '{s+=$1} END {print s, s/NR}'` |
| Count by key | `awk '{c[$9]++} END {for (k in c) print k, c[k]}'` |
| Change the separator | `awk -F: -v OFS=, '{$1=$1; print}'` |
| Join two files | `awk 'NR==FNR {w[$1]; next} $1 in w' A B` |
| Shell variable in | `awk -v n="$N" '$3 > n'` |
| Predictable order | `LC_ALL=C sort` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Standard Streams, Pipes & tee]], [[Line Filtering & Searching|Line Filtering & Searching (grep, head, tail, wc, nl)]], [[Column & Field Manipulation|Column & Field Manipulation (cut, paste, join, split, tr, expand)]]
- **Related Spine Notes:** [[06 - Server Review]], [[17 - Shell Programming]], [[14 - Logs Management]]
