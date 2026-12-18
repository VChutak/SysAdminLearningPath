---
title: "Managing Permissions"
parent: "[[08 - User Management]]"
status: sub-node
difficulty: medium
tags: [devops, linux, permissions, sudoers, acl, pam, limits, capabilities, security, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Managing Permissions (User-Level Access Control: `sudoers`, ACLs, Resource Limits & PAM)

**Parent:** [[08 - User Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> [[File Permissions]] covers `chmod`/`chown` on individual files, and [[Super User]] covers how `sudo` and root work. This note is about **designing access for people and services**: deciding **who** may do **what**, then implementing it with **groups as roles**, **delegated privileges** (`sudoers`, polkit), **fine-grained file access** (ACLs), **resource limits** (`limits.d`, systemd, disk quotas), and **login policy** (PAM, SSH). The guiding principles are **least privilege**, **roles instead of per-person rules**, and **everything auditable**.

> [!abstract] What you will be able to do after this note
> - Turn a set of job roles into **groups** and map each to the right permissions
> - Write **safe** role-based `sudoers` drop-ins, and avoid the rules that secretly grant root
> - Use **ACLs** to give several users or services different access to the same data, including future files
> - Use **polkit** to let a group manage one service without sudo
> - Set **resource limits** for users and services (open files, processes, memory, disk quotas)
> - Understand **PAM** well enough to read it, and change it safely (RHEL `authselect`, Ubuntu `pam-auth-update`)
> - Restrict **who can log in** via SSH and PAM
> - Audit "who can do what" on a server

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure superuser access*; *diagnose and correct file permission problems* (set-GID collaboration directories are the usual example; the separate set-GID objective was dropped in RHEL 10); *manage default file permissions*; SSH access configuration. ACLs and quotas appear in Red Hat's courses and earlier exam versions |
> | **CompTIA Linux+ (XK0-006)** | **2.3** Processes and jobs; **3.1** Authentication, authorization, accounting; **3.3** OS hardening. Topics: Security domain: sudo, PAM, ACLs, `ulimit`, least privilege, hardening |
> | **LPIC-1 (v5.0)** | **104.5** Manage file permissions and ownership; **110.1** Perform security administration tasks. Topics: `chmod`, `chown`, `chgrp`, special bits; sudo, `ulimit`, finding SUID/SGID files |
> | **LFCS** | Users and Groups: Configure user resource limits; Essential Commands: Determine application and service specific constraints; Users and Groups: Create and manage local user and group accounts |

> [!danger] Safety rule
> This note edits **sudo, PAM, and SSH**, the systems that let you log in and become root. On your lab VMs: take a **snapshot** first, keep a **second root session open** (`sudo -i`), and test changes from a **new** session before closing the old one.

---

## 0. Set Up the Lab Scenario

We'll implement access for a small team around an app called **orders-api**:

| Role (group) | Members | Needs |
| :--- | :--- | :--- |
| `platform-sre` | `labsre` | Full admin |
| `app-devs` | `labdev` | Restart/check **only** orders-api, read its logs, deploy to `/srv/orders` |
| `auditors` | `labaudit` | **Read-only** logs and config, nothing else |
| (service) `orders` | — | Runs the app; writes `/srv/orders/data` |

```bash
for g in platform-sre app-devs auditors; do sudo groupadd "$g"; done
sudo useradd -m -s /bin/bash -G platform-sre labsre
sudo useradd -m -s /bin/bash -G app-devs     labdev
sudo useradd -m -s /bin/bash -G auditors     labaudit
for u in labsre labdev labaudit; do echo "$u:Lab123!" | sudo chpasswd; done
sudo useradd -r -M -s /usr/sbin/nologin orders

# A dummy service to manage
sudo tee /etc/systemd/system/orders-api.service > /dev/null <<'EOF'
[Unit]
Description=Lab orders-api (dummy)
[Service]
User=orders
ExecStart=/usr/bin/sleep infinity
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now orders-api
sudo mkdir -p /srv/orders/{app,data}
```
Cleanup at the end: `sudo systemctl disable --now orders-api; sudo rm /etc/systemd/system/orders-api.service`, remove the users, groups, the `/etc/sudoers.d/` file, and `/srv/orders`.

**Practice:**

Use the lab scenario from section 0 on **both** VMs.

- [ ] **(Lab only!)** Temporarily allow `labdev` `/usr/bin/systemctl *` and prove escalation via `sudo systemctl edit --full orders-api` (change `User=` to root and `ExecStart=` to something visible). Then **remove** the rule and restore the unit
- [ ] Add `AllowGroups platform-sre app-devs auditors <your-group>` in an sshd drop-in, test `ssh labaudit@localhost` (allowed) and a user outside those groups (denied), then remove it

---

## 1. Access Design: Roles First, Tools Second

> [!model] Mental model: design roles first, then pick the tool for each kind of access
> Start from who needs to do what, turn each job role into a **group**, and only then choose a mechanism per kind of access: file permissions and ACLs for data, `sudoers` for commands as root, polkit for actions like managing one service, limits for resources, PAM for who may log in. Granting to groups, not people, means onboarding and offboarding is one `usermod` away.

```layers
title: From people to permissions
people | alice, bob, the backup service account
roles as groups | webadmins, dbreaders, backup
file modes and ACLs | data ;; sudoers.d | commands as root ;; polkit | one service ;; limits, PAM | resources, logins
```

The process experienced admins follow:

1. **List the roles** (not the people): SRE, developer, auditor, backup, CI/CD, monitoring.
2. **List what each role needs**: specific commands, files, services, and login methods.
3. **Create one group per role** and add people to groups. Never write rules for individual people unless unavoidable.
4. **Pick the right mechanism** for each need:

| Need | Best tool | Notes |
| :--- | :--- | :--- |
| Read/write a set of files or directories | **Group ownership + SGID dir** ([[File Permissions]]) or **ACLs** (section 3) | No root involved at all |
| Read logs | **`systemd-journal`** / **`adm`** group, or ACLs on log dirs | Avoid sudo for this (section 2.3) |
| Start/stop/restart specific services | **polkit rule** (section 4) or a narrow **sudo** rule | |
| Run specific admin commands | **sudo** rule with exact paths and arguments (section 2) | |
| Edit specific root-owned config files | **`sudoedit`** rule, or group-writable file + validation | Never `sudo vim` |
| Act as a service account | `sudo -u svc` rule (`(svc)` in sudoers) | |
| Full admin | `wheel` (RHEL) / `sudo` (Ubuntu), or an SRE group with `ALL` | Few people; MFA; audited |
| Who may log in at all | **SSH `AllowGroups`** + PAM `pam_access` (section 7) | |
| How much they may consume | `limits.d`, systemd slices, disk quotas (section 5) | |

5. **Test as each role** (`sudo -iu labdev`), and **document** it (a table like the one in section 0 is the documentation).
6. **Review regularly**: group memberships, sudo rules, and ACLs drift over time.

**Practice:**

- [ ] Write the role table for a real or imaginary team in Obsidian (roles → needs → mechanism, as in section 1)
- [ ] Run the audit commands in section 8 and write a short "access report" for your VM

---

## 2. Role-Based Privilege Delegation with `sudoers.d`

Rules go in **drop-in files** in `/etc/sudoers.d/`, **edited with `visudo`**. The syntax, file-naming rules (no dots in names!), and "last match wins" are covered in [[Super User]].

### 2.1 The lab policy

```bash
sudo visudo -f /etc/sudoers.d/20-orders-roles
```
```sudoers
# /etc/sudoers.d/20-orders-roles  (validate: sudo visudo -cf /etc/sudoers.d/20-orders-roles)

# --- Command aliases: exact commands and arguments ---
Cmnd_Alias ORDERS_SVC = /usr/bin/systemctl restart orders-api, \
                        /usr/bin/systemctl start orders-api, \
                        /usr/bin/systemctl stop orders-api, \
                        /usr/bin/systemctl --no-pager status orders-api

Cmnd_Alias ORDERS_CFG = sudoedit /etc/orders/orders.conf

# --- Platform SREs: full admin, password required, shorter credential cache ---
Defaults:%platform-sre timestamp_timeout=5
%platform-sre ALL=(ALL:ALL) ALL

# --- Developers: only their service, plus editing its config safely ---
%app-devs ALL=(root) NOPASSWD: ORDERS_SVC
%app-devs ALL=(root) ORDERS_CFG

# --- Backup agent: pg_dump strictly as the postgres user ---
# backup-agent ALL=(postgres) NOPASSWD: /usr/bin/pg_dump
```
```bash
sudo visudo -c                       # check everything
sudo -l -U labdev                    # what labdev may do
sudo -iu labdev                      # become labdev and test:
sudo systemctl restart orders-api    #   ✓ allowed
sudo systemctl restart sshd          #   ✗ "Sorry, user labdev is not allowed to execute ..."
exit
```

### 2.2 Rules that secretly grant root

> [!danger] Always use full paths and exact arguments, and know what each command can do
> | Rule | Why it's effectively root |
> | :--- | :--- |
> | `/usr/bin/systemctl *` | `systemctl edit --full sshd` or `systemctl set-environment` → run arbitrary code as root; `systemctl link /tmp/evil.service` |
> | `/usr/bin/vim /etc/app.conf` | `:!bash` → root shell. Use **`sudoedit /etc/app.conf`** instead |
> | `/usr/bin/less`, `more`, `man`, `journalctl`, `systemctl status` (paged output) | The **pager** allows `!bash` (see 2.3) |
> | `/usr/bin/find`, `awk`, `tar`, `zip`, `rsync`, `git`, `python3`, `perl` | All can run commands or overwrite any file (see [GTFOBins](https://gtfobins.github.io/)) |
> | `/usr/bin/cp`, `mv`, `tee`, `chmod`, `chown` | Overwrite `/etc/sudoers` or `/etc/shadow` → root |
> | `/usr/bin/docker`, `podman` (rootful), `kubectl` with admin rights | Mount the host filesystem → root |
> | Any script **writable by the user** (`/home/labdev/deploy.sh`) | The user edits the script, then runs it as root |
> | `ALL, !/bin/bash` (deny-list) | Copy or rename bash and run it. Deny-lists don't work |
>
> Scripts you allow via sudo must be **root-owned, not writable by others**, in a root-owned directory, and must not trust user input or `$PATH`.

### 2.3 Pagers: the hidden escape

`sudo journalctl ...` and `sudo systemctl status ...` display output through **`less`**, and inside `less`, typing `!bash` starts a shell **as root**.
- **Modern systemd** (≥ 247; RHEL 9 and current Ubuntu) switches the pager into a **secure mode** automatically when run via sudo, which blocks this. **Older systemd** (e.g. RHEL 8 before patches; CVE-2023-26604) does not.
- Defense in depth: include **`--no-pager`** in the allowed command (as in the lab policy), or tag rules with **`NOEXEC:`** (`%app-devs ALL=(root) NOPASSWD:NOEXEC: ORDERS_SVC`), which stops allowed programs from launching other programs.
- Best for logs: **don't use sudo at all**. Give read access via the **`systemd-journal`** group (the whole journal) or ACLs on specific log directories (section 3). For per-service journal access without exposing all logs, ship logs to a central system with per-team access.

### 2.4 Where sudo rules come from in companies

In environments joined to **FreeIPA/IdM** or **Active Directory**, sudo rules are often stored **centrally** and delivered by SSSD (`sudoers: files sss` in `nsswitch.conf`). `sudo -l` shows them, but they're **not** in `/etc/sudoers.d/`. Manage them in the directory (`ipa sudorule-add ...`), not on the host.

**Practice:**

- [ ] Create `/etc/sudoers.d/20-orders-roles` from section 2.1 with `visudo -f`, validate it, and check `sudo -l -U labdev`
- [ ] As `labdev`: restart `orders-api` (allowed), restart `sshd`/`ssh` (denied), and run `sudoedit /etc/orders/orders.conf` (create the dir first as root)
- [ ] Check the systemd version (`systemctl --version`) and test whether `sudo journalctl` allows `!bash` in the pager on each distro
- [ ] Set `MemoryMax=50M` on `orders-api` and check `systemctl status orders-api` (memory line)

---

## 3. Fine-Grained File Access with ACLs: Scenarios

The mechanics of ACLs (`getfacl`, `setfacl`, the mask, default ACLs) are covered in [[File Permissions]] section 8. Here's how to **apply** them to role problems.

### 3.1 Several services or roles need different access to one directory

Standard permissions allow one owner and one group. ACLs let you add more:
```bash
# orders service writes data; devs read it; auditors read it; others nothing
sudo chown orders:orders /srv/orders/data
sudo chmod 2750 /srv/orders/data
sudo setfacl -m g:app-devs:rX -m g:auditors:rX /srv/orders/data
sudo setfacl -d -m g:app-devs:rX,g:auditors:rX /srv/orders/data         # future files too (default ACL)
getfacl /srv/orders/data
```

### 3.2 A log shipper needs to read logs it doesn't own

```bash
# Promtail / Fluent Bit / Vector running as its own user needs to read nginx logs
sudo setfacl -R -m u:promtail:rX /var/log/nginx           # existing files + traverse dirs
sudo setfacl -d -m u:promtail:r  /var/log/nginx           # files created later (logrotate)
```
Alternatives that are often simpler:
- **Ubuntu:** nginx logs are `www-data:adm 640`, so just add the shipper to the **`adm`** group
- **Both:** read from the **journal** (`systemd-journal` group) where possible
- Check that **logrotate**'s `create` mode (e.g. `create 0640 nginx adm`) doesn't fight your ACL: the ACL **mask** is computed from the group bits of that mode

### 3.3 A shared team directory with group-editable files regardless of umask

```bash
sudo mkdir -p /srv/orders/app
sudo chown root:app-devs /srv/orders/app
sudo chmod 2770 /srv/orders/app                               # SGID: new files get group app-devs
sudo setfacl -m g:app-devs:rwX -m d:g:app-devs:rwX /srv/orders/app   # group always gets rw on new files
sudo setfacl -m g:auditors:rX -m d:g:auditors:rX /srv/orders/app     # auditors read-only
```
This is the classic RHCSA collaboration setup, made robust against users with a `022` umask (see [[File Permissions]] section 6).

### 3.4 ACL housekeeping

```bash
getfacl -R /srv/orders > /root/orders-acls.txt     # back up ACLs
sudo setfacl --restore=/root/orders-acls.txt        # restore them
sudo setfacl -x g:auditors /srv/orders/app          # remove one entry
sudo setfacl -k /srv/orders/app                     # remove only DEFAULT ACLs
sudo setfacl -b /srv/orders/app                     # remove ALL ACL entries
find /srv -type d -exec sh -c 'getfacl -s "$1" 2>/dev/null' _ {} \;   # list only paths that have ACLs
```
Remember: `cp -a`, `tar --acls`, and `rsync -A` are needed to keep ACLs when copying or archiving (see [[Copying and Renaming]], [[Archiving and Compressing]]).

**Practice:**

- [ ] Create a file as `labdev` with `umask 022` in `/srv/orders/app` and verify the group still has `rw` (default ACL) with `getfacl`
- [ ] `chmod g-w` a file with ACLs, watch `#effective` in `getfacl`, then fix the mask
- [ ] Back up the ACLs with `getfacl -R`, remove them with `setfacl -b -R`, and restore them

---

## 4. polkit: Letting a Group Manage One Service Without sudo

When a normal user runs `systemctl restart orders-api` **without** sudo, systemd asks **polkit** whether that's allowed. By default, you get an authentication prompt (for admins) or a refusal:
```text
==== AUTHENTICATING FOR org.freedesktop.systemd1.manage-units ====
Authentication is required to restart 'orders-api.service'.
```
A polkit rule can allow **one group** to manage **one unit**, which is cleaner than sudo (no root shell involved, no pager issues):

```bash
sudo tee /etc/polkit-1/rules.d/50-orders-api.rules > /dev/null <<'EOF'
polkit.addRule(function(action, subject) {
    if (action.id == "org.freedesktop.systemd1.manage-units" &&
        action.lookup("unit") == "orders-api.service" &&
        subject.isInGroup("app-devs")) {
        var verb = action.lookup("verb");
        if (verb == "start" || verb == "stop" || verb == "restart") {
            return polkit.Result.YES;
        }
    }
});
EOF
sudo -iu labdev
systemctl restart orders-api        # ✓ no sudo, no password
systemctl restart sshd              # ✗ asks for authentication
exit
```
- Rules are JavaScript files in `/etc/polkit-1/rules.d/` (vendor rules in `/usr/share/polkit-1/rules.d/`), and they're picked up automatically.
- `pkaction | grep systemd` lists actions; `pkaction --action-id org.freedesktop.systemd1.manage-units --verbose` shows details.
- The same mechanism controls `timedatectl`, `hostnamectl`, `nmcli`, `loginctl` (power off/reboot), and `udisksctl` (mounting).
- On RHEL, members of **`wheel`** are treated as polkit administrators (they're asked for **their own** password), and on Ubuntu, members of **`sudo`**.

**Practice:**

- [ ] Add the rule from section 4, and as `labdev` run `systemctl restart orders-api` without sudo (works) and `systemctl restart sshd` (prompt/denied)
- [ ] Explore with `pkaction | grep -i systemd` and `pkaction --verbose --action-id org.freedesktop.systemd1.manage-units`

---

## 5. Resource Limits

### 5.1 Session limits: `/etc/security/limits.conf` and `limits.d/`

These are applied by **`pam_limits`** when a session starts (SSH, console, `su`, `sudo`, cron), not to systemd services:

```conf
# /etc/security/limits.d/90-orders.conf
# <domain>      <type>  <item>    <value>
@app-devs       soft    nproc     2048        # '@' = a group
@app-devs       hard    nproc     4096
labdev          soft    nofile    8192
labdev          hard    nofile    16384
*               hard    core      0           # no core dumps for everyone... except root (see note)
root            hard    core      0           # '*' does NOT match root: list root explicitly
```

| Item | Meaning |
| :--- | :--- |
| `nofile` | Max **open files** (incl. sockets): "Too many open files" errors |
| `nproc` | Max **processes/threads** for the user: fork bombs, "Resource temporarily unavailable" |
| `core` | Max core-dump size (0 = none) |
| `memlock` | Locked memory (databases, some security tools) |
| `maxlogins` / `maxsyslogins` | Concurrent logins per user / system-wide |
| `as`, `data`, `stack`, `cpu`, `fsize`, `priority`, `nice` | Address space, sizes, CPU time, max file size, scheduling |

- **soft** = the default value; the user can **raise** it up to the **hard** limit (`ulimit -n 16384`).
- **hard** = the ceiling; only root can raise it.
- Files in `limits.d/` are read in alphabetical order, after `limits.conf`; later entries override earlier ones for the same domain and item.
- Older RHEL releases ship `/etc/security/limits.d/20-nproc.conf` (`* soft nproc 4096`, `root soft nproc unlimited`). That's a common surprise when a user hits 4096 threads.

Check limits:
```bash
ulimit -a              # all soft limits of the current shell
ulimit -Sn; ulimit -Hn # soft / hard open files
cat /proc/$(pgrep -o -u orders sleep)/limits     # limits of a RUNNING process (the real truth)
prlimit --pid <PID>                              # same, and can change them live (as root)
sudo -iu labdev bash -c 'ulimit -n'              # check a user's session after a new login
```

### 5.2 Services: systemd ignores `limits.conf`

Daemons started by systemd **don't go through PAM**, so `limits.d` has **no effect** on them. Set limits in the unit (`sudo systemctl edit orders-api`):
```ini
[Service]
# open files (rlimit)
LimitNOFILE=65536
# processes (rlimit, per user)
LimitNPROC=4096
# processes/threads for this unit (cgroup)
TasksMax=4096
# hard memory cap (cgroup): OOM-killed above this
MemoryMax=1G
# throttle before the hard cap
MemoryHigh=800M
# at most half of one CPU
CPUQuota=50%
LimitCORE=0
```
```bash
sudo systemctl daemon-reload && sudo systemctl restart orders-api
systemctl show orders-api -p LimitNOFILE -p TasksMax -p MemoryMax
systemctl show -p DefaultLimitNOFILE      # system-wide defaults (/etc/systemd/system.conf)
```
This is a classic day-to-day issue: "I raised `nofile` in `limits.conf` and the database still says Too many open files." It runs under systemd, so the fix goes in the unit.

### 5.3 Per-user CPU/memory limits with systemd slices

Every logged-in user's processes run in a **user slice** (`user-<UID>.slice`). You can cap a user's total usage, which is useful on shared jump hosts and build servers:
```bash
systemd-cgls -u user.slice | head
sudo systemctl set-property user-$(id -u labdev).slice MemoryMax=2G CPUQuota=100%
systemctl show user-$(id -u labdev).slice -p MemoryMax
```
Defaults for all users can be set with a drop-in for `user-.slice` (`/etc/systemd/system/user-.slice.d/50-limits.conf`).

### 5.4 Disk quotas: limiting how much space a user or group may use

| | **RHEL (XFS)** | **Ubuntu (ext4)** |
| :--- | :--- | :--- |
| Enable | Mount option `uquota`/`gquota` (or `pquota` for project/directory quotas) in `/etc/fstab`, then remount/reboot. For `/`, it must be a kernel argument (`rootflags=uquota`) | Install `quota`; mount option `usrquota,grpquota`; then `sudo quotacheck -cugm /home && sudo quotaon -v /home` |
| Set a limit | `sudo xfs_quota -x -c 'limit bsoft=1g bhard=2g labdev' /home` | `sudo setquota -u labdev 1G 2G 0 0 /home` (or `edquota labdev`) |
| Report | `sudo xfs_quota -x -c 'report -h' /home` | `sudo repquota -s /home` · user: `quota -s` |

Quotas are common on shared hosting, university servers, and multi-tenant systems. On cloud servers, separate volumes or filesystems per application are more typical. See [[11 - Disks and Filesystems]].

**Practice:**

- [ ] Add the `limits.d` file from 5.1, log in again as `labdev`, and check `ulimit -n`, `ulimit -Hn`, and `ulimit -u`
- [ ] Raise the soft limit as `labdev` (up to the hard limit), then try to exceed the hard limit
- [ ] Compare `cat /proc/$(pgrep -o -u orders sleep)/limits` with your shell's `ulimit -a`. Then set `LimitNOFILE=4096` in the unit, restart, and check again
- [ ] Cap `labdev`'s user slice with `systemctl set-property user-<UID>.slice MemoryMax=500M`

---

## 6. PAM: The Authentication Framework (Read It, Change It Carefully)

**PAM (Pluggable Authentication Modules)** decides how programs (`sshd`, `login`, `sudo`, `su`, `passwd`, `cron`) authenticate users and set up sessions. Each program has a file in **`/etc/pam.d/`**:

```text
# /etc/pam.d/sshd (simplified)
auth       include      password-auth        # RHEL (Ubuntu: @include common-auth)
account    required     pam_nologin.so
account    include      password-auth
password   include      password-auth
session    required     pam_limits.so
session    include      password-auth
```

| Column | Values |
| :--- | :--- |
| **Type** | `auth` (who are you? password/key/MFA), `account` (are you **allowed** now? expiry, access rules, time), `password` (changing passwords: quality rules), `session` (setup/teardown: limits, home creation, logging) |
| **Control** | `required` (must pass; keep checking), `requisite` (must pass; stop immediately), `sufficient` (pass = done, if nothing required failed), `optional`, `include`/`substack` (pull in another file) |
| **Module** | The `.so` that does the work |

Modules you'll meet:

| Module | Job | Config |
| :--- | :--- | :--- |
| `pam_unix` | Classic `/etc/shadow` passwords | — |
| `pam_sss` | SSSD (AD/IdM/LDAP) | `/etc/sssd/sssd.conf` |
| `pam_faillock` | Lock after N failed attempts | `/etc/security/faillock.conf` |
| `pam_pwquality` | Password complexity | `/etc/security/pwquality.conf` |
| `pam_limits` | Resource limits (section 5.1) | `/etc/security/limits.d/` |
| `pam_access` | Who may log in from where (section 7) | `/etc/security/access.conf` |
| `pam_time` | Login time windows | `/etc/security/time.conf` |
| `pam_wheel` | Restrict `su` to a group | `/etc/pam.d/su` |
| `pam_mkhomedir` / `pam_oddjob_mkhomedir` | Create homes on first login (directory users) | — |
| `pam_nologin` | Block non-root logins while `/etc/nologin` exists | — |
| `pam_tty_audit` | Record what admins type (with auditd) | — |
| `pam_u2f`, `pam_google_authenticator`, `pam_sss` with MFA | Second factor | module-specific |

### Changing PAM safely

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Tool | **`authselect`**. Don't hand-edit `system-auth`/`password-auth`; they're generated | **`pam-auth-update`** manages the `common-*` files; module config files are edited directly |
| Examples | `sudo authselect enable-feature with-faillock` · `with-pamaccess` · `with-mkhomedir` · `authselect current` | `sudo pam-auth-update` (interactive menu) · `--enable mkhomedir` |

> [!danger] A bad PAM change can lock everyone out, including root via SSH
> Keep a root session open, change one thing at a time, and **test with a new login** (`ssh localhost`, `su - labdev`) before closing anything. Console access (VM console) is your last resort; on RHEL, `authselect` keeps backups (`authselect backup-list`, `authselect backup-restore`).

**Practice:**

- [ ] Read `/etc/pam.d/sshd`, `/etc/pam.d/sudo`, and `/etc/pam.d/su`, and identify each type and control
- [ ] **RHEL:** `authselect current`, then `authselect enable-feature with-faillock`; test failed logins with `faillock --user labdev`

---

## 7. Controlling Who Can Log In

Layers, from the outside in:

```bash
# 1. SSH: only these groups may log in at all (rejected before authentication completes)
sudo tee /etc/ssh/sshd_config.d/10-access.conf > /dev/null <<'EOF'
AllowGroups platform-sre app-devs auditors
PermitRootLogin no
EOF
sudo sshd -t && sudo systemctl reload sshd        # Ubuntu: ssh
```
> [!warning] `AllowGroups` locks out everyone else, including **you**, if you're not in one of those groups (and service accounts that need SSH, e.g. a CI `deploy` user). Add your own group first and test from a new session.

```bash
# 2. PAM access rules (for all PAM logins, not just SSH): enable on RHEL first
sudo authselect enable-feature with-pamaccess          # RHEL
# Ubuntu: add 'account required pam_access.so' to /etc/pam.d/sshd (or common-account)

# /etc/security/access.conf  (first matching line wins)
+:root:LOCAL                       # root only on the local console
+:(platform-sre):ALL               # SREs from anywhere
+:(app-devs):10.0.0.0/8            # developers only from the internal network
-:ALL:ALL                          # everyone else: denied
```

```bash
# 3. Per-account switches
sudo usermod -s /usr/sbin/nologin svc-account    # no interactive shell
sudo chage -E 2027-01-31 contractor              # time-limited account
sudo touch /etc/nologin                          # maintenance: only root may log in (remove afterwards!)
```

SFTP-only accounts (file transfer without a shell) and further SSH options are covered in [[SSH & Tunneling|SSH]].

---

> [!lab] Lab `login-restrict`: Control who can log in
> Allow SSH logins only for members of `sshusers` (add `student` first, so you do not lock yourself out). The service account `svcacct` must keep existing but get no shell.
>
> ```bash
> lab setup login-restrict
> lab shell
> lab check login-restrict
> ```
>
> - [ ] Lab `login-restrict` passed

**Practice:**

- [ ] Enable `pam_access` and restrict `app-devs` to `LOCAL` only; test with SSH vs. `su -`
- [ ] Create `/etc/nologin` with a message, try to log in as `labdev`, then remove it

## 8. Auditing "Who Can Do What"

```bash
# Privileged groups
for g in wheel sudo platform-sre docker lxd disk adm systemd-journal; do
  getent group "$g" >/dev/null && printf '%-16s %s\n' "$g" "$(getent group "$g" | cut -d: -f4)"
done
# sudo rights per user (as root)
for u in labsre labdev labaudit; do echo "== $u"; sudo -l -U "$u" | sed -n '/may run/,$p'; done
# sudo rules on disk (plus central ones via SSSD, if any)
sudo cat /etc/sudoers.d/*; sudo visudo -c
# polkit rules
sudo ls -l /etc/polkit-1/rules.d/ /usr/share/polkit-1/rules.d/
# ACLs on important trees
getfacl -Rsp /srv 2>/dev/null | head -50
# SUID/SGID binaries and file capabilities ([[File Permissions]])
sudo find / -xdev \( -perm -4000 -o -perm -2000 \) -type f 2>/dev/null
getcap -r / 2>/dev/null
# Who can log in via SSH
sudo sshd -T | grep -Ei 'allow(users|groups)|deny(users|groups)|permitrootlogin'
# What actually happened
sudo journalctl _COMM=sudo --since today --no-pager | tail
```
Tools like **OpenSCAP** (RHEL: `oscap` with CIS/STIG profiles) and **Lynis** (both distros) automate much of this.

**Practice:**

- [ ] Find the denial in `/var/log/secure` (RHEL) / `/var/log/auth.log` (Ubuntu) and in `journalctl _COMM=sudo`
- [ ] Implement 3.1 and 3.3, then test as each user: `sudo -iu labdev touch /srv/orders/app/x`, `sudo -iu labaudit cat ...`, `sudo -iu labaudit touch ...` (denied)

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Full-admin group | `wheel` | `sudo` |
| Log-reading groups | `systemd-journal` (+ ACLs) | `adm`, `systemd-journal` |
| nginx log owner | `nginx` / `root` | `www-data:adm 640` |
| PAM management | **`authselect`** (profiles, features, backups) | **`pam-auth-update`** + direct edits |
| `pam_faillock` | Enabled via authselect | Available; add manually |
| `pam_access` | `authselect enable-feature with-pamaccess` | Add the line to `/etc/pam.d/*` |
| Default nproc limit file | Older releases: `limits.d/20-nproc.conf` | None by default |
| Disk quotas | XFS: mount options + `xfs_quota` | ext4: `quota` package, `quotacheck`/`quotaon`, `setquota`/`repquota` |
| polkit admin identity | `wheel` members | `sudo` members |
| Central sudo rules | FreeIPA/IdM sudo rules via SSSD | AD/LDAP via SSSD |
| Security scanning | `oscap` (OpenSCAP, CIS/STIG profiles) | `usg` (Ubuntu Security Guide, Ubuntu Pro), Lynis |

**Practice:**

- [ ] **RHEL:** on a spare XFS disk/LV mounted with `uquota`, set and report quotas with `xfs_quota`. **Ubuntu:** on a spare ext4 filesystem, use `quotacheck`, `quotaon`, `setquota`, `repquota`
- [ ] **Ubuntu:** run `sudo pam-auth-update` and look at the options (cancel without changes, or enable mkhomedir)

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Per-person sudo rules in `/etc/sudoers` | **Role groups** + drop-ins in `/etc/sudoers.d/` (or central IdM/AD rules), managed with Ansible | Scales, auditable, easy offboarding |
| `NOPASSWD: ALL` for developers | Narrow `Cmnd_Alias` rules, polkit for service control, CI/CD doing deployments | Least privilege |
| `sudo journalctl` / `sudo less /var/log/...` for log access | `systemd-journal`/`adm` groups, ACLs, central log platforms | No root, no pager escapes |
| `chmod 777` shared folders | SGID group dirs + default ACLs | Controlled collaboration |
| Raising limits in `limits.conf` for daemons | `LimitNOFILE=`/`TasksMax=`/`MemoryMax=` in systemd units | Services ignore PAM limits |
| Hand-edited PAM stacks | `authselect` (RHEL) / `pam-auth-update` (Ubuntu) | Supported, upgrade-safe, reversible |
| Root SSH with a shared password | Personal accounts, `AllowGroups`, keys/certificates, MFA, `PermitRootLogin no` | Accountability; NIS2/DORA-style controls |
| Standing admin rights | **Just-in-time** access via PAM/bastion tools (Teleport, CyberArk, Boundary), with time-limited sudo or group membership | Smaller attack window; recorded sessions |
| Docker group for developers | Rootless Podman/Docker, or CI pipelines that deploy | Docker group = root |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Writing rules for individual people** instead of roles (groups).
> 2. **Wildcards in sudo rules** (`systemctl *`) and **shell-escape-capable commands** (editors, pagers, interpreters).
> 3. **Allowing a script via sudo that the user can edit.**
> 4. **Forgetting `-d` (default ACLs)**, so new files don't get the access.
> 5. **Ignoring the ACL mask**: `chmod` on an ACL'd file silently changes effective permissions.
> 6. **Setting `limits.conf` for a systemd service** and expecting it to work.
> 7. **Expecting `*` in `limits.conf` to include root.**
> 8. **Hand-editing PAM files on RHEL** (authselect overwrites them), or editing PAM without a safety session.
> 9. **`AllowGroups` without including your own group**: instant lockout.
> 10. **Not testing as the target user** (`sudo -iu user`) and in a new login session.
> 11. **Never reviewing access**: stale group members and forgotten sudo rules accumulate.

---

## 12. Self-Check Questions

> [!question]- 1. Why should access be designed around roles (groups) rather than individuals?
> Rules stay small and understandable; adding or removing a person is just a group membership change, which is easy to audit and to offboard.

> [!question]- 2. Why is `deploy ALL=(root) NOPASSWD: /usr/bin/systemctl *` dangerous?
> It allows `systemctl edit`/`set-environment`/`link`, which lets the user run arbitrary code as root, so it's effectively full root.

> [!question]- 3. How do you let a developer edit `/etc/app.conf` as root without giving them a root shell?
> A `sudoedit /etc/app.conf` rule. The editor runs as the user, and sudo writes the file back.

> [!question]- 4. What's the risk with `sudo journalctl` or `sudo systemctl status`, and how do you mitigate it?
> The pager (`less`) can spawn a root shell with `!bash` on older systemd. Use `--no-pager` in the rule, the `NOEXEC:` tag, or better, give log access via `systemd-journal`/`adm` groups.

> [!question]- 5. How do you give two different groups different access to the same directory, including for future files?
> ACLs: `setfacl -m g:a:rwX -m g:b:rX dir` plus default ACLs `setfacl -d -m g:a:rwX -m d:g:b:rX dir`.

> [!question]- 6. How can a group restart one specific service without using sudo?
> A polkit rule for `org.freedesktop.systemd1.manage-units` that checks the unit name, verb, and `subject.isInGroup()`.

> [!question]- 7. You set `nofile 65536` in `/etc/security/limits.d/` but a systemd service still hits "Too many open files". Why?
> systemd services don't use PAM, so `limits.d` doesn't apply. Set `LimitNOFILE=` in the unit.

> [!question]- 8. What's the difference between soft and hard limits?
> The soft limit is the active value, which users can raise up to the hard limit. Only root can raise the hard limit.

> [!question]- 9. Does `*` in `limits.conf` apply to root?
> No. Root must be listed explicitly.

> [!question]- 10. What do the PAM types `auth`, `account`, `password`, and `session` do?
> Verify identity; check whether the account may log in now; handle password changes; set up and tear down the session (limits, home creation, logging).

> [!question]- 11. How should you change PAM configuration on RHEL? On Ubuntu?
> RHEL: `authselect` (profiles/features). Ubuntu: `pam-auth-update` for the common stacks, plus module config files.

> [!question]- 12. What does `AllowGroups` in `sshd_config` do, and what's the classic mistake?
> Only members of the listed groups may log in via SSH. The mistake is not including your own (or a needed service account's) group, which locks you out.

> [!question]- 13. How do you see the limits a running process actually has?
> `cat /proc/<PID>/limits` (or `prlimit --pid <PID>`).

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Deeper sudo controls, PAM internals, cgroups, and enterprise access models.

### A1. sudo controls beyond basic rules

```sudoers
Defaults:%app-devs  !requiretty, use_pty, log_output       # record their sessions (sudoreplay)
Defaults!ORDERS_SVC !lecture
%app-devs ALL=(root) NOPASSWD:NOEXEC: ORDERS_SVC            # allowed program can't exec others
%app-devs ALL=(root) NOPASSWD: sha256:abc123... /usr/local/bin/deploy-orders   # pin the exact binary
%app-devs ALL=(root) /usr/bin/systemctl restart orders-api ""   # "" = NO extra arguments allowed
Defaults:%app-devs  env_keep += "ORDERS_RELEASE"            # pass one variable through
```
`sudo -l -U user`, `sudo --list --other-user`, and `cvtsudoers` (convert/inspect sudoers, including LDAP format) help with reviews. See [[Super User]] Advanced for I/O logging and auditd.

### A2. Wrapper scripts as a controlled interface

For complex tasks (deploying a release, rotating a cert), give users **one root-owned script** with strict argument validation instead of many raw commands:
```bash
#!/bin/bash
# /usr/local/sbin/orders-deploy   (root:root 0755, directory not writable by users)
set -euo pipefail
export PATH=/usr/sbin:/usr/bin
[[ "${1:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: orders-deploy vX.Y.Z" >&2; exit 2; }
ln -sfn "/srv/orders/releases/$1" /srv/orders/current.tmp
mv -Tf /srv/orders/current.tmp /srv/orders/current
systemctl restart orders-api
logger -t orders-deploy "deployed $1 by ${SUDO_USER:-unknown}"
```
`%app-devs ALL=(root) NOPASSWD: /usr/local/sbin/orders-deploy`. Validate every input, set PATH, never `eval`, and log the caller. (This uses the atomic symlink swap from [[Soft Links / Hard Links]].)

### A3. PAM stack evaluation in detail

- `required`: failure is remembered and the stack continues (so attackers can't tell which module failed); the final result is failure.
- `requisite`: failure returns immediately.
- `sufficient`: success returns immediately **if** no earlier `required` module failed; failure is ignored.
- The bracket syntax gives full control: `[success=1 default=ignore]` (common on Ubuntu) skips the next N modules on success.
- `pam_succeed_if` adds conditions: `account required pam_succeed_if.so user ingroup ssh-users`.
- Debugging: most modules accept `debug`, and messages go to the auth log/journal. `pamtester` (if installed) runs a stack without a real login.

### A4. Linux capabilities for services instead of root

A service that only needs to bind port 443 or manage network settings doesn't need root:
```ini
[Service]
User=orders
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
```
`NoNewPrivileges=yes` also blocks SUID escalation from inside the service. Combined with `ProtectSystem=strict`, `ReadWritePaths=`, and `PrivateTmp=yes`, it gives strong per-service confinement (`systemd-analyze security orders-api` scores it). See [[File Permissions]] Advanced A7.

### A5. cgroups v2 controls in practice

Everything systemd starts sits in a cgroup tree (`systemd-cgls`):
- `system.slice` (services), `user.slice` (logged-in users), `machine.slice` (VMs/containers)
- Live view: `systemd-cgtop`
- Per-unit settings (persistent): `systemctl set-property UNIT MemoryMax=... CPUWeight=... IOWeight=...`; temporary: `--runtime`
- Ad-hoc limited command: `systemd-run --scope -p MemoryMax=500M -p CPUQuota=25% ./heavy-job.sh`
- Out-of-memory handling: `systemd-oomd` (enabled on current Ubuntu and Fedora) kills based on memory pressure. Check `oomctl` if processes die "mysteriously" on Ubuntu desktops and servers.

### A6. MAC policies as a permission layer

When **all** the DAC/sudo/ACL settings look right and access is still denied, the mandatory access control layer is deciding:
- **RHEL / SELinux:** besides file labels, **booleans** switch policy features (`getsebool -a | grep httpd`, `setsebool -P httpd_can_network_connect on`), and **confined users** can map Linux users to SELinux users (`semanage login -a -s staff_u alice`), which limits what even sudo can do. This is used in high-security setups.
- **Ubuntu / AppArmor:** per-program profiles in `/etc/apparmor.d/`; `aa-complain`/`aa-enforce` switch modes, and `aa-logprof` updates profiles from logs.

### A7. Enterprise access models

- **RBAC in directories:** FreeIPA/IdM manages users, groups, **HBAC** (host-based access control: which groups may log in to which hosts), and sudo rules centrally. AD + SSSD can do similar with GPO-based access control (`ad_gpo_access_control`).
- **Short-lived credentials:** SSH certificates (signed by a CA, valid for hours) instead of static `authorized_keys`, issued by tools like Vault, Teleport, or Smallstep.
- **Just-in-time elevation:** time-boxed group membership or sudo rights, granted through an approval workflow and recorded.
- **Separation of duties:** the person who writes a deployment isn't the one who approves production access, a common requirement in regulated EU sectors (banking under DORA, critical infrastructure under NIS2).

---

## Quick Cheat Sheet

| Goal | Command / file |
| :--- | :--- |
| Role groups | `groupadd role` · `usermod -aG role user` |
| Role sudo rules | `sudo visudo -f /etc/sudoers.d/20-roles` · validate `visudo -c` |
| Check someone's sudo | `sudo -l -U user` |
| Safe config editing | rule: `sudoedit /path/file` |
| Block pager escapes | `--no-pager` in rule · `NOEXEC:` tag · log groups instead of sudo |
| Multi-role file access | `setfacl -m g:a:rwX -m g:b:rX dir` + `-d -m ...` (defaults) |
| Inspect / back up ACLs | `getfacl dir` · `getfacl -R dir > acls.txt` · `setfacl --restore=acls.txt` |
| Service control without sudo | polkit rule in `/etc/polkit-1/rules.d/*.rules` |
| Session limits | `/etc/security/limits.d/*.conf` (`@group soft nofile N`); check `ulimit -a` |
| Service limits | `systemctl edit svc` → `LimitNOFILE=`, `TasksMax=`, `MemoryMax=`, `CPUQuota=` |
| Process's real limits | `cat /proc/PID/limits` · `prlimit --pid PID` |
| Per-user CPU/RAM cap | `systemctl set-property user-UID.slice MemoryMax=2G` |
| Disk quotas | RHEL `xfs_quota -x -c 'limit bsoft=1g bhard=2g user' /mnt` · Ubuntu `setquota`, `repquota` |
| PAM config | `/etc/pam.d/*` · RHEL `authselect current / enable-feature` · Ubuntu `pam-auth-update` |
| SSH login groups | `AllowGroups ...` in `/etc/ssh/sshd_config.d/*.conf` → `sshd -t` → reload |
| Login rules (PAM) | `/etc/security/access.conf` (+ enable `pam_access`) |
| Maintenance lockout | `touch /etc/nologin` (only root) → remove afterwards |

---

## Connections
- **Parent:** [[08 - User Management]]
- **Sibling Sub-Nodes:** [[Create / Delete / Update Users|Create - Delete - Update]], [[Users and Groups]]
- **Related Spine Notes:** [[File Permissions]], [[Super User]], [[09 - Service Management (systemd)]], [[SSH & Tunneling|SSH]]
