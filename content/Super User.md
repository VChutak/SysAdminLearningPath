---
title: "Super User"
parent: "[[03 - Shell and Other Basics]]"
status: sub-node
difficulty: medium
aliases:
  - "Super User (root, sudo, su & Least Privilege)"
tags: [devops, linux, sudo, su, root, security, sudoers, sysadmin, pam]
category: Linux Roadmap
verified: 2026-12-14
---

# Super User (`root`, `sudo`, `su` & Least Privilege)

**Parent:** [[03 - Shell and Other Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> The **`root` account (UID 0)** ignores normal file permissions and holds every kernel capability. It can read, change, or delete anything. On RHEL it is still restricted by **SELinux**, and kernel lockdown features can restrict it too. Because root is so powerful, modern administration avoids **working as root** and **logging in as root**. Instead, admins log in as themselves and **elevate only when needed** with **`sudo`**, ideally for specific commands. That way every privileged action is tied to a real person in the logs (`/var/log/secure` on RHEL, `/var/log/auth.log` on Ubuntu). This is the principle of **least privilege**.

> [!abstract] What you will be able to do after this note
> - Explain what root is, and why you shouldn't use it all the time
> - Use `sudo` correctly: single commands, root shells, running as other users
> - Know when (and how) to use `su`, `su -`, `sudo -i`, `sudo -u`, and `runuser`
> - Give a user admin rights on **RHEL (`wheel`)** and **Ubuntu (`sudo`)**
> - Write **safe** sudo rules with `visudo` and `/etc/sudoers.d/`, without locking yourself out
> - Audit who ran what as root
> - **Recover a lost root password** (a classic RHCSA task)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure superuser access*; *create, delete, and modify local user accounts and groups* (adding users to `wheel`); *change passwords*; *interrupt the boot process to gain access to a system* (root password recovery); SSH root-login settings |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting; **3.3** OS hardening. Topics: Security domain: least privilege, `sudo`, `su`, PAM, auditing |
> | **LPIC-1 (v5.0)** | **110.1** Perform security administration tasks. Topics: `sudo`, `su`, `/etc/sudoers`, `visudo` |
> | **LFCS** | Users and Groups: Create and manage local user and group accounts |

> [!danger] Safety rule for practicing this note
> Before editing **any** sudo or SSH configuration, open a **second terminal with a root shell** (`sudo -i`) and **leave it open**. If you break sudo in the first terminal, you can fix it from the second. Do all of this on your **lab VMs**, never on a server you care about. And take a VM snapshot first.

---

## 1. Who Is Root, and Why Not Just Use It?

> [!model] Mental model: root skips the checks; sudo is a guarded door to root
> The kernel gives UID 0 a pass on almost every permission check, so a typo as root can destroy the system. `sudo` is a door with a guard: it checks a **policy** (`/etc/sudoers`) for who may run what, asks for **your own** password, runs that one command as root, and logs it. `su` instead asks for the **target** user's password and gives you their whole shell.

```flow
dir: right
title: sudo systemctl restart nginx
you | your own account
-> sudo
policy check | /etc/sudoers, sudoers.d
-> your password
command runs as root | one command only
->
logged | journal, secure or auth.log
```

```bash
id root           # uid=0(root) gid=0(root) groups=0(root)
id                # you: e.g. uid=1000(alice) ... groups=...,10(wheel)  or  ...,27(sudo)
whoami            # your username;  'sudo whoami' → root
```

- Root is **whoever has UID 0**. The name `root` is just a convention.
- Root's home is **`/root`** (not `/home/root`; see [[Directory Hierarchy Overview]]).
- Your prompt shows it: **`$`** = normal user, **`#`** = root.

**Why avoid working as root all the time?**

| Risk | Example |
| :--- | :--- |
| **One typo is catastrophic** | `rm -rf / tmp/old` (note the space) as root destroys the system; as a normal user, it fails on system files |
| **Malware and bad scripts get full power** | A `curl ... \| bash` installer run as root can do anything |
| **No accountability** | If 5 admins share the root password, the logs can't tell you **who** did something |
| **Compliance** | ISO 27001, PCI-DSS, SOC 2, and EU regulations such as NIS2 and DORA expect individual accountability and least privilege |

> [!tip] Habit
> Work as your normal user. Prefix individual commands with `sudo`. If you open a root shell, do the task and **`exit`** right away.

---

## 2. `sudo` vs. `su`

| Dimension | `sudo <command>` (modern standard) | `su` / `su -` (switch user) |
| :--- | :--- | :--- |
| **Password asked** | **Your own** password (or none, for `NOPASSWD` rules) | The **target user's** password: for root, **the root password**, which then has to be shared |
| **Audit trail** | Logs username, terminal, working directory, and the **full command** for every `sudo` call | Logs only "user X became root". Commands afterwards aren't logged by `su` |
| **Granularity** | Can allow only specific commands, or only as specific users (`-u postgres`) | All or nothing |
| **Works when root is locked** (Ubuntu default) | Yes | No (unless run as root, e.g. `sudo su -`) |

> [!warning] A root *shell* weakens sudo's audit trail too
> `sudo systemctl restart nginx` is logged in full. But `sudo -i` (or `sudo su -`) is logged only as "opened a shell". The commands you type inside that shell are **not** recorded by sudo (unless I/O logging or `auditd` is configured; see Advanced). Prefer **single `sudo` commands** for routine work.

**Practice:**

**Warning:** Lab VMs only. Take a snapshot first. Keep a second `sudo -i` terminal open while editing sudoers or SSH config.

- [ ] Run a command, then `sudo !!`

---

## 3. Essential `sudo` Commands

```bash
sudo systemctl reload nginx        # run ONE command as root
sudo !!                            # re-run the previous command with sudo (forgot it? this is the fix)

sudo -u postgres psql -c '\l'      # run as ANOTHER user (database, web, service accounts)
sudo -u apache whoami              # RHEL web user (Ubuntu: www-data)

sudo -i                            # interactive LOGIN shell as root (root's environment, HOME=/root, starts in /root)
sudo -iu postgres                  # login shell as another user
sudo -s                            # root shell WITHOUT login files, stays in your current directory

sudo -l                            # what am I allowed to run here? (always check this on a new server)
sudo -v                            # refresh your cached credentials (extend the timeout)
sudo -k                            # forget cached credentials now (do this when stepping away)

sudoedit /etc/ssh/sshd_config      # edit a root-owned file safely (same as sudo -e); your editor runs as YOU
```

**How sudo authentication works:**
1. You type **your** password (not root's). Nothing appears while typing; that's normal.
2. sudo **remembers** it for a few minutes per terminal (often 5 on RHEL and 15 on Ubuntu; as root, `sudo -V | grep -i timeout` shows the value).
3. If you're not allowed:
   ```text
   alice is not in the sudoers file.  This incident will be reported.
   ```
   The failure is logged to `/var/log/secure` / `/var/log/auth.log`.

> [!note] `sudo` and your environment
> `sudo` starts commands with a **cleaned environment** and its own **PATH** (`secure_path`). That's why your variables and personal tools "disappear" under sudo. See [[Environment Variables]] and [[Command Path]].

> [!note] Redirections and sudo
> `sudo echo x > /etc/file` fails because the redirect isn't run as root. Use `echo x | sudo tee /etc/file`. See [[Redirects]].

**Practice:**

- [ ] Use `sudo -k`, then `sudo -v` (password asked again)
- [ ] Compare `sudo -i` and `sudo -s` with `pwd; echo $HOME; echo $PATH` in each, then `exit`
- [ ] Run `sudo -u nobody whoami`, plus `sudo -u apache id` (RHEL, if httpd is installed) or `sudo -u www-data id` (Ubuntu)
- [ ] **Ubuntu:** try `su -` (fails, root is locked) and check `sudo passwd -S root` (shows `L`). **Don't** set a root password unless you have a reason
- [ ] Create `/etc/sudoers.d/lab.conf` with a rule and prove it's ignored (`sudo -l -U labadmin`). Then rename it to `lab-rule`

---

## 4. `su`, `su -`, and `runuser`

```bash
su -                 # become root with a full LOGIN environment (asks for ROOT's password)
su - alice           # become alice (asks for alice's password)
su                   # become root but KEEP most of your environment. Avoid!
su - -c 'systemctl status sshd'      # run one command as root via su
exit                 # (or Ctrl+D) go back to your own user
```

> [!warning] Always use `su -` (with the dash), never plain `su`
> Plain `su` keeps your user's environment: your PATH, your variables, your current directory. That causes confusing errors and is a security risk, because programs from **your** directories may run as root. `su -` (= `su -l`) gives root's **clean** login environment.

| Task | Best command |
| :--- | :--- |
| Root shell (you have sudo) | `sudo -i` |
| Root shell (you know the root password, no sudo) | `su -` |
| Run one command as another user | `sudo -u alice cmd` |
| Shell as a user whose login is disabled (`/sbin/nologin`) | `sudo -u apache /bin/bash` or `su -s /bin/bash - apache` (as root) |
| Already root, run something as a user (no password, used in scripts) | `runuser -u alice -- cmd` |

> [!example] `sudo su -`: you'll see it everywhere
> People type `sudo su -` out of habit. It works, but it's two privilege tools stacked. **`sudo -i`** does the same thing more cleanly.

**Practice:**

- [ ] **RHEL:** `su -` (root password), then `exit`. Compare `su` vs. `su -` with `pwd; echo $PATH`
- [ ] As root: `runuser -u nobody -- whoami`

---

## 5. RHEL vs. Ubuntu: Root and Admin Defaults

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Admin group | **`wheel`** (`%wheel ALL=(ALL) ALL`) | **`sudo`** (`%sudo ALL=(ALL:ALL) ALL`); very old releases used `admin` |
| Root password | Usually **set during install** (the installer also offers "lock root account") | **Locked by default**; the first user gets sudo instead |
| `su -` to root | Works (if root has a password) | Fails ("Authentication failure") unless you set a root password; use `sudo -i` |
| Restrict `su` to admins | `/etc/pam.d/su`: uncomment `auth required pam_wheel.so use_uid` | `/etc/pam.d/su`: `pam_wheel.so` line (commented by default) |
| SSH root login default | `PermitRootLogin prohibit-password` (keys only) in RHEL 9+; the installer can add a drop-in in `/etc/ssh/sshd_config.d/` allowing passwords | `prohibit-password` (OpenSSH default) |
| sudo log | `/var/log/secure` | `/var/log/auth.log` |
| Web server user | `apache` (httpd), `nginx` | `www-data` |
| Cloud image default user | `ec2-user` / `cloud-user` / `rocky` / `almalinux`, passwordless sudo | `ubuntu`, passwordless sudo |
| Cloud sudo rule file | `/etc/sudoers.d/90-cloud-init-users` | `/etc/sudoers.d/90-cloud-init-users` |
| GUI/systemctl prompts | **polkit** may ask for your password on `systemctl restart` without sudo (wheel members) | same polkit mechanism |
| sudo implementation | Classic `sudo` | Recent Ubuntu releases ship **`sudo-rs`** (a Rust rewrite) by default; same usage, small differences |

**Practice:**

- [ ] Check the effective setting: `sudo sshd -T | grep -i permitrootlogin`

---

## 6. Giving a User Admin Rights (the RHCSA Way)

The simplest, standard method is to add the user to the admin **group**:

```bash
# RHEL
sudo usermod -aG wheel alice
# Ubuntu
sudo usermod -aG sudo alice

id alice                      # verify the group appears
```
Alice must **log out and back in** (or start a new session) for the new group to take effect. Then she tests it with `sudo -l` and `sudo whoami`.

> [!danger] `-aG`, not `-G`
> `usermod -G wheel alice` **replaces** all of alice's supplementary groups with just `wheel`, silently removing her from `docker`, `developers`, and the rest. **`-a` (append)** is essential. Users and groups are covered in [[08 - User Management]].

Removing admin rights:
```bash
sudo gpasswd -d alice wheel     # RHEL
sudo gpasswd -d alice sudo      # Ubuntu
```

**Practice:**

- [ ] Run `id`, `id root`, `whoami`, and `sudo whoami`. Note your admin group (`wheel` on RHEL, `sudo` on Ubuntu)
- [ ] Give admin rights: `sudo usermod -aG wheel labadmin` (RHEL) / `sudo usermod -aG sudo labadmin` (Ubuntu), then `su - labadmin` and `sudo -l`
- [ ] Remove it with `gpasswd -d` and verify that sudo is denied. Find the denial in `/var/log/secure` / `/var/log/auth.log`

---

## 7. Configuring `/etc/sudoers` and `/etc/sudoers.d/` Safely

**Never edit `/etc/sudoers` with plain `vim` or `nano`.** One syntax error breaks `sudo` for **everyone**, and on Ubuntu (root locked) that can mean no admin access at all without console recovery.

- Always use **`sudo visudo`**. It locks the file, opens your editor, and **checks the syntax before saving**. If there's an error, it asks: `What now?` → press **`e`** to fix it (never `Q`, which saves anyway).
- Better: don't touch the main file at all. Put your rules in **`/etc/sudoers.d/<name>`**:
  ```bash
  sudo visudo -f /etc/sudoers.d/10-devops-team      # create/edit with syntax checking
  sudo visudo -c                                     # check the whole configuration
  sudo visudo -cf /etc/sudoers.d/10-devops-team      # check one file (automation: Ansible, cloud-init)
  sudo chmod 0440 /etc/sudoers.d/10-devops-team      # expected mode; sudo refuses world-writable files
  ```
- Use `SUDO_EDITOR=nano sudo visudo` (or set `EDITOR`) if you don't want `vi`.

> [!warning] File names in `/etc/sudoers.d/` matter
> Files whose names **contain a dot** (`.`) or **end with `~`** are **silently ignored**. `/etc/sudoers.d/devops.conf` does nothing. Use names like `10-devops-team`. Files are read in **alphabetical order**.

> [!note] `#includedir` is not a comment
> The main `/etc/sudoers` ends with `#includedir /etc/sudoers.d` (older syntax) or `@includedir /etc/sudoers.d` (newer). Despite the `#`, it's an **active** directive. Don't delete it.

### 7.1 Rule syntax

```text
WHO     WHERE = (AS_USER:AS_GROUP)   [TAGS:]   COMMANDS
alice   ALL   = (ALL:ALL)                      ALL
```

| Field | Meaning | Examples |
| :--- | :--- | :--- |
| **WHO** | A user, or a **group** with `%` | `alice`, `%devops`, `%wheel` |
| **WHERE** | Which host (for shared sudoers files) | almost always `ALL` |
| **(AS_USER:AS_GROUP)** | Who you may run commands as | `(ALL)`, `(root)`, `(postgres)`, `(ALL:ALL)` |
| **TAGS** | Options | `NOPASSWD:` (no password prompt) |
| **COMMANDS** | **Absolute paths**, comma-separated (optionally with exact arguments) | `/usr/bin/systemctl restart nginx`, `ALL` |

```sudoers
# /etc/sudoers.d/10-devops-team

# 1. Full sudo for members of 'devops' (password required)
%devops ALL=(ALL:ALL) ALL

# 2. Passwordless, ONLY specific operational commands, for a CI/deploy user
deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart orders-api, /usr/bin/systemctl reload nginx

# 3. App engineers may run psql only as 'postgres' (NOT as root)
%app-team ALL=(postgres) NOPASSWD: /usr/bin/psql

# 4. Junior admins: read logs and check services, nothing else
%juniors ALL=(root) /usr/bin/journalctl, /usr/bin/systemctl status *
```

Check which full path to use with `command -v systemctl`. On UsrMerge systems, `/bin/systemctl` and `/usr/bin/systemctl` are the same file, but sudo matches the path as written, so use the canonical `/usr/bin/...`.

> [!warning] The last matching rule wins
> If a user matches several rules, sudo uses the **last** one. A `NOPASSWD` rule for alice in `10-alice` can be overridden by a later `%wheel ALL=(ALL) ALL` line, and then she's asked for a password anyway. Check what applies with `sudo -l -U alice` (as root).

> [!danger] `NOPASSWD` on commands that can start a shell = full root
> Never grant sudo (with or without a password) for `vim`, `less`, `more`, `man`, `find`, `awk`, `tar`, `zip`, `git`, `python3`, `perl`, `bash`, `docker`, `podman`, `rsync`, `cp`, `tee`, `chmod`, or `systemctl edit` **unless you intend to grant full root**. They can all spawn a root shell or overwrite any file:
> - `sudo vim` → type `:!bash` → root shell
> - `sudo less /var/log/x` → type `!bash` → root shell
> - `sudo find . -exec /bin/bash \;` → root shell
> - `sudo docker run -v /:/host -it alpine chroot /host` → root on the host
>
> [GTFOBins](https://gtfobins.github.io/) lists these escapes. To let someone edit a specific file, grant **`sudoedit /path/file`**, which runs the editor as the user, not root. To let someone read logs, add them to the **`adm`** group (Ubuntu) or **`systemd-journal`** group (both distros) so they can run `journalctl` without sudo.

> [!warning] Wildcards in rules are dangerous
> `deploy ALL=(root) /usr/bin/systemctl restart *` also allows `systemctl restart nginx --some-option` and multiple units. It's convenient, but think about what `*` can expand to. List exact commands when you can.

---

> [!lab] Lab `sudo-limited`: A limited sudo rule in sudoers.d
> User `ops` must be able to restart nginx and read the journal with sudo and no password, and nothing else as root. Write `/etc/sudoers.d/ops` (`visudo -f`, mode 440) and test it as ops with `sudo -l`.
>
> ```bash
> lab setup sudo-limited
> lab shell
> lab check sudo-limited
> ```
>
> - [ ] Lab `sudo-limited` passed

**Practice:**

- [ ] Create `/etc/sudoers.d/20-labadmin` with `sudo visudo -f`, granting only `/usr/bin/systemctl status *` and `/usr/bin/journalctl`. Test it as `labadmin`
- [ ] Deliberately introduce a syntax error inside `visudo` and see it refuse (press `e` to fix)
- [ ] Run `sudo visudo -c` and check permissions with `ls -l /etc/sudoers.d/`
- [ ] Grant `labadmin` sudo on `less` **in the lab**, run `sudo less /etc/hosts`, type `!bash`, and see that you're root. Then **remove the rule**
- [ ] Grant `sudoedit /etc/motd` instead and test it

## 8. Auditing Who Ran What as Root

```bash
# RHEL
sudo grep 'sudo:' /var/log/secure | tail -n 25
# Ubuntu
sudo grep 'sudo:' /var/log/auth.log | tail -n 25
# Both (systemd journal)
sudo journalctl _COMM=sudo -n 25 --no-pager
sudo journalctl _COMM=su -n 25 --no-pager

# Who is logged in / recently logged in
w
last -n 10
sudo lastb -n 10              # failed logins (read from /var/log/btmp)
```

A typical sudo log line:
```text
alice : TTY=pts/0 ; PWD=/home/alice ; USER=root ; COMMAND=/usr/bin/systemctl restart nginx
```

> [!tip] Day-to-day
> When something breaks after "nobody changed anything", the sudo log is your first stop: it shows **who** ran **what**, **when**, and **from where**.

**Practice:**

- [ ] Run `sudo journalctl _COMM=sudo -n 10` and `sudo grep sudo: /var/log/secure` (RHEL) / `/var/log/auth.log` (Ubuntu)
- [ ] Run `last -n 5`, `w`, and `sudo lastb -n 5`

---

## 9. Recovering a Lost Root Password (RHCSA Classic)

You'll be asked to do this on the RHCSA: the exam system's root password is unknown, and you must reset it. It needs **console access** (VM console or physical), not SSH.

### RHEL 9/10, Alma, Rocky (with `rd.break`)
1. Reboot. In the **GRUB menu**, select the kernel entry and press **`e`** to edit it.
2. Find the line starting with **`linux`**, go to the **end** of it, and add: **`rd.break`**
   (if the console doesn't show a prompt, also add `console=tty0` and remove `rhgb quiet`).
3. Press **`Ctrl+X`** to boot. You get a shell **before** the real system starts (`switch_root:/#`).
4. Remount the real root filesystem read-write and switch into it:
   ```bash
   mount -o remount,rw /sysroot
   chroot /sysroot
   ```
5. Set the new password:
   ```bash
   passwd root
   ```
6. **Critical on RHEL:** tell SELinux to relabel files on the next boot (the changed `/etc/shadow` would otherwise have a wrong label, and **nobody could log in**):
   ```bash
   touch /.autorelabel
   ```
   Faster alternative that skips the full relabel: instead of `touch /.autorelabel`, run `exit` once (leave the chroot), then `chroot /sysroot`, `load_policy -i`, `restorecon -v /etc/shadow`. Either way, `/etc/shadow` must end up labelled `shadow_t`.
7. Run `exit` twice to leave the chroot and the emergency shell. The system relabels (this can take a few minutes) and reboots. Log in with the new password.

> [!note] Alternative for RHEL: `init=/bin/bash`
> Add `init=/bin/bash` instead of `rd.break`, then: `mount -o remount,rw /` → `passwd root` → `touch /.autorelabel` → `exec /sbin/init` (or force a reboot). Learn **one** method well for the exam. `rd.break` is the one taught in Red Hat's courses.

### Ubuntu
1. In the GRUB menu (hold **`Shift`** on BIOS, or press **`Esc`** on UEFI during boot to show it), choose the entry and press **`e`**.
2. At the end of the `linux` line, add **`init=/bin/bash`** and press **`Ctrl+X`** (or use **Advanced options → recovery mode → root**).
3. Then:
   ```bash
   mount -o remount,rw /
   passwd youruser            # or passwd root
   sync
   exec /sbin/init            # or reboot -f
   ```
No SELinux relabel is needed (Ubuntu uses AppArmor).

> [!warning] Why this matters for security
> Anyone with console access can do this. Protect it with a **GRUB password**, **disk encryption (LUKS)**, and physical/console access controls (data center, hypervisor, or cloud console permissions). Hardening baselines (CIS) require these.

**Practice:**

- [ ] **RHEL:** reset the root password with `rd.break` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd root` → `touch /.autorelabel` → `exit` twice. Practice until you can do it from memory in under 5 minutes
- [ ] **Ubuntu:** reset a user's password via `init=/bin/bash`
- [ ] **RHEL:** repeat the recovery but **skip** `/.autorelabel`, observe the login failure, then fix it by doing the recovery again with the relabel

---

## 10. Distro & Enterprise Realities You Will Run Into at Work

### 10.1 Cloud images: passwordless sudo by default
On AWS, Azure, GCP, Hetzner, and OVH, default cloud users (`ubuntu`, `ec2-user`, `cloud-user`, `rocky`) get **passwordless sudo** via `/etc/sudoers.d/90-cloud-init-users`, and log in with **SSH keys only**. That's convenient, but the key effectively **is** root access. Hardened environments replace this with personal accounts, centralized identity, and MFA.

### 10.2 Centralized identity and sudo rules
In companies, users usually don't live in `/etc/passwd`. They come from **Active Directory, FreeIPA / Red Hat IdM, or LDAP** via **SSSD**, and **sudo rules are managed centrally** (IdM "sudo rules", or AD groups mapped into sudoers like `%linux-admins@corp.example ALL=(ALL) ALL`). When `sudo -l` shows rules you can't find in `/etc/sudoers.d/`, they come from SSSD/IdM.

### 10.3 Privileged Access Management (PAM tools, not to be confused with Linux PAM)
Banks, telecoms, and other regulated companies (common in the EU) often route admin access through **PAM/bastion products** (CyberArk, BeyondTrust, Teleport, HashiCorp Boundary). You request access, it's time-limited, and the **session is recorded**. "Just-in-time" access instead of standing root rights is the modern direction.

### 10.4 No SSH root login
Hardened servers set **`PermitRootLogin no`** in `/etc/ssh/sshd_config` (or a drop-in in `/etc/ssh/sshd_config.d/`). Admins log in as themselves and use sudo. **Before** disabling root SSH login, make sure your own user can log in **and** has working sudo, and test from a second session. Otherwise you lock yourself out. More in [[SSH & Tunneling|SSH]].

### 10.5 Root can still be denied
On RHEL, **SELinux** can block root (e.g. a service running as root still can't read files with the wrong label), and immutable files (`chattr +i`) resist even root (see [[Creating & Deleting Files / Dirs]]). "Permission denied as root" on RHEL → check `sudo ausearch -m AVC -ts recent` (SELinux denials).

**Practice:**

- [ ] Run `sudo -l` and read your privileges

---

## 11. Modern Alternatives: `sudo-rs`, `run0`, `doas`, `pkexec`

| Tool | What it is | Where you'll see it |
| :--- | :--- | :--- |
| **`sudo-rs`** | A memory-safe Rust reimplementation of sudo, using the same `sudoers` format (most common features) | Default `sudo` on recent Ubuntu releases; installable elsewhere |
| **`run0`** | systemd's elevation tool (systemd 256+): runs the command as a transient service via `systemd-run`, authorized by **polkit**. It's **not a SUID binary**, which removes a whole class of SUID/environment vulnerabilities. It also tints your terminal background red while elevated | Newer distros with systemd 256+ (check `run0 --version`). Not yet a sudo replacement in enterprise |
| **`doas`** (OpenDoas) | Minimal sudo alternative from OpenBSD (`/etc/doas.conf`) | Alpine Linux, minimalist setups |
| **`pkexec`** (polkit) | Runs a program as another user via polkit rules (GUI admin tools) | Desktops. Famous for the 2022 "PwnKit" vulnerability, a reason to keep systems patched |
| **`systemd-run`** | Run a command as a transient unit, optionally as another user (`-p User=alice`) | Scripted ops and debugging |

For the RHCSA and most jobs, **classic `sudo` + `sudoers` is what you need to know.**

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Working in a root shell all day.**
> 2. **`su` without `-`**: you get a confusing mixed environment.
> 3. **Editing `/etc/sudoers` without `visudo`**: one typo locks out all admins.
> 4. **Naming a drop-in `something.conf`** in `/etc/sudoers.d/`: silently ignored.
> 5. **`usermod -G` instead of `usermod -aG`**: wipes the user's other groups.
> 6. **Expecting group changes to apply without logging in again.**
> 7. **Granting sudo for `vim`/`less`/`find`/`docker`**, which is really full root.
> 8. **Disabling root SSH login before confirming your own sudo works** (keep a root session open).
> 9. **Forgetting `touch /.autorelabel`** after a root password reset on RHEL: nobody can log in.
> 10. **Sharing the root password** across a team instead of giving everyone personal sudo.
> 11. **Typing your password into the wrong window** (e.g. a chat) when sudo prompts. Watch where the cursor is; if it happens, change the password.

**Practice:**

- [ ] Demonstrate the `-G` trap: add `labadmin` to two groups with `-aG`, then run `usermod -G` with one group and check `id labadmin`

---

## 13. Self-Check Questions

> [!question]- 1. What makes an account "root"?
> UID 0. The name is just a convention.

> [!question]- 2. Whose password does `sudo` ask for? And `su -`?
> `sudo`: **your own** password. `su -`: the **target user's** password (root's, for `su -`).

> [!question]- 3. Why is `sudo cmd` better than a shared root password?
> Every command is logged with the real user's name, access can be limited to specific commands, and no shared secret has to be distributed or rotated.

> [!question]- 4. What's the difference between `su` and `su -`?
> `su -` starts a login shell with root's clean environment (PATH, HOME, starting directory). Plain `su` keeps most of your environment.

> [!question]- 5. How do you give alice full sudo on RHEL? On Ubuntu?
> `usermod -aG wheel alice` (RHEL) / `usermod -aG sudo alice` (Ubuntu), then she logs in again.

> [!question]- 6. Why must you use `-aG` and not `-G`?
> `-G` alone **replaces** all supplementary groups; `-a` appends.

> [!question]- 7. Why use `visudo` instead of `vim /etc/sudoers`?
> `visudo` locks the file and validates the syntax before saving. A broken sudoers file can lock all admins out.

> [!question]- 8. You created `/etc/sudoers.d/team.conf`, but the rule doesn't work. Why?
> Files containing a `.` (or ending in `~`) in `/etc/sudoers.d/` are ignored. Rename it (e.g. `10-team`).

> [!question]- 9. Why is `deploy ALL=(root) NOPASSWD: /usr/bin/vim` dangerous?
> Inside vim, `:!bash` spawns a root shell, so it's effectively full root. Use `sudoedit` for file editing.

> [!question]- 10. Where are sudo actions logged on RHEL and Ubuntu?
> `/var/log/secure` (RHEL), `/var/log/auth.log` (Ubuntu), and on both, `journalctl _COMM=sudo`.

> [!question]- 11. What are the key steps to reset the root password on RHEL 9 or 10?
> GRUB `e` → add `rd.break` → `Ctrl+X` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd root` → `touch /.autorelabel` → `exit` twice.

> [!question]- 12. Why is `touch /.autorelabel` needed?
> Editing `/etc/shadow` from the emergency shell (where SELinux isn't enforcing labels) leaves it with a wrong SELinux label, so logins would fail. The relabel fixes all labels at the next boot.

> [!question]- 13. Why can't you `su -` on a fresh Ubuntu install?
> The root account is locked (no password). Use `sudo -i`.

> [!question]- 14. Two sudo rules match the same user: one with `NOPASSWD`, one without. Which applies?
> The **last** matching rule in the file order.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> How sudo works internally, plus deeper hardening and auditing.

### A1. How `sudo` gets root: SUID and PAM

- `/usr/bin/sudo` is owned by root and has the **SUID** bit (`-rwsr-xr-x`). It runs as root no matter who starts it, then decides (via the policy in sudoers) whether to run your command.
- Authentication goes through **Linux PAM** (`/etc/pam.d/sudo`), which is why sudo can use passwords, SSSD/AD, smart cards, `pam_u2f` (FIDO2 keys), or `pam_ssh_agent_auth` (your forwarded SSH key).
- SUID binaries are a classic attack surface. List them: `find / -perm -4000 -type f 2>/dev/null`. Unexpected entries are a red flag.
- **Linux capabilities** split root's power into pieces (`CAP_NET_BIND_SERVICE` to bind ports below 1024, `CAP_SYS_ADMIN`, ...). Modern services get only what they need (systemd `AmbientCapabilities=`, `CapabilityBoundingSet=`; files via `setcap`/`getcap`). That's why many daemons don't need to run as root at all. See `man 7 capabilities`.

### A2. Useful `Defaults` settings

```sudoers
Defaults    timestamp_timeout=5          # minutes before re-asking the password (0 = always ask)
Defaults    passwd_tries=3
Defaults    use_pty                      # run commands in a pseudo-terminal (hardening; required by CIS)
Defaults    logfile=/var/log/sudo.log    # separate sudo log file
Defaults    log_output                   # I/O logging: record full terminal sessions
Defaults!/usr/bin/sudoreplay !log_output
Defaults    lecture=always               # the "With great power..." message
Defaults:deploy !requiretty              # per-user defaults
```
- `log_input`/`log_output` + **`sudoreplay`** let you **replay** what someone did in a `sudo -i` session, closing the audit gap from section 2. Logs go to `/var/log/sudo-io/`; centralize them with `sudo_logsrvd` (sudo 1.9+).
- `env_keep`, `env_reset`, and `secure_path` are covered in [[Environment Variables]] and [[Command Path]].

### A3. Aliases for larger sudoers setups

```sudoers
User_Alias    WEBADMINS = alice, bob, %web-team
Cmnd_Alias    WEBCTL    = /usr/bin/systemctl restart nginx, /usr/bin/systemctl reload nginx, /usr/sbin/nginx -t
Runas_Alias   DBUSERS   = postgres, mysql
Host_Alias    WEBHOSTS  = web01, web02

WEBADMINS  WEBHOSTS = (root) NOPASSWD: WEBCTL
%dba       ALL      = (DBUSERS) ALL
```
- `Cmnd_Alias` with **exact arguments** limits what can be passed. A command listed with `""` as its arguments allows **no** arguments at all.
- **Negation is weak**: `ALL, !/bin/bash` can be bypassed by copying or renaming bash. Allow-lists beat deny-lists.
- Digest matching (`sha256:...`) pins a command to an exact binary version.

### A4. Auditing with `auditd`: who **really** did it

`auditd` (installed and running by default on RHEL; `sudo apt install auditd` on Ubuntu) records events with an **`auid`** (audit/login UID) that **survives `sudo` and `su`**. Even inside a root shell, actions are attributed to the original login user.
```bash
sudo ausearch -m USER_CMD -ts today          # sudo commands
sudo ausearch -ua alice -ts today            # everything done by login user alice
sudo aureport -au                            # authentication report
# Watch a sensitive file:
sudo auditctl -w /etc/sudoers -p wa -k sudoers_change
sudo ausearch -k sudoers_change
```
Make rules persistent in `/etc/audit/rules.d/*.rules` (then `augenrules --load`). CIS and STIG profiles ship ready-made rules for sudo, su, and identity files.

### A5. polkit: privilege without sudo

`systemctl`, `timedatectl`, `hostnamectl`, `nmcli`, and others ask **polkit** for authorization when run without sudo. Members of the admin group (`wheel`/`sudo`) are prompted for **their own** password, and others are refused. Custom rules (JavaScript) go in `/etc/polkit-1/rules.d/`, e.g. to let a group restart one specific service without sudo. You'll meet this mostly on desktops and in `run0`.

### A6. Restricting `su` and root logins further

- `/etc/pam.d/su`: enable `pam_wheel.so use_uid` so only `wheel` (RHEL) / a chosen group can use `su` at all
- Lock the root password entirely when everyone uses sudo: `sudo passwd -l root` (the console can still be recovered via section 9)
- `/etc/securetty` (legacy) restricted which terminals root could log in on. It's deprecated on modern RHEL and Ubuntu; use PAM and SSH settings instead
- Root's login shell set to `/sbin/nologin` is sometimes used on appliances, but it breaks `su -`, emergency mode, and some tools. Rarely worth it on general servers

### A7. `sudo` hardening checklist (what auditors look for)

- [ ] No `NOPASSWD: ALL` for human users (automation accounts limited to exact commands)
- [ ] No shell-escape-capable commands in limited rules
- [ ] `use_pty`, a dedicated `logfile`, and I/O logging for privileged shells
- [ ] All sudoers files root-owned, mode `0440`, validated by `visudo -c` in CI (Ansible: `validate: 'visudo -cf %s'`)
- [ ] `PermitRootLogin no`, key-based SSH, MFA for admin access
- [ ] Root password stored in a vault (break-glass), rotated, and its use alerted
- [ ] `auditd` rules on sudoers, passwd, shadow, and sudo/su executions
- [ ] Regular review of `getent group wheel` / `getent group sudo` membership

**Practice:**

- [ ] Create a test user: `sudo useradd -m labadmin && sudo passwd labadmin`
- [ ] Set `PermitRootLogin no` in a drop-in such as `/etc/ssh/sshd_config.d/50-noroot.conf`, then `sudo sshd -t && sudo systemctl reload sshd` (Ubuntu: `ssh`). Test from a new session that root can't log in but your user can

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| One command as root | `sudo cmd` · forgot sudo: `sudo !!` |
| As another user | `sudo -u user cmd` |
| Root login shell | `sudo -i` (or `su -` with root's password) |
| Shell as another user | `sudo -iu user` · nologin accounts: `sudo -u user /bin/bash` |
| My sudo rights | `sudo -l` · someone else's (as root): `sudo -l -U user` |
| Forget / refresh credentials | `sudo -k` / `sudo -v` |
| Edit a root file safely | `sudoedit /path/file` |
| Make user an admin | RHEL `usermod -aG wheel user` · Ubuntu `usermod -aG sudo user` |
| Remove admin | `gpasswd -d user wheel` / `gpasswd -d user sudo` |
| Edit sudo rules | `sudo visudo -f /etc/sudoers.d/10-name` (no dots in name!) |
| Validate sudoers | `sudo visudo -c` |
| Rule format | `WHO WHERE=(AS) [NOPASSWD:] /full/path/cmd args` |
| Audit sudo | `journalctl _COMM=sudo` · `/var/log/secure` / `/var/log/auth.log` |
| Root SSH setting | `sudo sshd -T \| grep -i permitrootlogin` |
| Reset root pw (RHEL) | `rd.break` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd` → `touch /.autorelabel` |
| As root, run as user (scripts) | `runuser -u user -- cmd` |

---

## Connections
- **Parent:** [[03 - Shell and Other Basics]]
- **Sibling Sub-Nodes:** [[Command Path]], [[Environment Variables]], [[Command Help]], [[Redirects]]
- **Related Spine Notes:** [[08 - User Management]], [[06 - Server Review]], [[SSH & Tunneling|SSH]]
