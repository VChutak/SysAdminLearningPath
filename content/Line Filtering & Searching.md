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
verified: 2026-12-14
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

**Practice:**

- [ ] Strip all comments and blank lines from `/etc/ssh/sshd_config` using `grep -Ev '^\s*(#|$)'`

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

**Practice:**

- [ ] Compare `tail -f` vs. `tail -F` by moving/recreating a test log file while streaming it in another terminal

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

**Practice:**

- [ ] Slice lines `50` to `75` of a system config file using `nl -ba` and `tail -n +50 | head -n 26`

---

## 4. Legacy vs. Modern Patterns You Will Stumble Upon at Work

- **`egrep` & `fgrep` Deprecation Warnings:** Upstream GNU `grep` 3.8+ (Fedora 37+, RHEL 10) emits `egrep: warning: egrep is obsolescent; using grep -E` on `stderr` (RHEL 9 ships grep 3.6, so no warning; Debian and Ubuntu patch the warning out: tested silent on Ubuntu 24.04 with grep 3.11)—which can corrupt scripts that merge `2>&1`! Always write **`grep -E`** and **`grep -F`**.
- **Modern Rust Alternative — Ripgrep (`rg`):** On developer laptops, CI runners, and modern bastion hosts, **`rg "pattern"`** is ubiquitous because it automatically respects `.gitignore`, skips binary files, and parallelizes directory traversal across all CPU cores. Keep using POSIX `grep -E` inside portable server scripts, and `rg` for fast interactive searches where installed.
- **`zgrep` for Rotated Logs:** Never forget that `/var/log/` rotates older logs to `.gz`—`zgrep -E "OOM|OutOfMemory" /var/log/syslog*` searches both uncompressed current logs and `.gz` archives seamlessly.

**Practice:**

- [ ] Benchmark `grep` vs. `LC_ALL=C grep -F` on a large log file in `/var/log/`

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Standard Streams, Pipes & tee]], [[Column & Field Manipulation|Column & Field Manipulation (cut, paste, join, split, tr, expand)]], [[Sorting, Deduplication & awk Processing|Sorting, Deduplication & Awk Processing (sort, uniq, awk)]]
- **Related Spine Notes:** [[06 - Server Review]], [[14 - Logs Management]], [[17 - Shell Programming]]
