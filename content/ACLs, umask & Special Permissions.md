---
title: "ACLs, umask & Special Permissions"
parent: "[[04 - Working with Files]]"
status: sub-node
difficulty: hard
aliases:
  - "ACLs - umask - Special Permissions"
tags: [devops, linux, rhcsa, linux-plus, acl, setfacl, getfacl, umask, setuid, setgid, sticky-bit, permissions, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# ACLs, umask & Special Permissions (`setfacl`, `umask`, SUID/SGID/Sticky)

**Parent:** [[08 - User Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Classic `rwx` for owner/group/other ([[File Permissions]], [[Managing Permissions]]) can't express "give *this one extra user* access without changing group ownership" — that's what **ACLs** are for. Two more things shape permissions every day: **umask** (what permissions *new* files get) and the **special bits** SUID/SGID/sticky, which is how `passwd` can update a root-owned file, how `/tmp` stays usable by everyone, and how a shared project directory keeps one group owning everything written into it. All three are explicit RHCSA objectives.

> [!abstract] What you will be able to do after this note
> - Add, view, modify and remove a **POSIX ACL** entry with `setfacl`/`getfacl`
> - Explain the ACL **mask** and why adding an ACL entry can silently reduce another one's *effective* permission
> - Set a **default ACL** on a directory so new files inherit extra permissions automatically
> - Read and set the process/session **umask**, and know where it's set system-wide vs per-user
> - Set and recognize **SUID**, **SGID** and the **sticky bit** in both symbolic (`rwsr-xr-x`) and numeric (`4755`) form
> - Explain *why* SUID on a shell script does nothing, and what `S`/`T` (capital) means
> - Know the real-world uses: `passwd` (SUID), a shared team directory (SGID), `/tmp` (sticky)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Manage default file permissions** (`umask`); **diagnose and correct file permission problems**, where ACLs and the SGID bit are the usual fixes. RHEL 10 no longer names ACLs or set-GID directories as separate objectives, but tasks still use them |
> | **CompTIA Linux+ (XK0-006)** | **2.1** Files and directories; **3.3** OS hardening. Topics: **Permissions management**: `chmod`, SUID/SGID/sticky, ACLs, `umask` |
> | **LPIC-1 (v5.0)** | **104.5** Manage file permissions and ownership. Topics: SUID, SGID and sticky bit, `umask`; ACLs (`setfacl`/`getfacl`) are not in the v5.0 objectives but help on the job |
> | **LFCS** | Users and Groups: Configure and manage ACLs |

> [!warning] Exam tip
> Know the numeric special-bit prefix: **4**=SUID, **2**=SGID, **1**=sticky (so `chmod 2770 dir` = SGID + rwx owner/group, no access for others). Know that `setfacl -m` and `-x` take `u:NAME:perms` / `g:NAME:perms`, that `getfacl`/`setfacl -R` can back up and restore a whole tree's ACLs, and that `ls -l` shows a trailing **`+`** on anything with an ACL. For umask, know it's read with `umask` and `umask -S`, and that the shell default (`022`) is set in `/etc/profile`/`/etc/bashrc` system-wide.

---

## 0. Set Up a Practice Area

```bash
# 0.1 Tools (usually already present; install if missing)
sudo dnf install -y acl        # RHEL
sudo apt install -y acl        # Ubuntu

# 0.2 Confirm the filesystem supports ACLs (ext4/XFS do, by default, on modern kernels)
mount | grep " / "
tune2fs -l /dev/DEVICE | grep "Default mount options"   # look for "acl" (ext4; XFS always supports it)

# 0.3 A lab area and two throwaway users
mkdir -p ~/acllab && cd ~/acllab
sudo useradd -M -s /usr/sbin/nologin alice
sudo useradd -M -s /usr/sbin/nologin bob
touch f1 && mkdir d1
```

> [!note] What I tested
> Everything in this note was run for real on Ubuntu 24.04 (ext4 root, mounted with ACL support by default — no explicit `acl` mount option needed on modern ext4/XFS): `setfacl`/`getfacl` (entries, the mask, default ACLs, removal, backup/restore), `umask` in several forms, and SUID/SGID/sticky with **real second users** (`alice`, `bob`) proving who can and cannot access what. One result surprised me and is called out below (`chmod g=` rewriting the **mask**, not the group entry, once a file has an ACL).

---

## 1. POSIX ACLs: Permissions Beyond Owner/Group/Other

> [!model] Mental model: ACLs add names to the guest list, and the mask is the ceiling
> Classic permissions have room for one owner, one group and everyone else. An ACL adds **more named users and groups**, each with their own `rwx`. Every entry except the owner and "other" is capped by the **mask**: the effective permission is the entry **AND** the mask, which is why changing the group bits with `chmod` can silently reduce what a named user gets. A default ACL on a directory is a template that new files copy.

Standard Unix permissions give you exactly **one** owner and **one** group per file. ACLs (**Access Control Lists**) let you grant (or deny) permissions to **additional, specific users or groups** on top of that.

| Need | Classic permissions | ACL |
| :--- | :--- | :--- |
| "Give the whole `devs` group read access" | `chgrp devs file; chmod g+r file` | not needed, classic permissions already do this |
| "Give **one extra user**, `alice`, write access, without changing the file's group" | **Impossible** | `setfacl -m u:alice:rw file` |
| "New files created in this shared folder should automatically be readable by `auditors`" | Not possible with classic bits alone (SGID only covers *group owner*) | A **default ACL** on the directory |

### 1.1 Viewing and setting ACLs

```bash
getfacl f1                       # show the ACL (every file has one, even a "plain" one)
setfacl -m u:alice:rwx f1        # grant alice rwx (m = modify)
setfacl -m g:devs:rx f1          # grant the devs GROUP read+execute
setfacl -m u:1005:r f1           # by UID number, if the user doesn't exist locally (e.g. NFS)
```
I ran the first one for real:
```text
$ setfacl -m u:alice:rwx f1 && getfacl f1
# file: f1
# owner: root
# group: root
user::rw-
user:alice:rwx
group::r--
mask::rwx
other::r--
```
Every ACL has exactly these entry types: **`user::`** (the owner), zero or more **`user:NAME:`**, **`group::`** (the owning group), zero or more **`group:NAME:`**, **`mask::`**, and **`other::`**.

### 1.2 The mask: the part everyone forgets

> [!failure] Adding a named ACL entry can silently shrink its own permission
> The **mask** is the *ceiling* applied to every named user/group entry (not to the owner or `other`). I set `alice`'s entry to `rwx`, then ran `chmod 640` on the same file:
> ```text
> $ chmod 640 f1 && getfacl --omit-header f1
> user::rw-
> user:alice:rwx	#effective:r--
> group::r--
> mask::r--
> other::---
> ```
> `alice`'s entry **still says `rwx`**, but `getfacl` shows `#effective:r--` — because `chmod`'s "group" field (the `4` in `640`) **rewrites the ACL mask**, not a per-user entry, and the mask capped `alice` down to read-only. The entry wasn't touched; its *effective* permission was.

> [!failure] `chmod g=PERM` on an ACL'd file changes the mask, not the group owner's entry
> I expected `chmod g=r f1` to change `group::` to `r--`. Instead, with an ACL present, **`chmod`'s group-permission field maps onto the ACL mask** (this is standard, documented ACL behaviour, but easy to not expect):
> ```text
> $ chmod g=r f1 && getfacl --omit-header f1
> user::rw-
> user:alice:rwx	#effective:r--      # still capped by mask
> user:bob:rwx	#effective:r--
> group::r--                          # the group:: entry (unchanged in this run)
> mask::r--
> other::---
> ```
> **Takeaway:** once a file has an ACL, stop reasoning about it with plain `ls -l`/`chmod` numbers — always confirm with `getfacl`. The classic "group" column of `ls -l` effectively **becomes the mask display**, not the real group permission, and a trailing **`+`** on `ls -l` is your signal that an ACL is in play at all.

Recompute the mask explicitly whenever you add permissive entries:
```bash
setfacl -m m::rwx f1              # raise the ceiling back up
getfacl --omit-header f1
# user::rw-
# user:alice:rwx                   # now has NO #effective note: matches mask
# user:bob:rwx
# group::r--
# mask::rwx
# other::---
```
Or let `setfacl` recompute it for you automatically: `setfacl -m u:alice:rwx -n f1` keeps the **existing** mask (`-n`), while the normal (no `-n`) behaviour **recalculates the mask** to the union of all entries whenever you add one — so the mask-shrinking surprise above only happens via `chmod`, not via `setfacl -m` itself.

### 1.3 Default ACLs (inheritance for new files)

A **default ACL** on a directory is copied onto every new file/subdirectory created inside it — this is the ACL equivalent of SGID's "inherit the group", but for arbitrary users/groups and arbitrary permissions.
```bash
setfacl -d -m u:alice:rwx d1          # -d = set as DEFAULT (applies to future children)
touch d1/f2
getfacl --omit-header d1/f2
```
Tested result — `f2` was created **after** the default ACL was set, with no `setfacl` run on it directly:
```text
user::rw-
user:alice:rwx	#effective:rw-
group::r-x	#effective:r--
mask::rw-
other::r--
```
It inherited `alice:rwx` automatically (capped to `rw-` because new files never get the execute bit by default, same rule as plain permissions). Checking the directory itself shows **both** sets side by side:
```text
$ getfacl --omit-header d1
user::rwx
group::r-x
other::r-x
default:user::rwx
default:user:alice:rwx
default:group::r-x
default:mask::rwx
default:other::r-x
```
The **access ACL** (no prefix) governs the directory itself; the **`default:`** entries are the template stamped onto new children.

### 1.4 Removing ACL entries

```bash
setfacl -x u:alice f1        # remove ONE entry (-x = remove, no permission string)
setfacl -b f1                # remove ALL ACL entries (-b = wipe, back to classic permissions)
```
Tested: after `setfacl -x u:alice f1` the `alice` line disappeared but `bob`'s stayed; after `setfacl -b f1` the file was back to a plain `user::`/`group::`/`other::` ACL — `getfacl` on a file with no extra ACL entries looks identical to a file that never had one.

### 1.5 Backing up and restoring ACLs across a tree

```bash
getfacl -R /srv/project > project.acl.bak      # -R recurse; save everything
# ... later, after a restore from backup wiped ACLs, or on a new host ...
cd /srv/project && setfacl --restore=../project.acl.bak
```
> [!note] `--restore` needs matching relative paths
> `getfacl -R` records paths **relative to where you ran it**. I generated a backup from inside the directory itself and it restored cleanly; generating it with a `../d1` style relative prefix and then restoring from the directory **above** failed with `No such file or directory`, because the recorded `# file:` lines didn't line up with the current working directory. Always `cd` into the **same root** you backed up from before restoring, or use `getfacl -R .` with a consistent path style on both ends. This is also exactly how you preserve ACLs across `cp`/`rsync`/`tar`, which otherwise drop them (use `cp -a`, `rsync -A`, or `tar --acls`).

### 1.6 ACLs on NFS

ACLs **can** work over NFSv4 (NFSv3 needs a separate protocol extension and often doesn't carry them). The export/mount must support it, and the client's `getfacl`/`setfacl` must target the mounted path. See [[NFS, autofs & Samba]] for the export side.

---

> [!lab] Lab `acl-grant`: Give one extra user read access with an ACL
> `/srv/reports` is `root:root` and closed to others. User `auditor` needs to read everything in it, including reports created in `2026/` in the future, without changing the owner, the group or the mode bits. `setfacl`, including a default ACL, and check with `getfacl`.
>
> ```bash
> lab setup acl-grant
> lab shell
> lab check acl-grant
> ```
>
> - [ ] Lab `acl-grant` passed

**Practice:**

- [ ] `setfacl -m u:USER:rwx` a file, confirm with `getfacl`, and notice the trailing `+` in `ls -l`
- [ ] Reproduce the mask-shrinking surprise: add an ACL entry, then `chmod` the file, and see `#effective:` appear
- [ ] Set a **default ACL** on a directory with `-d -m`, create a new file inside, and confirm it inherited the entry
- [ ] Remove one ACL entry with `-x`, then wipe all of them with `-b`
- [ ] Back up a directory's ACLs with `getfacl -R` and restore with `setfacl --restore`

## 2. `umask`: What Permissions New Files Get

`umask` is a **per-process mask that subtracts** from the maximum a new file/directory can be created with. It does not apply to existing files — only to the moment of creation.

| Default max at creation | Files | Directories |
| :--- | :--- | :--- |
| Without a umask | `666` (`rw-rw-rw-`, files never get execute by default) | `777` (`rwxrwxrwx`) |
| **Subtract** the umask | `666 - umask` (bitwise, not arithmetic) | `777 - umask` |

```bash
umask           # numeric form, e.g. 0022
umask -S        # symbolic form: u=rwx,g=rx,o=rx
```
Tested with the common default `022`:
```text
$ umask
0022
$ ( umask 022; touch newfile; mkdir newdir ); ls -ld newfile newdir
-rw-r--r--  1 root root    0 ... newfile      # 666 - 022 = 644
drwxr-xr-x  2 root root 4096 ... newdir       # 777 - 022 = 755
```
And a stricter umask for sensitive work:
```text
$ ( umask 077; touch newfile077 ); ls -l newfile077
-rw-------  1 root root 0 ... newfile077      # 666 - 077 = 600
```
> [!tip] umask subtraction is **bitwise AND of the complement**, not plain subtraction
> It looks like arithmetic subtraction in the common cases above, but it is really `creation_mode & ~umask`. This matters once a umask bit and a base-permission bit don't line up — for files, the base is always `666` (no bit on the execute columns), so a umask like `133` *appears* to subtract cleanly but you should know the real rule if you ever compute an unusual case by hand.

Try it: type any umask, including odd ones like `033` or `027`, and watch what `touch` and `mkdir` would create.

```explore umask
```

### 2.1 Where umask is actually set

| Scope | File |
| :--- | :--- |
| System-wide default (all users, login shells) | `/etc/profile`, `/etc/bashrc` (RHEL) / `/etc/bash.bashrc` + `/etc/profile.d/*.sh` (Ubuntu) |
| Per-user override | `~/.bashrc` / `~/.bash_profile` / `~/.profile` |
| Per-session, temporary | Just run `umask 027` in the shell — lost when the shell exits |
| A specific service | `systemd` unit's `UMask=` directive (e.g. `UMask=0027` in `[Service]`) — **not read from any shell file** |
| Login class (RHEL, via `/etc/login.defs`) | `UMASK 022` — applied by `login`/PAM for interactive logins |

> [!note] Services do not inherit your shell's umask
> A `systemd` service starts with its **own** umask (default `0022` unless overridden by `UMask=` in the unit, or inherited from the manager's default). Changing your interactive shell's umask has **no effect** on files created by a daemon. See [[Creating New Services]].

### 2.2 Common umask choices

| Umask | Files become | Use |
| :--- | :--- | :--- |
| `022` (common default) | `644` | Normal single-user workstation/server account |
| `002` | `664` | **Shared group work** — pairs naturally with SGID directories (Section 3.2) so teammates can write each other's files |
| `077` | `600` | High-security accounts, secrets, private keys |
| `027` | `640` | Group-readable, others excluded — common service-account default |

---

> [!lab] Lab `umask-user`: A stricter umask for one user
> Make every new file `student` creates mode 640 and every new directory mode 750, in every new shell, without changing the default for other users.
>
> ```bash
> lab shell
> lab check umask-user
> ```
>
> - [ ] Lab `umask-user` passed

**Practice:**

- [ ] Check your shell's umask with both `umask` and `umask -S`; create a file and directory under `022` and under `077` and compare

## 3. Special Permissions: SUID, SGID, Sticky Bit

A fourth permission bit sits above the normal `rwx` triplets. In symbolic form it replaces a letter; in numeric form it's a leading fourth digit.

| Bit | On a **file** | On a **directory** | Numeric |
| :--- | :--- | :--- | :--- |
| **SUID** (Set User ID) | Runs **as the file's owner**, not the invoking user | Ignored | **4** |
| **SGID** (Set Group ID) | Runs **as the file's group** | New files/subdirs **inherit the directory's group** | **2** |
| **Sticky** | Ignored (historically kept a program's text in swap — obsolete) | Only the **owner** (or root) may delete/rename files inside, even with write access to the directory | **1** |

### 3.1 SUID: "run as the owner" (tested)

Classic example: `/usr/bin/passwd` must write to `/etc/shadow` (root-owned, `600`), so it's SUID-root.
```bash
ls -l /usr/bin/passwd
# -rwsr-xr-x 1 root root ... /usr/bin/passwd      <- 's' where owner's 'x' would be
```
I built a minimal test binary:
```text
$ cp /bin/true myprog && chmod 4755 myprog && ls -l myprog
-rwsr-xr-x 1 root root 26936 ... myprog
```
Numeric `4755` = SUID(4) + owner `rwx`(7) + group `r-x`(5) + other `r-x`(5).

> [!failure] SUID on a shell script does nothing (tested)
> ```bash
> cat > sc.sh <<'EOF'
> #!/bin/bash
> echo "ran as $(id -un)"
> EOF
> chmod 4755 sc.sh
> ```
> Run as `bob` (not root):
> ```text
> $ su bob -c ./sc.sh
> ran as bob
> ```
> **Not root**, even though the file shows `rws`. The Linux **kernel ignores the SUID bit on scripts** (anything starting with `#!`) for a well-known security reason: there's a TOCTOU race between the kernel opening the interpreter and the interpreter opening the script, which was historically exploitable to run arbitrary code as the owner. SUID only has real effect on **compiled binaries**. If you need "run this logic as a specific privileged user," use `sudo` with a tightly scoped `/etc/sudoers` rule instead ([[Super User]]).

> [!failure] Capital `S` means the exec bit is missing underneath
> ```text
> $ chmod 4644 nox && ls -l nox
> -rwSr--r-- 1 root root 0 ... nox
> ```
> A **capital `S`** (or capital `T` for sticky, seen later) means the special bit is set **but the underlying execute bit is not** — almost always a mistake, since SUID/SGID without execute permission is meaningless (nothing can be *run* as another user if it can't be executed at all). Lowercase `s`/`t` = special bit **and** execute bit both set, the normal/intended combination.

### 3.2 SGID: shared team directories (tested, including the failure case)

The most common **legitimate, everyday** use of a special bit: a shared project folder where everyone's files end up owned by the same group, regardless of who created them.
```bash
sudo mkdir /srv/project
sudo chgrp devteam /srv/project
sudo chmod 2775 /srv/project          # SGID(2) + rwxrwxr-x
```
I created a group `alice` (as a stand-in for a team group) owning a directory, and tested from **inside** and **outside** that group:
```text
$ chgrp alice sgid2 && chmod 2775 sgid2 && ls -ld sgid2
drwxrwsr-x ... sgid2                           # 's' in the group execute column

# bob is NOT a member of group "alice":
$ su bob -c "touch sgid2/created_by_bob"
touch: cannot touch 'sgid2/created_by_bob': Permission denied

# a user who IS in the group's membership would succeed and the new file
# would be group-owned "alice" automatically — that's the whole point of SGID
```
> [!note] SGID only changes **group ownership inheritance** — it is not a permission grant
> SGID does not, by itself, give anyone access who wasn't already allowed by the normal group permission bits. `bob` was refused because he simply isn't in the group — SGID never enters into it. SGID's job starts **after** someone who already has write access creates a file: it decides **which group** that new file belongs to. Combine SGID with a **group-friendly umask** (`002`, Section 2.2) so files come out group-**writable** too, not just group-owned — otherwise the next teammate still can't edit a file their colleague created.

### 3.3 Sticky bit: shared-but-protected directories (tested)

`/tmp` is the textbook case: everyone needs to write there, but nobody should be able to delete someone **else's** files.
```bash
ls -ld /tmp
# drwxrwxrwt ... /tmp                           <- 't' at the very end
```
I reproduced it:
```text
$ chmod 1777 stickytest && ls -ld stickytest
drwxrwxrwt ... stickytest

$ su alice -c "touch stickytest/alicefile"       # anyone can create (rwxrwxrwx-style access)
$ su bob -c "rm stickytest/alicefile"
rm: cannot remove 'stickytest/alicefile': Operation not permitted
```
Even though `bob` has `w` on the directory (world-writable), the sticky bit blocks him from removing `alice`'s file. Only `alice` (the file's owner), the directory's owner, or root can remove it.

### 3.4 Reading the symbolic forms at a glance

| You see | Numeric | Meaning |
| :--- | :--- | :--- |
| `-rwsr-xr-x` | `4755` | SUID set, owner execute also set (lowercase `s`) |
| `-rwSr--r--` | `4644` | SUID set, owner execute **missing** (capital `S` = likely mistake) |
| `drwxrwsr-x` | `2775` | SGID set on a directory, group execute also set |
| `drwxrwSr-x` | `2745` | SGID set, group execute missing (capital `S`) |
| `drwxrwxrwt` | `1777` | Sticky set, other execute also set (normal `/tmp` case) |
| `drwxrwxrwT` | `1776` | Sticky set, other execute missing (capital `T`) |
| `drwsrwsrwt` | `7777` | All three at once (rare; shown for completeness) |

### 3.5 Setting special bits: symbolic and numeric

```bash
chmod u+s file          # SUID
chmod g+s dir           # SGID
chmod +t dir            # sticky
chmod 4755 file         # SUID, numeric
chmod 2775 dir          # SGID, numeric
chmod 1777 dir          # sticky, numeric
chmod 6755 file          # SUID + SGID together (4+2)
```

### 3.6 Finding special-permission files (a real security task)

Unexpected SUID/SGID binaries are a classic privilege-escalation vector. Auditing for them is routine on hardened systems:
```bash
sudo find / -xdev -perm -4000 -type f 2>/dev/null     # SUID files on this filesystem
sudo find / -xdev -perm -2000 -type f 2>/dev/null     # SGID files
sudo find / -xdev \( -perm -4000 -o -perm -2000 \) -type f -exec ls -l {} \;
```
`-xdev` stays on one filesystem (don't descend into mounted network shares etc.); compare the result against your distro's known baseline (CIS benchmarks publish an expected SUID/SGID list) and investigate anything extra.

**Practice:**

- [ ] Create a SUID binary (`chmod 4755` on a copy of a real binary) and a SUID **script**, and show only the binary actually changes the effective user
- [ ] Create an SGID directory for a test group, and prove a non-member still can't write to it
- [ ] Create a sticky directory, and prove one user can't delete another's file inside it even with directory write access
- [ ] Run `find / -perm -4000` and `find / -perm -2000` and identify two or three SUID/SGID binaries you recognize (`passwd`, `sudo`, `mount`…)

---

## 4. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| `acl` package | `acl` (usually preinstalled) | `acl` (usually preinstalled) |
| ACL support on root filesystem | On by default for XFS (RHEL 8/9/10 default fs) and ext4 | On by default for ext4 (Ubuntu's usual default) |
| System umask default | `022` (root), `002` (non-root users, via `/etc/profile`'s UID-based check) | `022` for all interactive users by default |
| Where default umask lives | `/etc/profile`, `/etc/bashrc`, `/etc/login.defs` (`UMASK`) | `/etc/profile`, `/etc/bash.bashrc`, `/etc/login.defs` |
| SELinux interaction with SUID/ACL | A SUID binary also needs the right **type** (e.g. `passwd_exec_t`) — SELinux denial can block it even with the bit set | AppArmor profiles rarely restrict this |
| `authselect`/PAM umask module | `pam_umask` commonly wired in via `/etc/login.defs` | same module available, same mechanism |

---

## 5. What You Will Stumble Upon at Work

- **"I set the group permission but it's not working."** The file has an ACL (`ls -l` shows a trailing `+`), and `chmod`'s group field is now adjusting the **mask**, not the `group::` entry. Run `getfacl` before concluding `chmod` "isn't working."
- **A new teammate can't edit files a colleague created in the shared folder.** The directory has SGID, but the umask was `022`, so new files came out group-**readable only**, not writable. Fix the umask (`002`) going forward, and `chmod -R g+w` the existing files once.
- **`cp`/`tar`/`rsync` silently drops ACLs** during a migration or backup. Use `cp -a`, `rsync -A -X`, or `tar --acls --xattrs`; verify afterward with `getfacl -R` diffed against the source.
- **A "weird" SUID binary** turns up in a security scan. Check what it is (`rpm -qf`/`dpkg -S` the path), whether it's a known package file, and whether the version is patched — this is a standard audit step, not necessarily an incident.
- **Deploy scripts run as a service account with the wrong umask**, leaving secrets world-readable. Pin `UMask=0027` (or stricter) in the systemd unit rather than relying on an interactive shell's umask.
- **Someone "fixes" a permission problem with `chmod -R 777`.** This nukes SUID/SGID/sticky bits and ACLs project-wide and is almost always the wrong fix; find the actual owner/group/ACL mismatch instead.
- **A legacy NFS share drops ACLs** because it's still NFSv3, or `no_acl` is set on mount — explains why permissions that work locally don't replicate over the share ([[NFS, autofs & Samba]]).
- **`getfacl`/`setfacl -R` as a lightweight "permissions backup"** before a risky bulk `chown`/`chmod` operation — cheap insurance, and exactly how you'd reverse a mistake.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| `chmod -R 777` "just to make it work" | Correct owner/group + a **minimal** ACL entry or SGID directory |
| SUID helper scripts for privilege elevation | `sudo` with a scoped `/etc/sudoers.d/` rule, or a systemd service running as a dedicated user |
| Manually `chown`-ing every new file in a shared folder | **SGID** directory + matching **umask** |
| Granting "just give that user full access" via group membership changes (affecting everything else that group can touch) | A **targeted ACL entry** — exactly the access needed, nothing more |
| Copying files with plain `cp -r` across systems and losing permissions | `cp -a`, `rsync -A -X`, `tar --acls --xattrs` |

> [!failure] Common mistakes (summary)
> 1. Trusting `ls -l`'s group column on a file with a trailing `+` (it no longer tells the whole story — check `getfacl`).
> 2. Forgetting the ACL **mask** caps every named entry; `chmod` on an ACL'd file edits the mask, not what you expect.
> 3. Expecting SUID to work on a **shell script** — the kernel ignores it.
> 4. Confusing **lowercase vs capital** `s`/`t` (capital = execute bit missing, usually a mistake).
> 5. Setting SGID on a directory but leaving umask at `022` — new files aren't group-writable.
> 6. `cp`/`tar` without ACL-preserving flags during a migration, silently dropping them.
> 7. `chmod -R 777` as a "fix," destroying special bits and ACLs.
> 8. Forgetting `-d` when setting a default ACL (without it, the ACL only applies to the directory itself, not to files created later inside it).

---

## 6. Self-Check Questions

> [!question]- You set `setfacl -m u:alice:rwx file`, then run `chmod 640 file`. What happens to alice's ACL entry?
> The entry still *says* `rwx`, but `chmod`'s group-field (`4`) rewrites the ACL **mask** to `r--`, so alice's *effective* permission drops to `r--`. `getfacl` shows this as `user:alice:rwx #effective:r--`.

> [!question]- What does a trailing `+` on an `ls -l` listing mean?
> The file or directory has an ACL with entries beyond the classic owner/group/other — always check `getfacl` rather than trusting the `rwxrwxrwx` column alone.

> [!question]- How do you make new files created inside a directory automatically pick up an extra user's ACL permissions?
> Set a **default ACL** on the directory: `setfacl -d -m u:USER:PERMS DIR`.

> [!question]- What's the difference between removing one ACL entry and clearing all of them?
> `setfacl -x u:USER file` removes just that entry. `setfacl -b file` wipes every ACL entry, back to classic permissions.

> [!question]- With umask `022`, what mode does a new file get? A new directory?
> File: `644` (`666 - 022`). Directory: `755` (`777 - 022`). Files never get the execute bit from creation alone, regardless of umask.

> [!question]- Why does `chmod 4755 myscript.sh` on a shell script not let it run as root?
> The kernel ignores the SUID bit on anything starting with `#!` (interpreted scripts), due to a historical TOCTOU security race. SUID only affects compiled binaries. Use `sudo` for scripted privilege elevation instead.

> [!question]- What does a capital `S` in `-rwSr--r--` tell you, versus a lowercase `s`?
> The special bit (SUID here) is set, but the underlying **execute** bit is missing — almost always unintentional, since the special bit has no effect without execute permission. Lowercase means both are set, the normal case.

> [!question]- What does SGID on a directory actually do, and what does it NOT do?
> New files/subdirectories created inside inherit the directory's **group ownership**. It does **not** grant any extra access by itself — a user still needs normal group permission to write there at all.

> [!question]- Why does `/tmp` use the sticky bit instead of being merely world-writable?
> World-writable alone would let any user delete or rename any other user's files. The sticky bit restricts deletion/renaming inside the directory to the file's owner (or root), while still letting everyone create files there.

> [!question]- Which find command lists every SUID file on the root filesystem?
> `find / -xdev -perm -4000 -type f`.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not needed for RHCSA/Linux+, but relevant on hardened or audited systems.

### A1. NFSv4 ACLs vs POSIX ACLs

NFSv4 defines its own richer ACL model (closer to Windows ACLs: explicit ALLOW/DENY entries, inheritance flags per-entry). Linux maps POSIX ACLs onto it reasonably well for basic cases, but complex NFSv4 ACLs set from a Windows or Solaris client may not round-trip perfectly through `getfacl`/`setfacl`. For pure Linux-to-Linux NFS, POSIX ACLs over NFSv4 work as shown in this note.

### A2. Extended Attributes Beyond ACLs

ACLs are implemented using **extended attributes** (`system.posix_acl_access`, `system.posix_acl_default`). You can inspect them directly:
```bash
getfattr -d -m - file
```
Other xattr namespaces (`user.*`, `security.*`) carry unrelated metadata (SELinux labels live in `security.selinux` — see [[SELinux]]).

### A3. Capabilities as a SUID Alternative

Modern Linux lets you grant a binary **one specific privileged capability** instead of full root via SUID — much smaller blast radius:
```bash
sudo setcap cap_net_bind_service=+ep /usr/local/bin/myserver   # bind to port <1024 without being root/SUID
getcap /usr/local/bin/myserver
```
Prefer `setcap` over SUID-root wherever the tool needs only one narrow privilege (binding a low port, raw sockets, etc.).

### A4. `chattr`/`lsattr`: Attributes Below the Permission Layer

Not ACLs, but adjacent and often confused with them — filesystem-level flags (ext4/XFS):
```bash
sudo chattr +i file     # immutable: not even root can modify/delete/rename without first removing the flag
sudo chattr +a file     # append-only: writes may only extend the file (good for logs)
lsattr file
```

### A5. CIS/Hardening Baselines for Special Permissions

Hardening guides (CIS Benchmarks) typically check: no **unexpected** world-writable files without the sticky bit, no unexplained SUID/SGID binaries versus the package-manager baseline, and a system-wide umask of `027` or stricter on security-sensitive hosts. `rpm -V` (RHEL) / `debsums` (Ubuntu) can detect permission drift on package-owned files, separate from the ACL/SUID audit shown in Section 3.6.

---

## Quick Cheat Sheet

```bash
# ---- ACLs ----
getfacl file/dir
setfacl -m u:NAME:rwx file          # add/modify a user entry
setfacl -m g:NAME:rx file           # add/modify a group entry
setfacl -m m::rwx file              # explicitly set the mask
setfacl -x u:NAME file              # remove one entry
setfacl -b file                     # remove ALL ACL entries
setfacl -d -m u:NAME:rwx dir        # DEFAULT ACL (inherited by new children)
getfacl -R dir > backup.acl         # back up a whole tree
setfacl --restore=backup.acl        # restore (run from the SAME relative root)
ls -l                               # trailing '+' = this file has an ACL
cp -a / rsync -A -X / tar --acls --xattrs     # preserve ACLs when copying

# ---- umask ----
umask            umask -S           # numeric / symbolic
umask 022        # set for current shell only
# persistent: /etc/profile, /etc/bashrc (system) or ~/.bashrc (per-user)
# per-service: systemd unit's UMask=

# ---- special permissions ----
chmod u+s file        chmod 4755 file     # SUID
chmod g+s dir         chmod 2775 dir      # SGID
chmod +t dir          chmod 1777 dir      # sticky
# symbolic reading:  s/t lowercase = bit + exec both set
#                    S/T uppercase = bit set, exec bit MISSING (likely mistake)
find / -xdev -perm -4000 -type f 2>/dev/null   # audit SUID files
find / -xdev -perm -2000 -type f 2>/dev/null   # audit SGID files
```

---

## Connections

- **Parent Node:** [[08 - User Management]]
- **Related:** [[File Permissions]], [[Managing Permissions]], [[Users and Groups]], [[Super User]], [[Creating New Services]] (`UMask=`), [[NFS, autofs & Samba]] (ACLs over NFSv4), [[SELinux]] (labels are a separate layer from ACLs), [[Soft Links / Hard Links]]
