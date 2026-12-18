---
title: "join"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
priority: later
tags: [devops, linux, text-processing, join, merge, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# join

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `join` merges two files **by a common key field**, like a SQL `JOIN` for text files: "take this list of usernames with their UIDs and this list of usernames with their last-login dates and give me one table". Where [[paste]] glues lines by **position**, `join` matches them by **content**. Its great catch: **both inputs must be sorted on the join field, with the same locale and rules**, otherwise results are silently incomplete (or you get a warning).

> [!abstract] What you will be able to do after this note
> - Join two files on a key (default: first field) and choose other key fields (`-1`, `-2`)
> - Set the separator (`-t`) and the output columns (`-o`), and fill gaps (`-e`)
> - Do **inner**, **left/right/full outer** joins (`-a`) and **anti-joins** (`-v`)
> - Prepare inputs correctly (`sort -k`, `LC_ALL=C`) and know when to use `awk` instead

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing text files |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `join`, `paste`, `sort`, `cut` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`join`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Both files must be **sorted on the join field**. A classic one-liner: `join <(sort -k1,1 a) <(sort -k1,1 b)`. The join field is the **first** field by default and the separator is **blank** by default.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }
printf 'a 1\nb 2\nc 3\n' > A          # key  value
printf 'a x\nc z\nd w\n' > B          # key  other
printf 'alice,1001\nbob,1002\n'   > uids.csv
printf 'alice,/bin/bash\nbob,/bin/zsh\n' > shells.csv
```

---

## 1. The Basics

> [!model] Mental model: a database join for two sorted text files
> `join` matches lines from two files on a common **key**, like a SQL join, and prints the combined row. It walks both files once, top to bottom, like closing a zipper, so both must be **sorted on the key in the same order** (`LC_ALL=C sort -k`). Unsorted input does not error loudly; it silently misses matches.

```bash
join A B                  # a 1 x / c 3 z        INNER join: only keys present in BOTH files
join -a1 A B              # a 1 x / b 2 / c 3 z   keep unmatched lines of file 1  (LEFT outer join)
join -a2 A B              # unmatched of file 2 as well (RIGHT outer)
join -a1 -a2 A B          # both: FULL outer join
join -v1 A B              # b 2                   ONLY the unmatched lines of file 1 (anti-join: "in A but not in B")
join -v2 A B              # d w                   only the unmatched of file 2
join -t, uids.csv shells.csv      # alice,1001,/bin/bash / bob,1002,/bin/zsh      (-t, = comma-separated)
join -i A B               # ignore case in the key
```
Output format: **join field first, then the rest of file 1, then the rest of file 2.**

| Option | Meaning |
| :--- | :--- |
| `-1 N` / `-2 N` | Join on field **N** of file 1 / file 2 (default 1) |
| `-j N` | Same field N in both files |
| `-t C` | Field **separator** (single char; default: runs of blanks) |
| `-a 1\|2` | Also print **unpairable** lines of file 1 or 2 |
| `-v 1\|2` | Print **only** unpairable lines |
| `-o LIST` | Output fields: `1.1,1.2,2.2` (`FILE.FIELD`), or `auto` |
| `-e STR` | Replacement for **empty** fields (used with `-a` and `-o`) |
| `-i` | Ignore case |
| `--check-order` / `--nocheck-order` | Warn / don't warn about unsorted input |
| `--header` | Treat the first line of each file as a header and print it first (GNU 8.x+) |
| `-z` | NUL-separated lines |

**Practice:**

- [ ] `join A B`, then with `-a1`, `-a2`, both, `-v1`, `-v2`
- [ ] Add a duplicate key to one file and observe the combinations

---

## 2. Sort First: the Rule That Matters

```bash
printf 'b 2\na 1\n' | join - B            # join: -:2: is not sorted: a 1     (input not sorted: warning, exit 1, and results may be missing)
join <(sort -k1,1 A) <(sort -k1,1 B)      # ✓ sort each input on the key field, using process substitution
join -t, <(sort -t, -k1,1 f1.csv) <(sort -t, -k1,1 f2.csv)       # CSV
```
Three rules to avoid silent errors:
1. Sort on **exactly the join field**: `sort -k1,1` (or `-k2,2` with `-1 2`), and use `-t` in `sort` and `join` **the same way**.
2. Use the **same locale** for `sort` and `join`: `export LC_ALL=C` for both. A mismatch between the order `sort` produced and what `join` expects breaks matching.
3. If you use `join -i`, sort with `-f`.

**Practice:**

- [ ] Break it on purpose: join unsorted input and read the error and exit status
- [ ] Join two CSVs on the first column with `-t,` and sorted process substitutions

---

## 3. Choose the Output Columns: `-o` and `-e`

```bash
join -o 1.1,1.2,2.2 A B                     # key, value from A, value from B   (explicit)
join -o auto -a1 -e NONE A B                # a 1 x / b 2 NONE / c 3 z     fill missing right-side fields with NONE
join -a1 -e '-' -o 0,1.2,2.2 A B            # '0' is the join field
join -1 2 -2 1 file1 file2                  # key is field 2 in file1 and field 1 in file2
```
`-e` only has an effect when `-o` (or `-o auto`) is also given.

**Practice:**

- [ ] Join on different key columns (`-1 2 -2 1`)
- [ ] Use `-o 1.1,1.2,2.2` and `-e NONE -o auto -a1`
- [ ] Add a `\r` to a key and see why nothing matches

---

## 4. Real-World Examples

### Who has an account but no password entry? (`/etc/passwd` vs `/etc/shadow`)
```bash
sudo join -t: -v1 <(cut -d: -f1 /etc/passwd | sort) <(sudo cut -d: -f1 /etc/shadow | sort)      # users in passwd missing from shadow
```
For a list with only a key, the output of `-v1` is the key itself.

### Compare installed packages on two servers
```bash
join -v1 <(ssh web01 rpm -qa | sort) <(ssh web02 rpm -qa | sort)        # packages on web01 not on web02  (comm -23 does the same)
```
### Match IPs to a name list
```bash
join -t, <(sort -t, -k1,1 ips.csv) <(sort -t, -k1,1 owners.csv)
```
### Enrich a log with names from a lookup file
```bash
awk '{print $1, $9}' access.log | sort -k1,1 | join - <(sort -k1,1 ip-names.txt)       # IP status name
```

**Practice:**

- [ ] Find users in `/etc/passwd` that are not in `/etc/shadow` (usually none)
- [ ] Compare package lists of two hosts (or two files) with `join -v1` and `comm`

---

## 5. `join` vs. the Alternatives

| Need | Tool |
| :--- | :--- |
| Match two sorted text files by a key | **`join`** |
| Combine by line **position** | `paste` |
| Only the **lines** common to / unique to two sorted lists | `comm -12` / `-23` / `-13` |
| Join **unsorted** files, or several keys, or logic | `awk 'NR==FNR{a[$1]=$2; next} $1 in a {print $0, a[$1]}' B A` |
| CSV with quotes, many columns, SQL-like | `csvkit` (`csvjoin`), `mlr join`, `duckdb`, `sqlite3`, Python `pandas` |
| JSON data | `jq` |

**The `awk` equivalent of an inner join** (no sorting needed):
```bash
awk 'NR==FNR {b[$1]=$2; next} $1 in b {print $1, $2, b[$1]}' B A
```
`NR==FNR` is true only while reading the **first** file (it fills the array); the second file is then looked up in that array ([[awk]]).

---

> [!lab] Lab `join-dept`: Join two lists on an ID
> `/srv/text/names.txt` has `id name`, `/srv/text/depts.txt` has `id dept`, neither sorted, and not every ID has a department. Write `/root/answers/staff.txt` with `id name dept` for every ID in both files. `join` needs sorted input: the classic trap.
>
> ```bash
> lab setup join-dept
> lab shell
> lab check join-dept
> ```
>
> - [ ] Lab `join-dept` passed

**Practice:**

- [ ] Reproduce the same inner join with `awk 'NR==FNR…'`

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `join` | GNU coreutils | GNU coreutils |
| `--header`, `-o auto` | Supported on RHEL 9 and 10 | Supported on 22.04 and 24.04 |
| Default locale affects sort order | `en_US.UTF-8` | `C.UTF-8` / `en_US.UTF-8` |
| Process substitution `<( )` | Bash | Bash (not dash `/bin/sh`) |
| Packages list | `rpm -qa` | `dpkg-query -W -f='${Package}\n'` |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **Unsorted or differently sorted input.** You get `join: input is not in sorted order` (exit 1) or, worse, missing matches when the check is off. `sort` and `join` must agree on **order, field, separator and locale**.
2. **Duplicate keys** in either file produce a **Cartesian product** (every combination), like a SQL many-to-many join.
3. **Key not in field 1** and you forgot `-1`/`-2`.
4. **Different separators**: `join` defaults to blanks (and merges runs), while `sort -t,` is for commas. Use `-t` consistently.
5. **Trailing whitespace or CR characters** in keys: nothing matches. Clean with `tr -d '\r'`, `sed 's/[[:space:]]*$//'`.
6. **Header lines** sort into the middle of the data. Strip them or use `--header`.
7. **`-e` without `-o`** does nothing.
8. **Output column order** is "key, file 1, file 2", which is not the original column order. Use `-o`.
9. **Case differences:** `-i` plus `sort -f`.
10. **Big joins:** `join` is fast and low-memory on sorted input, but sorting dominates. For repeated work, load the data into SQLite/DuckDB.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `join` between sorted dumps in old scripts | Still valid for simple keyed merges | Small and everywhere |
| Nested `grep` loops to look up each key | `join`, `awk` hash lookup, or `grep -Ff` | Linear, not quadratic |
| Joining CSV with `join` | `csvjoin`, `mlr`, `duckdb`, `sqlite3 -csv` | Quoting, types, headers |
| Joining logs with inventories by hand | CMDB/inventory tools (Ansible facts, `jq`), observability platforms | Structured, queryable |
| `join` on JSON | `jq` with `INDEX`/`JOIN` | Proper structure |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Not sorting** (or sorting on the wrong field).
> 2. **Different locales or options** for `sort` and `join`.
> 3. **Forgetting `-t`** for CSV/colon files.
> 4. **Expecting position-based merging** (that is `paste`).
> 5. **Ignoring duplicate keys.**
> 6. **Forgetting `-a1`** and losing unmatched lines silently.
> 7. **Not using `-o`** and getting a surprising column order.

---

## 10. Self-Check Questions

> [!question]- 1. What must be true about the inputs of `join`?
> Both must be sorted on the join field (with the same order rules and locale).

> [!question]- 2. Which field does `join` use by default, and what separator?
> The first field of each file, with blanks as the separator.

> [!question]- 3. How do you keep unmatched lines of the first file?
> `-a1` (and `-v1` for only those lines).

> [!question]- 4. How is `join` different from `paste`?
> `join` matches lines by a key; `paste` pairs lines by position.

> [!question]- 5. How do you join two colon-separated files on field 2 of the first and field 1 of the second?
> `join -t: -1 2 -2 1 f1 f2` (both sorted on those fields).

> [!question]- 6. What happens with duplicate keys?
> Every combination of matching lines is printed.

> [!question]- 7. What can replace `join` when the files are not sorted?
> `awk 'NR==FNR{a[$1]=$2;next} $1 in a{…}'`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Multi-key lookups, headers, and moving to a real query engine.

### A1. Join with headers
```bash
join --header -t, <(sort -t, -k1,1 f1.csv) <(sort -t, -k1,1 f2.csv)       # GNU: keeps the first line as header (inputs must still be sorted without it)
```
Safer: `{ head -n1 f1; join … <(tail -n +2 f1 | sort) <(tail -n +2 f2 | sort); }`.

### A2. Multiple key columns
Create a composite key first: `awk '{print $1"|"$2, $0}' f | sort -k1,1` then join on field 1.

### A3. `awk` full outer join
```bash
awk 'NR==FNR {a[$1]=$2; next} {print $1, $2, ($1 in a ? a[$1] : "NONE"); seen[$1]=1} END {for (k in a) if (!(k in seen)) print k, "NONE", a[k]}' B A
```

### A4. Real query engines for bigger jobs
```bash
sqlite3 :memory: -cmd '.mode csv' -cmd '.import f1.csv a' -cmd '.import f2.csv b' 'select * from a join b using(id);'
duckdb -c "select * from 'f1.csv' a join 'f2.csv' b using(id)"
mlr --csv join -j id -f f2.csv f1.csv
```

### A5. Check for sortedness first
`sort -c -t, -k1,1 file` returns 0 only if sorted on that key.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Inner join on field 1 | `join <(sort -k1,1 a) <(sort -k1,1 b)` |
| CSV | `join -t, …` |
| Other key columns | `join -1 2 -2 1 a b` |
| Left outer / full outer | `-a1` / `-a1 -a2` |
| Only unmatched of A | `-v1` |
| Choose columns | `-o 1.1,1.2,2.2` · `-o auto` |
| Fill blanks | `-e NONE` (with `-o`) |
| Ignore case | `-i` (+ `sort -f`) |
| Same locale everywhere | `LC_ALL=C sort … ; LC_ALL=C join …` |
| Unsorted alternative | `awk 'NR==FNR{a[$1]=$2;next} $1 in a{print $0,a[$1]}' b a` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[paste]], [[sort]], [[cut]], [[awk]], [[uniq]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Users and Groups]]
