---
title: "Privilege Escalation Paths & How to Close Them"
parent: "[[S13 - Offensive Basics for Defenders]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "privilege escalation"
  - "privesc audit"
  - "sudo misconfiguration"
  - "SUID audit"
  - "GTFOBins"
tags: [security, offensive, privilege-escalation, linux, windows, hardening, sudo]
category: Security Roadmap
verified: 2026-12-23
---

# Privilege Escalation Paths & How to Close Them

**Parent:** [[S13 - Offensive Basics for Defenders]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Attackers rarely land as root. They land as a web server's user, or a phished employee, and then look for a way up. The ways up are well known and mostly self-inflicted: a sudo rule that was too generous, a leftover SUID copy, a root cron job running a script anyone can edit. This note audits a server for those paths, the same checklist attackers' enumeration scripts follow, then closes each one and thinks about how to detect their use.

> [!abstract] What you will be able to do after this note
> - Name the common Linux privilege escalation paths and why each one gives root
> - Audit a host for them with a read-only script, and read the findings
> - Fix each finding without breaking what the configuration was for
> - Name the Windows equivalents to check on a Windows server
> - Detect privilege escalation attempts in sudo logs, audit logs and EDR telemetry

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.4 privilege escalation indicators; 4.1 hardening and least privilege |
> | **RHCSA / LFCS** | sudo, file permissions, SUID, systemd units (as the administration side) |
> | **eJPT / PenTest+ (PT0-003)** | Post-exploitation: privilege escalation |

---

## 1. Why Escalation Paths Exist

> [!model] Mental model: spare keys under the doormat
> Nobody designs a server to let users become root. Over years, someone needed a quick fix: "just let alice run find as root", "make the script writable so the developers can change it". Each fix is a spare key left out.

The paths fall into a few families. Each gives root because something root runs, or something that runs with root's rights, can be influenced by a normal user:

- **sudo rules** that allow programs able to start a shell or write files (editors, pagers, `find`, interpreters, `tar`, `systemctl` with free arguments). The GTFOBins project catalogues which programs do this; it is as useful for auditors as for attackers
- **SUID and SGID programs** and **file capabilities** that run with more rights than the user who starts them, especially copies outside package management
- **Root-run files writable by others**: cron scripts, systemd `ExecStart` targets, unit files, scripts in root's `PATH`
- **Readable secrets**: passwords in `.env` files, configuration, shell history, backups, which open the next account
- **Group memberships equivalent to root**: `docker`, `lxd`, `disk`, sometimes `adm` for reading logs with secrets
- **Unpatched kernel and SUID program vulnerabilities**: fixed by patching ([[S08 - Vulnerability Management]]), not by configuration

**Practice:**
- [ ] For each family, explain in one sentence why it leads to root
- [ ] Look up `find` on GTFOBins and note which of its functions make a sudo rule for it unsafe

---

## 2. Auditing a Host

> [!model] Mental model: walk the building with the burglar's checklist
> Attackers run enumeration scripts that check these paths in seconds. Run the same checks first, from the inside, and fix what they would find.

`lab/purple/up.sh` adds six weak spots to web01, the kind real servers collect. `privesc-audit.sh` checks for them, read-only:

```bash
docker cp privesc-audit.sh web01:/tmp/
docker exec web01 bash /tmp/privesc-audit.sh
```

It found nine issues:

- **sudo**: alice may run `find` and `vim.tiny` as root without a password; either one is full root. And a surprise nobody planted: the Ubuntu 24.04 base image ships a default `ubuntu` account in the `sudo` group. Its password is locked, but it is an account with full sudo rights that nobody manages: remove it
- **SUID**: `/usr/local/bin/find-helper`, a SUID copy of `find` from a forgotten troubleshooting session; not from a package, so no update will ever touch it
- **Capability**: `backup-tar` with `cap_dac_read_search`, which lets anyone read every file, `/etc/shadow` included
- **Root jobs**: root's cron runs `/opt/scripts/cleanup.sh`, mode 777; the enabled `report.service` runs `/opt/report/run.sh`, owned by bob
- **Unit file**: `report.service` is writable by the `devs` group, so a developer can change what root runs
- **Secret**: `/opt/app/.env` with the database password, readable by every account

Real tools for this, defensively: **Lynis** (system audit), **OpenSCAP** with a CIS profile ([[CIS Baselines & OpenSCAP]]), and on Windows **PrivescCheck** (a read-only PowerShell audit). The attacker-side scripts (LinPEAS, WinPEAS) check the same paths more aggressively; you will see them in incident evidence.

**Practice:**
- [ ] Run the audit on a fresh lab and match each finding to its family in section 1
- [ ] Run `sudo -l -U alice` inside web01 and read the rule yourself

---

## 3. Closing the Paths

> [!model] Mental model: replace the spare key with a doorbell
> The person still needs to get in to do their job. Give them a narrow, safe way to do it, not the master key.

`harden.sh` fixes each finding while keeping the job possible:

- alice needed to restart nginx and edit its site file: the rule becomes the fixed command `systemctl restart nginx` plus **`sudoedit`**, which edits a copy as alice and writes it back as root, so no editor ever runs as root ([[Sudoers & PAM]])
- the default `ubuntu` account leaves the `sudo` group (better still, remove it in your image build)
- the SUID copy and the capability copy are deleted; the backup job should get its own service account with read access to exactly what it backs up
- root-run scripts and unit files become `root:root`, writable only by root; developers change them through version control and deployment, not by editing them on the server
- the secret becomes mode 600 (in production: owned by the service's own account, or moved to a secrets manager)

After hardening, the audit printed only its section headings: nothing found. Two rules make this stick: put the audit in a **scheduled check** (or a CIS scan) so drift is noticed, and fix the **process** that created each weak spot (the troubleshooting session that left a SUID copy will happen again).

**Practice:**
- [ ] Run `./harden.sh`, re-run the audit, then confirm alice can still `sudo systemctl restart nginx`
- [ ] Write the sudoers line that lets a monitoring user read one log file with `sudo` without giving a shell

---

## 4. The Same Ideas on Windows

> [!model] Mental model: different furniture, same floor plan
> Windows names things differently, but the families are the same: things that run as SYSTEM which a user can influence.

What to audit on a Windows server ([[Windows Hardening & Patching]], [[Windows for Linux Admins]]):

- **Service permissions**: services running as SYSTEM whose binary, folder or service configuration a normal user can change
- **Unquoted service paths** with spaces (`C:\Program Files\Some App\svc.exe`), where Windows tries `C:\Program.exe` first, if a user can write there
- **Scheduled tasks** running as SYSTEM with writable scripts
- **AlwaysInstallElevated**: a policy that installs any MSI as SYSTEM
- **Stored credentials**: unattended installation files, saved credentials, scripts with passwords, group policy preferences in old domains
- **Privileges** such as SeImpersonatePrivilege on service accounts (which is why service accounts must be treated as near-SYSTEM)
- **Local administrator sprawl**: users who are local admins "temporarily"; LAPS for unique local admin passwords

In Active Directory the same thinking scales up to attack paths between accounts and groups ([[AD Attack Paths]]).

**Practice:**
- [ ] On your Windows PC, run `sc qc` on two services and check the account each runs as
- [ ] Explain why an unquoted path is only dangerous when a user can write to one of the folders in it

---

## 5. Detecting Escalation

> [!model] Mental model: alarms on the stairs to the top floor
> You cannot watch every room, but there are only a few staircases to root. Put the alarms there.

- **sudo logs**: every use is logged (`sudo: alice : TTY=pts/0 ; PWD=... ; USER=root ; COMMAND=/usr/bin/find ...`). Alert on sudo running editors, pagers, interpreters or shells; on `sudo -l` from service accounts; on failures from accounts that do not normally use sudo
- **Process ancestry** (EDR, auditd): a shell whose parent is `find`, `vim`, `less` or `python` running as root, or a root process whose ancestor is the web server's user, is almost never legitimate ([[How EDR Works]])
- **File changes**: SUID bits set (`chmod u+s`, the S07 rule `edr-lnx-004`), new capabilities, changes to sudoers, cron and unit files
- **New root-equivalent accounts and memberships**: UID 0 accounts, additions to `sudo`, `wheel`, `docker`
- **auditd rules** for `execve` where the effective user is root but the login user is not (`-F euid=0 -F auid>=1000`), on servers where EDR is not available

The next note runs harmless tests for several of these and measures which ones the lab's rules catch.

**Practice:**
- [ ] Write a detection rule idea for "a shell started by vim or find running as root": which fields, which log source
- [ ] Find sudo entries in web01's journal: `docker exec web01 journalctl _COMM=sudo --no-pager | tail`

---

## 6. What You Will Stumble Upon at Work

- **"Just give them sudo"** requests: offer a fixed command, `sudoedit` or a small wrapper script instead
- **Golden images** with default accounts, SSH keys or broad sudo rules baked in, copied to hundreds of servers
- **SUID copies and `chmod 777`** left from troubleshooting at 03:00; a scheduled audit finds them
- **Pentest findings** like "local privilege escalation via writable cron script": now you know how to verify, fix and detect it

---

## Read the Output

Real output from the `lab/purple/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `privesc-audit.sh`: the sudo section
> ```text
> == sudo rules ==
> [HIGH] sudo: ubuntu may run any command as root
>        why: full root
>        fix: grant only the commands the job needs
> [HIGH] sudo: alice may run /usr/bin/find as root (no password)
>        why: find can start a shell or write files, so this is full root
>        fix: replace with a wrapper script or a fixed command line; sudoedit for editing
> [HIGH] sudo: alice may run /usr/bin/vim.tiny as root (no password)
>        why: vim.tiny can start a shell or write files, so this is full root
>        fix: replace with a wrapper script or a fixed command line; sudoedit for editing
> ```
> > [!note]- What it means
> > alice's rule looked limited ("only find and vim") but each program can start a shell or write any file, so the rule is equivalent to full root, without even a password. The `ubuntu` finding was not planted: the Ubuntu 24.04 image includes a default account in the sudo group. Its password is locked, so it is not usable today, but it is an unmanaged account with full rights waiting for a password or key to be set. Note what was not flagged: `systemctl restart nginx` as a fixed command line is fine.

> [!output] `privesc-audit.sh`: root jobs and unit files
> ```text
> == root jobs running files others can change ==
> [HIGH] root runs /opt/report/run.sh (bob -rwxr-xr-x)
>        why: whoever can change this file runs code as root at the next run
>        fix: chown root:root /opt/report/run.sh; chmod 755 /opt/report/run.sh (or 700)
> [HIGH] root runs /opt/scripts/cleanup.sh (root -rwxrwxrwx)
>        why: whoever can change this file runs code as root at the next run
>        fix: chown root:root /opt/scripts/cleanup.sh; chmod 755 /opt/scripts/cleanup.sh (or 700)
> == unit and cron files writable by non-root ==
> [HIGH] writable: /etc/systemd/system/report.service (root:devs -rw-rw-r--)
>        why: a non-root member can change what root runs
>        fix: chown root:root /etc/systemd/system/report.service; chmod 644 /etc/systemd/system/report.service
> ```
> > [!note]- What it means
> > Three ways for a normal user to choose what root runs next. bob owns a script a root service runs; everyone can write the cleanup script root's cron runs every ten minutes; the devs group can rewrite the unit file itself. The audit found these by reading the cron files and the ExecStart of every enabled service, then checking owner and permission bits: exactly the walk an attacker's script does.

> [!output] `./harden.sh`
> ```text
> fixed: alice's sudo rule narrowed to a fixed restart and sudoedit
> fixed: default account ubuntu removed from the sudo group
> fixed: SUID find-helper removed
> fixed: capability removed and backup-tar deleted
> fixed: root-run scripts owned by root, mode 755
> fixed: report.service owned by root, mode 644
> fixed: /opt/app/.env mode 600
> ```
> > [!note]- What it means
> > One fix per weak spot, each keeping the legitimate job possible: alice can still restart nginx and edit its site (via sudoedit, which never runs an editor as root), scripts still run but only root can change them, the application can still read its secret. Deleting the SUID and capability copies is safe because nothing should depend on hand-made privileged binaries.

> [!output] `privesc-audit.sh` after hardening
> ```text
> == sudo rules ==
> == SUID/SGID programs not installed by a package ==
> == capabilities ==
> == root jobs running files others can change ==
> == unit and cron files writable by non-root ==
> == secrets readable by every account ==
> == basic files ==
>
> audit finished
> ```
> > [!note]- What it means
> > Every section empty: none of the paths this audit knows about remain. That is a statement about these checks, not a guarantee: kernel vulnerabilities, docker group membership on another host, or a password reused elsewhere are outside it. Schedule the audit (or a CIS scan) so the next quick fix is found before an attacker's script finds it.

---

## Self-Check Questions

> [!question]- 1. Why is `alice ALL=(root) NOPASSWD: /usr/bin/vim` equivalent to full root?
> vim can start a shell or write any file, and it runs as root.

> [!question]- 2. What does `sudoedit` do that makes it safer than sudo with an editor?
> It copies the file, lets the user edit the copy with their own rights, and writes it back as root; the editor never runs as root.

> [!question]- 3. Why is a SUID binary outside package management a finding even if it is a known program?
> It runs with its owner's rights for every user and is never updated or reviewed by the package system.

> [!question]- 4. What does `cap_dac_read_search` on a program allow?
> Bypassing file read permission checks: any user running it can read any file.

> [!question]- 5. How can a normal user influence what root runs, without any sudo rights?
> By changing a root cron script, a service's ExecStart target, a unit file or a script in root's PATH that is writable to them.

> [!question]- 6. Why was the default ubuntu account a finding although its password is locked?
> It has full sudo rights and nobody manages it; a password or key set later makes it usable.

> [!question]- 7. Which group memberships are root-equivalent on Linux?
> docker, lxd and disk (and often adm in practice for reading sensitive logs).

> [!question]- 8. Name three Windows escalation paths to audit.
> Weak service permissions, unquoted service paths, writable SYSTEM scheduled tasks, AlwaysInstallElevated, stored credentials, SeImpersonatePrivilege.

> [!question]- 9. Which process ancestry strongly suggests an escalation?
> A shell whose parent is find, vim, less or an interpreter running as root, or a root process descended from the web server's user.

> [!question]- 10. Why fix the process as well as the finding?
> The same quick fix (a SUID copy, chmod 777) will happen again unless the reason behind it is addressed.

---

## Quick Cheat Sheet

| Goal | Command or rule |
| :--- | :--- |
| List a user's sudo rights | `sudo -l -U alice` |
| SUID/SGID files | `find / -xdev \( -perm -4000 -o -perm -2000 \) -type f` |
| Package owner of a file | `dpkg -S FILE` / `rpm -qf FILE` |
| File capabilities | `getcap -r /usr /opt` |
| Remove a capability | `setcap -r FILE` |
| Safe editing as root | `sudoedit FILE` |
| Run the lab audit | `docker exec web01 bash /tmp/privesc-audit.sh` |
| Fix the lab | `./harden.sh` |
| Windows audit | PrivescCheck (read-only), `sc qc SERVICE` |

---

## Connections

- **Parent:** [[S13 - Offensive Basics for Defenders]]
- **Previous:** [[Reconnaissance & Scanning From Both Sides]]
- **Next:** [[Purple Teaming & Detection Testing]]
- **Related:** [[Sudoers & PAM]], [[ACLs, umask & Special Permissions]], [[CIS Baselines & OpenSCAP]], [[18 - Security Hardening]], [[Windows Hardening & Patching]], [[AD Attack Paths]]
