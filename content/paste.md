---
title: "paste"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, paste, columns, merge, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# paste

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `paste` is the **opposite of `cut`**: it glues lines from several files (or streams) **side by side**, line N of file 1 + line N of file 2. In its other mode (`-s`) it takes **many lines and joins them into one**, which is how you turn a list into a comma-separated string, sum a column of numbers, or reflow a single column into rows. It is small, but it is the right tool for building columns from separate command outputs and for list-to-string conversions that scripts need all the time. When you need to match lines by a **key** rather than by position, use [[join]].

> [!abstract] What you will be able to do after this note
> - Merge files side by side (`paste a b`) with a chosen delimiter (`-d`)
> - Join all lines into one (`paste -s`): `paste -sd,`, and sum numbers with `paste -sd+ | bc`
> - Reshape a column into rows (`paste - - -`)
> - Combine the output of several commands with process substitution
> - Know the difference between `paste`, `join`, `cat` and `column`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing text and command output |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `paste`, `join`, `cut`, `sort` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`paste`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `paste` matches lines **by position**, not by content. If the files are in a different order or have different lengths, the pairs are wrong (the shorter file is padded with empty fields). Match by key with `join` (after `sort`).

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }
printf 'web01\nweb02\ndb01\n' > hosts.txt
printf '10.0.1.11\n10.0.1.12\n10.0.2.20\n' > ips.txt
printf '4\n8\n15\n16\n23\n42\n' > numbers.txt
```

---

## 1. Side by Side (default)

> [!model] Mental model: glue lines side by side, line 1 with line 1
> `paste` reads its inputs in parallel and joins the first line of each, then the second, and so on, with a tab (or `-d`) between them. With `-s` it turns the idea sideways: all lines of one input become a single line. It matches by **position only**; to match by a key, use `join`.

```bash
paste hosts.txt ips.txt                  # web01<TAB>10.0.1.11 ... one line per pair
paste -d' ' hosts.txt ips.txt            # a space as the delimiter instead of a tab
paste -d, hosts.txt ips.txt              # CSV style:  web01,10.0.1.11
paste hosts.txt ips.txt | column -t      # align as a table
paste -d: hosts.txt ips.txt hosts.txt    # three inputs
paste <(cut -d: -f1 /etc/passwd) <(cut -d: -f7 /etc/passwd) | head -3     # equivalent to cut -f1,7, built from two streams
```
- The default delimiter is a **TAB**.
- **Unequal lengths:** the shorter input is padded with empty strings (`web03<TAB>` with nothing after the tab).
- `-d LIST` takes a list of delimiter characters used **in turn**: `-d,;` with three files gives `a,b;c`. Escapes: `\t` `\n` `\\` `\0` (empty delimiter).
- Use `-` for stdin (see Section 3).

**Practice:**

- [ ] `paste hosts.txt ips.txt`; with `-d' '`, `-d,`; pipe through `column -t`
- [ ] Add a fourth line to `hosts.txt` only and observe the padding

---

## 2. Serial Mode: `-s` (Many Lines → One Line)

```bash
paste -s hosts.txt                       # web01<TAB>web02<TAB>db01     (each file becomes one line)
paste -sd, hosts.txt                     # web01,web02,db01             (a comma-separated list)
paste -sd' ' hosts.txt                   # web01 web02 db01
paste -sd+ numbers.txt | bc              # 4+8+15+16+23+42 → 108       (sum a column!)
paste -sd'\n' file                       # (no-op) -s with a newline delimiter
ps -u apache -o pid= | paste -sd' '      # a list of PIDs on one line (also: pgrep -d' ' -u apache)
```
**Typical use:** building an argument or a SQL/YAML list from lines.
```bash
ids=$(cut -d: -f3 /etc/passwd | head -3 | paste -sd,)       # 0,1,2
echo "SELECT * FROM t WHERE id IN ($ids);"
sudo kill $(pgrep -f myjob | paste -sd' ')                   # (pgrep -f myjob already gives one per line)
```

**Practice:**

- [ ] `paste -s hosts.txt`, `paste -sd, hosts.txt`
- [ ] Sum `numbers.txt` with `paste -sd+ | bc` and with `awk`
- [ ] Build the list of the first five UIDs from `/etc/passwd` as `0,1,2,3,4` using `cut | head | paste -sd,`

---

## 3. Reshaping with `-`: Rows from a Column

Each `-` takes one line from stdin **in turn**, so N dashes make N columns:
```bash
seq 1 6 | paste - - -                   # 1 2 3 / 4 5 6   (3 per row)
seq 1 6 | paste -d, - -                 # 1,2 / 3,4 / 5,6
printf '%s\n' a b c d | paste - -       # a<TAB>b / c<TAB>d
cat hosts.txt ips.txt | paste - - -     # NOT pairing: it just wraps 6 lines into rows of 3
```
Pairing "name line, value line" output into rows (for example `ip -o`-less outputs, or `systemctl show` multi-line outputs): `command | paste - -`.

**Practice:**

- [ ] `seq 1 9 | paste - - -`; and with `-d,`

---

## 4. Combining Command Output (Process Substitution)

```bash
paste <(lsblk -ndo NAME) <(lsblk -ndo SIZE) <(lsblk -ndo TYPE)        # a custom table from three runs
paste -d' ' <(cut -d' ' -f1 access.log) <(cut -d' ' -f9 access.log) | sort | uniq -c | sort -rn     # IP and status pairs → count
paste <(seq 3) <(printf '%s\n' a b c)                                   # 1 a / 2 b / 3 c
```
All the inputs must produce lines **in the same order and count**, since `paste` doesn't look at content. For deliberate key matching, use `join` ([[join]]).

**Practice:**

- [ ] Merge three `lsblk -ndo` outputs with process substitution
- [ ] Turn a multi-line `command` output into pairs with `paste - -`

---

## 5. `paste` vs. Related Tools

| Need | Tool |
| :--- | :--- |
| Put files **side by side** by position | **`paste`** |
| Match lines by a **common key** (like a database join) | `join` (needs sorted input) |
| **Append** one file after another | `cat` |
| Select columns **from** a file | `cut` |
| Align columns into a pretty table | `column -t` |
| Join lines with a separator | `paste -sd,` · `tr '\n' ','` (leaves a trailing comma) |
| Join with logic or reorder | `awk` |
| Interleave lines of two files | `paste -d'\n' a b` |

---

> [!lab] Lab `paste-csv`: Glue columns into a CSV
> `/srv/text` has three one-column files: `hosts.col`, `ips.col`, `roles.col`. Write `/root/answers/inventory.csv` with `host,ip,role` per line, and `/root/answers/hostline.txt` with all host names on one line separated by spaces.
>
> ```bash
> lab setup paste-csv
> lab shell
> lab check paste-csv
> ```
>
> - [ ] Lab `paste-csv` passed

**Practice:**

- [ ] Demonstrate a mismatch by sorting only one input, then fix it using `join` ([[join]])
- [ ] Interleave two files with `paste -d'\n' a b`

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `paste` | GNU coreutils | GNU coreutils (BusyBox `paste` has fewer options) |
| `column` | `util-linux` (installed) | `bsdextrautils` (22.04+; earlier `bsdmainutils`); installed on most images |
| `bc` | `dnf install bc` (often absent on minimal images) | `apt install bc` (often absent) |
| Process substitution `<( )` | Bash | Bash only: **not in dash** (`#!/bin/sh` scripts fail) |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **Wrong pairing** when the inputs aren't in the same order or length. `paste` never warns. Sort both by key, or use `join`.
2. **Trailing delimiter/empty fields** when one file is shorter, which breaks later parsing.
3. **Tabs everywhere:** the default delimiter is a TAB; downstream `cut -d' '` or `awk` default splitting behaves differently. Choose `-d` deliberately.
4. **`paste -sd, file` on a file with no trailing newline** works, but **CRLF** files leave `\r` in the output (`tr -d '\r'` first).
5. **`-d` with multiple characters cycles**, rather than using the whole string as one delimiter. For a multi-char delimiter use `awk` or `sed`.
6. **`bc` not installed** when summing: `awk '{s+=$1} END{print s}'` is always available.
7. **Reading from `-` multiple times** consumes stdin in turn, which is what you want for reshaping, but a surprise otherwise.
8. **Dash `/bin/sh` scripts** with `<(...)` fail on Ubuntu.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tr '\n' ',' \| sed 's/,$//'` | `paste -sd,` | No trailing comma |
| Loops that build a string line by line | `paste -sd' '` or `mapfile` + `IFS=, ; echo "${arr[*]}"` | Faster and shorter |
| `echo "$a+$b+…" \| bc` loops | `paste -sd+ \| bc` or `awk '{s+=$1} END{print s}'` | One pass |
| `paste` to merge records by key | `join`, `awk 'NR==FNR{…}'`, or a database/`csvkit` | Position-based merging is fragile |
| Hand-formatting columns with `printf` | `column -t`, `awk 'printf'` | Alignment for free |
| `paste` in monitoring scripts | Prometheus/exporters, `jq` over JSON output | Structured data |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Assuming `paste` matches by content.**
> 2. **Forgetting `-d`** and getting tab-separated output where a comma was expected.
> 3. **Using `paste -s` and `-d` the wrong way round** (`-sd,` is right; `-ds,` makes `s,` the delimiter list).
> 4. **Dashes count:** `paste - -` takes **two** lines per row, not one.
> 5. **Using `tr '\n' ','`** for lists and leaving a trailing comma.
> 6. **Pasting files with different line counts** without noticing the padding.

---

## 10. Self-Check Questions

> [!question]- 1. What does `paste a b` do?
> Joins line 1 of `a` with line 1 of `b` (tab-separated), line 2 with line 2, and so on.

> [!question]- 2. How do you turn a list of lines into one comma-separated line?
> `paste -sd, file`.

> [!question]- 3. How do you sum a column of numbers with `paste`?
> `paste -sd+ file | bc`.

> [!question]- 4. What does `seq 1 6 | paste - - -` print?
> Two rows: `1 2 3` and `4 5 6` (tab-separated).

> [!question]- 5. How is `paste` different from `join`?
> `paste` combines by line **position**; `join` combines by a common **key** field (on sorted input).

> [!question]- 6. What is the default delimiter?
> A tab.

> [!question]- 7. What happens when one file is shorter?
> It is padded with empty fields.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Interleaving, matrix transposition, and multi-character delimiters.

### A1. Interleave and de-interleave
```bash
paste -d'\n' a.txt b.txt                  # a1 b1 a2 b2 ...  (alternate lines)
paste - - < file | cut -f1                # odd lines of a file
paste - - < file | cut -f2                # even lines
```

### A2. Transpose rows and columns
```bash
awk '{for(i=1;i<=NF;i++) a[i,NR]=$i} END{for(i=1;i<=NF;i++){row=a[i,1]; for(j=2;j<=NR;j++) row=row" "a[i,j]; print row}}' matrix.txt
```
(For anything bigger, use `datamash transpose` or a script.)

### A3. A multi-character delimiter
```bash
paste -d'\0' a b | sed 's/\t/ :: /'       # or build the line with awk: awk '{printf "%s :: %s\n", $1, $2}'
```

### A4. Combine with `join` and `column`
```bash
join -t, <(sort -t, -k1,1 a.csv) <(sort -t, -k1,1 b.csv) | column -s, -t       # keyed merge, pretty output
```

### A5. Build repeated arguments
```bash
printf -- '-p %s ' 80 443 8080                      # -p 80 -p 443 -p 8080
seq 1 5 | paste -sd' ' | xargs -n5 echo "values:"
```

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Side by side (tab) | `paste a b` |
| Choose delimiter | `paste -d, a b` · `-d' '` · `-d:` |
| All lines → one | `paste -s file` · `paste -sd, file` |
| Sum a column | `paste -sd+ file \| bc` |
| Rows of N | `… \| paste - - -` |
| Pair alternate lines | `… \| paste - -` |
| Interleave files | `paste -d'\n' a b` |
| Merge command outputs | `paste <(cmd1) <(cmd2)` |
| Pretty table | `… \| column -t` |
| Keyed merge | `join` ([[join]]) |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[join]], [[cut]], [[sort]], [[awk]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Redirects]]
