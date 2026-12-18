---
title: "SELinux"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: hard
aliases:
  - "SELinux (Mandatory Access Control, Contexts, Booleans, Ports, Troubleshooting & the AppArmor Contrast)"
tags: [devops, linux, rhcsa, linux-plus, security, selinux, mac, rhel, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# SELinux (Mandatory Access Control, Contexts, Booleans, Ports, Troubleshooting & the AppArmor Contrast)

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> **SELinux** (Security-Enhanced Linux) is a **mandatory access control (MAC)** system in the Linux kernel. Ordinary permissions (`rwx`, owner, group) let a **file's owner** decide who gets access. SELinux adds a second, **system-wide policy** that decides what each *process* may touch, **even if it runs as root and the permissions say yes**. It is on by default on RHEL, Rocky, AlmaLinux, Fedora and Oracle Linux, and it is a large part of the RHCSA exam and of day-to-day RHEL administration.
>
> **Novice reading path:** sections 0-8 are the exam and 90% of real work. Sections 9-12 cover services, boot, and the Ubuntu equivalent (AppArmor). Policy writing and internals are in the **Advanced** section.

> [!abstract] What you will be able to do after this note
> - Explain what SELinux protects against and why `chmod 777` does not fix an SELinux denial
> - Check and change modes (**enforcing / permissive / disabled**), temporarily and permanently
> - Read **contexts** with `ls -Z`, `ps -eZ`, `id -Z`, and know which part matters (the *type*)
> - Fix wrong file labels permanently with `semanage fcontext` + `restorecon` (and know why `chcon` is not enough)
> - Use **booleans** (`getsebool`, `setsebool -P`) and allow a service on a **non-standard port** (`semanage port`)
> - Diagnose a denial from the audit log and choose the correct fix, with `audit2allow` as the last resort
> - Explain how SELinux differs from **AppArmor** (the Ubuntu default)

> [!tip] Certification mapping
> | Exam | Where this note applies |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Set enforcing and permissive modes; list and identify SELinux file and process context; restore default file contexts; use boolean settings to modify system SELinux settings; manage SELinux port labels*. RHEL 10 dropped the separate "diagnose policy violations" objective, but you still need `ausearch`/`sealert` to find why a task fails |
> | **CompTIA Linux+ (XK0-006)** | **3.3** OS hardening; **5.4** Security issues. Topics: implement and configure SELinux and AppArmor: modes, contexts, booleans, `getenforce`, `setenforce`, `sestatus`, `semanage`, `restorecon`, `chcon`, `audit2allow` |
> | **LPIC-1 (v5.0)** | Not tested: the 101/102 objectives contain no mandatory access control (SELinux is LPIC-3 Security material) |
> | **LFCS** | Operations Deployment: Create and enforce MAC using SELinux |

> [!warning] Exam tip
> Three rules for the RHCSA: **(1)** SELinux must still be **enforcing** when you finish; never "fix" a task with `setenforce 0`. **(2)** Every change must **survive a reboot**: `setsebool -P`, `semanage fcontext` (not only `chcon`), `semanage port`, and the mode in `/etc/selinux/config`. **(3)** Classic tasks are a web server on a **non-standard port** or serving files from a **non-standard directory** (for example `/srv/web`), and files that kept the **wrong label after `mv`**. Practise exactly these.

---

## 0. Practice Area (RHEL family)

Use a **RHEL, Rocky or AlmaLinux VM**: SELinux is enforcing there by default and the exam uses it. Take a VM snapshot first, so a mistake costs one click.

```bash
getenforce                                      # Enforcing  (expected on a fresh RHEL-family install)
sudo dnf install -y httpd policycoreutils-python-utils setroubleshoot-server audit
sudo systemctl enable --now httpd auditd
mkdir -p ~/lab-selinux && cd ~/lab-selinux
```

- **`policycoreutils-python-utils`** provides `semanage`. **`setroubleshoot-server`** provides `sealert`. **`audit`** provides `ausearch`. On a minimal image `semanage` may be missing: find its package with `dnf provides '*/semanage'`.
- **On Ubuntu** SELinux is not installed and the kernel normally runs AppArmor instead (section 12). Do not install SELinux on a production Ubuntu server just to practise; use a RHEL-family VM.

> [!note] What I could and could not test
> My sandbox is Ubuntu 24.04 with a kernel that has **no SELinux support**, so I could **not** test live enforcement, `setenforce`, `chcon`, `restorecon` or `setsebool`. I **did** install the userland tools and the Debian reference policy and ran the policy-side commands for real: `matchpathcon`, `semanage fcontext` and `semanage port` (add, modify, delete, list), `semanage boolean -l`, `sesearch`, `seinfo`, `audit2why` and `audit2allow` against sample denials. The Debian policy is close to, but **not identical to**, the RHEL policy, so type names agree but lists (such as the ports in `http_port_t`) differ. Where I give output, it is from that test and marked as such.

---

## 1. What SELinux Does (and Why It Exists)

> [!model] Mental model: two locks on every door, and both must open
> Normal permissions are the first lock: owner, group, mode. SELinux is a **second lock** checked after the first, using labels instead of users: a process in domain `httpd_t` may touch a file only if the policy allows that domain on that file's type. `chmod 777` only opens the first lock, which is why it never fixes an SELinux denial; fixing the label (or a boolean) opens the second.

```flow
title: Can httpd read /var/www/html/index.html?
process httpd_t asks to read |
-> 1. permission check (DAC)
owner, group, mode | fails: Permission denied, nothing in the audit log
-> allowed
2. SELinux policy | domain httpd_t, file type httpd_sys_content_t
-> allowed
read succeeds | denied instead: an AVC record in /var/log/audit/audit.log
```

Normal Linux security is **discretionary (DAC)**: you own a file, so you decide who can read it. If an attacker takes over a service running as `apache`, they inherit everything `apache` can read and write. If the service runs as root, they own the machine.

SELinux adds **mandatory access control (MAC)**:

- Every **process** carries a **label** (its *domain*, for example `httpd_t`).
- Every **file, directory, port, socket** carries a **label** (its *type*, for example `httpd_sys_content_t`).
- A **policy** (thousands of rules) says exactly which domains may do which actions on which types. **Anything not allowed is denied.**
- The kernel checks the policy **after** the normal permission check. **Both must allow** the action.

```text
process  httpd_t  ──read──►  file httpd_sys_content_t    ALLOWED by policy
process  httpd_t  ──read──►  file user_home_t            DENIED  (even if the file is chmod 777)
process  httpd_t  ──write─►  file httpd_sys_content_t    DENIED  (read-only by default; needs a boolean or a different type)
```

I confirmed these three rules with `sesearch` against the reference policy (section 8). The practical meaning: a compromised web server **cannot** read `/home`, `/etc/shadow`, or your SSH keys, because the policy never grants `httpd_t` access to those types. Root-level damage is limited by the label, not by who the process runs as.

**SELinux never grants more access than normal permissions.** It can only **remove** access. That is why `chmod 777` and `chown` do nothing for an SELinux denial.

### The targeted policy
RHEL ships the **targeted** policy: network-facing and system **daemons are confined** (httpd, sshd, named, mysqld, …), while ordinary interactive users run as **`unconfined_t`** and are barely restricted. This is the policy you and the exam use. (MLS and strict policies exist for special environments; see Advanced.)

---

## 2. Modes: Enforcing, Permissive, Disabled

| Mode | What happens on a policy violation |
| :--- | :--- |
| **Enforcing** | The action is **blocked** and logged (the normal state) |
| **Permissive** | The action is **allowed** but **logged** as if it had been blocked. Perfect for diagnosis |
| **Disabled** | SELinux is off; no labels are maintained |

```bash
getenforce                  # Enforcing | Permissive | Disabled
sestatus                    # mode now, mode from config file, policy name and version
sudo setenforce 0           # Permissive until the next reboot   (1 = Enforcing)
```

On my test machine without kernel support: `getenforce` printed `Disabled` and `sestatus` printed `SELinux status: disabled`.

**Make a mode permanent:** edit `/etc/selinux/config`:

```ini
# enforcing | permissive | disabled
SELINUX=enforcing
SELINUXTYPE=targeted
```

`setenforce` changes only the running kernel. **The config file decides the next boot.** `sestatus` shows both ("Current mode" and "Mode from config file"); a mismatch means the change will not survive a reboot.

> [!warning] RHEL 9/10: `SELINUX=disabled` in the config file no longer fully disables SELinux
> Since RHEL 9, setting `SELINUX=disabled` in `/etc/selinux/config` only stops the policy from **loading**; the kernel still runs SELinux code. The supported way to disable it completely is the kernel argument: `sudo grubby --update-kernel ALL --args selinux=0` (undo with `--remove-args selinux`). You should rarely need either: for diagnosis use permissive mode, and the exam expects **enforcing**.

**One-boot overrides** at the GRUB prompt (append to the kernel line): `enforcing=0` (boot permissive) or `selinux=0` (boot with SELinux fully off). Useful for rescue; see [[GRUB]].

### Permissive is a diagnostic, not a fix
Switching to permissive to "see if it is SELinux" is a **valid diagnostic**: if the problem disappears, it was SELinux, and the audit log now lists what would have been denied. Switch **back to enforcing** and fix the cause (labels, booleans, ports).

To make **one service** permissive and leave the rest enforcing: `sudo semanage permissive -a httpd_t` (remove with `-d`).

> [!danger] Never `SELINUX=disabled` as a "fix"
> Disabling SELinux removes a security layer **and** leaves files unlabeled; turning it back on later needs a full relabel (`sudo touch /.autorelabel && sudo reboot`, which can take many minutes on large disks). Going **Disabled → Enforcing without a relabel can leave the system unable to boot**. If SELinux "breaks" an application, fix the label or boolean.

---

## 3. Contexts (Labels)

A context has four fields, `user:role:type:level`:

```text
system_u:object_r:httpd_sys_content_t:s0
   │        │            │            └─ level / categories (MLS/MCS), usually s0
   │        │            └─ TYPE      ← the part that matters in the targeted policy
   │        └─ role  (object_r for files)
   └─ SELinux user (not the Linux account)
```

**In the targeted policy you only ever need to read the third field, the type.** Types for processes are called **domains** and end in `_t` too.

```bash
ls -Z /var/www/html            # file contexts           (ls -ldZ for a directory itself)
ps -eZ | grep httpd            # process contexts        ps -efZ, ps auxZ also work
id -Z                          # your own context        (unconfined_u:unconfined_r:unconfined_t:s0-s0:c0.c1023)
ss -ltnpZ                      # listening sockets with the owning process context
```

`ls -Z` prints `?` for every file when SELinux is not active; I saw exactly that on my test machine.

### What label *should* a path have?

`matchpathcon` (or `semanage fcontext -l`) reads the policy's rule database and tells you the **default** label for any path. Results from my test (RHEL's are the same for these):

| Path | Default type | Meaning |
| :--- | :--- | :--- |
| `/var/www/html/index.html` | `httpd_sys_content_t` | Web content the web server may read |
| `/etc/ssh/sshd_config` | `etc_t` | Normal configuration file |
| `/home/alice/.ssh/authorized_keys` | `ssh_home_t` | Readable by sshd, not by arbitrary services |
| `/var/log/messages` | `var_log_t` | Log file |
| `/srv/web/index.html` | **`var_t`** | **Generic type; no web service may read it** |

That last row is the exam scenario: a directory outside `/var/www` has a generic type, so `httpd_t` is denied.

---

## 4. How Files Get Their Label (and How They Lose It)

A new file gets the label of its **parent directory** (more precisely, what the policy says for that path, which usually equals the parent). The important commands differ:

| Operation | Label of the result |
| :--- | :--- |
| `touch`, `mkdir`, `cp file dest` (new file) | **From the destination directory** (correct) |
| `cp -a`, `cp --preserve=context` | **Keeps the source label** (can be wrong in the new place) |
| **`mv file dest`** (same filesystem) | **Keeps the old label.** It only renames the directory entry |
| `tar`, `rsync` | Not preserved unless asked (`tar --selinux`, `rsync -X`); extracted files take the destination default |
| Restore from backup, new filesystem | Unlabeled or mislabeled; relabel with `restorecon` |

> [!bug] The #1 real-world SELinux problem: `mv` keeps the label
> You download `site.tar.gz` to `~` (type `user_home_t`), extract it, and **`mv` the folder into `/var/www/html`**. The files keep `user_home_t`. Apache is denied (`403 Forbidden`, nothing wrong in `ls -l`). The fix is always the same: **`restorecon -Rv /var/www/html`**. Use `cp` instead of `mv` when moving content into a service directory, or run `restorecon` right after.

---

## 5. Fixing Labels: `restorecon`, `semanage fcontext`, `chcon`

Three commands, three jobs:

| Command | What it does | Survives a relabel / `restorecon`? |
| :--- | :--- | :--- |
| **`restorecon -Rv PATH`** | Sets labels to what the **policy rules say they should be** | n/a: this *is* the policy |
| **`semanage fcontext -a -t TYPE 'REGEX'`** | **Adds a rule** to the policy database ("this path should have this type") | **Yes**, permanent |
| `chcon -t TYPE PATH` | Changes **one label right now**, without recording a rule | **No**: the next `restorecon` or relabel resets it |

### The correct workflow for a non-standard directory

```bash
# Goal: serve content from /srv/web with Apache
sudo mkdir -p /srv/web && echo "hello" | sudo tee /srv/web/index.html
ls -Z /srv/web/index.html                    # ...:var_t:s0       <- wrong type (httpd is denied)

# 1. Add a PERMANENT rule (the (/.*)? part means "the directory and everything under it")
sudo semanage fcontext -a -t httpd_sys_content_t '/srv/web(/.*)?'

# 2. APPLY the rule to files that already exist
sudo restorecon -Rv /srv/web                 # prints each relabel: "Relabeled ... from ...var_t... to ...httpd_sys_content_t..."

ls -Z /srv/web/index.html                    # ...:httpd_sys_content_t:s0
```

I ran steps 1 and the policy lookup in my test: `matchpathcon /srv/web/index.html` gave `...:var_t:s0` **before** and `...:httpd_sys_content_t:s0` **after** `semanage fcontext -a`, and `semanage fcontext -l -C` listed the new rule under local customisations. (Step 2, `restorecon`, needs the live kernel and was not run.)

**Important:** `semanage fcontext` only changes the *database*. **Without `restorecon`, the existing files keep their old label.** New files created later inherit correctly.

More fcontext commands:

```bash
sudo semanage fcontext -l | grep '/var/www'     # all rules (long list: always grep)
sudo semanage fcontext -l -C                    # only YOUR local additions
sudo semanage fcontext -d '/srv/web(/.*)?'      # delete your rule
sudo semanage fcontext -a -e /var/www /srv/web  # EQUIVALENCE: treat /srv/web exactly like /var/www (all sub-rules follow)
sudo restorecon -Rv /srv/web                    # restorecon -n = dry run, -F = also reset the user/role fields
```

### Writable content needs a different type
`httpd_sys_content_t` is **read-only** for Apache (the policy has no write rule for it; I confirmed this with `sesearch`). A directory that a web application must **write** into (uploads, cache) needs **`httpd_sys_rw_content_t`**, and logs `httpd_log_t`:

```bash
sudo semanage fcontext -a -t httpd_sys_rw_content_t '/srv/web/uploads(/.*)?'
sudo restorecon -Rv /srv/web/uploads
```

### `chcon`: quick tests only
`chcon -t httpd_sys_content_t /srv/web/index.html` fixes the label instantly, which is handy for a quick test, but a later `restorecon` or filesystem relabel **silently undoes it** and the site breaks again. For anything that must stay fixed, use `semanage fcontext` + `restorecon`.

---

## 6. Booleans: On/Off Switches in the Policy

A **boolean** turns a documented group of policy rules on or off, so you can allow common behaviour without writing policy.

```bash
getsebool -a | grep httpd                       # current state of all httpd booleans
getsebool httpd_can_network_connect             # httpd_can_network_connect --> off
sudo setsebool -P httpd_can_network_connect on  # -P = PERMANENT (without -P it is lost at reboot!)
sudo semanage boolean -l | grep httpd_can       # state (current, default) + description
sudo semanage boolean -l -C                     # only the booleans YOU changed
```

From my test (policy defaults):

```text
httpd_can_network_connect   (off , off)  Determine whether httpd scripts and modules can connect to the network using TCP.
httpd_enable_homedirs       (off , off)  Determine whether httpd can traverse user home directories.
```

The two columns are **(current, default)**. `setsebool` without `-P` changes only the current value.

### Booleans you will meet constantly

| Boolean | Allows |
| :--- | :--- |
| `httpd_can_network_connect` | Web server / PHP / reverse proxy to connect to **any** TCP port (needed for proxying to an app server) |
| `httpd_can_network_connect_db` | Web server to connect to database ports only (narrower, preferred) |
| `httpd_enable_homedirs` | Serve `~/public_html` from home directories |
| `httpd_read_user_content` | Read content in user home directories |
| `httpd_can_sendmail` | Web app to send mail |
| `samba_enable_home_dirs` | Samba to share home directories |
| `use_nfs_home_dirs` | Users' home directories on NFS |
| `nfs_export_all_rw` | NFS server to export read-write |
| `ftpd_full_access` | FTP server write access everywhere |

(Names are stable in RHEL 8-10, but run `getsebool -a | grep keyword` to find the exact one.)

### See what a boolean actually changes
`sesearch` lists the rules behind it. Output from my test, showing the **boolean in brackets** after the rule:

```text
allow httpd_t port_type:tcp_socket name_connect;          [ httpd_can_network_connect ]:True
allow httpd_t postgresql_port_t:tcp_socket name_connect;  [ httpd_can_network_connect_db ]:True
```

So `httpd_can_network_connect_db` lets Apache reach only database ports, while `httpd_can_network_connect` opens **every** port. **Prefer the narrowest boolean that solves the problem.** (`sesearch` is in the `setools-console` package.)

---

## 7. Ports

Services may only listen on, or connect to, ports whose **type** the policy allows for their domain. A web server on 8888 is denied unless 8888 is labeled `http_port_t`.

```bash
sudo semanage port -l | grep http_port_t        # ports already allowed for web servers
sudo semanage port -a -t http_port_t -p tcp 8888   # allow the port (permanent)
sudo semanage port -l -C                        # your local additions
sudo semanage port -d -p tcp 8888               # remove it
```

Then the service still needs **its own configuration** (`Listen 8888` in httpd.conf) and a **firewall rule** (`firewall-cmd --add-port=8888/tcp --permanent`); see [[Firewall]]. A web service on a new port usually needs *three* things: SELinux port label, service config, firewall.

My test results:

```text
semanage port -a -t http_port_t -p tcp 8888    # worked: shows up under  semanage port -l -C
semanage port -a -t http_port_t -p tcp 9000    # ValueError: Port tcp/9000 already defined
semanage port -m -t http_port_t -p tcp 9000    # modify worked
```

> [!bug] "Port tcp/N already defined": use `-m`, not `-a`
> If the port already belongs to **another** type, `-a` fails with `ValueError: Port ... already defined`. Find the owner (`semanage port -l | grep -w 9000`) and use **`-m`** (modify) to reassign it. If it is already in `http_port_t`, there is nothing to do. Port lists differ between policies: on my Debian-policy test, 9000 belonged to another type, and on RHEL it is, as far as I know, already a web port, so verify on your own system. **Always check with `semanage port -l | grep PORT` first.**

**Other common port types:** `ssh_port_t` (change sshd's port: see [[SSH & Tunneling|SSH & Tunneling]], which also covers the firewall and `ssh.socket` parts), `mysqld_port_t`, `postgresql_port_t`, `smtp_port_t`, `dns_port_t`. List all: `sudo semanage port -l`.

---

> [!lab] Lab `selinux-web`: Serve a site from /srv on a custom port [VM]
> nginx is set up to serve `/srv/web` on port 8888 but cannot. Make it work with SELinux enforcing: label the port and the content the persistent way (`semanage`, then `restorecon`), and open the port in the permanent firewall.
>
> Needs the full VM: containers have no SELinux of their own.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up rhel   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup selinux-web
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check selinux-web
> ```
>
> - [ ] Lab `selinux-web` passed

## 8. Troubleshooting: the Method That Passes the Exam

**Symptoms of an SELinux denial:** `Permission denied` or `403 Forbidden` although `ls -l` and ownership are fine; a service that starts fine with `setenforce 0` and fails with `setenforce 1`; a service that cannot bind to its port; an error only on one server of a fleet.

### Step 1: Is it SELinux?
```bash
sudo ausearch -m AVC,USER_AVC -ts recent        # denials in the last 10 minutes   (-ts today, -ts boot also work)
sudo grep denied /var/log/audit/audit.log | tail
sudo journalctl -t setroubleshoot --since "10 min ago"     # plain-English hints, if setroubleshoot-server is installed
```
If you are unsure, `sudo setenforce 0`, repeat the failing action, and **if it now works, SELinux was the cause**. Switch back with `sudo setenforce 1` immediately.

### Step 2: Read the AVC line

```text
type=AVC msg=audit(...): avc:  denied  { read } for  pid=2211 comm="nginx" name="index.html"
   scontext=system_u:system_r:httpd_t:s0              ← WHO:  the process domain
   tcontext=unconfined_u:object_r:user_home_t:s0      ← WHAT: the object's label
   tclass=file  permissive=0                          ← object class; 0 = was enforcing (blocked)
```

Read it as a sentence: **"`httpd_t` was denied `read` on a `file` labeled `user_home_t`."** That alone tells you the **file has the wrong label** for a web server (it should be `httpd_sys_content_t`).

### Step 3: Let the tools suggest the fix
`audit2why` explains each denial and names the boolean or label fix. I ran it on two sample denials:

```text
{ name_connect } ... scontext=...httpd_t... tcontext=...postgresql_port_t... tclass=tcp_socket
    One of the following booleans was set incorrectly.
    # setsebool -P httpd_can_network_connect 1
    # setsebool -P httpd_can_network_connect_db 1

{ read } ... scontext=...httpd_t... tcontext=...user_home_t... tclass=file
    The boolean httpd_read_user_content was set incorrectly.
```

```bash
sudo ausearch -m AVC -ts recent | audit2why      # explanation + suggested commands
sudo sealert -a /var/log/audit/audit.log         # friendly report (setroubleshoot-server)
```

Note the second denial: `audit2why` offers a **boolean** (`httpd_read_user_content`), but that would let Apache read *every* user's home content. The better fix for "my site files are in my home directory" is usually to **put the files where they belong and `restorecon`**. Choose the fix that **fits the intention**, not simply the first one offered.

### Step 4: Fix in this order

| # | Cause | Fix |
| :--- | :--- | :--- |
| 1 | **Wrong file label** (moved files, non-standard directory) | `restorecon -Rv path`; or `semanage fcontext -a` + `restorecon` |
| 2 | **A boolean** covers it | `setsebool -P name on` (narrowest one) |
| 3 | **Non-standard port** | `semanage port -a/-m -t TYPE -p tcp N` |
| 4 | **Wrong mode/context on a custom service or script** | Move script to `/usr/local/bin`; `restorecon`; check the unit |
| 5 | **None of the above**: genuinely new behaviour | **Custom policy module** with `audit2allow` (Advanced A2), **reviewed first** |

### Step 5: Verify
Retry the action with SELinux **enforcing**. Make sure `getenforce` says `Enforcing`, and the fix survives a reboot (`-P`, `semanage`, config file).

### `audit2allow` is the last resort

`audit2allow` turns denials into policy rules. I ran it on the two sample denials:

```text
#============= httpd_t ==============
#!!!! This avc can be allowed using one of the these booleans:
#     httpd_can_network_connect, httpd_can_network_connect_db
allow httpd_t postgresql_port_t:tcp_socket name_connect;

#!!!! This avc can be allowed using the boolean 'httpd_read_user_content'
allow httpd_t user_home_t:file read;
```

Notice that **both** rules are better solved by a boolean. Blindly running `audit2allow -M mymodule` and installing the result **grants whatever the process tried to do**, including things an attacker would try. Only build a module when no label, boolean or port fix exists, and **read the generated rules first**.

> [!warning] Hidden denials: `dontaudit`
> The policy silences some noisy denials (`dontaudit` rules). If a service fails but the audit log is empty, run `sudo semodule -DB` to **disable dontaudit** and rebuild, reproduce the problem, read the log, then restore with `sudo semodule -B`. *(Standard behaviour; not run in my sandbox.)*

---

## 9. Typical Services: What Needs Which Label

| Task | Types / commands |
| :--- | :--- |
| **Web content** (read-only) | `httpd_sys_content_t`: `/var/www/html` default; custom dirs via `semanage fcontext` |
| Web content the app **writes** | `httpd_sys_rw_content_t` (and `httpd_log_t` for logs) |
| Web server proxying to an app server | boolean `httpd_can_network_connect` |
| Web server on port 8080-ish / 8888 | `semanage port -a -t http_port_t -p tcp N` |
| **SSH on a custom port** | `semanage port -a -t ssh_port_t -p tcp N` |
| **Samba share** | `samba_share_t` on the directory; booleans `samba_enable_home_dirs` etc. |
| **NFS server** | `nfs_export_all_ro` / `nfs_export_all_rw` booleans; NFS home dirs: `use_nfs_home_dirs` |
| **Database in a non-standard datadir** (for example `/data/mysql`) | `semanage fcontext -a -t mysqld_db_t '/data/mysql(/.*)?'` + `restorecon -Rv /data/mysql` |
| **Containers (Podman/Docker)** | Container processes run as `container_t`; mounted host directories need `container_file_t`: use the volume option **`:Z`** (private relabel) or **`:z`** (shared): `podman run -v /srv/data:/data:Z …`. See [[Podman]] |
| **Scripts run from systemd** | Put them in `/usr/local/bin` (type `bin_t`); a script in a home directory (`user_home_t`) gives `status=203/EXEC`. See [[Writing Scripts]] |
| **Backups restored from tar/rsync** | `restorecon -Rv /restored/path` (or relabel on the next boot) |

Rule of thumb: **new directory for a service = new `semanage fcontext` rule + `restorecon`**.

---

## 10. Users, Confinement and Logins (Brief)

```bash
id -Z                              # unconfined_u:unconfined_r:unconfined_t:s0-s0:c0.c1023
sudo semanage login -l             # Linux account -> SELinux user mapping (default: __default__ -> unconfined_u)
sudo semanage user -l              # the SELinux users and their roles
```

In the targeted policy ordinary logins map to `unconfined_u`, so **you** are not restricted; **daemons** are. Stricter mappings (`staff_u`, `user_u`) can confine human users and are used in hardened environments. `semanage login -a -s user_u alice` maps one account. Details: Advanced A6.

---

## 11. Boot, Relabeling and Recovery

- **Full relabel** (after disabling SELinux, restoring from backup, or mass mislabeling): `sudo touch /.autorelabel && sudo reboot`. The next boot relabels the whole filesystem (slow, then reboots again).
- **Relabel part of the tree**: `sudo restorecon -Rv /path` (no reboot).
- **Enabling SELinux that was disabled:** set `SELINUX=permissive`, `touch /.autorelabel`, reboot, check the log, **then** set `enforcing`. Going straight to enforcing with unlabeled files can stop the machine from booting.
- **Rescue:** at GRUB add `enforcing=0` to the kernel line for one boot; to bypass SELinux entirely `selinux=0`. See [[GRUB]] and [[systemd Targets|systemd Targets]].
- **Cloud and kickstart images:** SELinux is part of the default image; if a cloud-init or Ansible job writes files into non-default paths, add the `fcontext` rule in the same job.

---

## 12. The Ubuntu Side: AppArmor

Ubuntu and Debian use **AppArmor**, not SELinux. Both are MAC systems, but they work differently:

| | **SELinux** (RHEL family; SLES 16 and openSUSE now default to it too) | **AppArmor** (Ubuntu, Debian; SLES 15 and older openSUSE) |
| :--- | :--- | :--- |
| Identifies objects by | **Labels** stored on files (extended attributes) | **Paths** (`/var/www/**`) |
| Policy lives in | Binary policy modules; managed with `semanage` | Text profiles in `/etc/apparmor.d/` |
| Scope | Whole system, every object labeled | Only programs that have a profile |
| Moving a file | **Keeps its label**: can break access | Path changed = profile may no longer match |
| Complexity | Higher, very fine-grained | Lower, easier to read |
| Status command | `getenforce`, `sestatus` | `sudo aa-status` |
| Modes | enforcing / permissive | **enforce** / **complain** |
| Switch a profile | `semanage permissive -a TYPE` | `sudo aa-complain /path/to/profile`, `sudo aa-enforce …` |
| Denials logged in | `/var/log/audit/audit.log`, journal | Kernel log: `journalctl -k \| grep -i apparmor` (or audit log if auditd runs) |
| Snap, container confinement | `container_t` types | Snaps and Docker/LXD confine through AppArmor profiles |

Quick AppArmor commands (details in [[AppArmor]]):

```bash
sudo aa-status                                   # loaded profiles, enforce vs complain, confined processes
sudo aa-complain /etc/apparmor.d/usr.sbin.nginx  # log only, do not block
sudo aa-enforce  /etc/apparmor.d/usr.sbin.nginx
sudo systemctl reload apparmor                   # reload profiles
sudo journalctl -k | grep -i 'apparmor="DENIED"' # find denials
```

As on RHEL: **do not disable the framework to fix one application**; put the single profile in complain mode, adjust it, and re-enforce.

---

## RHEL vs Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma / Fedora | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default MAC | **SELinux, enforcing** | **AppArmor**, enforcing for shipped profiles |
| Status | `getenforce`, `sestatus` | `aa-status` |
| Persistent mode | `/etc/selinux/config` | Profiles in `/etc/apparmor.d/` |
| Main admin tool | `semanage`, `restorecon`, `setsebool` | `aa-genprof`, `aa-logprof`, `aa-complain`, `aa-enforce` |
| Package for `semanage` | `policycoreutils-python-utils` | Only if you install SELinux (`selinux-basics`; **not** the Ubuntu default and not recommended) |
| Denial log | `/var/log/audit/audit.log`, `journalctl -t setroubleshoot` | `journalctl -k`, `/var/log/syslog`, `dmesg` |
| Friendly diagnosis | `sealert` (`setroubleshoot-server`) | `aa-logprof` |
| Containers | `container_t`; `:Z` / `:z` volume labels | AppArmor profile (`docker-default`, `containers-default`) |
| Exam relevance | **Core RHCSA topic** | Linux+ asks for the concepts |

---

## What You Will Stumble Upon at Work

1. **"Everything looks fine but I get `Permission denied` / `403`."** Check `ls -Z` and `ausearch -m AVC -ts recent` before touching permissions.
2. **Files `mv`'d into a service directory keep the old label.** `restorecon -Rv` fixes it; use `cp` next time.
3. **`chcon` "worked yesterday".** A relabel or `restorecon` reset it. Create the `semanage fcontext` rule instead.
4. **`setsebool` without `-P` is lost at reboot.** The service breaks again on Monday.
5. **"Just disable SELinux."** Common advice on forums; refuse it. Use permissive to diagnose, then fix the cause. Mention it in tickets so the team learns.
6. **App moved to `/data`, `/opt`, `/srv` or a new mount.** Needs an `fcontext` rule and `restorecon`.
7. **A new filesystem or restored backup is unlabeled.** Run `restorecon -Rv` (or `/.autorelabel`).
8. **Nginx/Apache reverse proxy returns 502**: `httpd_can_network_connect` is off.
9. **`semanage` not found on a minimal image.** Install `policycoreutils-python-utils`.
10. **The audit log is empty but the app still fails.** `dontaudit` rules hide it: `semodule -DB`.
11. **Cloned VMs and cloud images with different modes.** Check `sestatus` in your build checks.
12. **A systemd service fails with `203/EXEC`** and `ls -l` looks fine: the script sits in a home directory with `user_home_t`.
13. **Docker/Podman bind mounts get `Permission denied` on RHEL.** Add `:Z`.
14. **`audit2allow -M` on every denial** ends with a policy that allows far too much. Review each rule.
15. **Third-party installers** (monitoring agents, vendor software) ship without SELinux support. Ask the vendor, or add a narrow module.
16. **SELinux is enforcing in production but permissive in staging.** Tests pass, production breaks. Keep environments the same.

---

## Legacy vs Modern

| Legacy habit | Modern approach |
| :--- | :--- |
| `SELINUX=disabled` to make it work | Fix the label, boolean or port; keep **enforcing** |
| `setenforce 0` left on "temporarily" | Permissive only for diagnosis, then `setenforce 1` |
| `chcon -R` on production | `semanage fcontext -a` + `restorecon -Rv` |
| `chmod 777` to fix `Permission denied` | Check the SELinux label first; 777 never fixes a MAC denial |
| `setsebool` (no `-P`) | `setsebool -P` |
| Read raw audit lines by hand only | `ausearch … \| audit2why`, `sealert` |
| `audit2allow -M` for every denial | Label, boolean, port first; custom module as the last resort, reviewed |
| `restorecond`, ad-hoc `fixfiles` runs | `restorecon -Rv` on the specific tree; `/.autorelabel` for a full relabel |
| Hand-set contexts on each server | Configuration management (Ansible `sefcontext`, `seboolean`, `seport` modules) |

---

> [!failure] Common beginner mistakes
> - Treating SELinux as an obstacle and disabling it
> - Changing a label with `chcon` and thinking it is permanent
> - Adding an `fcontext` rule but forgetting `restorecon`
> - Using `setsebool` without `-P`
> - Running `restorecon` on the wrong path (it only fixes what the policy says; with no rule it just resets to the generic type)
> - Reading `ls -l` only, never `ls -Z`
> - Forgetting the **firewall** when opening a new port (SELinux, config and firewall are three separate checks)
> - Installing audit2allow modules without reading them
> - Moving from Disabled to Enforcing without a relabel
> - Using `mv` instead of `cp` for content going into a confined service directory

---

## Hands-On Certification Checklist
- [ ] Show the current and the persistent SELinux mode with `getenforce` and `sestatus`; switch to permissive and back, then make `/etc/selinux/config` say `enforcing`
- [ ] Read the context of a file (`ls -Z`), a process (`ps -eZ`) and yourself (`id -Z`); name the type of each
- [ ] Serve a page from `/srv/web` with Apache using `semanage fcontext` + `restorecon`; prove it with `curl localhost`; reboot and confirm it persists
- [ ] Move a file with `mv` into `/var/www/html`, observe the wrong label and the failure, and repair it with `restorecon -Rv`
- [ ] Run Apache on port 8888: allow it with `semanage port`, set `Listen 8888`, open the firewall, and test it
- [ ] Allow a reverse proxy with `setsebool -P httpd_can_network_connect on`; list your customised booleans with `semanage boolean -l -C`
- [ ] Trigger a denial, find it with `ausearch -m AVC -ts recent`, explain it in one sentence (who, what, which class), and fix it with the right method
- [ ] Use `semanage fcontext -l -C` and `semanage port -l -C` to audit your local customisations
- [ ] Run `podman run -v /srv/data:/data:Z …` and explain what `:Z` did to the label
- [ ] (Ubuntu) Run `aa-status`, put one profile in complain mode, and put it back in enforce mode

---

## Self-Check Questions

> [!question]- Why doesn't `chmod 777` fix an SELinux denial?
> SELinux is a second, independent check. It can only **deny** more; both the normal permissions and the policy must allow the action.

> [!question]- Which part of the context matters in the targeted policy?
> The **type** (third field), such as `httpd_sys_content_t`. Process types are called domains (`httpd_t`).

> [!question]- Difference between `chcon` and `semanage fcontext` + `restorecon`?
> `chcon` changes one label now and records nothing; a relabel undoes it. `semanage fcontext` stores a rule in the policy; `restorecon` applies the rules to files. Only the second survives.

> [!question]- You `mv` a website from your home directory into `/var/www/html` and get a 403. Why, and what is the fix?
> `mv` keeps the file's old label (`user_home_t`). Run `restorecon -Rv /var/www/html` (and use `cp` next time).

> [!question]- What does `setsebool -P` do that `setsebool` doesn't?
> It writes the change to the policy store so it survives a reboot.

> [!question]- Apache must listen on 8888. List everything that has to change.
> `semanage port -a -t http_port_t -p tcp 8888`, `Listen 8888` in the config, a firewall rule for 8888/tcp, then restart the service.

> [!question]- How do you tell whether a failure is caused by SELinux?
> Look for AVC denials (`ausearch -m AVC -ts recent`), or switch to permissive to test; if the problem disappears, SELinux was the cause. Then return to enforcing and fix it properly.

> [!question]- Read this: `avc: denied { read } ... scontext=...httpd_t... tcontext=...user_home_t... tclass=file`
> The web server domain `httpd_t` was denied `read` on a file labeled `user_home_t`: the file's label is wrong for web content (should be `httpd_sys_content_t`).

> [!question]- Why is blindly installing an `audit2allow` module a bad idea?
> It grants every action that the process attempted, including malicious or accidental ones. A label, boolean or port fix is narrower and usually the intended answer.

> [!question]- What is the difference between SELinux and AppArmor?
> SELinux uses **labels on objects**, covers the whole system and is more fine-grained; AppArmor uses **path-based profiles** for chosen programs and is simpler. RHEL uses SELinux; Ubuntu uses AppArmor.

> [!question]- How do you relabel the entire filesystem on next boot?
> `sudo touch /.autorelabel` then reboot.

---

## Advanced

### A1. Levels, MCS and container isolation
The fourth context field is the **level** (`s0:c123,c456`). In the targeted policy, **MCS (multi-category security)** adds *categories* so processes of the same type cannot touch each other's data. Podman, Docker and libvirt give each container or VM a **random category pair**, so two containers (both `container_t`) cannot read each other's files. That is what `:Z` sets for a private mount. **MLS** (multi-level security) enforces classification hierarchies and is used in government environments, not on ordinary servers.

### A2. Writing a custom policy module (last resort)
```bash
# 1. Reproduce the denial in enforcing mode, then build from only that service's denials
sudo ausearch -c 'myapp' --raw | audit2allow -M myapp_local     # writes myapp_local.te and myapp_local.pp
cat myapp_local.te                                              # READ IT. Is every rule really intended?
sudo semodule -i myapp_local.pp                                 # install
sudo semodule -l | grep myapp_local                             # confirm
sudo semodule -r myapp_local                                    # remove it later
```
Keep modules small, one per application, with the `.te` source stored in version control. *(audit2allow output verified on sample denials; module build/install needs the live kernel and was not run.)* To start from scratch for a service, `sepolicy generate` creates a policy skeleton.

### A3. Exploring the policy with `sesearch` and `seinfo`
```bash
sesearch --allow -s httpd_t -t httpd_sys_content_t -c file -p read    # may httpd read web content?
sesearch --allow -s httpd_t -c file -p write                          # what file types may httpd write to?
seinfo -b | grep httpd                                                # all httpd booleans
seinfo -t | grep -c .                                                 # number of types (my Debian policy: ~4000)
```
From my test: the read rule exists (via the `httpd_ro_content` attribute), while the write rule for `httpd_sys_content_t` exists **only inside a boolean-gated combination** (`httpd_builtin_scripting && httpd_unified && httpd_enable_cgi`), i.e. denied by default. The types `httpd_t` may write to include `httpd_cache_t`, `httpd_lock_t`, `httpd_tmp_t`, `httpd_var_lib_t`. The man pages `httpd_selinux(8)` and friends (package `selinux-policy-doc`, then `man -k _selinux`) document each service's types and booleans.

### A4. `dontaudit` and noisy denials
`semodule -DB` disables dontaudit rules; `semodule -B` rebuilds the normal policy. Leave dontaudit enabled in daily operation: it hides harmless denials (such as a process probing a file it does not need).

### A5. systemd, `runcon` and process transitions
A daemon's domain is set when systemd launches an executable labeled for that daemon (a **domain transition**: for example `init_t` runs a file typed `httpd_exec_t` and the process becomes `httpd_t`). That is why a third-party binary copied to a random directory runs **unconfined or with the wrong domain**: it does not carry the right executable type. Check with `ps -eZ`. `runcon -t TYPE command` runs a command in a given context (testing only), and a unit can set `SELinuxContext=`.

### A6. Mapping logins to SELinux users
`semanage login -a -s staff_u alice` confines the account `alice` to the `staff_u` user (`sudo` is still possible via roles); `user_u` blocks `sudo` and setuid programs; `sysadm_u` is a stricter admin role. The booleans `selinuxuser_*` and `unprivuser_*` toggle what confined users may do. Remove a mapping with `semanage login -d alice`.

### A7. Auditing and fleet management
- `auditd` rate limits can drop denials under load; check `auditctl -s` (`lost`).
- `ausearch -i` interprets numeric IDs; `aureport -a` summarises AVCs.
- **Ansible** modules `ansible.posix.seboolean`, `ansible.posix.selinux`, `community.general.sefcontext` and `community.general.seport` apply fixes in a repeatable way; see [[Ansible Basics|Ansible Basics]].
- Compare labels against the policy rather than guessing: `matchpathcon -V /path` reports files whose label differs from the policy (`restorecon -nRv /path` also shows them without changing anything).

### A8. Policy lists and types differ by distribution
My policy tests used the Debian reference policy; **RHEL's `selinux-policy-targeted` has a different set of ports, booleans and rules**. For example, `http_port_t` on RHEL includes ports (such as 9000) that other policies assign elsewhere. Treat every list in this note as an example and query **your** system.

---

## Quick Cheat Sheet

```bash
getenforce ; sestatus ; sudo setenforce 0|1          # mode (runtime)   persistent: /etc/selinux/config
ls -Z ; ps -eZ ; id -Z ; ss -ltnpZ                   # contexts
matchpathcon /path                                   # what label SHOULD it have?
sudo restorecon -Rv /path                            # apply policy labels (-n dry run)
sudo semanage fcontext -a -t TYPE '/path(/.*)?'      # permanent label rule   (-l -C list local, -d delete, -e equivalence)
sudo chcon -t TYPE file                              # temporary label (lost on relabel)
getsebool -a | grep NAME ; sudo setsebool -P NAME on # booleans (-P = permanent)
sudo semanage boolean -l -C                          # booleans you changed
sudo semanage port -l | grep TYPE ; sudo semanage port -a|-m -t TYPE -p tcp N   # ports
sudo ausearch -m AVC,USER_AVC -ts recent | audit2why # diagnose denials
sudo sealert -a /var/log/audit/audit.log             # friendly report
sudo touch /.autorelabel && sudo reboot              # relabel everything
podman run -v /host:/ctr:Z …                         # relabel a bind mount for the container
# Ubuntu: aa-status ; aa-complain PROFILE ; aa-enforce PROFILE
```

---

## Connections
- **Parent:** [[18 - Security Hardening]]
- **Sibling Sub-Nodes:** [[AppArmor]], [[Firewall]], [[Sudoers & PAM|Sudo_and_PAM]], [[fail2ban & Brute-Force Defence]], [[Auditd]], [[TLS Certificates]], [[CIS Baselines & OpenSCAP|Hardening_Baselines]]
- **Related Spine Notes:** [[File Permissions]], [[Mounts]], [[Filesystems]], [[09 - Service Management (systemd)]], [[Authentication Logs]], [[SSH & Tunneling]], [[Podman]], [[Writing Scripts]], [[GRUB]]
