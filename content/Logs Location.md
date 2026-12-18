---
title: "Logs Location"
parent: "[[14 - Logs Management]]"
status: sub-node
difficulty: easy
tags: [devops, linux, rhcsa, linux-plus, logs, var-log, journald, auditd, forensics, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Logs Location (`/var/log/`, `journald` Storage, Kernel & Audit Logs Across Distros)

**Parent:** [[14 - Logs Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Incident Forensics)
> During a 3 a.m. outage or a timed **RHCSA / Linux+** task, knowing **where each part of the system writes its logs**, on **RHEL** vs. **Ubuntu**, saves critical minutes. Modern Linux logs in several places at once:
> - the **systemd journal** (binary; `/run/log/journal` or `/var/log/journal`)
> - **text files under `/var/log/`** (written by **rsyslog**, or by applications directly)
> - the **audit log** (`/var/log/audit/audit.log`: SELinux denials, security events)
> - **binary login records** (`wtmp`, `btmp`, `lastlog`)
> - **container runtime logs**
>
> This note is the **map**. Reading and filtering are covered in [[Checking Service Logs]] and [[Reading & Filtering Logs]]; rotation in [[Log Rotation|Log Rotation (logrotate)]]; rsyslog and journald configuration in [[System Logging|System Logging (rsyslog & journald)]].

> [!abstract] What you will be able to do after this note
> - Name the right log file for any common subsystem on **RHEL and Ubuntu**
> - Understand **who writes what**: journald, rsyslog, auditd, and applications themselves
> - Find the logs of **any** program, even unfamiliar ones, with a repeatable method
> - Read binary logs with the right tools
> - Know where install, cloud-init, container, and performance logs live
> - Recognize permission, SELinux, and disk-space issues around `/var/log`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Locate and interpret system log files and journals*; also *preserve system journals*; finding SELinux denials (`/var/log/audit/audit.log`) for troubleshooting tasks |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **5.2** Hardware, storage and OS issues. Topics: System Management and Troubleshooting: log locations, syslog, journald, audit |
> | **LPIC-1 (v5.0)** | **108.2** System logging. Topics: `/var/log` layout, rsyslog files, the journal |
> | **LFCS** | Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

---

## 0. Set Up a Practice Area: Create Events to Find

Run these on **both** VMs, then find each event in the map below (the checklist walks through it):
```bash
logger -t labtest "a test message from logger"                  # syslog/journal
ssh nosuchuser@localhost                                         # a FAILED login (Ctrl+C at the password prompt, or type a wrong one)
sudo true                                                        # a sudo event
sudo dnf install -y tree || sudo apt install -y tree             # a package event
(crontab -l 2>/dev/null; echo '* * * * * logger -t labcron "cron ran"') | crontab -   # a cron job (remove later!)
sudo dnf install -y nginx || sudo apt install -y nginx           # a web server
sudo systemctl enable --now nginx; curl -s localhost/nope >/dev/null   # an access + 404
```
Remove the test cron job afterwards: `crontab -l | grep -v labcron | crontab -`.

---

## 1. Who Writes Logs? The Four Writers

> [!model] Mental model: find the writer, and you find the log
> Every log has a writer, and there are only four kinds: **journald** (everything from systemd services and the kernel), **rsyslog** (text copies under `/var/log`), **auditd** (security events in `/var/log/audit/`), and **applications** that write their own files. To find an unfamiliar program's log, work out which writer it uses: its unit's journal, its config file's log path, or the files it has open (`lsof -p`).

```layers
title: The four writers of logs
journald | journalctl: services, kernel, syslog() ;; rsyslog | /var/log/messages or syslog
auditd | /var/log/audit/audit.log ;; applications | their own files, e.g. /var/log/nginx/
```

```text
  Programs, services, kernel
        │
        ├──► systemd-journald ─────────► journal (binary)  /run/log/journal  (volatile)
        │        (stdout/stderr of          or /var/log/journal  (persistent)
        │         services, syslog(),
        │         kernel messages)
        │              │ forwards
        │              ▼
        │          rsyslog ────────────► TEXT files: /var/log/messages, secure, syslog, auth.log, ...
        │        (rules in /etc/rsyslog.conf, /etc/rsyslog.d/)
        │
        ├──► auditd ───────────────────► /var/log/audit/audit.log  (SELinux AVCs, security audit events)
        │
        ├──► login system (PAM/utmp) ──► /var/log/wtmp, /var/log/btmp, lastlog  (BINARY)
        │
        └──► the application itself ───► its own files: /var/log/nginx/, /var/log/httpd/, /var/log/mysql/, ...
```

| Writer | What it captures | Format | Read with |
| :--- | :--- | :--- | :--- |
| **systemd-journald** | Almost everything: services' stdout/stderr, syslog messages, kernel, boot | Binary, indexed | `journalctl` |
| **rsyslog** | What journald forwards, sorted into files by **facility/priority** rules | Text | `less`, `tail`, `grep` |
| **auditd** | Kernel audit events: SELinux denials, logins, user/group changes, watched files | Text (key=value) | `ausearch`, `aureport`, `sealert` |
| **Applications** | Their own access/error/query logs, as configured by them | Text (often custom formats) | `less`, `tail -f`, app tools |

> [!important] One event, several places
> A failed SSH login on RHEL shows up in the **journal** (`journalctl -u sshd`), in **`/var/log/secure`** (via rsyslog), in **`/var/log/btmp`** (`lastb`), and in **`/var/log/audit/audit.log`** (`USER_LOGIN ... res=failed`). Each view adds something different.

---

## 2. Master Map: Where Things Log (RHEL vs. Ubuntu)

### 2.1 System logs

| Category | RHEL/Rocky/Alma | Ubuntu/Debian | Journal equivalent |
| :--- | :--- | :--- | :--- |
| **General system / daemon messages** | **`/var/log/messages`** | **`/var/log/syslog`** | `journalctl -b` |
| **Authentication, SSH, sudo, PAM, su** | **`/var/log/secure`** | **`/var/log/auth.log`** | `journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10` (auth + authpriv) · `_COMM=sshd`, `_COMM=sudo` |
| **Kernel** (drivers, hardware, OOM, firewall drops) | in `/var/log/messages` | **`/var/log/kern.log`** (+ `/var/log/dmesg` on some releases) | `journalctl -k` · `dmesg -T` |
| **Boot output** | `/var/log/boot.log` (Plymouth) | `/var/log/boot.log` (if present) | `journalctl -b` · previous boot `-b -1` |
| **Cron** | **`/var/log/cron`** | in `/var/log/syslog` (lines with `CRON`) | `journalctl -u crond` (RHEL) · `-u cron` (Ubuntu) |
| **Mail** (Postfix, etc.) | `/var/log/maillog` | `/var/log/mail.log` (+ `mail.err`) | `journalctl -u postfix` |
| **SELinux / audit** | **`/var/log/audit/audit.log`** (auditd runs by default) | `/var/log/audit/audit.log` **only if `auditd` is installed** | `ausearch -m AVC -ts recent` |
| **AppArmor denials** | — | in `/var/log/syslog`, `kern.log`, `audit.log` (if auditd) | `journalctl -k -g apparmor` |
| **Firewall** | `/var/log/firewalld` (daemon) · drops: `messages`/journal (when `LogDenied` is enabled) | **`/var/log/ufw.log`** | `journalctl -k -g 'REJECT\|DROP\|UFW'` |
| **Persistent journal** | `/var/log/journal/<machine-id>/` (often **absent** by default, so the journal is volatile in `/run/log/journal/`) | `/var/log/journal/<machine-id>/` (present) | `journalctl --disk-usage` · `--header` |

### 2.2 Logins (binary files: never `cat` them)

| File | Contains | Read with |
| :--- | :--- | :--- |
| `/var/log/wtmp` | All logins/logouts, reboots, shutdowns | `last` · `last -x reboot shutdown` · `last -ai` (with IPs) |
| `/var/log/btmp` | **Failed** login attempts (root-readable) | `sudo lastb -ai` |
| `/var/log/lastlog` (or `lastlog2` database on newer systems) | Last login per user | `lastlog` / `lastlog2` |
| `/run/utmp` | Who is logged in **now** | `who`, `w` |

`wtmp`/`btmp` grow forever unless rotated (logrotate handles them). `lastlog` is a sparse file that can **look** huge in `ls -l` but uses little disk (see the sparse files section in [[Copying and Renaming]]).

### 2.3 Packages, installation, updates

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Package transactions | `/var/log/dnf.log`, `/var/log/dnf.rpm.log`, `/var/log/hawkey.log` | `/var/log/apt/history.log`, `/var/log/apt/term.log`, `/var/log/dpkg.log` |
| Automatic updates | `journalctl -u dnf-automatic` | `/var/log/unattended-upgrades/` |
| OS installation logs | **`/var/log/anaconda/`** (installer logs, kickstart used) · `/root/anaconda-ks.cfg` (the kickstart of this install) | **`/var/log/installer/`** (subiquity/curtin logs, autoinstall data) |
| Subscription/registration | `/var/log/rhsm/rhsm.log` | `/var/log/ubuntu-advantage.log` (Ubuntu Pro) |
| Cloud VM first boot | **`/var/log/cloud-init.log`**, **`/var/log/cloud-init-output.log`** | same |

> [!tip] Cloud VMs: check cloud-init first
> "The VM booted but my user/SSH key/package isn't there" → **`/var/log/cloud-init-output.log`** shows the output of every user-data step, and `cloud-init status --long` shows the overall result.

### 2.4 Common services and applications

| Service | RHEL | Ubuntu |
| :--- | :--- | :--- |
| **nginx** | `/var/log/nginx/access.log`, `error.log` | same |
| **Apache** | `/var/log/httpd/access_log`, `error_log`, `ssl_*` | `/var/log/apache2/access.log`, `error.log` |
| PHP-FPM | `/var/log/php-fpm/` | `/var/log/php8.x-fpm.log` |
| **MariaDB / MySQL** | `/var/log/mariadb/mariadb.log` | `/var/log/mysql/error.log` |
| **PostgreSQL** | `/var/lib/pgsql/data/log/` (inside the data dir) | `/var/log/postgresql/postgresql-16-main.log` |
| Samba | `/var/log/samba/` | same |
| SSSD (AD/IdM logins) | `/var/log/sssd/` | same |
| Chrony (time) | journal · `/var/log/chrony/` (if logging enabled) | same |
| libvirt / KVM | `/var/log/libvirt/qemu/<vm>.log` | same |
| Tuned (RHEL) | `/var/log/tuned/tuned.log` | — |
| Let's Encrypt (certbot) | `/var/log/letsencrypt/` | same |
| Performance history (sysstat `sar`) | `/var/log/sa/` | `/var/log/sysstat/` |
| Crash dumps | `/var/crash/` (kdump) · `coredumpctl` | `/var/crash/` (apport) · `coredumpctl` |
| Desktop / X11 | `/var/log/Xorg.0.log` or `~/.local/share/xorg/` | same |

> [!warning] Third-party and in-house applications
> Vendor and Java apps often log **outside** `/var/log`: `/opt/<app>/logs/`, `/srv/<app>/log/`, Tomcat's `logs/catalina.out`, or a path set in their config. Use the method in section 4 to find them.

### 2.5 Containers and Kubernetes (on the host)

| Runtime | Log location | Read with |
| :--- | :--- | :--- |
| **Docker** (`json-file` driver, the default) | `/var/lib/docker/containers/<ID>/<ID>-json.log` | `docker logs <name>` |
| **Podman** (RHEL default: **journald** driver) | In the **journal** (`CONTAINER_NAME=<name>`); with the `k8s-file` driver: `.../overlay-containers/<ID>/userdata/ctr.log` (rootless under `~/.local/share/containers/`) | `podman logs <name>` · `journalctl CONTAINER_NAME=web` |
| **Kubernetes** (containerd / CRI-O) | `/var/log/pods/<namespace>_<pod>_<uid>/<container>/0.log`, symlinked from `/var/log/containers/` (where Promtail, Grafana Alloy, Fluent Bit, and Vector read) | `kubectl logs <pod>` · `crictl logs <id>` |
| Kubelet, containerd | journal (`-u kubelet`, `-u containerd`) | `journalctl -u kubelet` |

Container logs on the host fill `/var` silently. Configure log rotation in the runtime (Docker `log-opts` `max-size`/`max-file`; see [[Redirects]] for the `daemon.json` example).

---

## 3. RHEL vs. Ubuntu: The Differences to Memorize

| | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Main log | **`/var/log/messages`** | **`/var/log/syslog`** |
| Auth log | **`/var/log/secure`** | **`/var/log/auth.log`** |
| Kernel log file | (in `messages`) | `/var/log/kern.log` |
| Cron log | `/var/log/cron` | in `syslog` |
| Mail log | `/var/log/maillog` | `/var/log/mail.log` |
| Apache | `/var/log/httpd/` | `/var/log/apache2/` |
| Audit daemon | **Installed and running** | Not installed by default |
| Persistent journal by default | Often **no** | **Yes** |
| Who can read `/var/log/*` | Mostly **root only** (`messages`, `secure` are `600`) | **`adm` group** can read `syslog`, `auth.log`, `kern.log` |
| Rotated files | `messages-20261122` (date suffix, **uncompressed**) | `syslog.1`, `syslog.2.gz` (numbered, **compressed**) |
| rsyslog rules | `/etc/rsyslog.conf` | `/etc/rsyslog.conf` + `/etc/rsyslog.d/50-default.conf` |
| Timestamp format in text logs | Traditional: `Nov 27 20:01:03` | Newer releases: high-precision ISO 8601 (`2026-11-27T20:01:03.123456+02:00`); older: traditional |
| Install logs | `/var/log/anaconda/` | `/var/log/installer/` |
| sar data | `/var/log/sa/` | `/var/log/sysstat/` |

> [!note] rsyslog isn't always there
> **Debian 12+**, most **container images**, and container-focused OSes (**Fedora CoreOS, Flatcar, Bottlerocket**) have **no rsyslog**, so there's **no** `/var/log/messages`/`syslog`/`secure`/`auth.log`; the journal is the only system log. RHEL and Ubuntu Server normally install rsyslog (check with `systemctl status rsyslog`). Know `journalctl` well enough to work without text logs (see [[Checking Service Logs]]).

---

> [!lab] Lab `logs-location`: Know where each log lives
> Without searching the web, write in `/root/answers/logs.txt`, one per line, for this machine: the file with logins, sudo and SSH; the general system log; the package manager's install history; the directory of the persistent journal.
>
> ```bash
> lab setup logs-location
> lab shell
> lab check logs-location
> ```
>
> - [ ] Lab `logs-location` passed

## 4. How to Find the Logs of Any Program

When you don't know where something logs, work through this list:

```bash
# 1. The journal: does the service log there? (works for most systemd services)
journalctl -u myservice -n 50
systemctl status myservice              # last log lines + which unit

# 2. The application's own configuration: look for log directives
grep -RniE 'log(file|_file|dir|path)?\s*[=:]|error_log|access_log|ErrorLog|CustomLog' /etc/myservice/ 2>/dev/null

# 3. Files the package installed (log dirs and logrotate rules reveal paths)
rpm -ql myservice | grep -i log        # RHEL
dpkg -L myservice | grep -i log        # Ubuntu
ls /etc/logrotate.d/                   # every rotated log is listed here
cat /etc/logrotate.d/myservice

# 4. What the RUNNING process has open right now
sudo ls -l /proc/$(pgrep -o myservice)/fd | grep -i log
sudo lsof -p "$(pgrep -o myservice)" | grep -E '\.log|/log/'

# 5. Recently written files (do something in the app, then look)
sudo find /var/log /opt /srv -type f -mmin -5 2>/dev/null

# 6. rsyslog routing: which facility goes to which file?
grep -vE '^\s*(#|$)' /etc/rsyslog.conf /etc/rsyslog.d/*.conf
```

> [!example] Applying the method
> "Where does HAProxy log?" → `journalctl -u haproxy` shows startup only → `grep log /etc/haproxy/haproxy.cfg` shows `log 127.0.0.1 local2` → so it sends to **syslog facility `local2`** → `grep local2 /etc/rsyslog.d/*` shows `local2.* /var/log/haproxy.log`. Found it.

---

## 5. What You Will Run Into at Work (Real-World Traps)

1. **No `/var/log/messages` or `/var/log/syslog`.** It's a minimal image without rsyslog, so use `journalctl`.
2. **A volatile journal wipes your forensics.** If `/var/log/journal` doesn't exist and `Storage=auto` (the default), the journal lives in RAM (`/run/log/journal`) and is **lost at every reboot**. Make it persistent: `sudo mkdir -p /var/log/journal && sudo systemd-tmpfiles --create --prefix /var/log/journal && sudo systemctl restart systemd-journald` (or `Storage=persistent`; full details in [[Checking Service Logs]] section 5).
3. **Binary files dumped with `cat`.** `wtmp`, `btmp`, `lastlog`, and `*.journal` are binary: `cat` floods the terminal with garbage (`reset` fixes the terminal). Use `last`, `lastb`, `lastlog`, `journalctl`.
4. **`/var/log` fills the disk.** Runaway debug logging, never-rotated app logs, container json logs, or a huge journal. Triage:
   ```bash
   df -h /var
   sudo du -xh --max-depth=2 /var/log | sort -h | tail -15
   sudo journalctl --disk-usage
   sudo find /var/log -type f -size +500M -exec ls -lh {} +
   ```
   Truncate (don't delete) files a process still writes to: `sudo truncate -s 0 file` (see [[Creating & Deleting Files / Dirs]] section 7), then fix rotation ([[Log Rotation|Log Rotation (logrotate)]]).
5. **"Permission denied" reading logs.** On RHEL, most of `/var/log` is root-only, so use `sudo`. On Ubuntu, add log readers to **`adm`**; for the journal, use `systemd-journal` (see [[Managing Permissions]]). Don't `chmod 644 /var/log/secure`: auth logs contain usernames, IPs, and sometimes passwords typed into the username prompt.
6. **SELinux and custom log directories (RHEL).** A service writing to a new location like `/srv/app/logs/` may be **denied** by SELinux even with correct permissions. Label it: `sudo semanage fcontext -a -t var_log_t '/srv/app/logs(/.*)?' && sudo restorecon -Rv /srv/app/logs` (or use the service's own log type; see `man <service>_selinux`).
7. **Timestamps don't line up.** Text logs use the system time zone, the journal shows local time (`--utc` to switch), and applications may log in UTC. During incidents, convert everything to one zone. Make sure clocks are synced (`timedatectl`, chrony), because log correlation across servers depends on it.
8. **Logs exist only on the server.** When a server is compromised, crashes, or is deleted (cloud), local logs are gone or untrustworthy. Production setups **ship logs centrally** (see [[Centralized Logging]]).

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tail -f /var/log/messages \| grep app` | `journalctl -u app -f` | Precise, indexed, no noise |
| `cat /var/log/wtmp` or `strings` on binary logs | `last`, `lastb`, `lastlog`/`lastlog2`, `journalctl` | Correct decoding |
| `/var/log/dmesg` snapshot files | `journalctl -k` (all boots, if persistent) · `dmesg -T` | Kernel logs per boot, searchable |
| `syslog-ng` / old `sysklogd` | **rsyslog** (RHEL and Ubuntu default) or journald only | Current defaults; syslog-ng is still used in some shops |
| Apps writing custom files in random places | stdout/stderr → journal (systemd services) or a standard path under `/var/log/<app>/` + logrotate | Discoverable, rotated, shippable |
| Docker `json-file` without limits | `max-size`/`max-file` log options, or the `journald`/`local` driver | Prevents disk-full incidents |
| Local-only logs | Central logging: rsyslog forwarding, journal upload, Loki/ELK/OpenSearch/Graylog, SIEM | Survives host loss; correlation; compliance retention (NIS2, DORA, GDPR-related requirements) |

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Looking for `/var/log/syslog` on RHEL** (it's `messages`) or **`/var/log/secure` on Ubuntu** (it's `auth.log`).
> 2. **Expecting nginx/Apache access errors in the journal**: they're in `/var/log/nginx/` or `/var/log/httpd`/`apache2`.
> 3. **Looking for SELinux denials in `messages`/`journalctl`** instead of `audit.log` (`ausearch -m AVC`).
> 4. **`cat`-ing binary files** (`wtmp`, `btmp`, `*.journal`).
> 5. **Assuming the journal survives reboots** (RHEL often doesn't keep it).
> 6. **Deleting a big log file a process still has open**: the disk stays full. Truncate instead.
> 7. **Making auth logs world-readable** to avoid using sudo.
> 8. **Forgetting rotated files** (`messages-2026…`, `syslog.2.gz`) when searching history; use `zgrep` (see [[Archiving and Compressing]]).
> 9. **Ignoring `cloud-init-output.log`** when a cloud VM didn't configure itself.
> 10. **Mixing time zones** when correlating events.

---

## 8. Hands-On Certification Checklist

Do these on **both** VMs, after running the event generators in section 0.

**Explore**
- [ ] `sudo ls -la /var/log` on both: map every file and directory to its writer (journald, rsyslog, auditd, an app, the installer). Note the owners and permissions
- [ ] `systemctl status rsyslog auditd systemd-journald` on both: which are running?
- [ ] `grep -vE '^\s*(#|$)' /etc/rsyslog.conf /etc/rsyslog.d/*.conf` and explain which facility goes to which file

**Find each event** (fill in a table in Obsidian: event → RHEL location → Ubuntu location)
- [ ] The `logger -t labtest` message: `/var/log/messages` vs. `/var/log/syslog`, and `journalctl -t labtest`
- [ ] The failed SSH login: `/var/log/secure` vs. `/var/log/auth.log`, `sudo lastb -ai`, `journalctl _COMM=sshd`, and (RHEL) `sudo ausearch -m USER_LOGIN -ts today`
- [ ] The sudo event: auth log + `journalctl _COMM=sudo`
- [ ] The package install: `dnf.log`/`dnf history` vs. `apt/history.log`
- [ ] The cron job: `/var/log/cron` vs. `syslog` (`grep CRON`), and `journalctl -t labcron`
- [ ] The nginx 404: `/var/log/nginx/access.log` (and confirm it's **not** in `journalctl -u nginx`)
- [ ] Your own login and the last reboots: `last -ai | head`, `last -x reboot | head`, `lastlog | head` (or `lastlog2`)

**Kernel and audit**
- [ ] `journalctl -k -b | head`, `dmesg -T | tail`, and `/var/log/kern.log` (Ubuntu)
- [ ] **RHEL:** trigger an SELinux denial (e.g. the `mv` example from [[File Permissions]]), then `sudo ausearch -m AVC -ts recent` and `sudo tail /var/log/audit/audit.log`
- [ ] **Ubuntu:** `sudo journalctl -k -g apparmor | tail`

**Journal storage**
- [ ] `ls -ld /var/log/journal /run/log/journal`, `journalctl --disk-usage`, `journalctl --list-boots`. Is it persistent? If not (RHEL), make it persistent and confirm after a reboot

**Finding unknown logs**
- [ ] Apply the section 4 method to `chronyd`/`chrony`, `sshd`/`ssh`, and one more service of your choice; document where each logs
- [ ] `ls /etc/logrotate.d/` and match each file to a log location

**Other locations**
- [ ] RHEL: `ls /var/log/anaconda/` and `head /root/anaconda-ks.cfg`. Ubuntu: `sudo ls /var/log/installer/`
- [ ] If the VM is a cloud instance: `sudo tail /var/log/cloud-init-output.log` and `cloud-init status --long`
- [ ] If you use Podman: run a container, then `podman logs` and `journalctl CONTAINER_NAME=<name>` (RHEL)

**Disk usage**
- [ ] `sudo du -xh --max-depth=2 /var/log | sort -h | tail` and `sudo find /var/log -type f -size +50M`

**Cleanup**
- [ ] Remove the `labcron` crontab entry

---

## 9. Self-Check Questions

> [!question]- 1. Where are general system messages and authentication messages logged on RHEL and on Ubuntu?
> RHEL: `/var/log/messages` and `/var/log/secure`. Ubuntu: `/var/log/syslog` and `/var/log/auth.log`.

> [!question]- 2. Where do you find SELinux denials on RHEL, and which tool reads them?
> `/var/log/audit/audit.log`, via `ausearch -m AVC` (and `sealert` for explanations).

> [!question]- 3. Which component writes `/var/log/messages`?
> rsyslog, using messages it receives (mostly forwarded from journald) and its rules in `/etc/rsyslog.conf`.

> [!question]- 4. Why might `/var/log/messages` or `/var/log/syslog` not exist?
> rsyslog isn't installed (Debian 12+, containers, CoreOS/Flatcar-style systems), so only the journal exists.

> [!question]- 5. How do you read `/var/log/wtmp` and `/var/log/btmp`?
> With `last` and `sudo lastb`. They're binary, so don't `cat` them.

> [!question]- 6. Where are cron logs on RHEL and on Ubuntu?
> RHEL: `/var/log/cron`. Ubuntu: inside `/var/log/syslog` (lines tagged `CRON`). Both also via `journalctl -u crond` / `-u cron`.

> [!question]- 7. Where does Apache log on each distro?
> RHEL: `/var/log/httpd/` (`access_log`, `error_log`). Ubuntu: `/var/log/apache2/` (`access.log`, `error.log`).

> [!question]- 8. How can you find where an unfamiliar service writes its logs?
> Check `journalctl -u`, its config files for log directives, its package's file list and `/etc/logrotate.d/`, its open files (`/proc/PID/fd`, `lsof`), and recently modified files.

> [!question]- 9. Where do you look first when a cloud VM didn't apply its user data?
> `/var/log/cloud-init-output.log` (and `/var/log/cloud-init.log`, `cloud-init status --long`).

> [!question]- 10. Where are Docker and Kubernetes container logs stored on the host?
> Docker: `/var/lib/docker/containers/<ID>/<ID>-json.log`. Kubernetes: `/var/log/pods/...`, linked from `/var/log/containers/`.

> [!question]- 11. A colleague on Ubuntu needs to read `/var/log/syslog` without sudo. What's the proper way?
> Add them to the `adm` group (and `systemd-journal` for the journal), instead of changing file permissions.

> [!question]- 12. Your RHEL service logs to `/srv/app/logs/` and SELinux denies it. What's the fix?
> Label the directory with an appropriate log type (e.g. `semanage fcontext -a -t var_log_t '/srv/app/logs(/.*)?'`, then `restorecon -Rv`).

---

## 10. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Facilities, the audit log format, and kernel log internals.

### A1. Syslog facilities and priorities: why messages land in a given file

rsyslog sorts messages by **facility** (the source category) and **priority** (severity):

| Facility | Number | Used by |
| :--- | :--- | :--- |
| `kern` | 0 | Kernel |
| `user` | 1 | User programs (default for `logger`) |
| `mail` | 2 | Mail system |
| `daemon` | 3 | System daemons |
| `auth` / `authpriv` | 4 / 10 | Security/authorization (sshd, sudo, PAM) |
| `syslog` | 5 | rsyslog itself |
| `cron` | 9 | cron |
| `local0`–`local7` | 16–23 | Free for your apps (HAProxy often uses `local2`) |

A typical RHEL rule: `authpriv.* /var/log/secure`. Ubuntu: `auth,authpriv.* /var/log/auth.log`. Test routing with `logger -p local3.warning "test"`. rsyslog configuration is covered in [[System Logging|System Logging (rsyslog & journald)]].

### A2. Reading the audit log

```text
type=AVC msg=audit(1764266463.512:842): avc:  denied  { read } for  pid=2841 comm="nginx"
  name="index.html" dev="dm-0" ino=1234 scontext=system_u:system_r:httpd_t:s0
  tcontext=unconfined_u:object_r:user_home_t:s0 tclass=file permissive=0
```
- `msg=audit(EPOCH:SERIAL)`: the time as a Unix timestamp. `ausearch -i` converts it (and IDs) to readable form
- `comm`, `pid`: who; `{ read }`: what; `scontext` vs. `tcontext`: the process label vs. the file label (here `httpd_t` can't read `user_home_t` → `restorecon`)
- Useful queries: `ausearch -m AVC -ts today -i`, `ausearch -m USER_LOGIN --success no -ts today`, `aureport --summary`, `aureport -au` (authentications), `aureport -x` (executables)
- `sealert -a /var/log/audit/audit.log` (package `setroubleshoot-server`) explains denials in plain words, with suggested fixes

### A3. The kernel ring buffer

- The kernel keeps recent messages in a RAM ring buffer, read by `dmesg` (`-T` human timestamps, `-l err,warn` levels, `-w` follow). It's limited in size, so old messages fall out.
- journald reads the same messages (`/dev/kmsg`) and stores them **per boot**, which is why `journalctl -k -b -1` works after a reboot and `dmesg` doesn't.
- `dmesg` may be restricted to root (`kernel.dmesg_restrict=1`, the Ubuntu default), which is why `dmesg` says "Operation not permitted" without sudo there.

### A4. Per-user and application state logs

- User services log to the user's own journal (`journalctl --user`).
- Desktop apps often log under `~/.local/state/` (XDG state directory) or `~/.cache/`.
- Shell history (`~/.bash_history`) isn't a reliable audit log: users can edit or disable it. For real command auditing, use auditd rules (`-a always,exit -F arch=b64 -S execve`), `pam_tty_audit`, sudo I/O logging, or session recording (see [[Super User]] Advanced).

### A5. Logs during boot problems and rescue

If a system won't boot, its logs are still on disk:
- From **rescue mode** or a live/rescue image: mount the root filesystem (e.g. at `/mnt/sysroot`), then `journalctl -D /mnt/sysroot/var/log/journal -b -1` and `less /mnt/sysroot/var/log/messages`
- Early boot issues (before journald starts) appear on the console. Add `systemd.log_level=debug` or remove `rhgb quiet` from the kernel command line to see them, and `rd.debug` for initramfs issues (see [[12 - Booting Linux]])
- **kdump** saves a kernel crash dump to `/var/crash/` (RHEL: `systemctl status kdump`), for analysis with the `crash` tool

---

## Quick Cheat Sheet

| What | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| System messages | `/var/log/messages` | `/var/log/syslog` |
| Auth / SSH / sudo | `/var/log/secure` | `/var/log/auth.log` |
| Kernel | `messages` · `journalctl -k` | `/var/log/kern.log` · `journalctl -k` |
| Cron | `/var/log/cron` | `syslog` (`CRON`) |
| Mail | `/var/log/maillog` | `/var/log/mail.log` |
| Audit / SELinux | `/var/log/audit/audit.log` · `ausearch -m AVC` | (auditd optional) · AppArmor in `kern.log`/journal |
| Firewall | journal/`messages` (LogDenied) | `/var/log/ufw.log` |
| Packages | `/var/log/dnf.log`, `dnf.rpm.log` | `/var/log/apt/history.log`, `dpkg.log` |
| Installer | `/var/log/anaconda/` | `/var/log/installer/` |
| Cloud first boot | `/var/log/cloud-init-output.log` | same |
| Logins / failures / last | `last` · `sudo lastb` · `lastlog` | same |
| Apache | `/var/log/httpd/` | `/var/log/apache2/` |
| nginx | `/var/log/nginx/` | `/var/log/nginx/` |
| Journal files | `/var/log/journal/` (persistent) or `/run/log/journal/` (volatile) | `/var/log/journal/` |
| Docker / K8s | `/var/lib/docker/containers/*/*-json.log` · `/var/log/pods/` | same |
| sar history | `/var/log/sa/` | `/var/log/sysstat/` |
| Crashes | `/var/crash/` · `coredumpctl` | `/var/crash/` · `coredumpctl` |
| Find any log | `journalctl -u` → app config → `rpm -ql`/`dpkg -L` → `/etc/logrotate.d/` → `/proc/PID/fd` | same |
| Biggest logs | `sudo du -xh --max-depth=2 /var/log \| sort -h \| tail` | same |

---

## Connections
- **Parent:** [[14 - Logs Management]]
- **Sibling Sub-Nodes:** [[Reading & Filtering Logs]], [[Log Rotation|Log Rotation (logrotate)]], [[System Logging|System Logging (rsyslog & journald)]], [[Centralized Logging]]
- **Related Spine Notes:** [[Authentication Logs]], [[Checking Service Logs]], [[12 - Booting Linux]]
