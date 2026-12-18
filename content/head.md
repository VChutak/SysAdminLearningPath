---
title: "head"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, head, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# head

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `head` prints the **first part** of its input: the first 10 lines by default. Sysadmins use it to peek at a big file without opening it, to keep the **top N** of a sorted list ("the 5 busiest IPs"), to show only the header and first results of a command, and to grab the first line or the first few bytes of something. It is the companion of [[tail]] (the end of the file). Like every tool in this section it reads files **or stdin**, so it works at the end of any pipeline.

> [!abstract] What you will be able to do after this note
> - Show the first N lines or bytes of one or many files (`-n`, `-c`, `-q`, `-v`)
> - Use GNU's **"all but the last N"** form (`head -n -3`)
> - Build **top-N** reports with `sort | uniq -c | sort -rn | head`
> - Extract a **line range** with `head | tail`, and know when `sed -n` is better
> - Understand why `head` makes upstream commands die with **SIGPIPE (141)**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Analyzing text and files; top-N output in tasks |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text viewing/filtering: `head`, `tail`, `cat`, `less` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`head`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Know `head -n 5 file`, the short form `head -5 file`, and `head -c 20`. Also know that **`head -n -3` (everything except the last 3 lines) is a GNU extension**: it works on RHEL and Ubuntu but not on macOS/BSD.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
seq 1 20 > numbers.txt
```

---

## 1. Basic Use

> [!model] Mental model: read from the top and stop early
> `head` reads only as much as it needs and then exits. In a pipeline, that means the command feeding it may still be writing: when `head` closes the pipe, the writer gets **SIGPIPE** and stops (exit status 141). That is normal, and it is why `head` on a huge stream returns instantly.

```bash
head access.log                     # first 10 lines (the whole 8-line file here)
head -n 3 access.log                # first 3 lines     (short form: head -3 access.log)
head -c 20 access.log               # first 20 BYTES    (-c K/M/G suffixes: head -c 1K)
head -n -2 numbers.txt              # ALL BUT the last 2 lines   (GNU only)
head -c -10 file                    # all but the last 10 bytes  (GNU only)
head -n 2 a.txt b.txt               # several files: each gets a "==> a.txt <==" header
head -q -n 2 a.txt b.txt            # -q = quiet: no headers
head -v -n 2 a.txt                  # -v = always print the header
echo "a b c" | head -c 3            # works on stdin
head -n 1 /etc/os-release           # one line
head -z …                           # NUL-separated "lines" instead of newline (with find -print0)
```
| Option | Meaning |
| :--- | :--- |
| `-n N` (`-N`) | First **N lines** (default 10) |
| `-n -N` | All lines **except the last N** (GNU) |
| `-c N` | First N **bytes** (suffixes `K`=1024, `KB`=1000, `M`, `G`) |
| `-q` / `-v` | Never / always print file-name headers |
| `-z` | Records end with NUL instead of newline |

**Practice:**

- [ ] `head access.log`, `head -n 3`, `head -3`, `head -c 30`
- [ ] `head -n -2 numbers.txt` and compare with `head -n 18 numbers.txt`
- [ ] `head -n 2 access.log numbers.txt` with and without `-q`

---

## 2. Patterns You Will Use

### Top-N reports
```bash
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn | head -n 3      # the 3 busiest clients
du -ah /var/log 2>/dev/null | sort -rh | head -n 10                  # the 10 biggest files/directories under /var/log
ps aux --sort=-%mem | head -n 6                                       # header + the top 5 memory users
ps -eo pid,comm,%cpu --sort=-%cpu | head -n 6
ls -lt /var/log | head -n 5                                           # the 5 most recently modified
```
`head` here **limits the output**, and also stops the upstream commands early (Section 4).

### Peek, extract, and number
```bash
head -n 1 /etc/passwd                                 # first line
head -n 5 access.log | tail -n 1                      # line 5 only
head -n 7 access.log | tail -n 3                      # lines 5–7
sed -n '5,7p' access.log                              # same, in one process (sed can also quit early: sed -n '5,7p;7q')
awk 'NR>=5 && NR<=7' access.log                       # same with awk
head -c 16 /dev/urandom | base64                      # 16 random bytes as a token (a small password generator)
head -n 1 file.csv                                    # the header row of a CSV
head -c 4 file | xxd                                  # "magic bytes": identify a file type (PK\x03\x04 = zip, \x7fELF = binary)
```

### Inspect a command's output without flooding the screen
```bash
journalctl -b | head -n 20                            # start of this boot's log
rpm -qa | sort | head                                 # first installed packages
dmesg | head -n 30                                    # earliest kernel messages in the ring buffer
```

---

> [!lab] Lab `head-tail-range`: Cut a range of lines out of a log
> `/root/practice-range.txt` names a range of 25 lines of `/srv/text/events.log`. Write exactly those lines to `/root/answers/window.txt`, using `head` and `tail` (then try it with `sed -n`).
>
> ```bash
> lab setup head-tail-range
> lab shell
> lab check head-tail-range
> ```
>
> - [ ] Lab `head-tail-range` passed

**Practice:**

- [ ] Produce the top-3 clients and the top-5 largest items in `/var/log`
- [ ] Show lines 5–7 of `access.log` with `head | tail`, with `sed`, and with `awk`
- [ ] Generate a random 24-character token with `head -c … /dev/urandom | base64`
- [ ] Identify a file type from its first bytes: `head -c 4 /bin/ls | xxd`
- [ ] Look at the first 20 lines of this boot's journal and the oldest `dmesg` messages

## 3. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `head` | GNU coreutils (`-n -N` supported) | GNU coreutils (`-n -N` supported) |
| BusyBox `head` (Alpine, rescue shells) | `-n N`, `-c N`; may lack `-n -N` | same |
| Top memory users | `ps aux --sort=-%mem \| head` | same |
| Newest log entries | `tail`, `journalctl -n` ([[tail]]) | same |
| Config headers to peek | `head /etc/os-release /etc/redhat-release` | `head /etc/os-release /etc/lsb-release` |

---

## 4. What You Will Stumble Upon at Work (Real-World Traps)

1. **SIGPIPE and exit status 141.** When `head` has enough, it exits; the command before it gets SIGPIPE and dies. Harmless, but under `set -o pipefail` + `set -e`, `big_cmd | head -n 1` makes your script fail with status 141. Handle it with `|| true`, or read the first line another way (`read -r first < <(cmd)`).
2. **Old option `-NUM` vs `-n NUM`:** `head -5` works on GNU but isn't portable; use `-n 5` in scripts.
3. **`head -n -N` on non-GNU systems** (macOS, BusyBox) fails with "illegal line count". In rescue shells use `sed '$d'` for "all but last".
4. **Headers appear with multiple files**, which breaks scripts that parse the output. Add `-q`.
5. **Binary or huge single-line files:** `head -n 1` can print a gigabyte if the first "line" is huge. Use `head -c`.
6. **`head` reads ahead a block** on files, so when it shares a file descriptor (`{ head -n1; cat; } < file`) the remaining data may be partially consumed. Use `read` or `sed` for reliable line-by-line splitting.
7. **Sorting before `head` in huge data** is slow; `sort` has to read everything. Filter first, or use `sort -u | head` carefully; for top-N of numbers, `sort -rn | head` is fine on logs of moderate size, and an `awk` one-pass counter scales better ([[awk]]).
8. **Using `head` to limit a never-ending command**: `tail -f log | head -n 5` waits for 5 lines, then ends: useful in tests.

---

## 5. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cat file \| head -5` | `head -n 5 file` | No extra process |
| `head -5` | `head -n 5` | Portable, explicit |
| `ps aux \| sort -rnk 4 \| head` | `ps aux --sort=-%mem \| head` | Sort inside `ps` |
| `head -n 20 f \| tail -n 1` | `sed -n '20p' f` or `sed -n '20{p;q}' f` | One process; `q` stops early |
| Paging with `\| head` to avoid scrolling | `\| less`, or `journalctl -n`, `--no-pager` | Interactive viewing |
| Peeking into archives by extracting | `tar -tzf a.tgz \| head`, `zcat f.gz \| head` | No extraction needed |

---

## 6. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Using `head` before `sort`** when you want the top values (`head | sort` gives the sort of the first lines, not the top ones).
> 2. **Forgetting the header line** when taking `head -n 5` of `ps` output (it counts as one line).
> 3. **Treating `-c` as characters** (it's bytes).
> 4. **Expecting `head -n -N` to work on every system.**
> 5. **Parsing multi-file output without `-q`.**
> 6. **Panicking about exit status 141.**

---

## 7. Self-Check Questions

> [!question]- 1. How many lines does `head` print by default?
> 10.

> [!question]- 2. How do you print all lines except the last 3?
> `head -n -3 file` (GNU).

> [!question]- 3. What is the difference between `head -n 5` and `head -c 5`?
> Five lines versus five bytes.

> [!question]- 4. Why does the command before `head` in a pipeline sometimes exit with 141?
> `head` closed the pipe after getting enough data, so the writer received SIGPIPE (128+13).

> [!question]- 5. How do you show lines 10–15 of a file?
> `sed -n '10,15p' file`, or `head -n 15 file | tail -n 6`.

> [!question]- 6. How do you list the five biggest items in a directory?
> `du -ah dir | sort -rh | head -n 5`.

> [!question]- 7. How do you suppress the `==> file <==` headers with several files?
> `head -q`.

---

## 8. Advanced (Read After You're Comfortable With Sections 1–8)

> [!info] This section is optional for now
> Safe first-line reads, binary peeking, and streaming limits.

### A1. Read the first line without SIGPIPE problems
```bash
IFS= read -r first < <(some_cmd)        # no pipeline; process substitution closes cleanly
first=$(some_cmd | head -n 1) || true   # tolerate 141 under pipefail
```

### A2. Peek into compressed and remote data
```bash
zcat big.log.gz | head -n 5
tar -tzf backup.tgz | head
ssh host 'head -n 5 /var/log/app.log'
curl -r 0-1023 -s https://example.com/big.iso | xxd | head      # first KB via an HTTP range request
```

### A3. Sample data
```bash
shuf -n 5 access.log                 # 5 RANDOM lines: better than head for a representative sample
awk 'NR % 100 == 1' big.log          # every 100th line
```

### A4. Limit and time-box
`timeout 5 tail -f log | head -n 20` ends after 20 lines or 5 seconds, whichever comes first.

### A5. Header-aware output
Keep a header and sort the rest: `{ head -n 1 data.csv; tail -n +2 data.csv | sort; } > sorted.csv` (see [[tail]], [[sort]]).

**Practice:**

- [ ] `yes | head -n 1; echo "${PIPESTATUS[@]}"` (141) and see the effect with `set -o pipefail`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| First 10 lines | `head file` |
| First N lines | `head -n N file` · `head -N file` |
| All but last N | `head -n -N file` (GNU) |
| First N bytes | `head -c N file` |
| No headers (many files) | `head -q -n N f1 f2` |
| Top-N most common | `… \| sort \| uniq -c \| sort -rn \| head -n N` |
| Biggest files | `du -ah d \| sort -rh \| head` |
| One line | `head -n 1 file` · line K: `sed -n 'Kp' file` |
| Random token | `head -c 16 /dev/urandom \| base64` |
| Magic bytes | `head -c 4 f \| xxd` |
| Random sample | `shuf -n 5 file` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[tail]], [[sort]], [[uniq]], [[wc]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Logs Location]]
