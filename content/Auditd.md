---
title: "Auditd"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Auditing with auditd"
tags: [devops, linux, security, auditd, auditing, compliance, rhcsa, forensics]
category: Linux Roadmap
verified: 2026-12-14
---

# Auditing with auditd

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node
> [[Sudoers & PAM]] covered *authentication* — who's allowed to log in, and as whom. [[fail2ban & Brute-Force Defence]] covered defending against *external* attack attempts. `auditd` is different from both: it's not about preventing or authenticating anything — it's about creating an **unalterable, detailed record of what actually happened** on a system, at the kernel level, regardless of which user or process did it. This is the tool reached for *after* something has already happened and needs to be understood, proven, or investigated — and it's a genuinely high-yield RHCSA topic specifically.

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective on RHEL 9 or 10. Useful background for "Manage security" and for reading `/var/log/audit/audit.log` when troubleshooting SELinux denials (`ausearch -m AVC`) |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **3.6** Compliance and audit. Topics: audit logging concepts, `auditctl`, `ausearch`, `aureport` |
> | **LPIC-1 (v5.0)** | Not tested: audit rules are not in the 101/102 objectives |
> | **LFCS** | Not listed |

---

## 1. What Problem auditd Solves That Logging Alone Doesn't

> [!model] Mental model: a kernel flight recorder you program with rules
> Normal logs record what programs choose to say. The kernel's audit subsystem records **what actually happened** (a file opened, a syscall made, a user changed) according to rules you load, and `auditd` writes each event to `/var/log/audit/audit.log` with who did it, even through `sudo` (the login UID). `ausearch` and `aureport` turn those raw records into answers.

```flow
dir: right
title: From an action to an audit report
rule | auditctl -w /etc/shadow -p wa -k shadow
->
kernel audit | records the event
->
auditd | writes audit.log
->
ausearch -k shadow | who, when, which program
```

[[System Logging|System Logging (rsyslog, journald)]] already covers application and system-level logging — but that logging only records what the *application itself* chose to log. A process reading a sensitive file, a user running a specific binary, or a file's permissions being changed doesn't automatically produce a log line anywhere unless something was specifically written to log it. `auditd` closes this gap by hooking directly into the **Linux kernel's own audit subsystem**, which can observe and record system calls themselves — file access, process execution, permission changes — regardless of whether the application involved does any logging of its own at all.

This distinction matters in a very concrete way: a compliance requirement ("prove nobody read this file without authorization") or a forensic investigation ("what did this compromised account actually do") often can't be answered by application logs alone, because the activity in question may have left no application-level trace whatsoever. Kernel-level auditing is what makes these questions answerable.

---

## 2. The Three Components

| Component | Role |
| :--- | :--- |
| **Kernel audit subsystem** | Built into the kernel itself; generates audit events when a watched system call or file occurs |
| **`auditd`** | The userspace daemon that receives those events from the kernel and writes them to disk (`/var/log/audit/audit.log`) |
| **`auditctl` / rules files** | How an administrator tells the kernel *what* to actually watch — auditd generates nothing on its own without rules telling it what matters |

```bash
systemctl status auditd
ausearch -m USER_LOGIN -ts today       # search today's audit log for login events
aureport --summary                     # a high-level summary report of recent audit activity
```

> [!note] Why this runs as its own service, separate from syslog
> Audit data is treated as a distinct category from ordinary system logging specifically because its integrity matters more — in many compliance regimes, audit logs need to be tamper-evident and retained separately, which is why `auditd` writes its own dedicated log file and format rather than simply feeding into the same `rsyslog`/`journald` pipeline everything else uses, even though all three ultimately coexist on the same system.

---

## 3. Writing Rules with `auditctl`

Two broad categories of rule exist: **file watches** (watch a specific file/directory for access) and **syscall rules** (watch a specific system call, optionally filtered by arguments).

```bash
# File watch: alert on any write or attribute change to /etc/passwd
auditctl -w /etc/passwd -p wa -k passwd_changes

# Syscall rule: log every execve (process execution) by any user whose UID >= 1000
auditctl -a always,exit -F arch=b64 -S execve -F auid>=1000 -k user_exec
```
- `-w <path>`: watch this specific file or directory.
- `-p <perms>`: which access types trigger a record — `r` (read), `w` (write), `x` (execute), `a` (attribute change, e.g. permissions/ownership).
- `-k <key>`: a searchable label attached to matching events — critical in practice, since a busy system can generate enormous volumes of raw audit records, and `-k` is what makes `ausearch -k passwd_changes` instantly pull out just the relevant subset later, rather than grep-ing raw log text by hand.
- `-S <syscall>`: watch a specific system call directly, rather than a path — needed for events that aren't naturally tied to one file (process execution, for instance).

> [!warning] `auditctl` rules added directly are NOT persistent across reboot
> Rules added with `auditctl` live only in the running kernel's memory — a reboot wipes them clean. Persistent rules belong in `/etc/audit/rules.d/*.rules`, loaded automatically by `auditd` at boot (and applied immediately with `augenrules --load`). This exact "live change vs. persistent config file" distinction shows up repeatedly across this roadmap — `ip addr`/`ip route` vs. Netplan/`nmcli` connection profiles, `sysctl` at the command line vs. `/etc/sysctl.d/` — and auditd rules are simply another instance of the same recurring pattern.

```bash
# /etc/audit/rules.d/passwd.rules  — persists across reboot
-w /etc/passwd -p wa -k passwd_changes
-w /etc/shadow -p wa -k shadow_changes
-w /etc/sudoers -p wa -k sudoers_changes
```

**Practice:**

- [ ] Confirm `auditd` is running and add a file watch rule on `/etc/passwd` with `auditctl -w`

---

## 4. Reading Audit Records

A raw audit event looks dense at first, but breaks down predictably:

```
type=SYSCALL msg=audit(1670419200.123:456): arch=c000003e syscall=59 success=yes exit=0 \
  a0=... a1=... items=2 ppid=1234 pid=5678 auid=1000 uid=0 gid=0 euid=0 suid=0 fsuid=0 \
  egid=0 sgid=0 fsgid=0 tty=pts0 ses=3 comm="passwd" exe="/usr/bin/passwd" key="passwd_changes"
```
| Field | Meaning |
| :--- | :--- |
| `type` | The category of this record (`SYSCALL`, `USER_LOGIN`, `CONFIG_CHANGE`, and many others) |
| `msg=audit(...)` | A timestamp plus a unique event ID — multiple lines sharing this same ID are all part of one logical event |
| `auid` | **Audit UID** — the *original* login user, even after `su`/`sudo` to another user; this is the single most important field for accountability, since `uid`/`euid` can change after a privilege switch but `auid` stays fixed to who actually logged in originally |
| `success` | Whether the syscall actually succeeded |
| `key` | The searchable label from the matching rule (Section 3) |
| `exe` / `comm` | The actual executable path and process name involved |

> [!tip] `auid` is why auditd remains useful even when someone uses `sudo`
> This is precisely the accountability payoff mentioned in [[Sudoers & PAM]] — sudo's own logs already record who ran what, but `auid` provides an independent, kernel-level confirmation of the same chain, tracking the real original login identity through privilege escalation. An attacker who successfully gains root still can't erase the fact that `auid` shows which original account that privilege escalation traces back to.

**Practice:**

- [ ] Deliberately `sudo` to another user and perform an action, then confirm `auid` in the resulting audit record still shows your original login identity, not the user you switched to

---

## 5. `ausearch` and `aureport` — Actually Using the Data Day to Day

Nobody reads raw `audit.log` lines directly as a first step in practice — `ausearch` and `aureport` exist specifically because the raw format, while complete, is unpleasant to parse by eye at any real volume.

```bash
ausearch -k passwd_changes              # every event matching this rule's key
ausearch -ui 1000                       # every event for a specific user ID
ausearch -ts recent                     # events from the recent past
ausearch -m USER_LOGIN --success yes    # successful login events specifically (-sv yes)

aureport -au --summary                  # summary of authentication events
aureport -f                             # summary of file-access events
aureport --failed                       # summary of just the failed events across categories
```
`aureport` in particular is the tool reached for when the actual question is "give me the high-level shape of what's been happening" rather than "show me every single matching raw record" — a far more practical starting point on a system that's been running (and generating audit data) for weeks.

---

> [!lab] Lab `audit-read`: Who changed it? Read an audit log
> `/root/audit.log` is a server's raw audit log. With `ausearch -if`, write in `/root/answers/audit.txt` who (the login name) changed `/etc/sudoers`, the command they used, and how many events carry the key `identity`. Then write `/etc/audit/rules.d/50-lab.rules` with watch rules for `/etc/sudoers` (key `sudoers`) and `/etc/passwd` (key `identity`). Containers share the host's audit system, so the lab does not load them.
>
> ```bash
> lab setup audit-read
> lab shell
> lab check audit-read
> ```
>
> - [ ] Lab `audit-read` passed

**Practice:**

- [ ] Trigger a matching event (edit the watched file) and find it with `ausearch -k <your key>`
- [ ] Run `aureport --summary` and `aureport --failed` on a system that's been running a while, and interpret the output

## 6. Where This Fits RHCSA / Linux+ / Compliance Work

> [!warning] Scope check for certification prep
> `auditd` is **not** an RHCSA objective on RHEL 9 or RHEL 10; no exam task asks for audit rules. It sits in Linux+ (XK0-006) Domain 3 (Security) at the recognition level, and it is a core topic for security-focused exams and real compliance work (STIG, PCI-DSS). This is one of the more concretely testable topics in this entire roadmap, since it's almost entirely command-based rather than conceptual.

Beyond certification, `auditd` is frequently a hard **compliance requirement** in regulated environments (PCI-DSS, HIPAA, government/defense standards like STIG) — these standards often mandate specific auditable events by name (all authentication attempts, all use of privileged commands, all changes to specific security-relevant files), and `auditd` is the standard Linux mechanism for satisfying that requirement, not an optional nice-to-have hardening extra in those contexts.

---

## 7. What You Will Actually Encounter at Work

- **"Who changed this file, and when?"** — the single most common real reason `auditd` gets consulted after the fact, assuming a file watch (Section 3) was already in place *before* the change happened; this is also the most common reason it's worth proactively watching a handful of genuinely sensitive files (`/etc/passwd`, `/etc/shadow`, `/etc/sudoers`, SSH host keys) from day one, rather than only after an incident makes the gap obvious.
- **Audit log disk space filling up.** `auditd`'s own config (`/etc/audit/auditd.conf`) controls log rotation and maximum size behavior (`max_log_file`, `max_log_file_action`) — a verbose syscall rule applied too broadly (watching every `execve` system-wide, for instance) can generate enormous log volume surprisingly quickly on a busy system, a common real tuning problem once auditing is first turned on broadly.
- **Being handed a STIG/CIS hardening checklist that includes a specific list of required audit rules.** These standardized rule sets are commonly distributed as ready-made `.rules` files to drop into `/etc/audit/rules.d/` rather than written from scratch — recognizing this pattern (and knowing `augenrules --load` applies them) is the practical, expected skill, more than memorizing the specific rule syntax for dozens of individual STIG requirements.
- **auditd itself failing to start, or rules failing to load**, often due to a syntax error in a rules file — `auditctl -l` lists currently loaded rules, a quick way to confirm whether a rules file actually took effect after an edit and `augenrules --load`.
- **Investigating after a security incident** — correlating `auid` (Section 4) across many records is frequently the concrete first step in reconstructing what a compromised or malicious account actually did, especially when combined with timestamps to build a timeline.

**Practice:**

- [ ] Move the same rule into a persistent file under `/etc/audit/rules.d/`, reload with `augenrules --load`, and confirm with `auditctl -l` that it survives

---

## 8. Advanced / Troubleshooting

- **Immutable mode (`-e 2`)**: an audit rule configuration can be locked so that it cannot be changed again until the next reboot — a deliberate tamper-resistance measure in high-security environments, specifically to prevent an attacker who gains root from simply disabling or altering auditing to cover their tracks mid-session.
- **Shipping audit data off-host**: the `audisp-remote` plugin (package `audispd-plugins`) or a log shipper forwards events to a central collector or SIEM. In larger environments, raw audit data is commonly shipped off-host to a centralized security monitoring platform (tying back to [[Centralized Logging]]'s broader point about correlating activity across many hosts) rather than relying on reviewing `ausearch` locally on each individual machine after the fact.
- **Performance impact of broad syscall auditing**: watching extremely common syscalls across an entire busy system (rather than scoping rules narrowly, as in the `auid>=1000` filter example in Section 3) can introduce measurable overhead — rule scoping isn't just about log volume/noise, it's a real performance consideration on busy production systems.
- **`auoms`/eBPF-based alternatives**: newer, eBPF-based auditing/observability tools exist as a lighter-weight alternative to the traditional audit subsystem for some use cases — worth being aware the space is evolving, even though classic `auditd` remains the standard, exam-relevant, and most universally-deployed tool today.
- **SELinux AVC denials appear in the audit log too**: a denied SELinux action (see [[18 - Security Hardening]]'s SELinux material) is recorded as an `AVC` audit event, searchable the same way (`ausearch -m avc`) — meaning `auditd` is also frequently the very first place to look when troubleshooting an unexplained SELinux-related permission denial, not only for the "who changed this file" use case this note otherwise emphasizes.

---

## Self-Check

> [!question]- Why does `auid` matter more than `uid` when investigating a sudo session?
> `auid` is set at login and survives `su` and `sudo`, so it names the person who logged in. `uid`/`euid` change to 0 after escalation.

> [!question]- You added a rule with `auditctl -w /etc/shadow -p wa`. Why is it gone after a reboot, and how do you make it permanent?
> `auditctl` changes only the running kernel. Put the rule in a file under `/etc/audit/rules.d/` and load it with `augenrules --load`.

> [!question]- How do you list every event produced by rules tagged with key `passwd_changes`?
> `ausearch -k passwd_changes` (add `-i` to translate numeric IDs into names).

> [!question]- Why does `systemctl restart auditd` fail on RHEL?
> The unit sets `RefuseManualStop=yes` so a stop cannot go unrecorded. Use `service auditd restart` (or `augenrules --load` when only rules changed).

> [!question]- What does the `-p wa` part of a watch rule mean, and what other letters exist?
> Record writes (`w`) and attribute changes (`a`: permissions, owner, timestamps). The other letters are `r` (read) and `x` (execute).

> [!question]- What is the difference between a watch rule (`-w`) and a syscall rule (`-a always,exit -S ...`)?
> A watch follows one file or directory. A syscall rule records a system call (for example `execve`, or `unlinkat` by a given user) across the whole system, filtered with `-F` fields such as `auid>=1000` or `arch=b64`.

> [!question]- How do you make audit output readable, with names instead of numbers?
> Add `-i` to `ausearch` (it translates UIDs, syscall numbers and hex-encoded fields), e.g. `ausearch -k passwd_changes -i`.

> [!question]- How do you find every command a particular login user ran, even through sudo?
> `ausearch -ua 1000 -m EXECVE -i` (needs an `execve` syscall rule), or search by the user's `auid`, which stays the same across `sudo` and `su`.

> [!question]- What does `-e 2` at the end of the rules do, and what is the catch?
> It makes the audit configuration immutable until reboot, so an attacker with root can't silently remove rules. The catch: you also can't change rules without rebooting.

> [!question]- What happens when the audit log disk fills up, and where is that decided?
> Whatever `space_left_action`, `admin_space_left_action` and `disk_full_action` in `/etc/audit/auditd.conf` say: log to syslog, email, suspend logging, go single-user, or halt. High-security systems choose halt rather than lose records.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Watch a file for writes and attribute changes | `auditctl -w /etc/passwd -p wa -k passwd_changes` |
| List loaded rules | `auditctl -l` |
| Persistent rules | file in `/etc/audit/rules.d/`, then `augenrules --load` |
| Search by key | `ausearch -k passwd_changes -i` |
| SELinux denials | `ausearch -m AVC -ts recent` |
| Summary report | `aureport --summary` |
| Restart the daemon (RHEL) | `service auditd restart` |
| Lock rules until reboot | `-e 2` as the last line of the rules |

---

## Connections
- **Parent Node:** [[18 - Security Hardening]]
- **Related Notes:** [[Sudoers & PAM]], [[fail2ban & Brute-Force Defence]], [[System Logging|System Logging (rsyslog, journald)]], [[Centralized Logging]], [[Reading & Filtering Logs]]
