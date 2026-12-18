---
title: "tail"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, tail, logs, follow, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# tail

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `tail` prints the **last part** of its input (the last 10 lines by default). For a sysadmin its superpower is **`tail -f`**: *follow* a log file and watch new lines appear live while you restart a service, reproduce a bug, or watch an attack. It is also how you skip a header (`tail -n +2`) and grab the newest entries of a huge log without loading it. On modern systemd machines, **`journalctl -f`** is the equivalent for the journal; `tail -f` remains essential for plain text logs under `/var/log`, application logs, and files not managed by journald.

> [!abstract] What you will be able to do after this note
> - Show the last N lines or bytes, or everything **from line N** (`-n`, `-n +N`, `-c`)
> - **Follow** logs live with `-f` and `-F` and understand the difference (log rotation!)
> - Follow several files, filter live output (`| grep --line-buffered`), and stop automatically
> - Pick the right log file on RHEL vs Ubuntu, and know when to use `journalctl -f` instead
> - Avoid traps: buffering, rotation, NFS, inotify limits

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Locate and interpret system log files and journals**; troubleshoot with live logs |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **3.1** Authentication, authorization, accounting. Topics: Log viewing and troubleshooting: `tail`, `head`, `journalctl`, `less` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters; **108.2** System logging. Topics: `tail` is named in the filters objective; following logs |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `tail -f` runs until you press **Ctrl+C**. Use it in a second terminal while you start/stop a service, so you can *see* why it fails. Also know `tail -n +2` (**skip the first line**), which surprises people because `+` changes the meaning from "last N" to "starting at line N".

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
seq 1 20 > numbers.txt
: > live.log                                                              # an empty file to "write logs" into
```

---

## 1. Basic Use

> [!model] Mental model: -f follows the file you opened, -F follows the name
> `tail -f` keeps reading the file it opened, even after log rotation renames it away, so it goes quiet while the application writes to a brand-new file with the old name. `tail -F` follows the **name**: when the file is replaced, it reopens it. For rotating logs, `-F` is almost always what you want.

```bash
tail access.log                    # last 10 lines
tail -n 3 access.log               # last 3 lines   (short form: tail -3 access.log)
tail -n +6 numbers.txt             # from line 6 to the END (so: 6 … 20): "+N" = START at line N
tail -n +2 data.csv                # everything except the header line
tail -c 100 file                   # last 100 bytes
tail -c +101 file                  # from byte 101 to the end
tail -n 2 a.log b.log              # several files, each with a "==> a.log <==" header
tail -q -n 2 a.log b.log           # no headers
echo -e "a\nb\nc" | tail -n 1      # works on stdin
```
| Option | Meaning |
| :--- | :--- |
| `-n N` (`-N`) | Last **N** lines (default 10) |
| **`-n +N`** | Start at line **N** and print to the end |
| `-c N` / `-c +N` | Last N bytes / from byte N |
| **`-f`** | **Follow**: keep the file open and print new data as it's appended |
| **`-F`** | Follow **by name**, and **retry** if the file is missing or replaced (`--follow=name --retry`) |
| `-q` / `-v` | Never / always print headers |
| `--pid=PID` | With `-f`, stop when process PID ends |
| `-s SEC` | Polling interval for `-f` (only when it can't use inotify) |

**Practice:**

- [ ] `tail`, `tail -n 3`, `tail -3` on `access.log`; `tail -n +6 numbers.txt` and explain `+`

---

## 2. Following Logs: `-f` vs. `-F`

```bash
sudo tail -f /var/log/messages               # RHEL: system log (Ubuntu: /var/log/syslog)
sudo tail -f /var/log/secure                 # RHEL auth log (Ubuntu: /var/log/auth.log)
sudo tail -F /var/log/nginx/access.log       # -F survives log rotation
sudo tail -n 0 -f /var/log/nginx/error.log   # -n 0: only NEW lines, don't show the last 10 first
sudo tail -f /var/log/nginx/access.log /var/log/nginx/error.log     # several files; headers show which one a line came from
```
Try it safely with your lab file (two terminals):
```bash
# Terminal 1:                      # Terminal 2:
tail -f live.log                   echo "first event"  >> live.log
                                   echo "second event" >> live.log      # Ctrl+C in terminal 1 to stop
```

**Rotation is the key difference.** `logrotate` renames `app.log` to `app.log.1` and creates a new `app.log`:
| | `tail -f` (follow the **file descriptor**) | **`tail -F`** (follow the **name**) |
| :--- | :--- | :--- |
| After rotation | Keeps reading the **old, renamed file** (`app.log.1`): you see nothing new | Notices the change, **reopens `app.log`** and continues |
| File missing at start | Error and exit | Waits until it appears (with `--retry`) |
| Use for | A file that never rotates; watching a specific file inode | **Long-running monitoring of log files** |
With `copytruncate`-style rotation, both versions notice the truncation and print `file truncated`.

### Follow and filter at the same time
```bash
sudo tail -F /var/log/nginx/access.log | grep --line-buffered ' 50[0-9] '      # only 5xx errors, live
sudo tail -F /var/log/secure | grep --line-buffered 'Failed password' | awk '{print $11}'    # live failed-login sources (mawk buffers: add fflush())
sudo tail -F /var/log/messages | grep -vi --line-buffered 'debug'
```
**`--line-buffered` matters**: without it `grep` collects output in blocks when writing into a pipe and you see nothing for a long time ([[stdout / stdin / stderr]] Section 5).

### Stop automatically
```bash
timeout 60 tail -F app.log | grep ERROR            # follow for one minute
tail -f app.log --pid=$(pgrep -n myapp)            # stop when myapp exits
tail -n 0 -f app.log | grep -m1 'started'          # exit as soon as the first match appears (grep -m1)
```

### The systemd journal equivalent
```bash
journalctl -f                          # follow the whole journal
journalctl -fu sshd                    # follow one unit
journalctl -f -p warning               # only warnings and worse
journalctl -n 50 --no-pager            # the last 50 entries, like tail -n 50
```
Use the journal for anything managed by systemd ([[Checking Service Logs]]); use `tail` for files.

**Practice:**

- [ ] Follow `live.log` in one terminal while appending lines from another; stop with Ctrl+C
- [ ] Simulate rotation: `tail -f live.log` in terminal 1; in terminal 2 `mv live.log live.log.1; echo new > live.log`. Observe `-f` stops, then repeat with `-F`
- [ ] Follow a service live: `journalctl -fu sshd` while restarting it from another terminal
- [ ] Filter a live log with `tail -F … | grep --line-buffered`, and compare with and without `--line-buffered`
- [ ] Use `timeout 20 tail -F …` and `tail --pid` so the command ends by itself
- [ ] Find on both RHEL and Ubuntu where the system, auth, and web-server logs live

---

## 3. Other Everyday Uses

```bash
tail -n 100 /var/log/messages | less            # review recent history
tail -n +2 users.csv | sort -t, -k2            # skip a header and sort the data
{ head -n 1 data.csv; tail -n +2 data.csv | sort; } > sorted.csv      # keep the header on top
tail -c 1 file | xxd                            # check whether a file ends with a newline (0a)
tail -n 20 ~/.bash_history
less +F /var/log/messages                       # like tail -f, but Ctrl+C lets you scroll back; F resumes following
ls -lt | tail -n +2 | head -n 5                 # newest entries without the "total" line
```

**Practice:**

- [ ] Skip a header: `tail -n +2` on a CSV and sort the rest, keeping the header on top
- [ ] `less +F` a log; press Ctrl+C to scroll, `F` to resume

---

## 4. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| System log | `/var/log/messages` | `/var/log/syslog` |
| Authentication log | `/var/log/secure` | `/var/log/auth.log` |
| Package manager log | `/var/log/dnf.log`, `/var/log/dnf.rpm.log` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |
| Boot / kernel | `journalctl -b`, `dmesg` | same, plus `/var/log/kern.log` |
| Web server logs | `/var/log/httpd/` (`access_log`, `error_log`) | `/var/log/apache2/` or `/var/log/nginx/` |
| Cron log | `/var/log/cron` | `grep CRON /var/log/syslog` |
| Reading root-only logs | `sudo` (or membership in `adm`/`systemd-journal` for the journal) | `sudo` (group `adm` can read many logs) |
| Plain-text logs present by default? | **Yes** (rsyslog) | Yes, on most images (rsyslog); journald is always there |
| SELinux denials | `sudo tail -f /var/log/audit/audit.log` · `ausearch -m avc -ts recent` | AppArmor: `journalctl -k -f \| grep DENIED` |

See [[Logs Location]] for the full map.

**Practice:**

- [ ] Follow `/var/log/secure` (RHEL) or `/var/log/auth.log` (Ubuntu) and generate a failed `ssh`/`sudo` login to see it appear

---

## 5. What You Will Stumble Upon at Work (Real-World Traps)

1. **`tail -f` stops showing new lines after log rotation** (it follows the renamed file). Use **`tail -F`**.
2. **Nothing appears when you pipe `tail -f` into `grep`/`awk`** because of buffering. Use `--line-buffered` and `fflush()`.
3. **`tail -f` on NFS/CIFS or some container overlays** may miss writes or lag (no inotify events). `tail` then falls back to polling (`-s` sets the interval), so output can lag; for important monitoring read the log on the host that writes it.
4. **inotify limits:** if `fs.inotify.max_user_instances`/`watches` is exhausted, `tail -f` falls back to polling and prints `inotify cannot be used`. Raise the limits ([[Boot Sequence & Kernel]] §7).
5. **Permissions:** `tail: cannot open '/var/log/secure' for reading: Permission denied`. Use `sudo`, or add yourself to the right group.
6. **Following a file that is replaced, not appended** (a config rewritten by a tool) works only with `-F`.
7. **`tail -n 1000000 | grep`** on a gigantic file is fine (`tail` seeks to the end), but `grep` over the whole file of a rotated log is better done on the specific rotated file or with `zgrep`.
8. **`+N` confusion:** `tail -n 5` is the last 5 lines; `tail -n +5` is *everything from line 5*.
9. **`tail -f` in a script never returns.** Use `timeout`, `--pid`, or `grep -m1` to end it.
10. **Containers:** logs go to the container's stdout: use `docker logs -f`, `podman logs -f`, `kubectl logs -f` instead of `tail -f` in the container.
11. **Journald doesn't write plain files:** if `/var/log/messages` is empty or missing on a minimal system, use `journalctl -f`.
12. **Huge, fast logs scroll too quickly to read.** Filter first (`grep`), or write to a file and read it with `less`.

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tail -f /var/log/messages` for a service | `journalctl -fu service` | Filters by unit, keeps structured metadata |
| `tail -f file` on rotating logs | `tail -F file` | Survives rotation |
| `tail -f \| grep` | `tail -F \| grep --line-buffered` | No buffering delay |
| `multitail` / `tail -f a b c` for many files | `journalctl -f`, centralized logging (Loki/ELK/rsyslog), `lnav` | Search, filter, correlate |
| `watch tail -n 5 file` | `tail -f`, or `watch -d` for changing output | Less flicker |
| `tail -f` in a container | `docker/podman/kubectl logs -f` | Reads the runtime's log stream |
| Looking at old compressed logs by unzipping | `zcat`/`zgrep`/`zless` | No temp files |
| `tail \| wc -l` to count recent errors | `journalctl --since '10 min ago' \| grep -c ERROR` | Time-based, not line-based |

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`tail -f` and then not noticing rotation** (use `-F`).
> 2. **Using `tail -n +N` when you meant "last N".**
> 3. **Forgetting `sudo`** for root-owned logs.
> 4. **Leaving `tail -f` running** in a script or forgotten tab.
> 5. **Following the wrong log** (`messages` vs `secure` vs the application's own log).
> 6. **Filtering a live stream without `--line-buffered`.**
> 7. **Reading only the last 10 lines** and missing the cause that appeared 50 lines earlier. Increase `-n`.
> 8. **Using `tail -f` on a binary file.**

---

## 8. Self-Check Questions

> [!question]- 1. What does `tail -n +5 file` print?
> Everything from line 5 to the end of the file.

> [!question]- 2. What does `tail -f` do and how do you stop it?
> Follows the file and prints new lines as they are appended; stop with Ctrl+C.

> [!question]- 3. What is the difference between `tail -f` and `tail -F`?
> `-f` follows the open file (it keeps reading the old file after rotation); `-F` follows the **name** and reopens it, and retries if the file is missing.

> [!question]- 4. Why does `tail -f log | grep x | awk …` show nothing for a long time?
> Buffering. Use `grep --line-buffered` and flush in awk.

> [!question]- 5. Which command follows a systemd unit's logs?
> `journalctl -fu unit`.

> [!question]- 6. Where do you find authentication failures on RHEL vs Ubuntu?
> RHEL: `/var/log/secure`; Ubuntu: `/var/log/auth.log` (both also via `journalctl`).

> [!question]- 7. How do you show only new lines when starting to follow?
> `tail -n 0 -f file`.

> [!question]- 8. How do you skip the header line of a CSV?
> `tail -n +2 file.csv`.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Better log viewers, rotation details, and polling.

### A1. Better tools than `tail -f`
```bash
less +F /var/log/messages        # Ctrl+C to scroll/search, F to follow again
lnav /var/log/nginx/             # colorized multi-file log navigator with SQL queries (package: lnav)
multitail a.log b.log            # split-screen tail (package: multitail)
```

### A2. How logrotate interacts with followers
`create` rotation renames the file and makes a new one (needs `-F` to follow); **`copytruncate`** copies and truncates in place (both `-f` and `-F` see the truncation, but a few lines can be lost); a `postrotate` signal (`systemctl reload nginx`) tells the service to reopen its log. See `/etc/logrotate.conf`, `/etc/logrotate.d/`.

### A3. Following across hosts
```bash
ssh web01 'sudo tail -F /var/log/nginx/error.log'                         # one host
for h in web01 web02; do ssh -n "$h" 'sudo tail -F /var/log/app.log' | sed "s/^/$h: /" & done; wait   # several, labelled
```
For more than a handful of hosts use **centralized logging** (rsyslog forwarding, Loki, ELK, journal remote).

### A4. Polling vs inotify
`tail -f` uses inotify to avoid polling. On filesystems without it (NFS, some FUSE), GNU tail polls (`-s`) and may lag. Check with `strace -e trace=inotify_add_watch tail -f file`.

### A5. Windows of time instead of lines
`journalctl --since '10 min ago' --until now` or `awk -v t="$(date -d '10 minutes ago' '+%H:%M')" '$0 ~ ...'` is a better "recent" than "last N lines" when log volume varies.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Last 10 / N lines | `tail file` · `tail -n N file` |
| From line N to end | `tail -n +N file` |
| Skip the header | `tail -n +2 file` |
| Last N bytes | `tail -c N file` |
| Follow | `tail -f file` |
| Follow through rotation | `tail -F file` |
| Only new lines | `tail -n 0 -f file` |
| Several files | `tail -f a b` · `tail -q …` (no headers) |
| Live filter | `tail -F f \| grep --line-buffered pat` |
| Stop by itself | `timeout 60 tail -F f` · `tail -f f --pid=PID` |
| Journal | `journalctl -f` · `-fu UNIT` · `-n 50` |
| Scrollable follow | `less +F file` |
| RHEL / Ubuntu logs | `/var/log/messages`, `secure` / `syslog`, `auth.log` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[head]], [[grep]], [[wc]], [[pipe]], [[tee]]
- **Related Spine Notes:** [[Logs Location]], [[Checking Service Logs]], [[03 - Shell and Other Basics]]
