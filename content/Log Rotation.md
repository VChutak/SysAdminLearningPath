---
title: "Log Rotation"
parent: "[[14 - Logs Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Log Rotation (logrotate Architecture, copytruncate vs. postrotate & Dry-Run Testing)"
  - "Log Rotation logrotate"
  - "logrotate"
tags: [devops, linux, rhcsa, linux-plus, logrotate, disk-space, logs, cron, systemd-timer, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Log Rotation (`logrotate` Architecture, `copytruncate` vs. `postrotate` & Dry-Run Testing)

**Parent:** [[14 - Logs Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Unrotated application logs are the **#1 cause of root/var filesystem exhaustion outages** on Linux servers. **`logrotate`** automates compressing, renaming, mailing, and purging aged log files on a scheduled cadence (triggered daily via **`logrotate.timer`** on modern systemd distros or `/etc/cron.daily/logrotate` on legacy systems). Writing custom `/etc/logrotate.d/` drop-ins and testing them with **`logrotate -d`** is a core operational and certification skill.

> [!abstract] What you will be able to do after this note
> - Explain **what rotation is** (rename → new file → signal → compress → delete old) and why open file descriptors make it tricky
> - Read the distro's real configs and write your own `/etc/logrotate.d/` drop-in
> - Choose between **`create` + `postrotate`** and **`copytruncate`**, and between time- and size-based rotation
> - **Test safely** (`-d`, `-v`, `-f`, a private state file) and find out why a rotation did not happen
> - Know how rotation is **scheduled** (timer vs cron), including hourly rotation
> - Recognize when logrotate isn't the right tool (journald, containers, central logging)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Locate and interpret log files; manage `systemd-journald` persistence; keep `/var` from filling; use `systemd` timers |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **5.2** Hardware, storage and OS issues. Topics: **Log management**: `logrotate`, `rsyslog`, `journald`, `/var/log`, disk-space troubleshooting |
> | **LPIC-1 (v5.0)** | **108.2** System logging. Topics: `logrotate`, rsyslog, journald size limits |
> | **LFCS** | Essential Commands: Troubleshoot diskspace issues; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> Know the three layers: **`/etc/logrotate.conf`** (global defaults + `include`), **`/etc/logrotate.d/*`** (one file per application) and the **state file**. Know the common directives (`daily/weekly/monthly`, `rotate N`, `compress`, `missingok`, `notifempty`, `create`, `postrotate`…`endscript`) and the test flags: **`-d`** (dry run), **`-f`** (force), **`-v`** (verbose). Remember: logrotate is **not a daemon**, it is run by a timer/cron job.

---

## 0. Set Up a Practice Area (No Root Needed)

You can learn `logrotate` as a normal user with **your own config and state file**, without touching the real system:
```bash
mkdir -p ~/lrlab/logs && cd ~/lrlab
printf 'line 1\nline 2\n' > logs/app.log          # a pretend application log

cat > test.conf <<'EOF'
# comments must be on their OWN line (see Section 3)
/home/YOURUSER/lrlab/logs/*.log {
    rotate 3
    daily
    missingok
    notifempty
    compress
    delaycompress
    dateext
    create 0640
}
EOF
sed -i "s|YOURUSER|$USER|" test.conf              # put your user name in the path

logrotate -d -s ~/lrlab/state test.conf           # DRY RUN: shows what it WOULD do (touches nothing)
logrotate -v -f -s ~/lrlab/state test.conf        # really rotate once (-f forces, because "daily" isn't due yet)
ls -l logs/                                       # app.log (new, empty) + app.log-YYYYMMDD
```
`-s` points to a **private state file**, so your experiment cannot disturb the system's real rotation state. Repeat the `-f` command a few times to watch `delaycompress`, `dateext`, and `rotate 3` (oldest removed) in action. Clean up with `rm -rf ~/lrlab`.

---

## 1. How `logrotate` Is Structured (`/etc/logrotate.conf` & `/etc/logrotate.d/`)

> [!model] Mental model: rename, start fresh, tell the program, clean up
> A program writes to an open **file descriptor**, not to a name. Rotation renames the file, creates a new empty one, and then has to make the program **reopen** its log (a signal or a reload); otherwise it keeps writing into the renamed file. `copytruncate` avoids the reopen by copying and emptying the file in place, at the cost of possibly losing lines written in between.

```flow
title: One rotation with create and postrotate
app.log | the program holds it open
-> rename
app.log.1 | the program still writes here
-> create a new app.log, then postrotate
signal or reload | the program reopens app.log
-> later runs
compress, delete beyond rotate N | app.log.2.gz ... removed
```

- **`/etc/logrotate.conf`:** Global defaults (`weekly`, `rotate 4`, `create`, `dateext`, `include /etc/logrotate.d`).
- **`/etc/logrotate.d/<app>`:** Per-service drop-in policies (`nginx`, `rsyslog`, `dnf`, `apt`, and your custom microservices).
- **State file:** database recording the exact date each log file was last rotated. **RHEL:** `/var/lib/logrotate/logrotate.status`; **Ubuntu:** `/var/lib/logrotate/status`. (Older systems: `/var/lib/logrotate.status`.)

**How a run works:** the timer starts `logrotate /etc/logrotate.conf`. It reads the global settings, **includes every file** in `/etc/logrotate.d/`, and for each log pattern checks the state file: *is this log due* (time elapsed or size exceeded)? If yes, it executes the policy; if not, it does nothing. Because it only acts when it runs, **rotation can never be more frequent than the scheduler** (Section 5).

**Anatomy of a rule:**
```
/path/one.log /path/two/*.log {     # one or more files or globs, then a block
    directive
    directive value
    …
}
```
**Rotation steps (default `create` mode):** (1) rename `app.log` → `app.log.1` (shifting older ones up: `.1`→`.2`…), (2) create a new empty `app.log`, (3) run `postrotate` so the application reopens its log, (4) compress old files, (5) delete rotations beyond `rotate N`.

---

## 2. Production `/etc/logrotate.d/orders-api` Blueprint

```conf
# /etc/logrotate.d/orders-api
# (comments are only allowed on their own lines. Trailing comments after a directive are not supported.)
/var/log/orders-api/*.log {
    # Rotate every day (options: hourly, daily, weekly, monthly)
    daily
    # Also rotate when a file exceeds 200 MB at the time logrotate runs
    maxsize 200M
    # Keep 14 rotated archives before deleting the oldest
    rotate 14
    # Compress rotated files with gzip (.gz)
    compress
    # Delay compression by 1 cycle (keeps the newest rotation uncompressed while the app finishes writing)
    delaycompress
    # Do not throw an error if the log file is missing
    missingok
    # Skip rotation if the log file is empty (0 bytes)
    notifempty
    # Append -YYYYMMDD suffix instead of .1, .2 (cleaner for S3/backup sync)
    dateext
    # Recreate a fresh empty log file with strict permissions & owner:group
    create 0640 orders adm
    # Run postrotate ONCE after rotating all *.log matches, not once per file
    sharedscripts
    postrotate
        # Signal daemon (e.g., SIGHUP or SIGUSR1) to close the old file and open the newly created log
        systemctl reload orders-api >/dev/null 2>&1 || true
    endscript
}
```

> [!warning] Watch out
> 1. **Inline comments** (`daily  # Rotate every day…`) are not valid logrotate syntax. Comments must be on lines of their own; depending on the version, a trailing comment is a parse error (`unexpected text`/unknown option) or is silently mis-parsed. Inside `postrotate … endscript` the content is a **shell script**, so `#` comments there are fine.
> 2. **`missingok`** means "don't complain if the **log file** doesn't exist", not "if the directory is empty".
> 3. **`maxsize`** does not rotate "immediately": it is evaluated **only when logrotate runs**. With a daily timer, a file that hits 200 MB at 09:00 waits until the next run (see Section 5 for faster schedules).

**Directive reference (the ones you will meet):**

| Directive | Meaning |
| :--- | :--- |
| `hourly` / `daily` / `weekly` / `monthly` / `yearly` | Time-based rotation (hourly needs an hourly scheduler) |
| `size N` | Rotate **only** when larger than N (ignores time) |
| `maxsize N` | Rotate when larger than N **or** when the time interval is due |
| `minsize N` | Rotate when the interval is due **and** the file is at least N |
| `rotate N` | Keep N old logs (`0` = delete instead of keep) |
| `maxage N` | Delete rotated logs older than N days |
| `compress` / `nocompress` | Compress old logs (gzip by default); `compresscmd`, `compressext`, `compressoptions` pick e.g. `xz`/`zstd` |
| `delaycompress` | Don't compress the **most recent** rotation yet |
| `create MODE USER GROUP` | Make a new empty log after rotating |
| `copytruncate` | Copy then truncate in place (see Section 3) |
| `copy` | Copy but leave the original untouched |
| `missingok` / `nomissingok` | OK if the log is missing |
| `notifempty` / `ifempty` | Don't / do rotate empty logs |
| `dateext`, `dateformat -%Y%m%d-%H%M%S`, `dateyesterday` | Date suffix instead of numbers |
| `olddir DIR` / `noolddir` | Put rotated logs in another directory (same filesystem) |
| `su USER GROUP` | Run the rotation as that user/group (needed for non-root-owned directories) |
| `sharedscripts` | Run `prerotate`/`postrotate` once for all matched files |
| `prerotate` … `endscript` / `postrotate` … `endscript` | Commands before/after rotation |
| `firstaction` / `lastaction` | Once before/after **all** logs of the block |
| `mail ADDR` / `mailfirst` / `maillast` / `nomail` | Mail the log being deleted/rotated (needs a working MTA; rarely used today) |
| `include PATH` | Include a file or directory of configs |
| `tabooext` | File extensions logrotate ignores in `include`d directories (e.g. `.rpmnew`, `.dpkg-old`) |
| `shred` / `shredcycles N` | Securely overwrite deleted logs (slow; of limited value on SSD/CoW) |

---

## 3. Critical Production Design Choice: `create` + `postrotate` vs. `copytruncate`

Because Linux processes write to open **File Descriptors (Inodes)** rather than filenames, simply renaming `app.log` → `app.log.1` causes the running application to **keep writing into `app.log.1`** until signaled to reopen its log path!

| Rotation Strategy | How It Works | When to Use It & Trade-Offs |
| :--- | :--- | :--- |
| **`create` + `postrotate` signal** *(Preferred Standard)* | `logrotate` atomically renames `app.log` → `app.log.1`, creates an empty `app.log`, and sends `SIGUSR1`/`SIGHUP` (`nginx -s reopen`, `systemctl reload`) so the daemon switches file descriptors cleanly | **Zero dropped log lines** and zero I/O copy overhead; requires the application to support reopening log files on signal |
| **`copytruncate`** *(Fallback for Legacy Apps)* | `logrotate` copies `app.log` → `app.log.1` and then truncates `app.log` to `0` bytes in place without signaling the process | Required for legacy Java/Python apps that hold a hardcoded FD forever and cannot handle `SIGHUP`. **Warning:** Can lose log lines written during the brief millisecond copy window and spikes disk I/O on multi-GB logs! |

**More detail on `copytruncate`:** it cannot be combined with `create` (nothing is created), it needs **double the space** briefly (a full copy), and the application must have opened the file in **append mode** (`O_APPEND`, e.g. `>>`). Without append mode the app keeps writing at its old offset after the truncate and the file turns into a **sparse file full of NUL bytes**. Prefer a signal or a restart whenever the app supports it.

**Which signal?** Check the application's docs: nginx → `USR1` (`nginx -s reopen`); rsyslog → `HUP` (or `systemctl kill -s HUP rsyslog.service`); Apache → `systemctl reload httpd` (graceful); `sshd`/`cron` → don't rotate with signals, they log via syslog/journald. A service that has *no* reload and no reopen but needs rotation can be restarted in `postrotate` (`systemctl restart …`), with the downtime that implies, or use `copytruncate`.

> [!example] Where you will see which
> RHEL's `/etc/logrotate.d/syslog` (rsyslog) uses `sharedscripts` + `postrotate` with `HUP`; `/etc/logrotate.d/nginx` (Ubuntu) uses `USR1` via `invoke-rc.d nginx rotate`; MySQL/PostgreSQL logs often use `copytruncate` or an internal `FLUSH LOGS`. Read these files; they are the best real-world examples.

---

## 4. Testing & Forcing `logrotate` Safely (`-d` Dry-Run vs. `-f` Force)

```bash
# 1. DRY-RUN (-d = debug mode): Parses config, checks timestamps, and prints exact actions WITHOUT touching files!
sudo logrotate -d /etc/logrotate.d/orders-api

# 2. FORCE immediate rotation (-f) of a specific drop-in config (useful after fixing a full disk):
sudo logrotate -f /etc/logrotate.d/orders-api

# 3. Verify systemd timer schedule for automatic daily rotation:
systemctl status logrotate.timer
```

Reading and using the output:
- `-d` implies `-v` (verbose) and **changes nothing, including the state file**. Look for lines like `considering log /var/log/orders-api/app.log`, `log needs rotating` or `log does not need rotating`, `renaming … to …`, `running postrotate script`, and **`error:`** lines (syntax, permissions).
- **Test the whole chain, not just one file:** a drop-in tested alone does not see the global defaults. Use `sudo logrotate -d /etc/logrotate.conf` to simulate exactly what the timer will do (it includes every drop-in; a syntax error in *one* file can make logrotate report an error for the whole run).
- `-f` **forces** rotation even if it's not due, and it **shifts your retention**: forcing seven times in a row throws away seven old logs. Use it for tests on a copy or after a full-disk emergency.
- `-v` (verbose, real run) is what to put in a troubleshooting run; `-s FILE` uses an alternate state file (safe experiments); `-l FILE` logs to a file.
- **Why wasn't my log rotated?** Common answers: not due yet (check the state file), `notifempty` and the file is empty, the path/glob doesn't match, `missingok`, a permissions error (below), or logrotate never ran (check the timer/cron).
- **Check state and last runs:** `cat /var/lib/logrotate/logrotate.status` (RHEL) or `/var/lib/logrotate/status` (Ubuntu); `systemctl list-timers logrotate.timer`; `journalctl -u logrotate.service -n 50`.

> [!note] `-d` does not run your `postrotate` script
> The dry run only prints that it would. Test the reload command by hand once (`sudo systemctl reload orders-api`) and confirm the app reopens its file (`ls -l /proc/$(pidof orders-api)/fd | grep log`).

---

> [!lab] Lab `logrotate-app`: Rotate an application's logs
> Write `/etc/logrotate.d/myapp` for `/var/log/myapp/*.log`: daily, keep 14, compressed, and no errors when a log is missing or empty. Test it with `logrotate -d`, then force a rotation.
>
> ```bash
> lab setup logrotate-app
> lab shell
> lab check logrotate-app
> ```
>
> - [ ] Lab `logrotate-app` passed

## 5. How Rotation Is Scheduled (Timer vs. Cron)

| | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Scheduler | **`logrotate.timer`** → `logrotate.service` (RHEL 9 and 10; RHEL 8 may still use `/etc/cron.daily/logrotate`: check) | **`logrotate.timer`** (20.04+); the legacy `/etc/cron.daily/logrotate` script exists but exits if the timer is active |
| Check | `systemctl list-timers \| grep logrotate`; `ls /etc/cron.daily/` | same |
| Config | `/etc/logrotate.conf`, `/etc/logrotate.d/` | same |
| State file | `/var/lib/logrotate/logrotate.status` | `/var/lib/logrotate/status` |
| Package | `logrotate` | `logrotate` |
| Default global policy | `weekly`, `rotate 4`, `create`, `dateext`, `compress` is commented out (varies by release) | `weekly`, `rotate 4` (or 4 weeks), `create`, `su root adm` |

The timer starts the job roughly **once a day** (often with a randomized delay of up to an hour). So `hourly` or `maxsize` in a drop-in has **no effect until logrotate is run more often**.

**To rotate hourly (or check size more often)**, override the timer, **clearing the old value first** (otherwise both schedules apply):
```bash
sudo systemctl edit logrotate.timer
# in the editor:
[Timer]
OnCalendar=
OnCalendar=hourly
# save, then:
sudo systemctl daemon-reload && systemctl list-timers logrotate.timer
```
(On cron-based systems: move or copy the job into `/etc/cron.hourly/`.) With hourly runs and `dateext`, use a finer **`dateformat -%Y%m%d%H`** or two rotations in one day will try to create the same file name and fail.

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **`logrotate` Skipping Custom App Logs Due to Parent Directory Permissions (`su user group`):**
   - If `/var/log/orders-api/` is **writable by a non-root group or by everyone** (for example owned by `orders:orders` with mode `0775` or `0777`), `logrotate` refuses to rotate files inside it (`error: skipping "/var/log/orders-api/app.log" because parent directory has insecure permissions (It's world writable or writable by group which is not "root")`). Fix it either by tightening the directory (`chmod 0755`) **or** by telling logrotate to act as the owner with **`su orders orders`** inside the `/etc/logrotate.d/orders-api` block. Using `su` is the usual answer when the app, not root, owns the directory.
2. **Rotating Logs More Frequently Than Daily (`hourly`):**
   - Setting `hourly` inside `/etc/logrotate.d/myapp` does **nothing** if `logrotate.timer` only triggers once every 24 hours! To run hourly rotation, override `OnCalendar=hourly` on `logrotate.timer` (`sudo systemctl edit logrotate.timer`, and clear the old `OnCalendar=` first as shown in Section 5).
3. **Modern 12-Factor Apps Writing to `stdout`/`stderr`:**
   - Cloud-native services running under `systemd` or [[Kubernetes Basics|Kubernetes]] write directly to `stdout`/`stderr` rather than `/var/log/*.log`—letting `systemd-journald` (`SystemMaxUse=`) or the container runtime (`--log-opt max-size=50m --log-opt max-file=5`) handle rotation automatically.
4. **Deleted-but-open files keep eating space.** If a log was removed (or rotation deleted it) while the app still has it open, `df` stays full: `sudo lsof +L1` or `sudo lsof | grep deleted`. Fix: reload/restart the app (or truncate through `/proc/PID/fd/N` as `: > /proc/PID/fd/N`). Never `rm` a big live log; truncate it: `: > /var/log/app.log` ([[Inodes]], [[Available Memory / Disk]]).
5. **SELinux (RHEL).** A custom log directory outside `/var/log` may have the wrong context, so logrotate (running as `logrotate_t`) is denied: `ls -Z`, `ausearch -m avc -ts recent`, `semanage fcontext -a -t var_log_t '/srv/app/logs(/.*)?'` then `restorecon -Rv`. Rotating in an unusual path also needs `olddir` on the same filesystem.
6. **Wildcards that match too much** (`/var/log/*.log` also catches already-rotated `*.log` files or other apps' logs). Be specific, and check that no two blocks (or two files in `logrotate.d`) list the **same file**: logrotate reports `duplicate log entry`.
7. **Time-of-run surprises:** with `daily`, the actual time is whenever the timer fires (often early morning), so "daily" logs don't align to midnight; date stamps in file names reflect the run date.
8. **`compress` hides logs from simple tools.** `grep` can't read `.gz` (use `zgrep`, `zcat`, `zless`); the most recent rotation stays plain text if you use `delaycompress`.
9. **Rotation while a log is being tailed:** `tail -f` follows the old file; use `tail -F` ([[Reading & Filtering Logs]]).
10. **Disk full → logrotate itself can fail** (can't compress or create). Free space first (`journalctl --vacuum-size=200M`, remove old archives), then run `logrotate -f`.
11. **Applications with their own rotation** (Java `logback`, Python `RotatingFileHandler`, nginx `logrotate` + USR1, database engines) can conflict with logrotate: pick one mechanism per file.
12. **journald is not rotated by logrotate.** Control it with `/etc/systemd/journald.conf` (`SystemMaxUse=`, `MaxRetentionSec=`), `journalctl --vacuum-time=2weeks`, and `Storage=persistent` ([[System Logging|System Logging (rsyslog & journald)]]).
13. **Large rotated archives need shipping.** Rotating locally is not backup: forward logs to a central system ([[Centralized Logging]]) before they are deleted.
14. **Security/compliance:** logs may require retention periods (e.g. 90 days, 1 year) and tamper protection. `rotate N` and `maxage` must match policy; copy to WORM storage or a SIEM.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `/etc/cron.daily/logrotate` | `logrotate.timer` (systemd) | Logged, schedulable, `systemctl list-timers` |
| `rotate 4` / `weekly` defaults only | Per-app policies sized to volume and retention | Avoid surprises |
| Numeric suffixes (`app.log.1.gz`) | `dateext` | Sortable and sync-friendly |
| `copytruncate` everywhere | `create` + `postrotate` signal/reload | No lost lines, no sparse files |
| Mailing logs (`mail root`) | Central logging, alerts | Nobody reads mailed logs |
| Hand-written `find … -mtime +30 -delete` cron jobs | `rotate`, `maxage`, `systemd-tmpfiles` (`/etc/tmpfiles.d/*.conf`, `e`/`d` entries) | Declarative, consistent |
| App-specific log files | `stdout` + journald/container runtime, **structured JSON logs** | Rotation/retention handled once, centrally |
| `gzip` only | `compresscmd /usr/bin/zstd` + `compressext .zst` | Faster, better ratio (check tooling supports it) |
| Logs on the root filesystem | Separate `/var/log` (or `/var`) partition/LV, with monitoring on usage | A runaway log can't take the system down |
| Reading rotated files by hand | Central search (Loki, ELK/OpenSearch, Splunk), `journalctl` | History across hosts |
| Polling `df` manually | Alerts on filesystem usage and inode usage | Catch it before the outage |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Inline `# comments`** after directives.
> 2. **Never testing** (`-d`) before shipping a config.
> 3. **Forgetting the reload/`postrotate`**, so the app keeps writing to the old, renamed file.
> 4. **Using `copytruncate` out of habit**, then losing lines or getting NUL-filled files.
> 5. **Expecting `hourly`/`maxsize` to act** without a more frequent scheduler.
> 6. **Using `-f` as a routine tool** and destroying retention.
> 7. **Group/world-writable log directories** without `su`.
> 8. **Using a glob that matches rotated files.**
> 9. **Deleting a big live log with `rm`** (space is not freed while the app holds it open).
> 10. **Assuming logrotate rotates `journald`.**
> 11. **Forgetting `missingok`/`notifempty`** and getting error mails or empty archives.
> 12. **Testing as the wrong user** (the timer runs as root with a specific SELinux context).

---

## 9. Hands-On Certification Checklist

- [ ] Inspect `/etc/logrotate.conf` and `/etc/logrotate.d/nginx` (or `rsyslog`) to see real distro configurations
- [ ] Write a custom `/etc/logrotate.d/test-app` configuration with `daily`, `maxsize 50M`, `rotate 7`, `compress`, `delaycompress`, `create`, and `postrotate`
- [ ] Validate your configuration with `sudo logrotate -d /etc/logrotate.d/test-app` and force a test rotation with `sudo logrotate -f`
- [ ] Work through the Section 0 lab: rotate several times with `-f` and watch `delaycompress`, `dateext` and `rotate 3`
- [ ] Run `sudo logrotate -d /etc/logrotate.conf` and read **every** line; identify one log that "does not need rotating" and say why
- [ ] Find the state file on your distro and read the last-rotated date of a log
- [ ] Break the config on purpose with an inline comment, read the error from `-d`, then fix it
- [ ] Reproduce the **insecure parent directory** error (`chmod 0775` a directory owned by another user) and fix it with `su` and again with `chmod`
- [ ] Show the `copytruncate` NUL-byte problem: write with `exec 3> app.log` (no append), run a `copytruncate` rotation, write again, and inspect with `od -c` or `hexdump -C`
- [ ] Find which scheduler runs logrotate on your system and change it to hourly with a drop-in override, then restore it
- [ ] Simulate a full disk caused by logs (a large file under `/var/log` in a lab VM), find it with `du -xh /var/log | sort -rh | head`, free the space safely, then run `logrotate -f`
- [ ] Set journald limits (`SystemMaxUse=500M`) in `/etc/systemd/journald.conf.d/size.conf`, restart `systemd-journald` and verify with `journalctl --disk-usage`
- [ ] Create a deleted-but-open file (`tail -f x` in one terminal, `rm x` in another), then find it with `lsof +L1`

---

## 10. Self-Check Questions

> [!question]- 1. Is `logrotate` a daemon?
> No. It is a program run periodically by a systemd timer or cron job.

> [!question]- 2. Where do global and per-application settings live?
> `/etc/logrotate.conf` (global, with `include /etc/logrotate.d`) and `/etc/logrotate.d/<app>` for applications.

> [!question]- 3. Why does an application keep writing to `app.log.1` after a plain rename?
> It holds an open file descriptor to the inode, not the name. It must be signalled to reopen, or the file must be copied and truncated.

> [!question]- 4. When would you choose `copytruncate`, and what are its drawbacks?
> For apps that can't reopen logs. It can lose lines written during the copy, needs extra space/I/O, and can create NUL-filled sparse files if the app doesn't append.

> [!question]- 5. What does `logrotate -d` do?
> A dry run: it parses the config and prints what it would do without changing files or the state file.

> [!question]- 6. Why might `hourly` in a drop-in not work?
> The scheduler (timer/cron) only runs logrotate once a day; make it run hourly.

> [!question]- 7. What do `su user group` and the "insecure permissions" error have to do with each other?
> The log directory is group/world writable; either tighten it or use `su` so logrotate rotates as the directory's owner.

> [!question]- 8. What does `delaycompress` do?
> Postpones compressing the newest rotated file until the next rotation.

> [!question]- 9. What does `sharedscripts` do?
> Runs `postrotate`/`prerotate` once for all matched files instead of once per file.

> [!question]- 10. How does log rotation work for systemd services that log to the journal?
> Not via logrotate; journald limits (`SystemMaxUse`, `MaxRetentionSec`) and `journalctl --vacuum-*` control it.

> [!question]- 11. A disk is full but you deleted the big log; why does `df` still show it full?
> A process holds it open. Find it with `lsof +L1` and restart/reload the process or truncate through `/proc/PID/fd`.

> [!question]- 12. Where is the state file on RHEL and on Ubuntu?
> RHEL: `/var/lib/logrotate/logrotate.status`; Ubuntu: `/var/lib/logrotate/status`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Size-based schemes, per-app signal handling, alternative compressors, and automating checks.

### A1. Size- and time-based policies compared
```conf
# time only:           daily
# size only:           size 100M              (ignores time; rotates when above 100 MB at run time)
# time OR size:        daily + maxsize 100M   (rotate if the day is up OR the file is over 100 MB)
# time AND min size:   daily + minsize 10M    (rotate daily, but skip small files)
```
For size limits to bite quickly, run logrotate **more often** (hourly timer, or a custom 10-minute timer calling `logrotate /etc/logrotate.d/orders-api`).

### A2. A dedicated timer for one fast-growing log
```ini
# /etc/systemd/system/logrotate-orders.service
[Service]
Type=oneshot
ExecStart=/usr/sbin/logrotate -s /var/lib/logrotate/orders.status /etc/logrotate.d/orders-api

# /etc/systemd/system/logrotate-orders.timer
[Timer]
OnCalendar=*:0/10
Persistent=true
[Install]
WantedBy=timers.target
```
Use a **separate state file** and exclude that drop-in from the global run (keep the config outside `/etc/logrotate.d/`, e.g. `/etc/logrotate-orders.conf`) so the two runs don't both manage it.

### A3. Compression choices
```conf
compress
compresscmd /usr/bin/zstd
compressext .zst
compressoptions -T0 -6
uncompresscmd /usr/bin/unzstd
```
`zstd` is much faster than gzip at similar or better ratios; confirm the tooling that reads your logs (`zstdcat`, central shippers) supports it.

### A4. Hooks: `prerotate`, `firstaction`, `lastaction`
```conf
firstaction
    /usr/local/bin/flush-app-buffers
endscript
lastaction
    /usr/local/bin/ship-to-s3 /var/log/orders-api/*-????????.gz
endscript
```
Scripts run **as root** (or the `su` user). A non-zero exit of `prerotate` **aborts** that rotation; for `postrotate`, add `|| true` if a failed reload must not fail the whole run.

### A5. `systemd-tmpfiles` and `journald` as alternatives
```ini
# /etc/tmpfiles.d/orders-tmp.conf   → clean files older than 7 days in a spool directory
e /var/tmp/orders 0750 orders orders 7d
```
```ini
# /etc/systemd/journald.conf.d/size.conf
[Journal]
Storage=persistent
SystemMaxUse=500M
SystemKeepFree=1G
MaxRetentionSec=1month
```
Use `systemd-tmpfiles` for temp/spool cleanup, journald for service logs, and logrotate for classic text log files.

### A6. Detect problems automatically
```bash
sudo logrotate -d /etc/logrotate.conf 2>&1 | grep -i error            # config errors, all drop-ins
systemctl status logrotate.service --no-pager                        # did the last scheduled run succeed?
journalctl -u logrotate.service --since yesterday | tail
df -h /var /var/log; df -i /var                                       # space and inodes
sudo du -xh /var/log | sort -rh | head -10                            # biggest logs
```
Wire these into monitoring: **alerts on `/var` usage** (e.g. >80 %) and on a failed `logrotate.service`, and ship logs centrally ([[Centralized Logging]]).

### A7. Containers and Kubernetes
Docker: `--log-driver json-file --log-opt max-size=50m --log-opt max-file=5` (or in `/etc/docker/daemon.json`); Podman/CRI-O and the kubelet rotate container logs (`containerLogMaxSize`, `containerLogMaxFiles`). Application logs inside the container should go to **stdout/stderr**, not to files that nobody rotates.

---

## Quick Cheat Sheet

| Goal | Command / directive |
| :--- | :--- |
| Dry run one drop-in | `sudo logrotate -d /etc/logrotate.d/app` |
| Dry run everything | `sudo logrotate -d /etc/logrotate.conf` |
| Force a rotation (shifts retention!) | `sudo logrotate -f /etc/logrotate.d/app` |
| Verbose real run | `sudo logrotate -v /etc/logrotate.conf` |
| Private test (no root) | `logrotate -v -f -s ~/state test.conf` |
| Scheduler | `systemctl list-timers logrotate.timer` · `/etc/cron.daily/logrotate` |
| State file | RHEL `/var/lib/logrotate/logrotate.status` · Ubuntu `/var/lib/logrotate/status` |
| Basic policy | `daily` · `rotate 14` · `compress` · `delaycompress` · `missingok` · `notifempty` · `create 0640 user group` |
| Size-triggered | `maxsize 200M` (needs frequent runs) · `size 100M` |
| Names | `dateext` · `dateformat -%Y%m%d-%H` |
| App must reopen | `postrotate … endscript` (+ `sharedscripts`) |
| Can't reopen | `copytruncate` (append mode required) |
| Non-root owned dir | `su user group` |
| Hourly | override `logrotate.timer` with `OnCalendar=` then `OnCalendar=hourly` |
| Journald limits | `SystemMaxUse=` · `journalctl --vacuum-size=200M` |
| Deleted-but-open | `sudo lsof +L1` |
| Compressed logs | `zcat` · `zgrep` · `zless` |

---

## Connections
- **Parent:** [[14 - Logs Management]]
- **Sibling Sub-Nodes:** [[Logs Location]], [[Reading & Filtering Logs]], [[System Logging|System Logging (rsyslog & journald)]], [[Centralized Logging]]
- **Related Spine Notes:** [[Available Memory / Disk]], [[Inodes]], [[09 - Service Management (systemd)]]
