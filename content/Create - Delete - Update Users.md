---
title: "Create / Delete / Update Users"
parent: "[[08 - User Management]]"
status: sub-node
difficulty: easy
aliases:
  - "Create - Delete - Update"
tags: [devops, linux, useradd, usermod, userdel, passwd, chage, users, sysadmin, security]
category: Linux Roadmap
verified: 2026-12-14
---

# Create / Delete / Update Users (`useradd`, `usermod`, `userdel`, `passwd` & `chage`)

**Parent:** [[08 - User Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Managing the **lifecycle of accounts** is a core security and compliance responsibility (ISO 27001, SOC 2, and in the EU frameworks like NIS2 and DORA). That means creating accounts for people and **service accounts** for software, changing them as roles change, **locking people out immediately** when they leave, and retiring accounts cleanly without leaving orphaned files behind. Admins use predictable, **non-interactive** commands (`useradd`, `usermod`, `chage`) that work in scripts and automation, know exactly how **RHEL and Ubuntu differ** in their defaults, and treat offboarding as a **checklist**, not a single command.

> [!abstract] What you will be able to do after this note
> - Create human users and system/service accounts with the right home, shell, UID, and groups
> - Understand where defaults come from (`/etc/login.defs`, `/etc/default/useradd`, `/etc/skel`) and how **RHEL and Ubuntu differ**
> - Set and change passwords, and configure **password aging** (`chage`), a core RHCSA task
> - Modify users: groups (`-aG`!), shell, name, home, expiry
> - Lock and unlock accounts, and understand why locking a password **doesn't stop SSH keys**
> - Offboard a user properly, and delete accounts without leaving security holes
> - Manage groups (create, modify, delete, memberships)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objectives: *Create, delete, and modify local user accounts*; *Change passwords and adjust password aging for local user accounts*; *Create, delete, and modify local groups and group memberships*; *Configure superuser access* |
> | **CompTIA Linux+ (XK0-006)** | **2.2** Local accounts; **3.4** Account hardening. Topics: Services and User Management, plus Security: accounts, password policy, account locking |
> | **LPIC-1 (v5.0)** | **107.1** Manage user and group accounts and related system files; **110.2** Setup host security. Topics: `useradd`, `usermod`, `userdel`, `groupadd`, `chage`, `/etc/passwd` and `/etc/shadow`, `nologin` shells |
> | **LFCS** | Users and Groups: Create and manage local user and group accounts |

> [!warning] Exam tip
> RHCSA tasks are precise: *"Create user `sarah` with UID 2001, secondary group `sysadmins`, password `X`; set her password to expire every 90 days."* Read every detail, then **verify** with `id sarah`, `getent passwd sarah`, and `chage -l sarah`. A wrong UID or a missing group fails the task.

---

## 0. Practice Safely

Use **lab VMs** and test names (prefix them with `lab`). Clean up at the end:
```bash
for u in labuser labsvc labcontractor labren; do sudo userdel -r "$u" 2>/dev/null; done
sudo groupdel labteam 2>/dev/null
```
Keep a second root session open (`sudo -i`) while experimenting with locking and groups that affect **your own** account (see [[Super User]]).

**Practice:**

Do these on **both** VMs and note the differences.

- [ ] Set up SSH key login for `labuser` (section 2.5) and test `ssh labuser@localhost`
- [ ] Run the full offboarding sequence (section 5.2) against a test user with an active session in another terminal

---

## 1. Where Accounts Live

> [!model] Mental model: an account is a few lines in text files plus a home directory
> A local account is nothing more than a line in `/etc/passwd`, a line in `/etc/shadow` (the password hash and aging), entries in `/etc/group`, and a home directory copied from `/etc/skel`. `useradd`, `usermod` and `userdel` edit those files consistently and fill gaps from `/etc/login.defs` and `/etc/default/useradd`. Locking the password only changes `/etc/shadow`, which is why it does not stop SSH keys.

```flow
title: What useradd -m alice does
defaults | /etc/login.defs, /etc/default/useradd
-> useradd -m alice
/etc/passwd, /etc/shadow, /etc/group | new lines for alice and her group
-> copies /etc/skel
/home/alice | owned by alice, with the skeleton dotfiles
```

| File | Contains | Permissions |
| :--- | :--- | :--- |
| `/etc/passwd` | One line per account: `name:x:UID:GID:comment:home:shell` | `644` (world-readable) |
| `/etc/shadow` | Password hash and **aging** fields | `000` (RHEL) / `640 root:shadow` (Ubuntu) |
| `/etc/group` | Groups and their **supplementary** members | `644` |
| `/etc/gshadow` | Group passwords and administrators (rarely used) | restricted |

```bash
getent passwd alice          # alice:x:1001:1001:Alice Smith:/home/alice:/bin/bash
getent shadow alice          # (root) alice:$6$...:20055:0:99999:7:::
getent group devops          # devops:x:1050:alice,bob
id alice                     # uid=1001(alice) gid=1001(alice) groups=1001(alice),1050(devops)
```

`/etc/passwd` fields:
```text
alice : x : 1001 : 1001 : Alice Smith : /home/alice : /bin/bash
name    │   UID    primary  comment      home dir      login shell
        └ 'x' = the password is in /etc/shadow         GID  (GECOS)
```

`/etc/shadow` fields (what `chage` edits):
```text
alice:$6$hash...:20055:0:90:7:14:20454:
 1        2        3   4  5  6  7    8
1 name   2 password hash ('!' or '*' prefix = locked / no password)
3 last change (days since 1970-01-01)   4 min days between changes   5 max days (expiry)
6 warning days   7 inactive days after expiry   8 account expiration date (days since 1970)
```

> [!tip] Use `getent`, not `grep /etc/passwd`
> In companies, many accounts come from **LDAP / Active Directory / FreeIPA** via **SSSD** and are **not** in `/etc/passwd`. `getent passwd alice` asks the system's configured sources (`/etc/nsswitch.conf`), local **and** directory. Details are in [[Users and Groups]].

> [!danger] Don't edit these files by hand
> Use the tools (`useradd`, `usermod`, `chage`, `gpasswd`). If you must edit by hand, use **`vipw`** / **`vigr`** (and `vipw -s` / `vigr -s` for the shadow files), which lock the file and check it, like `visudo`.

### UID ranges

| Range | Used for | RHEL | Ubuntu |
| :--- | :--- | :--- | :--- |
| `0` | root | ✓ | ✓ |
| System accounts (`useradd -r`) | Services, daemons | `201–999` | `100–999` |
| Regular users | People | `1000–60000` | `1000–60000` |
| `65534` | `nobody` | ✓ | ✓ |

The ranges are configured in `/etc/login.defs` (`UID_MIN`, `UID_MAX`, `SYS_UID_MIN`, `SYS_UID_MAX`).

---

## 2. Creating Users

### 2.1 `useradd`: the same command everywhere, but different defaults!

`useradd` (from the `shadow-utils`/`passwd` package) exists on every distro and is what **scripts, automation, and the RHCSA** use. **Its defaults differ between distros:**

| `useradd alice` with no options | **RHEL** | **Ubuntu** |
| :--- | :--- | :--- |
| Creates the home directory? | ✓ **Yes** (`CREATE_HOME yes` in `login.defs`) | ✗ **No**: you must add **`-m`** |
| Default shell | `/bin/bash` | **`/bin/sh`** (dash): no tab completion, no history arrows. Add **`-s /bin/bash`** |
| Home directory mode | `700` | `750` |
| Private group (alice:alice) | Yes | Yes |
| Password | None set: the account can't log in with a password until you set one | same |

**So always be explicit.** This command works identically on both:
```bash
sudo useradd -m -s /bin/bash -c "Alice Smith" alice
sudo passwd alice                     # set the password interactively
id alice; getent passwd alice; ls -ld /home/alice
```

Common options:

| Option | Meaning |
| :--- | :--- |
| `-m` / `-M` | Create / don't create the home directory |
| `-d /path` | Home directory path (default `/home/NAME`) |
| `-s /bin/bash` | Login shell |
| `-c "Full Name"` | Comment (GECOS): real name, purpose, ticket number |
| `-u 2001` | Specific UID |
| `-g GROUP` | **Primary** group (must exist) |
| `-G g1,g2` | **Supplementary** groups (must exist) |
| `-e 2027-01-31` | Account **expiry date** |
| `-r` | System account (system UID range; no home by default) |
| `-k /dir` | Alternative skeleton directory |
| `-D` | Show (or change) defaults |

```bash
useradd -D                              # show the defaults (from /etc/default/useradd)
grep -Ev '^#|^$' /etc/login.defs        # show active login.defs settings
```

### 2.2 Typical recipes

```bash
# Human admin user (RHEL: wheel / Ubuntu: sudo)
sudo useradd -m -s /bin/bash -c "Bob Admin" -G wheel bob      # Ubuntu: -G sudo
sudo passwd bob

# Specific UID/GID (shared NFS, container volumes, matching UIDs across servers)
sudo groupadd -g 1050 appgroup
sudo useradd -m -s /bin/bash -u 1050 -g appgroup appuser

# Contractor whose account expires automatically
sudo useradd -m -s /bin/bash -e 2027-01-31 -c "Contractor, ticket OPS-123" labcontractor

# System / service account: no home, no login shell
sudo useradd -r -M -s /usr/sbin/nologin -c "Prometheus Node Exporter" node_exporter
id node_exporter                        # UID below 1000

# Service account that needs a data directory
sudo useradd -r -m -d /var/lib/myapp -s /usr/sbin/nologin myapp
```

### 2.3 `adduser`: the friendly wrapper (Ubuntu)

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| `adduser` | **Just a symlink to `useradd`** (same options, same behavior) | An **interactive** helper script: creates the home, asks for the password and full name, uses `/bin/bash` |
| `adduser alice sudo` | ✗ (not supported) | ✓ adds an existing user to a group |
| Non-interactive use | Use `useradd` | `adduser --disabled-password --gecos "" alice` |

`adduser` is fine for quick **interactive** work on Ubuntu. For **scripts, documentation, Ansible, and the exam**, use `useradd`, because it's predictable across distros.

### 2.4 How `/etc/skel` and the defaults files shape new accounts

- **`/etc/skel/`**: everything in here is **copied** into a new user's home when it's created (`-m`). Put company defaults here (a `.bashrc` snippet, `.vimrc`, a README). It affects **new** users only.
- **`/etc/login.defs`**: UID/GID ranges, `CREATE_HOME`, `HOME_MODE`, `UMASK`, `PASS_MAX_DAYS`/`PASS_MIN_DAYS`/`PASS_WARN_AGE` (password aging **defaults for new users only**), `ENCRYPT_METHOD`, `USERGROUPS_ENAB`.
- **`/etc/default/useradd`**: default shell, home base (`/home`), skel directory, `INACTIVE`, `EXPIRE`.

```bash
ls -la /etc/skel
grep -E '^(PASS_|UID_|UMASK|HOME_MODE|CREATE_HOME|ENCRYPT)' /etc/login.defs
cat /etc/default/useradd
```

### 2.5 Setting up SSH key access for a new user

```bash
sudo install -d -m 0700 -o deploy -g deploy /home/deploy/.ssh
echo "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... deploy@ci" \
  | sudo tee /home/deploy/.ssh/authorized_keys > /dev/null
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 0600 /home/deploy/.ssh/authorized_keys
sudo restorecon -Rv /home/deploy/.ssh        # RHEL: correct SELinux labels (harmless if already right)
```
Or, from the user's own machine: `ssh-copy-id deploy@server` (which needs password login to work once). Permissions matter: see [[File Permissions]] and [[SSH & Tunneling|SSH]].

---

> [!lab] Lab `user-create`: Create a user exactly to spec
> Create group `devs` with GID 3001, then user `jdoe`: UID 2001, full name `Jane Doe`, shell `/bin/bash`, a home directory, supplementary group `devs`. Set a temporary password and force a change at the first login.
>
> ```bash
> lab setup user-create
> lab shell
> lab check user-create
> ```
>
> - [ ] Lab `user-create` passed

**Practice:**

- [ ] Run `sudo useradd labuser` with **no options** on both distros and compare `getent passwd labuser` and `ls -ld /home/labuser`. Delete it with `userdel -r`
- [ ] Create it properly: `sudo useradd -m -s /bin/bash -c "Lab User" labuser`, `sudo passwd labuser`, then `su - labuser`
- [ ] Check `useradd -D`, `/etc/login.defs`, `/etc/default/useradd`, and `ls -la /etc/skel`
- [ ] Add a file to `/etc/skel` (e.g. `README-company.txt`), create a new user, and confirm it was copied. Remove the file afterwards
- [ ] Create a system account: `sudo useradd -r -M -s /usr/sbin/nologin labsvc`, then `id labsvc` (UID < 1000) and `sudo su - labsvc` ("account is currently not available")
- [ ] Create a user with UID `2001`, primary group `appgroup` (GID `1050`), and supplementary group `labteam`; verify with `id`
- [ ] Create `labcontractor` with `-e` set to **yesterday's** date and try `su - labcontractor` (refused: account expired)
- [ ] Change `PASS_MAX_DAYS` in `/etc/login.defs` (lab only), create a new user, and compare `chage -l` for the old and new users. Revert it afterwards
- [ ] Create a new user, check whether it received the freed UID, and look at the orphaned file's owner now (`ls -l`): that's the UID-reuse problem

## 3. Passwords

### 3.1 Setting and changing passwords

```bash
passwd                        # change YOUR OWN password (asks for the current one)
sudo passwd alice             # set someone else's (root isn't asked for the old one)
sudo passwd -S alice          # status: alice PS 2026-11-27 0 99999 7 -1 (PS = password set, LK = locked, NP = none)
sudo passwd -e alice          # expire NOW: must change at next login (same as chage -d 0)
sudo passwd -l alice          # lock the password (adds '!' to the hash)
sudo passwd -u alice          # unlock
```

Non-interactive (scripts and automation):
```bash
echo 'alice:N3w-Strong-Passphrase' | sudo chpasswd                   # works on RHEL and Ubuntu
echo 'N3w-Strong-Passphrase' | sudo passwd --stdin alice            # RHEL only
```

> [!warning] Passwords on the command line end up in shell history
> `echo 'alice:pass' | sudo chpasswd` is saved in `~/.bash_history`. In real use, prefer interactive `passwd`, read the value first with `read -rs PW` (see [[Environment Variables]]), or use config management with vaulted secrets (Ansible's `user` module with a pre-hashed `password:`). **Never** use `useradd -p plaintext`: `-p` expects an already-**hashed** password, and a plaintext value creates a broken account (and exposes the password in `ps`).

> [!note] Password quality checks
> Both distros can enforce complexity via **`pam_pwquality`** (`/etc/security/pwquality.conf`: `minlen`, `dcredit`, `ucredit`, `dictcheck`...). It's enabled on RHEL by default; on Ubuntu, install `libpam-pwquality`. When **root** sets a bad password, `passwd` warns `BAD PASSWORD: ...` but still accepts it. Normal users are refused.

### 3.2 Password aging with `chage` (RHCSA core skill)

```bash
sudo chage -l alice
# Last password change                    : Nov 27, 2026
# Password expires                        : never
# Password inactive                       : never
# Account expires                         : never
# Minimum number of days between password change   : 0
# Maximum number of days between password change   : 99999
# Number of days of warning before password expires : 7
```

| Command | Effect | `/etc/shadow` field |
| :--- | :--- | :--- |
| `chage -M 90 alice` | Password must be changed **every 90 days** | 5 (max) |
| `chage -m 1 alice` | Must wait **1 day** between changes (stops instant reuse tricks) | 4 (min) |
| `chage -W 14 alice` | Warn **14 days** before expiry | 6 |
| `chage -I 7 alice` | Lock the account **7 days after** the password expired (if not changed) | 7 (inactive) |
| `chage -d 0 alice` | **Force a password change at next login** | 3 (last change = 0) |
| `chage -E 2027-01-31 alice` | **Account** expires on that date (login blocked entirely) | 8 |
| `chage -E -1 alice` | Remove the account expiry | 8 |
| `chage alice` | Interactive: asks for each value | — |

```bash
# Typical exam-style task: "alice must change her password every 90 days, warned 7 days before,
# and must change it at first login"
sudo chage -M 90 -W 7 -d 0 alice
sudo chage -l alice
```

> [!important] Password expiry ≠ account expiry
> - **Password expires** (`-M`): the user can still log in, but must **choose a new password** first (and after the `-I` inactive period, gets locked).
> - **Account expires** (`-E`): login is **refused completely**, password or SSH key, regardless of the password.

> [!note] Changing defaults for future users
> `PASS_MAX_DAYS`, `PASS_MIN_DAYS`, and `PASS_WARN_AGE` in `/etc/login.defs` apply to accounts created **afterwards**. Existing users must be changed with `chage`. (An RHCSA task may ask for both: "all new users must…" → `login.defs`; "user X must…" → `chage`.)

### 3.3 Failed-login lockouts (`faillock`)

On **RHEL**, `pam_faillock` locks an account temporarily after repeated wrong passwords (configured in `/etc/security/faillock.conf`). Ubuntu ships it too, but it isn't enabled by default.
```bash
sudo faillock --user alice            # show failed attempts
sudo faillock --user alice --reset    # unlock after too many failures
```
"I'm sure my password is right, but I can't log in" → check `faillock`, `chage -l` (expired?), `passwd -S` (locked?), and the auth log.

---

> [!lab] Lab `user-expiry`: A contractor account with an end date
> The `contractor` account must stop working after 2027-06-30. Its password must be changed every 90 days, with a warning 14 days before.
>
> ```bash
> lab setup user-expiry
> lab shell
> lab check user-expiry
> ```
>
> - [ ] Lab `user-expiry` passed

**Practice:**

- [ ] Run `sudo chage -M 90 -m 1 -W 14 -I 7 labuser`, then `chage -l labuser`, then inspect the line in `sudo getent shadow labuser` and map each field
- [ ] **RHEL:** make 3+ wrong password attempts with `su - labuser`, then check and reset with `faillock`

## 4. Modifying Users: `usermod`

```bash
# Supplementary groups: ALWAYS -aG (append). -G alone REPLACES all supplementary groups!
sudo usermod -aG wheel,docker deploy          # Ubuntu admin group: sudo
sudo gpasswd -d deploy docker                 # remove ONE group membership

# Primary group
sudo usermod -g appgroup appuser

# Shell
sudo usermod -s /bin/bash alice
sudo usermod -s /usr/sbin/nologin legacy-svc   # no interactive login (a service account)

# Comment
sudo usermod -c "Alice Smith, Platform Team" alice

# Home directory: -d sets the path; with -m the contents are MOVED there
sudo usermod -d /home/alice2 -m alice

# Rename the login: -l (the private group and home are NOT renamed automatically)
sudo usermod -l labren -d /home/labren -m labuser
sudo groupmod -n labren labuser               # rename the matching private group too

# Change UID (files in the home dir are updated; files elsewhere are NOT)
sudo usermod -u 2001 alice
sudo find / -xdev -user 1001 -exec chown -h alice {} +   # fix files elsewhere (old UID 1001)

# Account expiry, lock, unlock
sudo usermod -e 2027-01-31 contractor
sudo usermod -L alice     # lock the password
sudo usermod -U alice     # unlock
```

> [!danger] `usermod -G` without `-a` silently removes groups
> `sudo usermod -G docker alice` → alice is now **only** in `docker`, and loses `wheel`/`sudo`, `devops`, and everything else. If you do this to **your own** admin user, you lose sudo. That's why you keep a root session open.

> [!warning] Changes apply at the next login
> Group changes, shell changes, and renames don't affect sessions that are already open. The user must log out and in again. Check with `id` in a new session, or `id alice` (which reads the database, not the session).

> [!note] `usermod` refuses to change a logged-in user
> Renaming, changing the UID, or moving the home fails with `user alice is currently used by process 1234`. Ask the user to log out, or end their session (section 5), first.

**Practice:**

- [ ] Use `sudo passwd -S labuser` before and after setting a password
- [ ] Run `sudo chage -d 0 labuser`, then `su - labuser`: you're forced to change the password
- [ ] Add `labuser` to two groups with `-aG`, then **demonstrate the `-G` trap** with one group, and check `id`
- [ ] Undo it: `sudo usermod -U -e "" -s /bin/bash labuser` (or `chage -E -1`)

---

## 5. Locking, Offboarding, and Deleting

### 5.1 Locking an account: the SSH key trap

> [!danger] `usermod -L` / `passwd -l` does NOT stop SSH key logins
> Locking adds `!` to the password hash in `/etc/shadow`. That blocks **password** login, but with the default `UsePAM yes` in `sshd_config` (RHEL and Ubuntu), **`sshd` still lets alice in with her key** from `~/.ssh/authorized_keys`. Locking the password alone is **not** a lockout.

To **really** block an account immediately, without deleting files or logs:
```bash
sudo usermod -L -e 1 -s /usr/sbin/nologin alice   # lock password + EXPIRE account + no shell
sudo chage -l alice | grep 'Account expires'      # Jan 02, 1970
```
`-e 1` sets the account expiry to day 1 (1970-01-02). PAM checks account expiry for **every** login method, including SSH keys. Setting the shell to `nologin` is an extra layer.

### 5.2 Offboarding checklist (someone leaves the company)

Do this **in order**, and **before** deleting anything:

```bash
U=alice
# 1. Block all new logins
sudo usermod -L -e 1 -s /usr/sbin/nologin "$U"
sudo mv /home/$U/.ssh/authorized_keys /home/$U/.ssh/authorized_keys.revoked 2>/dev/null || true

# 2. End existing sessions and processes
sudo loginctl terminate-user "$U"          # systemd way (logs out every session)
sudo pkill -KILL -u "$U"                   # anything left over

# 3. Remove privileges
sudo gpasswd -d "$U" wheel   2>/dev/null   # RHEL
sudo gpasswd -d "$U" sudo    2>/dev/null   # Ubuntu
sudo grep -rl "$U" /etc/sudoers.d/         # personal sudo rules? (see [[Super User]])

# 4. Stop scheduled and background work
sudo crontab -l -u "$U" && sudo crontab -r -u "$U"     # review the crontab, then remove it
sudo atq | awk -v u="$U" '$NF==u'                       # at jobs
sudo loginctl disable-linger "$U"                       # user services that run without a login

# 5. Find what they own (data handover, shared dirs, scripts run by others)
sudo find / -xdev -user "$U" -not -path "/home/$U/*" -ls 2>/dev/null
```

Beyond the server (often the bigger risk): **rotate shared secrets** they knew (service passwords, API keys, deploy keys), remove them from central identity (AD/IdM/Okta) and from **every** server's authorized_keys (Ansible), disable VPN and cloud console access, and transfer ownership of their cron jobs or scripts that others depend on.

> [!tip] Lock first, delete later
> Many companies **lock** accounts for a retention period (30–90 days) instead of deleting them immediately. This keeps file ownership readable (`ls -l` shows a name, not a number), preserves audit trails, and allows a data handover. Delete after the retention period, per policy.

### 5.3 Deleting accounts: `userdel`

```bash
sudo userdel alice           # remove the account; KEEP /home/alice and the mail spool (files become owned by a bare UID)
sudo userdel -r alice        # remove the account AND /home/alice AND /var/spool/mail/alice
sudo userdel -f alice        # force, even if logged in (avoid; end the sessions first)
```
- `userdel -r` deletes **only** the home directory and mail spool. Files elsewhere (`/srv`, `/tmp`, `/var/www`) remain, owned by the old UID.
- The user's **private group** is removed too (if no one else uses it as a primary group).

**Orphaned files and UID reuse (a security issue):**
```bash
sudo find / -xdev \( -nouser -o -nogroup \) -ls 2>/dev/null   # files whose owner/group no longer exists
```
If a **new** user later gets the **same UID** (e.g. 1001 is free again, and useradd picks the next free number), they automatically **own** all of the old user's leftover files. Before deleting: hand over or `chown` the files, archive them, or remove them. Many orgs never reuse UIDs (set them explicitly, or manage them centrally).

---

> [!lab] Lab `user-offboard`: Offboard a user without losing their work
> `leaver` has left. Block every way in (password and SSH keys), stop their running processes, remove their crontab, and hand `/srv/projects` to `manager`. Keep the account and home for now.
>
> ```bash
> lab setup user-offboard
> lab shell
> lab check user-offboard
> ```
>
> - [ ] Lab `user-offboard` passed

**Practice:**

- [ ] Change a UID with `usermod -u`, create a file outside the home first, and find the orphan with `find / -xdev -nouser`
- [ ] `sudo usermod -L labuser` → is key login **still** possible? (yes, with `UsePAM yes`). Check `sudo sshd -T | grep usepam`
- [ ] Create a file owned by `labuser` in `/tmp`, then `sudo userdel -r labuser`, and find the orphan with `find / -xdev \( -nouser -o -nogroup \)`

## 6. Groups (the Commands You Need)

```bash
sudo groupadd labteam                     # create
sudo groupadd -g 3000 sysadmins           # with a specific GID
sudo groupadd -r svcgroup                 # system group
sudo groupmod -n newname labteam          # rename
sudo groupmod -g 3001 sysadmins           # change the GID (files keep the OLD GID; fix with find/chgrp)
sudo groupdel labteam                     # delete (fails if it's someone's PRIMARY group)

sudo gpasswd -a alice sysadmins           # add one user (like usermod -aG)
sudo gpasswd -d alice sysadmins           # remove one user
sudo gpasswd -M alice,bob sysadmins       # SET the full member list
getent group sysadmins                    # members
groups alice                              # alice's groups
```
Primary vs. supplementary groups, `newgrp`, and how group membership affects file access are covered in [[Users and Groups]] and [[File Permissions]].

**Practice:**

- [ ] `groupadd`, `groupmod -n`, `gpasswd -a/-d/-M`, `groupdel`; try deleting a group that's someone's primary group

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `useradd` creates home by default | **Yes** | **No** (needs `-m`) |
| `useradd` default shell | `/bin/bash` | **`/bin/sh`** |
| `adduser` | Symlink to `useradd` | Interactive Perl wrapper |
| New home mode | `700` | `750` |
| System UID range | `201–999` | `100–999` |
| Admin group | `wheel` | `sudo` |
| `/etc/shadow` | `000 root:root` | `640 root:shadow` |
| Default password hash | `$6$` (SHA-512) on RHEL 9 and 10; check `ENCRYPT_METHOD` | `$y$` (yescrypt) on current releases |
| `passwd --stdin` | ✓ | ✗ (use `chpasswd`) |
| Password quality | `pam_pwquality` active | Install `libpam-pwquality` |
| Failed-login lockout | `pam_faillock` enabled (`faillock`) | Available, not enabled by default |
| nologin shell | `/sbin/nologin` (= `/usr/sbin/nologin`) | `/usr/sbin/nologin` |
| Auth log | `/var/log/secure` | `/var/log/auth.log` |
| Central identity | **SSSD + IdM/FreeIPA** or AD (`realm join`) | SSSD + AD/LDAP (`realm join`) |

**Practice:**

- [ ] **Ubuntu:** try `sudo adduser labuser2` (interactive), and compare it with `useradd`
- [ ] Change the shell to `/usr/sbin/nologin` and back
- [ ] `sudo usermod -e 1 labuser` → try key login again (refused). Read the reason in `/var/log/secure` / `/var/log/auth.log`

---

## 8. What You Will Run Into at Work (Legacy & Enterprise Realities)

- **`/usr/sbin/nologin` vs. `/bin/false`.** Both block interactive logins when set as the shell. `nologin` prints `This account is currently not available.` (custom text via `/etc/nologin.txt`); `/bin/false` just exits silently. You'll see `/bin/false` on older systems and in containers. Note: a nologin shell doesn't block **all** access. SFTP-only setups, port forwarding, and services using the account still work unless configured otherwise in `sshd_config`.
- **`/etc/nologin`.** While that file **exists**, **only root** can log in (everyone else sees its content). It's used during maintenance, and systemd creates `/run/nologin` during shutdown.
- **Centralized identity.** In larger companies, people's accounts **aren't** created with `useradd`. They come from **Active Directory, FreeIPA / Red Hat IdM, LDAP, or Okta**, resolved via **SSSD** (`/etc/nsswitch.conf`, `/etc/sssd/sssd.conf`). Local `useradd` is then for **service accounts** and **break-glass** admin accounts. Use `getent passwd user` to see both, and `id user@domain` for AD users.
- **Cloud-init and Ansible.** On cloud VMs, the initial user (`ubuntu`, `ec2-user`, `cloud-user`) and SSH keys are injected at first boot by **cloud-init** (`/etc/cloud/cloud.cfg`, user-data). Ongoing user management is done declaratively, e.g. Ansible's `ansible.builtin.user` and `ansible.posix.authorized_key` modules, so adding or removing a person is a code change, applied to every server.
- **Shared accounts** (`admin`, `support`) used by several people are an audit finding: no accountability. Give each person their own account + sudo.
- **Last login information.** `last` (from `/var/log/wtmp`), `lastb` (failed logins), and `lastlog` (last login per user) help in audits ("which accounts haven't been used in 90 days?"). Newer releases are replacing `lastlog` with `lastlog2`, so check which you have.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Editing `/etc/passwd` / `/etc/shadow` by hand | `useradd`/`usermod`/`chage`, or `vipw`/`vigr` | Locking, validation, no corrupted files |
| `useradd -p 'plaintext'` | `passwd`, `chpasswd`, or a pre-hashed value from `openssl passwd -6` / Ansible `password_hash` | `-p` needs a hash; plaintext breaks the login and leaks |
| `passwd -l` as "offboarding" | `usermod -L -e 1 -s nologin` + revoke keys + kill sessions + central deprovisioning | Keys bypass password locks |
| Shared admin accounts | Personal accounts + sudo + central identity + MFA | Accountability, compliance |
| Per-server manual users | Ansible/cloud-init, or SSSD with IdM/AD | Consistent, auditable, instant offboarding everywhere |
| Packages creating service users with `useradd` in scripts | **`systemd-sysusers`** (`/usr/lib/sysusers.d/*.conf`) and `DynamicUser=yes` in units | Declarative, reproducible service accounts (Advanced A3) |
| Long-lived static passwords | SSH keys or certificates, MFA, password managers, shorter-lived credentials | Fewer reusable secrets |
| Forced 30-day password rotation everywhere | Modern guidance (e.g. NIST SP 800-63B) favours long passwords + MFA and changes **on compromise**; many orgs still require periodic rotation by policy | Rotation alone tends to produce weak, predictable passwords. Follow your org's policy, and the exam's instructions |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`useradd alice` on Ubuntu without `-m -s /bin/bash`**: no home, `/bin/sh` shell.
> 2. **`usermod -G` instead of `-aG`**: all other groups lost (possibly including your sudo).
> 3. **Forgetting to set a password**: the account exists but can't log in.
> 4. **Passwords in shell history** via `echo ... | chpasswd`, or worse, `useradd -p plaintext`.
> 5. **Thinking `usermod -L` locks someone out completely**: SSH keys still work.
> 6. **Confusing password expiry (`-M`) with account expiry (`-E`).**
> 7. **Setting `login.defs` aging and expecting existing users to change.**
> 8. **Renaming a user and forgetting the group and home** (`groupmod -n`, `usermod -d -m`).
> 9. **Changing a UID or GID** and leaving files outside the home with the old number.
> 10. **`userdel -r` without first checking for files elsewhere** and without a handover.
> 11. **`grep /etc/passwd` instead of `getent passwd`** on SSSD/LDAP systems.
> 12. **Not verifying** after each change (`id`, `getent`, `chage -l`).

**Practice:**

- [ ] Use `chpasswd` to set a password, then look at `history | tail` and see why that's a risk
- [ ] Rename `labuser` → `labren` including home and group (`usermod -l ... -d ... -m` + `groupmod -n`), then verify everything with `id`, `getent`, and `ls -ld /home/*`

---

## 11. Self-Check Questions

> [!question]- 1. What does each field in `/etc/passwd` mean?
> name : x (password in shadow) : UID : primary GID : comment (GECOS) : home directory : login shell.

> [!question]- 2. What's the difference between `useradd alice` on RHEL and on Ubuntu?
> RHEL creates the home directory and uses `/bin/bash`. Ubuntu creates no home (needs `-m`) and uses `/bin/sh`. Always pass `-m -s /bin/bash` to be safe.

> [!question]- 3. How do you create a system account for a service, with no home and no login?
> `useradd -r -M -s /usr/sbin/nologin svcname`.

> [!question]- 4. How do you add alice to the `docker` group without removing her other groups?
> `usermod -aG docker alice` (or `gpasswd -a alice docker`).

> [!question]- 5. How do you force a user to change their password at the next login?
> `chage -d 0 user` (or `passwd -e user`).

> [!question]- 6. How do you make a password expire every 60 days with a 7-day warning?
> `chage -M 60 -W 7 user`.

> [!question]- 7. What's the difference between `chage -M` and `chage -E`?
> `-M` sets the maximum password age (the user must change the password). `-E` sets an account expiry date (all logins refused after it).

> [!question]- 8. You changed `PASS_MAX_DAYS` in `/etc/login.defs`. Why didn't existing users' settings change?
> `login.defs` only applies to accounts created afterwards. Use `chage` for existing users.

> [!question]- 9. Why doesn't `usermod -L alice` stop her from logging in with an SSH key, and what does?
> Locking only invalidates the password hash; with `UsePAM yes`, key logins don't check it. Setting the account expiry (`usermod -e 1`) is enforced by PAM for all login methods.

> [!question]- 10. What does `userdel -r` remove, and what does it leave behind?
> The account, the home directory, and the mail spool. Files owned by the user elsewhere on the system remain, owned by the bare UID.

> [!question]- 11. Why are orphaned files a security risk?
> If the UID is reused for a new account, that user automatically owns the old files.

> [!question]- 12. You renamed a user with `usermod -l`. What else should you change?
> The home directory (`usermod -d /home/new -m`) and the private group (`groupmod -n`).

> [!question]- 13. Why use `getent passwd alice` instead of `grep alice /etc/passwd`?
> `getent` queries all configured sources (local files and LDAP/AD via SSSD); grep only sees local accounts.

> [!question]- 14. How do you set a password non-interactively on both RHEL and Ubuntu?
> `echo 'user:password' | sudo chpasswd` (RHEL also has `passwd --stdin`), keeping in mind the shell-history risk.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Hashing, bulk operations, declarative service users, and integration details.

### A1. Password hashes

```text
$6$saltsalt$hash...      SHA-512 crypt (RHEL 9 and 10 default; ENCRYPT_METHOD SHA512)
$y$j9T$salt$hash...      yescrypt (Ubuntu 22.04+, Fedora; memory-hard, preferred today)
$1$...                   MD5 crypt (legacy, insecure)
!  or  !!  prefix        locked / never set (RHEL shows '!!' for accounts created without a password)
*                        no password login possible (typical for system accounts)
```
Generate a hash for automation: `openssl passwd -6` (SHA-512) or `mkpasswd -m yescrypt` (Ubuntu, package `whois`). Pass the result to `useradd -p '<hash>'` or Ansible's `password:`. Quote it: the `$` signs would otherwise be expanded by the shell. Hashes are only as strong as the password, and leaked `/etc/shadow` files get cracked offline, which is why `/etc/shadow` is so restricted.

### A2. Bulk user creation

```bash
# newusers reads passwd-format lines (with plaintext passwords!) and creates accounts in one go
sudo newusers users.txt           # lines like: u1:Pass1:2001:2001:User One:/home/u1:/bin/bash
# or a loop
while IFS=, read -r user name; do
  sudo useradd -m -s /bin/bash -c "$name" "$user" && sudo chage -d 0 "$user"
done < users.csv
```
Protect and delete any file containing plaintext passwords afterwards. For anything ongoing, use Ansible.

### A3. Declarative service accounts: `systemd-sysusers` and `DynamicUser`

```ini
# /etc/sysusers.d/myapp.conf
u myapp - "My App service" /var/lib/myapp /usr/sbin/nologin
g myapp-readers -
m alice myapp-readers
```
`sudo systemd-sysusers` creates whatever is missing. Packages on modern RHEL and Fedora ship their accounts this way (`ls /usr/lib/sysusers.d/`). For services that don't need a persistent identity, `DynamicUser=yes` in the unit allocates a temporary UID at start, combined with `StateDirectory=` for owned storage (see [[File Permissions]] Advanced A7).

### A4. Non-standard home locations and SELinux (RHEL)

If homes live outside `/home` (e.g. `/srv/home/alice`), SELinux labels must match the home-directory policy, or SSH key logins and other access fail:
```bash
sudo semanage fcontext -a -e /home /srv/home      # "label /srv/home like /home"
sudo restorecon -Rv /srv/home
sudo useradd -m -d /srv/home/alice alice
ls -Zd /srv/home/alice                            # user_home_dir_t
```

### A5. Joining a directory (SSSD) in brief

```bash
sudo dnf install sssd realmd adcli oddjob oddjob-mkhomedir      # RHEL (Ubuntu: apt install sssd realmd adcli ...)
sudo realm discover corp.example.com
sudo realm join corp.example.com -U admin_user
sudo realm permit -g linux-admins@corp.example.com              # only this AD group may log in
id alice@corp.example.com
```
Homes are created on first login (`pam_mkhomedir` / `oddjob-mkhomedir`). Sudo rules can come from AD/IdM. For FreeIPA/IdM: `ipa-client-install`. You'll meet this in most enterprise environments.

### A6. Restricting who can log in

- `sshd_config`: `AllowGroups ssh-users admins` / `DenyUsers ...` / `Match User ... ForceCommand internal-sftp` (SFTP-only accounts with `ChrootDirectory`). See [[SSH & Tunneling|SSH]].
- PAM `pam_access` (`/etc/security/access.conf`): rules like `-:ALL EXCEPT wheel:ALL` restrict logins by group and origin.
- `pam_time` (`/etc/security/time.conf`): login hours.
- `pam_limits` (`/etc/security/limits.conf` + `limits.d/`): max processes, open files, and logins per user.

### A7. Auditing accounts

```bash
awk -F: '$3 == 0 {print $1}' /etc/passwd                 # UID 0 accounts other than root = red flag
sudo awk -F: '($2 == "" ) {print $1}' /etc/shadow         # empty passwords = red flag
awk -F: '$3 >= 1000 && $7 !~ /nologin|false/ {print $1, $7}' /etc/passwd   # human-ish accounts with shells
sudo lastlog -b 90 2>/dev/null                            # not logged in for 90+ days (if lastlog exists)
sudo ausearch -m ADD_USER,DEL_USER,USER_MGMT -ts today    # account changes (auditd, RHEL)
```
CIS benchmarks and OpenSCAP profiles (RHEL: `oscap`) automate these checks.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Create a user (portable) | `sudo useradd -m -s /bin/bash -c "Name" user` + `sudo passwd user` |
| With UID / groups / expiry | `-u 2001` · `-g primary -G g1,g2` · `-e 2027-01-31` |
| Service account | `sudo useradd -r -M -s /usr/sbin/nologin svc` |
| Show defaults | `useradd -D` · `/etc/login.defs` · `/etc/skel` |
| Set password | `sudo passwd user` · scripts: `echo 'user:pw' \| sudo chpasswd` |
| Password status | `sudo passwd -S user` |
| Aging info | `sudo chage -l user` |
| Max age / warn / min / inactive | `chage -M 90 -W 7 -m 1 -I 7 user` |
| Force change at next login | `sudo chage -d 0 user` |
| Account expiry / remove | `sudo chage -E 2027-01-31 user` · `chage -E -1 user` |
| Add to groups | `sudo usermod -aG g1,g2 user` (**-a!**) · remove: `gpasswd -d user g` |
| Change shell / comment | `usermod -s /bin/bash user` · `usermod -c "..." user` |
| Rename user (+home, +group) | `usermod -l new -d /home/new -m old` + `groupmod -n new old` |
| Lock fully | `sudo usermod -L -e 1 -s /usr/sbin/nologin user` |
| Unlock | `sudo usermod -U -e "" -s /bin/bash user` |
| Kill sessions | `sudo loginctl terminate-user user` · `sudo pkill -KILL -u user` |
| Delete (keep / remove home) | `sudo userdel user` · `sudo userdel -r user` |
| Orphaned files | `sudo find / -xdev \( -nouser -o -nogroup \)` |
| Groups | `groupadd [-g GID] g` · `groupmod -n new old` · `groupdel g` · `gpasswd -a/-d user g` |
| Look up | `id user` · `getent passwd user` · `getent group g` |
| Failed-login lock (RHEL) | `sudo faillock --user user [--reset]` |

---

## Connections
- **Parent:** [[08 - User Management]]
- **Sibling Sub-Nodes:** [[Users and Groups]], [[Managing Permissions]]
- **Related Spine Notes:** [[Super User]], [[File Permissions]], [[SSH & Tunneling|SSH]], [[Authentication Logs]]
