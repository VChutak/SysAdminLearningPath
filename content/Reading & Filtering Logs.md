---
title: "Reading & Filtering Logs"
parent: "[[14 - Logs Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Reading & Filtering Logs (tail -F, zgrep, awk, jq & High-Speed Incident Forensics)"
  - "Reading - Filtering Logs"
tags: [devops, linux, rhcsa, linux-plus, logs, grep, awk, sed, jq, journalctl, troubleshooting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Reading & Filtering Logs (`tail -F`, `zgrep`, `awk`, `jq` & High-Speed Incident Forensics)

**Parent:** [[14 - Logs Management]]

> [!info] Sub-Node Scope & Production SRE Philosophy
> Production servers generate **gigabytes of raw text and JSON logs per hour**, automatically compressed into `.gz` archives by `logrotate`. Opening a 4 GB log file with `cat` or `vi` will freeze your terminal or exhaust RAM. Modern SREs combine **streaming inspection (`less +F` / `tail -F`)**, **compressed search (`zgrep` / `zcat`)**, **columnar aggregation (`awk` / `sort` / `uniq -c`)**, and **structured JSON querying (`jq`)** to isolate root causes in seconds.

> [!abstract] What you will be able to do after this note
> - Follow logs **live** and navigate huge files without loading them (`tail -F`, `less`)
> - Search **rotated, compressed** logs together with the current one (`zgrep`, `zcat -f`, `zless`)
> - Slice logs by **time window**, **status code**, **client**, **endpoint**, **latency** (`grep`, `awk`, `sort | uniq -c`)
> - Query **structured JSON** logs and the **systemd journal** (`jq`, `journalctl -o json`)
> - Follow an **incident workflow**: scope → time window → count → pivot → correlate → write down
> - Avoid the classic traps: moving column positions, time zones, buffering, permissions on globs, malformed lines, leaking secrets

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Locate and interpret system log files and journals**; use `grep`/regular expressions to analyze text; `journalctl` filtering |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **3.1** Authentication, authorization, accounting; **5.2** Hardware, storage and OS issues. Topics: **Log analysis and troubleshooting**: `tail`, `less`, `grep`, `awk`, `sed`, `journalctl`, `zcat`/`zgrep`, `/var/log` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters; **103.7** Search text files using regular expressions; **108.2** System logging. Topics: Text filters, regular expressions, `journalctl` filtering |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> Be fluent with: `tail -f`, `grep -i/-v/-c/-n/-A/-B`, `less` search keys, `zgrep`/`zcat`, `journalctl -u UNIT --since/--until -p LEVEL -b`, and the pipeline **`… | sort | uniq -c | sort -nr | head`**. Know that access-log columns depend on the log **format**, and always check one raw line before writing an `awk` command.

---

## 0. Set Up a Practice Area

You need data to practise on. If you did the Text Processing notes you already have `~/lab-text/access.log`; otherwise create it (nginx/Apache "combined"-style lines, 8 requests):
```bash
mkdir -p ~/lab-logs && cd ~/lab-logs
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
cat > app.json <<'EOF'
{"timestamp":"2026-11-28T10:01:02Z","level":"info","service":"checkout","latency_ms":120,"msg":"ok"}
{"timestamp":"2026-11-28T10:02:11Z","level":"error","service":"checkout","latency_ms":4820,"msg":"db pool exhausted"}
not json line
{"timestamp":"2026-11-28T10:03:00Z","level":"error","service":"cart","latency_ms":300,"msg":"timeout"}
{"timestamp":"2026-11-28T10:04:10Z","level":"error","service":"checkout","latency_ms":1500,"msg":"retry failed"}
EOF
cp access.log access.log.1 && gzip -k access.log.1 && mv access.log.1.gz access.log.2.gz && rm access.log.1   # a "rotated, compressed" copy
sudo dnf install -y jq || sudo apt install -y jq                                                            # jq (JSON); RHEL AppStream / Ubuntu main-universe
```
**Before you filter, look at a raw line** (`head -n 2 access.log`) and count the fields. Every `awk '{print $9}'` below assumes this layout:

| Field | `$1` | `$2` `$3` | `$4 $5` | `$6` `$7` `$8` | `$9` | `$10` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Meaning | client IP | ident / user | `[time` `+zone]` | `"METHOD` `path` `HTTP/x"` | **status** | bytes |

---

## 1. Live Streaming & Navigating Massive Log Files (`tail -F`, `less +F`)

> [!model] Mental model: narrow first, then count, then pivot
> Logs answer questions only when you shrink them first. Fix the **time window**, filter to the relevant service or status, **count** to see what is unusual, then **pivot** on what stands out (one client, one endpoint, one error) and follow it into other logs. Reading raw lines from the top is how incidents take hours.

```flow
title: An incident log workflow
scope | which service, which symptom
->
time window | --since, awk on the timestamp
->
count | sort, uniq -c
->
pivot | the top IP, path, error
->
correlate | other logs, same time
```

### `tail -F` vs. `tail -f` (Critical Log Rotation Distinction!)
- **`tail -f /var/log/nginx/access.log`:** Follows the **open file (descriptor/inode)**. The moment `logrotate` renames `access.log` → `access.log.1` and creates a new `access.log` at midnight, **`tail -f` goes completely silent** because it is still watching the rotated file!
- **`tail -F /var/log/nginx/access.log`:** Follows **by filename (`--follow=name --retry`)**—automatically detecting when `logrotate` rotates the file and seamlessly reopening the new file! **Always use uppercase `-F` in production.**

**Useful variations** (details in [[tail]]):
```bash
sudo tail -n 0 -F /var/log/nginx/access.log                   # only NEW lines (skip the last 10 shown by default)
sudo tail -F /var/log/nginx/error.log | grep --line-buffered -i 'upstream'      # live filter: --line-buffered or you see nothing for a while
sudo tail -F /var/log/nginx/access.log | awk '$9 >= 500'      # live 5xx lines (mawk buffers when piped: add  ; fflush()  inside awk, or use gawk/ stdbuf)
timeout 60 tail -F app.log | grep -m1 'ready'                 # stop automatically after the first match, or after 60 s
journalctl -fu nginx                                          # the systemd-journal equivalent: follow one unit
```

### Navigating Multi-Gigabyte Logs Without Loading Into RAM (`less`)
```bash
less -S /var/log/nginx/access.log
# Essential 'less' navigation keys:
#   G          -> Jump immediately to the end of the file
#   g          -> Jump to line 1
#   Shift + F  -> Live tail mode (like 'tail -f'; press Ctrl+C to pause & scroll back up, F again to resume)
#   /ERROR     -> Search forward for regex 'ERROR' ('n' = next match, 'N' = previous match)
#   ?ERROR     -> Search backward from bottom of file (fastest way to find the latest error!)
#   &502       -> Filter display to show ONLY lines matching '502' (type '&' + Enter to clear filter)
```
More `less` options and keys worth knowing: **`-S`** chop long lines (use `←`/`→` to scroll sideways); **`-N`** line numbers; **`-i`** case-insensitive search (smart-case); **`+G`** start at the end (`less +G file`); **`+F`** start in follow mode; **`-R`** show colours; **`--follow-name`** (with `F`) re-open after rotation like `tail -F` (plain `F` follows the file descriptor, like `tail -f`); `&!pattern` hides matching lines; `m`+letter / `'`+letter set and jump to marks; `v` opens the file in `$EDITOR`; `q` quits. `less` reads only what it displays, so even 10 GB files open instantly (unlike `vi`), and pipelines work too: `journalctl -u nginx | less`.

> [!tip] Better viewers for logs
> **`lnav`** (package `lnav`, EPEL on RHEL) auto-detects log formats, merges several files by time, highlights errors, and has a histogram and SQL queries: `lnav /var/log/nginx/`. `multitail` and `ccze` colourise/split screens. `bat` (`batcat` on Ubuntu) adds syntax highlighting. These are conveniences; the commands below work on **every** server.

---

## 2. Searching Compressed Rotated Logs (`zgrep`, `zless`, `zcat`)

Avoid manually `gunzip`-ing rotated `.gz` logs inside `/var/log/` (it wastes disk space on a filesystem that may already be tight, leaves un-compressed leftovers, and can confuse `logrotate`'s file naming)—query them directly in memory:

```bash
# Search across both active plaintext AND rotated compressed logs simultaneously:
sudo zgrep -E "502|504|upstream timed out" /var/log/nginx/error.log*

# Page through a compressed log without decompressing to disk:
sudo zless /var/log/syslog.2.gz
```
More patterns:
```bash
zcat -f access.log access.log.2.gz | wc -l                   # -f: pass plain files through unchanged, so ONE command reads a mix of .log and .gz
zcat -f $(ls -1tr /var/log/nginx/access.log*) | awk …        # oldest → newest order (ls -tr sorts by modification time, oldest first)
zgrep -c ' 500 ' /var/log/nginx/access.log*                  # count per file (shows which day had the errors)
zgrep -H 'Failed password' /var/log/auth.log*                # -H prints the file name (Ubuntu; RHEL: /var/log/secure*)
bzcat / xzcat / zstdcat                                      # same idea for .bz2, .xz, .zst archives (logrotate compresscmd choices)
```
**Rotated-file naming differs:** Ubuntu typically `syslog`, `syslog.1`, `syslog.2.gz` (numbered), nginx `access.log.2.gz`; RHEL's `/var/log/messages` etc. use **`dateext`**: `messages-20261128` (compressed or not, depending on config). The glob `file*` catches both styles; **sort by time, not by name**, when you need chronological order (`ls -tr`).

> [!bug] Globs and `sudo`
> `sudo zgrep … /var/log/nginx/error.log*` works only if **your** shell can expand the glob. If `/var/log/nginx/` is not listable by your user (mode `0750`, group `adm`), the shell passes the literal `error.log*` and `zgrep` says *no such file*. Fix: add yourself to the group (`adm`, `systemd-journal`), or let root expand it: `sudo sh -c 'zgrep -E "502|504" /var/log/nginx/error.log*'`.

---

## 3. High-Impact SRE Log One-Liners (`awk`, `grep`, `jq`)

### Web Server / Reverse Proxy (`Nginx` / `Apache`) Traffic Forensics
```bash
# 1. Count HTTP status codes (200, 404, 499, 500, 502, 504) across access logs:
awk '{print $9}' /var/log/nginx/access.log | sort | uniq -c | sort -nr

# 2. Identify Top 15 client IPs hitting the server (spot DDoS / aggressive scrapers):
awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 15

# 3. Find the Top 10 URL endpoints returning HTTP 500/502/504 errors:
awk '$9 ~ /^50[0-4]$/ {print $7}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 10

# 4. Extract logs strictly within a specific incident time window (e.g., 21:10 to 21:19):
grep -E "19/Nov/2026:21:1[0-9]:" /var/log/nginx/access.log | tail -n 50
```
**Sample results on the lab `access.log`:** #1 → `200 ×4`, then one each of 401, 403, 404, 500; #2 → `203.0.113.5 ×3`, `198.51.100.7 ×3`, `192.0.2.44 ×2`; #3 → `/api/data ×1`.

> [!warning] Caveats that make these one-liners wrong
> - **Column positions depend on `log_format`.** A custom nginx format with extra fields (`$request_time`, `$http_x_forwarded_for`, `$upstream_addr`) shifts everything. Check the config (`nginx -T | grep log_format`) and one raw line first.
> - **Behind a CDN/load balancer `$1` is the proxy's IP**, not the client's. Use the real-IP field (`X-Forwarded-For`) in your log format.
> - **#4 shows only the last 50 lines** of the window (`tail -n 50`), hiding the start of the incident. Remove `tail` or count instead: `grep -cE …`.
> - The time in the log may be **local server time or UTC**; the incident clock in the ticket may differ. Check with `date`, `timedatectl`, and the `+0000` offset in the log.
> - To search a window **across rotated files**, feed everything through `zcat -f` as shown above.

### More patterns for the same log
```bash
# Requests per minute (spot a spike): 17 characters = "28/Nov/2026:10:01"
awk '{print substr($4,2,17)}' access.log | sort | uniq -c

# Time window by string comparison (works inside ONE day and one month; the format is fixed-width):
awk '$4 >= "[28/Nov/2026:10:02" && $4 < "[28/Nov/2026:10:04"' access.log

# Error rate (4xx+5xx share):
awk '{n++} $9 >= 400 {e++} END {printf "%d of %d = %.1f%%\n", e, n, 100*e/n}' access.log

# Which clients cause the errors:
awk '$9 >= 400 {c[$1]++} END{for (ip in c) print c[ip], ip}' access.log | sort -rn | head

# HTTP methods and endpoints (fields inside the quotes):
awk -F'"' '{print $2}' access.log | awk '{print $1}' | sort | uniq -c | sort -nr      # methods
awk -F'"' '{print $2}' access.log | awk '{print $2}' | sort | uniq -c | sort -nr      # URLs

# Bytes sent per client:
awk '{b[$1]+=$10} END{for (ip in b) print b[ip], ip}' access.log | sort -rn

# Latency percentile when the log has $request_time as the LAST field (custom format):
awk '{print $NF}' access.log | sort -n | awk '{a[NR]=$1} END{print "p50=" a[int(NR*0.5)] " p95=" a[int(NR*0.95)]}'

# Everything about one client or one user, in order:
grep -h '203.0.113.5' access.log* | sort -k4,4          # (sort by the timestamp field; good enough within a day)

# Brute-force / scanner hints:
awk '$9 == 401 || $9 == 403 {c[$1]++} END{for (ip in c) if (c[ip] >= 10) print c[ip], ip}' access.log
grep -E '(\.\./|/etc/passwd|wp-login|\.env|phpmyadmin)' access.log                    # common probing patterns
```
For deeper explanation of the pieces, see [[grep]], [[awk]], [[sort]], [[uniq]], [[cut]] in the Text Processing notes.

### Structured JSON Application Logs (`jq` + `journalctl -o json`)
Modern microservices emit structured JSON logs (`{"level":"error","service":"checkout","latency_ms":4820,"msg":"db pool exhausted"}`):
```bash
# Filter JSON log file for errors with latency > 1000ms and format cleanly:
jq -r 'select(.level == "error" and .latency_ms > 1000) | "\(.timestamp) [\(.service)] \(.latency_ms)ms: \(.msg)"' /var/log/app/checkout.json

# Combine systemd journal JSON output with jq to count errors per systemd unit:
sudo journalctl --since "1 hour ago" -p err -o json | jq -r '._SYSTEMD_UNIT // ._COMM' | sort | uniq -c | sort -nr
```
**Make it robust:**
```bash
# One bad (non-JSON) line makes jq stop with "parse error" and you silently miss everything after it.
# Read raw lines and try to parse each one, ignoring failures:
jq -R -r 'fromjson? | select(.level == "error" and .latency_ms > 1000) | "\(.timestamp) [\(.service)] \(.latency_ms)ms: \(.msg)"' app.json

# Count errors per service:
jq -R -r 'fromjson? | select(.level == "error") | .service' app.json | sort | uniq -c | sort -nr
#   2 checkout
#   1 cart

# Kernel messages have no unit or command name; give the fallback chain a last resort so you don't print "null":
sudo journalctl --since "1 hour ago" -p err -o json | jq -r '._SYSTEMD_UNIT // ._COMM // ._TRANSPORT' | sort | uniq -c | sort -nr
```
Handy `jq` building blocks: `.field`, `.a.b`, `select(cond)`, `map()`, `group_by(.service)`, `length`, `-c` (one JSON per line), `-r` (raw strings, no quotes), `--arg x "$VAR"` (pass a shell variable safely), `@tsv`/`@csv` (tabular output), `.[]?`, `// "default"`. Install: `jq` is in the RHEL AppStream and Ubuntu repositories.

---

> [!lab] Lab `log-window`: Pull the right lines out of a big log
> `/var/log/shop/app.log` has 6000 lines (different every setup). In `/root/answers/window.txt` write: the number of ERROR lines from 10:00:00 up to 10:30:00, the user with the most ERROR lines, and the date and time of the last line.
>
> ```bash
> lab setup log-window
> lab shell
> lab check log-window
> ```
>
> - [ ] Lab `log-window` passed

## 4. The Systemd Journal (the Other Half of Log Reading)

Many services on RHEL and Ubuntu log to the **journal**, not to `/var/log/*.log`. Know the filters ([[Checking Service Logs]], [[System Logging|System Logging (rsyslog & journald)]]):
```bash
journalctl -u nginx                              # one unit             (-u can be repeated)
journalctl -u nginx --since "2026-11-28 10:00" --until "2026-11-28 10:20"
journalctl --since "1 hour ago" -p err           # priority err and worse  (0 emerg … 3 err … 6 info, 7 debug)
journalctl -b                                    # this boot;   -b -1 = previous boot;   journalctl --list-boots
journalctl -k                                    # kernel messages only (dmesg-like)
journalctl -g 'timed out'                        # grep inside the journal (-g = regex; needs a journald with PCRE2)
journalctl -u sshd -o cat | sort | uniq -c | sort -rn | head      # message text only, then count patterns
journalctl -o json-pretty -n 1                   # see ALL fields of one entry (_SYSTEMD_UNIT, _PID, _COMM, PRIORITY…)
journalctl _UID=1001 _COMM=python3               # filter by any field
journalctl --no-pager -n 100 > /tmp/incident.txt # capture for a ticket
```
> [!note] Is the journal persistent?
> On **Ubuntu** the journal is normally persistent (`/var/log/journal/` exists); on **RHEL** the default is often **volatile** (`/run/log/journal`, lost at reboot) unless `/var/log/journal/` exists or `Storage=persistent` is set in `/etc/systemd/journald.conf`. If `journalctl -b -1` says "no persistent journal", you cannot read the previous boot.

---

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Log / task | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| System messages | `/var/log/messages` | `/var/log/syslog` |
| Authentication / SSH | `/var/log/secure` | `/var/log/auth.log` |
| Kernel ring buffer | `dmesg`, `journalctl -k` | `dmesg`, `journalctl -k`, `/var/log/kern.log` |
| Web server (Apache) | `/var/log/httpd/access_log`, `error_log` | `/var/log/apache2/access.log`, `error.log` |
| Web server (nginx) | `/var/log/nginx/access.log`, `error.log` | same |
| Package manager | `/var/log/dnf.log`, `dnf history` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |
| SELinux / audit | `/var/log/audit/audit.log`, `ausearch -m avc -ts recent` | AppArmor denials: `journalctl -k \| grep -i apparmor` |
| Cron | `/var/log/cron` | `grep CRON /var/log/syslog`, `journalctl -u cron` |
| Rotated naming | `dateext`: `messages-20261128` | numbered: `syslog.1`, `syslog.2.gz` |
| Journal persistence | Often volatile by default | Usually persistent |
| `awk` | `gawk` | `mawk` (see below) |
| `jq` | `dnf install jq` | `apt install jq` |
| Who can read logs | root, `systemd-journal` group (journal), file group `adm`/`root` | `adm` and `systemd-journal` groups |
| Login history | `last`, `lastb` (failed), `lastlog` | same (`/var/log/wtmp`, `btmp`) |

> [!important] `awk` differs between the two
> The **`awk` examples above work on both gawk and mawk**. But time functions (`strftime`, `mktime`, `systime`) and `gensub` are **gawk** features: Ubuntu's default `mawk` may lack them. Use string comparison on fixed-width timestamps, `date -d` in the shell, or install `gawk`.

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **Reading the wrong file:** the service logs to the journal, a different directory, or a per-vhost file. `systemctl status UNIT`, `journalctl -u UNIT`, `lsof -p PID | grep log`, and the service config tell you where logs really go ([[Logs Location]]).
2. **Rotation hid the evidence:** the error happened "yesterday" and is now in `*.1`/`*.gz`. Use `file*` globs with `zgrep`/`zcat -f`.
3. **Time zones:** logs in UTC, tickets in local time, containers in UTC while the host is local. Convert: `date -u`, `date -d '2026-11-28 10:00 Europe/Chisinau' -u`, `TZ=UTC journalctl …`, `journalctl --utc`.
4. **Clock skew between servers** breaks correlation; check NTP/chrony (`chronyc tracking`).
5. **Buffering in pipelines** while following logs: `grep --line-buffered`, `stdbuf -oL`, `fflush()` in awk (details in [[stdout / stdin / stderr]]).
6. **Permissions:** `Permission denied` on logs, or a glob that doesn't expand under `sudo` (Section 2).
7. **Compressed logs read by plain `grep`** return `Binary file matches`: use `zgrep`/`zcat`.
8. **`grep` on a gigantic file without limits:** use `-m`, `-c`, `head`, a time-window first, `LC_ALL=C` for speed, or `rg`/`ugrep`. Filter first, then aggregate.
9. **Multi-line records** (Java stack traces, Python tracebacks): `grep` shows only one line. Use `-A`/`-B`, `awk` range patterns (`/start/,/end/`), or `grep -Pzo`. Better: structured logging with one JSON object per event.
10. **Log format changes after a deploy** (new field inserted) silently shifts `$9`. Pin parsing to a named format (JSON, or `awk -F'"'` anchored on quotes).
11. **Counting requests vs. counting clients:** `uniq -c` on the IP gives requests per IP; unique IPs is `sort -u | wc -l`.
12. **Sensitive data in logs** (tokens, passwords in URLs, personal data). Mask before pasting into tickets or chats: `sed -E 's/(token|password)=[^& ]+/\1=REDACTED/g'`. Never post raw logs publicly.
13. **Journal vs file duplication:** the same events may appear in `/var/log/messages` (rsyslog) and the journal; don't count twice.
14. **Debug logging turned on** floods disks and hides real errors; switch it off after the investigation and watch `/var/log` usage (`du -xh /var/log | sort -rh | head`).
15. **"No results" ≠ "no problem":** check you searched the right time, host, file and case (`-i`), and that the logging level actually records the event.
16. **Log injection:** user-controlled text (User-Agent, usernames) can contain fake log lines or terminal escape codes. View untrusted logs with `less` (not `cat`) or `cat -v`.
17. **Distributed systems:** one request spans many services and hosts; you need a **request/trace ID** and centralized logs ([[Centralized Logging]]) rather than SSH + `grep` on each machine.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cat file \| grep x` | `grep x file` | No extra process |
| `tail -f` on rotating logs | `tail -F`, `journalctl -f`, `less +F` | Survives rotation |
| `gunzip` then `grep` | `zgrep`, `zcat -f` | No disk space, no leftovers |
| `grep \| awk \| sort \| uniq -c` for everything | One `awk` pass, or `jq` for JSON | Faster, fewer processes |
| Parsing text logs with fragile column numbers | **Structured JSON logs**, or a fixed documented log format | Stable fields |
| `grep /var/log/messages` for services | `journalctl -u UNIT --since …` | Filters by unit/time/priority |
| Logging into each server to grep | **Central logging** (Loki+Grafana, Elasticsearch/OpenSearch+Kibana, Splunk, Graylog, CloudWatch, journal-remote) | Search across hosts, history, alerts |
| Manual counting during incidents | Dashboards and alerts (Prometheus, Grafana, SLOs); logs for the *why*, metrics for the *how much* | Detect before users complain |
| Plain-text access logs only | Access logs in JSON (`log_format json escape=json …`) + request IDs/trace IDs (OpenTelemetry) | Correlate across services |
| Home-made scripts for log analysis | `lnav`, `goaccess` (web logs), `fail2ban` (auth abuse), `logwatch` | Purpose-built |
| Pasting raw logs into chat | Redact, share excerpts or links to the log platform | Data protection |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`cat`/`vi` on a huge log** instead of `less`, `tail`, or `grep`.
> 2. **`tail -f` instead of `tail -F`** on a rotating log.
> 3. **Forgetting the rotated `.gz` files** when the event is older than today.
> 4. **Writing `awk '{print $9}'` without checking the log format.**
> 5. **`uniq -c` without `sort`**, or `sort -n` without `-r` and `head` (unreadable output).
> 6. **Ignoring time zones** and looking at the wrong window.
> 7. **Using `jq` on a file with a bad line** and not noticing that the output stopped.
> 8. **Searching case-sensitively** (`error` vs `ERROR` vs `Error`): use `-i`.
> 9. **Stopping at the first error found** rather than finding the *first* error in time (root cause is usually earlier).
> 10. **Forgetting `sudo`** (or the group) for protected logs.
> 11. **Pasting secrets or personal data** from logs into tickets.
> 12. **Treating averages as truth** (look at percentiles and counts per time bucket).

---

## 9. Hands-On Certification Checklist

- [ ] Practice opening a large log file in `less`, jumping to the bottom (`G`), searching backward (`?`), and toggling live follow (`Shift+F` / `Ctrl+C`)
- [ ] Query rotated `.gz` logs in `/var/log/` without decompressing them using `sudo zgrep` and `zless`
- [ ] Run an `awk '{print $9}' | sort | uniq -c | sort -nr` status-code summary on an access log (or journal JSON output via `jq`)
- [ ] Follow a log with `tail -F`, then rotate it (`mv app.log app.log.1; touch app.log`) and prove `-f` goes silent while `-F` continues
- [ ] Use `less` filters: `&ERROR`, then `&!DEBUG`, with `-N` and `-S`
- [ ] Find the **top 5 client IPs**, **top 5 failing URLs**, **error rate**, and **requests per minute** from the lab `access.log`
- [ ] Extract a **10-minute time window** with `grep -E` and again with `awk` string comparison; then do it across a plain and a `.gz` file with `zcat -f`
- [ ] Build the `jq` error report on `app.json`, observe the parse error caused by the bad line, then fix it with `-R … fromjson?`
- [ ] Run `journalctl -u sshd --since "1 hour ago" -p warning`, then `-o json | jq` to count entries per `_COMM`
- [ ] Find failed SSH logins: `/var/log/secure` (RHEL) or `/var/log/auth.log` (Ubuntu), top 5 source IPs, using `grep`, `awk`, `sort`, `uniq -c`
- [ ] Check whether your journal is persistent (`journalctl --list-boots`, `ls /var/log/journal`) and make it persistent if needed
- [ ] Redact a token from log lines with `sed` before sharing an excerpt
- [ ] Write a short **incident timeline** (first error, peak, recovery) from the evidence you collected

---

## 10. Self-Check Questions

> [!question]- 1. Why does `tail -f` stop showing new lines after rotation, and what do you use instead?
> It follows the open file, which was renamed. Use `tail -F` (follow by name, retry).

> [!question]- 2. How do you search the current log and the rotated `.gz` logs in one command?
> `zgrep PATTERN file*` (or `zcat -f file* | grep PATTERN`).

> [!question]- 3. Which `less` keys jump to the end, search backward, follow live, and filter lines?
> `G`, `?pattern`, `Shift+F` (Ctrl+C to stop), `&pattern`.

> [!question]- 4. What does `awk '{print $9}' access.log | sort | uniq -c | sort -nr` produce, and what assumption does it make?
> A count of each HTTP status code, most frequent first. It assumes field 9 is the status (default combined log format).

> [!question]- 5. How do you list the endpoints that return 500–504?
> `awk '$9 ~ /^50[0-4]$/ {print $7}' access.log | sort | uniq -c | sort -nr`.

> [!question]- 6. Why does `jq` sometimes stop in the middle of a log file, and how do you avoid it?
> A non-JSON line causes a parse error and aborts. Use `jq -R 'fromjson? | …'` to skip bad lines.

> [!question]- 7. How do you show only error-level journal entries from the last hour for one unit?
> `journalctl -u UNIT --since "1 hour ago" -p err`.

> [!question]- 8. Why might `sudo zgrep … /var/log/app/*.log*` say "No such file"?
> Your shell expanded the glob without permission to list the directory; let root expand it with `sudo sh -c '…'` or fix the permissions/group.

> [!question]- 9. How do you check which time zone the log lines use?
> Look at the offset in the timestamp (`+0000`), and compare with `date`/`timedatectl`; convert with `date -u` or `journalctl --utc`.

> [!question]- 10. Why is "the first error" more useful than "the most recent error"?
> The earliest error in the incident window is usually the cause; later errors are consequences.

> [!question]- 11. Name two reasons to move from `grep` on servers to centralized logging.
> Search across many hosts at once, retention beyond rotation, correlation by request ID, alerting, and no need for SSH access to each machine.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Multi-line events, correlation, performance, and structured-logging practices.

### A1. Multi-line records (stack traces)
```bash
grep -n 'Exception' app.log | head                      # find the start lines
sed -n '1200,1230p' app.log                             # read the full trace around a line
awk '/^20[0-9][0-9]-/ {if (rec) print rec; rec=$0; next} {rec = rec " | " $0} END{print rec}' app.log     # glue continuation lines onto their event
grep -Pzo '(?s)ERROR.*?\n(?=20\d\d-)' app.log | tr '\0' '\n'                                                 # PCRE multi-line (GNU grep -P; slow on big files)
```
Best fix: log **JSON** (one event per line) or configure the app so each event is a single line.

### A2. Correlate across files and services
```bash
grep -h 'req-7f3a' /var/log/nginx/access.log* /var/log/app/*.log | sort -k1,2      # follow ONE request ID across logs (needs ISO timestamps first on each line)
journalctl _PID=1234 --since '10 min ago'                                          # one process
journalctl -u nginx -u php-fpm -u postgresql --since '10 min ago'                  # several units interleaved in time order
journalctl --since '10 min ago' -p warning -o short-iso | less                     # ISO timestamps
```
Make sure every service logs a **request/trace ID** (e.g. nginx `$request_id` forwarded as `X-Request-ID`), and that clocks are synchronized.

### A3. Fast on big data
- `LC_ALL=C grep -F 'string' bigfile` (fixed string, byte locale) is often 5–10× faster.
- **`rg`** (ripgrep) / **`ugrep`** are faster on directories; `zgrep` is single-threaded: for many `.gz` files use `xargs -P` or `parallel`: `ls access.log*.gz | xargs -P4 -I{} sh -c 'zgrep -c " 500 " {}'`.
- Narrow the time window **first** (`journalctl --since`, or `awk` on the timestamp), then aggregate.
- For recurring analysis, ship logs to a system that indexes them.

### A4. Report-style summaries with `awk`
```bash
awk '{ c[$9]++; b+=$10; n++ } END { printf "requests=%d bytes=%d\n", n, b; for (s in c) printf "  %s: %d (%.1f%%)\n", s, c[s], 100*c[s]/n }' access.log | sort
```

### A5. Structured logging and observability
Prefer logs that are **JSON, one event per line, with a level, timestamp (ISO 8601/UTC), service name, request ID, and error details**. Pair them with **metrics** (Prometheus) for rates and latency percentiles, and **traces** (OpenTelemetry) for cross-service latency. Logs answer *why*, metrics answer *how much and how often*, traces answer *where*.

### A6. Security-flavoured reading
```bash
sudo journalctl -u sshd --since today | grep -E 'Failed|Invalid user' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' | sort | uniq -c | sort -rn | head
sudo ausearch -m avc -ts today | aureport -a                       # SELinux denials summary (RHEL)
sudo lastb | head ; last -a | head                                 # failed and successful logins
```
For ongoing protection use `fail2ban`, key-only SSH, and central alerting rather than manual grep.

### A7. Keep evidence
Capture before you change things: `sudo journalctl --since '1 hour ago' > incident-$(date +%F-%H%M).log`, copy the relevant rotated files, record the exact commands and time windows. Rotation and journal vacuuming will eventually delete the evidence.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Follow live, survive rotation | `tail -F file` · `journalctl -fu UNIT` |
| Only new lines | `tail -n 0 -F file` |
| Live filter | `tail -F f \| grep --line-buffered PAT` |
| Browse a huge file | `less -S file` · `G` end · `/pat` · `?pat` · `&pat` · `F` follow |
| Search rotated + current | `zgrep PAT file*` · `zcat -f file* \| grep PAT` |
| Status-code counts | `awk '{print $9}' f \| sort \| uniq -c \| sort -nr` |
| Top clients | `awk '{print $1}' f \| sort \| uniq -c \| sort -nr \| head` |
| Failing URLs | `awk '$9 ~ /^5/ {print $7}' f \| sort \| uniq -c \| sort -nr \| head` |
| Time window | `grep -E "28/Nov/2026:10:0[2-4]" f` · `awk '$4 >= "[28/Nov/2026:10:02" && $4 < "[28/Nov/2026:10:04"' f` |
| Per-minute rate | `awk '{print substr($4,2,17)}' f \| sort \| uniq -c` |
| Error rate | `awk '{n++} $9>=400{e++} END{print 100*e/n "%"}' f` |
| JSON errors (robust) | `jq -R -r 'fromjson? \| select(.level=="error") \| .msg' f` |
| Journal by unit/time/level | `journalctl -u U --since "1 hour ago" -p err` |
| Journal as JSON | `journalctl -o json \| jq …` |
| Previous boot | `journalctl -b -1` |
| Auth failures | RHEL `/var/log/secure` · Ubuntu `/var/log/auth.log` |
| Context lines | `grep -C3 PAT f` |
| Redact before sharing | `sed -E 's/(token\|password)=[^& ]+/\1=REDACTED/g'` |

---

## Connections
- **Parent:** [[14 - Logs Management]]
- **Sibling Sub-Nodes:** [[Logs Location]], [[Log Rotation|Log Rotation (logrotate)]], [[System Logging|System Logging (rsyslog & journald)]], [[Centralized Logging]]
- **Related Spine Notes:** [[05 - Text Processing]], [[Standard Streams, Pipes & tee]], [[Checking Service Logs]]
