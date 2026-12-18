---
title: "uniq"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, uniq, duplicates, counting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# uniq

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `uniq` collapses **adjacent** duplicate lines, counts them (`-c`), or shows only the duplicated or only the unique ones (`-d`, `-u`). Its most important use is the frequency table `sort | uniq -c | sort -rn`: *which IPs hit us most, which errors repeat, which shells are in use*. The single most important rule: **`uniq` only compares neighbouring lines, so the input must be sorted first.**

> [!abstract] What you will be able to do after this note
> - Remove duplicates, count occurrences, and list only repeated or only unique lines
> - Build the classic **top-N frequency report** and read its output
> - Compare on part of a line (`-f`, `-s`, `-w`) and ignore case (`-i`)
> - Know when `sort -u` or `awk '!seen[$0]++'` is the better tool

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Analyzing text and command output |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `sort`, `uniq`, `cut`, `wc`, `grep` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`uniq`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `uniq` without `sort` leaves non-adjacent duplicates in place. Remember the pair: **`sort | uniq`** (or `sort -u`), and **`sort | uniq -c | sort -rn`** for counts.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
printf 'a\na\nb\na\n' > dups.txt
printf 'a\na\nb\nc\nc\n' > mixed.txt
```

---

## 1. The Basics

> [!model] Mental model: uniq only looks at the line just above
> `uniq` reads line by line and compares each line with **the one before it**. It merges runs of identical neighbours and nothing else, so duplicates that are not next to each other survive. That is why it is almost always used as `sort | uniq`: sorting puts equal lines next to each other first.

Leave "sort first" off and see the repeated lines survive, then tick it:

```explore text uniq sort grep
sshd Failed password for root
sshd Accepted publickey for alice
cron session opened for root
sshd Failed password for root
sshd Failed password for admin
sshd Accepted publickey for bob
sshd failed password for alice
cron session opened for root
```

```bash
uniq dups.txt                 # a b a       (the last "a" is NOT adjacent to the first two, so it stays)
sort dups.txt | uniq          # a b         (sorted first: every duplicate is adjacent)
sort dups.txt | uniq -c       #   3 a / 1 b (count of each distinct line, right-aligned)
uniq -d mixed.txt             # a c         (only lines that ARE repeated, one copy each)
uniq -u mixed.txt             # b           (only lines that are NOT repeated)
uniq -D mixed.txt             # a a c c     (ALL copies of repeated lines)
uniq -i file                  # ignore case
uniq -c dups.txt              # counts RUNS of adjacent lines:  2 a / 1 b / 1 a
```
| Option | Meaning |
| :--- | :--- |
| `-c` | Prefix each line with its **count** |
| `-d` | Print only **duplicated** lines (one each) |
| `-D` | Print **all** copies of duplicated lines |
| `-u` | Print only lines that occur **once** |
| `-i` | Ignore case |
| `-f N` | Skip the first **N fields** when comparing |
| `-s N` | Skip the first **N characters** when comparing |
| `-w N` | Compare at most the first **N characters** |
| `-z` | NUL-separated records |

**Practice:**

- [ ] `uniq dups.txt` vs `sort dups.txt | uniq` vs `sort -u dups.txt`
- [ ] `uniq -c`, `-d`, `-u`, `-D` on `mixed.txt`

---

## 2. The Frequency Table (the Pattern You Will Use Most)

```bash
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn
#   3 203.0.113.5
#   3 198.51.100.7
#   2 192.0.2.44
```
Read it as **count first, then value**. The second `sort -rn` orders by count, largest first (`-n` because counts are numbers, `-r` for descending). Add `| head -n 5` for "top 5".

More reports on the sample log:
```bash
awk '{print $9}' access.log | sort | uniq -c | sort -rn        # status codes: 200 ×4, and one each of 500/404/403/401
awk -F'"' '{print $2}' access.log | awk '{print $2}' | sort | uniq -c | sort -rn | head -3     # top paths: /index.html ×3, /login ×2
cut -d: -f7 /etc/passwd | sort | uniq -c | sort -rn             # shells in use
rpm -qa --qf '%{ARCH}\n' | sort | uniq -c                       # RHEL: packages per architecture   (Ubuntu: dpkg --print-architecture)
journalctl -p err -b -o cat | sort | uniq -c | sort -rn | head  # most frequent error messages this boot
last -w | awk '{print $1}' | sort | uniq -c | sort -rn | head   # logins per user
```
Ties (`3 203.0.113.5` and `3 198.51.100.7`) come out in whatever order `sort` chooses; add a key if you need a stable order: `sort -k1,1nr -k2`.

**Practice:**

- [ ] Build the top-IP, status-code and top-path reports from `access.log`
- [ ] Check `/etc/passwd` for duplicate UIDs (`cut -d: -f3 | sort | uniq -d`)
- [ ] Count the most frequent messages in `journalctl -p warning -b -o cat`
- [ ] Use `uniq -w` or `-f` to collapse lines that differ only in an ID

---

## 3. Duplicates and Uniques

```bash
sort file | uniq -d                    # which lines are duplicated?
sort file | uniq -u                    # which lines appear exactly once?
sort -u file                           # remove duplicates (same as sort | uniq)
sort file | uniq -c | awk '$1>1'       # duplicated lines with their counts
sort a b | uniq -d                     # lines present in BOTH (if each file has no internal duplicates)
sort a b | uniq -u                     # lines present in only ONE file
comm -12 <(sort a) <(sort b)           # lines in both:  better, handles internal duplicates ( see comm )
```
**Duplicate detection in the real world:** repeated UIDs (`cut -d: -f3 /etc/passwd | sort | uniq -d` should print nothing), duplicate entries in `/etc/hosts` or `authorized_keys`, repeated lines in a list of packages.

---

## 4. Comparing Part of a Line

```bash
printf 'x 1\nx 2\ny 3\n' | uniq -f1                 # skip field 1 → compares " 1", " 2", " 3": nothing collapses
printf 'abc1\nabc2\nxyz\n' | uniq -w3 -c            # compare only the first 3 chars:  2 abc1 / 1 xyz   (the first line of a group is shown)
printf 'id1 same\nid2 same\n' | uniq -f1 -c         # skip the ID field, compare the rest:  2 id1 same
```
`-f` fields are separated by **blanks** (no `-d` option like `cut`). For anything more selective use `sort -u -k` or `awk '!seen[$1]++'`.

**Practice:**

- [ ] Show the `sort -f | uniq` vs `sort -f | uniq -i` difference with `printf 'a\nA\na\n'`

---

## 5. Alternatives (Often Better)

| Need | Tool |
| :--- | :--- |
| Remove duplicates, order doesn't matter | `sort -u` |
| Remove duplicates, **keep original order** | `awk '!seen[$0]++' file` |
| Unique by a **column** | `sort -u -k1,1`, or `awk '!seen[$1]++'` |
| Frequency count of **huge** data | `awk '{c[$1]++} END{for(k in c) print c[k],k}' \| sort -rn` ([[awk]]) |
| Lines common to two files | `comm -12` on sorted files |
| Lines in A but not B | `comm -23`, or `grep -vxFf B A` |

---

> [!lab] Lab `uniq-freq`: A frequency table of status codes
> From `/srv/text/web.log` (field 6 is the HTTP status), write `/root/answers/codes.txt`: one line per status code, `count code`, most frequent first. The classic `sort | uniq -c | sort -rn` pipeline.
>
> ```bash
> lab setup uniq-freq
> lab shell
> lab check uniq-freq
> ```
>
> - [ ] Lab `uniq-freq` passed

**Practice:**

- [ ] Remove duplicates while keeping order using `awk '!seen[$0]++'`

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `uniq` | GNU coreutils | GNU coreutils (BusyBox `uniq` is simpler) |
| Locale and ordering | `en_US.UTF-8`: `sort` order differs from C, but `uniq` needs only **adjacency** | `C.UTF-8` or `en_US.UTF-8` |
| Typical sources of counts | `/var/log/secure`, `/var/log/messages`, `/var/log/httpd/access_log` | `/var/log/auth.log`, `/var/log/syslog`, `/var/log/apache2/access.log` |
| awk used in pipelines | gawk | mawk (see [[awk]]) |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **Forgetting `sort`.** `uniq` appears to work on small samples and then misses duplicates on real data.
2. **Different sort and uniq rules.** `sort -f` (ignore case) followed by `uniq` (case-sensitive) leaves `A` and `a` as two lines. Use `sort -f | uniq -i`.
3. **Trailing spaces or CRLF** make "identical" lines different. Clean with `sed 's/[[:space:]]*$//'` or `tr -d '\r'` ([[tr]]).
4. **Reading the count column.** `uniq -c` pads with spaces: to reuse it, `awk '{print $2}'` or `sed 's/^ *//'`.
5. **Leading text in log lines** (timestamps, PIDs) make every line unique. Remove or normalize them first: `sed -E 's/^[A-Z][a-z]{2} +[0-9]+ [0-9:]+ //; s/\[[0-9]+\]//'`.
6. **Huge inputs.** `sort` of a multi-GB log is slow. Count with `awk` first, then sort the small result.
7. **`uniq -u` vs `-d` confusion** (`-u` = unique-only, `-d` = duplicated).
8. **Expecting `-c` to count total occurrences without sorting.** It counts consecutive runs.
9. **Locale and accents.** `-i` handling of non-ASCII depends on the locale.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `sort \| uniq` | `sort -u` | One process |
| `cat f \| sort \| uniq -c \| sort -rn` | `sort f \| uniq -c \| sort -rn` | No `cat` |
| `sort \| uniq -c \| sort -rn` on multi-GB logs | `awk` counter, or `mlr`/`duckdb` | Memory/time |
| Parsing logs with `grep \| cut \| sort \| uniq` | `journalctl -o json \| jq` or a log platform (Loki, ELK, Grafana) | Structured queries and dashboards |
| `uniq` to keep unique lines in order | `awk '!seen[$0]++'` | Keeps the first-seen order |
| Hand-built "top talkers" reports | `ss -tn`, `iftop`, `nethogs`, fail2ban, monitoring | Purpose-built |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`uniq` without `sort`.**
> 2. **`sort -rn | uniq -c`** (counts *before* sorting by count; the order should be `sort | uniq -c | sort -rn`).
> 3. **Forgetting `-n`** in the final `sort` (counts `10` and `9` sort as text).
> 4. **Using `uniq -d` when you meant `-u`.**
> 5. **Whitespace/case differences** hiding duplicates.
> 6. **Counting on lines that contain timestamps.**

---

## 10. Self-Check Questions

> [!question]- 1. Why must the input of `uniq` be sorted?
> `uniq` only compares adjacent lines.

> [!question]- 2. How do you count occurrences of each distinct line, most frequent first?
> `sort | uniq -c | sort -rn`.

> [!question]- 3. What is the difference between `uniq -d` and `uniq -u`?
> `-d` prints lines that are repeated; `-u` prints lines that occur only once.

> [!question]- 4. Which command removes duplicates but keeps the original order?
> `awk '!seen[$0]++' file`.

> [!question]- 5. How do you ignore case when comparing?
> `uniq -i` (and sort with `-f`).

> [!question]- 6. What is `sort -u` equivalent to?
> `sort | uniq`.

> [!question]- 7. How do you find duplicate UIDs in `/etc/passwd`?
> `cut -d: -f3 /etc/passwd | sort | uniq -d`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Normalizing before counting, set operations, and scale.

### A1. Normalize, then count
```bash
journalctl -u sshd -o cat | sed -E 's/[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/IP/g; s/port [0-9]+/port N/' | sort | uniq -c | sort -rn | head
```
Replacing variable parts (IPs, PIDs, ports) turns thousands of "different" messages into a few patterns.

### A2. Set operations on lists
```bash
comm -12 <(sort a) <(sort b)          # intersection
comm -23 <(sort a) <(sort b)          # a minus b
sort a b | uniq                       # union     (or sort -u a b)
sort a b | uniq -u                    # symmetric difference (if no internal duplicates)
grep -vxFf b a                        # a minus b, no sorting needed
```

### A3. Histogram with bars
```bash
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn | awk '{printf "%-16s %s %s\n", $2, $1, substr("##########",1,$1)}'
```

### A4. Time buckets
```bash
awk '{print substr($4,2,14)}' access.log | sort | uniq -c       # requests per hour (28/Nov/2026:10)
```

### A5. Scale
For large logs: `LC_ALL=C sort -S 50% | uniq -c`, `awk` counters, `sqlite`/`duckdb` (`duckdb -c "select ip,count(*) from read_csv(...) group by 1"`), or ship logs to a log system.

**Practice:**

- [ ] Compare two lists with `comm -12` and `comm -23`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Unique lines | `sort -u f` · `sort f \| uniq` |
| Count each line | `sort f \| uniq -c` |
| Top N | `sort f \| uniq -c \| sort -rn \| head -n N` |
| Only duplicates | `sort f \| uniq -d` |
| Only singles | `sort f \| uniq -u` |
| All copies of duplicates | `sort f \| uniq -D` |
| Ignore case | `sort -f f \| uniq -i` |
| Keep order | `awk '!seen[$0]++' f` |
| Unique by column | `sort -u -k1,1 f` |
| Lines in both files | `comm -12 <(sort a) <(sort b)` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[sort]], [[wc]], [[cut]], [[awk]], [[grep]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Checking Service Logs]]
