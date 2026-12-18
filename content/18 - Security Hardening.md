---
title: "18 - Security Hardening"
parent: "[[Linux Roadmap]]"
order: 18
status: core-concept
difficulty: medium
tags: [devops, linux, security, selinux, apparmor, firewall, hardening]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Harden a server beyond file permissions: SSH, SELinux or AppArmor, firewalls, auditing and keeping up with updates."
---

# 18 - Security Hardening

**Parent:** [[Linux Roadmap]] | **Previous:** [[17 - Shell Programming]] | **Next:** [[19 - Automation & Config Management]]

> [!info] Core Spine Node
> Classic Unix permissions ([[04 - Working with Files]]) answer "can this **user** touch this file?" Hardening adds two more independent layers on top: **mandatory access control** (confining what a **program** may do, even as root) and a **firewall** (controlling what traffic may reach the host at all). A misconfigured firewall rule or an over-broad SELinux/AppArmor policy are among the most common causes of "it works locally but not in production," and a missing one is among the most common causes of a breach. Which MAC system you meet depends entirely on the distro — **RHEL uses SELinux**, **Ubuntu/Debian use AppArmor** — but the firewall layer underneath (`nftables`, wrapped by `firewalld` or `ufw`) is shared ground either way.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Firewall]]: Explain **netfilter**, chains, rules, policies, and why the order of rules matters
1. [[SELinux]]: Explain what SELinux protects against and why `chmod 777` does not fix an SELinux denial
1. [[AppArmor]]: Explain what AppArmor actually confines, and how it differs from classic Unix permissions **and** from SELinux
1. [[Sudoers & PAM]]: | Exam | What's tested |
1. [[fail2ban & Brute-Force Defence]]: | Exam | What's tested |
1. [[Auditd]]: | Exam | What's tested |
1. [[TLS Certificates]]: | Exam | What's tested |
1. [[CIS Baselines & OpenSCAP]]: | Exam | What's tested |
1. [[Central Login: LDAP, SSSD & Active Directory]]: Explain the two questions every login asks: **who is this?** (NSS: name, UID, groups) and **is it really them?** (PAM: password, access rules)

## 1. Mandatory Access Control (MAC): Beyond `rwx`

Classic permissions have one blind spot: **root bypasses almost everything**. MAC systems close that gap — even a root-owned, compromised process is confined to only what its **policy** explicitly allows.

| | **SELinux** (RHEL family) | **AppArmor** (Ubuntu, Debian) |
| :--- | :--- | :--- |
| Identifies objects by | **Labels** on files (extended attributes) | **Paths** (`/var/www/**`) |
| Policy format | Binary, compiled; managed with `semanage` | Plain text in `/etc/apparmor.d/` |
| Scope | Whole system, every object labeled | Only programs with a loaded profile |
| Modes | enforcing / permissive (**system-wide** toggle) | enforce / complain (**per-profile** toggle) |
| Status command | `getenforce`, `sestatus` | `aa-status` |
| Moving a file | Label **travels with the inode** | Path rules may **no longer match** |

```bash
# SELinux (RHEL/Rocky/Alma)
getenforce                          # Enforcing / Permissive / Disabled
sudo semanage fcontext -a -t httpd_sys_content_t "/srv/app(/.*)?"
sudo restorecon -Rv /srv/app
sudo setsebool -P httpd_can_network_connect on

# AppArmor (Ubuntu/Debian)
sudo aa-status                      # loaded profiles, enforce vs complain
sudo aa-complain /etc/apparmor.d/usr.sbin.nginx   # log only, don't block, while you learn what it needs
sudo aa-enforce  /etc/apparmor.d/usr.sbin.nginx
```

> [!failure] "Just disable it" is never the fix
> On either system, the correct response to a denial is: switch the **one affected policy/profile** to permissive/complain, reproduce the problem, read the log (`ausearch -m avc` / `journalctl -k | grep apparmor`), add exactly the rule that's missing, then re-enforce. Disabling the whole framework removes protection from every **other** service on the box too, for the sake of fixing one.

**Practice:**

- [ ] Trigger one real denial (a service reading from a nonstandard path) and find it in the log
- [ ] Fix it with the narrowest possible rule — a single `fcontext`/profile line — not a framework-wide disable

---

## 2. The Firewall Layer: `nftables`, `firewalld`, `ufw`

Underneath both MAC systems sits the same kernel packet filter, **nftables**, usually managed through a friendlier front end:

| | RHEL family | Ubuntu/Debian |
| :--- | :--- | :--- |
| Front end | **`firewalld`** (zones, runtime vs permanent) | **`ufw`** (simple allow/deny rules) |
| Check status | `firewall-cmd --state` | `ufw status verbose` |
| Open a service | `firewall-cmd --permanent --add-service=http && firewall-cmd --reload` | `ufw allow http` |
| Raw engine | `nft list ruleset` | `nft list ruleset` |

```bash
sudo firewall-cmd --permanent --add-service=ssh
sudo firewall-cmd --reload
sudo ufw allow from 192.0.2.0/24 to any port 22 proto tcp
```
> [!warning] Exam tip
> Always allow SSH **before** switching a host to a default-deny policy, and test from a **second session** before closing the one you're using — a locked-out production firewall change is one of the fastest ways to need physical/console access to recover.

> [!example] RHCSA (RHEL 10) security tasks, in exam form
> ```bash
> # SELinux mode: now and persistently
> setenforce 1; sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config
> # Contexts: inspect, set a rule, apply it
> ls -Z /srv/web; ps -eZ | grep httpd
> semanage fcontext -a -t httpd_sys_content_t "/srv/web(/.*)?"; restorecon -Rv /srv/web
> # Non-standard port for a confined service
> semanage port -a -t http_port_t -p tcp 82
> # Booleans, persistent
> setsebool -P httpd_enable_homedirs on
> # Firewall, persistent
> firewall-cmd --permanent --add-port=82/tcp; firewall-cmd --reload
> # sudo for a group without a password prompt
> echo '%admins ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/admins; visudo -cf /etc/sudoers.d/admins
> # Key-based SSH
> ssh-keygen -t ed25519; ssh-copy-id user@server
> ```
> Every change must survive a reboot: use `-P` on booleans, `--permanent` plus `--reload` on firewalld, and `semanage` plus `restorecon` (never `chcon` alone) for contexts. Default file permissions (umask) are covered in [[04 - Working with Files]].

**Practice:**

- [ ] Check whether this host runs SELinux or AppArmor, and confirm its current mode
- [ ] Open exactly one port with `firewalld`/`ufw`, verify it persists after `--reload`/reboot
- [ ] Confirm SSH access survives before applying any default-deny firewall policy

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[17 - Shell Programming]] | **Next:** [[19 - Automation & Config Management]]
- **Children:** [[Firewall]], [[SELinux]], [[AppArmor]], [[Sudoers & PAM]], [[fail2ban & Brute-Force Defence]], [[Auditd]], [[TLS Certificates]], [[CIS Baselines & OpenSCAP]], [[Central Login: LDAP, SSSD & Active Directory]]
- **Related Notes:** [[04 - Working with Files]], [[08 - User Management]], [[Cron Jobs]], [[NFS, autofs & Samba]]
