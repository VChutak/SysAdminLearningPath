---
title: "Authentication Logs"
parent: "[[06 - Server Review]]"
status: sub-node
difficulty: medium
aliases:
  - "Authentication Logs (auth.log, secure, journalctl & Login Forensics)"
tags: [devops, linux, authentication-logs, security, ssh, pam, sudo, auditd, journalctl, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Authentication Logs (`auth.log`, `secure`, `journalctl` & Login Forensics)

**Parent:** [[06 - Server Review]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every time someone (or something) proves who they are on a Linux system, it's logged: [[SSH & Tunneling|SSH]] logins, console logins, `sudo` and `su`, cron jobs opening sessions, failed passwords, locked accounts. Most of these go through **PAM** (Pluggable Authentication Modules; see [[Users and Groups]] and [[Managing Permissions]]), and the messages land in the **systemd journal** and, if **rsyslog** is installed, in a text file: **`/var/log/secure`** on RHEL, **`/var/log/auth.log`** on Ubuntu. Separate **binary login databases** (`wtmp`, `btmp`, `lastlog`) record sessions and failures, and on RHEL **auditd** keeps a tamper-resistant security record. Knowing where to look and how to filter is a daily skill: *"why can't I log in?"*, *"who ran this as root?"*, *"is someone brute-forcing us?"*

> [!abstract] What you will be able to do after this note
> - Find authentication events on RHEL and Ubuntu, with or without rsyslog
> - Filter the journal precisely (`-u`, `_COMM=`, `SYSLOG_FACILITY=`, `-g`, `--since`)
> - Investigate SSH logins: who, from where, with which key, and failed attempts
> - Audit `sudo`/`su` use and denied privilege escalations
> - Read `last`, `lastb`, `lastlog`, `who`, and handle **account lockouts** (`faillock`)
> - Use **auditd** reports (`aureport`, `ausearch`) on RHEL
> - Protect, rotate, and centralize auth logs; reduce SSH brute-force noise

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Locate and interpret system log files and journals*; *preserve system journals*; *securely transfer files / configure key-based authentication for SSH*; troubleshooting login and sudo problems (see [[Checking Service Logs]], [[Logs Location]]) |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **3.4** Account hardening; **5.4** Security issues. Topics: Security: PAM, account lockout, log review, `last`/`lastb`, SSH hardening; Troubleshooting: authentication issues |
> | **LPIC-1 (v5.0)** | **108.2** System logging; **110.1** Perform security administration tasks. Topics: rsyslog and the journal; `last`, `w`, `who`, sudo logging |
> | **LFCS** | Users and Groups: Create and manage local user and group accounts; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> On the RHCSA the auth-related tasks are practical: set up SSH key login, fix a user who can't log in or can't sudo, and read the evidence in **`/var/log/secure`** or **`journalctl`**. Make the journal **persistent** if asked (`Storage=persistent` in `journald.conf` or create `/var/log/journal`; see [[Checking Service Logs]]).

---

## 0. Set Up a Practice Area

```bash
# A test user with a password, for failed-login and lockout tests
sudo useradd -m authtest && echo 'authtest:Passw0rd!Lab' | sudo chpasswd
# From another terminal or your host, generate some events:
ssh authtest@VM_IP                        # success
ssh authtest@VM_IP                        # then type a wrong password 3 times
ssh nosuchuser@VM_IP                      # invalid user
sudo -u authtest sudo -l                  # a denied sudo attempt
```
Use a lab VM. **Don't** test brute-force tools or lockouts against servers you don't own.

---

## 1. Where Authentication Logs Live Across Distributions

> [!model] Mental model: every login leaves a trail in more than one place
> Authentication events (SSH, `sudo`, `su`, console logins) are produced by sshd and PAM and collected by **journald** first. rsyslog, if present, copies them into a text file: `/var/log/secure` on RHEL, `/var/log/auth.log` on Ubuntu. `last` and `lastb` read separate login records, and auditd keeps its own tamper-resistant trail. When one source is empty, the event is usually in another.

| Distribution family | Traditional text log file (rsyslog) | Journal query |
| :--- | :--- | :--- |
| **Ubuntu** | **`/var/log/auth.log`** (rotated `.1`, `.2.gz` …) | `sudo journalctl -u ssh` · `sudo journalctl SYSLOG_FACILITY=4 + SYSLOG_FACILITY=10` |
| **RHEL** (RHEL, Rocky, AlmaLinux, Amazon Linux 2) | **`/var/log/secure`** (rotated `secure-YYYYMMDD`) | `sudo journalctl -u sshd` |
| **Journal-only systems** (Debian 12+, Fedora, Arch, Amazon Linux 2023, many container/minimal images) | *Not present*, unless you install rsyslog | `sudo journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10` |
| **RHEL audit trail** | **`/var/log/audit/audit.log`** (auditd, on by default on RHEL) | `sudo aureport -au`, `sudo ausearch -m USER_LOGIN` (Section 5) |

> [!tip] Distro-agnostic auth query: syslog facilities 4 and 10
> Syslog sorts messages into **facilities**: **4 = `auth`**, **10 = `authpriv`**. sshd, sudo, su, login, and PAM log under these, so this works on any systemd distribution, with or without rsyslog:
> ```bash
> sudo journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10 --since "24 hours ago" --no-pager
> ```
> (Repeating the **same** field ORs the values; different fields are ANDed.)

### Who can read them?
| File | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Auth text log | `/var/log/secure` `-rw-------` **root:root** | `/var/log/auth.log` `-rw-r-----` **syslog:adm** |
| Journal | root, members of **`wheel`** and **`systemd-journal`** see all; users see their own | root, members of **`adm`** and **`systemd-journal`** see all |

On Ubuntu, the **first user created at install is in `adm`**, so it can read `auth.log` without sudo. Be deliberate about who's in `adm`, `wheel`, and `systemd-journal`.

### What generates the messages
| Program | Logs… |
| :--- | :--- |
| `sshd` (on newer OpenSSH also `sshd-session`) | Accepted/failed logins, invalid users, disconnects, key fingerprints |
| `sudo` | Every command run (user, TTY, PWD, target user, command), wrong passwords, denials |
| `su` / `runuser` | Switches between users |
| `login`, `gdm`, `systemd-logind` | Console and graphical logins; session start/stop (`New session 42 of user alice`) |
| PAM modules (`pam_unix`, `pam_faillock`, `pam_sss`) | Authentication failures, session open/close, lockouts |
| `sssd` / `winbind` | Domain (FreeIPA, Active Directory) authentication |
| `CRON` / `crond` | `pam_unix(cron:session): session opened for user root` every time a job runs (lots of noise!) |
| `polkitd` | Privilege requests from `systemctl`, `pkexec`, desktop tools |

**Practice:**

- [ ] Run `sudo journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10 --since "1 hour ago"` and compare with the text log

---

## 2. Reading the Logs (Text Files and Journal)

```bash
# Text files
sudo tail -n 50 /var/log/secure               # RHEL
sudo tail -n 50 /var/log/auth.log             # Ubuntu
sudo tail -F /var/log/secure                  # follow live (survives rotation; -F, not -f)
sudo zgrep 'Accepted' /var/log/auth.log*      # include rotated, compressed files (Ubuntu)

# Journal
sudo journalctl -u sshd -f                    # RHEL: follow sshd
sudo journalctl -u ssh -f                     # Ubuntu: the unit is 'ssh', not 'sshd'
sudo journalctl -t sudo --since today         # by syslog identifier
sudo journalctl _COMM=sudo --since today      # by command name
sudo journalctl -u sshd -g 'Failed|Invalid' --since '-1h'   # -g: grep (regex) inside the journal
sudo journalctl _UID=1001 --since yesterday   # everything a specific user's processes logged
sudo journalctl -b -1 SYSLOG_FACILITY=10      # auth events from the previous boot
sudo journalctl -u sshd -o verbose -n 1       # see all fields of a message (to filter on them)
sudo journalctl -u sshd --since '2026-11-27 22:00' --until '2026-11-27 23:30'
```

### Message vocabulary you'll see

| Message (sshd / PAM / sudo) | Meaning |
| :--- | :--- |
| `Accepted publickey for alice from 203.0.113.42 port 54122 ssh2: ED25519 SHA256:xK9p…` | Successful key login (fingerprint of the key used) |
| `Accepted password for alice from …` | Successful password login (consider disabling passwords for SSH) |
| `Failed password for alice from …` | Wrong password, valid user |
| `Failed password for invalid user admin from …` / `Invalid user admin from …` | Username doesn't exist: typical of scanners |
| `Connection closed by authenticating user alice … [preauth]` | Client gave up (e.g. wrong key, no password offered) |
| `Disconnected from …` / `Received disconnect` | Normal end of a session or a scanner leaving |
| `error: maximum authentication attempts exceeded` | Too many tries in one connection (`MaxAuthTries`) |
| `User alice from … not allowed because not listed in AllowUsers` | Blocked by `sshd_config` (see [[SSH & Tunneling\|SSH]]) |
| `pam_unix(sshd:session): session opened for user alice(uid=1001) by (uid=0)` | Session started |
| `pam_faillock(sshd:auth): Consecutive login failures for user alice account temporarily locked` | Lockout (Section 4) |
| `pam_unix(sudo:auth): authentication failure; … user=alice` | Wrong sudo password |
| `alice : TTY=pts/0 ; PWD=/home/alice ; USER=root ; COMMAND=/usr/bin/systemctl restart nginx` | sudo command that ran |
| `alice : user NOT in sudoers ; TTY=pts/0 ; …` / `alice is not in the sudoers file` | Denied sudo (wording varies by version) |
| `pam_sss(sshd:auth): authentication failure` / `Permission denied` from sssd | Domain account problem (wrong password, expired, access rules) |

**Practice:**

- [ ] Generate the events from Section 0; find each one (`Accepted`, `Failed password`, `Invalid user`) in the journal and in the text log
- [ ] Set `LogLevel VERBOSE` in sshd (drop-in in `/etc/ssh/sshd_config.d/`), `sshd -t`, reload, and compare the log detail
- [ ] Run a few `sudo` commands and a denied one (as `authtest`); find them with `journalctl _COMM=sudo`

---

## 3. Investigating SSH Logins, Key Fingerprints & Brute-Force Attacks

### 3.1 Successful logins and which key was used
```bash
sudo grep -E 'Accepted (publickey|password)' /var/log/secure | tail -n 25      # RHEL (auth.log on Ubuntu)
sudo journalctl -u sshd -g 'Accepted' --since '-7d' --no-pager                  # journal variant
```
Match the logged fingerprint to a key in a user's `authorized_keys`:
```bash
sudo ssh-keygen -lf /home/deploy/.ssh/authorized_keys     # one line per key: bits, SHA256:…, comment
# 256 SHA256:xK9p... alice@laptop (ED25519)
```
The **comment** field (often `user@host`) tells you whose key it is, which is a good reason to give every key a meaningful comment and **one key per person** (no shared keys). On RHEL, `sshd -T | grep -i loglevel` shows the current log level; `LogLevel VERBOSE` in `sshd_config` logs key fingerprints for every attempt, which is required by some security baselines.

### 3.2 Failed attempts and the top source addresses
```bash
# Top IPs with failed passwords or invalid users (IPv4 and IPv6: take the word after 'from')
sudo journalctl -u sshd --since '-24h' -o cat \
  | grep -E 'Failed password|Invalid user' \
  | grep -oP 'from \K[0-9a-fA-F:.]+' \
  | sort | uniq -c | sort -nr | head -15

# Most-tried usernames (shows what scanners guess: root, admin, test, oracle, ubuntu…)
sudo journalctl -u sshd --since '-24h' -o cat \
  | grep -oP 'Invalid user \K\S+' | sort | uniq -c | sort -nr | head
```
(On Ubuntu use `-u ssh`. On the text files, replace `journalctl … -o cat` with `sudo cat /var/log/auth.log`.)

> [!note] Internet-facing SSH is scanned constantly
> Thousands of failed attempts per day from random addresses are **normal background noise** for a server with port 22 open to the internet. What matters: are attempts **succeeding**? Are passwords even allowed? Is root login allowed? A sudden `Accepted` from an unknown IP is the real alarm. Section 6 covers reducing the noise.

### 3.3 Is someone logged in right now?
```bash
w                                   # users, source IPs, idle time, current command
who -u                              # sessions with PIDs
loginctl list-sessions              # systemd sessions (SSH, console, graphical)
loginctl session-status 42          # details of one session
sudo ss -tnp state established '( sport = :22 )'   # active SSH TCP connections and their sshd PIDs
sudo loginctl terminate-session 42  # kick a session (or: sudo pkill -KILL -u alice)
```

---

> [!lab] Lab `auth-bruteforce`: Read a brute-force attack in the auth log
> Setup writes a burst of SSH log lines to the journal (`journalctl -t sshd`). Write `/root/answers/attack.txt` with three lines: `ip=` the address with the most failed logins, `failures=` how many it had, and `user=` the account that address then got into. That last one is the line that matters at work.
>
> ```bash
> lab setup auth-bruteforce
> lab shell
> lab check auth-bruteforce
> ```
>
> - [ ] Lab `auth-bruteforce` passed

The reader below explains auth log lines one at a time and counts failures per source address. Try the samples, then paste lines from your own lab VM (`sudo journalctl -u ssh -o short-iso --since today` on Ubuntu, `-u sshd` on RHEL, or `sudo tail -n 50 /var/log/auth.log`); nothing leaves the page.

```explore authlog
```

**Practice:**

- [ ] Log in with a key, then match the logged `SHA256:` fingerprint with `ssh-keygen -lf ~/.ssh/authorized_keys`
- [ ] Run the top-IP and top-username one-liners against your lab logs
- [ ] Find your active session with `w`, `loginctl list-sessions`, and `ss -tnp`; terminate a test session
- [ ] Install fail2ban with an `sshd` jail on a lab VM; trigger a ban from another VM; check `fail2ban-client status sshd`; unban

## 4. Auditing `sudo` Escalations & Account Lockouts (`faillock`)

### 4.1 sudo and su
```bash
sudo journalctl _COMM=sudo --since today --no-pager                     # every sudo command today
sudo grep -iE 'NOT in sudoers|not in the sudoers|incorrect password' /var/log/secure /var/log/auth.log 2>/dev/null
sudo journalctl _COMM=su --since '-7d'                                  # su usage
sudo journalctl -t sudo -g 'COMMAND=.*(passwd|visudo|useradd|bash|-i)' --since '-7d'   # interesting commands
```
- `sudo -i` or `sudo bash` hides everything typed **after** it from the sudo log (only `COMMAND=/bin/bash` is logged). Policies often forbid interactive root shells for that reason, or use **sudo I/O logging** (`Defaults log_output` → `sudoreplay`) or session recording (`tlog` on RHEL) for full audit trails (see [[Super User]]).
- Ubuntu 25.10 and later use **`sudo-rs`** (a Rust rewrite) by default; its messages are similar but not always word-for-word identical to classic sudo, so search case-insensitively for key phrases.

### 4.2 Binary login records: `last`, `lastb`, `lastlog`

| File | Contents | Read with |
| :--- | :--- | :--- |
| `/var/run/utmp` | Who is logged in **now** | `who`, `w` |
| `/var/log/wtmp` | History of logins, logouts, reboots | `last` |
| `/var/log/btmp` | **Failed** logins (root-only) | `sudo lastb` |
| `/var/log/lastlog` | Last login per user | `lastlog` (newer systems: `lastlog2`) |

```bash
last -ai -n 20                 # recent logins; -i: IP addresses; -a: host in last column
last alice                     # one user's history
last -x reboot shutdown | head # reboots and shutdowns (see [[Uptime and Load]])
sudo lastb -ai -n 20           # failed logins (console/SSH password failures)
lastlog -b 90                  # users who haven't logged in for 90+ days (account review!)
lastlog -u alice
```
- These files are **binary**: never edit them with a text editor; `logrotate` rotates `wtmp` and `btmp` (monthly by default, see `/etc/logrotate.d/`). On an internet-facing server with password auth, `btmp` can grow very large; disabling SSH passwords fixes the cause.
- Newer distributions are moving to **`wtmpdb`** and **`lastlog2`** (SQLite databases, Y2038-safe). `last` and `lastlog2` keep working; the file paths change (`/var/lib/wtmpdb/`, `/var/lib/lastlog/`).
- An attacker with root can edit these files, so they're **evidence, not proof**. Central logging (Section 6) and auditd are harder to tamper with.

### 4.3 Account lockouts with `pam_faillock`
`pam_faillock` counts failed authentications and locks the account temporarily after too many. It replaced the old `pam_tally2` (deprecated in RHEL 8, removed in RHEL 9 and in current Linux-PAM).

> [!important] faillock is not enabled by default
> Neither RHEL nor Ubuntu locks accounts after failed logins out of the box. Many organizations enable it to meet security baselines (CIS, DISA STIG), and then you'll handle lockout tickets.

```bash
# Check / reset
sudo faillock                       # all users with recorded failures
sudo faillock --user alice          # failures for alice (time, source, valid)
sudo faillock --user alice --reset  # unlock

# RHEL: enable it the supported way (authselect manages the PAM files)
sudo authselect current
sudo authselect enable-feature with-faillock
# settings: /etc/security/faillock.conf
#   deny = 5            (failures before lock)
#   unlock_time = 900   (seconds; 0 = only an admin can unlock)
#   fail_interval = 900
#   even_deny_root      (also lock root; usually NOT set, or root can be locked out remotely)
```
- **Ubuntu:** enabling faillock means editing `/etc/pam.d/common-auth` and `common-account` carefully (with `pam_faillock.so preauth` / `authfail` / `authsucc` lines) and settings in `/etc/security/faillock.conf`. **Keep a root shell open while testing PAM changes**: a mistake can lock everyone out.
- Failure records live in `/var/run/faillock/` (tmpfs: cleared at reboot unless `dir=` points elsewhere).
- Other reasons a user "can't log in" that aren't faillock: an expired password or account (`sudo chage -l alice`), a locked password (`passwd -S alice` shows `L`/`LK`), shell `/sbin/nologin`, `AllowUsers`/`AllowGroups`/`DenyUsers` in sshd, wrong permissions on `~/.ssh` (sshd logs `Authentication refused: bad ownership or modes`), SELinux labels on `~/.ssh` after a manual copy (`restorecon -Rv ~/.ssh`), and `pam_access`/sssd access rules (see [[Users and Groups]], [[SSH & Tunneling|SSH]]).

---

> [!lab] Lab `auth-sudo-audit`: Who did what with sudo?
> Several admins used sudo today (`journalctl -t sudo`). Write `/root/answers/sudo.txt` with `shadow=` the user who read `/etc/shadow` through sudo, and `badpass=` the user who got 3 incorrect password attempts.
>
> ```bash
> lab setup auth-sudo-audit
> lab shell
> lab check auth-sudo-audit
> ```
>
> - [ ] Lab `auth-sudo-audit` passed

**Practice:**

- [ ] Break `~/.ssh` permissions (`chmod 777 ~/.ssh`), try a key login, find `bad ownership or modes` in the log, and fix it
- [ ] `last -ai -n 10`, `sudo lastb -ai -n 10`, `lastlog -b 30`
- [ ] RHEL: `authselect enable-feature with-faillock`, set `deny = 3` in `/etc/security/faillock.conf`, fail three times as `authtest`, see the lock in `faillock --user authtest` and in the log, then reset it (keep a root session open!)
- [ ] Lock the account in other ways (`passwd -l`, `chage -E 0`, `usermod -s /sbin/nologin`) and find how each shows up in the logs; undo them

## 5. auditd: The Security Audit Trail (RHEL)

RHEL installs and enables **`auditd`** by default. It records security events (logins, authentication, privilege changes, SELinux denials, file watches) in **`/var/log/audit/audit.log`**, independently of the journal.
```bash
sudo aureport -au                        # authentication attempts summary (success/failure, user, host)
sudo aureport -l --failed                # failed logins
sudo aureport -x --summary               # executables involved in events
sudo ausearch -m USER_LOGIN -ts today -i # login events today (-i: names instead of numbers)
sudo ausearch -m USER_AUTH,USER_ACCT --success no -ts recent -i
sudo ausearch -ua alice -ts yesterday -i # everything by alice (by her login UID, even after sudo!)
sudo ausearch -m AVC -ts recent          # SELinux denials (also: login problems caused by SELinux)
```
- auditd tracks the **login UID** (`auid`): after `sudo -i`, commands are still attributed to **alice**, not only to root. That's why auditors like it.
- Custom rules (watch a file, log every `sudo` or `passwd` execution): `sudo auditctl -w /etc/sudoers -p wa -k sudoers` (temporary), or a file in `/etc/audit/rules.d/*.rules` then `sudo augenrules --load` (persistent). Search with `ausearch -k sudoers`.
- **Ubuntu:** not installed by default (`sudo apt install auditd`); same commands afterwards.
- Restart auditd with `sudo service auditd restart`, **not** `systemctl restart auditd` (the unit refuses manual restarts by design, so the audit trail can't be stopped casually).

**Practice:**

- [ ] On both distros: check whether rsyslog is installed (`systemctl status rsyslog`), find the auth text log, and check its owner and mode (`ls -l`)
- [ ] Check whether the journal is persistent (`ls /var/log/journal`); if not, make it persistent and verify with `journalctl --list-boots` after a reboot
- [ ] Run `sudo -i`, type commands, and see that only the shell start is logged
- [ ] `aureport -au`, `aureport -l --failed`, `ausearch -m USER_LOGIN -ts today -i`
- [ ] `sudo -i` as a normal user, run a command, and find it attributed to your login UID with `ausearch -ua YOURUSER -i`
- [ ] Add a persistent watch on `/etc/sudoers` (`/etc/audit/rules.d/`), `augenrules --load`, edit with `visudo`, find it with `ausearch -k`

---

## 6. Protecting, Rotating, and Centralizing Auth Logs

- **Permissions:** keep `/var/log/secure` (`0600 root:root`) and `/var/log/auth.log` (`0640 syslog:adm`) as the distribution sets them. They contain usernames, IPs, and sometimes **passwords** (users type their password into the username prompt → `Invalid user <password>`).
- **Rotation:** `logrotate` (`/etc/logrotate.d/rsyslog` on RHEL, `/etc/logrotate.d/rsyslog` on Ubuntu) rotates them weekly with 4 copies by default; the journal is limited by `SystemMaxUse=` in `journald.conf` (see [[Logs Location]]). Compliance often requires keeping auth logs for 90 days to 1 year: that's done centrally, not on the server.
- **Central logging:** ship to a log server or SIEM (rsyslog forwarding `authpriv.* @@logserver:514` over TLS, Filebeat/Elastic Agent → [[Elastic Stack]], Grafana Alloy → [[Loki]] (Promtail is end of life), Splunk, Wazuh). An attacker who gains root can delete local logs; logs already shipped elsewhere survive. Scrub or restrict fields that may contain passwords.
- **Reduce brute-force noise and risk:**
  - Key-only SSH (`PasswordAuthentication no`, `PermitRootLogin no` or `prohibit-password`), `AllowGroups`, MFA where needed (see [[SSH & Tunneling|SSH]]).
  - Don't expose SSH to the whole internet: VPN, bastion host, cloud security groups limited to office IPs, or identity-aware proxies (AWS SSM Session Manager, Teleport, Tailscale SSH).
  - **fail2ban** (EPEL on RHEL; apt on Ubuntu) or **sshguard**: they read the auth logs/journal and block IPs with firewall rules after repeated failures.
  - **OpenSSH 9.8 and later penalise bad clients by themselves** (`PerSourcePenalties`, on by default): an address that keeps failing to log in, or connects without authenticating, is refused for a while. You see it in the log as `drop connection #0 from [203.0.113.5]:51234 on [10.0.0.10]:22 penalty: failed authentication`. RHEL 10, Fedora and Ubuntu 25.04+ have it; Ubuntu 24.04 (OpenSSH 9.6) does not. Check with `sudo sshd -T | grep -i penalt`. Behind a large NAT, many users share one address and can block each other: exempt it with `PerSourcePenaltyExemptList`.
  - Changing the SSH port reduces noise, but isn't security (and on RHEL needs `semanage port -a -t ssh_port_t -p tcp 2222` plus a firewall rule).

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Auth text log | **`/var/log/secure`** (0600 root:root) | **`/var/log/auth.log`** (0640 syslog:adm) |
| rsyslog installed | Yes (default) | Yes on Server/Desktop (Debian 12+: no) |
| SSH unit name | `sshd` | `ssh` (socket-activated `ssh.socket` on 22.10+) |
| Journal readers | `wheel`, `systemd-journal` | `adm`, `systemd-journal` |
| auditd | **Installed and enabled** | `apt install auditd` |
| Lockout | `pam_faillock` via **`authselect enable-feature with-faillock`** | `pam_faillock` by editing `/etc/pam.d/common-*` |
| PAM config management | **`authselect`** (don't edit generated files by hand) | `pam-auth-update` + `/etc/pam.d/common-*` |
| sudo implementation | classic `sudo` | `sudo-rs` on 25.10+ (classic `sudo` still installable) |
| Session recording | `tlog` + Cockpit session recording | Third-party / sudo I/O logging |
| fail2ban | EPEL | Main repos |
| Domain logins | `sssd` (FreeIPA/AD via `realm join`) | `sssd` (`realm join`) |

**Practice:**

- [ ] Check which groups can read the journal (`getent group wheel adm systemd-journal`)

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **No `auth.log` or `secure` on the box.** Journal-only distributions (Debian 12+, Fedora, many container and minimal cloud images) don't install rsyslog. Use `journalctl` (facilities 4/10 or `-u sshd`/`-u ssh`). And if the journal isn't **persistent**, everything from before the last reboot is gone (`ls /var/log/journal`; see [[Checking Service Logs]]).
2. **"I'm locked out" tickets.** Check in order: faillock (`faillock --user`), password/account expiry (`chage -l`), locked password (`passwd -S`), sshd's own reason in the log (`not allowed because…`, `bad ownership or modes`), sssd/AD account status. Then fix the cause, not just the symptom.
3. **Old runbooks with `pam_tally2`.** It's gone on current systems: use `faillock`.
4. **Cron session noise.** On busy servers, `pam_unix(cron:session)` lines bury real events. Filter them out (`grep -v 'cron:session'`) when reading, rather than disabling logging.
5. **Passwords in logs.** Users typing their password as the username leave it in `auth.log`/`secure` and the journal. Restrict access; consider it when shipping logs.
6. **Shared accounts hide who did what.** With a shared `admin` user, the logs only say `admin`. Use personal accounts + sudo (plus auditd's `auid`) so every action has a name.
7. **Time zones and clock drift** make correlating logs across servers painful. Keep NTP (`chronyd`) running everywhere and compare in UTC (`journalctl --utc`).
8. **Security reviews** ask: who has logged in in the last 90 days (`last`, `lastlog -b 90` for stale accounts), who used sudo, were there failed root logins? Central logging makes this a query instead of a hunt across 200 servers.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `pam_tally2 --reset` | `faillock --user X --reset` | `pam_tally2` was removed |
| Hand-editing `/etc/pam.d/system-auth` on RHEL | `authselect` profiles and features | Manual edits are overwritten and error-prone |
| `grep` through `auth.log` only | `journalctl` with fields (`-u`, `_COMM`, `SYSLOG_FACILITY`, `-g`) | Works with or without rsyslog; precise filters |
| IPv4-only regexes for attackers | Parse the field after `from` | IPv6 attackers are missed otherwise |
| Logs only on the server | Central logging / SIEM with retention and alerts | Survives tampering; one place to search |
| Password SSH open to the internet + "watch the logs" | Key-only SSH, restricted access, fail2ban/sshguard, MFA | Prevent rather than detect |
| `sudo su -` for everything | Specific sudo rules; sudo I/O logging or session recording | Accountability |
| `lastlog` | `lastlog2` / `wtmpdb` on newer systems | Y2038-safe databases |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Looking for `/var/log/auth.log` on RHEL** (it's `/var/log/secure`), or the other way round.
> 2. **Using `-u sshd` on Ubuntu** (the unit is `ssh`), then concluding there are no logs.
> 3. **Assuming no log file means no logging:** check the journal.
> 4. **Panicking over failed attempts** while ignoring successful logins, which are what matter.
> 5. **Expecting `faillock` to show lockouts** when it was never enabled.
> 6. **Editing PAM files without a second root session open**, and locking everyone out.
> 7. **Opening `wtmp`/`btmp` in an editor** (binary) instead of `last`/`lastb`.
> 8. **Making auth logs world-readable** "for convenience".
> 9. **Missing IPv6 addresses** in brute-force counts.
> 10. **Forgetting rotated logs** (`secure-2026…`, `auth.log.2.gz`): use `zgrep` or the journal's `--since`.
> 11. **Restarting auditd with `systemctl`**, which refuses: use `service auditd restart`.
> 12. **Trusting local logs alone after a compromise.** Root can alter them; check central logs.

---

## 11. Self-Check Questions

> [!question]- 1. Where are authentication logs on RHEL and on Ubuntu?
> RHEL: `/var/log/secure`. Ubuntu: `/var/log/auth.log`. Both also in the journal, and RHEL's audit trail in `/var/log/audit/audit.log`.

> [!question]- 2. How do you see auth events on a system without rsyslog?
> `journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10` (auth and authpriv), or by unit/command (`-u sshd`, `-u ssh`, `_COMM=sudo`).

> [!question]- 3. What's the SSH unit name on RHEL vs. Ubuntu?
> `sshd` on RHEL, `ssh` on Ubuntu.

> [!question]- 4. How do you find which key was used for a login?
> The `Accepted publickey` line shows the key's SHA256 fingerprint; compare it with `ssh-keygen -lf ~/.ssh/authorized_keys`.

> [!question]- 5. What's the difference between `last` and `lastb`?
> `last` reads `wtmp` (successful logins, logouts, reboots); `lastb` reads `btmp` (failed logins; root only).

> [!question]- 6. How do you unlock a user locked by `pam_faillock`?
> `sudo faillock --user NAME --reset`.

> [!question]- 7. Is account lockout enabled by default on RHEL? How do you enable it?
> No. `authselect enable-feature with-faillock`, with settings in `/etc/security/faillock.conf`.

> [!question]- 8. A user can't log in by SSH. Name five things to check.
> Faillock, password/account expiry (`chage -l`), locked password (`passwd -S`), the user's shell, sshd restrictions (`AllowUsers`/`AllowGroups`), `~/.ssh` permissions and SELinux labels, sssd/AD status, and the reason sshd logged.

> [!question]- 9. Why is `sudo -i` a problem for auditing, and what helps?
> Only the shell start is logged, not the commands typed in it. Specific sudo rules, sudo I/O logging, session recording (`tlog`), and auditd (which keeps the login UID) help.

> [!question]- 10. Which auditd commands show authentication attempts?
> `aureport -au`, `aureport -l --failed`, and `ausearch -m USER_LOGIN,USER_AUTH -i`.

> [!question]- 11. Why do auth logs need restricted permissions?
> They contain usernames, IP addresses, and sometimes passwords typed into the username prompt.

> [!question]- 12. Why ship auth logs to a central server?
> Longer retention, one place to search across servers, alerting, and an attacker with root can't erase logs already shipped.

> [!question]- 13. Thousands of failed SSH logins per day from random IPs: what do you do?
> It's normal internet noise. Make sure passwords and root login are disabled, check for unexpected successful logins, restrict SSH exposure, and optionally use fail2ban/sshguard.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> PAM internals, structured log forwarding, detection rules, and forensics.

### A1. Following an authentication through PAM
`/etc/pam.d/sshd` (and `sudo`, `login`, `su`) include stacks in four phases: **auth** (prove identity), **account** (is the account allowed now: expiry, `pam_access`, time rules), **password** (changing it), **session** (set up/tear down: limits, home dirs, logging). Each line has a control (`required`, `requisite`, `sufficient`, `[success=1 default=ignore]`). Adding `debug` to a module's line logs its decisions to authpriv. On RHEL the files are generated from `/etc/authselect/`; create a custom profile (`authselect create-profile`) rather than editing them (see [[Managing Permissions]]).

### A2. Structured journal fields for automation
```bash
sudo journalctl -u sshd -o json --since '-1h' | jq -r 'select(.MESSAGE|test("Accepted")) | [.__REALTIME_TIMESTAMP, .MESSAGE] | @tsv'
sudo journalctl -F _COMM                   # list all values of a field (what programs logged?)
sudo journalctl _SYSTEMD_UNIT=sshd.service _PID=1234
```
JSON output is what log shippers consume; field names like `_COMM`, `_UID`, `_HOSTNAME`, `SYSLOG_IDENTIFIER` become searchable in Elastic/Loki.

### A3. Forwarding auth logs (rsyslog)
```text
# /etc/rsyslog.d/50-forward-auth.conf
authpriv.*;auth.*  action(type="omfwd" target="logs.corp.example" port="6514" protocol="tcp"
                          StreamDriver="gtls" StreamDriverMode="1" StreamDriverAuthMode="x509/name")
```
`sudo rsyslogd -N1` checks the syntax; `systemctl restart rsyslog`. On journal-only systems, use `systemd-journal-upload`/`systemd-journal-remote` or an agent (Alloy, Filebeat, Fluent Bit, Vector).

### A4. Detection ideas (SIEM rules)
- A successful login from a country/IP range never seen for that user.
- Many `Failed password` for one valid user followed by `Accepted` (password guessed).
- `Accepted password` for any user when policy says keys only.
- `sudo` by a user who never used it before; `COMMAND=` containing `useradd`, `visudo`, `chattr`, `history -c`, `curl … | bash`.
- New keys added to `authorized_keys` (auditd watch: `-w /root/.ssh -p wa -k sshkeys`), changes to `/etc/passwd`, `/etc/shadow`, `/etc/sudoers*`.
- Logs from a host suddenly stop (agent stopped or logs wiped).

### A5. SSH certificates and central identity
At scale, teams replace per-server `authorized_keys` with **SSH certificates** signed by a CA (`TrustedUserCAKeys` in sshd, short-lived certs from Vault/Teleport/smallstep), or **FreeIPA/AD** via sssd (keys stored centrally, HBAC rules). Logs then show the certificate's key ID and serial (`Accepted publickey … ID alice@corp (serial 42) CA …`), which identifies the person even on shared hosts.

### A6. Basic login forensics checklist
1. Preserve evidence first: copy `/var/log/secure*`/`auth.log*`, `wtmp`, `btmp`, `lastlog`, `/var/log/audit/`, and `journalctl -o export > journal.export` to another system.
2. Compare local logs with central logs (gaps = tampering).
3. Timeline: `last -Fai`, `journalctl --utc SYSLOG_FACILITY=10`, `ausearch -i -ts …`.
4. Look for persistence: new users (`/etc/passwd` changes), new keys (`find / -name authorized_keys -newer /etc/hostname`), sudoers drop-ins, cron jobs, systemd units, `~/.bashrc` changes.
5. Check binary integrity: `rpm -Va` (RHEL) / `debsums -c` (Ubuntu) for modified system files (`sshd`, `sudo`, PAM modules).
6. When in doubt, isolate and rebuild from known-good images rather than "cleaning" a compromised host.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Auth log files | RHEL `sudo tail -F /var/log/secure` · Ubuntu `sudo tail -F /var/log/auth.log` |
| Any distro (journal) | `sudo journalctl SYSLOG_FACILITY=4 SYSLOG_FACILITY=10 --since "-24h"` |
| SSH logs | RHEL `journalctl -u sshd` · Ubuntu `journalctl -u ssh` · add `-f`, `-g 'Failed\|Accepted'` |
| Successful logins | `sudo grep 'Accepted' /var/log/secure` · `last -ai -n 20` |
| Key used | log `SHA256:…` vs. `ssh-keygen -lf ~/.ssh/authorized_keys` |
| Failed logins | `sudo lastb -ai -n 20` · `journalctl -u sshd -g 'Failed password\|Invalid user'` |
| Top attacker IPs | `… \| grep -oP 'from \K[0-9a-fA-F:.]+' \| sort \| uniq -c \| sort -nr \| head` |
| Logged in now | `w` · `who -u` · `loginctl list-sessions` · `ss -tnp '( sport = :22 )'` |
| Kick a session | `sudo loginctl terminate-session ID` |
| sudo history | `sudo journalctl _COMM=sudo --since today` |
| Denied sudo | `sudo grep -i 'not in.*sudoers' /var/log/secure /var/log/auth.log` |
| Last login per user | `lastlog` · `lastlog -b 90` (stale accounts) |
| Lockouts | `sudo faillock --user U` · `--reset` · RHEL enable: `authselect enable-feature with-faillock` |
| Other account blocks | `sudo chage -l U` · `sudo passwd -S U` · `getent passwd U` (shell) |
| auditd | `sudo aureport -au` · `aureport -l --failed` · `ausearch -m USER_LOGIN -ts today -i` · `ausearch -ua U -i` |
| Audit watch | `/etc/audit/rules.d/x.rules`: `-w /etc/sudoers -p wa -k sudoers` → `sudo augenrules --load` |
| Restart auditd | `sudo service auditd restart` |

---

## Connections
- **Parent:** [[06 - Server Review]]
- **Sibling Sub-Nodes:** [[Uptime and Load]], [[Services Running]], [[Available Memory / Disk]]
- **Related Spine Notes:** [[08 - User Management]], [[Super User]], [[SSH & Tunneling|SSH]], [[14 - Logs Management]]
