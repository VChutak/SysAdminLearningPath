---
title: "Cron Jobs"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
aliases:
  - "Cron"
  - "Cron, at & systemd Timers"
tags: [devops, linux, rhcsa, linux-plus, cron, crontab, at, systemd-timer, scheduling, automation, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Cron Jobs (`crontab`, `/etc/cron.d`, `at` & systemd Timers)

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Almost every server runs jobs nobody is watching: backups, log rotation, certificate renewal, report generation, cleanups. Three tools schedule them: **cron** (recurring, universal, 40+ years old), **`at`** (one-off, "run this once later") and **systemd timers** (modern, logged, integrated with services). You must be able to **read** a crontab, **write** one, **debug** a job that "doesn't run", and know **when to pick a timer instead**.

> [!abstract] What you will be able to do after this note
> - Read and write the **five time fields** of a crontab line, including `*/5`, ranges, lists and `@daily`-style shortcuts
> - Tell a **user crontab** from `/etc/crontab`, `/etc/cron.d/` and the `cron.daily/hourly/…` directories
> - Explain why a job works in your shell but **fails under cron** (the tiny environment) and fix it
> - Avoid the classic traps: unescaped `%`, `crontab -r`, overlapping runs, silent failures
> - Schedule a one-off job with **`at`**
> - Write a **systemd `.service` + `.timer`** pair, validate it, and check when it fires next
> - Control who may use cron (`cron.allow` / `cron.deny`) and read the cron logs on RHEL and Ubuntu

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Schedule tasks using `at`, `cron` and systemd timer units** (RHEL 10 wording; RHEL 9 named only `at` and `cron`): user and system cron jobs, one-off `at` jobs, and a `.timer` + `.service` pair written by hand |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **2.5** systemd. Topics: **Automate and schedule jobs**: `cron`, `crontab`, `at`, `systemd` timers, access control files |
> | **LPIC-1 (v5.0)** | **107.2** Automate system administration tasks by scheduling jobs. Topics: `crontab`, `/etc/cron.*`, `at`, `anacron`, `cron.allow`/`cron.deny`, systemd timers |
> | **LFCS** | Operations Deployment: Manage or schedule jobs for executing commands |

> [!warning] Exam tip
> Memorise the field order: **minute hour day-of-month month day-of-week** (`m h dom mon dow`). Know the three places a job can live (`crontab -e`, `/etc/crontab` + `/etc/cron.d/`, `/etc/cron.daily/` etc.) and that **only the system files have a 6th "user" field**. Know `crontab -l/-e/-r`, `crontab -u USER`, `at`/`atq`/`atrm`, and `cron.allow`/`cron.deny`. On RHEL 10, expect both kinds of task: "create a cron job for user X that runs a command at HH:MM every weekday" **and** "create a systemd timer that runs a script daily at HH:MM", written by hand with a correct `OnCalendar=` (check it with `systemd-analyze calendar`). Section 8.8 has worked exam-style tasks.

---

## 0. Set Up a Practice Area (No Root Needed)

You can learn cron as a normal user. Your crontab is private and harmless.
```bash
mkdir -p ~/cronlab && cd ~/cronlab

# 1. Is cron running? (service is "cron" on Ubuntu, "crond" on RHEL)
systemctl status cron  2>/dev/null | head -3     # Ubuntu
systemctl status crond 2>/dev/null | head -3     # RHEL

# 2. Install a first job: write the time every minute
( crontab -l 2>/dev/null; echo '* * * * * date >> $HOME/cronlab/tick.log' ) | crontab -
crontab -l                                       # confirm it is stored

# 3. Wait one to two minutes, then look
sleep 70; cat ~/cronlab/tick.log

# 4. Clean up when done
crontab -r                                       # removes YOUR WHOLE crontab (see Section 6)
```
> [!tip] Lab safety
> `( crontab -l; echo 'new line' ) | crontab -` **appends** to your existing crontab. Never run `echo '...' | crontab -` on its own: it **replaces** everything.

If `crontab -l` says `no crontab for <user>`, you simply have none yet. That is normal, not an error.

---

## 1. The Three Schedulers (Choose the Right One)

> [!model] Mental model: cron wakes up every minute and asks: does any line match now?
> The cron daemon wakes once a minute, compares the current time with the five time fields of every crontab line, and runs each line that matches. It runs the command with a **tiny environment** (short `PATH`, no profile, no terminal) and sends any output to mail, or nowhere. That is why a job that works in your shell fails under cron: give it full paths and redirect its output to a log.

```flow
dir: right
title: What cron does every minute
wake up | at :00 seconds
->
compare each line | minute hour dom month dow
-> match
run with /bin/sh | tiny PATH, no terminal
->
output | mailed, or lost unless redirected
```

| Tool | Use it for | Strength | Weakness |
| :--- | :--- | :--- | :--- |
| **cron** | Recurring jobs at fixed clock times | Everywhere, simple, one line per job | Tiny environment, output mailed or lost, skips jobs when the machine is off |
| **anacron** | Daily/weekly/monthly jobs on machines that are **not always on** (laptops) | Runs missed jobs at next boot | Only day-granularity |
| **`at`** | **One-off** job later ("reboot at 23:00", "run this once tomorrow") | Trivial for a single task | Not recurring, not for production pipelines |
| **systemd timer** | Recurring or one-off jobs that need logging, dependencies, limits | `journalctl`, `Persistent=`, `RandomizedDelaySec=`, resource limits | Two files per job, more to learn |

> [!note] Mental model
> **cron** = "at this clock time, run this shell line".
> **systemd timer** = "at this time, *start this service unit*". The timer only triggers; the **service** does the work, so you get all service tooling (`systemctl status`, `journalctl -u`, `Restart=`, sandboxing).

> [!tip] Cron is not going away: learn both
> New jobs on systemd hosts are usually written as **timers**, and distributions ship their own housekeeping as timers (`systemctl list-timers` on RHEL 10 or Ubuntu shows `logrotate.timer`, `fstrim.timer`, `dnf-makecache.timer` and others). But **cron is still everywhere**: existing servers, vendor software that installs `/etc/cron.d/` files, containers and minimal images without systemd, other Unix systems, and teams that prefer one readable line per job. A working sysadmin reads and writes both, and the RHEL 10 RHCSA tests both.
>
> | Choose cron when | Choose a timer when |
> | :--- | :--- |
> | The job is one line and the host already uses cron | You need logs in the journal and an exit status to alert on |
> | You are editing an existing crontab or a vendor's `/etc/cron.d/` file | Missed runs must catch up after downtime (`Persistent=true`) |
> | There is no systemd (containers, BSD, old appliances) | You need dependencies (network, mounts), resource limits or sandboxing |
> | A user needs a quick personal job and has no linger set up | Many servers share a schedule and need jitter (`RandomizedDelaySec=`) |

**Practice:**

- [ ] Convert one of your cron jobs into a timer and compare: where its output goes, and what `systemctl list-timers` shows

---

## 2. Reading a Crontab Line

```
┌───────────── minute        (0-59)
│ ┌─────────── hour          (0-23)
│ │ ┌───────── day of month  (1-31)
│ │ │ ┌─────── month         (1-12 or jan..dec)
│ │ │ │ ┌───── day of week   (0-7, 0 and 7 = Sunday, or sun..sat)
│ │ │ │ │
* * * * *  command to run
```

| Symbol | Meaning | Example | Runs |
| :--- | :--- | :--- | :--- |
| `*` | every value | `* * * * *` | every minute |
| `,` | list | `0,30 * * * *` | at :00 and :30 |
| `-` | range | `0 9-17 * * *` | on the hour, 09:00 to 17:00 |
| `/` | step | `*/15 * * * *` | every 15 minutes |
| `-` + `/` | stepped range | `0 8-18/2 * * *` | 08, 10, 12, 14, 16, 18 |

Try it: type a schedule (or pick an example) to see it in plain English and the next five times it would fire.

```explore cron
```

### Worked examples to read aloud

| Crontab time | In plain English |
| :--- | :--- |
| `30 2 * * *` | Every day at 02:30 |
| `0 */4 * * *` | Every 4 hours, on the hour (00, 04, 08…) |
| `15 10 * * 1-5` | 10:15 on weekdays (Mon to Fri) |
| `0 0 1 * *` | Midnight on the 1st of every month |
| `0 22 * * sun` | Sundays at 22:00 |
| `*/5 9-17 * * 1-5` | Every 5 minutes during working hours on weekdays |
| `0 3 1 1 *` | 03:00 on 1 January |

### Shortcuts (`@` nicknames)

| Nickname | Equivalent | Note |
| :--- | :--- | :--- |
| `@reboot` | once at cron start-up | Works on both families; see Section 9 for its limits |
| `@hourly` | `0 * * * *` | |
| `@daily` / `@midnight` | `0 0 * * *` | |
| `@weekly` | `0 0 * * 0` | Sunday 00:00 |
| `@monthly` | `0 0 1 * *` | |
| `@yearly` / `@annually` | `0 0 1 1 *` | |

> [!failure] Common mistakes in the time fields
> - **Day-of-month AND day-of-week both set = OR, not AND.** `0 9 1 * mon` runs on the **1st of the month AND every Monday**, not "the first Monday". To get "first Monday", run daily and test inside the script: `[ "$(date +\%d)" -le 7 ]` (note the `\%`, see Section 4).
> - `*/90 * * * *` is **not** "every 90 minutes". Steps restart each hour, so it fires at minute 0 only. For odd intervals use a systemd timer (`OnUnitActiveSec=90min`).
> - `* 3 * * *` runs **every minute** during the 03:00 hour (60 times). You almost certainly wanted `0 3 * * *`.
> - Cron has **no seconds**. Anything faster than once a minute needs a different design (a daemon, or a timer with `OnUnitActiveSec=`).
> - Month and weekday **names** (`jan`, `mon`) work, but ranges of names (`mon-fri`) are fine while lists mixed with ranges can be rejected on some implementations. Numbers always work.

### A tiny teaching test

Cron refuses a crontab it can't parse. I tested this on Ubuntu 24.04:
```bash
printf '* * * * echo hi\n'      > bad;  crontab bad    # only 4 time fields
# "bad":0: bad day-of-week
# errors in crontab file, can't install.
printf '61 * * * * echo hi\n'   > bad2; crontab bad2   # minute out of range
# "bad2":0: bad minute
# errors in crontab file, can't install.
```
This is why you should **edit with `crontab -e`** (it validates on save) and never copy a file straight into `/var/spool/cron/`.

---

## 3. Where Cron Jobs Live (Five Places)

| # | Location | Who owns it | Has a **user** field? | Edited with |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **User crontab**: `/var/spool/cron/crontabs/USER` (Ubuntu) or `/var/spool/cron/USER` (RHEL) | That user | **No** | `crontab -e` only |
| 2 | **`/etc/crontab`** | root | **Yes** | a text editor |
| 3 | **`/etc/cron.d/*`** | packages and admins | **Yes** | a text editor (**preferred for system jobs**) |
| 4 | **`/etc/cron.hourly/`, `daily/`, `weekly/`, `monthly/`** | root | n/a (they are **scripts**, not crontab lines) | drop an executable script in |
| 5 | **`anacron`** (`/etc/anacrontab`) | root | n/a | text editor |

> [!warning] Never edit files in `/var/spool/cron/` directly
> Always use `crontab -e`. It checks syntax and tells the daemon to reload. Hand-edited spool files can be silently ignored.

### 3.1 User crontab (the one you will use most)

```bash
crontab -e            # edit YOUR crontab (opens $EDITOR, validates on save)
crontab -l            # list it
crontab -r            # delete it ENTIRELY, no confirmation (Section 6)
crontab -i -r         # same but asks "are you sure?"
sudo crontab -u alice -e     # edit another user's crontab
sudo crontab -u alice -l
```
No user field: the job runs **as the user who owns the crontab**.
```cron
# m  h  dom mon dow  command
30 2 * * *  /home/alice/bin/backup.sh >> /home/alice/backup.log 2>&1
```

### 3.2 `/etc/crontab` and `/etc/cron.d/` (system jobs)

Same syntax **plus a sixth field: the user**:
```cron
# /etc/cron.d/nightly-report      <- file name: letters, digits, _ and - only
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
MAILTO=ops@example.com

# m  h  dom mon dow  USER   command
15 1 * * *  reportbot  /usr/local/bin/nightly-report.sh
```
Rules I tested on Ubuntu 24.04 (cron 3.0pl1) by dropping four files in `/etc/cron.d/`:

| File | Result | Why |
| :--- | :--- | :--- |
| `myjob` | **ran** | clean name, has user field |
| `my.job` | **ignored** | a dot in the name |
| `withsh.sh` | **ignored** | a dot in the name (so `.sh` / `.conf` suffixes break it) |
| `nouser` (no user field) | **did not run** | the first word after the time was parsed as the user |

> [!failure] "My /etc/cron.d job never runs"
> On **Ubuntu**, file names containing a **dot** are skipped silently. Name it `backup-db`, not `backup.sh`. Files must be owned by root and **not writable by group/others** (mode `0644`), or cron logs a complaint and ignores them. The missing-user-field mistake is the other classic. (RHEL's `cronie` skips editor backup files such as `*~` and `*.rpmsave` rather than anything with a dot, but keep clean names on both families to stay portable. I could only test the Ubuntu behaviour.)

### 3.3 `cron.hourly/daily/weekly/monthly` (drop-in scripts)

Drop an **executable script** (not a crontab line) into the directory. No time to write: the directory name is the schedule.
```bash
sudo install -m 0755 cleanup.sh /etc/cron.daily/cleanup
run-parts --test /etc/cron.daily        # show which scripts WOULD run (nothing is executed)
```
Output on my test box:
```text
/etc/cron.daily/apt-compat
/etc/cron.daily/dpkg
```
`run-parts` runs only files that are **executable** and whose names match a strict pattern (letters, digits, `_`, `-`). A script called `cleanup.sh` is **silently skipped** on Debian/Ubuntu. Use `cleanup`.

> [!note] When do the "daily" jobs actually run?
> - **Ubuntu:** `/etc/crontab` triggers them at **06:25** (daily), 06:47 (weekly), 06:52 (monthly), but each line is guarded with `test -x /usr/sbin/anacron ||`, so if `anacron` is installed it runs them instead. Check `cat /etc/crontab`.
> - **RHEL 9 and 10:** `cronie-anacron` runs them through `/etc/anacrontab` (daily jobs start between 03:00 and 22:00 depending on the `START_HOURS_RANGE` and `RANDOM_DELAY`). Hourly jobs are in `/etc/cron.d/0hourly`.
> - Many modern packages have moved their jobs to **systemd timers** instead. See Section 8.

### 3.4 `anacron` (the "was the machine off?" scheduler)

Cron **skips** a job if the machine was off at the scheduled minute. `anacron` records when each daily/weekly/monthly job last ran and runs overdue ones after boot.
```bash
cat /etc/anacrontab
# period(days)  delay(min)  job-id     command
# 1             5           cron.daily run-parts /etc/cron.daily
```
Good for laptops and desktops. On always-on servers you mostly see it as the thing that triggers `cron.daily` on RHEL.

**Practice:**

- [ ] Create `/etc/cron.d/myjob` with a user field; then prove a file named `my.job` is ignored

---

## 4. The Environment Cron Gives You (Why Jobs "Work in My Shell, Fail in Cron")

This is the **number one** support ticket. Cron does not read `~/.bashrc`, `~/.profile` or `/etc/profile`. I captured a real cron job's environment on Ubuntu 24.04:
```text
HOME=/root
LOGNAME=root
PATH=/usr/bin:/bin
LANG=C.UTF-8
SHELL=/bin/sh
PWD=/root
```

| Problem | What you see | Fix |
| :--- | :--- | :--- |
| **`PATH` is tiny** (`/usr/bin:/bin`) | `command not found`, exit code **127** | Use **absolute paths**, or set `PATH=` at the top of the crontab |
| **`SHELL` is `/bin/sh`** | Bash-isms (`[[ ]]`, `<(...)`, arrays) fail | Put `SHELL=/bin/bash` at the top, or make the script start with `#!/bin/bash` and call the **script** |
| **Aliases and functions** do not exist | `ll: not found` | Never rely on them in scripts |
| **Your env vars** (`JAVA_HOME`, proxies, `~/.profile` exports) are missing | Tools pick wrong defaults | Export them in the script, or source a file explicitly |
| **Working directory is `$HOME`** | Relative paths break | `cd /full/path \|\| exit 1` at the top of the script, or use absolute paths |
| **No terminal** | Prompts and `sudo` password asks hang or fail | Make scripts non-interactive; use NOPASSWD sudoers only where justified |
| **Locale `C`** | Sorting and dates differ | Set `LANG=` / `LC_ALL=` in the script if it matters |

Reproduce the failure safely (tested):
```bash
# crontab:  * * * * * mycmd_notfound > /tmp/nf.out 2>&1; echo rc=$? >> /tmp/nf.out
cat /tmp/nf.out
# /bin/bash: line 1: mycmd_notfound: command not found
# rc=127
```

### The percent sign (`%`) trap

In a crontab line, an **unescaped `%` means "newline"** and everything after the first `%` is sent to the command as **standard input**. So this common line **breaks**:
```cron
* * * * * echo "year: $(date +%Y)" > /tmp/year.txt        # BROKEN: command is cut at the first %
```
I ran both forms on Ubuntu 24.04. The unescaped one never created its output file (the shell got a truncated command and failed). The escaped one worked:
```cron
* * * * * echo "year: $(date +\%Y)" > /tmp/year.txt       # works, file contains: year: 2026
```
Note that `%%` is **not** an escape. Only `\%` is. Best practice: **put anything with `%` in a script file** and call the script.

> [!tip] The reliable pattern
> Keep the crontab line **short**, and put the logic in a script that sets its own environment (see [[Writing Scripts]]):
> ```cron
> SHELL=/bin/bash
> PATH=/usr/local/bin:/usr/bin:/bin
> 30 2 * * * /usr/local/bin/backup-dir.sh >> /var/log/backup.log 2>&1
> ```
> Variables set at the top of a crontab (`PATH`, `SHELL`, `MAILTO`, `HOME`) apply to **every line below them in that file**. They are plain assignments: no `export`, no `$PATH` expansion (`PATH=$PATH:/x` does **not** work on most crons, write out the full list).

---

> [!lab] Lab `cron-env`: A cron job that works in your shell but not in cron
> Root's crontab runs `diskreport` every minute, and it works when you type it, but `/var/log/disk-report.log` stays empty. Fix the job, and make its errors land in the log too.
>
> ```bash
> lab setup cron-env
> lab shell
> lab check cron-env
> ```
>
> - [ ] Lab `cron-env` passed

**Practice:**

- [ ] Add a job with `crontab -e` that appends `date` to a file every minute; confirm it grows
- [ ] Reproduce the `%` bug, then fix it with `\%`
- [ ] Capture a cron job's `env` output and compare it with your shell's
- [ ] Make a job fail with `command not found` and read exit code 127 from your log

## 5. Output, Mail and Logging (Where Did My Job's Output Go?)

By default cron **mails** anything the job prints (stdout and stderr) to the crontab owner. On modern servers usually **no mail system is installed**, so the output is **silently thrown away**. In my sandbox `/var/mail` was empty even though jobs had printed output.

Three options. Pick one deliberately:

| Option | Syntax | Use when |
| :--- | :--- | :--- |
| **Redirect to a log file** | `cmd >> /var/log/job.log 2>&1` | Most common. Remember log rotation ([[Log Rotation\|Log Rotation (logrotate)]]) |
| **Send to the journal** | `cmd 2>&1 \| logger -t myjob` | You want it in `journalctl -t myjob` and in central logging |
| **Mail the result** | `MAILTO=ops@example.com` at top of crontab | A working MTA exists; `MAILTO=""` **disables** mail |

`2>&1` order matters: `cmd > file 2>&1` captures both streams; `cmd 2>&1 > file` does not ([[Redirects]]).

### Where cron logs *that it ran* a job

| | Ubuntu / Debian | RHEL / Rocky / Alma |
| :--- | :--- | :--- |
| Log file | `/var/log/syslog` (grep `CRON`) | **`/var/log/cron`** |
| Journal | `journalctl -u cron` | `journalctl -u crond` |
| Service name | `cron` | `crond` |

```bash
grep CRON /var/log/syslog | tail                 # Ubuntu
sudo tail -f /var/log/cron                       # RHEL
journalctl -u cron --since "1 hour ago"          # Ubuntu, if journald stores it
```
A line like `(root) CMD (/usr/local/bin/backup.sh)` proves cron **started** the command. It says nothing about whether the command **succeeded**. That is your script's job (exit codes, your own log).

> [!note] My sandbox had no `/var/log/syslog` or journal
> The container I tested in has no syslog daemon, so I could not capture those log lines. The paths above are the standard ones on a normal install.

**Practice:**

- [ ] Start the cron service and confirm it is active (`cron` or `crond`)

---

## 6. Safe Habits (and the One Command That Bites Everyone)

> [!failure] `crontab -r` deletes your whole crontab with **no confirmation**
> The letters `-e` (edit) and `-r` (remove) sit next to each other on a keyboard. I tested it: `crontab -r` removed the lot and `crontab -l` answered `no crontab for root`. There is no undo.
> ```bash
> crontab -l > ~/crontab.backup          # BACKUP FIRST, always
> crontab -i -r                          # -i asks "are you sure?"
> crontab ~/crontab.backup               # restore from the backup
> ```
> Production teams keep crontabs in **Git/Ansible** and treat the server copy as generated.

### Prevent a job from overlapping itself

If a job takes longer than its interval, cron starts **another copy**. Two backups writing to the same file is how data gets corrupted. Use **`flock`**:
```cron
*/5 * * * * flock -n /run/lock/sync.lock /usr/local/bin/sync.sh >> /var/log/sync.log 2>&1
```
`-n` = "if the lock is held, give up immediately" (the second copy exits instead of queueing). Details in [[Writing Scripts]].

### Add jitter when many servers share a schedule

Fifty servers all pulling updates at exactly `0 3 * * *` hammer the mirror. Add a random delay:
```cron
0 3 * * * sleep $((RANDOM \% 600)); /usr/local/bin/pull-updates.sh
```
(note `\%`; `$RANDOM` needs `SHELL=/bin/bash`). Systemd timers do this natively with `RandomizedDelaySec=`.

### A tested crontab template

```cron
# ===== /home/alice crontab : managed in git, do not edit on the server =====
SHELL=/bin/bash
PATH=/usr/local/bin:/usr/bin:/bin
MAILTO=""                                   # no mail; we log to files instead

# m  h  dom mon dow   command
30 2  *   *   *       flock -n /run/lock/backup.lock  /usr/local/bin/backup-dir.sh >> $HOME/logs/backup.log 2>&1
*/10 * *  *   *       /usr/local/bin/healthcheck.sh   >> $HOME/logs/health.log 2>&1
0  4  *   *   sun     /usr/local/bin/weekly-clean.sh  >> $HOME/logs/clean.log 2>&1
@reboot               /usr/local/bin/on-boot.sh       >> $HOME/logs/boot.log 2>&1
```
`$HOME` in a crontab **command** is expanded by the shell that runs the line, so it works there (it would not work in a `KEY=value` assignment line on every implementation).

**Practice:**

- [ ] Back up your crontab, run `crontab -r`, restore it from the backup

---

## 7. `at`: Run Something Once, Later

`at` is for **one-off** jobs: "run this at 23:00 tonight", "in 2 hours". It needs the **`atd`** service running (`atd` on both families).

```bash
# Install if missing
sudo apt install at            # Ubuntu
sudo dnf install at            # RHEL
sudo systemctl enable --now atd
```

```bash
echo '/usr/local/bin/reindex.sh' | at 23:00          # today 23:00 (tomorrow if already past)
echo 'systemctl reboot' | sudo at now + 2 hours      # safe delayed reboot
at -f ./job.sh 'tomorrow 09:00'                      # run a script file
at 4pm next friday
```
Tested: I submitted `echo '...' | at now + 1 minute`; `at` answered `job 1 at Mon Dec  7 10:50:00 2026`, printed the warning `commands will be executed using /bin/sh`, and the job ran at the stated time.

| Command | Meaning |
| :--- | :--- |
| `atq` (or `at -l`) | list pending jobs (number, time, queue `a`, user) |
| `at -c N` | **show** the full job N (the script, with the saved environment) |
| `atrm N` (or `at -r N`) | delete job N |
| `batch` | run when the system load is low |

Time formats it understands: `noon`, `midnight`, `teatime`, `now + 30 minutes`, `10:00 tomorrow`, `2026-12-24 08:00`.

> [!note] `at` keeps your environment
> Unlike cron, `at` stores the **current environment and working directory** with the job (run `at -c N` to see it). So `at` jobs behave more like your shell. Output is mailed to you, so, as with cron, redirect output you care about.

> [!tip] A real use
> Applying a risky firewall change over SSH? Schedule the undo first (Firewall note, rollback timer idea): `echo 'nft flush ruleset' | sudo at now + 5 minutes`. If you lock yourself out, the job rescues you. Cancel it with `atrm` once you are sure.

**Practice:**

- [ ] Schedule an `at` job for one minute from now; list it with `atq`, read it with `at -c`, remove another with `atrm`

---

## 8. systemd Timers (The Modern Way)

A timer is two small unit files: **`NAME.service`** (what to run) and **`NAME.timer`** (when).

### 8.1 Why admins prefer them

| Feature | cron | systemd timer |
| :--- | :--- | :--- |
| Output | mail or your own file | automatically in the **journal** (`journalctl -u NAME`) |
| Missed runs (machine was off) | skipped | **`Persistent=true`** catches up at next boot |
| Spread load across servers | manual `sleep $RANDOM` | **`RandomizedDelaySec=`** |
| Run only after network/mount is up | no | `After=` / `Requires=` in the service |
| Resource limits, sandboxing, run as another user | no | `CPUQuota=`, `ProtectSystem=`, `User=` |
| Manual test run | copy the command | **`systemctl start NAME.service`** (same environment as the timer) |
| See when it fires next | read the crontab and count | `systemctl list-timers` |
| Overlap | needs `flock` | the service is **not started again while still running** |

### 8.2 A complete working example

`/etc/systemd/system/backup.service`:
```ini
[Unit]
Description=Nightly backup

[Service]
Type=oneshot
ExecStart=/usr/local/bin/backup.sh
```
`/etc/systemd/system/backup.timer`:
```ini
[Unit]
Description=Run backup nightly

[Timer]
OnCalendar=*-*-* 02:30:00
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
```
**Validate before enabling** (this is the step people skip). I ran it on both files above and it returned silently with exit code 0 (silence = good):
```bash
systemd-analyze verify /etc/systemd/system/backup.service /etc/systemd/system/backup.timer
```
It catches real mistakes. Tested:
```text
# a typo in a key name:
typo.timer:7: Unknown key name 'Persistant' in section 'Timer', ignoring.

# a bad time:
bad.timer:5: Failed to parse calendar specification, ignoring: *-*-* 25:00
bad.timer: Timer unit lacks value setting. Refusing.
```
Then enable the **timer** (not the service):
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now backup.timer
systemctl list-timers --all                 # NEXT, LEFT, LAST, PASSED, UNIT, ACTIVATES
systemctl status backup.timer
sudo systemctl start backup.service         # run it NOW to test (not waiting for 02:30)
journalctl -u backup.service -n 50          # output and exit status
```

> [!failure] Enabling the wrong unit
> `systemctl enable backup.service` does nothing useful for a timer-driven job. **Enable and start the `.timer`.** The service has no `[Install]` section and is started by the timer. Also, by default `backup.timer` triggers `backup.service` of the same name; use `Unit=` in `[Timer]` only if you need a different name.

> [!note] I could not run the timer end to end
> The sandbox's systemd is not running as PID 1 (`systemctl is-system-running` says `offline`), so I validated the files with `systemd-analyze verify` and `calendar`, but did not watch a real timer fire. The `list-timers`/`journalctl` outputs above are the standard behaviour.

### 8.3 `OnCalendar=` expressions (check them with `systemd-analyze calendar`)

Format: `DayOfWeek Year-Month-Day Hour:Minute:Second` (every part optional). Always **check** an expression before trusting it. Real output from my tests (the date was Mon 2026-12-07 10:46):

| You write | Normalized to | Next elapse |
| :--- | :--- | :--- |
| `daily` | `*-*-* 00:00:00` | Tue 2026-12-08 00:00 |
| `hourly` | `*-*-* *:00:00` | Mon 2026-12-07 11:00 |
| `weekly` | `Mon *-*-* 00:00:00` | Mon 2026-12-14 00:00 |
| `monthly` | `*-*-01 00:00:00` | Fri 2027-01-01 00:00 |
| `*-*-* 02:30:00` | same | Tue 2026-12-08 02:30 |
| `Mon..Fri 09:00` | `Mon..Fri *-*-* 09:00:00` | Tue 2026-12-08 09:00 |
| `*:0/15` | `*-*-* *:00/15:00` | Mon 2026-12-07 11:00 (every 15 min) |
| `Mon,Fri *-*-* 10:00` | same | Fri 2026-12-11 10:00 |
| `Sun *-*-1..7 03:00` | `Sun *-*-01..07 03:00:00` | Sun 2027-01-03 03:00 (**first Sunday** of the month) |
| `*-*-* 00:00:00 Europe/Chisinau` | same | Tue 2026-12-08 00:00 EET (explicit time zone) |

```bash
systemd-analyze calendar 'Mon..Fri 09:00' --iterations=5     # see the next 5 firings
systemd-analyze timespan '1h 30min'                          # check a duration: 5400000000 µs
```
Cron could not express "first Sunday of the month" cleanly (the OR rule in Section 2). The timer expression `Sun *-*-1..7` does it directly.

### 8.4 Relative ("monotonic") timers

| Directive | Meaning |
| :--- | :--- |
| `OnBootSec=10min` | 10 minutes after boot |
| `OnStartupSec=` | after systemd started (same as boot for system units) |
| `OnUnitActiveSec=1h` | 1 hour after the service **last started** (repeats) |
| `OnUnitInactiveSec=1h` | 1 hour after the service **last finished** (never overlaps) |

Example "run 5 min after boot, then every 90 minutes", something cron cannot do:
```ini
[Timer]
OnBootSec=5min
OnUnitInactiveSec=90min
```

### 8.5 Other useful `[Timer]` options

| Option | Effect |
| :--- | :--- |
| `Persistent=true` | If a scheduled time was missed (machine off), run once at next start. Works with `OnCalendar=` |
| `RandomizedDelaySec=15min` | Random 0 to 15 min delay (spreads the load) |
| `AccuracySec=1min` | Default; systemd may coalesce wake-ups within this window to save power. Set `1s` if timing matters |
| `OnCalendar=` more than once | A timer can have several schedules |

### 8.6 User timers (no root)

Put the units in `~/.config/systemd/user/` and use `--user`:
```bash
systemctl --user daemon-reload
systemctl --user enable --now mytask.timer
systemctl --user list-timers
loginctl enable-linger $USER      # keep user timers running when you are logged out
```
Without **linger**, user timers stop when you log out.

### 8.7 Transient timers (one-off, no files)

`systemd-run` is the modern `at`:
```bash
sudo systemd-run --on-active=30m /usr/local/bin/reindex.sh        # in 30 minutes
sudo systemd-run --on-calendar='*-*-* 23:00' /usr/local/bin/x.sh  # tonight/every night until reboot
systemd-run --user --on-active=2m --unit=remind echo "stand up"
```
Each creates a temporary timer + service, logged in the journal. They vanish at reboot.

### 8.8 Exam-style tasks (RHEL 10 RHCSA)

Do each one without notes, then **reboot and verify**: the grader checks the state after a reboot.

**Task 1: a cron job.** *User `natasha` must run `/usr/local/bin/report.sh` at 14:23 every weekday.*
```bash
sudo crontab -u natasha -e
#   23 14 * * 1-5 /usr/local/bin/report.sh
sudo crontab -u natasha -l                       # verify
systemctl is-enabled crond ; systemctl is-active crond
```

**Task 2: a system timer.** *Run `/usr/local/bin/cleanup.sh` every day at 03:15; if the machine was off at that time, run it at the next boot.*
```bash
sudo tee /etc/systemd/system/cleanup.service >/dev/null <<'EOF'
[Unit]
Description=Daily cleanup

[Service]
Type=oneshot
ExecStart=/usr/local/bin/cleanup.sh
EOF
sudo tee /etc/systemd/system/cleanup.timer >/dev/null <<'EOF'
[Unit]
Description=Daily cleanup at 03:15

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemd-analyze calendar '*-*-* 03:15:00'                    # check the expression
sudo systemd-analyze verify /etc/systemd/system/cleanup.{service,timer}
sudo systemctl daemon-reload
sudo systemctl enable --now cleanup.timer                    # the TIMER, not the service
systemctl list-timers cleanup.timer                          # NEXT shows tomorrow 03:15
sudo systemctl start cleanup.service && journalctl -u cleanup.service -n 5   # test run
```

**Task 3: a user timer.** *User `bob` must run `~/bin/sync.sh` every 15 minutes, even when he is not logged in.*
```bash
# Log in AS bob with a real session: ssh bob@localhost  (or: sudo machinectl shell bob@)
# 'su - bob' gives no user session bus, and systemctl --user then fails with
# "Failed to connect to bus".
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/sync.service <<'EOF'
[Service]
Type=oneshot
ExecStart=%h/bin/sync.sh
EOF
cat > ~/.config/systemd/user/sync.timer <<'EOF'
[Timer]
OnCalendar=*:0/15

[Install]
WantedBy=timers.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now sync.timer
systemctl --user list-timers
sudo loginctl enable-linger bob        # as root/admin: keeps bob's timers running without a login and starts them at boot
loginctl show-user bob -p Linger       # Linger=yes
```
`%h` is the user's home directory (a systemd specifier), so the unit works for any user.

**Task 4: a one-off job.** *Shut the system down at 23:30 tonight* (or *run a script once in 10 minutes*).
```bash
echo "/usr/sbin/shutdown -h now" | sudo at 23:30
sudo atq ; sudo at -c <job-number> | tail -3
# the systemd way: sudo systemd-run --on-calendar='23:30' /usr/sbin/shutdown -h now
```

> [!warning] Points graders check
> The timer is **enabled** (survives reboot), the **service** it triggers exists and runs, the schedule matches exactly (`systemctl list-timers` shows the right NEXT time), and for user timers **linger** is on. For cron: the job is in the **right user's** crontab, with no stray sixth field in a user crontab.

---

> [!lab] Lab `timer-backup`: Schedule a job with a systemd timer
> Create `etc-backup.service` (oneshot) that writes a `.tar.gz` of `/etc` to `/var/backups/etc`, and `etc-backup.timer` that runs it daily at 02:30 and catches up runs missed while the machine was off.
>
> ```bash
> lab setup timer-backup
> lab shell
> lab check timer-backup
> ```
>
> - [ ] Lab `timer-backup` passed

**Practice:**

- [ ] Build a `.service` + `.timer` pair, run `systemd-analyze verify`, enable the timer, and find it in `systemctl list-timers`
- [ ] Check three `OnCalendar=` expressions with `systemd-analyze calendar`
- [ ] Use `systemd-run --on-active=1m` to run a command once
- [ ] Do the four exam-style tasks in Section 8.8 from memory, reboot, and verify each one

## 9. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Cron package / daemon | `cronie` / **`crond`** | `cron` / **`cron`** |
| Install `at` | `dnf install at` (`atd`) | `apt install at` (`atd`) |
| User crontab files | `/var/spool/cron/USER` | `/var/spool/cron/crontabs/USER` |
| Cron log | **`/var/log/cron`** | `grep CRON /var/log/syslog` |
| `cron.daily` runner | `cronie-anacron` via `/etc/anacrontab` | `/etc/crontab` calling `run-parts` |
| Access control files | `/etc/cron.allow`, `/etc/cron.deny`, `/etc/at.allow`, `/etc/at.deny` | `/etc/cron.allow`, `/etc/cron.deny`, `/etc/at.allow`, `/etc/at.deny` |
| Default if neither allow nor deny exists | everyone may use cron (RHEL ships an empty `cron.deny`; not tested) | everyone may use cron (tested: neither file exists); `at` ships `/etc/at.deny` listing system accounts |
| SELinux | Cron jobs run in a confined domain; custom script locations may need correct labels ([[SELinux]]) | AppArmor profiles only if you added one |
| Default editor for `crontab -e` | `$EDITOR`/`$VISUAL`, else `vi` | asks you once, usually **`nano`** ([[Nano]]) |
| `@reboot` | Supported by cronie | Supported by Debian cron |
| `systemd` timers for system tasks | `dnf-makecache.timer`, `logrotate.timer`, `fstrim.timer`, `sysstat-collect.timer` | `apt-daily.timer`, `apt-daily-upgrade.timer`, `logrotate.timer`, `fstrim.timer`, `e2scrub_all.timer` |

### Who may use cron/at (access control)

| Situation | Result |
| :--- | :--- |
| `/etc/cron.allow` exists | **only** the users listed in it may use `crontab` (`cron.deny` is ignored) |
| only `/etc/cron.deny` exists | everyone **except** the listed users |
| neither exists | depends on distro: see table above (root can always use it) |
```bash
echo alice | sudo tee -a /etc/cron.allow       # whitelist model: more secure
sudo -u bob crontab -e                          # now fails if bob is not listed
```
The same logic applies to `at` with `/etc/at.allow` and `/etc/at.deny`. For CIS-style hardening, create `cron.allow` and `at.allow` containing only the users who need them.

**Practice:**

- [ ] Create `/etc/cron.allow`, test with a non-listed user, then remove it

---

## 10. What You Will Stumble Upon at Work

- **A forest of old crontabs.** Servers built years ago have jobs in `root`'s crontab, in `/etc/cron.d/`, in `/etc/cron.daily/` *and* in individual users' crontabs. When asked "what runs on this box?", check **all five places** (Section 3), plus `systemctl list-timers --all`.
- **A one-liner for a crontab audit:**
  ```bash
  for u in $(cut -d: -f1 /etc/passwd); do sudo crontab -l -u "$u" 2>/dev/null | sed "s/^/$u: /"; done
  ```
- **Jobs that "just stopped".** Usual causes: the script lost its executable bit, a password or token expired, the disk is full, the interpreter path changed after an OS upgrade, or someone ran `crontab -r`.
- **No output, no error, no idea.** Add `>> /tmp/job.log 2>&1` and run it once a minute until you see why. Then remove it.
- **Daylight saving (DST) surprises.** Cron uses the server's local time zone. On servers in zones with DST, jobs scheduled in the skipped or repeated hour may run twice or not at all. Most production servers are set to **UTC** to avoid this (`timedatectl set-timezone UTC`). Systemd timers can pin a zone in `OnCalendar=`.
- **Everybody's job at midnight.** `0 0 * * *` on 200 servers is a self-inflicted denial of service. Spread the minute, or use `RandomizedDelaySec=`.
- **Cron inside containers.** Usually a bad idea (the container has no init, logs vanish). Use a Kubernetes `CronJob`, a host systemd timer starting `podman run`, or a Podman quadlet ([[Podman]]).
- **Configuration management owns the crontab.** Ansible's `cron` module or a `/etc/cron.d/` file shipped by a package. Hand-editing is overwritten at the next run.
- **Monitoring that a job *ran*.** The failure nobody notices is the job that silently stops. Mature teams ping a "dead man's switch" (e.g. Healthchecks.io) at the end of each job, so a **missing** ping raises an alert.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| Edit root's crontab by hand | A `/etc/cron.d/` file or a **systemd timer**, in version control |
| Output by mail (nobody reads it) | Output in the **journal**, alerts from monitoring |
| `sleep $RANDOM` hacks and `flock` wrappers | `RandomizedDelaySec=`, service units never overlap |
| `@reboot` in crontab to start things | A proper **service** with `WantedBy=multi-user.target` |
| `at` for delayed jobs | `systemd-run --on-active=` |
| `anacron` for jobs on laptops | `Persistent=true` |
| Cron in Docker images | Orchestrator schedulers, or a host timer starting the container |

> [!failure] Common mistakes (summary)
> 1. Unescaped `%` in a crontab line.
> 2. Relying on your login `PATH`, aliases or environment.
> 3. Running `crontab -r` instead of `crontab -e`.
> 4. A dot in a `/etc/cron.d/` or `cron.daily/` file name; script not executable.
> 5. Forgetting the **user** field in `/etc/cron.d/` or `/etc/crontab`.
> 6. Setting both day-of-month and day-of-week and expecting AND.
> 7. Using `*` in the minute field when you meant `0`.
> 8. Enabling `NAME.service` instead of `NAME.timer`.
> 9. No log redirect and no MTA: output vanishes.
> 10. No `flock` / overlap protection on slow jobs.

---

## 11. Self-Check Questions

> [!question]- What are the five fields of a crontab line, in order?
> Minute, hour, day of month, month, day of week. A system crontab (`/etc/crontab`, `/etc/cron.d/*`) adds the **user** between the time fields and the command.

> [!question]- What does `0 9 1 * mon` do?
> It runs at 09:00 on the 1st of every month **and** on every Monday. When both day fields are restricted, cron ORs them.

> [!question]- Why does `date +%Y` break in a crontab and how do you fix it?
> `%` is turned into a newline (the rest becomes stdin). Escape it as `\%`, or move the command into a script.

> [!question]- A script works when you run it by hand but not from cron. What do you check first?
> The environment: tiny `PATH`, `SHELL=/bin/sh`, no profile, working directory `$HOME`. Use absolute paths, set `PATH`/`SHELL`, redirect output to a log to see the error.

> [!question]- Where do you find out whether cron started a job on RHEL vs Ubuntu?
> RHEL: `/var/log/cron`. Ubuntu: `grep CRON /var/log/syslog` (or `journalctl -u cron`).

> [!question]- How do you prevent two copies of a slow job running at once?
> `flock -n /run/lock/name.lock command` in cron; or use a systemd service (it will not be started again while running).

> [!question]- Which user does a job in `/etc/cron.d/` run as?
> The one named in the sixth field. A file with no user field fails (the first word of the command is read as the user).

> [!question]- How do you schedule a one-time job for 23:00, and how do you cancel it?
> `echo 'cmd' | at 23:00`; list with `atq`; cancel with `atrm N`. `atd` must be running.

> [!question]- Name three things a systemd timer gives you that cron does not.
> Journal logging, `Persistent=true` catch-up, `RandomizedDelaySec=`, service dependencies and sandboxing, no overlapping runs, `systemctl list-timers`.

> [!question]- You wrote `backup.timer` and `backup.service`. What do you enable?
> `systemctl enable --now backup.timer`. Not the service.

> [!question]- How do you check when a timer will fire next, before installing it?
> `systemd-analyze calendar '<expression>' --iterations=5`. After installing: `systemctl list-timers`.

---

## Advanced Topics

> [!warning] Beyond the exam
> You do not need this to pass RHCSA or Linux+. It is what you will meet running production fleets.

### A1. Timer + Service Hardening

Because the job is a real service, you can sandbox it:
```ini
[Service]
Type=oneshot
User=backupbot
ExecStart=/usr/local/bin/backup.sh
Nice=10
IOSchedulingClass=idle
ProtectSystem=strict
ReadWritePaths=/srv/backups
PrivateTmp=true
NoNewPrivileges=true
```
Check the result with `systemd-analyze security backup.service`. See [[Creating New Services]].

### A2. Failure Alerts with `OnFailure=`

```ini
# backup.service
[Unit]
OnFailure=notify-failure@%n.service
```
`notify-failure@.service` is a template that mails, posts to chat, or calls a webhook, with the failed unit name (`%n`). This replaces "cron mails you (maybe)" with **reliable alerts**.

### A3. Calendar Edge Cases

- `*-*-31 12:00` fires only in months that have 31 days (tested: Dec 31, Jan 31, Mar 31, May 31; February and April are skipped). For the **last day of every month** use the `~` syntax: `*-*~01 23:00` (tested with `systemd-analyze calendar`).
- A timer that was missed while the machine was powered off runs **once** at boot (not once per missed run) with `Persistent=true`.
- The stamp is stored in `/var/lib/systemd/timers/stamp-NAME.timer`; deleting it resets the catch-up logic.

### A4. Cron on Many Servers

- **Ansible:** `ansible.builtin.cron` manages entries by `name:`, so re-runs are idempotent. Use `cron_file:` to write into `/etc/cron.d/` instead of a user crontab.
- **Distributed locks:** when the *same* job exists on several servers but must run **once** in the cluster, use a lock in a shared store (a database row, etcd, Consul) or run it from one scheduler host.
- **Kubernetes CronJob:** `concurrencyPolicy: Forbid`, `startingDeadlineSeconds`, history limits; same five-field syntax, timezone-aware in recent versions.
- **Central schedulers:** Jenkins, Rundeck, Airflow, GitHub Actions `schedule:` for jobs that need history, retries and dependencies.

### A5. Security Notes

- Cron jobs run **with the owner's privileges**; a world-writable script called from root's crontab is a **privilege-escalation hole**. Scripts and their directories must be owned by root and not writable by others.
- A wildcard in a root job (`tar czf /backup/x.tgz *`) can be abused with specially named files (`--checkpoint-action=...`). Quote and use `--` and absolute paths ([[Writing Scripts]]).
- Audit: `ausearch -m USER_CMD`, plus `/var/log/cron`; look for crontab changes (`inotifywait` or auditd rule on `/var/spool/cron`).
- Hardening standards (CIS) ask for `/etc/crontab`, `/etc/cron.*` to be `0600/0700` root-owned and `cron.allow` to exist.

### A6. Debugging a Job That Does Not Fire

1. `systemctl status cron` / `crond`: running?
2. `crontab -l -u USER`: is the entry there? Did you save it?
3. Syntax: a bad line makes cron reject the **whole** crontab at save time.
4. Log: `/var/log/cron` or `grep CRON /var/log/syslog`: was it **started**?
5. If started but "did nothing": run the exact line with a **clean environment**:
   ```bash
   env -i HOME="$HOME" PATH=/usr/bin:/bin SHELL=/bin/sh /bin/sh -c '<the command from the crontab>'
   ```
6. SELinux denial (RHEL): `ausearch -m avc -ts recent` ([[SELinux]]).
7. System time/timezone wrong: `timedatectl`.

---

## Quick Cheat Sheet

```bash
# ---- cron ----
crontab -l / -e / -i -r        # list / edit / remove (with confirmation)
crontab -u USER -e             # (root) another user's crontab
crontab file                   # REPLACE crontab from file (backup first!)
# m h dom mon dow cmd          # \% for a percent sign; no seconds
@reboot  @hourly  @daily  @weekly  @monthly  @yearly
/etc/crontab  /etc/cron.d/NAME         # have a USER field; no dots in NAME
/etc/cron.{hourly,daily,weekly,monthly}/  # executable scripts, no dots
run-parts --test /etc/cron.daily       # which scripts would run
/etc/cron.allow  /etc/cron.deny        # who may use cron
# logs: RHEL /var/log/cron | Ubuntu grep CRON /var/log/syslog

# ---- at ----
echo 'cmd' | at 23:00      at now + 2 hours      atq      at -c N      atrm N
systemctl enable --now atd

# ---- systemd timers ----
systemd-analyze verify X.service X.timer
systemd-analyze calendar 'Mon..Fri 09:00' --iterations=5
systemctl enable --now X.timer             # the TIMER, not the service
systemctl list-timers --all
systemctl start X.service                  # test run now
journalctl -u X.service -n 50
systemd-run --on-active=30m /path/cmd      # modern "at"
# [Timer] OnCalendar=  Persistent=true  RandomizedDelaySec=15min  OnUnitInactiveSec=
```

---

## Connections

- **Parent Node:** [[17 - Shell Programming]]
- **Sibling Sub-Node:** [[Writing Scripts]] (exit codes, `flock`, absolute paths, traps)
- **Related:** [[Log Rotation|Log Rotation (logrotate)]] (itself run by a timer or `cron.daily`), [[Creating New Services]], [[Starting / Stopping Services]], [[Checking Service Logs]], [[Reading & Filtering Logs]], [[Redirects]], [[Environment Variables]], [[Users and Groups]], [[SELinux]], [[Firewall]], [[Podman]], [[Nano]]
