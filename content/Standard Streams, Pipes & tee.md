---
title: "Standard Streams, Pipes & tee"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
aliases:
  - "Standard Streams - Pipes - Tee"
tags: [devops, linux, stdio, stdin, stdout, stderr, pipes, tee, bash, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Standard Streams, Pipes & `tee` (`stdin` / `stdout` / `stderr` / `pipe` / `tee`)

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every Unix text-processing pipeline rests on three standard file descriptors (**`stdin` (`0`)**, **`stdout` (`1`)**, **`stderr` (`2`)**), in-kernel buffers called **pipes** (`|`), and T-junction splitters (**`tee`**). Understanding **stream buffering (`stdbuf`)**, **`set -o pipefail` exit-status masking**, **`SIGPIPE`**, and **privilege elevation with `sudo tee`** separates fragile one-liners from production-safe automation.

> [!abstract] What you will be able to do after this note
> - Name the three **standard streams** and **redirect** each one (`>`, `>>`, `<`, `2>`, `2>&1`, `&>`, `<<`, `<<<`)
> - Explain **how a pipe works** (buffer, concurrency, back-pressure, `SIGPIPE`) and what it cannot do
> - Use **`tee`** to log and watch at once, write **root-owned files** with `sudo tee`, and fan out a stream
> - Avoid the classic traps: **lost exit codes**, **block buffering**, **variables lost in subshells**, **wrong redirection order**, **half-finished background substitutions**
> - Write **pipelines you can trust in scripts and cron jobs**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Use input-output redirection (`>`, `>>`, `\|`, `2>`, `&>`)**; process text with `grep`, `sort`, `wc`, `cut`; write simple shell scripts that check exit codes |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Shell basics: redirection, pipes, `tee`, `xargs`, here-documents, exit codes (`$?`), shell scripting |
> | **LPIC-1 (v5.0)** | **103.4** Use streams, pipes and redirects. Topics: `tee`, `xargs`, `>`, `>>`, `<`, `<<`, `\|`, `2>`, `2>&1` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Be able to write, from memory: `cmd > file`, `cmd >> file`, `cmd 2> err.txt`, `cmd > all.txt 2>&1` (**in that order**), `cmd &> all.txt`, `cmd 2>/dev/null`, `cmd | tee file`, and explain why `sudo echo x > /etc/file` fails but `echo x | sudo tee /etc/file` works.

---

## 0. Set Up a Practice Area

You need only a shell (Bash). Create the shared sample file used across the Text Processing notes:
```bash
mkdir -p ~/lab-text && cd ~/lab-text
cat > access.log <<'EOF'
203.0.113.5 - alice [28/Nov/2026:10:01:02 +0000] "GET /index.html HTTP/1.1" 200 1024
198.51.100.7 - - [28/Nov/2026:10:01:05 +0000] "GET /login HTTP/1.1" 200 512
203.0.113.5 - alice [28/Nov/2026:10:02:11 +0000] "POST /api/data HTTP/1.1" 500 87
192.0.2.44 - - [28/Nov/2026:10:02:45 +0000] "GET /missing HTTP/1.1" 404 196
198.51.100.7 - - [28/Nov/2026:10:03:00 +0000] "POST /login HTTP/1.1" 401 64
203.0.113.5 - alice [28/Nov/2026:10:03:30 +0000] "GET /index.html HTTP/1.1" 200 1024
192.0.2.44 - - [28/Nov/2026:10:04:10 +0000] "GET /admin HTTP/1.1" 403 128
198.51.100.7 - - [28/Nov/2026:10:04:59 +0000] "GET /index.html HTTP/1.1" 200 1024
EOF
gzip -k access.log                                   # access.log.gz for the zcat examples
echo "shell: $BASH_VERSION"; ls -l /proc/$$/fd       # your shell's own descriptors: 0, 1, 2 point at the terminal
```
A command that writes to both streams, handy for experiments:
```bash
ls /tmp ~/lab-text /does/not/exist       # stdout: the listings   stderr: "cannot access '/does/not/exist'"
```

---

## 1. Standard Streams (`stdin`, `stdout`, `stderr`) in Text Pipelines

> [!model] Mental model: every program has one tap in and two taps out
> Each process starts with three numbered pipes already connected: **0 stdin** (what it reads), **1 stdout** (results) and **2 stderr** (errors and progress). By default all three are your terminal, which is why errors and output look mixed. Redirection (`>`, `2>`, `2>&1`) re-plumbs these taps *before* the program starts; the program itself does not know or care where they lead. A pipe `|` connects one program's tap 1 to the next program's tap 0, and only tap 1.

```flow
dir: right
title: find /etc -name '*.conf' 2>&1 | tee found.txt | wc -l
find | stdout and stderr
-> 1 and 2 into the pipe
tee | copies to found.txt
-> stdout
wc -l | counts the lines
```

Without `2>&1`, the "Permission denied" lines from `find` would skip the pipe, go straight to your terminal, and never reach `tee` or `wc`.

Every process starts with three **file descriptors** (small integers that refer to open files): **`0` = stdin** (input), **`1` = stdout** (normal output), **`2` = stderr** (errors and diagnostics). By default all three are the terminal. Keeping errors on a separate stream means a result file or a pipe is not polluted by error messages.

When chaining commands, **only `stdout` (FD 1) travels down a pipe (`|`)**; `stderr` (FD 2) bypasses it and prints to your terminal unless it is merged (`2>&1` or `|&`):

```
                      ┌──────────────────────────────┐
  stdin (FD 0) ──────►│  grep -r "ERROR" /var/log    │
   (only if no file   └──────┬────────────────┬──────┘
    argument is given)       │                │
                 stdout (FD 1)               stderr (FD 2)
            (Matched log lines)         ("Permission denied")
                             │                │
                             ▼                ▼
                    [ | wc -l ]         [ Terminal Screen ]
```

```bash
# 1. Standard pipe: grep's stderr ("Permission denied") prints to the terminal; only valid matches are counted:
grep -rn "upstream timed out" /var/log/ 2>/dev/null | wc -l

# 2. Merge stderr into stdout BEFORE piping so both streams are filtered:
nginx -t 2>&1 | grep -iE "warn|emerg|error"
# Bash shorthand (Bash 4+, zsh); not available in plain POSIX sh/dash:
nginx -t |& grep -iE "warn|emerg|error"
```
(The diagram shows stdin because `grep` reads it when you give **no file name**; with `grep PATTERN file` stdin is not used.)

### Redirection operators (RHCSA / Linux+ essentials)
| Operator | Meaning | Example |
| :--- | :--- | :--- |
| `> file` | stdout → file (**truncates/overwrites**) | `ls > list.txt` |
| `>> file` | stdout → file (**appends**) | `date >> run.log` |
| `< file` | stdin ← file | `sort < names.txt` |
| `2> file` | stderr → file | `find / -name x 2> errors.txt` |
| `2>/dev/null` | **discard** stderr | `find / -name x 2>/dev/null` |
| `> file 2>&1` | stdout **and** stderr → file (**this order!**) | `./job.sh > job.log 2>&1` |
| `&> file` | Bash shorthand for the line above (`&>>` appends) | `./job.sh &> job.log` |
| `2>&1 \| cmd` or `\|& cmd` | send both streams down the pipe | `make 2>&1 \| tee build.log` |
| `<< 'EOF'` | **here-document**: lines until `EOF` become stdin (quote `'EOF'` to stop `$` expansion) | `cat <<'EOF' > f.txt` |
| `<<< "text"` | **here-string** (Bash/zsh): a string as stdin | `read a b <<< "x y"` |
| `n>&m` | make descriptor n a copy of m | `3>&1`, `2>&1` |
| `cmd1 \| cmd2` | cmd1's stdout → cmd2's stdin | `ps aux \| grep nginx` |

> [!danger] Redirection order matters (processed left to right)
> - `cmd > out.txt 2>&1` → both streams go to the file. ✓
> - `cmd 2>&1 > out.txt` → stderr goes to **where stdout points now (the terminal)**, then stdout goes to the file. ✗ (checked in a lab with `ls /tmp /does/not/exist`: the first form puts the error message **in the file**, the second prints it **on the screen** and the file gets only the normal listing).
> - `> file` **destroys** the file's content immediately, even if the command then fails. Protect important files with `set -o noclobber` (then `>|` forces an overwrite).

**Sending only stderr down a pipe** (swap the two streams using a spare descriptor 3; tested):
```bash
ls /tmp /does/not/exist 3>&1 1>&2 2>&3 3>&- | grep -i 'cannot'      # stdout → terminal's stderr; stderr → pipe
```
**Useful special files:** `/dev/null` (a black hole), `/dev/zero`, `/dev/stdin` `/dev/stdout` `/dev/stderr` (symbolic names for FD 0/1/2), `/dev/tty` (your terminal), `/proc/PID/fd/` (what a running process has open), and `lsof -p PID`.

**Practice:**

- [ ] Run `ls /tmp /does/not/exist > out.txt` and `ls /tmp /does/not/exist > out.txt 2>&1` and `ls /tmp /does/not/exist 2>&1 > out.txt`; explain the three results
- [ ] Send only **stderr** down a pipe with the `3>&1 1>&2 2>&3` trick
- [ ] Show with `ls -l /proc/$$/fd` and `ls -l /proc/PID/fd` where file descriptors 0, 1, 2 point

---

## 2. How Linux Pipes (`|`) Work Under the Hood

- A pipe is an **in-memory kernel buffer** with a read end and a write end. The default capacity is **64 KiB** on Linux (verified: `F_GETPIPE_SZ` returns 65536); the limit an unprivileged process can raise it to is in `/proc/sys/fs/pipe-max-size` (1 MiB by default).
- **Concurrent execution and back-pressure:** every stage of `cmd1 | cmd2 | cmd3` is a **separate process started at the same time**. If `cmd2` is slower than `cmd1`, the kernel **blocks `cmd1`'s `write()`** once the buffer is full. So a **streaming** pipeline such as `zcat huge.gz | grep ERROR | awk '{print $1}'` needs almost no RAM no matter how large the file is.
- **Not every stage streams.** `sort` (without `-u`), `tac`, `uniq -c` after `sort`, `awk` programs that store arrays, and `tail -n N` (it keeps the last N lines) must read **all or much of the input first**; `sort` spills to temporary files in `/tmp` (set `-T DIR` or `TMPDIR` if `/tmp` is small).
- **`SIGPIPE` and exit status 141:** when a process **writes to a pipe whose reader has exited** (for example after `head -n 1` has finished), the kernel sends it **`SIGPIPE`**, and it normally dies with status **128 + 13 = 141**. It does so at its **next write**, not at the instant `head` quits. This is how `zcat big.gz | head` stops early without reading gigabytes. (Verified: `yes | head -1` shows `PIPESTATUS=141 0`.)
- Pipes are **unidirectional** and **anonymous**. For unrelated processes use a **named pipe** (`mkfifo /tmp/p`), see Advanced.

> [!warning] Watch out
> - SIGPIPE is sent **to the writer on its next write** after the reader has exited, not at the moment `head` finishes.
> - Streaming a huge log through `grep | awk` uses almost no RAM, but **`sort` has to see all lines** (it spills to temp files on disk).

> [!danger] The pipeline exit-status masking trap (`set -o pipefail`)
> By default in Bash (and POSIX `sh`) **`cmd1 | cmd2` returns the exit status of ONLY the last command**. If `pg_dump prod_db | gzip > backup.sql.gz` fails halfway because the database goes away, `gzip` still finishes normally and returns **`0`**, leaving a **truncated or empty backup that looks valid**.
> ```bash
> false | true; echo $?                               # 0   (the failure is hidden)
> (set -o pipefail; false | true; echo $?)            # 1   (the pipeline now fails if ANY stage fails)
> false | true | false; echo "${PIPESTATUS[@]}"       # 1 0 1   (status of every stage; read it IMMEDIATELY, the next command overwrites it)
> ```
> Put **`set -euo pipefail`** at the top of **Bash** scripts (`-e` exit on error, `-u` error on unset variables, `pipefail` as above), or copy `PIPESTATUS` into an array right after the pipeline: `s=("${PIPESTATUS[@]}")`.

> [!warning] `pipefail` is a Bash/ksh/zsh feature, and it has a side effect
> - **Not every `/bin/sh` supports it.** On Debian/Ubuntu `/bin/sh` is **dash**, where `set -o pipefail` fails with `Illegal option -o pipefail` (checked). Use `#!/usr/bin/env bash` for such scripts.
> - **`SIGPIPE` becomes a failure:** with `pipefail`, `yes | head -1` returns **141**, and under `set -e` the script **exits**. This also hits harmless patterns such as `grep ... | head -1` and `cmd | head -n 1` when the left side writes more than the right reads. Handle it deliberately: `cmd | head -n 1 || true`, or use a tool that does not need the early exit (`sed -n 1p`, `awk 'NR==1{print; exit}'`, `grep -m1`).

**Practice:**

- [ ] Run `false | true; echo $?` vs. `(set -o pipefail; false | true); echo $?` to verify pipeline exit-status behaviour; print `${PIPESTATUS[@]}` for `false | true | false`
- [ ] Trigger `SIGPIPE`: `yes | head -1` and read `${PIPESTATUS[@]}`; then see what `pipefail` and `set -e` do

---

## 3. `tee`: Splitting Streams to Screen/Downstream & Files Simultaneously

**`tee`** reads `stdin` and writes it to **`stdout` and to one or more files** (a plumber's T-joint). It is the standard way to **see output and keep a copy**, and to **write files with elevated privileges**.

```bash
# 1. Watch live deployment output in the terminal WHILE saving a complete audit log:
./deploy.sh 2>&1 | tee /var/log/deploy-$(date +%F_%H%M).log

# 2. Append (-a) to an existing log file instead of overwriting it:
uptime | tee -a /var/log/load-audit.log

# 3. Write privileged files safely with 'sudo tee' (the classic 'sudo echo > /etc/...' fails with "Permission denied"):
cat <<'EOF' | sudo tee /etc/sysctl.d/99-network-tuning.conf > /dev/null
net.core.somaxconn = 4096
vm.swappiness = 10
EOF
sudo sysctl --system                                  # load the new settings

# 4. Fan out one stream to SEVERAL commands in parallel with process substitution (Bash/zsh; not POSIX sh):
zcat access.log.gz | tee \
  >(awk '$9 ~ /^5/' > 5xx.log) \
  >(awk '{print $1}' | sort -u > unique-ips.txt) \
  | wc -l
```
**Why `sudo echo x > /etc/file` fails:** the **redirection is done by *your* shell, before `sudo` starts**, so it opens the file with your privileges. With `echo x | sudo tee /etc/file` the **`tee` process** (running as root) opens the file. Alternatives: `sudo sh -c 'echo x > /etc/file'`, `sudo bash -c '...'`, or `sudo install`/`sudoedit`. The `> /dev/null` at the end of example 3 only hides the copy that `tee` prints to the screen.

More `tee` options: `-a` append · `-i` ignore Ctrl-C (so a log keeps writing) · `-p` / `--output-error=warn-nopipe` behave sensibly when a downstream pipe closes · several files at once: `tee a.log b.log`.

> [!warning] Watch out
> - **A pipe into `tee` hides the first command's exit status** (the pipeline returns `tee`'s `0`). Add `set -o pipefail` (or check `${PIPESTATUS[0]}`), otherwise a failed deploy looks successful in CI. Tested: `false | tee /dev/null` → `rc=0` without `pipefail`, `1` with it. Also, when output goes to a pipe, many programs stop printing colours and switch to block buffering (Section 4).
> - **`net.ipv4.ip_local_port_range = 1024 65535`** lets outgoing connections take **ports that your own services listen on** (for example 3306, 5432, 8080) and can make services fail to start. Use a range above service ports (for example `32768 60999`, the default) and reserve special ports with `net.ipv4.ip_local_reserved_ports`. `somaxconn = 65535` is also unnecessary on most systems; **4096** is the kernel default since 5.4 and the application's own backlog setting must match.
> - **Log filters:** `'"status":500'` only matches **JSON** logs; nginx/Apache access logs are not JSON (`grep -c '"status":500'` returns **0** on them), so filter on the status **field** (`$9 ~ /^5/`). Process substitution is **Bash/zsh only**, and the background `>(…)` commands run **asynchronously**: when the pipeline ends the files may not be finished yet. Wait, or use named pipes with `wait` (below).

**A fan-out that is safe to read afterwards** (named pipes plus `wait`; tested):
```bash
mkfifo p1 p2
awk '$9 ~ /^5/' < p1 > 5xx.log & a=$!
awk '{print $1}' < p2 | sort -u > unique-ips.txt & b=$!
zcat access.log.gz | tee p1 p2 > /dev/null
wait "$a" "$b"; rm -f p1 p2                          # only now are both outputs complete
wc -l 5xx.log unique-ips.txt
```
or simply run two passes (`zcat … | awk …` twice): often simpler, and you can afford it unless the source is a live stream or very expensive to read.

**Logging a whole script** (everything it prints to screen **and** a file):
```bash
#!/usr/bin/env bash
set -euo pipefail
exec > >(tee -a /var/log/myjob.log) 2>&1             # from here on, stdout and stderr go to the screen and the log
echo "starting"; some_command
```
(Tested: both streams appear on screen and in the file. For cron jobs, redirect to a file or let `systemd`/`logger` handle it: [[System Logging|System Logging (rsyslog & journald)]].)

**Practice:**

- [ ] Practise writing a root-owned config file cleanly using `sudo tee /tmp/test-sysctl.conf > /dev/null <<'EOF'`, and explain why `sudo echo ... > /etc/x` fails
- [ ] Use `tee >(...)` process substitution to split a single input stream into two filtered output files in a single pass (and use the `mkfifo` + `wait` version to make sure the output is complete)
- [ ] Log a whole script to the screen **and** a file with `exec > >(tee -a file) 2>&1`

---

## 4. Production Gotchas You Will Stumble Upon at Work

### 1. The `stdio` block-buffering stall in multi-stage pipelines (`stdbuf -oL`)
- When a program's `stdout` is a **terminal**, the C library uses **line buffering** (flush at every `\n`).
- When `stdout` is a **pipe or file**, it switches to **block buffering** (typically 4 KiB for pipes, larger for files), so in `tail -f app.log | grep ERROR | awk '{print $4}'` the `grep` output can sit in its buffer for minutes until a block fills.
- **Only stages whose output goes into another pipe or a file are affected.** The **last** stage writing to your terminal is already line-buffered; that is why the fix belongs on the **earlier** stages.
- **Fixes (use the one that fits the tool):** `grep --line-buffered`, `sed -u`, `awk '{...; fflush()}'` (mawk: `-W interactive`), `python3 -u` or `PYTHONUNBUFFERED=1`, `stdbuf -oL cmd`:
  ```bash
  tail -f /var/log/nginx/access.log | grep --line-buffered " 502 " | awk '{print $1, $7; fflush()}'
  ```
- `stdbuf` works by preloading a library, so it only helps **dynamically linked C programs that keep the default buffering**; it does nothing for statically linked binaries or programs that manage their own buffers (Python, Java, many Go programs).

> [!note] Where buffering matters
> Only stages whose output goes into another pipe need line buffering (`grep --line-buffered`, `stdbuf -oL`). The **last** command writes to the terminal, which is already line-buffered, so `stdbuf` there does nothing.

### 2. Subshell variable scope loss (`cmd | while read ...`)
- In Bash every stage of a pipeline runs in its **own process (a subshell)**, so variables set in the loop **vanish when the pipeline ends**. Verified:
```bash
C=0; printf 'a\nb\nc\n' | while read -r h; do C=$((C+1)); done; echo "$C"          # 0   (the loop ran in a subshell)
C=0; while read -r h; do C=$((C+1)); done < hosts.txt; echo "$C"                  # 3   redirect from a file
C=0; while read -r h; do C=$((C+1)); done < <(some_command); echo "$C"            # 3   process substitution when the data comes from a command
shopt -s lastpipe; C=0; some_command | while read -r h; do C=$((C+1)); done      # 3   Bash 4.2+, scripts only (job control off): last stage runs in the current shell
```
- Safe `while read` idiom: `while IFS= read -r line; do ...; done < file` (`IFS=` keeps leading spaces, `-r` keeps backslashes). Inside such a loop, a command that reads stdin (`ssh`, `ffmpeg`, `mysql`) **eats the rest of the file**: use `ssh -n` or `< /dev/null`. In ksh/zsh the last stage already runs in the current shell, which is a portability trap in the other direction.

### 3. Other classic traps
- **`cat file | cmd`** ("useless use of cat"): `cmd < file` or `cmd file` avoids a process and keeps `stdin` seekable.
- **Reading and writing the same file in one pipeline:** `sort data.txt > data.txt` **truncates the file before `sort` reads it** (data loss). Use `sort -o data.txt data.txt`, write to a temp file then `mv`, or `sponge` (moreutils).
- **`xargs`** is the bridge from a stream to arguments: `find . -name '*.log' -print0 | xargs -0 gzip` (`-print0`/`-0` survive spaces in names).
- **Binary data in pipes** (`gzip`, `tar`, `dd`) is fine, but never mix error messages into it: send `2>` elsewhere. Example: `ssh host 'tar czf - /etc' > etc.tgz` (stdout carries data, stderr stays on the terminal).
- **Progress and colours disappear** when stdout is not a terminal (`ls --color=auto`, `grep --color=auto`, `apt`, `dnf`). Force with `--color=always` only when you really want escape codes in the file; `unbuffer cmd` (package `expect`) or `script -qc 'cmd' /dev/null` fake a terminal.
- **`2>&1` after the pipe** is wrong: `cmd | grep x 2>&1` redirects **grep's** stderr, not `cmd`'s.
- **Zombie writers:** a pipeline stage that never receives EOF hangs forever (a stage waiting for input that never closes). Check with `ps`/`pstree`, `ls -l /proc/PID/fd`.
- **Time in pipelines:** `time cmd1 | cmd2` times the whole pipeline in Bash (it is a keyword); `/usr/bin/time` times only one command.

**Practice:**

- [ ] Test `tail -f` piped into `grep --line-buffered` and compare with plain `grep` to observe buffering
- [ ] Reproduce the subshell problem (`cmd | while read`) and fix it three ways (redirect, process substitution, `lastpipe`)

---

## 5. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default login/interactive shell | Bash | Bash |
| `/bin/sh` | **Bash** (in POSIX mode) | **dash** (no `pipefail`, no `&>`, no `<<<`, no `>(…)`) |
| `tee`, `stdbuf`, `xargs`, `mkfifo` | coreutils / findutils (installed) | coreutils / findutils (installed) |
| `unbuffer` | `expect` package | `expect` package |
| `sponge` | `moreutils` (EPEL) | `moreutils` |
| `sudo` environment for redirection | same rule: redirect happens in your shell | same |
| `awk` | `gawk` | `mawk` (use `fflush()` and avoid gawk-only functions) |
| Scripts in cron/systemd | stdout/stderr go to mail or the journal | same: capture explicitly (`>> file 2>&1` or `systemd-cat`) |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **A script says "success" but did nothing:** an early pipeline stage failed and `pipefail` was not set; always check the stage that matters.
2. **Cron jobs with silent output:** cron mails stdout/stderr to the user (often nobody reads it); redirect to a log and rotate it.
3. **`sudo echo >` permission errors** in runbooks copied from the internet: use `tee` or `sh -c`.
4. **Log files truncated by `>`** when you meant `>>`.
5. **Secrets in pipelines:** command lines are visible in `ps`; pass secrets via stdin (`<<<`, here-docs, files with `0600`), not arguments, and avoid `tee` copies in world-readable files.
6. **Huge captured output** filling disks: `./noisy.sh | tee big.log` for days; add rotation or `head`/`grep` filters.
7. **Data loss from `cmd file > file`.**
8. **Unquoted heredocs** expanding `$VAR` or backticks inside what you meant as literal config text; use `<<'EOF'`.
9. **Windows line endings** (`\r\n`) in files make `read` and `awk` fields wrong; check with `file`/`cat -A`, fix with `dos2unix`/`tr -d '\r'`.
10. **Locale-dependent behaviour** (`sort`, `tr` ranges): set `LC_ALL=C` for byte-wise, reproducible results ([[sort]]).
11. **`sudo` with pipelines:** `sudo cmd1 | cmd2` runs only `cmd1` as root; `cmd1 | sudo cmd2` only `cmd2`. Use `sudo sh -c 'cmd1 | cmd2'` when both need root.
12. **Containers/CI logs:** programs should write to stdout/stderr (not files) so the platform can collect them; line-buffer or flush so logs appear in time (`PYTHONUNBUFFERED=1`).
13. **Interactive prompts inside pipelines** (`passwd`, `sudo` password prompts) read from the terminal (`/dev/tty`), not stdin; use `sudo -S`/`-n` or key-based access deliberately.
14. **Pipelines in `systemd` units:** `ExecStart=` does **not** run through a shell: `|` and `>` have no meaning there. Use `/bin/sh -c '...'` or a script, or set `StandardOutput=`/`StandardError=` ([[09 - Service Management (systemd)]]).

---

## 7. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `` `cmd` `` backticks | `$(cmd)` | Nestable, readable |
| `cmd > f 2>&1` (all shells) | `cmd &> f` in Bash scripts (keep `> f 2>&1` for `sh`) | Shorter, but not portable to dash |
| `cat file \| grep x` | `grep x file` | One process fewer |
| `echo ... \| sudo tee` | still correct; for whole files prefer `sudo install -m 0644` or `sudoedit`, or configuration management (Ansible `copy`/`template`) | Idempotent, auditable |
| Parsing `ls` output in pipes | `find -print0 \| xargs -0`, globs, `while IFS= read -r` | Safe with spaces and newlines |
| Manual logging with `tee` in each script | `logger`, `systemd-cat`, journal, or centralized logging ([[Centralized Logging]]) | Searchable, rotated, retained |
| Long text-processing pipelines for JSON/YAML | `jq`, `yq`, `mlr` (Miller), `awk` only for line-oriented text | Correct parsing |
| Temporary files for intermediate results | Pipes, process substitution `<(…)`, `mkfifo` | No disk, parallel |
| `set -e` alone | `set -euo pipefail` + `trap` for cleanup + `shellcheck` | Fewer silent failures |
| Copy-pasted one-liners | Scripts with `shellcheck`, tests, and `bats` | Maintainable |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Wrong redirection order:** `2>&1 > file` instead of `> file 2>&1`.
> 2. **Using `>` when `>>` was meant**, or `sort f > f`.
> 3. **Forgetting `pipefail`** and trusting `$?` after a pipeline.
> 4. **`sudo echo x > /etc/file`** (use `tee`).
> 5. **Expecting variables set inside `cmd | while read` to survive.**
> 6. **Using `2>&1` and `|&` in `/bin/sh` scripts** on Ubuntu (dash).
> 7. **Letting `grep | head` under `set -e`/`pipefail` kill the script** (exit status 141).
> 8. **Buffered output:** watching a `tail -f | grep | awk` pipeline that "does nothing".
> 9. **Reading a process-substitution output file before it is complete.**
> 10. **Quoting:** unquoted `$var` in `for f in $(ls)` / pipelines; use quotes, arrays, `-print0`.
> 11. **Putting secrets in command-line arguments** instead of stdin.
> 12. **Not checking `PIPESTATUS` immediately** (the next command resets it).

---

## 9. Self-Check Questions

> [!question]- 1. Which streams have file descriptors 0, 1 and 2?
> stdin (0), stdout (1), stderr (2).

> [!question]- 2. What is the difference between `cmd > f 2>&1` and `cmd 2>&1 > f`?
> The first sends both streams to the file; in the second stderr is duplicated to the terminal (where stdout pointed at that moment) and only stdout goes to the file.

> [!question]- 3. What does a pipeline return as its exit status by default, and how do you change it?
> The status of the last command only; `set -o pipefail` makes it the last non-zero status of any stage, and `${PIPESTATUS[@]}` gives every stage's status.

> [!question]- 4. Why does `sudo echo hi > /etc/motd` fail while `echo hi | sudo tee /etc/motd` works?
> The `>` redirection is opened by your unprivileged shell before `sudo` runs; with `tee`, the root process opens the file.

> [!question]- 5. What happens to `cmd1` in `cmd1 | head -n 1` after `head` exits?
> At its next write to the pipe it receives `SIGPIPE` and exits (status 141), so it stops early.

> [!question]- 6. Why can `tail -f app.log | grep ERROR | awk '{print $1}'` appear to hang, and how do you fix it?
> `grep` block-buffers its output when writing to a pipe; use `grep --line-buffered` (or `stdbuf -oL`, `fflush()` in awk).

> [!question]- 7. Why does a counter set inside `cmd | while read ...` stay 0?
> Each pipeline stage runs in a subshell; use redirection (`< file`), `< <(cmd)` or `shopt -s lastpipe`.

> [!question]- 8. What does `tee -a file` do differently from `tee file`?
> It appends to the file instead of overwriting it.

> [!question]- 9. Why is `sort data.txt > data.txt` dangerous?
> The shell truncates the file before `sort` reads it; use `sort -o data.txt data.txt` or a temporary file.

> [!question]- 10. Why is `set -o pipefail` not available in some `#!/bin/sh` scripts?
> On Debian/Ubuntu `/bin/sh` is dash, which does not support it; use `#!/usr/bin/env bash`.

> [!question]- 11. How do you make a process substitution fan-out safe to read afterwards?
> Use named pipes with background readers and `wait`, or run separate passes.

---

## 10. Advanced (Read After You're Comfortable With Sections 1-10)

> [!info] This section is optional for now
> Descriptors, named pipes, coprocesses, `splice` and robust scripting.

### A1. Custom descriptors and `exec`
```bash
exec 3> report.txt          # open FD 3 for writing, for the rest of the script
echo "line" >&3             # write to it
exec 3>&-                   # close it
exec 4< hosts.txt ; read -r first <&4 ; exec 4<&-
```
`exec > file` (with no command) redirects the **current shell's** stdout from then on. `/dev/fd/N` and `/proc/self/fd/N` expose descriptors as paths (this is how `<(...)` hands a pipe to a command: `echo <(true)` prints `/dev/fd/63`).

### A2. Named pipes (FIFOs) and coprocesses
```bash
mkfifo /tmp/jobs ; (while read -r j; do echo "worker got $j"; done < /tmp/jobs) &
echo "task1" > /tmp/jobs ; rm /tmp/jobs
coproc UPPER { tr a-z A-Z; }          # Bash 4: a background process with two-way pipes
echo hello >&"${UPPER[1]}" ; read -r out <&"${UPPER[0]}" ; echo "$out"
```
FIFOs let **unrelated processes** talk; an open on a FIFO **blocks** until the other side opens it.

### A3. Error handling patterns for pipelines
```bash
set -Eeuo pipefail
trap 'echo "failed at line $LINENO" >&2' ERR
tmp=$(mktemp) ; trap 'rm -f "$tmp"' EXIT
pg_dump prod_db | gzip > "$tmp"                    # pipefail stops the script if pg_dump fails
gzip -t "$tmp" && mv "$tmp" backup-$(date +%F).sql.gz     # publish only a complete, valid file
```
Write to a **temporary file and move it** so that readers (and backups) never see a half-written file.

### A4. Parallelism
`xargs -P 4 -n 1 cmd` and GNU `parallel` run pipeline stages on multiple CPUs; remember the **order of output can change** and each job's output may interleave (`parallel --keep-order`, `--group`). Tools such as `pv` (pipe viewer) show throughput and progress in a pipe: `gzip -c big | pv > big.gz`.

### A5. How the shell builds a pipeline
For `a | b`, the shell calls `pipe()`, then `fork()`s a child per stage; in each child it `dup2()`s the pipe ends onto FD 1 (writer) and FD 0 (reader), then `exec()`s the program. `strace -f -e trace=pipe,dup2,execve bash -c 'echo hi | cat'` shows exactly that. The terminal reaches the program as `/dev/pts/N`; `isatty()` is what makes programs choose line vs block buffering and colours.

### A6. Structured data instead of text
When data is JSON/YAML/CSV, use parsers: `jq`, `yq`, `mlr`, `csvkit`. In PowerShell-like object pipelines each stage passes objects; in Unix pipelines each stage passes **bytes**: that simplicity is the reason pipelines compose so well, and the reason parsing must be done carefully.

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| Overwrite / append stdout | `cmd > f` · `cmd >> f` |
| Redirect stderr | `cmd 2> f` · `cmd 2>/dev/null` |
| Both streams to a file | `cmd > f 2>&1` · `cmd &> f` (Bash) |
| Both streams to a pipe | `cmd 2>&1 \| next` · `cmd \|& next` (Bash) |
| Only stderr to a pipe | `cmd 3>&1 1>&2 2>&3 3>&- \| next` |
| Input from a file / string / lines | `cmd < f` · `cmd <<< "text"` · `cmd <<'EOF' ... EOF` |
| Screen **and** file | `cmd \| tee f` · `cmd \| tee -a f` |
| Root-owned file | `echo x \| sudo tee /etc/f > /dev/null` |
| Exit status of every stage | `${PIPESTATUS[@]}` (copy it at once) |
| Fail on any stage | `set -o pipefail` (Bash) · `set -euo pipefail` |
| Line-buffered output | `grep --line-buffered` · `sed -u` · `stdbuf -oL cmd` · `fflush()` in awk |
| Keep loop variables | `done < file` · `done < <(cmd)` · `shopt -s lastpipe` |
| Fan-out | `cmd \| tee >(a) >(b) > /dev/null` (then `wait` / FIFOs) |
| Safe file lists | `find ... -print0 \| xargs -0 cmd` |
| Whole script to log + screen | `exec > >(tee -a log) 2>&1` |
| Pipe size | `/proc/sys/fs/pipe-max-size` (default capacity 64 KiB) |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Line Filtering & Searching|Line Filtering & Searching (grep, head, tail, wc, nl)]], [[Column & Field Manipulation|Column & Field Manipulation (cut, paste, join, split, tr, expand)]], [[Sorting, Deduplication & awk Processing|Sorting, Deduplication & Awk Processing (sort, uniq, awk)]]
- **Related Spine Notes:** [[Redirects]], [[17 - Shell Programming]], [[06 - Server Review]]
