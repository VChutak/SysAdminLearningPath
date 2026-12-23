---
title: "Checking Service Logs"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: medium
aliases:
  - "Checking Service Logs (journalctl & systemd-journald Forensics)"
tags: [devops, linux, systemd, journalctl, journald, logs, troubleshooting, forensics, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Checking Service Logs (`journalctl` & `systemd-journald` Forensics)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **`systemd-journald`** collects log messages from services (their stdout/stderr), the kernel, syslog-style messages, and the boot process, and stores them in an **indexed binary journal**. Every entry gets **trusted metadata** added by journald itself (`_PID`, `_UID`, `_SYSTEMD_UNIT`, `_COMM`, `_BOOT_ID`, …), so you can filter precisely instead of grepping text. Mastering **`journalctl`** (filtering by unit, time, priority, and boot; following live; exporting JSON) and making sure the journal is **persistent** lets you find the root cause of problems, even after a crash or reboot, and even on systems without `/var/log/messages` or `/var/log/syslog`.

> [!abstract] What you will be able to do after this note
> - Read the logs of any service quickly (`journalctl -u`, `-f`, `-e`, `-n`)
> - Filter by **time**, **priority**, **boot**, **PID/user/program**, and text patterns
> - Investigate **what happened before a crash or reboot** (`-b -1`)
> - Make the journal **persistent** and control its disk usage (RHCSA: *preserve system journals*)
> - Know **where other logs live** (`/var/log/*`) on **RHEL vs. Ubuntu**, and which logs are **not** in the journal
> - Give people log access without root
> - Send your own messages to the journal, and export logs for other tools

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objectives: *Locate and interpret system log files and journals*; *Preserve system journals*. Also used for troubleshooting every other task |
> | **CompTIA Linux+ (XK0-006)** | **2.5** systemd; **3.1** Authentication, authorization, accounting; **5.2** Hardware, storage and OS issues. Topics: System Management and Troubleshooting: `journalctl`, syslog, log locations |
> | **LPIC-1 (v5.0)** | **108.2** System logging. Topics: `journalctl`, `journald.conf`, rsyslog, `logger`, `logrotate` basics |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services; Essential Commands: Create, configure, and troubleshoot services |

Log rotation, central log collection, and rsyslog configuration belong in [[14 - Logs Management]].

---

## 0. Set Up a Practice Area: Generate Some Logs

```bash
# A short-lived service that logs normal and error lines
# ('<3>' at the start of a line sets priority "err"; journald understands it from stdout)
sudo systemd-run --unit=logdemo /bin/bash -c '
for i in $(seq 1 60); do
  echo "processing item $i"
  [ $((i % 10)) -eq 0 ] && echo "<3>ERROR: item $i failed (timeout)"
  [ $((i % 15)) -eq 0 ] && echo "<4>WARNING: queue is getting long"
  sleep 1
done'

logger -t labtest "hello from logger"            # a syslog-style message with identifier 'labtest'
logger -t labtest -p user.err "something broke"  # with priority err
```
Then explore with the commands below while `logdemo` runs (about a minute).

---

## 1. The Basics

> [!model] Mental model: the journal is a database, and journalctl is the query tool
> Every journal entry is a message plus **fields**: the unit, PID, user, priority, boot ID and time. `journalctl` options are filters on those fields, and they combine: `-u nginx -p err -b -1 --since "10 min ago"` asks for one unit's errors in the previous boot. On RHEL the journal lives in RAM unless `/var/log/journal` exists, so it vanishes at reboot by default.

```bash
journalctl                              # EVERYTHING, oldest first, in a pager (q to quit)
journalctl -e                           # jump to the END (newest)
journalctl -n 20                        # last 20 lines
journalctl -r                           # newest first (reverse)
journalctl -f                           # follow live (like tail -f); Ctrl+C to stop
journalctl -u logdemo                   # one service (unit)
journalctl -u logdemo -f                # follow one service
journalctl -u logdemo -n 50 --no-pager  # last 50, printed straight to the terminal (for copy/paste and scripts)
journalctl -xeu logdemo                 # -x: add explanations; -e: jump to end. The classic "why did it fail?" view
```

> [!note] Who can see what
> - **root / sudo**: everything.
> - **Members of `systemd-journal`** (both distros), plus on many systems **`adm`** (Ubuntu) and **`wheel`** (RHEL), via ACLs on the journal files: the system journal without sudo.
> - **Everyone else**: only their own messages (user services, their own programs). Without the right group, `journalctl` shows a hint: `Hint: You are currently not seeing messages from other users and the system.`
>
> Add a person or a log agent to `systemd-journal` instead of giving them sudo (see [[Managing Permissions]]).

`systemctl status UNIT` also shows the **last ~10 log lines** of a service. That's often the quickest first look (see [[Checking Service Status]]).

### Reading a journal line

```text
Nov 27 19:40:12 rhel9 logdemo[2841]: ERROR: item 10 failed (timeout)
└──── time ───┘ └host┘ └ident┘└PID┘  └──────── message ─────────────┘
```
Error-level and worse messages are shown in **red/bold** in the terminal; warnings in yellow/bold.

**Practice:**

Do these on **both** VMs (use the lab from section 0).

- [ ] Run `journalctl -u logdemo` with `-e`, `-n 20`, `-r`, `-f`, and `--no-pager`
- [ ] Run `journalctl -xeu` on a service you deliberately broke in [[Creating New Services]]
- [ ] As a normal user, run `journalctl -n 5` and read the hint. Add yourself to `systemd-journal`, log in again, and compare
- [ ] Follow two units at once (`-u logdemo -u sshd -f`, or `-u ssh` on Ubuntu) and log in via SSH from another terminal

---

## 2. Filtering: The Queries You'll Use Daily

### 2.1 By time

```bash
journalctl --since "30 minutes ago"
journalctl --since today
journalctl --since yesterday --until today
journalctl --since "2026-11-27 19:00" --until "2026-11-27 19:15"
journalctl -u nginx -S "1 hour ago"           # -S = --since, -U = --until
journalctl --utc --since "2026-11-27 17:00"   # show and interpret times in UTC (useful across time zones)
```

### 2.2 By priority (severity)

| Number | Name | Meaning |
| :--- | :--- | :--- |
| 0 | `emerg` | System unusable |
| 1 | `alert` | Act immediately |
| 2 | `crit` | Critical |
| 3 | **`err`** | Error |
| 4 | **`warning`** | Warning |
| 5 | `notice` | Normal but significant |
| 6 | `info` | Informational |
| 7 | `debug` | Debug |

```bash
journalctl -p err                  # err AND everything more severe (0–3)
journalctl -p warning -b           # warnings and worse, this boot
journalctl -p warning..err         # only a range
journalctl -u logdemo -p err --since today --no-pager
```

### 2.3 By text pattern

```bash
journalctl -u logdemo -g "timeout|failed"              # regex grep (-g / --grep, systemd 242+)
journalctl -g "out of memory" -k                        # lowercase pattern = case-insensitive
journalctl -g "Timeout" --case-sensitive=yes
journalctl -u sshd --no-pager | grep -i "invalid user"  # plain grep works too
```
`-g` searches only the **message** text. It's case-insensitive when the pattern is all lowercase ("smart case").

### 2.4 Several units at once

```bash
journalctl -u nginx -u orders-api -u postgresql -f     # follow a whole stack during a deployment
journalctl -u 'demo-web@*'                             # wildcard: all instances of a template
```

### 2.5 By program, PID, user, identifier

```bash
journalctl _COMM=sshd --since "1 hour ago"       # by process (command) name
journalctl _PID=18492                            # by process ID
journalctl _UID=1001                             # everything logged by a user ID
journalctl _EXE=/usr/sbin/sshd                   # by binary path
journalctl -t labtest                            # by syslog identifier (logger -t, scripts)
journalctl _SYSTEMD_UNIT=sshd.service + _COMM=sudo   # '+' = OR between groups
journalctl --user -u notes-sync                  # a USER service (systemctl --user)
```
Rules: different fields are combined with **AND**; the same field given twice means **OR**; `+` joins alternatives.

```bash
journalctl -F _SYSTEMD_UNIT | sort | head      # list all values a field has (which units have logged?)
journalctl -F _COMM | sort | head
journalctl -F PRIORITY
```

### 2.6 Kernel messages

```bash
journalctl -k                          # kernel messages, this boot (like 'dmesg', with readable times)
journalctl -k -b -1                    # kernel messages from the PREVIOUS boot (dmesg can't do this)
journalctl -k -g "out of memory|killed process"    # the OOM killer at work
journalctl -k -p warning               # hardware/driver warnings
dmesg -T | tail                        # the classic tool, current boot only
```

---

> [!lab] Lab `journal-query`: Answer questions from the journal
> The program tagged `payments` wrote to the journal. In `/root/answers/journal.txt` put, on line 1, how many of its messages have priority err, and on line 2, how many have exactly priority warning.
>
> ```bash
> lab setup journal-query
> lab shell
> lab check journal-query
> ```
>
> - [ ] Lab `journal-query` passed

**Practice:**

- [ ] Use `-p err`, `-p warning`, and `-p warning..err` on `logdemo`
- [ ] Use `-g "timeout|failed"` and compare it with `| grep`
- [ ] Filter with `_COMM=sshd`, `_UID=$(id -u)`, `-t labtest`, and `_SYSTEMD_UNIT=... + _COMM=...`
- [ ] Use `journalctl -F _SYSTEMD_UNIT | sort | head -30` to see which units have logged

## 3. Boot-by-Boot Forensics

Every journal entry is tagged with the **boot ID** it belongs to. That makes "what happened just before the server rebooted at 03:14?" easy to answer, **provided the journal is persistent** (section 5).

```bash
journalctl --list-boots
# IDX BOOT ID                          FIRST ENTRY                  LAST ENTRY
#  -2 8a91c...  Thu 2026-11-12 04:10:01 EET  Thu 2026-11-19 03:14:22 EET
#  -1 4f20b...  Thu 2026-11-19 03:14:48 EET  Thu 2026-11-19 14:02:11 EET
#   0 d912e...  Thu 2026-11-19 14:02:35 EET  Thu 2026-11-27 19:40:00 EET

journalctl -b              # current boot (same as -b 0)
journalctl -b -1 -e        # the previous boot, jumping to its END = the last moments before reboot/crash
journalctl -b -1 -n 100 --no-pager
journalctl -b -p err       # errors this boot: a great first command on any "something's wrong" server
journalctl -b -1 -u postgresql
```

> [!example] Reading the end of the previous boot
> - **Clean reboot/shutdown**: you'll see `Stopping ...`, `Reached target shutdown`, `Shutting down.`
> - **Crash, power loss, or hard reset**: the log just **stops** mid-activity, with no shutdown messages. Look at the last messages for hints (OOM kills, hardware errors, kernel warnings), and check `last -x reboot shutdown`.
> - **Kernel panic**: often not in the journal at all (the system died before writing). Use `kdump`/`/var/crash` (RHEL) or a serial/VM console log.

**Practice:**

- [ ] Look at the previous boot's end with `journalctl -b -1 -e`: a clean shutdown sequence?
- [ ] Simulate a crash in your VM (a hard reset/power-off from the hypervisor), boot, and compare the end of `-b -1`

---

## 4. Output Formats and Exporting

```bash
journalctl -u logdemo -o short-iso         # ISO timestamps: 2026-11-27T19:40:12+02:00
journalctl -u logdemo -o short-precise     # microseconds (ordering fast events)
journalctl -u logdemo -o cat               # message text only (great for multi-line stack traces)
journalctl -u logdemo -n 2 -o verbose      # ALL fields of each entry (see what you can filter on)
journalctl -u logdemo -o json | head -1    # one JSON object per line (for jq, scripts, log shippers)
journalctl -u logdemo -o json-pretty -n 1
journalctl -u logdemo -o json --output-fields=MESSAGE,PRIORITY,_PID -n 3

# JSON + jq: priority and message
journalctl -u logdemo --since "10 minutes ago" -o json | jq -r '"\(.PRIORITY) \(.MESSAGE)"'

# Save logs for a ticket or a colleague
journalctl -u orders-api --since "2026-11-27 18:00" --until "2026-11-27 19:00" --no-pager > /tmp/orders-incident.log
```

`-o verbose` shows the two kinds of fields:
- **Trusted fields** (start with `_`): added by **journald itself** from the kernel (`_PID`, `_UID`, `_COMM`, `_EXE`, `_SYSTEMD_UNIT`, `_BOOT_ID`, `_HOSTNAME`, `_TRANSPORT`). A program can't fake them.
- **User fields**: sent by the program (`MESSAGE`, `PRIORITY`, `SYSLOG_IDENTIFIER`, `CODE_FILE`, custom fields). Applications can log structured data this way.

**Practice:**

- [ ] Use `--since "10 minutes ago"`, `--since today`, and an exact `--since/--until` window
- [ ] Compare `-o short-iso`, `-o cat`, `-o verbose`, and `-o json-pretty` on one entry; identify trusted `_` fields vs. user fields
- [ ] Use `-o json | jq -r '.MESSAGE'` (install `jq` if needed)

---

## 5. Persistence, Retention, and Disk Usage

### 5.1 The critical trap: volatile vs. persistent

With the default `Storage=auto`, journald writes to disk (`/var/log/journal/`) **only if that directory exists**. Otherwise it keeps logs in **RAM** (`/run/log/journal/`), and **every log is lost at reboot**. In that case, `journalctl --list-boots` shows only boot 0, and `-b -1` says `Specifying boot ID or boot offset has no effect, no persistent journal was found.`

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| `/var/log/journal` by default | Often **missing**, so the journal is volatile. **rsyslog** still writes persistent text logs to `/var/log/messages` etc. | **Present**, so the journal is persistent |
| RHCSA relevance | **"Preserve system journals"** is an exam objective: know how to make it persistent | — |

```bash
ls -ld /var/log/journal /run/log/journal 2>/dev/null
journalctl --header | grep -i 'file path'       # which journal files are in use
journalctl --disk-usage
```

### 5.2 Making the journal persistent (RHCSA task)

**Method A: configuration (explicit, survives everything)**
```bash
sudo mkdir -p /etc/systemd/journald.conf.d
sudo tee /etc/systemd/journald.conf.d/50-persistent.conf > /dev/null <<'EOF'
[Journal]
Storage=persistent
EOF
sudo systemctl restart systemd-journald
```

**Method B: just create the directory (works with `Storage=auto`)**
```bash
sudo mkdir -p /var/log/journal
sudo systemd-tmpfiles --create --prefix /var/log/journal   # sets the right group/ACLs
sudo systemctl restart systemd-journald                    # or: sudo journalctl --flush
```

Many RHEL courses edit the main file instead: if `/etc/systemd/journald.conf` exists (RHEL 9; on RHEL 10 the defaults live in `/usr/lib/systemd/journald.conf` and `/etc` may have no copy), uncomment and set `Storage=persistent` in its `[Journal]` section, then restart `systemd-journald`. The drop-in in Method A has the same effect and survives package updates. Check the effective setting with `systemd-analyze cat-config systemd/journald.conf`.

Verify, and verify again after a reboot:
```bash
ls /var/log/journal/                 # a directory named after the machine ID
sudo reboot
journalctl --list-boots              # now shows -1 and 0
```

> [!tip] Exam tip
> Editing `/etc/systemd/journald.conf` directly (`Storage=persistent` under `[Journal]`) also works and is what many guides show. A drop-in in `journald.conf.d/` is the cleaner modern style. Either way: **restart `systemd-journald`**, and **confirm the directory exists** afterwards.

### 5.3 Retention and size limits

```ini
# /etc/systemd/journald.conf.d/99-production.conf
# (Comments must be on their own lines. journald.conf has no end-of-line comments.)
[Journal]
Storage=persistent
Compress=yes
# Total disk space the persistent journal may use
SystemMaxUse=2G
# Always leave at least this much free on the filesystem holding /var/log/journal
SystemKeepFree=5G
# Size of individual journal files before rotation
SystemMaxFileSize=128M
# Delete entries older than this
MaxRetentionSec=30day
# Rate limiting per service: at most RateLimitBurst messages per RateLimitIntervalSec
RateLimitIntervalSec=30s
RateLimitBurst=10000
# Also pass messages to rsyslog (if it's installed and relies on it)
ForwardToSyslog=yes
```
```bash
sudo systemctl restart systemd-journald
journalctl --disk-usage                         # Archived and active journals take up 1.2G ...
sudo journalctl --rotate                        # close the current files (so they can be vacuumed)
sudo journalctl --vacuum-size=1G                # shrink to 1 GB (oldest archived files first)
sudo journalctl --vacuum-time=14d               # delete archived entries older than 14 days
sudo journalctl --vacuum-files=10
```
The default limit is 10% of the filesystem (max 4 GB) for `SystemMaxUse`. On small cloud disks, the journal plus `/var/log` text logs can still fill `/var`, so set explicit limits (see [[Directory Hierarchy Overview]]).

> [!warning] "Suppressed N messages" means rate limiting
> `systemd-journald[...]: Suppressed 12345 messages from orders-api.service` means the service logged faster than the rate limit allows, and **those messages are gone**. That's usually a crash loop or debug logging left on. Fix the noise, or raise the limit for that unit only: `LogRateLimitIntervalSec=` / `LogRateLimitBurst=` in the service (via `systemctl edit`).

**Practice:**

- [ ] On RHEL, check whether `/var/log/journal` exists and what `journalctl --list-boots` shows
- [ ] Make the journal persistent (method A or B), restart journald, **reboot**, and confirm `--list-boots` now shows `-1`
- [ ] Set `SystemMaxUse=200M` in a drop-in, restart, then run `--disk-usage`, `--rotate`, and `--vacuum-size=100M`

---

## 6. Classic Log Files: What's NOT in the Journal

The journal is not the only place logs live. You need both.

### 6.1 Text logs written by rsyslog (when installed)

| Content | RHEL | Ubuntu |
| :--- | :--- | :--- |
| General system messages | **`/var/log/messages`** | **`/var/log/syslog`** |
| Authentication, sudo, SSH | **`/var/log/secure`** | **`/var/log/auth.log`** |
| Cron | `/var/log/cron` | in `/var/log/syslog` |
| Mail | `/var/log/maillog` | `/var/log/mail.log` |
| Kernel | in `/var/log/messages` | `/var/log/kern.log` |
| Boot messages | `/var/log/boot.log` | (journal) |
| Package installs | `/var/log/dnf.log`, `dnf.rpm.log` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |
| Login history (binary) | `/var/log/wtmp` (`last`), `/var/log/btmp` (`lastb`) | same |
| SELinux / audit | **`/var/log/audit/audit.log`** (`ausearch`, `aureport`) | `/var/log/audit/` only if `auditd` is installed |

Rotated copies: `messages-20261122` (RHEL, uncompressed) vs. `syslog.2.gz` (Ubuntu); see [[Archiving and Compressing]].

> [!note] rsyslog isn't always installed
> **Debian 12+**, many **container images**, and some minimal or cloud builds have **no rsyslog**, so `/var/log/messages`/`syslog` don't exist and the journal is the only source. RHEL and Ubuntu Server still install rsyslog by default (check with `systemctl status rsyslog`). Some organizations remove it deliberately and ship the journal directly.

### 6.2 Applications that log to their own files

Many services write **directly** to files, **bypassing** the journal:
- **nginx**: `/var/log/nginx/access.log`, `error.log`
- **Apache**: `/var/log/httpd/` (RHEL), `/var/log/apache2/` (Ubuntu)
- **PostgreSQL**: `/var/lib/pgsql/data/log/` (RHEL) or `/var/log/postgresql/` (Ubuntu)
- **MySQL/MariaDB**: `/var/log/mysql/`, `/var/log/mariadb/`
- Java apps, vendor software: often `/opt/<app>/logs/` or `/var/log/<app>/`

So `journalctl -u nginx` shows **start/stop messages and early startup errors**, but **not** the access/error logs. Check those with `tail -f /var/log/nginx/error.log`. Their config decides where they log (e.g. `error_log` in nginx.conf).

### 6.3 Audit log (RHEL / SELinux)

SELinux denials and audit events go to **`/var/log/audit/audit.log`** via `auditd`, not to the normal journal views:
```bash
sudo ausearch -m AVC -ts recent              # SELinux denials (see [[File Permissions]])
sudo ausearch -m USER_LOGIN -ts today
sudo aureport --failed --summary
sudo sealert -a /var/log/audit/audit.log     # human-readable SELinux advice (package setroubleshoot-server)
```

**Practice:**

- [ ] RHEL: `sudo tail /var/log/messages /var/log/secure /var/log/cron`; Ubuntu: `sudo tail /var/log/syslog /var/log/auth.log`
- [ ] Install nginx, request a non-existent page, find the 404 in `/var/log/nginx/access.log`, and confirm it's **not** in `journalctl -u nginx`
- [ ] **RHEL:** trigger an SELinux denial (e.g. from [[File Permissions]]) and find it with `ausearch -m AVC -ts recent`

---

## 7. Writing to the Journal

### 7.1 From services (automatic)

Anything a systemd service prints to **stdout/stderr** goes to the journal, tagged with its unit. That's the default (`StandardOutput=journal`), so **don't** add redirections in `ExecStart=` (see [[Creating New Services]] and [[Redirects]]).
- Set the priority of individual lines by prefixing them with `<N>`: `echo "<3>disk full"` = err (as in the lab).
- `SyslogIdentifier=orders` in the unit sets the name shown in each line.
- `StandardOutput=append:/var/log/orders/out.log` writes to a file instead, if you really need it.
- Older units contain `StandardOutput=syslog`. Since systemd 246 that's **deprecated** (it's treated as `journal`), and you'll see a warning in the journal. Remove it or change it to `journal`.

### 7.2 From scripts and the command line

```bash
logger "backup started"                           # identifier = your username
logger -t backup -p user.notice "backup finished: 12 GB"
logger -t backup -p user.err "backup FAILED: disk full"
echo "hello" | systemd-cat -t myscript -p info    # pipe any output into the journal
systemd-cat -t nightly /usr/local/bin/nightly.sh  # run a command; its output goes to the journal
journalctl -t backup -t myscript -t nightly --since today
```
This is perfect for cron jobs and scripts: no log files to rotate, and the messages show up in central log collection. See [[Redirects]] for `exec > >(logger -t name) 2>&1`.

**Practice:**

- [ ] Use `logger -t lab -p user.warning "..."` and `echo ... | systemd-cat -t lab`, then find them with `-t lab`
- [ ] Make a script that logs via `logger`, run it from cron, and find its output in the journal

---

## 8. Common Investigations: Recipes

```bash
# "The service won't start"
systemctl status orders-api
journalctl -xeu orders-api
journalctl -u orders-api -b -n 100 --no-pager

# "What went wrong in the last hour?"
journalctl -p warning --since "1 hour ago"

# "Who logged in / who used sudo?"  (see [[Authentication Logs]])
journalctl _COMM=sshd --since today | grep -E 'Accepted|Failed'
journalctl _COMM=sudo --since today
sudo tail -50 /var/log/secure        # RHEL   (Ubuntu: /var/log/auth.log)

# "Why did the server reboot?"
journalctl --list-boots
journalctl -b -1 -e
last -x reboot shutdown | head

# "Was something killed for using too much memory?"
journalctl -k -g "out of memory|oom-kill|killed process"
journalctl -g "oom" -u orders-api
journalctl -u systemd-oomd          # Ubuntu (and Fedora): the userspace OOM killer

# "Did a program crash (segfault / core dump)?"
journalctl -k -g segfault
coredumpctl list                    # crashes captured by systemd-coredump
coredumpctl info <PID>

# "A disk or hardware problem?"
journalctl -k -p err
journalctl -k -g "I/O error|ata[0-9]|nvme|xfs|ext4-fs error"

# "What did a deployment change at 14:05?"
journalctl --since "14:00" --until "14:15" -o short-iso --no-pager
```

**Practice:**

- [ ] Export one hour of logs to a file with `--no-pager >`
- [ ] Trigger a controlled OOM kill: a transient unit with a tiny `MemoryMax=` that allocates memory, e.g. `sudo systemd-run -p MemoryMax=20M --unit=oomtest python3 -c "x = b'a' * (100*1024*1024)"`. Then find it with `journalctl -u oomtest` and `-k -g oom`

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Persistent journal by default | Often **no** (volatile, `/run/log/journal`) | **Yes** (`/var/log/journal`) |
| rsyslog text logs | Yes: `/var/log/messages`, `secure`, `cron`, `maillog` | Yes: `/var/log/syslog`, `auth.log`, `kern.log`, `mail.log` |
| Groups that can read the journal | `systemd-journal`, `wheel` (via ACL on persistent journals) | `systemd-journal`, `adm` |
| SSH unit name | `sshd` | `ssh` |
| Cron unit name | `crond` | `cron` |
| Audit log | `auditd` running by default: `/var/log/audit/audit.log` | Not installed by default |
| Userspace OOM killer | Not enabled by default | `systemd-oomd` enabled |
| Crash dumps | `kdump` → `/var/crash`; `systemd-coredump` / `abrt` for user programs | `systemd-coredump` (if installed), `apport` → `/var/crash` |
| Rotated text logs | Date suffix, uncompressed | Numbered, gzip-compressed |
| Package logs | `/var/log/dnf.log` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |

---

## 10. What You Will Run Into at Work (Legacy & Modern)

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tail -f /var/log/messages \| grep app` | `journalctl -u app -f` | Precise per-unit filtering; no other services' noise |
| `grep` across rotated files (`zgrep`) | `journalctl --since/--until` (if persistent) | Time-based queries across rotations |
| `dmesg` after a reboot ("the error is gone") | `journalctl -k -b -1` | The kernel log of earlier boots is preserved |
| Volatile journal + rsyslog only | Persistent journal (with size limits) **and/or** rsyslog, plus central shipping | Root-cause analysis after reboots |
| `StandardOutput=syslog` in old units | Default `journal` | Deprecated since systemd 246 |
| Each app writing its own log files and rotation | stdout → journal → shipper (Grafana Alloy → [[Loki]], Fluent Bit/Vector → Elastic/OpenSearch) | One pipeline, structured metadata |
| Logs only on the server | **Central logging** (rsyslog forwarding, journal shippers, SIEM) | Logs survive server compromise or loss; correlate across hosts; compliance (NIS2/DORA-style retention and monitoring) |
| Everyone uses `sudo` to read logs | `systemd-journal` / `adm` groups | Least privilege |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Reading `journalctl` with no filters** and drowning. Start with `-u`, `-b`, `-p`, `--since`.
> 2. **Forgetting `-e` or `-n`** and scrolling through years of logs from the top.
> 3. **Assuming the journal is persistent**: on RHEL it often isn't, and `-b -1` shows nothing.
> 4. **Making it persistent but forgetting to restart `systemd-journald`** (or check the directory).
> 5. **End-of-line comments in `journald.conf`.**
> 6. **Looking for nginx/Apache access errors in `journalctl -u`**: they're in `/var/log/nginx/` or `/var/log/httpd/`.
> 7. **Looking for SELinux denials in the normal logs** instead of `ausearch -m AVC`.
> 8. **Using `sudo` for every log read** instead of `systemd-journal` group membership.
> 9. **Ignoring "Suppressed N messages"**: data was lost.
> 10. **Wrong unit names across distros** (`-u sshd` on Ubuntu shows nothing; it's `ssh`).
> 11. **`journalctl | grep` in scripts without `--no-pager`** (or with a huge time range): slow and noisy.
> 12. **Running `--vacuum-*` and expecting the active file to shrink**: run `--rotate` first.

---

## 12. Self-Check Questions

> [!question]- 1. How do you see the most recent log lines of a service, with explanations?
> `journalctl -xeu SERVICE` (or `journalctl -u SERVICE -n 50`).

> [!question]- 2. How do you follow the logs of two services live?
> `journalctl -u svc1 -u svc2 -f`.

> [!question]- 3. What does `journalctl -p err` show?
> Messages with priority `err` and everything more severe (`crit`, `alert`, `emerg`): priorities 0–3.

> [!question]- 4. How do you look at the last messages before the previous reboot?
> `journalctl -b -1 -e` (this requires a persistent journal).

> [!question]- 5. `journalctl --list-boots` shows only boot 0 although the server has rebooted many times. Why?
> The journal is volatile (stored in `/run/log/journal`), so it's lost at every reboot. Make it persistent.

> [!question]- 6. What are two ways to make the journal persistent?
> Set `Storage=persistent` in `journald.conf` (or a drop-in) and restart `systemd-journald`; or create `/var/log/journal` (with `Storage=auto`) and restart journald/flush.

> [!question]- 7. How do you limit how much disk space the journal uses?
> `SystemMaxUse=` (and `SystemKeepFree=`, `MaxRetentionSec=`) in `journald.conf`; shrink it immediately with `journalctl --vacuum-size=`/`--vacuum-time=`.

> [!question]- 8. Where are the authentication logs on RHEL and on Ubuntu?
> RHEL: `/var/log/secure`. Ubuntu: `/var/log/auth.log`. (Also in the journal, e.g. `_COMM=sshd`/`sudo`.)

> [!question]- 9. Why don't you see nginx's 404 errors in `journalctl -u nginx`?
> nginx writes its access and error logs directly to files in `/var/log/nginx/`. The journal only gets what it prints to stdout/stderr.

> [!question]- 10. How can a colleague read all system logs without having sudo?
> Add them to the `systemd-journal` group (or `adm` on Ubuntu).

> [!question]- 11. What does "Suppressed N messages" mean?
> journald's rate limit dropped messages from a service that logged too fast. Those messages are lost.

> [!question]- 12. How do you send a message from a script to the journal with a tag and a priority?
> `logger -t mytag -p user.err "message"` (or pipe into `systemd-cat -t mytag`).

> [!question]- 13. What's the difference between fields like `_PID` and `MESSAGE` in `-o verbose`?
> Fields starting with `_` are trusted metadata added by journald (the program can't forge them); the others are supplied by the program.

> [!question]- 14. Where do you look for SELinux denials on RHEL?
> `/var/log/audit/audit.log`, via `ausearch -m AVC` (and `sealert`).

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Journal internals, integrity, remote logs, and structured logging.

### A1. Journal storage internals

- Files live in `/var/log/journal/<machine-id>/`: `system.journal` (active), `system@...journal` (archived), and `user-<UID>.journal` (per-user, if `SplitMode=uid`).
- The files are append-only, indexed by field, and compressed (zstd on modern systems). Large fields are compressed individually.
- `journalctl --verify` checks file consistency. Corrupted files (after crashes) are skipped and renamed with a `~` suffix.
- Read a journal from **another** system (a rescue disk, a backup, a dead server's disk): `journalctl -D /mnt/var/log/journal` or `--file=path.journal`. That's how you investigate a server that no longer boots.

### A2. Forward Secure Sealing (tamper evidence)

The journal's "trusted fields" prevent **programs** from faking their identity, but **root** can still edit or delete journal files. For tamper **evidence**:
```bash
sudo journalctl --setup-keys        # generates a sealing key; store the verification key OFF the server
sudo journalctl --verify --verify-key=<key>
```
In practice, the stronger control is **shipping logs off the host in real time** (central logging/SIEM), so an attacker who becomes root can't erase the evidence.

### A3. Remote and central logging

- **rsyslog forwarding**: `*.* @@logserver.example.com:514` (TCP; use TLS in production) in `/etc/rsyslog.d/*.conf`. Classic and universal, and SIEMs accept it.
- **systemd-journal-upload / systemd-journal-remote**: ship native journal entries (with all fields) to a central journal server over HTTPS.
- **Agents**: Grafana Alloy (→ [[Loki]]; it replaced Promtail, end of life since March 2026), Fluent Bit, Vector, Elastic Agent/Filebeat, and the OpenTelemetry Collector read the journal (`journald` input) and files.
- **Containers**: Podman can log to the journal (`--log-driver=journald`), and you filter with `CONTAINER_NAME=web`. Kubernetes uses per-container files under `/var/log/pods/`.
- `journalctl -M <container>` / `--machine=` reads the journal of systemd-nspawn containers and VMs registered with `machinectl`.

### A4. Structured logging from your own code

Programs can send fields directly to journald (via `sd_journal_send` or the `systemd.journal` Python module, or by writing the native protocol to `/run/systemd/journal/socket`):
```python
from systemd import journal
journal.send("Order processed", PRIORITY=6, ORDER_ID="A-1042", DURATION_MS="83")
```
Then `journalctl ORDER_ID=A-1042` finds it instantly, with no regex needed. JSON logging to stdout + a shipper is the more portable alternative across platforms.

### A5. Per-unit log controls

In a service unit (via `systemctl edit`):
```ini
[Service]
# drop debug messages from this unit at the source
LogLevelMax=info
LogRateLimitIntervalSec=10s
LogRateLimitBurst=2000
SyslogIdentifier=orders
LogExtraFields=TEAM=payments ENV=prod
# a separate journal "namespace" with its own retention (journalctl --namespace=payments)
LogNamespace=payments
```
`LogExtraFields=` is handy for routing in central logging (`journalctl TEAM=payments`).

### A6. Performance and large journals

- Queries on indexed fields (`-u`, `_PID`, `-b`, `-p`, `--since`) are fast. `-g` and piping to `grep` scan message text and are slower on big journals.
- `--no-pager --quiet` in scripts. `-n` bounds the output.
- `--cursor`, `--after-cursor`, and `--show-cursor` let scripts process new entries incrementally ("everything since the last run").
- Very high log volume (thousands of lines per second) costs CPU and I/O. Rate limits, `LogLevelMax=`, and shipping to a central system with sampling or aggregation are the fixes.

**Practice:**

- [ ] Run each recipe in section 8 on your VMs and note what you find

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| A service's logs (latest) | `journalctl -u NAME -e` · `-n 50` · with hints `journalctl -xeu NAME` |
| Follow live | `journalctl -u NAME -f` · several: `-u A -u B -f` |
| Time window | `--since "1 hour ago"` · `--since today` · `--since "YYYY-MM-DD HH:MM" --until ...` |
| Errors only | `journalctl -p err -b` · range `-p warning..err` |
| Search text | `journalctl -u NAME -g "timeout\|failed"` |
| By program / PID / user / tag | `_COMM=sshd` · `_PID=123` · `_UID=1001` · `-t tag` |
| Kernel | `journalctl -k` · previous boot `-k -b -1` |
| Boots | `journalctl --list-boots` · previous boot end `-b -1 -e` |
| Formats | `-o short-iso` · `-o cat` · `-o verbose` · `-o json` |
| Without pager (scripts) | `--no-pager` |
| Field values | `journalctl -F _SYSTEMD_UNIT` |
| Persistent journal | `Storage=persistent` in `/etc/systemd/journald.conf(.d/)` or `mkdir /var/log/journal` → `systemctl restart systemd-journald` |
| Disk usage / cleanup | `journalctl --disk-usage` · `--rotate` · `--vacuum-size=1G` · `--vacuum-time=14d` |
| Log from scripts | `logger -t tag -p user.err "msg"` · `cmd \| systemd-cat -t tag` |
| Logs without sudo | add user to `systemd-journal` (Ubuntu also `adm`) |
| Text logs | RHEL `/var/log/messages`, `secure`, `cron` · Ubuntu `/var/log/syslog`, `auth.log` |
| SELinux denials (RHEL) | `sudo ausearch -m AVC -ts recent` |
| Crashed programs | `coredumpctl list` · OOM: `journalctl -k -g oom` |
| Read a journal from another disk | `journalctl -D /mnt/var/log/journal` |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Creating New Services]], [[Starting / Stopping Services]], [[Checking Service Status]]
- **Related Spine Notes:** [[Authentication Logs]], [[12 - Booting Linux]], [[14 - Logs Management]], [[Loki]]
