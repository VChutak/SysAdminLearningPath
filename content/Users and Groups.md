---
title: "Users and Groups"
parent: "[[08 - User Management]]"
status: sub-node
difficulty: medium
tags: [devops, linux, users, groups, passwd, shadow, groupadd, getent, nsswitch, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Users and Groups (`/etc/passwd`, `/etc/shadow`, `/etc/group`, `getent` & `newgrp`)

**Parent:** [[08 - User Management]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> The Linux kernel has **no idea what usernames or group names are**. Every file, every running process, and every permission check works with **numbers**: the **UID** (user ID) and **GID** (group ID). Names like `alice` or `docker` are translated to numbers in userspace by the **Name Service Switch (NSS)**, configured in `/etc/nsswitch.conf`, which looks them up in local files (`/etc/passwd`, `/etc/group`) or in directory services (LDAP, Active Directory, FreeIPA via **SSSD**). Understanding UIDs and GIDs, **primary vs. supplementary groups**, the special-purpose groups, and how lookups work prevents permission bugs across servers, NFS shares, and containers.

> [!abstract] What you will be able to do after this note
> - Read `/etc/passwd`, `/etc/shadow`, `/etc/group`, and `/etc/gshadow` field by field
> - Explain **UIDs and GIDs**, and why numbers matter more than names
> - Understand **primary vs. supplementary groups**, and which group new files get
> - Create, modify, and delete groups, and manage memberships (an RHCSA objective)
> - Know when group changes take effect (`newgrp`, re-login), and check what a session **really** has
> - Recognize **special groups** (`wheel`/`sudo`, `adm`, `docker`, `systemd-journal`, `dialout`, …) and their risks
> - Query users and groups correctly (`getent`) on local and directory-joined systems (`nsswitch.conf`, `authselect`)
> - Avoid UID/GID mismatch problems with NFS and containers

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create, delete, and modify local groups and group memberships*; *configure superuser access* (admin groups); *diagnose and correct file permission problems* (shared group directories with the set-GID bit are still a classic task, though no longer a named objective on RHEL 10). Rootless Podman and subordinate UIDs were RHEL 9 container topics |
> | **CompTIA Linux+ (XK0-006)** | **2.2** Local accounts. Topics: Services and User Management: users, groups, identity files; Security: privileged groups |
> | **LPIC-1 (v5.0)** | **107.1** Manage user and group accounts and related system files; **110.2** Setup host security. Topics: `/etc/passwd`, `/etc/shadow`, `/etc/group`, `getent`; shadow passwords |
> | **LFCS** | Users and Groups: Create and manage local user and group accounts |

Creating and deleting users, passwords, and password aging are covered in [[Create / Delete / Update Users|Create - Delete - Update]].

---

## 0. Set Up a Practice Area

```bash
sudo groupadd labteam
sudo useradd -m -s /bin/bash labalice
sudo useradd -m -s /bin/bash labbob
echo 'labalice:Lab123!' | sudo chpasswd; echo 'labbob:Lab123!' | sudo chpasswd
```
Clean up at the end: `sudo userdel -r labalice; sudo userdel -r labbob; sudo groupdel labteam`.

---

## 1. Identity Is Numbers

> [!model] Mental model: the kernel only knows numbers; names are a phone book
> Files and processes carry a UID and a GID, nothing else. Every time a tool shows a **name**, it looked the number up in a "phone book" (`/etc/passwd`, `/etc/group`, or a directory service through SSSD). Delete the entry and the files stay, now showing a bare number; give the number to someone else and they inherit the files.

```flow
dir: right
title: How ls -l turns a number into a name
file inode | owner UID 1000
-> ls asks NSS
nsswitch.conf | passwd: files sss
-> lookup
/etc/passwd or SSSD | 1000 = alice
-> prints
ls -l output | alice
```

```bash
id                     # uid=1000(alice) gid=1000(alice) groups=1000(alice),10(wheel)
id -u; id -g; id -G    # just the numbers: UID, primary GID, all GIDs
id -un; id -gn; id -Gn # just the names
ls -l /etc/hosts       # -rw-r--r--. 1 root root ...    (names, looked up via NSS)
ls -ln /etc/hosts      # -rw-r--r--. 1 0 0 ...          (what's REALLY stored: numbers)
stat -c '%u %g %U %G' /etc/hosts
```

What this means in practice:
- A file stores the **owner UID** and **group GID**, never the names.
- If you delete user `alice` (UID 1001), her files show **`1001`** instead of a name. If a new user later gets UID 1001, **they own those files** (see [[Create / Delete / Update Users|Create - Delete - Update]]).
- If `alice` is UID 1001 on server A but UID 1005 on server B, a file copied or shared via NFS between them appears to belong to a **different user** (section 9).
- Inside a container, UID 1000 may have a different **name** than UID 1000 on the host, but the kernel treats them the same (unless user namespaces remap them; section 9).

**Practice:**

Do these on **both** VMs.

- [ ] Compare `ls -l` and `ls -ln` on `/etc` and `/home`
- [ ] `podman run --rm -v ./data:/data:Z alpine touch /data/x` (`:Z` on RHEL; create `./data` first), then `ls -ln ./data`: which host UID owns the file?

---

## 2. The Identity Files

### 2.1 `/etc/passwd`: accounts (7 fields, world-readable)

```text
deploy : x : 1001 : 1001 : CI/CD Deployment User : /home/deploy : /bin/bash
└──┬─┘  └┬┘ └──┬─┘ └──┬─┘ └──────────┬──────────┘ └──────┬─────┘ └────┬────┘
   1     2     3      4               5                   6            7
 Name  Pass   UID  Primary         GECOS               Home dir    Login shell
      (x = in        GID       (full name / comment)
       shadow)
```
- Field 2 `x` means "the password hash is in `/etc/shadow`". The file is readable by everyone because many programs need to map UIDs to names (`ls -l`, `ps`).
- Field 7 for accounts that shouldn't log in: `/usr/sbin/nologin` or `/bin/false`.

### 2.2 `/etc/shadow`: password hashes and aging (9 fields, root only)

```text
deploy : $6$salt$hash... : 20045 : 0 : 99999 : 7 :    :    :
└──┬─┘   └──────┬──────┘  └──┬──┘  │   └──┬──┘  │  └┬┘  └┬┘  └ reserved
   1            2            3     4      5     6   7    8
 Name   Algorithm+salt+hash  Last  Min    Max  Warn Inactive Account expiry
                             change days  days days  days    (days since 1970-01-01)
```

Field 2 tells you a lot:

| Value | Meaning |
| :--- | :--- |
| `$6$...` | SHA-512 crypt: the **RHEL 9 and RHEL 10** default (`ENCRYPT_METHOD SHA512` in `/etc/login.defs`; shadow-utils 4.15 on RHEL 10) |
| `$y$...` | **yescrypt** (memory-hard, more resistant to GPU cracking): the default on Ubuntu 22.04+ and Debian 11+. RHEL supports it, but check `ENCRYPT_METHOD` |
| `$5$`, `$1$` | SHA-256 / MD5 crypt: legacy. MD5 is insecure; you'll see it on very old migrated systems |
| `!$6$...` | **Locked** (an `!` in front of a real hash; `usermod -L` / `passwd -l`) |
| `!!` | RHEL: a password was **never set** |
| `!` or `*` | No password login possible (typical for service accounts, and Ubuntu's root) |
| *(empty)* | **No password at all**: anyone can log in (on some configs). A serious security finding |

Fields 3–8 are what `chage` reads and edits; see [[Create / Delete / Update Users|Create - Delete - Update]].

| File | RHEL | Ubuntu |
| :--- | :--- | :--- |
| `/etc/shadow` | `----------` (`000`) `root:root`: only root (which bypasses permissions) | `-rw-r-----` (`640`) `root:shadow` |

```bash
ls -l /etc/passwd /etc/shadow /etc/group /etc/gshadow
cat /etc/shadow            # Permission denied as a normal user (that's the point)
sudo getent shadow deploy
```

### 2.3 `/etc/group`: groups (4 fields, world-readable)

```text
docker : x : 989 : ubuntu,deploy,ci-runner
└──┬─┘  └┬┘ └─┬─┘ └───────────┬───────────┘
   1     2    3               4
 Group  Pass  GID   SUPPLEMENTARY members (comma-separated, no spaces)
```

> [!important] A user's **primary** group usually doesn't list them as a member
> `alice:x:1001:` (empty member list) is normal for alice's private group. She belongs to it via field 4 of `/etc/passwd`, not via `/etc/group`. So "who's in group X?" = `getent group X` (supplementary members) **plus** users whose primary GID is X:
> ```bash
> getent group devops
> awk -F: -v gid="$(getent group devops | cut -d: -f3)" '$4 == gid {print $1}' /etc/passwd
> ```
> (`lid -g devops` on RHEL with `libuser` does both at once.)

### 2.4 `/etc/gshadow`: group passwords and admins (rarely used)

`name:password:admins:members`. Group passwords (so non-members can `newgrp` into a group) are a legacy feature; you'll almost never use them. **Group administrators** (`gpasswd -A alice devops`) can add and remove members of that group without root.

> [!danger] Don't edit these files with a normal editor
> Use the commands (`groupadd`, `gpasswd`, `usermod`), or `vipw`/`vigr` (`-s` for the shadow files), which lock the files and keep them consistent. A broken `/etc/passwd` can prevent **everyone**, including root, from logging in.

```bash
sudo pwck -r      # check /etc/passwd + /etc/shadow for errors (read-only)
sudo grpck -r     # check /etc/group + /etc/gshadow
```

**Practice:**

- [ ] Read `/etc/passwd`, `/etc/group`, and `sudo cat /etc/shadow`; label every field of your own account's lines
- [ ] Run `ls -l /etc/passwd /etc/shadow /etc/group /etc/gshadow` and compare RHEL vs. Ubuntu permissions; try `cat /etc/shadow` as a normal user
- [ ] Check the hash prefix of your password (`sudo getent shadow $USER | cut -c1-20`) and `grep ENCRYPT_METHOD /etc/login.defs` on both distros
- [ ] Run `sudo pwck -r` and `sudo grpck -r`
- [ ] Find all members of a group including primary-group members (the awk command in 2.3)
- [ ] `getent passwd | wc -l` vs. `wc -l /etc/passwd`

---

## 3. Primary vs. Supplementary Groups

| | **Primary group** | **Supplementary (secondary) groups** |
| :--- | :--- | :--- |
| How many | Exactly **one** | Zero or more |
| Stored in | `/etc/passwd` field 4 (GID) | `/etc/group` field 4 (member lists) |
| Used for | The group owner of **new files** you create (unless the directory has the SGID bit; see [[File Permissions]]) | **Access**: you get group permissions on files owned by any of your groups |
| Set with | `useradd -g` / `usermod -g` | `useradd -G` / `usermod -aG` / `gpasswd -a` |

### User private groups (UPG)

Both RHEL and Ubuntu create a **private group with the same name** for each new user (`alice` → group `alice`, GID usually equal to the UID). Advantages:
- New files belong to a group that contains only you, so a `002` umask is safe for personal files
- Collaboration happens through **shared supplementary groups** + **SGID directories** (see [[File Permissions]])

(Some older or other systems put everyone into one shared `users` group as primary. You'll see that on legacy servers.)

```bash
sudo usermod -aG labteam labalice
id labalice            # uid=1001(labalice) gid=1001(labalice) groups=1001(labalice),1003(labteam)
sudo -u labalice touch /tmp/a.txt; ls -l /tmp/a.txt     # group = labalice (primary)
```

**Practice:**

- [ ] Use `sg labteam -c 'touch /tmp/sg-test'` and check the group of the file

---

## 4. Managing Groups

```bash
# Create
sudo groupadd devops                  # next free GID in the normal range
sudo groupadd -g 3000 sysadmins       # specific GID (match across servers / NFS)
sudo groupadd -r prometheus           # system group (GID below 1000)

# Modify
sudo groupmod -n platform devops      # rename (the GID stays, so files keep working)
sudo groupmod -g 3001 sysadmins       # change the GID. Files keep the OLD number! Fix:
sudo find / -xdev -group 3000 -exec chgrp -h sysadmins {} +

# Delete
sudo groupdel platform                # fails if it's any user's PRIMARY group

# Memberships
sudo gpasswd -a labalice labteam      # add one user
sudo gpasswd -d labalice labteam      # remove one user
sudo gpasswd -M labalice,labbob labteam   # SET the complete member list (replaces it)
sudo usermod -aG labteam,wheel labbob     # add a user to several groups (-a !!)
sudo gpasswd -A labalice labteam      # make labalice a group admin (she can now gpasswd -a/-d for labteam)

# Inspect
getent group labteam
groups labalice
id -Gn labalice
```

> [!tip] `gpasswd -a/-d` vs. `usermod -aG`
> - `gpasswd -a user group` / `gpasswd -d user group`: change **one** membership; can't accidentally wipe the others ✓
> - `usermod -aG g1,g2 user`: add several at once. **Forgetting `-a`** (`usermod -G`) **replaces** all supplementary groups (!)
> - Removing a user from one group: `gpasswd -d` is the cleanest way.

On **Ubuntu**, `adduser alice docker` and `deluser alice docker` also add and remove memberships (`adduser`/`deluser` are Ubuntu's friendly wrappers; on RHEL `adduser` is just `useradd`).

---

> [!lab] Lab `group-primary`: Change a user's primary group
> Make `analytics` the primary group of `sam`, and add `sam` to `docs`, without removing `sam` from `dev`.
>
> ```bash
> lab setup group-primary
> lab shell
> lab check group-primary
> ```
>
> - [ ] Lab `group-primary` passed

**Practice:**

- [ ] Create `labteam`, add `labalice` with `gpasswd -a`, add `labbob` with `usermod -aG`, inspect with `getent group labteam`, `id`, and `groups`
- [ ] Make `labalice` a group admin (`gpasswd -A`) and let her add `labbob` without sudo (`sudo -iu labalice gpasswd -a labbob labteam`)
- [ ] Rename the group with `groupmod -n`, check that files owned by it still show the new name, then change its GID and find files with the old number
- [ ] Try to `groupdel` someone's primary group and read the error

## 5. When Do Group Changes Take Effect?

> [!warning] Group membership is fixed when a login session starts
> At login (`sshd`, console, `su -`), the system looks up your groups **once** and attaches them to your shell process. Every program you start inherits that list. After `sudo usermod -aG docker $USER`, your **current** shell still **doesn't** have the `docker` group.

```bash
sudo usermod -aG labteam "$USER"
id                       # current SESSION: labteam is MISSING
id "$USER"               # the DATABASE: labteam is there
```

Ways to pick up the change:

| Method | Effect |
| :--- | :--- |
| Log out and back in (new SSH connection) | ✓ Cleanest |
| `newgrp labteam` | Starts a **new shell** with `labteam` as the **primary** group for new files, and in the supplementary list. `exit` returns to the old shell |
| `exec su -l "$USER"` | Replaces your shell with a fresh login shell (asks for your password) |
| `sg labteam -c 'command'` | Runs **one** command with that group |
| On desktops | A full log out (closing the terminal isn't enough) |

> [!example] Day-to-day: "I added myself to `docker` but still get permission denied"
> `docker ps` → `permission denied while trying to connect to the Docker daemon socket`. Run `id` and the group is missing. **Log out and in** (or `newgrp docker`). The same goes for `libvirt`, `wheel`/`sudo`, `dialout`, etc. And services running as that user need a **restart** to get new groups.

**Practice:**

- [ ] Add **yourself** to `labteam` and compare `id` vs. `id $USER`, then use `newgrp labteam` and run `id` again (note the primary group change), then `exit`

---

## 6. UID/GID Ranges Across Distributions

| Range | Purpose | RHEL | Ubuntu |
| :--- | :--- | :--- | :--- |
| **`0`** | `root` | ✓ | ✓ |
| **Static system IDs** | Fixed IDs assigned by the distro for core accounts | `1–200` (reserved by the `setup` package; e.g. `apache` = 48) | `1–99` (from `base-passwd`; e.g. `www-data` = 33) |
| **Dynamic system IDs** | `useradd -r` / `groupadd -r` (services installed later) | `201–999` | `100–999` |
| **Regular users** | People and app users | `1000–60000` | `1000–60000` |
| **`65534`** | `nobody` (group `nobody` on RHEL, **`nogroup`** on Ubuntu) | ✓ (RHEL 7 used UID **99** for `nobody`, so you'll see both on mixed fleets) | ✓ |
| **`100000+`** | **Subordinate IDs** (`/etc/subuid`, `/etc/subgid`) for rootless containers | auto-assigned by `useradd` | auto-assigned by `useradd` |
| **`61184–65519`** | systemd **dynamic users** (`DynamicUser=yes`) | ✓ | ✓ |

The ranges are configured in `/etc/login.defs` (`UID_MIN`, `UID_MAX`, `SYS_UID_MIN`, `SYS_UID_MAX`, `GID_*`, `SUB_UID_*`).

> [!note] Legacy systems you'll meet
> **RHEL/CentOS 6 and older** started human users at **UID 500** (system accounts `1–499`). Servers migrated from those days often still have users with UIDs in the 500s, which can clash with modern service accounts or confuse scripts that assume "≥ 1000 = human".

The first human user is almost always **UID 1000**: `ubuntu` on Ubuntu cloud images, `ec2-user` on Amazon Linux, `cloud-user`/`rocky`/`almalinux` on RHEL-family images.

**Practice:**

- [ ] `getent passwd 0`, `getent passwd 65534`, `getent group nobody nogroup`; note the distro difference

---

## 7. Special-Purpose Groups You Should Recognize

Some groups grant **powerful access**. Treat membership in them like a privilege, and audit it.

| Group | Grants | Distro | Risk |
| :--- | :--- | :--- | :--- |
| **`wheel`** | Full sudo | RHEL | = root |
| **`sudo`** | Full sudo | Ubuntu | = root |
| **`adm`** | Read most logs in `/var/log/` | Ubuntu (RHEL has the group, but it's barely used) | Logs can contain sensitive data |
| **`systemd-journal`** | Read the **whole** journal (`journalctl` without sudo) | Both | Same as above |
| **`docker`** | Control the Docker daemon | Both (if Docker is installed) | **= root on the host** (`docker run -v /:/host ...`; see [[Super User]]) |
| **`lxd`** / **`incus-admin`** | Control LXD/Incus containers | Ubuntu | **= root** |
| **`libvirt`** / **`kvm`** | Manage VMs / use `/dev/kvm` | Both | VM management ≈ host access |
| **`dialout`** | Serial ports (`/dev/ttyUSB*`, `/dev/ttyACM*`): microcontrollers, modems, console cables | Both | Low |
| **`video`, `render`, `audio`, `input`, `plugdev`** | Desktop/device access (GPU, sound, input devices, removable devices) | Mostly desktops | `input` can read keystrokes |
| **`shadow`** | Read `/etc/shadow` | Ubuntu | Password hashes → offline cracking |
| **`disk`** | Raw access to disk devices (`/dev/sda`) | Both | **= root** (can read/write any file on disk) |
| **`nobody` / `nogroup`** | No privileges (fallback for NFS squash, isolated daemons) | Both | — |

```bash
getent group wheel sudo docker adm systemd-journal disk lxd libvirt 2>/dev/null
```
"Who effectively has root?" = members of `wheel`/`sudo`, `docker`, `lxd`, and `disk`, plus anyone with sudo rules (`sudo -l -U user`), plus anyone who can write root-run scripts. That's a standard audit question.

**Practice:**

- [ ] List the members of `wheel`/`sudo`, `adm`, `systemd-journal`, `docker`, and `disk` on each VM
- [ ] Add a test user to `systemd-journal`, log in as them, and run `journalctl -n 5` (works without sudo). Then remove them
- [ ] Explain (in your notes) why `docker` group membership equals root

---

## 8. Querying Users and Groups Properly: NSS and `getent`

### 8.1 How name lookups work

`/etc/nsswitch.conf` tells the system **where** to look for each kind of name:
```text
passwd:     files sss systemd
group:      files sss systemd
shadow:     files sss
hosts:      files dns myhostname
```
- `files` = `/etc/passwd`, `/etc/group`, …
- `sss` = **SSSD** (Active Directory, FreeIPA/IdM, LDAP)
- `systemd` = systemd's dynamic and special users (`DynamicUser`, `systemd-userdbd`)

So on a company server joined to AD, `alice` might **not** be in `/etc/passwd` at all, yet she can log in, own files, and be in groups.

### 8.2 Always use `getent`

```bash
getent passwd deploy          # local OR directory user
getent group sudo wheel       # several groups at once
getent passwd 1001            # look up by number
getent passwd                 # list all (directory users may NOT appear: SSSD doesn't list them by default)
getent hosts server1          # (same mechanism for hostnames)
```
Never write `grep alice /etc/passwd` in scripts that must work on directory-joined hosts.

> [!warning] RHEL: don't hand-edit `nsswitch.conf` and PAM. Use `authselect`
> On RHEL 8+, `/etc/nsswitch.conf` and the PAM files are **generated** by **`authselect`**, and manual edits are overwritten.
> ```bash
> authselect current              # e.g. "Profile ID: sssd" + enabled features
> sudo authselect select sssd with-mkhomedir with-faillock --force
> ```
> On **Ubuntu**, `nsswitch.conf` is edited directly (or by package scripts), and PAM is managed by `pam-auth-update`.

**Practice:**

- [ ] Read `/etc/nsswitch.conf` on both. **RHEL:** run `authselect current`

---

## 9. What You Will Run Into at Work: UID/GID Mismatches

### 9.1 NFS shares

With classic NFS (`sec=sys`), the **client sends numbers**. If `alice` is UID 1001 on the client and the files on the server belong to UID 1001, it works. If her UID is different on each machine, she gets someone else's access, or none.
- **Fix:** consistent UIDs/GIDs across all hosts (central identity via SSSD/IdM, or fixed numbers with `useradd -u` / `groupadd -g`).
- **NFSv4 shows everything as `nobody:nobody`?** The NFSv4 **ID-mapping domain** differs between client and server. Check `Domain =` in `/etc/idmapd.conf` (it must match on both).
- **`root_squash`** maps remote root to `nobody`, so root on the client can't touch root-owned files on the share.
- Classic NFS (`AUTH_SYS`) only sends a user's **first 16 groups**. Users in many groups may mysteriously lose access on NFS (`manage-gids` on the server fixes it).

### 9.2 Containers and rootless Podman/Docker

- A container image's `/etc/passwd` is **separate** from the host's: UID 1000 might be `node` inside and `alice` outside. The **number** is what decides file access on bind mounts (see [[File Permissions]]).
- **Rootless containers** use **subordinate IDs**: your host account gets a private range of 65,536 UIDs:
  ```bash
  grep "$USER" /etc/subuid /etc/subgid      # alice:100000:65536
  podman unshare cat /proc/self/uid_map     # 0 1000 1 / 1 100000 65536
  ```
  Container root (UID 0) = **your** UID on the host; container UID 1 = host UID 100000, and so on. Files created by container UID 1000 appear on the host as **UID 100999**. To fix ownership on a bind-mounted directory, use `podman unshare chown 1000:1000 ./data` (see [[16 - Containerization]]).
- If `/etc/subuid` has **no entry** for a user (e.g. created before the feature, or a directory user), rootless Podman fails with `cannot find mappings for user`. Add one with `sudo usermod --add-subuids 200000-265535 --add-subgids 200000-265535 user`.

### 9.3 Same name, different number

Copying files between servers with `rsync -a`/`tar` restores owners **by name if it exists**, else by number (see [[Archiving and Compressing]]). If `postgres` is UID 26 on RHEL and UID 112 on Ubuntu, a database directory moved between them needs a `chown`. Use `--numeric-owner` when the numbers are what must be kept.

---

> [!lab] Lab `uid-mismatch`: Fix a UID mismatch after a migration
> Files on `/srv/share/pat` show owner `1500`, but `pat` was created here with UID 1600. Give `pat` UID and GID 1500, so the share and the home directory both belong to `pat`.
>
> ```bash
> lab setup uid-mismatch
> lab shell
> lab check uid-mismatch
> ```
>
> - [ ] Lab `uid-mismatch` passed

**Practice:**

- [ ] Create a file inside the `newgrp` shell and outside it, and compare their group owners
- [ ] `grep $USER /etc/subuid /etc/subgid`; run `podman unshare cat /proc/self/uid_map` (install podman if needed)

## 10. Who Am I, Really? (Identity Inside Scripts and Sessions)

```bash
whoami              # effective user name (after sudo: root)
id -un              # same
echo "$UID $EUID"   # Bash: real and effective UID
logname             # the name you LOGGED IN with (may fail without a login terminal)
echo "${SUDO_USER:-}"   # under sudo: the original user who ran sudo
who                 # who is logged in, on which terminal
w                   # who is logged in and what they're doing
ps -o user,uid,group,gid,supgrp -p $$      # your shell process's credentials
grep -E '^(Uid|Gid|Groups)' /proc/$$/status # the kernel's view (real, effective, saved, filesystem IDs)
```
In scripts: `if [ "$(id -u)" -ne 0 ]; then echo "run as root" >&2; exit 1; fi`.

**Practice:**

- [ ] Run `grep -E '^(Uid|Gid|Groups)' /proc/$$/status` and `ps -o user,group,supgrp -p $$`

---

## 11. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `/etc/shadow` | `000 root:root` | `640 root:shadow` |
| Default hash | `$6$` SHA-512 (check `ENCRYPT_METHOD`) | `$y$` yescrypt |
| "Never set" password marker | `!!` | `!` / `*` |
| Static / dynamic system IDs | `1–200` / `201–999` | `1–99` / `100–999` |
| `nobody` group | `nobody` (65534); RHEL 7 used 99 | `nogroup` (65534) |
| Admin group | `wheel` | `sudo` |
| Log-reading group | (use `systemd-journal` / ACLs) | `adm`, `systemd-journal` |
| Group membership helpers | `gpasswd`, `usermod`, `lid`/`libuser` tools | `gpasswd`, `usermod`, `adduser user group`, `deluser user group` |
| NSS / PAM management | **`authselect`** (don't edit by hand) | Edit `nsswitch.conf`; `pam-auth-update` |
| Directory join | `realm join` + SSSD, or `ipa-client-install` (IdM) | `realm join` + SSSD |
| Example service UIDs | `apache` 48, `postgres` 26 | `www-data` 33, `postgres` dynamic |

---

## 12. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `grep user /etc/passwd` in scripts | `getent passwd user`, `id user` | Works with SSSD/LDAP/systemd users |
| Hand-edited `/etc/group` | `gpasswd`, `groupmod`, or `vigr` | Locking, consistency (`gshadow` stays in sync) |
| Everyone in one `users` primary group | User private groups + shared supplementary groups + SGID dirs | Safer defaults, cleaner collaboration |
| Different UIDs for the same person on each server | Central identity (IdM/AD + SSSD), or Ansible with fixed UIDs | NFS, backups, and audits all rely on consistent numbers |
| NIS (`ypbind`) for central accounts | LDAP / FreeIPA / AD via SSSD | NIS is insecure and obsolete (deprecated in recent RHEL releases) |
| Group passwords (`newgrp` with password) | Proper memberships managed centrally | Shared secrets are weak and unaccountable |
| Adding developers to `docker` "for convenience" | Rootless Podman/Docker, or sudo rules for specific commands | The `docker` group is root-equivalent |
| Hand-edited `nsswitch.conf`/PAM on RHEL | `authselect` profiles | Supported, upgrade-safe |
| Static service accounts in package scripts | `systemd-sysusers`, `DynamicUser=yes` | Declarative, reproducible |

---

## 13. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Thinking names are stored on files**: it's UIDs/GIDs. Deleted users leave numbers behind.
> 2. **Expecting `/etc/group` to list a user's primary group membership.**
> 3. **`usermod -G` instead of `-aG`.**
> 4. **Testing new group access in the same old shell**: log in again, or `newgrp`.
> 5. **Restarting nothing after adding a *service* account to a group**: the service keeps its old groups.
> 6. **Adding people to `docker`, `lxd`, or `disk`** without realizing it's root-equivalent.
> 7. **`grep /etc/passwd` on SSSD-joined hosts.**
> 8. **Editing `nsswitch.conf` by hand on RHEL** (authselect overwrites it).
> 9. **Changing a GID with `groupmod -g`** and not fixing the files that still have the old number.
> 10. **Mismatched UIDs across servers** sharing NFS or moving data.
> 11. **Editing `/etc/passwd` with `vi` directly** instead of `vipw`, and breaking logins with a typo.

---

## 14. Self-Check Questions

> [!question]- 1. Does the kernel know usernames?
> No. It works only with numeric UIDs and GIDs. Names are mapped to numbers in userspace via NSS.

> [!question]- 2. What's in `/etc/passwd` field 2, and where is the real password hash?
> An `x`. The hash is in `/etc/shadow`, which only root can read.

> [!question]- 3. What do `$6$`, `$y$`, `!`, and `!!` mean in `/etc/shadow`?
> SHA-512 hash, yescrypt hash, locked/no password login, and (RHEL) password never set.

> [!question]- 4. What's the difference between a primary and a supplementary group?
> The primary group (one, in `/etc/passwd`) becomes the group owner of new files. Supplementary groups (in `/etc/group`) give additional access.

> [!question]- 5. Why doesn't `getent group alice` list alice as a member?
> It's her primary group (set in `/etc/passwd`). `/etc/group` only lists supplementary members.

> [!question]- 6. You added yourself to `docker`, but `docker ps` is still denied. Why, and what do you do?
> Group membership is set at login, so the current session doesn't have it. Log out and in again, or use `newgrp docker`.

> [!question]- 7. How do you remove bob from the `devops` group without touching his other groups?
> `gpasswd -d bob devops`.

> [!question]- 8. Why is membership in `docker`, `lxd`, or `disk` dangerous?
> Each lets a user gain root access to the host (mount the host filesystem, or read/write raw disks).

> [!question]- 9. Why should scripts use `getent passwd user` instead of grepping `/etc/passwd`?
> `getent` uses NSS, so it finds users from SSSD/LDAP/AD and systemd as well as local files.

> [!question]- 10. On RHEL, how should you change `nsswitch.conf`/PAM settings?
> With `authselect` (profiles and features), because manual edits get overwritten.

> [!question]- 11. An NFSv4 mount shows every file as `nobody:nobody`. What's a likely cause?
> The ID-mapping domain (`Domain` in `/etc/idmapd.conf`) differs between client and server, or the users don't exist with matching IDs on both sides.

> [!question]- 12. What are `/etc/subuid` and `/etc/subgid` for?
> They assign each user a range of subordinate IDs, used by rootless containers to map container UIDs to unprivileged host UIDs.

> [!question]- 13. What's the UID of `nobody`, and how does its group differ between RHEL and Ubuntu?
> 65534 on both (99 on RHEL 7). The group is `nobody` on RHEL and `nogroup` on Ubuntu.

---

## 15. Advanced (Read After You're Comfortable With Sections 1–15)

> [!info] This section is optional for now
> Process credentials, systemd's user database, and directory integration details.

### A1. Process credentials in depth

A process has **real**, **effective**, **saved**, and **filesystem** UIDs and GIDs, plus a supplementary group list:
- **Effective** IDs decide permission checks. SUID/SGID programs change them (see [[File Permissions]]).
- **Real** IDs record who started the process; **saved** IDs let a program drop and regain privileges.
- `/proc/<PID>/status` shows all four (`Uid:` and `Gid:` lines) plus `Groups:`.
- Groups are attached via `initgroups()`/`setgroups()` at login, which is why changes need a new session. `newgrp`, `sg`, and `su` start new processes with fresh credentials.
- The kernel limit is 65,536 supplementary groups per process (`NGROUPS_MAX`), but some protocols are far stricter (NFS `AUTH_SYS`: 16; some Kerberos/AD tokens have size limits).

### A2. systemd's user database (`userdbctl`, `homectl`)

```bash
userdbctl user            # all users from every source (files, NSS, systemd dynamic users)
userdbctl group
userdbctl user root --output=json
```
systemd adds a JSON-based user record system (`systemd-userdbd`). It's used for `DynamicUser=` services and **`systemd-homed`** (portable, encrypted home directories: `homectl create alice`). homed is mostly a desktop/Fedora feature; on RHEL and Ubuntu servers you'll mainly see the dynamic-users part.

### A3. SSSD essentials

- Config: `/etc/sssd/sssd.conf` (mode `600`!) with domain sections. The cache lives in `/var/lib/sss/db/`.
- Cached credentials allow logins when the directory is unreachable (`cache_credentials = True`).
- Clear the cache when users or groups changed centrally but the host shows old data: `sudo sss_cache -E` (invalidate everything) or `sudo sss_cache -u alice`.
- `enumerate = false` (the default) means `getent passwd` without arguments doesn't list directory users, which is normal and good for performance.
- `use_fully_qualified_names = True` → users appear as `alice@corp.example.com`.
- Debug: `sudo sssctl user-checks alice`, `sudo sssctl domain-status corp.example.com`, logs in `/var/log/sssd/`.

### A4. ID mapping between AD and Linux

AD doesn't natively store UIDs for every user. SSSD's **ID mapping** derives them from the Windows SID (giving large numbers like `1386201104`), or uses stored POSIX attributes (`uidNumber`/`gidNumber`). Hosts must use the **same mapping method** or NFS and shared storage break. FreeIPA/IdM assigns real POSIX IDs centrally, which is one reason RHEL shops like it.

### A5. Group-based access control beyond files

Groups are the standard way to delegate:
- sudo rules (`%dbadmins ALL=(postgres) ...`; see [[Super User]])
- SSH (`AllowGroups ssh-users`; see [[SSH & Tunneling|SSH]])
- PAM `pam_access` (`/etc/security/access.conf`)
- polkit rules (`subject.isInGroup("ops")`)
- systemd units (`SupplementaryGroups=` to give a service extra groups)
- device access via udev rules (`GROUP="dialout"`, `MODE="0660"`)

Designing **roles as groups** (rather than per-user rules) keeps access manageable and auditable.

### A6. Auditing groups and identities

```bash
for g in wheel sudo docker lxd disk adm systemd-journal libvirt; do
  getent group "$g" >/dev/null && echo "$g: $(getent group "$g" | cut -d: -f4)"
done
awk -F: '$3 == 0' /etc/passwd                       # extra UID-0 accounts (red flag)
awk -F: '{print $3}' /etc/passwd | sort | uniq -d   # duplicate UIDs (red flag)
awk -F: '{print $3}' /etc/group  | sort | uniq -d   # duplicate GIDs
sudo find / -xdev \( -nouser -o -nogroup \) 2>/dev/null | head
sudo ausearch -m ADD_GROUP,DEL_GROUP,GRP_MGMT -ts today   # auditd (RHEL)
```

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| My identity | `id` · `id -un` · `id -Gn` · `whoami` |
| Someone's identity | `id user` · `groups user` |
| Look up user/group (all sources) | `getent passwd user` · `getent group group` · by number: `getent passwd 1001` |
| Numbers on files | `ls -ln` · `stat -c '%u %g' f` |
| Create group | `groupadd g` · `-g GID` · `-r` (system) |
| Rename / renumber / delete | `groupmod -n new old` · `groupmod -g GID g` · `groupdel g` |
| Add / remove member | `gpasswd -a user g` · `gpasswd -d user g` · `usermod -aG g1,g2 user` |
| Set the full member list | `gpasswd -M u1,u2 g` |
| Group admin | `gpasswd -A user g` |
| Change primary group | `usermod -g g user` |
| Use a new group now | `newgrp g` (new shell) · one command: `sg g -c 'cmd'` · or log in again |
| Check files | `sudo pwck -r` · `sudo grpck -r` · edit safely: `vipw`, `vigr` |
| Lookup config | `/etc/nsswitch.conf` · RHEL: `authselect current` |
| Rootless container IDs | `/etc/subuid`, `/etc/subgid` · `podman unshare cat /proc/self/uid_map` |
| SSSD cache refresh | `sudo sss_cache -E` |

---

## Connections
- **Parent:** [[08 - User Management]]
- **Sibling Sub-Nodes:** [[Create / Delete / Update Users|Create - Delete - Update]], [[Managing Permissions]]
- **Related Spine Notes:** [[File Permissions]], [[Super User]], [[16 - Containerization]]
