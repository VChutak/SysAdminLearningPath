---
title: "08 - User Management"
parent: "[[Linux Roadmap]]"
order: 8
status: core-concept
tags: [devops, linux, users, groups, permissions, sudoers, security, iam]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Create and manage users, groups and sudo rights following least privilege, and lock down accounts that should not log in."
---

# 08 - User Management

**Parent:** [[Linux Roadmap]] | **Previous:** [[07 - Process Management|07 - Process Management]] | **Next:** [[09 - Service Management (systemd)]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Proper **User Management** enforces the **Principle of Least Privilege** on Linux servers—separating human administrators (`sudo` users), automated deployment accounts (`deploy`), and unprivileged system service daemons (`www-data`, `postgres`, `prometheus`) so a compromised web app cannot escalate to `root`.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Create / Delete / Update Users]]: Create human users and system/service accounts with the right home, shell, UID, and groups
1. [[Users and Groups]]: Read `/etc/passwd`, `/etc/shadow`, `/etc/group`, and `/etc/gshadow` field by field
1. [[Managing Permissions]]: Turn a set of job roles into **groups** and map each to the right permissions

## 1. Core Identity Files (`/etc/passwd`, `/etc/shadow`, `/etc/group`)

Linux tracks users by numeric **UID** (`0` = `root`, `1–999` = system/service accounts, `1000+` = regular human users) and groups by **GID**:

| File | Permissions | Purpose & Format |
| :--- | :--- | :--- |
| **`/etc/passwd`** | `644` (World-readable) | User account metadata: `username:x:UID:GID:comment:home_dir:login_shell` (`x` means password hash is stored safely in `/etc/shadow`) |
| **`/etc/shadow`** | `000 root:root` on RHEL, `640 root:shadow` on Ubuntu/Debian | Salted password hashes (`$6$` SHA-512 / `$y$` yescrypt), password aging, and account lock flags (`!` or `*`) |
| **`/etc/group`** | `644` (World-readable) | Group definitions and supplementary members: `group_name:x:GID:user1,user2` |
| **`/etc/gshadow`** | `000 root:root` on RHEL, `640 root:shadow` on Ubuntu/Debian | Group passwords and group administrators |

---

## 2. Create / Delete / Update Users (`useradd`, `usermod`, `userdel`)

```bash
# 1. Create a standard human/deploy user with home directory (-m) and bash shell (-s)
sudo useradd -m -s /bin/bash -c "Deploy Automation User" deploy

# 2. Create a non-interactive system service account (-r, no home dir, nologin shell)
sudo useradd -r -s /usr/sbin/nologin prometheus

# 3. Set or change a user's password
sudo passwd deploy

# 4. Append (-aG) a user to supplementary groups (CRITICAL: NEVER omit -a or existing groups are wiped!)
sudo usermod -aG sudo,docker deploy          # ('wheel' instead of 'sudo' on RHEL/Rocky)

# 5. Lock (-L) or unlock (-U) an account immediately without deleting files
sudo usermod -L former-employee
sudo usermod -U former-employee

# 6. Delete a user and remove their home directory & mail spool (-r)
sudo userdel -r temp-user
```

> [!danger] Never Run `usermod -G` Without `-a`!
> Running `usermod -G docker deploy` (forgetting `-a` for *append*) removes `deploy` from `sudo`/`wheel` and every other supplementary group—potentially locking yourself out of administrative access! Always use **`usermod -aG`**.

---

## 3. Users, Groups & Sudoers Configuration (`/etc/sudoers.d/`)

Inspect your active user identity and group memberships:
```bash
id                     # Print current UID, primary GID, and all supplementary groups
groups deploy          # List all groups 'deploy' belongs to
getent passwd deploy   # Query user entry (works for both local /etc/passwd and LDAP/SSSD!)
```

### Drop-in Sudoers Rules (Best Practice)
Never edit `/etc/sudoers` directly—drop modular files into `/etc/sudoers.d/` and validate with `visudo -cf`:
```bash
# Allow 'deploy' to restart ONLY the nginx and orders-api services without a password
echo 'deploy ALL=(ALL) NOPASSWD: /usr/bin/systemctl restart nginx, /usr/bin/systemctl restart orders-api' \
  | sudo tee /etc/sudoers.d/deploy-service-restarts

sudo chmod 440 /etc/sudoers.d/deploy-service-restarts
sudo visudo -cf /etc/sudoers.d/deploy-service-restarts
```

---

## 4. Managing Advanced Permissions (`ACLs` & `umask`)

When standard Owner/Group/Others (`rwx`) permissions aren't granular enough (e.g., granting *two* different service users read access to one directory without adding them to the same primary group), use **POSIX Access Control Lists (`setfacl` / `getfacl`)**:

```bash
# Grant user 'promtail' read access, plus traverse on directories only (capital X), recursively
sudo setfacl -R -m u:promtail:rX /var/log/nginx

# Set default ACL (-d) so newly rotated log files automatically inherit read access
sudo setfacl -R -d -m u:promtail:rx /var/log/nginx

# Inspect active ACLs on a directory
getfacl /var/log/nginx
```

> [!example] RHCSA (RHEL 10) user and group tasks, in exam form
> ```bash
> groupadd -g 3001 sysadmins
> useradd -u 2001 -G sysadmins sarah            # secondary group; -g would change the primary
> echo 'sarah:Redhat123' | chpasswd             # or passwd sarah
> useradd -s /sbin/nologin harry                # no interactive login
> chage -M 90 -W 7 sarah                        # password expires every 90 days, warn 7 days before
> chage -d 0 sarah                              # force a password change at next login
> usermod -e 2027-12-31 sarah                   # account expiry date
> sed -i 's/^PASS_MAX_DAYS.*/PASS_MAX_DAYS   60/' /etc/login.defs   # default for users created AFTER this
> usermod -aG wheel sarah                       # full sudo on RHEL
> mkdir /srv/share; chgrp sysadmins /srv/share; chmod 2770 /srv/share   # shared group directory
> echo 'umask 027' > /etc/profile.d/umask.sh    # default file permissions for login shells
> ```
> Verify with `id sarah`, `chage -l sarah`, `getent group sysadmins`, `ls -ld /srv/share`. All of these were run on a test system except the `/etc/profile.d` umask line. Note that `login.defs` changes do not touch existing accounts: use `chage` for those.

---

## 5. Hands-On Checklist
- [ ] Create a `deploy` user with `useradd -m -s /bin/bash`, add them to `sudo` (or `wheel`) with `usermod -aG`, and configure SSH key login ([[SSH & Tunneling|SSH]])
- [ ] Create a passwordless, least-privilege `/etc/sudoers.d/` rule validated with `sudo visudo -cf`
- [ ] Create a system service account with `useradd -r -s /usr/sbin/nologin` and verify it cannot log in interactively
- [ ] Grant a secondary user read access to a log directory using `setfacl` and verify with `getfacl`

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[07 - Process Management|07 - Process Management]] | **Next:** [[09 - Service Management (systemd)]]
- **Related Notes:** [[04 - Working with Files]], [[03 - Shell and Other Basics]], [[SSH & Tunneling|SSH]]
