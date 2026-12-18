---
title: "Redirects"
parent: "[[03 - Shell and Other Basics]]"
status: sub-node
difficulty: medium
aliases:
  - "Redirects (stdin, stdout, stderr & File Descriptors)"
tags: [devops, linux, redirects, stdio, stdin, stdout, stderr, bash, pipes, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Redirects (`stdin`, `stdout`, `stderr` & File Descriptors)

**Parent:** [[03 - Shell and Other Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every Linux process talks to the world through numbered **file descriptors (FDs)**: **`0` = stdin** (input), **`1` = stdout** (normal output), **`2` = stderr** (errors). **Redirection** sends those streams to files, other commands, or nowhere. It's how you save output, log cron jobs, hide noise, feed data into programs, and build pipelines. Getting the details right (the **left-to-right order** of redirections, writing root-owned files with **`sudo tee`**, **here-documents**, and **pipes**) is fundamental to reliable scripts, cron jobs, systemd wrappers, and troubleshooting.

> [!abstract] What you will be able to do after this note
> - Explain stdin, stdout, stderr, and why errors are kept separate
> - Save output to files (overwrite or append), and capture or discard errors
> - Send **both** output and errors to one file, in the **correct order**
> - Chain commands with **pipes** (`|`) and split output with `tee`
> - Feed input from files, here-documents, and here-strings
> - Write root-owned files correctly (`sudo tee`)
> - Avoid the classic data-destroying mistakes
> - Log cron jobs and scripts properly on **RHEL and Ubuntu**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Use input-output redirection (`>`, `>>`, `\|`, `2>`, etc.)*. Also used constantly in tasks like "save the output of X to file Y" and *use grep and regular expressions to analyze text* |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: System Management and Scripting: redirection, pipes, `tee`, `xargs` |
> | **LPIC-1 (v5.0)** | **103.4** Use streams, pipes and redirects. Topics: `>`, `>>`, `<`, `<<`, `2>`, `2>&1`, `&>` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> RHCSA tasks often say *"save the output to /root/something.txt"*. The checker compares that file's content, so **get the redirection exactly right**: the correct file, no extra error messages mixed in (unless asked), and `>` vs `>>` as appropriate. Always `cat` the file afterwards to confirm.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/redir && cd ~/lab/redir
cat > both.sh <<'EOF'
#!/bin/bash
echo "this is normal output (stdout)"
echo "this is an error message (stderr)" >&2
EOF
chmod +x both.sh
./both.sh
```
You'll see **both** lines on screen. They look identical, but they arrive through **different channels**, and the rest of this note is about controlling each one.

---

## 1. The Three Standard Streams

> [!model] Mental model: three numbered sockets, rewired before the command starts
> Every process starts with three open file descriptors: 0 (stdin), 1 (stdout) and 2 (stderr), all connected to your terminal by default. Redirections **rewire** those sockets before the program runs, strictly **left to right**. That order is why `> file 2>&1` captures both streams but `2>&1 > file` does not: in the second case, stderr was pointed at the terminal before stdout moved.

```text
                         ┌─────────────────────────┐
   stdin  (FD 0) ───────►│                         │───────► stdout (FD 1)  normal output
   (keyboard / < file)   │     Linux process       │
                         │  (e.g. grep / rsync)    │───────► stderr (FD 2)  errors / diagnostics
                         └─────────────────────────┘
       By default, all three are connected to your TERMINAL.
```

| Stream | FD | Default | Used for |
| :--- | :--- | :--- | :--- |
| **stdin** | 0 | Keyboard | Input data |
| **stdout** | 1 | Terminal | Normal results (file lists, JSON, reports) |
| **stderr** | 2 | Terminal | Errors, warnings, progress messages |

**Why two output streams?** You can send **clean data** to a file or another command, while **errors** still reach your screen (or a separate error log):
```bash
find /etc -name "*.conf" > conf-files.txt
# "Permission denied" messages still appear on screen; conf-files.txt contains only real results
```

**Practice:**

Do these in `~/lab/redir` on **both** VMs.

- [ ] Run `find /etc -name '*.conf' > conf.txt` as a normal user, then `2>/dev/null`, then `2> find-errors.txt`, and compare

---

## 2. Output Redirection: Saving to Files

```bash
cd ~/lab/redir
ls -l /etc/hosts > out.txt          # >  stdout to file: CREATE or OVERWRITE
date >> out.txt                     # >> stdout to file: APPEND
cat out.txt

./both.sh > out.txt                 # only stdout goes to the file; the error still shows on screen
./both.sh 2> err.txt                # only stderr goes to the file; normal output shows on screen
./both.sh > out.txt 2> err.txt      # split: each stream to its own file
./both.sh 2>> err.txt               # append errors
./both.sh 2> /dev/null              # DISCARD errors (/dev/null swallows everything)
./both.sh > /dev/null               # discard normal output, see only errors
```

> [!danger] `>` overwrites without asking
> `cmd > important.txt` **empties the file first**, before the command even runs. Use `>>` to add to a file. In your interactive shell, `set -o noclobber` makes `>` refuse to overwrite existing files (`>|` forces it). See [[Creating & Deleting Files / Dirs]].

> [!warning] Don't hide errors blindly
> `2> /dev/null` is great for known noise (e.g. "Permission denied" from `find`), but it also hides **real** problems. In scripts and cron jobs, send errors to a **log** instead of throwing them away.

### Small but useful details
- The redirection can go **anywhere** on the line: `> out.txt ls -l` works the same as `ls -l > out.txt`. Convention is at the end.
- `> file` with **no command** creates or empties a file (see [[Creating & Deleting Files / Dirs]]).
- If the target directory doesn't exist or isn't writable, the command **doesn't run at all**: `bash: /nope/out.txt: No such file or directory`.
- `1>` is the same as `>`; `0<` is the same as `<`. The number is the FD being redirected.

**Practice:**

- [ ] Run `./both.sh > out.txt`, `./both.sh 2> err.txt`, and `./both.sh > out.txt 2> err.txt`, and check which line lands where

---

## 3. Sending Output AND Errors to One File

| Operator | Effect | Portability |
| :--- | :--- | :--- |
| **`> file 2>&1`** | stdout to file, then stderr to **the same place as stdout** | **POSIX**: works in every shell, including `/bin/sh` and cron |
| **`>> file 2>&1`** | Same, appending | POSIX |
| **`&> file`** | Bash shorthand for `> file 2>&1` | **Bash only** |
| **`&>> file`** | Bash shorthand for `>> file 2>&1` | Bash 4+ only |

```bash
./both.sh > all.txt 2>&1
cat all.txt        # both lines
./both.sh &> all.txt     # same thing, in Bash
```

Read `2>&1` as **"make FD 2 point to wherever FD 1 points right now"**. The `&` means "a file descriptor, not a file named `1`". (`2>1` would create a file called `1`!)

### 3.1 Why order matters: `> file 2>&1` vs. `2>&1 > file`

Redirections are processed **left to right**:

- ✓ **CORRECT:** `command > output.log 2>&1`
  1. `> output.log`: FD 1 (stdout) now points to `output.log`
  2. `2>&1`: FD 2 copies FD 1's **current** target → `output.log`. **Both go to the file.**
- ✗ **WRONG (classic bug):** `command 2>&1 > output.log`
  1. `2>&1`: FD 2 copies FD 1's current target, which is **the terminal**
  2. `> output.log`: *then* FD 1 moves to the file. **Errors still print on screen**, and they're missing from the log.

```bash
./both.sh 2>&1 > wrong.txt     # the error line still appears on screen
cat wrong.txt                  # only the normal line
```

> [!example] Mental model: arrows are copied, not linked
> `2>&1` doesn't create a permanent link between 2 and 1. It **copies where 1 points at that moment**. Changing 1 afterwards doesn't move 2.

> [!danger] Ubuntu gotcha: `&>` in `/bin/sh` scripts and **crontabs**
> Cron runs each crontab line with **`/bin/sh`**. On **Ubuntu**, `/bin/sh` is **dash**, which doesn't understand `&>`. It reads `cmd &> file` as **`cmd &`** (run in the background) followed by **`> file`** (create an empty file). Your job's output is **not** logged, and nothing warns you. On **RHEL**, `/bin/sh` is Bash, so it "works", and the same crontab silently breaks when moved to Ubuntu.
> **Rule: in crontabs and `#!/bin/sh` scripts, always write `>> file 2>&1`.**

---

> [!lab] Lab `redirect-streams`: Split and merge output and errors
> `/root/practice/noisy.sh` prints three normal lines and three errors. With one run, send the normal lines to `out.log` and the errors to `err.log`. Then run it twice more, appending both streams to `all.log` each time (12 lines in the end). All files in `/root/practice`.
>
> ```bash
> lab setup redirect-streams
> lab shell
> lab check redirect-streams
> ```
>
> - [ ] Lab `redirect-streams` passed

**Practice:**

- [ ] Reproduce the **wrong order** (`2>&1 > wrong.txt`) and explain the result in your own words
- [ ] Try `2>1` and find the file named `1` (then delete it)
- [ ] Use `>` vs. `>>` three times on the same file and check with `cat`
- [ ] **Ubuntu:** add a crontab line using `&> /tmp/cron-amp.log` and see that the log stays empty; remove it afterwards. (On RHEL, the same line works.)

Try it: type a command with redirections and see where each file descriptor points after every step, left to right.

```explore redirect
```

## 4. Pipes: Connecting Commands (`|`)

A **pipe** sends the **stdout** of one command into the **stdin** of the next. This is the heart of the Linux "small tools combined" approach.

```bash
ls -l /etc | less                      # scroll long output
ps aux | grep sshd                     # filter
cat /etc/passwd | wc -l                # count lines
journalctl -u sshd | tail -20          # last 20 lines (Ubuntu: -u ssh)
sudo ss -tulpn | grep ':22 '           # is anything listening on port 22?
du -sh /var/* 2>/dev/null | sort -h | tail -5    # 5 biggest dirs in /var
```

> [!important] Pipes carry ONLY stdout
> Errors (stderr) **bypass** the pipe and go straight to your screen:
> ```bash
> ./both.sh | grep error          # finds nothing! The error line went to the terminal, not to grep
> ./both.sh 2>&1 | grep error     # merge stderr into stdout FIRST, then pipe
> ./both.sh |& grep error         # Bash 4+ shorthand for 2>&1 |
> nginx -t 2>&1 | grep -i emerg   # real example: nginx -t prints its results on stderr
> ```

### 4.1 `tee`: see it AND save it

`tee` copies its input to a file **and** to stdout, like a T-junction in a pipe:
```bash
./both.sh 2>&1 | tee run.log           # watch on screen + save (overwrite)
./both.sh 2>&1 | tee -a run.log        # watch + append
dnf check-update | tee updates.txt | wc -l    # save the full list, and also count it
```
This is the go-to pattern for long-running commands where you want a record: upgrades, migrations, `rsync`.

### 4.2 Pipelines and exit codes

`$?` after a pipeline holds the exit code of the **last** command only:
```bash
false | true; echo $?          # 0   ← the failure of 'false' is hidden!
set -o pipefail                # in scripts: the pipeline fails if ANY command fails
false | true; echo $?          # 1
echo "${PIPESTATUS[@]}"        # Bash: exit codes of every command in the last pipeline
```
This is why scripts use `set -euo pipefail` (see [[17 - Shell Programming]]).

### 4.3 `xargs`: turn output into arguments

Some commands don't read stdin; they want **arguments**. `xargs` converts one to the other:
```bash
find /tmp -name '*.tmp' -mtime +7 | xargs ls -l
find /tmp -name '*.tmp' -mtime +7 -print0 | xargs -0 rm -f     # safe with spaces in names
```
More on this in [[05 - Text Processing|05 - Text Processing]].

---

> [!lab] Lab `redirect-pipeline`: Top talkers from an access log
> From `/root/practice/access.log`, write the three client IPs with the most requests to `/root/practice/top3.txt`: one per line, the count first, busiest first. One pipeline, no editor.
>
> ```bash
> lab setup redirect-pipeline
> lab shell
> lab check redirect-pipeline
> ```
>
> - [ ] Lab `redirect-pipeline` passed

**Practice:**

- [ ] `./both.sh | grep error` (no match) vs. `./both.sh 2>&1 | grep error` vs. `./both.sh |& grep error`
- [ ] `./both.sh 2>&1 | tee -a run.log`, run twice, then `cat run.log`
- [ ] `false | true; echo $?`, then `set -o pipefail` and repeat; check `${PIPESTATUS[@]}`. Run `set +o pipefail` afterwards
- [ ] Build a pipeline that shows the 5 largest items in `/var/log`: `sudo du -sh /var/log/* | sort -h | tail -5`

## 5. Input Redirection: Feeding Data In

| Operator | Effect | Example |
| :--- | :--- | :--- |
| **`< file`** | File contents → the command's stdin | `mysql -u root app_db < /tmp/schema.sql` |
| **`<< EOF`** | **Here-document**: multiple lines → stdin | config generation (section 6) |
| **`<<< "text"`** | **Here-string**: one string → stdin (Bash) | `bc <<< "1024 * 64"`, `jq .status <<< "$JSON"` |

```bash
wc -l /etc/passwd        # 42 /etc/passwd    ← wc knows the file name
wc -l < /etc/passwd      # 42                ← wc only sees a stream (handy in scripts)

sort < names.txt > sorted.txt       # input and output redirection together
grep -c bash <<< "$(cat /etc/passwd)"
read -r first rest <<< "hello big world"; echo "$first"   # hello
```

**Practice:**

- [ ] Compare `wc -l /etc/passwd` with `wc -l < /etc/passwd`
- [ ] Use `bc <<< "2^10"` and `read -r a b <<< "one two"; echo "$b"`
- [ ] Create `names.txt` with a few unsorted names and run `sort names.txt > names.txt`. It's empty! Recreate it and use `sort -o names.txt names.txt`

---

## 6. Here-Documents (`<<EOF` vs. `<<'EOF'`)

Here-documents let you write multi-line content (configs, scripts, SQL) inline, without fragile `echo -e` escaping. The delimiter (`EOF` is a convention; any word works) marks the end.

```bash
# 1. QUOTED delimiter (<<'EOF'): NO expansion. $VAR and $(...) stay literal.
#    Use this for nginx configs, systemd units, scripts: anything containing '$'.
cat <<'EOF' > ~/lab/redir/app.conf
server {
    listen 80;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;          # $host is kept literally for nginx
        proxy_set_header X-Real-IP $remote_addr;
    }
}
EOF

# 2. UNQUOTED delimiter (<<EOF): variables and commands ARE expanded (a template)
cat <<EOF > ~/lab/redir/motd.txt
Welcome to $(hostname) - Environment: ${APP_ENV:-production}
Generated on $(date +%F)
EOF
cat ~/lab/redir/motd.txt
```

> [!warning] The closing delimiter must be alone, at the start of the line
> `EOF` must be on its own line with **no leading spaces and no trailing spaces**. Indented here-docs (e.g. copied from an indented list in your notes, or inside an `if` block) silently fail: the shell keeps reading, waiting for `EOF`, and your prompt turns into `>`. Press `Ctrl+C` and fix the indentation.
> `<<-EOF` allows the body and terminator to be indented with **tabs only** (not spaces).

Here-docs also feed interactive tools in scripts:
```bash
sudo -u postgres psql <<'SQL'
SELECT now();
SQL

ftp -n server <<'EOF'      # legacy automation you may still find in old scripts
user anonymous x
ls
bye
EOF
```

---

> [!lab] Lab `redirect-heredoc`: A here-document that keeps $ literal
> Create `/root/practice/greet.sh` with a here-document (no editor), executable, whose second line is exactly `echo "Hello $USER, today is $(date +%A)"`, so that it greets whoever runs it on the day they run it. The shell must not expand `$USER` or `$(date)` while writing the file.
>
> ```bash
> lab shell
> lab check redirect-heredoc
> ```
>
> - [ ] Lab `redirect-heredoc` passed

**Practice:**

- [ ] Write a here-doc with `<<'EOF'` and one with `<<EOF`, both containing `$HOME` and `$(date)`, and compare the results
- [ ] Indent the closing `EOF` by two spaces and observe the `>` prompt; recover with `Ctrl+C`

## 7. Production Gotchas You Will Run Into at Work

### 7.1 The `sudo` redirection trap

```bash
sudo echo "vm.max_map_count=262144" > /etc/sysctl.d/99-elastic.conf
# bash: /etc/sysctl.d/99-elastic.conf: Permission denied
```
**Why it fails:** your **own shell** opens `> /etc/...` **before** `sudo` runs, with your unprivileged permissions. `sudo` only elevates `echo`.

**Standard solutions:**
```bash
# A: pipe into 'sudo tee' (-a to append; > /dev/null hides tee's copy on screen)
echo "vm.max_map_count=262144" | sudo tee /etc/sysctl.d/99-elastic.conf > /dev/null
echo "extra line" | sudo tee -a /etc/sysctl.d/99-elastic.conf > /dev/null

# B: multi-line here-doc into 'sudo tee' (delimiter at column 0!)
sudo tee /etc/docker/daemon.json > /dev/null <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "50m", "max-file": "3" }
}
EOF

# C: run the whole thing, redirection included, as root
sudo bash -c 'echo "vm.max_map_count=262144" > /etc/sysctl.d/99-elastic.conf'

# D: reading a root-only file works fine, because sudo runs the READING command
sudo cat /var/log/secure | grep sshd       # RHEL (Ubuntu: /var/log/auth.log)
sudo grep sshd /var/log/secure             # simpler
```

> [!note] `tee` is not atomic
> `tee` empties the target file and then writes it. A service reading the file at that exact moment could see it empty or half-written. For live configs, write to a temp file and `mv` it into place (see [[Moving Files / Directories]]).

### 7.2 Never read and write the same file in one command

```bash
sort hosts.txt > hosts.txt          # ✗ hosts.txt is now EMPTY
grep -v old hosts.txt > hosts.txt   # ✗ same: data lost
```
The shell **truncates** `hosts.txt` to 0 bytes **before** `sort` even starts reading. Safe alternatives:
```bash
sort hosts.txt > hosts.txt.tmp && mv hosts.txt.tmp hosts.txt   # temp file + mv
sort -o hosts.txt hosts.txt                                     # sort's -o handles this safely
sed -i '/old/d' hosts.txt                                       # tools with in-place editing
grep -v old hosts.txt | sponge hosts.txt                        # 'sponge' (moreutils) soaks up all input first
```
(`moreutils`: `sudo apt install moreutils`; on RHEL it's in **EPEL**.)

### 7.3 Logging cron jobs (and why cron output "disappears")

Cron captures a job's output and tries to **email** it to the user (or `MAILTO`). On most servers there's no mail system, so the output is **thrown away**. You'll see `(CRON) info (No MTA installed, discarding output)` in the logs. **Always redirect explicitly:**
```bash
# crontab -e
30 2 * * * /usr/local/bin/backup.sh >> /var/log/backup.log 2>&1
```
And remember: `>> file 2>&1`, **never** `&>` in crontabs (section 3).

### 7.4 systemd services: output already goes to the journal

Don't add redirections inside `ExecStart=`. They don't work there anyway, because systemd doesn't run commands through a shell. A service's stdout and stderr are **captured by the journal automatically**:
```bash
journalctl -u myapp -f                   # follow the service's output
```
If you really need a file, use `StandardOutput=append:/var/log/myapp.log` (and `StandardError=`) in the unit. See [[09 - Service Management (systemd)]].

From your own scripts, send messages to the system log with **`logger`**:
```bash
logger -t backup "Backup finished OK"     # appears in journalctl and /var/log/messages (RHEL) or /var/log/syslog (Ubuntu)
journalctl -t backup
```

### 7.5 Write errors to stderr in your own scripts

```bash
echo "ERROR: config file missing" >&2     # >&2 = to stderr
exit 1
```
That way `./script.sh > result.txt` captures only real results, and error messages still reach the person running it (or the error log).

### 7.6 Process substitution: compare outputs without temp files (Bash)

`<(command)` makes a command's output look like a **file name**:
```bash
diff <(sort file1.txt) <(sort file2.txt)
diff -u <(ssh web-01 cat /etc/nginx/nginx.conf) <(ssh web-02 cat /etc/nginx/nginx.conf)
diff <(rpm -qa | sort) <(ssh other-host rpm -qa | sort)    # RHEL: package drift between hosts
diff <(dpkg -l | awk '{print $2}' | sort) <(ssh other dpkg -l | awk '{print $2}' | sort)   # Ubuntu
```
This is Bash-only (not available in `/bin/sh`/dash).

### 7.7 Quick port check without extra tools (Bash `/dev/tcp`)

On minimal servers without `nc`, `telnet`, or `nmap`:
```bash
timeout 3 bash -c '</dev/tcp/10.0.0.5/5432' && echo "port open" || echo "closed/filtered"
```
`/dev/tcp/HOST/PORT` is a Bash feature, not a real file. Redirecting from it opens a TCP connection. It's very handy when debugging firewalls (see `firewall-cmd` on RHEL, `ufw` on Ubuntu).

**Practice:**

- [ ] Try `sudo echo test > /etc/lab-redir.conf` (fails), then do it with `sudo tee`, then append with `sudo tee -a`; remove the file afterwards
- [ ] Use `diff <(sort file1) <(sort file2)` on two unsorted files
- [ ] Run `timeout 3 bash -c '</dev/tcp/127.0.0.1/22' && echo open` to check whether SSH is listening

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

Redirection is a **shell** feature, so it works the same in Bash on both. The differences come from the surrounding system:

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `/bin/sh` (used by cron and `#!/bin/sh`) | **bash** (in POSIX mode) | **dash**: no `&>`, `\|&`, `<<<`, `<( )`, `PIPESTATUS` |
| `cmd &> file` in a crontab | Works (but isn't portable) | **Silently broken**: backgrounds the command and creates an empty file |
| System log for `logger` messages | `/var/log/messages` | `/var/log/syslog` |
| Auth log (to `grep` from) | `/var/log/secure` | `/var/log/auth.log` |
| sshd unit name (`journalctl -u`) | `sshd` | `ssh` |
| Cron daemon log | `/var/log/cron`, `journalctl -u crond` | `/var/log/syslog`, `journalctl -u cron` |
| `moreutils` (`sponge`, `ts`, `pee`) | EPEL | `apt install moreutils` |

**Practice:**

- [ ] Run `logger -t lab "hello from redirects note"`, then find it with `journalctl -t lab` and in `/var/log/messages` (RHEL) or `/var/log/syslog` (Ubuntu)

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `echo -e "line1\nline2" > file` | Here-doc (`cat > file <<'EOF'`) or `printf 'line1\nline2\n' > file` | `echo -e` behaves differently in Bash, dash, and `/usr/bin/echo` |
| `sudo sh -c "echo ... > file"` everywhere | `... \| sudo tee file > /dev/null` | Clear, no nested-quoting headaches |
| Scripts logging with `>> /var/log/myscript.log` | `logger -t myscript` (journal), or systemd units that capture output automatically | Centralized, timestamped, rotation handled, shipped by log agents |
| Cron jobs mailing output to root | Explicit `>> log 2>&1`, **systemd timers** (output in the journal), or a monitoring/alerting check | No local mail on modern servers |
| `cmd > /dev/null 2>&1` on everything | Discard only known noise; log the rest | Silent failures are the hardest to debug |
| Temp files for every comparison | Process substitution `<( )` | Less clutter, no cleanup |
| `nohup cmd &` for long jobs | `tmux`/`screen`, or `systemd-run --unit=job cmd` (journal-logged, survives logout) | Recoverable sessions, proper logging |
| `cat file \| grep x` ("useless use of cat") | `grep x file` | One process fewer, and the error messages show the file name. Harmless, but you'll see reviewers point it out |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`>` instead of `>>`**: the file is wiped.
> 2. **`2>&1 > file`** (wrong order): errors still go to the screen.
> 3. **`2>1`** instead of `2>&1`: creates a file named `1`.
> 4. **Expecting `|` to pass errors**: use `2>&1 |` or `|&`.
> 5. **`sudo echo x > /etc/file`**: use `sudo tee`.
> 6. **`sort file > file`**: the file is emptied before reading.
> 7. **`&>` in crontabs or `#!/bin/sh` scripts on Ubuntu**: use `>> file 2>&1`.
> 8. **An indented here-doc terminator** (`  EOF`): the shell waits forever with a `>` prompt.
> 9. **Unquoted `<<EOF` when the content has `$`**: nginx variables, `$1` in scripts, and passwords with `$` get expanded or eaten. Use `<<'EOF'`.
> 10. **`2>/dev/null` hiding the actual problem** you're trying to debug.

**Practice:**

- [ ] Write a multi-line file containing literal `$` variables with `sudo tee /tmp/test.conf > /dev/null <<'EOF'`

---

## 11. Self-Check Questions

> [!question]- 1. What are FDs 0, 1, and 2?
> stdin (input), stdout (normal output), stderr (errors).

> [!question]- 2. What's the difference between `>` and `>>`?
> `>` creates or overwrites the file; `>>` appends to it.

> [!question]- 3. How do you discard only error messages?
> `2> /dev/null`.

> [!question]- 4. Why does `cmd 2>&1 > file` still print errors on the screen?
> Redirections are processed left to right. `2>&1` copies stdout's target at that moment (the terminal), and only then is stdout moved to the file.

> [!question]- 5. What does a pipe (`|`) pass to the next command, and how do you include errors?
> Only stdout. Use `2>&1 |` (or `|&` in Bash) to include stderr.

> [!question]- 6. What does `tee` do?
> It copies its input to a file (or several) **and** to stdout, so you can watch and save at the same time. `-a` appends.

> [!question]- 7. Why does `sudo echo x > /etc/file` fail, and what's the fix?
> The redirection is done by your non-root shell before `sudo` runs. Use `echo x | sudo tee /etc/file > /dev/null`.

> [!question]- 8. Why does `sort data.txt > data.txt` destroy the data?
> The shell truncates `data.txt` before `sort` reads it. Use a temp file and `mv`, `sort -o`, or `sponge`.

> [!question]- 9. What's the difference between `<<EOF` and `<<'EOF'`?
> Unquoted: variables and `$(...)` in the body are expanded. Quoted: the body is taken literally.

> [!question]- 10. Your crontab line `job &> /var/log/job.log` produces an empty log on Ubuntu but works on RHEL. Why?
> Cron uses `/bin/sh`. On Ubuntu that's dash, which reads `&>` as "run in background" plus `> file`. Use `>> /var/log/job.log 2>&1`.

> [!question]- 11. How do you make a pipeline fail if any command in it fails?
> `set -o pipefail` (and check `${PIPESTATUS[@]}` in Bash for each command's exit code).

> [!question]- 12. Where does a systemd service's output go?
> To the journal automatically: view it with `journalctl -u <service>`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> File descriptors beyond 0–2, buffering, and script-wide logging.

### A1. Redirection = `open()` + `dup2()`

The shell implements redirection before running the command: `> file` opens the file and duplicates that FD onto 1 (`dup2(fd, 1)`); `2>&1` duplicates FD 1 onto 2. The command itself never knows it was redirected. It just writes to FD 1 and FD 2. You can see each process's FDs in `/proc/<PID>/fd/` (see [[Directory Hierarchy Overview]]):
```bash
ls -l /proc/$$/fd          # your shell: 0, 1, 2 → /dev/pts/N (your terminal)
```
`/dev/stdin`, `/dev/stdout`, and `/dev/stderr` are symlinks to `/proc/self/fd/0`, `1`, and `2`. They're useful for tools that only accept file names: `some-tool --output /dev/stdout`.

### A2. Custom file descriptors and `exec`

```bash
exec 3> ~/lab/redir/custom.log      # open FD 3 for writing (for the rest of the script)
echo "to fd 3" >&3
exec 3>&-                           # close FD 3

exec 4< /etc/hosts                  # open FD 4 for reading
read -r first_line <&4
exec 4<&-

{ exec {fd}> /tmp/auto.log; echo "auto-assigned fd=$fd" >&"$fd"; }   # Bash picks a free FD number
```

**Swap stdout and stderr** (e.g. to pipe only errors):
```bash
./both.sh 3>&1 1>&2 2>&3 | grep error      # stderr goes into the pipe, stdout goes to the terminal
```

### A3. Log everything a script does, from inside the script

```bash
#!/bin/bash
set -euo pipefail
LOG=/var/log/myjob.log
exec > >(tee -a "$LOG") 2>&1          # from here on, ALL output → screen + log
# or, without the screen copy:  exec >> "$LOG" 2>&1
echo "$(date -Is) starting"
```
Variant with journal logging: `exec > >(logger -t myjob) 2>&1`.

### A4. Prevent overlapping cron runs with `flock` (FD-based locking)

```bash
# crontab: skip this run if the previous one is still going
*/5 * * * * flock -n /run/lock/sync.lock /usr/local/bin/sync.sh >> /var/log/sync.log 2>&1

# inside a script, using a file descriptor:
exec 9> /run/lock/myjob.lock
flock -n 9 || { echo "already running" >&2; exit 1; }
```
`flock` (from util-linux) is on both RHEL and Ubuntu. The lock is released automatically when FD 9 is closed (when the script exits).

### A5. Buffering: why `tail -f | grep | ...` seems stuck

When stdout is a **terminal**, programs flush output line by line. When it's a **pipe or file**, they buffer output in blocks (often 4–64 KB), so a downstream command sees nothing until a buffer fills:
```bash
tail -f /var/log/app.log | grep --line-buffered ERROR | while read -r l; do echo "ALERT: $l"; done
stdbuf -oL some-command | grep foo          # force line buffering for programs that use stdio
python3 -u script.py | tee out.log          # Python: unbuffered output
```

### A6. SIGPIPE: when the reader quits early

`yes | head -3` ends instantly: when `head` exits, `yes` gets **SIGPIPE** on its next write and dies. That's normal. In scripts with `set -o pipefail`, though, `cmd | head -1` can report failure (exit code 141 = 128 + SIGPIPE 13) because `cmd` was killed. If you hit that, handle exit code 141, or restructure (e.g. `awk 'NR==1'` reads all input).

### A7. Grouping commands for one redirection

```bash
{ date; uptime; df -h /; } > status.txt 2>&1      # current shell; note the spaces and the final ';'
( cd /etc && ls ) > etc-list.txt                  # subshell: the cd doesn't affect your shell
while read -r user _; do echo "user: $user"; done < <(who)     # loop reading a command's output
```
Prefer `done < <(cmd)` over `cmd | while ...` when the loop sets variables you need afterwards. With a pipe, the loop runs in a **subshell** and its variables vanish when it ends.

### A8. Named pipes (FIFOs)

```bash
mkfifo /tmp/mypipe
gzip -c < /tmp/mypipe > big.gz &     # reader waits
mysqldump app > /tmp/mypipe          # writer streams into gzip, with no temp file on disk
rm /tmp/mypipe
```
A FIFO shows up as type `p` in `ls -l` (see [[Basic Commands]]). It's used for streaming between processes that can't be joined by a simple `|`.

**Practice:**

- [ ] Run `ls -l /etc/hosts /nonexistent > out.log 2> err.log`, then merge both with `> all.log 2>&1`
- [ ] Add a crontab line `* * * * * echo "cron ran" >> /tmp/cron-redir.log 2>&1`, check it after a minute, then **remove it**

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| stdout to file (overwrite / append) | `cmd > f` · `cmd >> f` |
| stderr to file | `cmd 2> f` · append `2>> f` |
| Both to one file (portable) | `cmd > f 2>&1` · append `cmd >> f 2>&1` |
| Both, Bash shorthand | `cmd &> f` · `cmd &>> f` |
| Split streams | `cmd > out 2> err` |
| Discard | `> /dev/null` · errors `2> /dev/null` · all `> /dev/null 2>&1` |
| Pipe stdout | `cmd1 \| cmd2` |
| Pipe stdout + stderr | `cmd1 2>&1 \| cmd2` · Bash `cmd1 \|& cmd2` |
| Watch and save | `cmd 2>&1 \| tee -a log` |
| File as input | `cmd < f` |
| Multi-line input, literal | `cmd <<'EOF' ... EOF` |
| Multi-line input, with expansion | `cmd <<EOF ... EOF` |
| One string as input | `cmd <<< "text"` |
| Write a root file | `echo x \| sudo tee /etc/f > /dev/null` (`-a` append) |
| Edit "in place" safely | `cmd f > f.tmp && mv f.tmp f` · `sort -o f f` · `sponge f` |
| Print an error from a script | `echo "msg" >&2` |
| Cron-safe logging | `job >> /var/log/job.log 2>&1` |
| Compare two outputs | `diff <(cmd1) <(cmd2)` |
| Fail pipeline on any error | `set -o pipefail` |
| Send to syslog/journal | `logger -t tag "msg"` |

---

## Connections
- **Parent:** [[03 - Shell and Other Basics]]
- **Sibling Sub-Nodes:** [[Command Path]], [[Environment Variables]], [[Command Help]], [[Super User]]
- **Related Spine Notes:** [[05 - Text Processing|05 - Text Processing]], [[17 - Shell Programming]], [[01 - Navigation Basics]]
