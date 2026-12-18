---
title: "stdout / stdin / stderr"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "stdout-stdin-stderr"
tags: [devops, linux, text-processing, stdin, stdout, stderr, redirection, file-descriptors, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# stdout / stdin / stderr

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every Linux program starts with **three open data streams**: it reads from **standard input (stdin)**, writes results to **standard output (stdout)**, and writes error messages to **standard error (stderr)**. Everything else in this section (`grep`, `sort`, `awk`, pipes, `tee`) works because of this one design: **small programs that read a stream, change it, and write a stream**, which you can connect together. Understanding the three streams, and the *numbers* behind them (file descriptors 0, 1, 2), is what lets you capture output, hide noise, log from cron, and make sense of "why did my redirect not work". The syntax for redirection is summarised in [[Redirects]]; this note explains the model underneath it.

> [!abstract] What you will be able to do after this note
> - Name the three streams and their **file descriptor numbers** (0, 1, 2)
> - Send stdout, stderr, or both to a file, to `/dev/null`, or into a pipe, and get the **order of `2>&1`** right
> - Feed a command from a file, a here-document, or another command
> - Explain why output appears **late or out of order** in pipelines and logs (buffering), and fix it
> - Log scripts and cron jobs correctly, and see where a service's output goes under **systemd**
> - Inspect a running process's open streams with `/proc` and `lsof`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Use input-output redirection (`>`, `>>`, `\|`, `2>`, etc.)**: explicit objective |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Redirection, pipes, `tee`, `xargs`; standard streams in scripting and troubleshooting |
> | **LPIC-1 (v5.0)** | **103.4** Use streams, pipes and redirects. Topics: Redirect and combine standard input, output and error; `tee`; `xargs` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Be able to write, without looking: `cmd > out 2> err`, `cmd > all 2>&1` (**stdout first, then `2>&1`**), `cmd 2>/dev/null`, `cmd >> log`, `cmd < input`, and `cmd | tee file`. Check the result with `cat`/`wc -l` and **look at the error output**: if the task says "errors to a file" and you only redirected stdout, the file is empty.

---

## 0. Set Up a Practice Area (shared by every note in this section)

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
cp /etc/passwd passwd.copy
```
Fields in `access.log`: client IP, `-`, user, `[time]`, `"request"`, status code, bytes. Later notes reuse this file.

---

## 1. The Three Streams

> [!model] Mental model: output is buffered, and the buffer size depends on where it goes
> Programs do not write every character straight away; the C library collects output in a buffer. To a terminal it flushes **every line**; to a file or pipe it flushes in **blocks** of several KB; stderr is not buffered at all. That is why a script's output looks fine on screen but arrives late, or out of order with its errors, in a log file.

| Name | Number (file descriptor) | Default source / destination | Used for |
| :--- | :--- | :--- | :--- |
| **stdin** | **0** | Your keyboard (terminal) | Input data |
| **stdout** | **1** | Your terminal screen | Normal results |
| **stderr** | **2** | Your terminal screen | **Error and diagnostic messages** |

```text
                    ┌───────────────┐
  keyboard / file ─►│ 0  stdin      │
  / pipe            │               │
                    │   PROGRAM     │──► 1  stdout ─► screen / file / pipe
                    │               │──► 2  stderr ─► screen / file / pipe
                    └───────────────┘
```
**Why two output streams?** So you can separate results from problems. In `find / -name '*.conf' > found.txt`, the list goes to the file while the *"Permission denied"* messages (stderr) still appear on screen instead of polluting your results.

```bash
ls /etc/hostname /nonexistent             # stdout (the good name) and stderr (the error) both appear on screen
ls /etc/hostname /nonexistent > out.txt   # only stdout is redirected: the error still shows
cat out.txt                               # /etc/hostname
```
Behind the numbers: a **file descriptor** is a small integer a process uses to refer to an open file, pipe, terminal, or socket. `0`, `1`, `2` are just the first three the shell opens for you. A program that opens another file gets `3`, then `4`, and so on.

**Practice:**

- [ ] Run Section 0; then `ls /etc/hostname /nonexistent` and say which line is stdout and which is stderr

---

## 2. Redirection Operators

| Syntax | Meaning |
| :--- | :--- |
| `cmd > file` | stdout **to** `file` (creates it, or **truncates** it if it exists) |
| `cmd >> file` | stdout **appended** to `file` |
| `cmd 2> file` · `cmd 2>> file` | stderr to / appended to `file` |
| `cmd > out 2> err` | stdout and stderr to **different** files |
| **`cmd > file 2>&1`** | **both** to the same file (`2>&1` = "make stderr go where stdout goes **now**") |
| `cmd &> file` · `cmd &>> file` | Bash shorthand for both to a file (not in POSIX `sh`/dash) |
| `cmd 2>&1 \| next` · `cmd \|& next` | Send **both** into the pipe (`\|&` is Bash-only shorthand) |
| `cmd >&2` | Send this command's stdout **to stderr** (for messages from scripts) |
| `cmd < file` | stdin **from** `file` |
| `cmd << 'EOF'` … `EOF` | stdin from a here-document ([[Literals]] Section 5) |
| `cmd <<< "text"` | stdin from a string (Bash) |
| `cmd > /dev/null` · `2>/dev/null` · `&>/dev/null` | **Discard** output / errors / both |
| `cmd >\| file` | Overwrite even when `noclobber` is set (`set -o noclobber` prevents accidental overwrite) |

> [!important] Order matters: `2>&1` copies where stdout points **at that moment**
> ```bash
> ls /etc/hostname /nonexistent > all.txt 2>&1      # ✓ stdout → all.txt, then stderr → "where stdout is" (all.txt)
> ls /etc/hostname /nonexistent 2>&1 > all.txt      # ✗ stderr → screen (where stdout was), THEN stdout → all.txt
> ```
> Read redirections **left to right**. In the second form the error message still appears on the terminal.

### `/dev/null` and friends
| Device | Behavior | Use |
| :--- | :--- | :--- |
| `/dev/null` | Throws away everything written; reading gives end-of-file | Silence output: `cmd >/dev/null 2>&1`; empty stdin: `cmd < /dev/null` |
| `/dev/zero` | Endless zero bytes | `dd if=/dev/zero of=test bs=1M count=100` |
| `/dev/full` | Writes always fail with "No space left" | Test error handling |
| `/dev/tty` | Your terminal, even when stdout is redirected | Ask a question or show progress: `echo "Password:" > /dev/tty` |
| `/dev/stdin` `/dev/stdout` `/dev/stderr` | Aliases to fds 0, 1, 2 (via `/proc/self/fd/N`) | Tools that need a file name: `tee /dev/stderr` |
| `-` as a file name | Many tools treat `-` as "stdin/stdout" | `tar -cf - dir \| ssh host 'tar -xf - -C /dst'`, `diff - file` |

**Practice:**

- [ ] Prove the order rule: run both `2>&1` variants and compare the files
- [ ] `echo test > /dev/tty` while redirecting stdout of the same command to a file

---

## 3. Reading from stdin

Most text tools read **files given as arguments, or stdin if there are none**:
```bash
sort access.log                    # reads the file
sort < access.log                  # same, shell opens the file (the program doesn't know the name)
cat access.log | sort              # same, via a pipe (the "useless use of cat": it works, but costs a process)
sort                               # no argument, no redirect: waits for you to TYPE; finish with Ctrl+D (end of input)
wc -l access.log                   # prints: 8 access.log   (it knows the file name)
wc -l < access.log                 # prints: 8              (stdin has no name)
```
**Ctrl+D** sends "end of file", **Ctrl+C** kills the program. A command that seems to **hang** is often waiting on stdin: you forgot the file name or a pipe.

**Practice:**

- [ ] Redirect stdout only, stderr only, both to one file, and each to its own file; `cat` each file
- [ ] Run `sort` with no argument, type three lines, press `Ctrl+D`
- [ ] `wc -l access.log` vs `wc -l < access.log`: explain the difference

---

## 4. Stderr in Real Work

```bash
find / -name '*.conf' 2>/dev/null                       # hide "Permission denied" noise (but also hides REAL errors!)
find / -name '*.conf' > found.txt 2> errors.txt         # keep both, separately
make > build.log 2>&1                                   # the usual "log everything" pattern
./script.sh >> /var/log/script.log 2>&1                 # cron: append stdout and stderr to a log
cmd 2>&1 | tee run.log                                  # see it live AND keep a copy (see [[tee]])
out=$(cmd 2>&1)                                         # capture both into a variable
echo "error: disk full" >&2                             # a script reporting a problem the right way
```
- **Scripts:** send results to stdout and messages for humans to **stderr** (`>&2`), so `./report.sh > report.txt` stays clean.
- **Don't blindly add `2>/dev/null`.** It hides the one message that explains the failure. Use it only for *expected* noise, and consider `2>errors.txt` while developing.
- **cron:** unredirected output is **mailed** to the user (and lost if no mail system exists). Always redirect, or pipe to `logger -t name`.
- **systemd services:** stdout and stderr of a unit go to the **journal** by default (`journalctl -u name`). Change with `StandardOutput=`/`StandardError=` (`journal`, `file:/path`, `append:/path`, `null`) in the unit ([[Checking Service Logs]]).
- **Exit status is separate.** Redirecting doesn't change `$?`. In a pipeline `cmd | tee log`, the status you get is `tee`'s ([[Conditionals]]).

**Practice:**

- [ ] `find / -name '*.conf' 2>/dev/null | head`; then repeat with `2> errors.txt` and count the errors with `wc -l`
- [ ] Write a three-line script that prints a result to stdout and a warning to stderr; capture them separately

---

## 5. Buffering: Why Output Arrives Late or Out of Order

C programs **buffer** stdout depending on where it goes:
| stdout is… | Buffering | Result |
| :--- | :--- | :--- |
| A **terminal** | Line-buffered | Each line appears immediately |
| A **pipe or file** | **Fully buffered** (a few KB) | Output appears in **chunks**, or only when the program exits |
| stderr | Unbuffered | Appears at once |

So `tail -f app.log | grep ERROR | awk '{print $1}'` may show **nothing for minutes**: `grep` is waiting to fill a buffer.
```bash
tail -f app.log | grep --line-buffered ERROR | awk '{print $1; fflush()}'
stdbuf -oL some_command | next_command          # force line buffering for programs that use libc stdio
python3 -u script.py                             # Python: unbuffered
sed -u 's/a/b/'     tr …                         # sed -u (unbuffered); many tools have a similar option
```
Also, stdout and stderr are **separate streams** with different buffering, so in `cmd > log 2>&1` the **order of lines can differ** from what you saw on the screen.

**Practice:**

- [ ] Reproduce the pipeline buffering delay with `(while true; do echo hi; sleep 1; done) | grep hi | cat` vs `--line-buffered`

---

## 6. Seeing Where a Process's Streams Point

```bash
ls -l /proc/$$/fd                  # this shell's open descriptors: 0 → /dev/pts/0 (terminal), 1, 2 …
ls -l /proc/$(pgrep -n nginx)/fd | head      # a daemon: 0 → /dev/null, 1/2 → socket or journal
sudo lsof -p "$(pgrep -n sshd)" | head       # all open files, pipes, sockets of a process
[ -t 1 ] && echo "stdout is a terminal" || echo "stdout is NOT a terminal"
```
`ls`, `grep --color=auto`, `systemctl` and others change behaviour (colors, columns, pagers) based on whether **stdout is a terminal** (`isatty`). That is why `ls` prints one name per line when piped.

---

> [!lab] Lab `streams-errors-only`: Count only the errors
> `/root/practice/batch.sh` prints progress on stdout and problems on stderr. In one pipeline, count only the stderr lines and write the number to `/root/answers/errcount.txt`. The order of the redirections is the whole exercise.
>
> ```bash
> lab setup streams-errors-only
> lab shell
> lab check streams-errors-only
> ```
>
> - [ ] Lab `streams-errors-only` passed

**Practice:**

- [ ] `ls -l /proc/$$/fd`; then `ls -l /proc/$(pgrep -n sshd)/fd`
- [ ] Try `sudo echo x > /etc/testfile` (fails) and `echo x | sudo tee /etc/testfile` (works)

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default shell | bash | bash (but `/bin/sh` is **dash**: no `&>`, `\|&`, `<<<`) |
| Cron output | Mailed to the user (`/var/spool/mail/USER`, needs a local MTA) | Mailed if an MTA is installed; otherwise lost |
| Service output | journald (`journalctl -u UNIT`) | journald; also `/var/log/syslog` via rsyslog |
| `/dev/stdin` etc. | `/proc/self/fd/*` symlinks | same |
| Pager default for `systemctl`/`journalctl` | `less` | `less` |

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **`cmd 2>&1 > file`** (wrong order): errors go to the screen, not the file.
2. **`sudo cmd > /root/file`** fails: the redirection is done by **your** shell before `sudo` runs. Use `cmd | sudo tee file >/dev/null` ([[tee]]).
3. **`> file` on an existing file silently truncates it**, even if the command then fails. `cmd < file > file` empties the file before reading it. Use a temp file, `sponge` (moreutils), or `sed -i`.
4. **Hidden errors**: `2>/dev/null` in a script hides why it fails in production.
5. **cron jobs with no redirection** mail the output (or lose it) and nobody reads it.
6. **Pipelines look frozen** because of buffering ([[pipe]]).
7. **Interleaved output**: stdout and stderr go to the same file but appear in a different order than on screen.
8. **`>&2` vs `1>&2`**: same thing. **`&>`** doesn't exist in dash, so a `#!/bin/sh` script using it creates a file called `&`... or breaks.
9. **Programs that behave differently when piped** (colors, `ls` columns, progress bars, `more`/`less` paging, `docker`/`kubectl` TTY prompts). Use `--color=never`, `-1`, or `-T`/`-t` flags where offered.
10. **Redirecting a daemon's output to a log file that logrotate moves**: the process keeps writing to the old file. Use `copytruncate`, a signal-reopen, or let journald handle it.
11. **Huge logs from `> file`** fill the disk. Redirect to a file in a monitored, rotated location.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cmd > file 2>&1` | Fine; `cmd &> file` is shorter but Bash-only | Portability |
| `cmd 2>&1 \| tee` | `cmd \|& tee` (Bash) | Shorter |
| `cat file \| cmd` | `cmd < file` or `cmd file` | One fewer process |
| Cron jobs mailing output | `\| logger -t job` or `>> /var/log/job.log 2>&1` with logrotate, or a **systemd timer** (output to journald) | Searchable, no mail needed |
| Daemon redirecting to its own log file | Write to stdout/stderr and let **systemd/journald** (or the container runtime) collect it | Twelve-factor logging; rotation handled |
| `script` to record a session | `tee`, `ts` (moreutils), `journalctl`, or `script -c` for exact terminal capture | Pick per need |

**Practice:**

- [ ] Create a cron job (or systemd timer) that logs to a file with `>> … 2>&1` and read the log

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Wrong order** of `2>&1`.
> 2. **`>` instead of `>>`**, destroying an existing log.
> 3. **Forgetting that stderr isn't captured by `> file` or by a pipe** (`cmd | grep error` doesn't see error messages unless `2>&1`).
> 4. **Redirecting a file onto itself** (`sort f > f` empties `f`).
> 5. **`sudo` with `>`.**
> 6. **Using `2>/dev/null` everywhere.**
> 7. **Thinking a hung command is broken** when it is waiting on stdin (Ctrl+D or Ctrl+C).
> 8. **Assuming `grep` output in a pipe appears live** (buffering).
> 9. **Using `&>` in `#!/bin/sh` scripts.**
> 10. **Putting a space inside `2>&1`** (`2> &1` is a syntax error).

---

## 11. Self-Check Questions

> [!question]- 1. What are the file descriptor numbers of stdin, stdout, stderr?
> 0, 1, 2.

> [!question]- 2. What is the difference between `>` and `>>`?
> `>` creates or **truncates** the file; `>>` appends.

> [!question]- 3. How do you send both stdout and stderr to one file?
> `cmd > file 2>&1` (or `cmd &> file` in Bash).

> [!question]- 4. Why doesn't `cmd 2>&1 > file` capture errors in the file?
> Redirections are processed left to right. `2>&1` points stderr at the terminal (where stdout currently is), and only then is stdout moved to the file.

> [!question]- 5. How do you discard errors but keep normal output?
> `cmd 2>/dev/null`.

> [!question]- 6. Why does `sudo echo hi > /root/file` fail?
> The redirect is performed by your own (unprivileged) shell. Use `echo hi | sudo tee /root/file`.

> [!question]- 7. A command waits forever after you run it. What might be happening and how do you leave?
> It is reading stdin (no file argument or pipe). Press `Ctrl+D` to end input or `Ctrl+C` to kill it.

> [!question]- 8. `tail -f log | grep x | awk …` prints nothing for a long time. Why?
> `grep` buffers when writing to a pipe. Use `grep --line-buffered` (and `fflush()` in awk).

> [!question]- 9. Where do a systemd service's stdout and stderr go by default?
> To the journal (`journalctl -u name`).

> [!question]- 10. How can you see where a running process's stdout points?
> `ls -l /proc/PID/fd/1` or `lsof -p PID`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Custom file descriptors, swapping streams, logging a whole script, and process substitution.

### A1. Your own file descriptors with `exec`
```bash
exec 3> report.txt                 # open fd 3 for writing
echo "line 1" >&3                  # write to it
echo "line 2" >&3
exec 3>&-                          # close it
exec 4< access.log; read -r first <&4; exec 4<&-     # read one line from a file kept open
```

### A2. Send stderr through a pipe and stdout to a file (swap)
```bash
cmd 3>&1 1>&2 2>&3 3>&- | grep -i error          # stdout and stderr swapped: only the errors go into the pipe
{ cmd 2>&1 1>&3 | sed 's/^/ERR: /' >&2; } 3>&1   # label every stderr line, keep stdout intact
```

### A3. Log everything a script prints, and still see it
```bash
exec > >(tee -a /var/log/myscript.log) 2>&1      # at the top of a Bash script: all later output goes to the screen AND the log
```
Requires Bash process substitution. For cron, a plain `>> log 2>&1` on the crontab line is simpler.

### A4. Process substitution (a pipe that looks like a file)
```bash
diff <(sort a.txt) <(sort b.txt)                 # compare two commands' output
sort access.log > >(head -n 3 > top3.txt)        # also writable: send a stream to a command as if it were a file
```

### A5. Named pipes (FIFOs) and SIGPIPE
`mkfifo /tmp/pipe` creates a file-like pipe: `cmd1 > /tmp/pipe &` then `cmd2 < /tmp/pipe`. When a reader closes early (`yes | head -1`), the writer receives **SIGPIPE** and exits with status **141**: not a bug (see [[pipe]]).

### A6. `noclobber` and safe overwriting
`set -o noclobber` makes `>` refuse to overwrite an existing file (use `>|` to force). A safe pattern for editing in place: write to a temp file and `mv` it, or use `sponge` (moreutils) / `sed -i`.

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| stdout to file / append | `cmd > f` · `cmd >> f` |
| stderr to file | `cmd 2> f` |
| Separate files | `cmd > out 2> err` |
| Both to one file | `cmd > f 2>&1` · `cmd &> f` (Bash) |
| Both into a pipe | `cmd 2>&1 \| next` · `cmd \|& next` |
| Discard | `cmd > /dev/null` · `2>/dev/null` · `&>/dev/null` |
| Input from file / string | `cmd < f` · `cmd <<< "text"` · here-doc `<< 'EOF'` |
| Message to stderr | `echo "msg" >&2` |
| Write to terminal | `> /dev/tty` |
| Stream as file name | `-` · `/dev/stdin` · `/dev/stdout` · `<(cmd)` |
| Live and saved | `cmd 2>&1 \| tee log` |
| Root file from pipe | `cmd \| sudo tee [-a] file >/dev/null` |
| Stop buffering | `grep --line-buffered` · `stdbuf -oL cmd` |
| Open fd / close fd | `exec 3> f` · `exec 3>&-` |
| Where do streams go? | `ls -l /proc/PID/fd` · `lsof -p PID` · `[ -t 1 ]` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[pipe]], [[tee]], [[grep]], [[awk]], [[sort]], [[wc]]
- **Related Spine Notes:** [[Redirects]], [[03 - Shell and Other Basics]], [[Checking Service Logs]]
