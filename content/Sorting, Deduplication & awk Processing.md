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
verified: 2026-12-17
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

**Practice:**

- [ ] Aggregate the top 10 most frequent HTTP status codes or client IPs from an access log using `awk`, `sort`, and `uniq -c`
- [ ] Practice deduplicating an unsorted file **without changing line order** using `awk '!seen[$0]++'`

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

**Practice:**

- [ ] Sum total memory (`rss`) consumed by a multi-process service (e.g., `sshd` or `systemd`) using `ps` and `awk 'END {print sum}'`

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

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Standard Streams, Pipes & tee]], [[Line Filtering & Searching|Line Filtering & Searching (grep, head, tail, wc, nl)]], [[Column & Field Manipulation|Column & Field Manipulation (cut, paste, join, split, tr, expand)]]
- **Related Spine Notes:** [[06 - Server Review]], [[17 - Shell Programming]], [[14 - Logs Management]]
