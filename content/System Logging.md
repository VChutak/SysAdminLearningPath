---
title: "System Logging"
parent: "[[14 - Logs Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Logging"
  - "System Logging (rsyslog & journald)"
  - "System Logging (rsyslog, journald)"
  - "System Logging rsyslog journald"
tags: [devops, linux, rhcsa, linux-plus, rsyslog, journald, syslog, logger, facilities, severities, sysadmin]
category: Linux Roadmap
verified: 2026-12-23
---

# System Logging (`rsyslog`, `systemd-journald`, Syslog Facilities/Severities & `logger`)

**Parent:** [[14 - Logs Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Understanding how **`systemd-journald`** and **`rsyslog`** cooperate, mastering **syslog facilities and severities (`0`-`7`)**, writing custom `/etc/rsyslog.d/*.conf` routing rules, forwarding logs to a remote collector (TCP/TLS), and injecting test messages with **`logger`** is a classic **RHCSA (EX200)** and **CompTIA Linux+** topic and a daily sysadmin skill.

> [!abstract] What you will be able to do after this note
> - Explain **who collects what**: kernel, services and applications → `journald` → `rsyslog` → files / remote servers
> - Read and write **`facility.severity` selectors** correctly (`.err` vs `.=err` vs `.none`)
> - Create **custom routing rules** in `/etc/rsyslog.d/`, validate them, and **prove** they work with `logger`
> - Configure **`journald`** (persistence, size limits, rate limits) and query it
> - Forward logs to a **central server** reliably (TCP, queues, TLS) and receive them
> - Avoid the classic traps: wrong severity selector, missing log rotation, volatile journal, lost UDP messages, SELinux/firewall on the receiver

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Locate and interpret system log files and journals; preserve system journals (persistent storage)**; use `logger`; know `/var/log/messages`, `/var/log/secure` and rsyslog configuration |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting. Topics: Log management: syslog facilities/severities, `rsyslog`, `journald`, `logger`, remote logging, `logrotate` |
> | **LPIC-1 (v5.0)** | **108.2** System logging. Topics: `syslog`/`rsyslog` facilities and priorities, `logger`, journald, `logrotate` |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> "Preserve the journal across reboots" is a classic RHCSA task: create `/var/log/journal` (or set `Storage=persistent`) and restart `systemd-journald`. Also memorise: **`.err` means err *and more severe*; `.=err` means err *only*; `.none` excludes a facility**.

---

## 0. Set Up a Practice Area

Everything below is safe on a lab VM. Check what is running and where logs go **before** changing anything:
```bash
systemctl status systemd-journald rsyslog --no-pager        # is rsyslog installed and running? (minimal images may not have it)
sudo dnf install -y rsyslog || sudo apt install -y rsyslog   # install it if the service is missing
sudo systemctl enable --now rsyslog
ls -l /var/log | head -20 ; journalctl --disk-usage
journalctl --list-boots | head                               # more than one boot listed => the journal is persistent
sudo rsyslogd -v | head -2                                   # version
```
**The lab loop you will use all the time:** edit a rule → `sudo rsyslogd -N1` (syntax check) → `sudo systemctl restart rsyslog` → `logger ...` → `tail` the file → `journalctl -t TAG`.

> [!note] Is rsyslog installed at all?
> **RHEL 8/9/10** installs `rsyslog` by default. **Ubuntu** server installs it by default; **minimal Ubuntu/Debian images, containers and some cloud images** may rely on the journal only. If `/var/log/syslog` or `/var/log/messages` does not exist, rsyslog is probably not running. This is normal on journal-only systems.

---

## 1. How `journald` and `rsyslog` Work Together on Modern Linux

> [!model] Mental model: one collector, one optional copier
> `journald` is the **collector**: every message on a systemd machine goes to it first and is stored with fields you can query. `rsyslog` is an optional **copier** that takes those messages and writes them out as classic text files or ships them to another server. If a message is missing from `/var/log/messages` but present in `journalctl`, the copier is the place to look.

```
  [ Linux Kernel (kmsg) ] ───────┐
  [ systemd Units stdout/err ] ──┼──► [ systemd-journald ] ──► /var/log/journal/ (persistent, indexed binary)
  [ Applications (/dev/log) ] ───┘            │                 or /run/log/journal/ (volatile, lost at reboot)
                                              │ (rsyslog reads the journal (imjournal) or journald forwards to a socket)
                                              ▼
                                       [   rsyslogd   ] ──┬──► /var/log/messages (RHEL)  |  /var/log/syslog (Ubuntu)
                                                          ├──► /var/log/secure (RHEL)    |  /var/log/auth.log (Ubuntu)
                                                          └──► Remote SIEM / syslog server (TCP 514, or TLS 6514)
```
- **`systemd-journald`** is **always** running on systemd systems. It collects kernel messages, service `stdout`/`stderr`, and `syslog()` calls (the `/dev/log` socket belongs to journald), and stores them with **metadata fields** (unit, PID, UID, priority, boot ID, timestamps).
- **`rsyslog`** is the traditional **syslog daemon**: it filters by facility/severity/program/text, writes **plain-text files**, and **forwards over the network**. It gets messages either by **reading the journal** (module `imjournal`, the RHEL default) or from a **socket** that journald forwards to (`imuxsock`, the Debian/Ubuntu approach).
- **Why both?** The journal is great for *local, structured* queries (`journalctl -u sshd -p err --since ...`); rsyslog is great for *text files, compatibility, remote forwarding and tools that expect `/var/log/*`*.
- **Persistence differs:** Ubuntu keeps the journal on disk; **RHEL defaults to `Storage=auto` and `/var/log/journal` does not exist by default**, so the journal is **lost at reboot** (rsyslog's text files still survive). See Section 5.

---

## 2. Syslog Facilities & Severity Levels (RHCSA & Linux+ Must-Know!)

Every syslog message carries a **`facility.severity`** pair (for example `authpriv.err`, `kern.crit`, `local0.info`). The numeric forms come from the syslog standards (RFC 3164 / RFC 5424): **priority = facility × 8 + severity**.

### Standard Severity Levels (`0` = most severe → `7` = least severe)
| Level | Keyword | Meaning & operational urgency |
| :--- | :--- | :--- |
| **`0`** | **`emerg`** (`panic`) | System is unusable (kernel panic, hardware fault). rsyslog's default rules broadcast `*.emerg` to all logged-in terminals |
| **`1`** | **`alert`** | Action must be taken immediately (corrupted database, primary link down) |
| **`2`** | **`crit`** | Critical conditions (hardware/filesystem errors, OOM kills) |
| **`3`** | **`err`** | Non-fatal application or daemon runtime errors |
| **`4`** | **`warning`** (`warn`) | Warning conditions (disk 85% full, deprecated setting, high latency) |
| **`5`** | **`notice`** | Normal but significant events (`sudo` command, SSH login, service reload) |
| **`6`** | **`info`** | Routine informational messages |
| **`7`** | **`debug`** | Verbose developer/protocol diagnostic output |

*Mnemonic:* **E**very **A**wful **C**ase **E**ver **W**ill **N**eed **I**ntensive **D**ebugging (emerg, alert, crit, err, warning, notice, info, debug). Journal commands use the same numbers: `journalctl -p err` (= 3 and more severe), `journalctl -p warning..err`.

### Key Syslog Facilities
- **`kern` (0):** Linux kernel messages
- **`user` (1):** generic user-space applications (the default for `logger`)
- **`mail` (2):** mail systems (`postfix`, `sendmail`)
- **`daemon` (3):** background system services
- **`auth` (4) / `authpriv` (10):** security, PAM, `sshd`, `sudo` (`authpriv` is the **private** one: login records go there)
- **`syslog` (5):** messages generated by syslogd itself
- **`lpr` (6), `news` (7), `uucp` (8):** printing, news, UUCP (legacy)
- **`cron` (9):** scheduled `cron` / `at` jobs
- **`ftp` (11)**: FTP daemons
- **`local0` - `local7` (16-23):** free for **custom applications and network gear** (Cisco/Juniper devices commonly use one of these)

### Selector syntax (`facility.severity`)
| Selector | Meaning |
| :--- | :--- |
| `local0.info` | local0 messages of **info and more severe** (info, notice, warning, err, crit, alert, emerg) |
| `local0.=info` | **only** info (exact level) |
| `local0.!err` | everything **except err and above** (i.e. below err) |
| `local0.none` | **nothing** from local0 (used to exclude) |
| `*.err` | any facility, err and above |
| `mail,news.crit` | two facilities, one level |
| `*.info;authpriv.none;cron.none` | all info+ **except** authpriv and cron (selectors separated by `;`; later ones modify earlier ones) |
| `*.*` | everything |

> [!tip] RHCSA trap
> `local0.err` is **err, crit, alert and emerg** (the level and everything *more severe*). To catch exactly one level use `=`. To exclude a facility use `.none` after the broader selector.

---

## 3. Configuring Custom `rsyslog` Rules & Remote Forwarding (`/etc/rsyslog.d/`)

`rsyslog` reads **`/etc/rsyslog.conf`**, which includes drop-in files from **`/etc/rsyslog.d/*.conf`** (processed **in alphabetical order**: use a number prefix). Rules are evaluated **top to bottom**; **every matching rule runs** unless something calls `stop` (or the old `& stop` / `~`).

```conf
# /etc/rsyslog.d/50-custom-routing.conf

# 1. Route all local0 messages of severity 'info' and higher (info..emerg) to a dedicated file:
local0.info                                 /var/log/custom-app.log

# 2. Route ONLY the exact severity 'err' (=err) from every facility, excluding 'authpriv':
*.=err;authpriv.none                        /var/log/system-errors.log

# 3. Forward all logs reliably over TCP ('@@') to a central log collector (single '@' = UDP):
*.*                                         @@10.0.50.100:514
```
> [!warning] Watch out
> - `*.err` matches **err and everything more severe**. The exact-match form is **`*.=err`**.
> - Forwarding **everything** with the classic `@@` syntax and no queue loses data when the collector is down. The reliable form is in Section 4.

**What the default files look like** (so you can find where messages end up):

| Where | RHEL / Rocky / Alma (`/etc/rsyslog.conf`) | Ubuntu / Debian (`/etc/rsyslog.d/50-default.conf`) |
| :--- | :--- | :--- |
| General messages | `*.info;mail.none;authpriv.none;cron.none` → `/var/log/messages` | `*.*;auth,authpriv.none` → `-/var/log/syslog` |
| Authentication | `authpriv.*` → `/var/log/secure` | `auth,authpriv.*` → `/var/log/auth.log` |
| Cron | `cron.*` → `/var/log/cron` | `cron.*` is commented by default; cron lines go to `syslog` (and the journal) |
| Mail | `mail.*` → `-/var/log/maillog` | `mail.*` → `-/var/log/mail.log` |
| Kernel | in `messages` | `kern.*` → `-/var/log/kern.log` |
| Emergencies | `*.emerg` → `:omusrmsg:*` (all users) | `*.emerg` → `:omusrmsg:*` |

(The leading `-` on some Ubuntu lines means "do not sync after each write"; it is obsolete and ignored by modern rsyslog.)

### Modern ("RainerScript") syntax you will meet in newer configs
Older one-line rules still work, but you will see this style for anything non-trivial:
```conf
# /etc/rsyslog.d/40-app.conf   (alphabetical order: runs BEFORE 50-*, so 'stop' can keep app lines out of syslog)
if $programname == 'myapp' then {
    action(type="omfile" file="/var/log/myapp.log" fileCreateMode="0640")
    stop                       # do not process further rules (keeps these lines out of /var/log/messages)
}

# Template: control the output format
template(name="ShortFmt" type="string" string="%timegenerated% %HOSTNAME% %syslogtag%%msg%\n")
local1.* action(type="omfile" file="/var/log/local1.log" template="ShortFmt")
```
Property filters: `if $msg contains 'timeout' then ...`, `:msg, contains, "error" /var/log/err.log` (old style), `$syslogfacility-text`, `$syslogseverity-text`, `$fromhost-ip`.

### Validating & Testing Syslog Routing End-to-End with `logger` (RHCSA exam classic!)
```bash
# 1. Validate rsyslog configuration syntax (-N1) and restart rsyslog cleanly:
sudo rsyslogd -N1 && sudo systemctl restart rsyslog

# 2. Inject a synthetic test log entry with a facility.severity (-p) and tag (-t):
logger -p local0.err -t "deploy-check" "Synthetic RHCSA syslog routing verification test"

# 3. Verify the message landed in BOTH the target file AND the journal:
sudo tail -n 5 /var/log/custom-app.log
sudo journalctl -t deploy-check -n 5
```
More `logger` and test patterns:
```bash
logger "plain message"                               # facility user, severity notice
logger -p authpriv.notice -t sshd-test "fake login"  # lands in /var/log/secure (RHEL) or auth.log (Ubuntu)
logger -p kern.warning "hello"                       # a user cannot forge kernel messages; kernel text arrives via /dev/kmsg: echo "test" | sudo tee /dev/kmsg
echo "from a pipe" | logger -t mytool                # read from stdin: handy in scripts and cron
logger -i -s -t backup "done"                        # -i add PID, -s also print to stderr
logger -n 10.0.50.100 -P 514 -T -p local0.info "remote test"       # send directly to a remote syslog server over TCP (-T) (util-linux logger)
logger --journald <<'EOF'                            # structured fields straight into the journal
MESSAGE=Deployment finished
PRIORITY=5
SYSLOG_IDENTIFIER=deploy
RELEASE=2026.12
EOF
sudo journalctl -t deploy -o json-pretty -n 1        # the custom RELEASE field is searchable: journalctl RELEASE=2026.12
systemd-cat -t myjob -p warning echo "from systemd-cat"       # run a command with stdout sent to the journal
```
**Debugging a rule that "does not work":**
- `sudo rsyslogd -N1` prints syntax errors with the line number.
- Is the **selector** right (`.=`, `.none`)? Did an earlier rule call `stop`?
- **Permissions/ownership/SELinux:** the log file must be writable by the rsyslog user; on RHEL a file in a non-standard path may be blocked (`sudo ausearch -m avc -ts recent`, `ls -Z`, `restorecon -v FILE`).
- Run in the foreground for details: `sudo systemctl stop rsyslog; sudo rsyslogd -n -d | less` (Ctrl-C when done, then start the service again).

---

> [!lab] Lab `rsyslog-rule`: Send one application's messages to their own file
> An application logs with facility `local3`. Send those messages to `/var/log/myapp.log` only, not to the general syslog. Test with `logger -p local3.info hello`.
>
> ```bash
> lab setup rsyslog-rule
> lab shell
> lab check rsyslog-rule
> ```
>
> - [ ] Lab `rsyslog-rule` passed

## 4. Remote Forwarding & Receiving (TCP, Queues, TLS)

### Sender (client): reliable forwarding
```conf
# /etc/rsyslog.d/90-forward.conf
*.* action(type="omfwd" target="10.0.50.100" port="514" protocol="tcp"
           action.resumeRetryCount="-1"            # retry forever if the server is down
           queue.type="LinkedList" queue.size="50000"
           queue.filename="fwd_central"            # on-disk spill file, survives restarts
           queue.saveOnShutdown="on")
```
`@` (UDP) is fire-and-forget: messages are lost silently on congestion or when the server is down. **Use TCP (`@@`) or the `omfwd` action with a queue for anything important**, and **TLS** for anything crossing untrusted networks.

### Receiver (central server)
```conf
# /etc/rsyslog.d/10-receive.conf
module(load="imtcp")
input(type="imtcp" port="514")
# One file per sending host (so logs are not mixed):
template(name="PerHost" type="string" string="/var/log/remote/%HOSTNAME%/%PROGRAMNAME%.log")
if $fromhost-ip != '127.0.0.1' then {
    action(type="omfile" dynaFile="PerHost")
    stop
}
```
```bash
sudo mkdir -p /var/log/remote
sudo firewall-cmd --permanent --add-port=514/tcp && sudo firewall-cmd --reload     # RHEL (firewalld)   |   sudo ufw allow 514/tcp   # Ubuntu
sudo semanage port -l | grep syslogd_port_t       # RHEL SELinux: 514, 601 and 6514 are allowed already; custom ports need semanage -a -t syslogd_port_t
sudo rsyslogd -N1 && sudo systemctl restart rsyslog ; sudo ss -tlnp | grep ':514'
logger -p local0.info "hello central server"      # on the CLIENT; then check /var/log/remote/CLIENTNAME/
```
Remember to **rotate** `/var/log/remote/*/*.log` ([[Log Rotation|Log Rotation (logrotate)]]) or the disk fills.

### TLS (syslog over TLS, port 6514)
Packages: `rsyslog-gnutls` (Debian/Ubuntu and RHEL). Both sides need a CA certificate; each needs its own certificate and key (private keys `0600`, readable by rsyslog).
```conf
# Server: /etc/rsyslog.d/10-tls-receive.conf
global(DefaultNetstreamDriver="gtls"
       DefaultNetstreamDriverCAFile="/etc/pki/rsyslog/ca.pem"
       DefaultNetstreamDriverCertFile="/etc/pki/rsyslog/server-cert.pem"
       DefaultNetstreamDriverKeyFile="/etc/pki/rsyslog/server-key.pem")
module(load="imtcp" StreamDriver.Name="gtls" StreamDriver.Mode="1" StreamDriver.AuthMode="x509/name")
input(type="imtcp" port="6514")

# Client: /etc/rsyslog.d/90-tls-forward.conf
global(DefaultNetstreamDriver="gtls" DefaultNetstreamDriverCAFile="/etc/pki/rsyslog/ca.pem")
*.* action(type="omfwd" target="logs.example.com" port="6514" protocol="tcp"
           StreamDriver="gtls" StreamDriverMode="1" StreamDriverAuthMode="x509/name"
           StreamDriverPermittedPeers="logs.example.com"
           action.resumeRetryCount="-1" queue.type="LinkedList" queue.filename="fwd_tls" queue.saveOnShutdown="on")
```
Use paths appropriate to your distribution (`/etc/pki/...` on RHEL, `/etc/ssl/...` or `/etc/rsyslog.d/` on Ubuntu). Test with `openssl s_client -connect logs.example.com:6514` ([[Network Troubleshooting]]). Many teams today ship logs with an agent (Fluent Bit, Vector, Grafana Alloy, Filebeat) instead; see [[Centralized Logging]].

---

> [!lab] Lab `rsyslog-remote`: A central log server
> Make this machine a log server: rsyslog receives on TCP port 514 and writes what arrives from each host to `/var/log/remote/<hostname>/`. Test with `logger -n 127.0.0.1 -P 514 -T hello`.
>
> ```bash
> lab setup rsyslog-remote
> lab shell
> lab check rsyslog-remote
> ```
>
> - [ ] Lab `rsyslog-remote` passed

## 5. `systemd-journald`: Persistence, Limits and Queries

Configuration: `/etc/systemd/journald.conf` on RHEL 9 and Ubuntu 24.04. **RHEL 10 (systemd 257) ships the defaults only in `/usr/lib/systemd/journald.conf`**, so `/etc/systemd/journald.conf` may not exist: create a drop-in in `/etc/systemd/journald.conf.d/*.conf` (works everywhere) and check the merged result with `systemd-analyze cat-config systemd/journald.conf`.
```ini
# /etc/systemd/journald.conf.d/10-local.conf
[Journal]
# auto (default) | persistent | volatile | none
Storage=persistent
Compress=yes
# cap on /var/log/journal
SystemMaxUse=1G
# leave this much free on the filesystem
SystemKeepFree=2G
MaxRetentionSec=1month
# leave 'no' when rsyslog reads the journal itself (imjournal)
ForwardToSyslog=no
RateLimitIntervalSec=30s
# a service logging faster than this gets messages dropped (watch for "Suppressed N messages")
RateLimitBurst=10000
```
```bash
# Make the journal persistent (RHCSA task). Either set Storage=persistent, or create the directory:
sudo mkdir -p /var/log/journal
sudo systemd-tmpfiles --create --prefix /var/log/journal      # correct ownership/ACLs
sudo systemctl restart systemd-journald
sudo journalctl --flush                                       # move the volatile data from /run to /var/log/journal
journalctl --list-boots                                       # now keeps previous boots after a reboot

journalctl --disk-usage ; sudo journalctl --vacuum-size=500M  # shrink; also --vacuum-time=2weeks
sudo journalctl --verify                                      # check journal file integrity
```
Quick queries (more in [[Reading & Filtering Logs]] and [[Checking Service Logs]]):
```bash
journalctl -u sshd -p warning --since "1 hour ago"    # a unit, priority, time window    (Ubuntu unit: ssh)
journalctl -b -1 -p err                               # errors in the previous boot (needs persistence)
journalctl -k                                         # kernel messages    |    journalctl -f      # follow
journalctl -t deploy-check ; journalctl _COMM=sudo ; journalctl SYSLOG_FACILITY=10
journalctl -o json-pretty -n 1                        # all fields of one entry
```
> [!note] Normal users and journal access
> Members of **`systemd-journal`**, **`adm`** and (on RHEL) **`wheel`** groups can read the system journal without `sudo`. Otherwise users see only their own messages.

---

> [!lab] Lab `journald-persist`: Keep the journal across reboots, with a size cap
> On this machine the journal is lost at every reboot. Make it persistent and cap its disk use at 200M, using a drop-in file rather than editing `journald.conf`.
>
> ```bash
> lab setup journald-persist
> lab shell
> lab check journald-persist
> ```
>
> - [ ] Lab `journald-persist` passed

## 6. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| rsyslog installed by default | Yes | Yes on server; may be absent on minimal/cloud/container images |
| rsyslog input | `imjournal` (reads the journal) | `imuxsock` (socket from journald) |
| General log | `/var/log/messages` | `/var/log/syslog` |
| Auth log | `/var/log/secure` | `/var/log/auth.log` |
| Cron log | `/var/log/cron` | in `syslog` / `journalctl -u cron` |
| Journal persistence | Volatile unless `/var/log/journal` exists or `Storage=persistent` | Persistent by default |
| Custom rules go in | `/etc/rsyslog.d/*.conf` | `/etc/rsyslog.d/*.conf` (default rules in `50-default.conf`) |
| Log file owner | `root:root`, mode 0600 (default `$FileCreateMode`) unless set | `syslog:adm`, mode 0640 |
| MAC | **SELinux** (`syslogd_port_t`, `var_log_t`) | AppArmor profile for `rsyslogd` |
| Firewall for receiving | `firewall-cmd --add-port=514/tcp` | `ufw allow 514/tcp` |
| Log rotation | `/etc/logrotate.d/syslog` (+ `logrotate.timer`) | `/etc/logrotate.d/rsyslog` |
| Service name | `rsyslog.service` | `rsyslog.service` |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **"The log file is empty/missing":** the service logs to the **journal only**, to its **own file** (nginx, MySQL), or rsyslog is not installed. Check `journalctl -u UNIT`, the service config and `ls /var/log`.
2. **Lost on reboot:** RHEL's volatile journal. After a crash you cannot read `journalctl -b -1` unless it is persistent (Section 5).
3. **Custom log without rotation:** your new `/var/log/custom-app.log` grows forever. Add a `logrotate` rule ([[Log Rotation|Log Rotation (logrotate)]]) and check rsyslog's `postrotate` handling (`systemctl kill -s HUP rsyslog.service`).
4. **Duplicate messages:** the same event in `messages`, your custom file, and the remote server. Use `stop` after routing, or `.none` exclusions.
5. **UDP forwarding silently drops** data; use TCP with a queue, or TLS.
6. **Receiver problems:** firewall/security group, SELinux port label, `imtcp` not loaded, disk full, no rotation; test with `logger` and `ss -tlnp`.
7. **Time zones and clocks:** servers logging in different zones, or with unsynchronised clocks, make cross-host correlation impossible. Use UTC where possible and check `chronyc tracking`.
8. **Rate limiting:** journald (and rsyslog `imuxsock`) can drop bursts: look for "Suppressed N messages". Raise limits carefully rather than hiding a noisy application.
9. **Debug logging left on** floods disks and hides errors; check `du -xh /var/log | sort -rh | head`.
10. **Wrong facility from the application:** apps often log with `user` or `daemon`, not `local0`. Match by **program name** (`$programname`) or `tag`, not only by facility.
11. **Log injection / sensitive data:** user input in logs can create fake lines; passwords/tokens may leak into logs. Review application logging and restrict file modes (`fileCreateMode="0640"`).
12. **Containers:** logs go to stdout/stderr, collected by the runtime (journald or a JSON-file driver) and a node agent, not to rsyslog files ([[16 - Containerization]]).
13. **Security and compliance:** audit logs (`/var/log/audit/audit.log`) are written by **auditd** separately, with their own rules and rotation; do not mix them up with syslog.
14. **Changing rsyslog settings and forgetting to restart:** `systemctl restart rsyslog` (a reload re-reads some settings only; restart is the exam-safe choice).

---

## 8. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `syslogd` / `sysklogd` / `syslog-ng` on old hosts | `rsyslog` and/or journald (syslog-ng still used where standardised) | Maintained, feature-rich |
| `@host:514` (UDP) forwarding | `omfwd` over TCP with queues, or TLS | No silent loss, confidentiality |
| Old `$ActionQueue...` directives and `$template` | `action(... queue.* ...)` and `template(...)` (RainerScript) | Clearer, supported syntax |
| Only text files and `grep` | `journalctl` structured queries plus central indexing | Faster, field-aware |
| Logs scattered per host | Central pipeline: **Fluent Bit / Vector / Grafana Alloy → Loki, Elasticsearch/OpenSearch, Splunk, Graylog, CloudWatch** | Search, retention, alerts ([[Centralized Logging]]) |
| `-/var/log/file` leading dash | Plain path (async writing is the default behaviour now) | Obsolete syntax |
| `logger` used only for testing | `logger` in scripts with tags and `--journald` fields; structured JSON logging in apps | Traceable automation |
| Custom `local0..local7` conventions for every app | Match by program name, or log JSON to the journal/stdout | Facilities are few and shared |
| Manual `scp` of logs to a server | Streaming forwarders with back-pressure and TLS | Real-time, reliable |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Confusing `local0.err` (err **and above**) with `local0.=err` (**exactly** err).
> 2. Forgetting `authpriv.none` / `.none` exclusions and ending up with duplicate lines.
> 3. Not running `rsyslogd -N1` before restarting.
> 4. Testing with the wrong facility (`logger` defaults to `user.notice`) so a `local0` rule never fires.
> 5. Using `@` (UDP) for important logs.
> 6. Expecting the **journal** to be persistent on RHEL.
> 7. Writing to a new log file without log rotation, correct ownership or SELinux label.
> 8. Opening the receiver port on the host but not in the cloud firewall (or the reverse).
> 9. Numbering the file `99-` so an earlier rule already handled and stopped the message (order matters).
> 10. Editing `journald.conf` and not restarting `systemd-journald`.
> 11. Using `journalctl` as a normal user and concluding "no logs" (permissions/groups).
> 12. Changing log formats and breaking parsers/SIEM rules downstream.

---

## 10. Hands-On Certification Checklist

- [ ] Memorise the 8 syslog severity levels (`0=emerg` ... `7=debug`) and explain `local0.err` (err and higher) vs. `local0.=err` (exact err only) vs. `local0.none`
- [ ] Create `/etc/rsyslog.d/test-local0.conf` routing `local0.notice` to `/var/log/test-local0.log`, validate with `sudo rsyslogd -N1`, restart `rsyslog`, and verify delivery using `logger -p local0.err -t test`; then confirm that `logger -p local0.info` does **not** appear
- [ ] Add a rule with an exact severity (`*.=warning`) and an exclusion (`authpriv.none`), and prove both with `logger`
- [ ] Route messages by program name (`if $programname == 'myapp'`) and use `stop` to keep them out of `messages`/`syslog`
- [ ] Inspect the journald settings with `systemd-analyze cat-config systemd/journald.conf` (`ForwardToSyslog=`, `Storage=`, `Compress=`) to see how `journald` hands off events to `rsyslog`
- [ ] Make the journal **persistent** (RHEL), reboot, and verify with `journalctl --list-boots`; check `journalctl --disk-usage` and set `SystemMaxUse`
- [ ] Set up a **central log server** (`imtcp` on 514/tcp) and forward from a second VM; verify with `logger` and per-host directories
- [ ] Break the forwarder (stop the server) and show the queue spooling, then recover and see the messages arrive
- [ ] Send a structured message with `logger --journald` and query it with `journalctl FIELD=value`
- [ ] Find the default rules for `authpriv`, `cron` and `mail` in `/etc/rsyslog.conf` (RHEL) or `/etc/rsyslog.d/50-default.conf` (Ubuntu)

---

## 11. Self-Check Questions

> [!question]- 1. What is the difference between `local0.err` and `local0.=err`?
> `local0.err` matches err and all more severe levels (crit, alert, emerg); `local0.=err` matches only err.

> [!question]- 2. Which facility does `logger` use by default, and how do you change it?
> `user.notice`; use `logger -p facility.severity`, for example `-p local0.err`.

> [!question]- 3. What does `*.info;authpriv.none;cron.none` do?
> Selects all facilities at info and above except `authpriv` and `cron`.

> [!question]- 4. How do you check an rsyslog configuration before restarting?
> `sudo rsyslogd -N1`.

> [!question]- 5. Why is `@@` better than `@` for forwarding?
> `@@` uses TCP (connection-based, retries, can be queued); `@` is UDP and loses messages silently.

> [!question]- 6. How do you make the systemd journal persistent on RHEL?
> Create `/var/log/journal` (and `systemd-tmpfiles --create --prefix /var/log/journal`) or set `Storage=persistent`, then restart `systemd-journald`.

> [!question]- 7. Which file receives SSH login messages on RHEL and on Ubuntu?
> `/var/log/secure` (RHEL) and `/var/log/auth.log` (Ubuntu); both are `authpriv` facility.

> [!question]- 8. Why do you see the same message in `/var/log/messages` and a custom file?
> Every matching rule executes; add `stop` after the custom action or exclude the facility with `.none`.

> [!question]- 9. How do you prove a rule works without waiting for a real event?
> `logger -p FACILITY.SEVERITY -t TAG "message"` and check the target file and `journalctl -t TAG`.

> [!question]- 10. Which port and protocol does syslog over TLS normally use?
> TCP 6514 (plain TCP syslog is usually 514).

> [!question]- 11. What is the relationship between `journald` and `rsyslog`?
> `journald` collects and indexes everything locally; `rsyslog` reads from it (or receives from it) to write text files and forward messages.

---

## 12. Advanced (Read After You're Comfortable With Sections 1-11)

> [!info] This section is optional for now
> Reliability, security and performance of the logging pipeline.

### A1. Reliable delivery and back-pressure
Understand the **queue** chain: input → main queue → action queue. Disk-assisted queues (`queue.type="LinkedList"` with `queue.filename`) survive outages; set `queue.maxDiskSpace`, `queue.timeoutEnqueue`, and monitor with `impstats` (`module(load="impstats" interval="60" log.file="/var/log/rsyslog-stats.log")`). RELP (`omrelp`/`imrelp`) gives application-level acknowledgements and is the best plain-TCP option for important logs.

### A2. Structured logging (JSON) and parsing
```conf
template(name="jsonfmt" type="list" option.jsonf="on") {
    property(outname="time" name="timereported" format="jsonf" dateFormat="rfc3339")
    property(outname="host" name="hostname"     format="jsonf")
    property(outname="prog" name="programname"  format="jsonf")
    property(outname="sev"  name="syslogseverity-text" format="jsonf")
    property(outname="msg"  name="msg"          format="jsonf")
}
*.* action(type="omfile" file="/var/log/all.json" template="jsonfmt")
```
`mmjsonparse` parses JSON written by applications (messages starting with `@cee:`), so fields stay searchable downstream.

### A3. Security hardening
Restrict who can send (`AllowedSender`, firewall rules, TLS client certificates), run rsyslog unprivileged (`$PrivDropToUser`), protect log files (`0640`), separate the central log server from production admins, keep a **write-once** copy (WORM storage, object lock) for evidence, and monitor for **gaps** (silence is a signal). Log tampering resistance: journald **FSS** (`journalctl --setup-keys`, `Seal=yes`) detects modification of journal files.

### A4. journald internals and tuning
Namespaces (`LogNamespace=` in a unit, separate journal per service group), `ForwardToKMsg`, `MaxLevelStore`, `journalctl --rotate`, per-unit `LogRateLimitIntervalSec=`, `systemd-journal-remote` / `systemd-journal-upload` for native journal shipping (alternative to syslog forwarding).

### A5. Audit logging is separate
`auditd` writes `/var/log/audit/audit.log` (SELinux denials, `auditctl` rules, file watches); search with `ausearch`/`aureport`; forward with the `audisp` plugins or rsyslog `imfile`.

### A6. Tail an application file into the pipeline
```conf
module(load="imfile")
input(type="imfile" File="/var/log/myapp/app.log" Tag="myapp:" Severity="info" Facility="local3" Ruleset="forward")
```
This lets applications that write their own files join the central pipeline without code changes. Prefer structured JSON apps writing to stdout when you can.

---

## Quick Cheat Sheet

| Goal | Command / syntax |
| :--- | :--- |
| Severity order | `emerg 0, alert 1, crit 2, err 3, warning 4, notice 5, info 6, debug 7` |
| Selector meanings | `fac.lvl` (that level and above) · `fac.=lvl` (exact) · `fac.!lvl` (below) · `fac.none` (exclude) |
| Check config | `sudo rsyslogd -N1` |
| Apply | `sudo systemctl restart rsyslog` |
| Test a rule | `logger -p local0.err -t tag "message"` |
| Verify | `tail /var/log/FILE` · `journalctl -t tag -n 5` |
| Forward (TCP) | `*.* @@host:514` · or `action(type="omfwd" ... protocol="tcp")` with queue |
| Receive | `module(load="imtcp") input(type="imtcp" port="514")` + firewall + SELinux |
| Journal persistent | `mkdir /var/log/journal; systemd-tmpfiles --create --prefix /var/log/journal; systemctl restart systemd-journald` |
| Journal size | `journalctl --disk-usage` · `journalctl --vacuum-size=500M` |
| Previous boot | `journalctl -b -1` (needs persistence) |
| Structured test | `logger --journald` · `systemd-cat -t NAME cmd` |
| Default logs (RHEL / Ubuntu) | `messages` / `syslog` · `secure` / `auth.log` |

---

## Connections
- **Parent:** [[14 - Logs Management]]
- **Sibling Sub-Nodes:** [[Logs Location]], [[Reading & Filtering Logs]], [[Log Rotation|Log Rotation (logrotate)]], [[Centralized Logging]]
- **Related Spine Notes:** [[Checking Service Logs]], [[Authentication Logs]], [[09 - Service Management (systemd)]]
