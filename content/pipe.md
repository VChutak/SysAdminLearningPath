---
title: "pipe"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, pipe, pipeline, fifo, sigpipe, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# pipe

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> The pipe `|` connects the **stdout of one command to the stdin of the next**. It is the heart of the Unix approach: instead of one giant program, you chain small tools (`grep`, `sort`, `uniq`, `awk`, `head`…) and each does one thing well. Most sysadmin questions ("which IP hit us most?", "how many failed logins?", "which process uses most memory?") are answered with a **one-line pipeline**. This note covers how pipes really work (concurrent processes, a small kernel buffer, **SIGPIPE**, and exit statuses), the patterns you will write every week, and the traps (pipeline failures that go unnoticed, variables lost in the last stage, `sudo` and pipes).

> [!abstract] What you will be able to do after this note
> - Build pipelines of 3–6 commands to answer questions about logs, processes, and files
> - Explain that **all stages run at the same time** and what a pipe buffer is
> - Know which stages **stream** and which **wait for all input** (`sort`, `tac`)
> - Understand **SIGPIPE / exit 141**, and the pipeline **exit status** (`pipefail`, `PIPESTATUS`)
> - Use `xargs` to turn a stream into arguments, `tee` to branch, `mkfifo` for named pipes
> - Avoid the classics: stderr not piped, `sudo` with pipes, variables lost, useless `cat`/`grep | grep -v grep`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Use input-output redirection (`\|`, `>`, `2>`…); use grep and regular expressions to analyze text: nearly every task chains commands |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Pipes, `xargs`, `tee`, filters in one-liners and scripts |
> | **LPIC-1 (v5.0)** | **103.4** Use streams, pipes and redirects. Topics: Pipe the output of one command to another; `tee`; `xargs` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Build a pipeline **one stage at a time**: run the first command, look at the output, add `| second`, look again. When a long pipeline gives a wrong answer, you find the failing stage by cutting it short. Typical tasks: "list the 5 most frequent X", "count the lines that contain Y", "show users with UID ≥ 1000, sorted".

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }
# access.log comes from [[stdout - stdin - stderr]] Section 0. Quick pipeline to confirm it works:
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn
```
```text
      3 203.0.113.5
      3 198.51.100.7
      2 192.0.2.44
```

---

## 1. How a Pipe Works

> [!model] Mental model: an assembly line where every station works at once
> All commands in a pipeline start at the same time. The kernel connects one command's stdout to the next one's stdin through a small buffer: a fast writer waits when the buffer is full, a reader waits when it is empty. Most stations stream line by line, but some (`sort`, `tac`) must read everything before writing anything, and only stdout travels down the pipe: stderr still goes to the terminal.

```flow
dir: right
title: journalctl -u nginx | grep error | wc -l
journalctl | writes to stdout
-> pipe buffer
grep error | streams matches
-> pipe buffer
wc -l | waits for the end, prints a count
```

```bash
who | wc -l                      # stdout of 'who' becomes stdin of 'wc': counts logged-in sessions
```
```text
 who ──stdout──► [ kernel pipe buffer ≈ 64 KiB ] ──stdin──► wc ──stdout──► terminal
```
- The shell starts **both programs at the same time** and joins them with a kernel buffer. It is not "finish `who`, then start `wc`".
- A fast writer **blocks** when the buffer is full, and a reader blocks when it is empty. So you can pipe a 50 GB log through `grep` without storing 50 GB in memory.
- Data moves as a **stream of bytes**; `|` doesn't know about lines. (Line-oriented tools like `grep`/`sort` create the lines.)
- **Only stdout is piped.** stderr still goes to the terminal unless you add `2>&1` or use `|&` ([[stdout / stdin / stderr]]).
- **Each stage is a separate process** (a subshell for shell builtins/functions). Variables set in a stage are lost afterwards ([[Variables]] Section 7).

### Streaming vs. blocking stages
| Streams (output begins immediately) | Must read **all input** first |
| :--- | :--- |
| `grep`, `cut`, `tr`, `sed`, `awk` (without `END`), `head`, `tail -f`, `paste` | **`sort`**, `tac`, `uniq -c` at the end, `awk` that prints in `END`, `wc` (final number), `tee`'s consumers |
`tail -f log | sort` never prints (sort waits for EOF). Put `sort` **after** filters that reduce the data (`grep` first), to keep it fast.

---

## 2. Pipeline Patterns You Will Use Every Week

### Top-N: count, sort, limit
```bash
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn | head -n 3      # busiest clients
awk '{print $9}' access.log | sort | uniq -c | sort -rn               # HTTP status distribution
awk '{print $7}' access.log | sort | uniq -c | sort -k1,1nr | head    # most requested paths
```
**The shape `sort | uniq -c | sort -rn | head`** answers "what are the most common X?" `uniq` only collapses *adjacent* duplicates, so the first `sort` is required ([[uniq]]).

### Filter, then pick fields
```bash
grep -E '" (4|5)[0-9]{2} ' access.log | awk '{print $1, $7, $9}'     # error requests: IP, path, status
ps aux --sort=-%mem | head -n 6                                        # top memory users (header + 5)
ss -tn state established | awk 'NR>1 {print $4}' | cut -d: -f1 | sort | uniq -c | sort -rn | head
journalctl -u sshd --since today | grep 'Failed password' | awk '{print $(NF-3)}' | sort | uniq -c | sort -rn | head
```

### Count and compare
```bash
grep -c ' 404 ' access.log                      # better than: grep ' 404 ' access.log | wc -l
sort -u users.txt | wc -l                       # distinct lines
comm -12 <(sort a.txt) <(sort b.txt)            # lines in both (process substitution: [[stdout - stdin - stderr]] A4)
```

### Make arguments from a stream: `xargs`
```bash
find /var/log -name '*.log' -mtime +30 -print0 | xargs -0 gzip -v      # compress old logs; -print0/-0 handle spaces in names
cut -d: -f1 /etc/passwd | xargs -n1 id -gn                              # run a command once per input item (-n1)
printf '%s\n' web01 web02 db01 | xargs -P 3 -I{} ssh -n {} uptime        # 3 hosts at a time, {} = the item
echo "a b c" | xargs -n1                                                 # one item per line
```
`xargs` splits on whitespace by default, so **always use `-print0 … | xargs -0`** with `find` when names may contain spaces. `-r` (GNU, `--no-run-if-empty`) avoids running the command with no input. Alternatives: `find … -exec cmd {} +`.

### Branch the stream: `tee`
```bash
cmd | tee full.log | grep ERROR > errors.log          # keep everything AND filter ([[tee]])
```

### Remote and archive pipelines
```bash
tar -czf - /srv/app | ssh backup 'cat > /backups/app.tgz'            # stream an archive over SSH, no temp file
ssh web01 'sudo journalctl -u nginx -n 200' | grep -c 502            # run remotely, analyse locally
dd if=/dev/sda bs=4M status=progress | gzip > disk.img.gz            # image a disk (careful!)
```

**Practice:**

- [ ] `cut -d' ' -f1 access.log | sort | uniq -c | sort -rn | head -3`; then run it without the first `sort` and explain the difference
- [ ] Run the status-code distribution and the top-paths pipelines from Section 2
- [ ] `ps aux --sort=-%mem | head -n 6`; `ps -eo pid,comm,%cpu --sort=-%cpu | head -n 6`
- [ ] Stream a directory over SSH with `tar -czf - dir | ssh host 'cat > dir.tgz'` (or to localhost)

---

## 3. Exit Status of a Pipeline, and SIGPIPE

A pipeline's exit status is that of the **last command only**. Failures earlier in the chain are invisible:
```bash
false | true;  echo $?                  # 0   (the failure of 'false' is lost)
set -o pipefail; false | true; echo $?  # 1   (pipefail: the pipeline fails if ANY stage fails)
false | true | true; echo "${PIPESTATUS[@]}"      # 1 0 0   (Bash: the status of every stage, read right after the pipeline)
```
Use `set -o pipefail` (and `PIPESTATUS`) in scripts, for example when a backup is `mysqldump … | gzip > file`: without it a failed dump still "succeeds" ([[Debugging]] Section 3).

### SIGPIPE: why `yes | head -1` ends with 141
When the **reader exits early** (`head` has what it needs), the next write by the writer fails and the kernel sends it **SIGPIPE**. The writer dies with status **128 + 13 = 141**:
```bash
yes | head -n 1; echo "${PIPESTATUS[@]}"       # y   then   141 0
```
This is normal and efficient (it stops `yes` from running forever), but under `pipefail` + `set -e` a harmless `… | head -n 1` can make a script fail with 141. Handle with `|| true` where you expect early exit, or avoid `head` after a command that writes a lot.

**Practice:**

- [ ] Build the same pipeline step by step, running it after each added `|`
- [ ] Show `false | true; echo $?`, then with `set -o pipefail`, then `${PIPESTATUS[@]}`
- [ ] `yes | head -n 1; echo "${PIPESTATUS[@]}"` and explain 141
- [ ] Capture only the errors of a command in a pipeline using `2>&1 >/dev/null | …`

---

## 4. Named Pipes (FIFOs)
A **named pipe** is a pipe that has a file name, so unrelated processes can use it.
```bash
mkfifo /tmp/mypipe
cat /tmp/mypipe &                    # the reader blocks until someone writes
echo "hello" > /tmp/mypipe           # the writer; the reader prints: hello
rm /tmp/mypipe
```
Used by some logging daemons and for connecting programs that insist on a file name. `ls -l` shows type `p`. Opening a FIFO blocks until the other side opens it.

---

> [!lab] Lab `pipe-pipefail`: A pipeline that does not hide failures
> Write `/root/practice/report.sh`: it prints the number of lines of the file given as `$1` with `cat "$1" | wc -l`, and exits non-zero when the file does not exist. Without `set -o pipefail`, the pipeline's status is `wc`'s, and the error is hidden.
>
> ```bash
> lab shell
> lab check pipe-pipefail
> ```
>
> - [ ] Lab `pipe-pipefail` passed

**Practice:**

- [ ] Make and use a named pipe between two terminals

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `\|&`, `PIPESTATUS`, `pipefail`, `<()` | bash: yes | bash: yes. `/bin/sh` is **dash**: no `\|&`, no `PIPESTATUS`, `pipefail` only in newer dash |
| `xargs`, `find -print0`, `tee`, `sort` | GNU coreutils/findutils | GNU coreutils/findutils |
| `awk` in pipelines | **gawk** | **mawk** by default (see [[awk]]) |
| `parallel` | EPEL | `apt install parallel` |
| Pager when output is long | `less` | `less` |
| `journalctl \| grep` | persistent journal may need enabling | usually persistent |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **A failure hidden inside the pipeline.** `mysqldump db | gzip > db.gz; echo $?` is 0 even if `mysqldump` failed. Use `pipefail`/`PIPESTATUS` and check the result file.
2. **stderr is not piped.** `cmd | grep error` misses errors written to stderr. Use `cmd 2>&1 | grep error`.
3. **`sudo` and pipes:** only the first command gets root in `sudo cmd1 | cmd2`. For a root-owned destination use `cmd | sudo tee file`. `sudo cat file | grep` is fine if only reading needs privileges.
4. **Variables vanish:** `cmd | while read x; do total=$((total+x)); done` runs the loop in a subshell; `total` is lost. Use `done < <(cmd)` ([[Loops]]).
5. **`ps aux | grep foo | grep -v grep`** is fragile. Use `pgrep -a foo` or `pgrep -f`, or the `[f]oo` trick: `ps aux | grep '[f]oo'`.
6. **Useless use of `cat`:** `cat file | grep x` works but spawns an extra process. Prefer `grep x file`. (`cat` is fine when concatenating several files or reading a stream you assembled.)
7. **Buffering** makes live pipelines look stuck ([[stdout / stdin / stderr]] Section 5): `--line-buffered`, `stdbuf -oL`.
8. **`sort` before `uniq` is not optional**, and `sort` order depends on the **locale**: `LC_ALL=C sort` is bytewise and much faster; the default locale may sort case-insensitively or ignore punctuation ([[sort]]).
9. **Big pipelines in a loop** (one `grep`/`awk` per line) are slow. Let one `awk` do the job.
10. **`head` early-exit** produces SIGPIPE (141) and breaks `set -e -o pipefail` scripts.
11. **Spaces in file names** break `ls | xargs …`. Use `find -print0 | xargs -0`.
12. **A pipeline that never ends**: the first command is `tail -f` or `yes` or a `watch`: Ctrl+C, or add `head`/`timeout`.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cat f \| grep x \| wc -l` | `grep -c x f` | One process, same result |
| `ps aux \| grep x \| grep -v grep \| awk '{print $2}'` | `pgrep x` | Built for it |
| `ls \| xargs rm` | `find … -print0 \| xargs -0 rm`, or `find … -delete` | Safe with odd file names |
| `cmd1 \| cmd2` with no `pipefail` in a script | `set -o pipefail` or check `PIPESTATUS` | Don't hide failures |
| Long one-liners nobody can read | Several lines with `\|` at the end of each, comments, or a script | Maintainability |
| Text-parsing JSON/YAML with `grep`/`awk` | **`jq`**, `yq`, `--output json` options | Structure-aware |
| Parsing `ls -l`, `ps`, `df` for scripts | `stat -c`, `ps -o … --no-headers`, `df --output=`, `findmnt -n -o`, `/proc` | Stable output |

**Practice:**

- [ ] Use `find … -print0 | xargs -0` on a directory containing a file with a space in its name; then break it by removing `-print0`/`-0`

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `sort` before `uniq`.**
> 2. **Expecting stderr to go through the pipe.**
> 3. **Piping into `cd`, `export`, or `read` and expecting the parent shell to change.**
> 4. **`sudo cmd1 | cmd2`, `sudo cmd > file`** when the later part needs root.
> 5. **Trusting `$?` after a pipeline.**
> 6. **`grep pattern | grep -v grep`** instead of `pgrep`.
> 7. **Building a 10-stage pipeline in one go** and not knowing which stage is wrong.
> 8. **Using `ls` output as data.**
> 9. **Parsing human-formatted tool output that changes between versions or locales** (set `LC_ALL=C`).
> 10. **Not quoting patterns** (`grep *.log` is expanded by the shell before grep sees it).

**Practice:**

- [ ] Reproduce the lost-variable bug in a `while read` fed by a pipe and fix it with `< <(…)`

---

## 9. Self-Check Questions

> [!question]- 1. What does `|` connect?
> The stdout of the left command to the stdin of the right command (not stderr).

> [!question]- 2. Do the commands in a pipeline run one after another?
> No, concurrently, connected by a kernel buffer; a full buffer blocks the writer, an empty one blocks the reader.

> [!question]- 3. Why do you need `sort` before `uniq -c`?
> `uniq` only merges **adjacent** identical lines.

> [!question]- 4. What is the exit status of `false | true`? How do you detect the failure?
> 0 (the last command's). Use `set -o pipefail` or `${PIPESTATUS[@]}`.

> [!question]- 5. What happens to `yes` in `yes | head -1`, and what is its status?
> It gets SIGPIPE when `head` exits and terminates with status 141 (128+13).

> [!question]- 6. How do you pipe error messages as well?
> `cmd 2>&1 | next` or `cmd |& next` (Bash).

> [!question]- 7. How do you run a command per input line safely for file names with spaces?
> `find … -print0 | xargs -0 cmd`.

> [!question]- 8. Why is a variable empty after `cmd | while read x; do v=$x; done`?
> The loop ran in a subshell. Use process substitution (`done < <(cmd)`) or `shopt -s lastpipe`.

> [!question]- 9. How do you write to a root-owned file at the end of a pipeline?
> `cmd | sudo tee /path/file >/dev/null`.

> [!question]- 10. Name two stages that must read all input before producing output.
> `sort` and `tac` (also `awk` that prints in `END`).

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Parallelism, pipe sizes, `pv`, and structured data.

### A1. Parallel pipelines
```bash
find . -name '*.png' -print0 | xargs -0 -P "$(nproc)" -n 20 optipng       # one worker per core
parallel -j 8 --halt now,fail=1 gzip ::: *.log                           # GNU parallel: retries, joblog, ordering
```

### A2. Measure and throttle a stream with `pv`
```bash
pv bigfile.iso | sha256sum                                  # progress bar (package: pv)
tar -cf - /srv | pv -L 20m | ssh backup 'cat > srv.tar'     # limit to 20 MB/s so you don't saturate the link
```

### A3. Pipe size and `PIPE_BUF`
The default pipe buffer is **64 KiB** (`/proc/sys/fs/pipe-max-size` is the upper limit, 1 MiB by default). Writes up to `PIPE_BUF` (4096 bytes on Linux) are **atomic**, so concurrent writers to one pipe don't interleave within a line shorter than that.

### A4. Structured data pipelines
```bash
curl -s https://api.example.com/hosts | jq -r '.[] | select(.status=="down") | .name' | sort
kubectl get pods -o json | jq -r '.items[] | [.metadata.name, .status.phase] | @tsv' | column -t
```
Prefer JSON output and `jq` over `awk` column positions when the tool offers it.

### A5. Branching to several consumers
```bash
cmd | tee >(grep ERROR > err.log) >(wc -l > count.txt) > full.log         # one stream, three outputs
```

### A6. Replace pipelines that grow too long
When a pipeline has many `awk`/`sed`/`cut` stages, one `awk` program (or a small Python script) is clearer and faster ([[awk]]).

---

## Quick Cheat Sheet

| Goal | Pipeline |
| :--- | :--- |
| Top N most common | `… \| sort \| uniq -c \| sort -rn \| head -n N` |
| Count lines | `… \| wc -l` · `grep -c pat file` |
| Distinct count | `… \| sort -u \| wc -l` |
| Filter then fields | `grep pat f \| awk '{print $1,$7}'` |
| Run per item | `… \| xargs -n1 cmd` · `find … -print0 \| xargs -0 cmd` |
| Branch | `… \| tee file \| next` |
| Both streams | `cmd 2>&1 \| next` · `cmd \|& next` |
| Root write | `… \| sudo tee [-a] file >/dev/null` |
| Status of each stage | `${PIPESTATUS[@]}` · `set -o pipefail` |
| Early exit (141) | `… \| head -n 1` |
| Named pipe | `mkfifo p; cmd1 > p & cmd2 < p` |
| Compare commands | `diff <(cmd1) <(cmd2)` |
| Progress | `pv file \| cmd` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[stdout / stdin / stderr]], [[tee]], [[grep]], [[sort]], [[uniq]], [[awk]], [[wc]]
- **Related Spine Notes:** [[Redirects]], [[03 - Shell and Other Basics]], [[17 - Shell Programming]]
