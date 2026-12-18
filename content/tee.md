---
title: "tee"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, tee, logging, redirection, sudo, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# tee

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `tee` reads stdin and writes it **both to stdout and to one or more files**, like a T-shaped pipe fitting. It solves two everyday sysadmin problems: **"I want to watch the output *and* keep a copy"** and **"I need to write to a root-owned file from a pipeline"** (`sudo cmd > /etc/file` fails because the redirect runs as you; `cmd | sudo tee /etc/file` works). It is small, but it appears in installation guides, scripts, and exam tasks constantly.

> [!abstract] What you will be able to do after this note
> - Save output to a file while still seeing it, and **append** instead of overwrite
> - Write to **root-owned files** safely with `sudo tee`, and create config files from here-documents
> - Branch a stream to several files or commands (`tee >(…)`)
> - Avoid the traps: `tee` **truncates by default**, hides exit codes, and echoes secrets to the screen
> - Know the alternatives (`script`, `ts`, journald, `logger`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Input-output redirection; creating and editing files, often **`… \| sudo tee file`** |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Redirection and pipes: `tee`, `xargs` |
> | **LPIC-1 (v5.0)** | **103.4** Use streams, pipes and redirects. Topics: `tee` is named in the objective |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Remember `tee -a` (append). Plain `tee file` **overwrites** the file, which is a destructive mistake on `/etc/hosts` or a log. And `tee` still prints to the screen: add `>/dev/null` in scripts when you don't want the echo.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log from [[stdout - stdin - stderr]] §0
```

---

## 1. Basic Use

> [!model] Mental model: a T-junction in the pipe
> `tee` copies its input to a file **and** passes it on unchanged, like a T-shaped pipe fitting. Because `tee` is the program that opens the file, `sudo tee file` writes with root's rights, which `sudo echo ... > file` cannot do (the shell, not sudo, opens that file). By default it **truncates** the file; `-a` appends.

```bash
echo "hello" | tee out.txt                      # prints hello AND writes it to out.txt
ls -l /etc | tee listing.txt | head -n 3        # save the whole listing, show only the first 3 lines
who | tee users.txt | wc -l                     # keep the list and count it
echo "second" | tee -a out.txt                  # -a = append (does NOT truncate)
echo "x" | tee a.txt b.txt c.txt                # write to several files at once
echo "quiet" | tee out.txt > /dev/null          # write to the file only, no screen echo
```
```text
  command ──► [ tee ] ──► stdout (screen or next command in the pipe)
                 └─────► file(s)
```

| Option | Meaning |
| :--- | :--- |
| *(none)* | **Truncate** each file first, then write |
| **`-a`** | **Append** |
| `-i` | Ignore SIGINT (Ctrl+C): `tee` keeps writing while the upstream command is interrupted |
| `-p` / `--output-error[=MODE]` | Control what happens if a write fails (e.g. to a closed pipe). GNU coreutils 8.24+: `-p` = `warn-nopipe` |
| `--help` | See your version's options |

**Practice:**

- [ ] `echo hello | tee out.txt`; `echo again | tee -a out.txt`; `cat out.txt`; then run `echo oops | tee out.txt` and see the overwrite
- [ ] `ls -l /etc | tee listing.txt | head -n 3`; compare `wc -l listing.txt`
- [ ] Remove the lab files you created in `/etc`

---

## 2. The Two Jobs You Will Use It For

### 2.1 Watch **and** keep a log
```bash
sudo dnf -y update 2>&1 | tee ~/update-$(date +%F).log      # live progress + a record (2>&1 so errors are saved too)
./deploy.sh 2>&1 | tee -a /var/log/deploy.log               # append to a running log
make 2>&1 | tee build.log | grep -E 'error|warning'         # save everything, show only the interesting lines
```
`tee` only sees **stdout**. Without `2>&1`, error messages go to the screen but **not** into the log.

### 2.2 Write to a root-owned file: `sudo tee`
```bash
echo 'vm.swappiness = 10' | sudo tee /etc/sysctl.d/99-swap.conf            # create/overwrite a root-owned file
echo '10.0.1.50 db01'     | sudo tee -a /etc/hosts                          # APPEND a line
echo 'Authorized use only.' | sudo tee /etc/motd > /dev/null                # no echo to the screen

sudo tee /etc/yum.repos.d/myrepo.repo > /dev/null <<'EOF'                    # a whole config file from a here-document
[myrepo]
name=My Repo
baseurl=https://repo.example.com/el9/
enabled=1
gpgcheck=1
EOF
```
**Why not `sudo echo x > /etc/file`?** The shell performs `> /etc/file` **as your user, before `sudo` starts**, so it fails with *Permission denied*. With `sudo tee`, the process that opens the file is `tee` itself, running as root ([[Redirects]], [[stdout / stdin / stderr]]).

> [!tip] Check what you wrote
> `tee` doesn't validate anything. After writing a config file, test it (`sysctl --system`, `visudo -cf`, `nginx -t`, `systemd-analyze verify`), and check ownership and mode (`ls -l`). A file created by `sudo tee` is owned by root with permissions from your **umask** (often 644). Secrets need `sudo install -m 600` or `chmod 600` ([[File Permissions]]).

**Practice:**

- [ ] `echo 'vm.swappiness = 10' | sudo tee /etc/sysctl.d/99-lab.conf`; verify with `cat`, `ls -l`, `sudo sysctl --system`
- [ ] Try `sudo echo x > /etc/lab.conf` (fails) and fix it with `tee`
- [ ] Create a repo/config file from a here-document with `sudo tee … > /dev/null <<'EOF'`

---

## 3. Branching a Stream

```bash
cmd | tee full.log | grep ERROR > errors.log                       # everything to one file, filtered copy to another
cmd | tee >(grep ERROR > errors.log) >(wc -l > count.txt) > /dev/null     # process substitution: several consumers (Bash)
cmd | tee /dev/stderr | next                                        # show the stream on stderr while piping it on
cmd | tee /dev/tty | next                                           # show it on the terminal even if stderr is redirected
```
With `>(…)` the consumers run **in the background**; the shell may return before they finish writing. For critical work, write to files first and process them afterwards.

**Practice:**

- [ ] `cmd | tee full.log | grep ERROR > errors.log` with `access.log` (`grep ' 404 '`)
- [ ] Branch a stream with `tee >(wc -l > count.txt) >(grep 200 > ok.txt) > /dev/null`

---

## 4. Exit Status, Buffering, and Secrets

- **Exit status:** in `cmd | tee log`, `$?` is `tee`'s (0), not `cmd`'s. Use `set -o pipefail` or `${PIPESTATUS[0]}` ([[pipe]] Section 3):
  ```bash
  ./backup.sh 2>&1 | tee backup.log; echo "backup exit: ${PIPESTATUS[0]}"
  ```
- **Buffering:** if `cmd` writes to a pipe, it may buffer; the log appears in chunks. Use `stdbuf -oL cmd | tee log` ([[stdout / stdin / stderr]] Section 5).
- **Secrets:** `tee` prints what it writes. `echo "$PASSWORD" | sudo tee /etc/app/secret` shows it on screen and in scrollback and, with `set -x`, in traces. Use `> /dev/null`, and set the mode first: `sudo install -m 600 /dev/null /etc/app/secret` then `… | sudo tee /etc/app/secret >/dev/null`.
- **Large output:** `tee` writes everything it receives. A runaway command can fill the disk; write logs to a partition with free space.

---

> [!lab] Lab `tee-sudo`: Write to a root file with sudo tee
> As `student` (password `student`), append the line `10.0.0.5 db01.internal` to `/etc/hosts`. `sudo echo ... >> /etc/hosts` fails: find out why, then do it with `sudo tee -a`. Don't open an editor or become root.
>
> ```bash
> lab setup tee-sudo
> lab shell
> lab check tee-sudo
> ```
>
> - [ ] Lab `tee-sudo` passed

**Practice:**

- [ ] Show `${PIPESTATUS[0]}` for a failing command piped into `tee`

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `tee` | GNU coreutils | GNU coreutils |
| Repo or config files created with `sudo tee` | `/etc/yum.repos.d/*.repo`, `/etc/sysctl.d/*.conf`, `/etc/sudoers.d/*` | `/etc/apt/sources.list.d/*.list` or `*.sources`, `/etc/sysctl.d/*.conf`, `/etc/sudoers.d/*` |
| New file's SELinux label | Inherited from the directory; check with `ls -Z`, fix with `restorecon -v` | AppArmor: not label-based |
| Default umask | 022 (files 644) for root and users | 022 |
| `tee` with `>(…)` | Bash only | Bash only (not dash) |
| Alternative: `ts` | `moreutils` (EPEL) | `moreutils` |

**Practice:**

- [ ] Show that errors are missing: `ls /nonexistent | tee e.txt`, then `ls /nonexistent 2>&1 | tee e.txt`

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **`tee file` overwrites.** Always think: should it be `-a`?
2. **`sudo tee` on a sudoers file without validation** can lock you out of `sudo`. Write to a temp file, `visudo -cf`, then `install`.
3. **Setup guides that say `sudo tee`**: copy exactly, including `-a` when it appends to an existing file (`/etc/hosts`, `~/.ssh/authorized_keys`).
4. **Output echoed to logs and CI** (secrets, tokens). Add `>/dev/null` and avoid `set -x`.
5. **Missing errors in the log** because of no `2>&1`.
6. **Lost exit status** of the real command.
7. **`tee` isn't a logger.** There's no rotation, timestamps, or priorities: for services use journald/`logger`; for jobs use `ts` or a logging wrapper.
8. **Interactive programs behave differently** when stdout is a pipe (no colors, progress bars off, prompts misbehave). `script -qc "cmd" log` captures a real terminal session.
9. **Two processes `tee -a` the same file** interleave lines unpredictably.
10. **A closed reader** (`tee | head -1`) makes `tee` die on SIGPIPE; by default the remaining files stop being written. Use `-p`/`--output-error=warn-nopipe` or avoid `head`.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cmd > log; cat log` | `cmd \| tee log` | Live output |
| `cmd 2>&1 \| tee log` | `cmd \|& tee log` (Bash) | Shorter |
| `sudo sh -c 'echo x > /etc/f'` | `echo x \| sudo tee /etc/f` | No nested quoting |
| `script session.log` for every task | Targeted `tee`/`ts`, or the journal; `script` only when you need the whole terminal | Cleaner logs |
| Hand-timestamping log lines | `… \| ts '%F %T'` (moreutils) | Automatic timestamps |
| Logging with `tee` from daemons | **journald** / structured logging, `logger -t` | Rotation and searching built in |
| Writing configs with `echo >>` | Configuration management (Ansible `copy`, `lineinfile`, `template`) | Idempotent; no duplicate lines |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `-a`** and wiping a file.
> 2. **`sudo echo … > file`** instead of `… | sudo tee file`.
> 3. **Forgetting `2>&1`**, so errors are missing from the log.
> 4. **Reading `$?` after `cmd | tee`.**
> 5. **Leaving the screen echo on** for passwords.
> 6. **Appending the same line twice** because the script isn't idempotent (use `grep -qxF line file || echo line | sudo tee -a file`).
> 7. **Wrong permissions** on the file created (secrets world-readable).
> 8. **Writing to a file that `cmd` is also reading** (`sort f | tee f` truncates `f` before `sort` reads it).

**Practice:**

- [ ] Append a line to `/etc/hosts` with `sudo tee -a`, then make the command idempotent with `grep -qxF`

---

## 9. Self-Check Questions

> [!question]- 1. What does `tee` do?
> Copies stdin to stdout and to the named file(s).

> [!question]- 2. How do you append instead of overwrite?
> `tee -a file`.

> [!question]- 3. Why does `sudo echo text > /etc/file` fail, and what is the fix?
> The redirect is run by your shell without privileges. Use `echo text | sudo tee /etc/file`.

> [!question]- 4. How do you save stdout **and** stderr of a command while watching it?
> `cmd 2>&1 | tee log` (or `cmd |& tee log`).

> [!question]- 5. How do you stop `tee` from printing to the screen?
> Redirect its stdout: `… | tee file > /dev/null`.

> [!question]- 6. What exit status do you get from `false | tee x`?
> 0 (tee's). Use `${PIPESTATUS[0]}` or `set -o pipefail`.

> [!question]- 7. How do you write a multi-line config file as root from a script?
> `sudo tee /path/file > /dev/null <<'EOF' … EOF`.

> [!question]- 8. What happens with `sort file | tee file`?
> The shell truncates `file` before `sort` reads it, so you lose the data. Write to a different file, or use `sponge`.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Timestamps, terminals, and safer config writes.

### A1. Timestamped logs with `ts`
```bash
./job.sh 2>&1 | ts '%Y-%m-%d %H:%M:%S' | tee -a /var/log/job.log          # ts is in moreutils
```

### A2. Capture a real terminal session
`script -q -c "sudo dnf update" update.log` records exactly what appeared on a terminal (colors, prompts). Use it for support tickets; use `tee` for plain logs.

### A3. Atomic and safe config updates
```bash
tmp=$(mktemp); printf '%s\n' 'Defaults  timestamp_timeout=5' > "$tmp"
sudo visudo -cf "$tmp" && sudo install -m 0440 -o root -g root "$tmp" /etc/sudoers.d/10-timeout
rm -f "$tmp"
```
Write to a temp file, **validate**, then install with the right owner and mode. `install` replaces the file in one step.

### A4. Duplicate output to syslog/journal
```bash
./job.sh 2>&1 | tee >(logger -t myjob) >> /var/log/job.log          # to the journal and a file
```

### A5. `tee` with `xargs` and parallel jobs
`… | tee >(xargs -P4 -n1 process_item) > all-items.txt` hands items to workers and keeps the full list.

### A6. Mind the file descriptors
`tee` opens its output files once. If logrotate renames the log while `tee` is running, it keeps writing to the **old** file. For long-running jobs, restart `tee`, use `copytruncate`, or send logs to the journal.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Save and show | `cmd \| tee file` |
| Append | `cmd \| tee -a file` |
| Include errors | `cmd 2>&1 \| tee file` |
| No screen echo | `cmd \| tee file >/dev/null` |
| Several files | `cmd \| tee a b c` |
| Root-owned file | `echo x \| sudo tee [-a] /etc/file [>/dev/null]` |
| Config from here-doc | `sudo tee /etc/file >/dev/null <<'EOF'` |
| Save full, show filtered | `cmd \| tee full.log \| grep pat` |
| Branch to commands | `cmd \| tee >(cmd2) >(cmd3) >/dev/null` |
| Real exit status | `${PIPESTATUS[0]}` · `set -o pipefail` |
| Timestamps | `… \| ts '%F %T' \| tee -a log` |
| Idempotent append | `grep -qxF "$l" f \|\| echo "$l" \| sudo tee -a f >/dev/null` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[pipe]], [[stdout / stdin / stderr]], [[grep]], [[wc]]
- **Related Spine Notes:** [[Redirects]], [[Super User]], [[03 - Shell and Other Basics]]
