---
title: "Sudoers & PAM"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: hard
aliases:
  - "Sudo and PAM"
  - "Sudo_and_PAM"
  - "sudoers and PAM"
tags: [devops, linux, security, sudo, sudoers, pam, authentication, rhcsa, linux+]
category: Linux Roadmap
verified: 2026-12-14
---

# Sudoers & PAM

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node
> [[ulimits]] already mentioned `pam_limits.so` in passing when confirming PAM wiring in `/etc/pam.d/sudo`. This note covers both halves properly: **sudo/sudoers** (who is allowed to run what as whom) and **PAM** (the pluggable framework that actually decides, mechanically, whether any given authentication attempt succeeds — for `sudo` and for essentially every other program that asks "is this really you?" on Linux). These are two of the highest-yield topics for both the RHCSA and Linux+ exams, and two of the most common real-world misconfiguration sources in day-to-day sysadmin work.

---

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | "Configure superuser access": grant sudo through `wheel` or a file in `/etc/sudoers.d/`, validated with `visudo`. Password aging and lockout tasks touch `chage`, `pwquality.conf` and `faillock` (enabled through `authselect`, never by hand-editing `system-auth`) |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **3.3** OS hardening; **3.4** Account hardening. Topics: sudo/sudoers, PAM modules and stacks, account lockout and password policy |
> | **LPIC-1 (v5.0)** | **110.1** Perform security administration tasks. Topics: `sudo` and `/etc/sudoers`; PAM itself is LPIC-2 (210.2) |
> | **LFCS** | Users and Groups: Create and manage local user and group accounts; Users and Groups: Configure user resource limits; Users and Groups: Configure the system to use LDAP user and group accounts |

> [!success] Tested
> The sudoers examples were checked with `visudo -cf` on sudo 1.9.15 (`parsed OK`; a trailing comma produces `syntax error` with the column marked). RHEL 10 ships sudo 1.9.15 as well.

---

## 1. Sudo in One Sentence

> [!model] Mental model: PAM is a stack of checks every login passes through
> Programs that authenticate (login, sshd, sudo, su) do not check passwords themselves; they ask **PAM**, which runs the stack of modules configured for that service in `/etc/pam.d/`. Each stack has four kinds of steps: **auth** (who are you?), **account** (are you allowed now?), **password** (changing it), **session** (set up and tear down). Control flags decide whether one failing module ends the whole check.

```layers
title: What PAM runs for one service, such as sshd
auth | prove identity: pam_unix (password), pam_faillock
account | allowed now? expired, locked, access rules
password | rules for changing it: pam_pwquality
session | set up: limits, home directory, logging
```

`sudo` ("substitute user, do") lets an authorized user run a command as another user — almost always root — without sharing the root password itself, while logging exactly who ran what and when. This is the entire reason production systems disable direct root login (see [[SSH & Tunneling|SSH Hardening]]/[[18 - Security Hardening]]) and instead grant specific admins sudo access: accountability and least-privilege, rather than a shared, anonymous root credential.

```bash
sudo whoami                 # run a single command as root
sudo -i                     # start an interactive root login shell
sudo -u postgres psql       # run a command as a *different* non-root user
sudo -l                     # list what the *current* user is permitted to run
```

---

## 2. The Golden Rule: Never Edit `/etc/sudoers` Directly

```bash
visudo                      # the ONLY safe way to edit sudoers
```
`visudo` locks the file against simultaneous edits and — critically — **syntax-checks it before saving**. A broken `/etc/sudoers` file edited with a plain text editor can leave the *entire system* unable to use `sudo` at all, including the administrator who just broke it, since `sudo` itself refuses to run if its own config is malformed. `visudo` refuses to save a syntactically invalid file and reopens it for correction instead — the single most important habit in this entire note.

> [!danger] Real-world day-to-day scenario
> This is one of the most common "I locked myself out" stories in sysadmin work: someone edits `/etc/sudoers` with `vim` directly (bypassing `visudo`), makes a typo, saves, and now `sudo` is broken system-wide with no safe way to fix it except from a root shell gained another way (single-user/rescue mode, or a root session that was already open before the mistake). Always `visudo`. Always.

**Practice:**

- [ ] Deliberately misspell a directive while in `visudo` and confirm it refuses to save and reopens for correction

---

## 3. Reading a Sudoers Line

```
# /etc/sudoers (or a file under /etc/sudoers.d/)
alice   ALL=(ALL)       ALL
%wheel  ALL=(ALL)       ALL
bob     webserver=(ALL) /usr/bin/systemctl restart nginx, /usr/bin/systemctl status nginx
```
Each line breaks down as: **who** `ALL=(as whom) what`

| Field | Meaning in the first line | Meaning in the third line |
| :--- | :--- | :--- |
| Who | `alice` (a single user) | `bob` |
| Host(s) | `ALL` (this rule applies on any host, relevant when one sudoers file is shared across many machines) | `webserver` (only applies on a host named `webserver`) |
| Run-as | `(ALL)` — can become any user | `(ALL)` |
| Commands | `ALL` — can run anything | Only those two specific `systemctl` commands — nothing else |

The `%wheel` line uses a `%` prefix to mean **a group**, not a user — `%wheel ALL=(ALL) ALL` is the standard RHEL/Fedora convention of granting full sudo access to anyone in the `wheel` group, rather than listing individual usernames one by one. Ubuntu's equivalent default convention uses the `sudo` group instead of `wheel` — a small but genuinely important distinction between the two distros covered by this roadmap.

```bash
usermod -aG wheel alice        # RHEL/Fedora: add alice to the group sudoers already trusts
usermod -aG sudo alice         # Ubuntu: same idea, different group name
```

> [!tip] Least privilege in practice: `bob`'s line
> The third example line is what real least-privilege sudo access looks like — `bob` can restart and check the status of exactly one service, as any user, on exactly one host, and nothing else. This is the pattern to reach for whenever a junior admin, a monitoring script, or an automated deployment user needs *some* elevated capability but should never have full root.

---

## 4. `/etc/sudoers.d/` — The Modern, Safer Convention

Rather than editing the single monolithic `/etc/sudoers` file for every new rule, the modern convention is to drop one small file per purpose into `/etc/sudoers.d/`:

```bash
visudo -f /etc/sudoers.d/bob-nginx
```
This directory is included automatically by a standard `#includedir /etc/sudoers.d` line near the bottom of `/etc/sudoers`. The real advantage: each addition is isolated in its own file, which makes config management (Ansible, Puppet — see [[19 - Automation & Config Management]]) and version-tracking individual grants far cleaner than repeatedly patching one shared file, and reduces the blast radius if any single file is wrong (a broken file in `sudoers.d` is still caught by `visudo`'s syntax check, but it's immediately obvious *which* addition was the problem).

**Practice:**

- [ ] Add a new user and grant them scoped sudo access to exactly one command via a new file in `/etc/sudoers.d/`, using `visudo -f`

---

## 5. `NOPASSWD` and Its Real Danger

```
deploy  ALL=(ALL) NOPASSWD: /usr/bin/systemctl restart myapp
```
`NOPASSWD` lets the specified commands run without re-prompting for a password at all — genuinely necessary for unattended automation (a deployment script that needs to restart a service with nobody at the keyboard to type a password). The real-world danger is scope creep: `NOPASSWD: ALL` effectively means "this account is root, with no password check, ever" — a single compromised script or leaked key for that account becomes instant full root with zero additional authentication barrier. Scoping `NOPASSWD` tightly to the exact one or two commands actually needed (as above) is the standard, expected practice; a blanket `NOPASSWD: ALL` line is a classic hardening-audit red flag.

---

## 6. PAM — The Layer Underneath All of This

Sudo doesn't implement its own password-checking logic. Like almost every authenticating service on Linux (`login`, `sshd`, `su`, `passwd`, display managers, and more), it delegates the actual "is this correct?" decision to **PAM — Pluggable Authentication Modules**. This is what makes it possible to change authentication behavior (require a second factor, enforce a password complexity policy, lock out after failed attempts) system-wide, or per-service, without recompiling or modifying any of those individual programs.

```bash
cat /etc/pam.d/sudo
```
```
#%PAM-1.0
auth       include      system-auth
account    include      system-auth
password   include      system-auth
session    include      system-auth
session    required     pam_limits.so
```
Each file under `/etc/pam.d/` corresponds to one PAM-aware service (`sudo`, `sshd`, `login`, `su`...), and each line inside it is one **rule**: a *type*, a *control flag*, and a *module*.

---

## 7. The Four PAM Management Groups (Types)

| Type | What it governs | Real-world example |
| :--- | :--- | :--- |
| `auth` | **Verifies identity** — is this really the claimed user? | Password check, checking an SSH key, a second-factor prompt |
| `account` | **Verifies account validity** — regardless of password correctness, is this account currently allowed to log in at all? | Account expired, account locked, login hours restricted |
| `password` | **Governs changing credentials** — rules applied when a password is actually being set/changed | Minimum length, complexity requirements, password history/reuse rules |
| `session` | **Sets up/tears down the environment** around a session | Mounting a home directory, setting resource limits (`pam_limits.so` — see [[ulimits]]), writing a login record |

A single real authentication event (logging in via SSH, for instance) walks through rules from *all four* groups, each potentially provided by a different module, combined together into one final allow/deny decision.

---

## 8. Control Flags — How Multiple Rules Combine

```
auth    required    pam_unix.so
auth    sufficient  pam_sss.so
auth    requisite   pam_securetty.so
auth    optional    pam_mail.so
```
| Flag | Behavior on failure | Behavior on success |
| :--- | :--- | :--- |
| `required` | Records the failure but **keeps evaluating** every remaining rule in the stack before ultimately denying — deliberately avoids revealing *which specific check* failed to an attacker | Continues to the next rule |
| `requisite` | **Immediately** denies and stops evaluating the rest of the stack | Continues to the next rule |
| `sufficient` | Continues to the next rule (its failure alone doesn't doom the whole stack) | If no earlier `required` rule already failed, **immediately succeeds** and skips remaining rules |
| `optional` | Generally ignored for the overall pass/fail decision unless it's the only rule present | Generally ignored for the overall pass/fail decision |

> [!warning] A subtle, common point of confusion
> `required` failing does **not** stop the stack immediately — it's remembered, but evaluation continues through every other rule first, and only denies at the very end. This is deliberate: it stops an attacker from timing or probing which individual check in the stack is the one actually failing. `requisite` is the flag that actually stops immediately on failure. Mixing these up is a very common misreading when a novice first looks at a real PAM stack.

---

## 9. `include` and `substack` — Why Most Real Files Look So Short

Notice the earlier `/etc/pam.d/sudo` example barely has any real logic of its own — it mostly just says `include system-auth`. This is deliberate and extremely common in real configurations: rather than repeating the same password-complexity/lockout/second-factor logic in every single service's PAM file, that shared logic lives once in a common file (`system-auth` on RHEL-family systems, `common-auth`/`common-password`/etc. on Debian/Ubuntu), and individual service files just pull it in with `include` or `substack`. This means a single change to the shared file (tightening password complexity rules, for instance) automatically applies to every service that includes it — `sudo`, `login`, `sshd`, `su` — without having to hunt down and edit each one individually.

**Practice:**

- [ ] Read `/etc/pam.d/sudo` (or `login`/`sshd`) and trace which lines are direct rules vs. `include`d from a shared file

---

## 10. Common Real Modules You'll Actually Encounter

| Module | Purpose |
| :--- | :--- |
| `pam_unix.so` | The traditional `/etc/shadow`-based password check — the baseline almost every system has |
| `pam_sss.so` | Authentication against SSSD — centralized identity (Active Directory, FreeIPA, LDAP) rather than local accounts |
| `pam_faillock.so` | Locks an account out after a configurable number of consecutive failed login attempts — a standard hardening control auditors specifically look for |
| `pam_limits.so` | Applies the per-user resource limits from `/etc/security/limits.conf` — the exact mechanism [[ulimits]] confirmed was wired into `sudo`, `cron`, and others |
| `pam_google_authenticator.so` | A common way to bolt on TOTP-based two-factor authentication to SSH/sudo without changing `sshd` or `sudo` themselves |
| `pam_securetty.so` | Restricts root login to terminals listed in `/etc/securetty` — part of why root is typically blocked from logging in over SSH directly |

---

> [!lab] Lab `pam-su-group`: Only one group may use su
> Use `pam_wheel` in `/etc/pam.d/su` so that only members of the group `suadmins` may use `su`, even with root's password (`labroot` here). Put `suop` in the group; `student` must be refused.
>
> ```bash
> lab setup pam-su-group
> lab shell
> lab check pam-su-group
> ```
>
> - [ ] Lab `pam-su-group` passed

## 11. What You Will Actually Encounter at Work

- **"Sudo suddenly stopped working for everyone."** Almost always a bad hand-edit to `/etc/sudoers` or a file in `/etc/sudoers.d/` that bypassed `visudo` — recovery typically requires booting into rescue/single-user mode to fix the file directly, since `sudo` itself is the thing that's broken.
- **"This user can't log in even with the right password."** A PAM `account` rule is a very common real culprit — password correctness (`auth`) can pass perfectly while `account` still denies for an unrelated reason (expired account, time-of-day restriction, account explicitly locked via `passwd -l` or `usermod -L`).
- **Account lockouts after too many failed attempts, and how to clear them.** `pam_faillock.so` is commonly configured in hardened environments; `faillock --user <name>` shows the current failure count, and `faillock --user <name> --reset` clears it — a routine real support request in any environment with a lockout policy enabled.
- **Being asked to grant a contractor/junior admin "some" sudo access, not full root.** The scoped command-list pattern from Section 3/5 (a specific, narrow set of commands, ideally with `NOPASSWD` reserved only for genuinely unattended automation) is the correct, expected real-world answer — not adding them to `wheel`/`sudo` wholesale.
- **Auditing sudo usage after an incident.** `sudo` logs every invocation (to `/var/log/secure` on RHEL-family, `/var/log/auth.log` on Debian/Ubuntu — see [[Logs Location]]) — this audit trail is the concrete, practical payoff of using individual named sudo access instead of a shared root password in the first place.

**Practice:**

- [ ] Lock an account with `passwd -l`, attempt to log in, and observe which PAM management group (Section 7) is actually responsible for the denial
- [ ] Review `/var/log/secure` or `/var/log/auth.log` after running a few sudo commands and confirm each is logged with the invoking user and full command

---

## 12. Advanced / Troubleshooting

- **`sudo -l` for any user, run by root**: `sudo -l -U bob` shows exactly what `bob` is authorized to run, without needing `bob`'s own password — invaluable for auditing without having to read raw sudoers syntax by hand.
- **`Cmnd_Alias`, `User_Alias`, `Host_Alias`**: sudoers supports named aliases for reusable groups of commands/users/hosts, keeping larger sudoers files readable instead of repeating long command lists on every line.
- **`pam_tally2` vs `pam_faillock`**: `pam_tally2` was removed from Linux-PAM 1.5 and is absent from RHEL 8, 9 and 10 and current Ubuntu. `pam_faillock` is the only lockout module you will configure today; recognize the old name in legacy documentation only.
- **`authselect` (RHEL 8+)**: rather than hand-editing `system-auth`/`password-auth` directly, modern RHEL provides `authselect` as a higher-level, profile-based tool for managing these shared PAM configurations safely. Manual edits to the generated files are overwritten the next time a profile is applied. See section 11 for the exam-style commands.
- **SELinux interaction**: a sudo rule can be syntactically perfect and PAM can authenticate successfully, and an action can *still* be denied by SELinux — worth remembering these are separate, independently-enforced layers (see [[18 - Security Hardening]]'s SELinux material) when troubleshooting a permission denial that doesn't make sense from sudoers/PAM alone.
- **`Defaults` lines in sudoers**: entries like `Defaults requiretty`, `Defaults logfile=...`, `Defaults timestamp_timeout=15` configure sudo's own global behavior (log file location, how long a sudo password is "remembered" before re-prompting) — distinct from the per-user/command grant lines covered in Section 3.

---

## 11. RHEL: `authselect`, `faillock` and `pwquality` in Practice

On RHEL 8, 9 and 10 the shared PAM stacks (`/etc/pam.d/system-auth`, `password-auth`) are generated by `authselect`. Turn features on through it instead of editing the files:

```bash
authselect current                          # active profile and enabled features
authselect list-features local              # what the profile supports (use sssd if that is the active profile)
authselect enable-feature with-faillock     # insert pam_faillock.so into system-auth and password-auth
authselect apply-changes                    # regenerate after editing profile settings
```

Lockout policy lives in `/etc/security/faillock.conf`, not on the PAM line:

```
deny = 3
unlock_time = 600
```

```bash
faillock --user alice            # list recorded failures
faillock --user alice --reset    # clear them and unlock
```

Password quality rules (`pam_pwquality.so`, already in the default stack) live in `/etc/security/pwquality.conf` or a drop-in under `/etc/security/pwquality.conf.d/`:

```
minlen = 12
dcredit = -1
```

Password **aging** is separate from PAM: `chage -M 90 -W 7 alice` for one account, `PASS_MAX_DAYS` in `/etc/login.defs` for accounts created later (see [[Create - Delete - Update Users]]).

> [!warning] Watch out
> The active profile differs by release and install (`local` on newer Fedora and RHEL installs without SSSD, `sssd` on many RHEL 8/9 systems). Run `authselect current` before `list-features`, because features differ per profile.

---

## Self-Check

> [!question]- Why use `visudo -f /etc/sudoers.d/name` instead of editing the file with vim?
> `visudo` locks the file and syntax-checks it before saving. A broken sudoers file can disable sudo for everyone, and recovery then needs root by another route (root password, rescue mode).

> [!question]- What does `%wheel ALL=(ALL) ALL` mean, field by field?
> Members of group `wheel` (`%` marks a group), on any host, may run commands as any user, and any command. On RHEL, adding a user to `wheel` with `usermod -aG wheel user` grants full sudo.

> [!question]- What is the difference between `required` and `requisite`?
> Both must succeed. `required` records a failure and keeps evaluating the stack before denying; `requisite` denies immediately and stops.

> [!question]- How do you enable account lockout after failed logins on RHEL 9 or 10?
> `authselect enable-feature with-faillock`, then set `deny` and `unlock_time` in `/etc/security/faillock.conf`. Clear a lock with `faillock --user name --reset`.

> [!question]- Where do you set a minimum password length on RHEL?
> `minlen` in `/etc/security/pwquality.conf` (or a file in `pwquality.conf.d/`), read by `pam_pwquality.so`.

> [!question]- Which command shows what a given user may run with sudo, without their password?
> `sudo -l -U username`, run as root.

> [!question]- Why is `NOPASSWD: ALL` for a user dangerous, and what is the safer alternative?
> Anyone who gets that user's session (a stolen key, a compromised app) becomes root without knowing a password. Grant `NOPASSWD` only for specific, full-path commands the automation needs.

> [!question]- Why must commands in sudoers be written with full paths, and why is allowing an editor or `less` risky?
> Full paths stop a user from running a different program with the same name from their own `PATH`. Many programs (editors, pagers, `find`, `tar`) can start a shell, which turns a narrow rule into full root; use `sudoedit` for editing files.

> [!question]- Name PAM's four management groups.
> `auth` (prove who you are), `account` (are you allowed now: expiry, time, access lists), `password` (change credentials and their quality rules), `session` (set up and tear down: limits, home directory, logging).

> [!question]- What do the `sufficient` and `optional` control flags mean?
> `sufficient`: if this module succeeds and no earlier `required` module failed, stop and succeed. `optional`: the result only matters if it is the only module of its type.

> [!question]- On RHEL, why should you use `authselect` instead of editing `/etc/pam.d/system-auth` by hand?
> `authselect` generates those files from a profile; hand edits are overwritten the next time it runs. Turn features on with `authselect enable-feature with-faillock` (or `with-mkhomedir`) and check with `authselect current`.

> [!question]- A user is locked out by faillock. How do you see and clear it?
> `faillock --user alice` shows the failed attempts; `faillock --user alice --reset` clears them.

> [!question]- How do you test a sudoers drop-in for syntax errors before relying on it?
> `visudo -cf /etc/sudoers.d/name` checks one file; `visudo -c` checks the whole configuration. Keep a root shell open while testing.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Edit sudoers safely | `visudo` / `visudo -f /etc/sudoers.d/name` |
| Check a sudoers file | `visudo -cf /etc/sudoers.d/name` |
| Full sudo for a user (RHEL) | `usermod -aG wheel alice` |
| What may a user run | `sudo -l -U alice` |
| Passwordless one command | `deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart myapp` |
| Active PAM profile | `authselect current` |
| Enable lockout | `authselect enable-feature with-faillock` |
| Unlock after failures | `faillock --user alice --reset` |
| Password length | `minlen = 12` in `/etc/security/pwquality.conf` |
| Password aging | `chage -M 90 alice`; `PASS_MAX_DAYS` in `/etc/login.defs` |

---

## Connections
- **Parent Node:** [[18 - Security Hardening]]
- **Related Notes:** [[ulimits]], [[SSH & Tunneling|SSH Hardening]], [[Logs Location]], [[19 - Automation & Config Management]], [[System Logging|System Logging (rsyslog, journald)]]
