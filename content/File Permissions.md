---
title: "File Permissions"
parent: "[[04 - Working with Files]]"
status: sub-node
difficulty: medium
aliases:
  - "File Permissions (chmod, chown, umask, Special Bits & ACLs)"
tags: [devops, linux, permissions, chmod, chown, umask, acl, capabilities, selinux, apparmor, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# File Permissions (`chmod`, `chown`, `umask`, Special Bits & ACLs)

**Parent:** [[04 - Working with Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Misconfigured file permissions are behind a massive share of production incidents: `sshd` refusing key authentication (`UNPROTECTED PRIVATE KEY FILE`), Nginx returning `403 Forbidden`, or Docker containers failing to write to mounted host volumes due to UID mismatches. Modern Linux admins master **standard DAC (`rwx`) permissions**, **`umask` defaults**, **special bits (`SUID`/`SGID`/`Sticky`)**, **POSIX ACLs**, and **Linux Capabilities / MAC (`SELinux` & `AppArmor`)**.
>
> The senior-sysadmin layer is **understanding that Linux permission checks are not one check but four, evaluated in a fixed order, and the answer is the first one that matches, not the union**. The kernel first asks "is the caller `root`?" (bypasses most of the rest), then "is the caller the file's owner?" (uses the owner bits, ignores the group and other bits), then "is the caller in the file's group?" (uses the group bits), then "everyone else" (uses the other bits). It never combines the three, which is why a file with `0604` (`rw----r--`) lets a group member **only read**, not write, even though their other bits say read — the group bits are consulted first, and they take precedence over the other bits. The second senior insight is that **a path is a chain of checks** — reading `/srv/app/config.yaml` requires `x` on `/`, `x` on `/srv`, `x` on `/srv/app`, and `r` on the file — which is why `chmod 400 config.yaml` inside a directory that is not `+x` for the caller still fails to open. The third is **the four layers of access control** (DAC → ACL → Capabilities → MAC), and the fact that a `ls -l` that shows `0777` tells you nothing about whether the caller can actually access the file, because any one of the higher layers can override the DAC decision. Every "I set the permissions right and it still says Permission denied" incident is a failure to check all four.

---

## 1. Discretionary Access Control (DAC): Reading `ls -l` & Octal Modes

> [!model] Mental model: three locks, and you get exactly one
> Every file carries three sets of rights: for its **owner**, for its **group**, for **everyone else**. When you open a file, the kernel picks **one** set (the first that fits you, in that order) and checks only that one. It never adds them up, and never falls back to the next set. That is why the owner of a `---rwxrwx` file cannot read it, even though everyone else can. Root skips the locks for read and write.

```flow
title: How the kernel picks which rights apply to you
Are you root? | UID 0
-> no
Are you the file's owner? | your UID = file UID
-> no
Are you in the file's group? | primary or extra group
-> no
Use the "others" bits | the last three
```

On a "yes" at any step, the kernel stops and uses that set: root gets read and write (and execute if any `x` bit is set), the owner gets the owner bits, a group member the group bits. ACLs and SELinux are checked on top of this (§4).

Change the bits and watch what changes:

```explore chmod
```

Running `ls -la` reveals a 10-character mode field plus owner and group:

```text
-  rwx  r-x  ---   1  deploy  www-data  4096 Nov 19 22:00 deploy.sh
│   │    │    │    │    │        │
│   │    │    │    │    │        └── group owner
│   │    │    │    │    └─────────── user owner
│   │    │    │    └──────────────── hard link count (files: usually 1;
│   │    │    │                      directories: 2 + subdirectories)
│   │    │    └───────────────────── others (o): no access       (--- = 0)
│   │    └────────────────────────── group  (g): read + execute  (r-x = 5)
│   └─────────────────────────────── owner  (u): read + write + execute (rwx = 7)
└─────────────────────────────────── file type: - file, d dir, l symlink,
                                     s socket, p FIFO, c char device, b block device
```

Read as **three groups of three bits**, always in the order **user (owner), group, others** — never in any other order, and **never combined**. The `-rw-r-----` mode on a config file means "owner can read and write, group can read only, others have nothing." The `-rwsr-xr-x` mode on a binary means "owner can read/write/execute, **and execute with the owner's UID regardless of who runs it**" (see §3).

### The Kernel's Permission Check, Precisely
The kernel's `generic_permission()` walks the check in this order for every file access (`open`, `stat`, `unlink`, `exec`, `chmod`, ...):

```
1. Is the caller root (CAP_DAC_READ_SEARCH / CAP_DAC_OVERRIDE)?
   ├── Yes → bypass DAC, allow (with caveats: root still needs +x to exec,
   │         still needs the file to exist, and the file must not be immutable)
   └── No  → continue
2. Is the caller's effective UID == the file's owner UID?
   ├── Yes → use the OWNER bits; the GROUP and OTHER bits are IGNORED.
   │         (A group member who is also the owner gets the owner's rights,
   │          not the union of owner + group.)
   └── No  → continue
3. Is the caller's effective GID (or any supplementary GID) == the file's GID?
   ├── Yes → use the GROUP bits; the OTHER bits are IGNORED.
   └── No  → use the OTHER bits.
```

Two consequences that trip up everyone:

- **The check is `if/else`, not `or`.** A file with `0640` (`rw-r-----`) owned by `deploy:www-data` is readable by `deploy` (owner bits, `r--`? no — owner is `rw-`), readable by `www-data` group members (group bits, `r--`), and nothing for others. A user who is **both** the owner and in `www-data` gets the owner bits (`rw-`), not the union (`rw-` plus `r--` = `rw-`). The practical outcome is the same here, but a file with `0604` (`rw----r--`) gives the owner `rw-`, the group `---`, and others `r--` — a user in the file's group gets **nothing**, even though "others" can read.
- **`root` bypasses DAC but not everything.** `root` still needs at least one `x` bit to execute a file (`open(O_EXEC)` requires `x` for some caller), cannot modify an immutable file (`chattr +i`), cannot write to a read-only filesystem, and is subject to SELinux/AppArmor (which are checked after DAC). The "root can do anything" simplification is a starting point, not the truth.

### The Directory Traverse Check
Reading `/srv/app/config.yaml` is not one permission check — it is a **chain of checks**, one per path component:

1. `x` on `/` (root directory)
2. `x` on `/srv`
3. `x` on `/srv/app`
4. `r` on `/srv/app/config.yaml` (to read the contents)

If any step in the chain fails, the whole operation fails, and the error message is `Permission denied` **on the file**, not on the directory that actually blocked you. This is why a file with `0644` inside a directory that is `0644` (`rw-r--r--`, no `x`) cannot be opened by the file's own group — the directory blocks the traverse before the file's permissions are even consulted.

The diagnostic:

```bash
# Check every component in the path for the calling user:
namei -l /srv/app/config.yaml
# or manually:
namei -m /srv/app/config.yaml
```

`namei -l` prints each path component with its mode and owner, so the failing step is visible at a glance. `ls -ld /srv /srv/app` on each directory is the manual equivalent.

### How `r`, `w`, `x` Differ Between Files vs. Directories (Crucial Distinction!)
| Bit | Value | Effect on a **Regular File** | Effect on a **Directory** |
| :--- | :--- | :--- | :--- |
| **`r` (Read)** | `4` | Read file contents (`cat`, `grep`) | List filenames inside the directory (`ls`) — **without `x`, you cannot read file metadata (`ls -l` shows `???`) or open files inside!** |
| **`w` (Write)** | `2` | Modify or truncate file contents | Create, rename, or **delete** files inside the directory *(even if you don't own those files, unless Sticky Bit is set!)* |
| **`x` (Execute)** | `1` | Execute file as a program or script | **Traverse / enter (`cd`)** the directory and access Inodes inside it |

The directory-`x` semantics are the most underappreciated: a directory with `r` but not `x` (`0644` on a directory) lets you see the **names** (`ls`) but not `stat` the files or open them (`ls -l` shows `?????????` for every entry). A directory with `x` but not `r` (`0644` → `0611`) lets you open a file **if you already know its name** (`cat /srv/app/known-name.txt` works) but you cannot `ls` to discover what is there. This is the "execute-only" directory mode, and it is used for a specific access pattern: **you can access the files you were given names for, but you cannot enumerate the directory**. Common in some mail spools and in restricted temp dirs.

The directory-`w` semantics are the security-critical one: **write permission on a directory lets you delete or rename *any* file inside it, regardless of who owns the file.** A user with `w` on `/srv/shared/` can `rm /srv/shared/someone-elses-file` even if they do not own it and cannot read it. The **sticky bit** (`chmod +t`, `1777` on `/tmp`) is the mitigation: with `+t`, only the file's owner, the directory's owner, or root can delete or rename it. This is why `/tmp` is `1777` and not `0777` — a world-writable directory without `+t` is a world-writable file-deletion service.

### Production Octal Reference Table
| Octal | Symbolic | Standard Production Usage |
| :--- | :--- | :--- |
| **`0600`** | `rw-------` | SSH private keys (`~/.ssh/id_ed25519`), TLS private keys (`privkey.pem`), `.env` secrets, `/etc/shadow` |
| **`0640`** | `rw-r-----` | Service configs containing DB passwords readable by root + service group (`root:postgres`, `root:nginx`) |
| **`0644`** | `rw-r--r--` | Standard public configs (`/etc/hosts`, `/etc/nginx/nginx.conf`), SSH `.pub` keys, static web assets |
| **`0700`** | `rwx------` | `~/.ssh` directory, `/root`, private user home directories (default on Ubuntu 21.04+) |
| **`0750`** | `rwxr-x---` | Application/log directories (`/var/log/nginx`, `/srv/orders-api`) isolating access to owner + group |
| **`0755`** | `rwxr-xr-x` | Executable binaries/scripts (`/usr/local/bin/deploy.sh`) and public web directories |

### The `umask` Behind the Defaults
Every *new* file or directory starts from the process's **requested mode** (`0666` for `open(O_CREAT)`, `0777` for `mkdir`) masked by the process's **umask**:

```text
requested   0666  (rw-rw-rw-)        0777  (rwxrwxrwx)
umask     & 0022  (----w--w-)      & 0022  (----w--w-)
result      0644  (rw-r--r--)        0755  (rwxr-xr-x)
```

The three umask values you will see: `022` (RHEL and most servers → `0644`/`0755`), `002` (Debian/Ubuntu user shells → `0664`/`0775`), and `077` (hardened → `0600`/`0700`). The current umask is checked with `umask` (prints the octal), `umask -S` (prints symbolic), and is set with `umask 027`. See [[Environment Variables]] §3 for why `umask` is not an environment variable (it is a process attribute, inherited by children like one) and [[Creating New Services]] §2 for the `UMask=` directive in systemd units.

### Octal vs. Symbolic: When to Use Each
| Style | Form | When to use |
| :--- | :--- | :--- |
| **Octal** | `chmod 0640 file` | Setting the **entire mode explicitly** (documented in a Dockerfile, a config manifest, or a `chmod` in a deploy script) |
| **Symbolic** | `chmod u+x file`, `chmod g+rw,o-rwx file` | **Adjusting one class at a time** without disturbing the others (adding `x` to a script without touching group/other) |
| **Symbolic relative** | `chmod a+rX` | The `X` (capital) form — see §2 |
| **Symbolic absolute** | `chmod u=rw,g=r,o= file` | Setting all three classes from scratch in a readable way |
| **`chmod --reference=`** | `chmod --reference=source dest` | Copying a mode from one file to another (useful in scripts that clone a file's mode) |

The symbolic form's operators: `+` (add), `-` (remove), `=` (set exactly). The classes: `u` (owner), `g` (group), `o` (other), `a` (all three). The permissions: `r`, `w`, `x`, `X` (see §2), `s` (SUID/SGID), `t` (sticky). Multiple classes/permissions can be combined: `chmod u=rwX,g=rX,o= file` is a single symbolic operation that sets all three.

---

## 2. Modifying Permissions & Ownership (`chmod`, `chown`, `umask`)

```bash
# Symbolic chmod (surgical adjustments without altering other bits):
chmod u+x ./backup.sh                  # Add execute for owner only
chmod g+rw,o-rwx /srv/shared/data.json # Grant group read/write, strip all 'others' access
chmod -R u=rwX,g=rX,o= /srv/app        # Capital 'X' sets +x ONLY on directories & already-executable files!

# Octal chmod (explicit full permission reset):
chmod 600 ~/.ssh/id_ed25519
chmod 700 ~/.ssh

# Change user and group ownership:
sudo chown -R www-data:www-data /var/www/html
sudo chown :docker /var/run/docker.sock   # Change group only

# Check or set default permission mask (subtracted from 0666 for files & 0777 for dirs):
umask                                     # 0022 -> new files = 0644, new dirs = 0755
umask 0027                                # Hardened server umask -> new files = 0640, new dirs = 0750
```

> [!tip] Always Use Capital `X` (`chmod -R u=rwX,g=rX,o=`) on Directory Trees!
> Running `chmod -R 755 /srv/app` blindly marks every `.json`, `.html`, and `.conf` file as executable (`-rwxr-xr-x`), which is messy and unsafe. Using uppercase **`X`** (`chmod -R a+rX`) sets the execute bit *only* on directories (so they remain traversable) and files that already had at least one `x` bit set.

### The `X` Flag, Precisely
The capital `X` in `chmod` is not a permission — it is a **conditional permission** that is evaluated per-file during the `chmod` operation:

- For a **directory** → `X` behaves like `x` (directories need to be traversable).
- For a **regular file** → `X` behaves like `x` **only if the file already had at least one `x` bit set before the `chmod`** (i.e., the file was already an executable). Otherwise `X` behaves like `-` (no change).

The intended use case is exactly the "apply permissions to a whole tree" problem. `chmod -R 755 /srv/app` sets `0755` on every file, which makes every `.json` and `.conf` executable — technically harmless (they are not scripts) and annoying (every `ls -l` shows `*`, every "is this a binary" check gets a false positive). `chmod -R a+rX /srv/app` sets `0755` on the directories (so they are traversable) and `0644` on the non-executable files (so they are readable but not executable) and `0755` on the already-executable files (unchanged). The result is what you actually meant.

The subtlety: `X` checks the **pre-chmod** state, not the state being set. `chmod a-xX file` (remove execute, then conditionally add it back) is a no-op because the `X` is evaluated against the file's state after the `a-x`? No — chmod evaluates all the symbolic operations against the *original* mode, then applies them as a group. So `chmod a-xX file` sets `x` to **off** (the `a-x` wins over the `X`, which would only add it if it was already there, and it is not, because the evaluation is against the original). The rule: `X` is "set `x` only if the file is a directory or was already executable in the original mode." Mixing `X` with an explicit `-x` in the same `chmod` invocation produces the explicit result, not the `X` result.

### `chown` and the `user:group` Syntax
`chown` accepts several forms, and the trailing colon is significant:

| Form | Effect |
| :--- | :--- |
| `chown alice file` | Change **user** to `alice`; **leave group unchanged** |
| `chown alice: file` | Change user to `alice` and group to `alice`'s **primary group** |
| `chown alice:staff file` | Change user and group explicitly |
| `chown :staff file` | Change **group** only; leave user unchanged |
| `chown --from=old:old alice:staff file` | Change only if the current owner/group matches `old:old` (useful for targeted fixes) |
| `chown -R --from=www-data:www-data www-data:www-data /var/www` | Recursive conditional fix (avoid re-chowning files that are already correct) |
| `chown --reference=source dest` | Copy the owner:group from `source` to `dest` |

The `alice:` form (trailing colon, no group) is subtly different from `alice` (no colon): `alice` leaves the group, `alice:` sets the group to alice's primary group. This trips people up in scripts where the group was deliberately set to something else — `chown alice:` will silently reset it. The `--from=` flag (GNU coreutils 6.6+) is the safe form for "fix what is wrong, do not touch what is right," which matters on a filesystem with millions of files where the chown is expensive.

The `chgrp` command is the "group-only" alias for `chown :group`, and the `--reference` flag works on both. `chmod --reference` is the mode equivalent.

### `chown` and the Container / NFS Caveats
Two places where `chown` does not behave as expected:

- **NFS with `root_squash`** (the default for most NFS exports): the server maps the client's `root` (UID 0) to the anonymous `nobody`/`65534`, so a `chown` from an NFS client *as root* fails with `Operation not permitted` even though `root` on the client can chown anything on a local filesystem. The fix is `no_root_squash` on the export (a security decision), or `chown` from the **server** side, or running the `chown` as the owning user (which is squashed only if the user is `root`). The `stat -c '%u:%g %n'` on the client and on the server show the two views, and the "the chown did nothing" report is the squashed `root` writing `nobody`.
- **Container bind mounts and UID mapping**: a bind mount `-v /host/data:/app/data` shows the *host's* UID numbers inside the container, but the container's `/etc/passwd` maps those numbers to whatever *it* says (which is usually different from the host's names). A `chown appuser:appgroup /app/data` inside the container writes the container's `appuser` UID (say `1000`) to the host file, which the host then shows as its own UID `1000` — which may or may not be a user the host knows. The safe practice is to use **numeric** ownership in the container's Dockerfile (`USER 1000:1000`) and match the host's ownership to those same numbers (`sudo chown -R 1000:1000 /host/data`), which is what the note's §4.4 covers.

### `umask` in Login, Cron, and systemd
The umask is a **process attribute**, not a global setting, and each launcher can set it independently:

| Launcher | umask source |
| :--- | :--- |
| **Interactive login shell** | `/etc/login.defs` `UMASK`, then `~/.profile` or `~/.bashrc` (if the user sets it) |
| **cron job** | `umask 022` (cron's own default) unless the crontab sets `umask 077` at the top |
| **systemd service** | `UMask=` in the unit (default `0022`), or `/etc/systemd/system.conf` `DefaultUMask=` |
| **Docker container** | `UMASK` in `/etc/login.defs` (in the image), or `--ulimit`/`--user` interaction, or the entrypoint's `umask` |
| **SSH session** | The remote shell's login files, which is the same as the interactive shell case |
| **`sudo`** | `umask` is `sudoers`' `umask=` option (default `022`) if set, otherwise inherited from the invoking shell's `umask` if `env_keep` includes it (it usually does not, so the `sudo` default applies) |

The "file is world-readable" bug is almost always one of those places setting `umask 022` when the intent was `077`. The fix is to set the umask in the launcher (systemd unit, crontab line, Dockerfile), not to `chmod` after the fact — a `chmod` after the fact has a window where the file was already readable.

### The Default ACL (`setfacl -d`)
POSIX ACLs have a **default ACL** that applies to new files created in a directory — the ACL equivalent of setgid's group inheritance:

```bash
# New files in /srv/shared inherit this ACL:
sudo setfacl -d -m u:promtail:rx /srv/shared
sudo getfacl /srv/shared | grep '^default:'
# default:user:promtail:r-x
# default:group::r-x
# default:other::---
```

The default ACL is applied as the *initial* ACL on every new file/dir created in the directory, and it is combined with the umask (the umask removes bits from the `other` and `group` classes, not from the named-user entries). The `setfacl -d` is the correct tool for "every file in this directory should be readable by this user," and it is a better fit than `setgid + group` for the case where the reader is a user, not a group. See §4.2 for the full ACL treatment.

---

> [!lab] Lab `perm-modes`: Lock down a payroll folder
> Everything under `/srv/payroll` is mode 777. Make it so: the folder, `scripts/` and `scripts/run.sh` are `root:finance` mode 750, `report.csv` is `root:finance` mode 640. Members of `finance` (user anna) can read the report and run the script but not change the report; nobody else gets in.
>
> ```bash
> lab setup perm-modes
> lab shell
> lab check perm-modes
> ```
>
> - [ ] Lab `perm-modes` passed

## 3. Special Permission Bits (`SUID`, `SGID`, `Sticky Bit`)

> [!model] Mental model: three switches that change *who* acts, not *what* is allowed
> The normal nine bits answer "may this person do it?". The three special bits change the identity or rule that applies: **setuid** runs a program as its owner (so `passwd` can write `/etc/shadow`), **setgid** on a directory makes new files inherit its group (shared folders), and **sticky** on a directory lets only a file's owner delete it (`/tmp`). In `ls -l` they take the place of an `x`: a lower-case `s`/`t` means `x` is also set, an upper-case `S`/`T` means it is not (usually a mistake). Tick them in the explorer in §1 to see the letters change.

| Bit | Octal Prefix | Shown in `ls -l` | Behavior & Real-World Security Impact |
| :--- | :--- | :--- | :--- |
| **SUID** (`u+s`) | **`4000`** | `-rwsr-xr-x` | Executable runs with the **file owner's UID** (usually `root`) rather than the caller's UID (e.g., `/usr/bin/passwd`, `/usr/bin/sudo`). **Audit regularly** for rogue SUID binaries! |
| **SGID** (`g+s`) | **`2000`** | `drwxrwsr-x` | **On directories (Crucial for DevOps!):** Every new file/subdir created inside automatically inherits the **directory's group** instead of the creator's primary group |
| **Sticky Bit** (`+t`) | **`1000`** | `drwxrwxrwt` | **On shared directories (`/tmp`, `/var/tmp`):** Users can create files, but can delete/rename **only files they own** |

```bash
# Audit the entire filesystem for SUID/SGID binaries (standard security hardening check):
sudo find / -xdev \( -perm -4000 -o -perm -2000 \) -type f -ls 2>/dev/null

# Configure a collaborative team directory where all new files inherit 'devops' group:
sudo mkdir -p /srv/shared-configs
sudo chown root:devops /srv/shared-configs
sudo chmod 2775 /srv/shared-configs
```

### The Three Bits, Each Explained in Full

**SUID (`4000`, `u+s`).** When set on an *executable file*, the kernel launches the process with the **file owner's UID** as the process's effective UID, regardless of who invoked it. The classic examples are `/usr/bin/passwd` (owned by `root`, SUID: it runs as `root` so it can write `/etc/shadow`, which the invoking user cannot), `/usr/bin/sudo` (SUID: it runs as `root` so it can `setuid` to the target), `/usr/bin/ping` (on older systems: SUID so it can open raw sockets, `CAP_NET_RAW` in modern form), and `/usr/bin/su` (SUID).

**SUID on a directory is meaningless** on Linux (it was meaningful on some historic Unixes; the bit is ignored). `chmod u+s` on a directory shows `rws` but does not change behavior. This is a common misconception because SGID on a directory *is* meaningful, and the two bits are adjacent in the octal.

**SUID is a security risk** because the whole point is that the executable runs with privileges the caller does not have. A bug in a SUID binary (a buffer overflow, a path-traversal in `argv[0]` handling, a `LD_PRELOAD`-style environment leak) is a privilege escalation. This is why:

- **Every SUID binary on a host is a potential attack surface**, and hardening guides require an audit (`find / -perm -4000`) and removal or capability-replacement of any that are not needed.
- **The `nosuid` mount option** on `/home`, `/tmp`, and removable media prevents a user from placing a SUID binary there and running it. It is set by default on `/tmp` on many distros, and by policy on every mount that users can write to.
- **The `nosuid` option is bypassed by a SUID binary that already exists elsewhere** — `nosuid` only prevents the *bit* from taking effect on that mount, not on a binary the attacker can copy into a `suid`-enabled mount (like `/usr/local/bin` if it is not separately mounted with `nosuid`).
- **Capabilities (`CAP_*`) replace SUID for most modern use cases** (see §4.3). A binary that needs only `CAP_NET_BIND_SERVICE` (bind a port < 1024) is `setcap`'d, not SUID — the binary runs as the invoking user and gets exactly one capability, not full root. This is a strictly smaller attack surface.

**SGID (`2000`, `g+s`).** On an *executable file*, SGID sets the process's effective GID to the file's group — the group-version of SUID, much less common, and less dangerous because group privileges are usually less than user privileges. On a *directory*, SGID is a completely different feature: it makes every **new file and subdirectory** created inside inherit the directory's group, regardless of the creator's primary group. This is the standard mechanism for shared project directories.

The SGID directory pattern:

```bash
sudo mkdir -p /srv/shared-configs
sudo chown root:devops /srv/shared-configs
sudo chmod 2775 /srv/shared-configs          # 2 = SGID, 7 7 5 = owner+group rwx, other r-x

# Now any file created by any devops user inherits group=devops:
sudo -u alice touch /srv/shared-configs/alice.txt
sudo -u bob   touch /srv/shared-configs/bob.txt
ls -l /srv/shared-configs/
# -rw-r--r-- 1 alice devops ... alice.txt
# -rw-r--r-- 1 bob   devops ... bob.txt
```

The **subdirectories** of an SGID directory also get the SGID bit and the inherited group, so the inheritance is transitive down the tree. This is what makes SGID the standard for "team directory": every file, at every depth, belongs to the team's group, and the team's group has the intended permissions.

The subtle catch: **SGID does not change the file's mode.** New files are still `0644` (if the umask is `022`) — the group *ownership* is inherited, but the group's *permissions* are whatever the umask produced. For a team directory where the group needs write access to new files, the umask has to be `002` (giving `0664`), not `022` (giving `0644`). The `setgid + umask 002` combination is the full team-directory recipe, and it is what `git init --shared=group` does.

**Sticky Bit (`1000`, `+t`).** On a *directory*, the sticky bit restricts deletion and rename: only the file's owner, the directory's owner, or `root` can delete or rename a file inside. Without `+t`, a directory with `w` for a class lets that class delete **any** file inside, regardless of ownership.

The classic example is `/tmp`:

```bash
ls -ld /tmp
# drwxrwxrwt 25 root root ... /tmp
#      ^-- t = sticky bit

# As alice:
touch /tmp/alice-file
# As bob, in a different shell:
rm /tmp/alice-file            # Permission denied (not alice's file, not bob's dir)
# As root:
rm /tmp/alice-file            # Works (root bypasses)
# As alice (the owner):
rm /tmp/alice-file            # Works (owns the file)
```

Without `+t`, `/tmp` at `0777` would let any user `rm` any other user's files — a trivial denial-of-service and a way to steal data by deleting the file and replacing it with a symlink to the victim's next write (though the modern fix for *that* is `fs.protected_symlinks=1`, which is set by default).

The other sticky-bit example: `/var/tmp` is `1777` (same as `/tmp`), and any "shared drop" directory that users write to and should not be able to delete each other's files.

The sticky bit is **ignored on regular files** on Linux. `chmod +t file` sets the bit but has no effect. It is only meaningful on directories. (On some historic Unixes it meant "keep this executable in swap," which is why `ls -l` shows `t` in the execute position.)

### Auditing SUID/SGID on a Fleet
The standard audit, and what it tells you:

```bash
# Every SUID/SGID file on the root filesystem:
sudo find / -xdev \( -perm -4000 -o -perm -2000 \) -type f -ls 2>/dev/null

# Add a "known baseline" diff:
sudo find / -xdev -perm -4000 -type f -printf '%p\n' | sort > /var/lib/audit/suid-current.txt
diff /var/lib/audit/suid-baseline.txt /var/lib/audit/suid-current.txt
# Anything new is a candidate for review. Anything missing is a candidate for "did I break something."

# The capabilities audit (the modern SUID alternative):
getcap -r / 2>/dev/null
```

The baseline-diff pattern is the practical one: a fleet of 500 hosts does not have "one SUID list," it has "the same SUID list, and any host whose list differs is a host worth looking at." A new SUID binary on one host in a fleet is a finding, even if the binary itself is legitimate — it means the host was changed in a way the other hosts were not.

The **`nosuid` mount option** on user-writable filesystems is the preventive control:

```bash
# /etc/fstab:
tmpfs   /tmp        tmpfs   defaults,nosuid,nodev,noexec,size=2G  0 0
/dev/sdb1 /home      ext4    defaults,nosuid,nodev                 0 2
```

The three options together — `nosuid` (no SUID effect), `nodev` (no device nodes), `noexec` (no executables) — are the "this mount is for data, not for running things" set. `/tmp` gets all three on hardened systems; `/home` gets `nosuid,nodev` on most; `/var/www` gets `nosuid,nodev,noexec` on servers that only serve static content.

The `noexec` on `/tmp` caveat: some legitimate software (`pip install` with a build step, `npm install`, some CI runners, `screen`'s `screen` binary being setuid) requires `/tmp` to be executable. The "noexec breaks my installer" ticket is real, and the fix is `TMPDIR=/var/tmp` (which is not `noexec`) for that specific tool, not to remove `noexec` from `/tmp` fleet-wide.

---

> [!lab] Lab `perm-shared-dir`: A shared team directory that behaves
> Create `/srv/team` for the group `team` (users alice and bob): group members can create files in it, every new file automatically belongs to group `team`, nobody can delete someone else's files, and users outside the group can't get in. One `chmod` with the right four digits.
>
> ```bash
> lab setup perm-shared-dir
> lab shell
> lab check perm-shared-dir
> ```
>
> - [ ] Lab `perm-shared-dir` passed

## 4. What You Will Stumble Upon at Work (ACLs, SELinux/AppArmor & Capabilities)

1. **"Permission Denied" Even Though `ls -l` Shows `0777` or `0644`!**
   - **Cause 1 — Mandatory Access Control (`SELinux` on RHEL/Rocky/Alma or `AppArmor` on Ubuntu/Debian):** On RHEL/Rocky, serving files moved from `/root` into `/var/www/html` fails with `403 Forbidden` because `mv` preserved the `admin_home_t` SELinux label instead of `httpd_sys_content_t`. Fix with **`sudo restorecon -Rv /var/www/html`** (check `sestatus` or `/var/log/audit/audit.log`).
   - **Cause 2 — Immutable Attribute (`chattr +i`):** Even `root` gets `Operation not permitted` when modifying a file locked with `chattr +i /etc/resolv.conf`. Inspect extended attributes with **`lsattr <file>`** and unlock with **`sudo chattr -i <file>`**.
   - **Cause 3 — Read-Only Mount or Root Squash (`NFS`):** Check `mount | grep <path>` for `ro` mounts or NFS `root_squash` (which maps remote `root` UID `0` to unprivileged `nobody`).
2. **POSIX ACLs (`+` sign in `ls -l`, e.g., `-rw-r-----+`):**
   - When you see a trailing `+` in `ls -l`, extended Access Control Lists are active. Inspect them with **`getfacl <file>`** and modify them with **`setfacl -m u:promtail:rx /var/log/nginx`**.
3. **Modern Linux Capabilities (`getcap` / `setcap`):**
   - Instead of making binaries full `SUID root` (`4755`), modern Linux grants granular kernel capabilities—for example, allowing a non-root binary to bind privileged ports `< 1024` (`CAP_NET_BIND_SERVICE`):
     ```bash
     sudo setcap 'cap_net_bind_service=+ep' /usr/local/bin/caddy
     getcap /usr/local/bin/caddy
     ```
4. **Rootless Containers & Bind-Mount UID Mismatches ([[Containers|Docker]] / Podman):**
   - When bind-mounting `-v /host/data:/app/data` into a container running as `UID 1000` (`node` or `appuser`), writes fail if `/host/data` is owned by `root:root` (`0755`). Match host directory ownership to the container's numeric UID (`sudo chown -R 1000:1000 /host/data`) rather than setting insecure `chmod 777`.

### The Four Access-Control Layers, in Evaluation Order
The kernel checks access in a fixed order, and the **first layer that denies wins** — later layers do not get a chance to allow what an earlier layer denied. The order is:

| Layer | Checked by | Can deny what DAC allows | Can allow what DAC denies |
| :--- | :--- | :--- | :--- |
| **1. DAC (owner/group/other + ACL)** | `generic_permission()` | N/A (it is the base) | N/A (it is the base) |
| **2. Immutable/append-only (`chattr`)** | The filesystem | ✓ Denies even `root` | ✗ No |
| **3. Capabilities (`CAP_*`)** | The kernel, per-syscall | ✓ Can deny (a missing `CAP_DAC_OVERRIDE` blocks `root`) | ✗ No (capabilities are not a grant by themselves; they gate *additional* access on top of DAC) |
| **4. MAC (SELinux / AppArmor)** | The LSM | ✓ Denies even `root` | ✗ No (MAC is deny-only in the common case; SELinux `allow` rules that expand access beyond DAC are rare and never for a process that DAC already denied) |

The practical consequence: `chmod 777` is the *first* layer only. A file that is `0777` on an SELinux host with the wrong label is still inaccessible to `nginx` — `restorecon` fixes the label, not the mode. A file that is `0777` in an immutable state is still unmodifiable — `chattr -i` unlocks it, not `chmod`. A file that is `0777` on an NFS mount with `root_squash` is still inaccessible to a `root` client — the fix is on the server side. **The `ls -l` shows only layer 1, which is why "the permissions look right" is not the same as "the access works."**

### SELinux and AppArmor in Permission-Denied Cases
The MAC layer is checked **after** DAC, so a file that DAC says is readable can still be denied by SELinux/AppArmor. The diagnostic is different from the DAC case:

```bash
# SELinux (RHEL/Rocky/Fedora/CentOS):
getenforce                              # Enforcing / Permissive / Disabled
sudo ausearch -m AVC,USER_AVC -ts recent  # recent denials
sudo audit2why < /var/log/audit/audit.log # human-readable explanation
ls -Z /var/www/html/index.html          # the file's SELinux context
ps -eZ | grep nginx                     # the process's SELinux domain

# AppArmor (Ubuntu/Debian):
sudo aa-status                          # which profiles are loaded and in enforce/complain mode
sudo journalctl -k | grep -i apparmor   # recent denials
sudo aa-complain /etc/apparmor.d/<profile>  # switch to complain mode for diagnosis
```

The three SELinux fixes worth memorizing (see [[Diagnosing System Issues]] §4 for the full AVC treatment):

- **Wrong label** (most common — a file moved from `/root` or `/tmp` into `/var/www/html` keeps the source context): `sudo restorecon -Rv /var/www/html` restores the policy-defined label for that path.
- **Non-standard port** (nginx bound to 8080 without the `http_port_t` label on the port): `sudo semanage port -a -t http_port_t -p tcp 8080`.
- **Boolean** (a service needs a capability that SELinux has a policy switch for): `sudo setsebool -P httpd_can_network_connect on` (and `getsebool -a | grep httpd` to find the candidate).

The **`chattr +i` immutable attribute** is a filesystem-level flag, not an SELinux thing, but it manifests as a `Permission denied` that `chmod` does not fix. `lsattr /etc/resolv.conf` shows the `i` flag; `sudo chattr -i /etc/resolv.conf` removes it. The append-only flag (`chattr +a`) is the cousin: a log file marked `+a` cannot be truncated or deleted, only appended to, which breaks any `logrotate` that tries to rotate it without first clearing the flag.

### POSIX ACLs, in Detail
ACLs extend the three-class DAC model with **per-user** and **per-group** entries, plus a **mask** that bounds the effective permissions of the group class:

```bash
# The `+` in `ls -l` means an ACL is active:
ls -l /var/log/nginx/access.log
# -rw-r-----+ 1 root adm ... access.log

# Inspect the ACL:
getfacl /var/log/nginx/access.log
# # file: var/log/nginx/access.log
# # owner: root
# # group: adm
# user::rw-
# user:promtail:r--       <- a named user entry (promtail can read)
# group::r--
# mask::r--               <- the upper bound on the group class
# other::---
# (any entry not shown is inherited from a default ACL on the parent, or absent)

# Grant a specific user read access (without changing the file's group):
sudo setfacl -m u:promtail:r-- /var/log/nginx/access.log

# Grant a specific group read+execute on a directory (recursively):
sudo setfacl -R -m g:observability:r-x /var/log/nginx

# Remove a specific entry:
sudo setfacl -x u:promtail /var/log/nginx/access.log

# Remove all ACL entries (back to the plain three-class DAC):
sudo setfacl -b /var/log/nginx/access.log

# Set a default ACL for a directory (new files inherit):
sudo setfacl -d -m u:promtail:r-- /var/log/nginx
```

The **mask** is the field that surprises people. It is an **upper bound on the effective permissions of the group class** (including all named user and named group entries). A named user entry of `rwx` with a `mask::r--` is effectively `r--` — the mask strips the `w` and `x`. The `getfacl` output shows the entry as `user:promtail:rwx  #effective:r--` when this happens, and the `ls -l` shows the group bits as the mask value (which is why `ls -l` can show `rw-r-----+` for a file whose group entry is `r--` with a `mask::rw-` — the display is the mask, not the group entry).

The **default ACL** (set with `setfacl -d`) is inherited by new files and directories created in the directory. It is the ACL equivalent of the SGID group inheritance, and the two are the complementary tools: SGID inherits the *group ownership*, default ACL inherits the *permission entries*. For "new files in this directory should be readable by `promtail`, regardless of who creates them," the default ACL is the correct tool.

### Linux Capabilities, in Detail
Capabilities split `root`'s privilege into ~40 distinct grants, and the four relevant ones for a non-`root` binary are:

| Capability | What it grants | Typical use |
| :--- | :--- | :--- |
| `CAP_NET_BIND_SERVICE` | Bind to a TCP/UDP port < 1024 | An unprivileged web server on port 80/443 (Caddy, nginx on 443 with `setcap`) |
| `CAP_NET_RAW` | Open raw sockets (ping, tcpdump, some VPNs) | `ping` (not SUID on modern systems — `setcap cap_net_raw+ep` instead) |
| `CAP_CHOWN` | Change file ownership | An unprivileged backup tool that needs to restore files as other users |
| `CAP_DAC_OVERRIDE` | Bypass DAC file permission checks | Almost never for a non-`root` binary (it is effectively `root` for file access) |

The `setcap` form is `setcap 'cap_net_bind_service=+ep' /path/to/binary` — the `+ep` means "add the capability to the **e**ffective and **p**ermitted sets." The `getcap` form is `getcap /path/to/binary`. The `getfattr` form is `getfattr -n security.capability /path/to/binary` — capabilities are stored as an extended attribute (`security.capability`), which is why a filesystem that does not support xattrs (some NFS mounts, some overlays) does not support capabilities.

The **`+ep` vs. `+p`** distinction: `+p` puts the capability in the **permitted** set (the process can enable it via `capset()`), `+ep` puts it in the **effective** set as well (the process has it *now*, without a syscall). For a binary that does not call `capset()` itself, `+ep` is what you want. For a binary that does (some setuid-aware programs), `+p` is enough and is the safer form (the binary must explicitly enable the capability, which it does only when it needs it).

The **`getcap -r /` audit** is the capabilities equivalent of the SUID audit — a fleet with a known set of `setcap`'d binaries and a diff against the baseline is the hardening posture. New `setcap`'d binaries on a host, like new SUID binaries, are worth investigating.

The **`capsh`** tool is the interactive view of the current process's capabilities:

```bash
capsh --print                 # the current shell's capabilities (what you have, and what you don't)
capsh --decode=<hex>          # decode a hex capability mask (from /proc/<pid>/status CapEff)
grep '^Cap' /proc/<pid>/status  # the raw capabilities of a specific process
```

### The Container UID-Mismatch Case, in Detail
The bind-mount case from §4.4 is the most common "permission denied in a container" bug, and the mechanism is worth spelling out:

1. The container image declares `USER 1000:1000` (or the `USER` directive defaults to `root` — the modern best practice is a non-root `USER`).
2. The container's `/etc/passwd` maps `1000` to a name (`appuser`, `node`, whatever).
3. The host bind mount `-v /host/data:/app/data` makes the host's `/host/data` visible inside the container at `/app/data`, with its **host** UID numbers.
4. If `/host/data` is owned by `host-uid-1000`, and the container's process runs as `container-uid-1000`, the numeric match means the container process can write.
5. If `/host/data` is owned by `host-uid-0` (root), and the container runs as `1000`, the write fails — the container process is `1000`, the file is `0:0` mode `0755`, and `1000` is "other" (`r-x`), not writable.

The **wrong fix** is `chmod 777 /host/data` — that works, and it also lets every user on the host write to the directory, which is a security regression. The **right fix** is to match the numeric ownership:

```bash
# Match the container's USER directive:
sudo chown -R 1000:1000 /host/data

# Or, if the container is rootful and needs to write as its own user:
sudo chown -R 0:0 /host/data        # container runs as root

# The specific pattern for a named volume (Docker manages the ownership):
docker volume create app-data
docker run -v app-data:/app/data ... # Docker initializes the volume with the image's USER ownership
```

The **Podman rootless** case is more subtle: the container's `1000` is mapped through `/etc/subuid` to a host UID like `100000`, so the bind mount needs the host directory to be owned by `100000` (or accessible via the subuid mapping), not `1000`. The `podman unshare chown -R 1000:1000 /host/data` runs the chown in the user namespace so the UID mapping is correct. The `podman inspect` output and `podman unshare cat /proc/self/uid_map` show the mapping.

### The `setfacl` + Container Interaction
ACLs and containers interact because a container's filesystem is usually an overlay, and ACL support on the overlay's lowerdir (the read-only image layer) is read-only. Setting an ACL on a file in a container's `upperdir` works (the upperdir is a real filesystem), but setting an ACL on a file that only exists in the lowerdir writes to the upperdir (a copy-up), which is the intended behavior. The `setfacl` inside a container is the right tool; the `setfacl` from the host on `/var/lib/docker/overlay2/.../merged/` is a footgun (the merge path is a transient view, not a stable path).

### More Traps Worth Knowing
5. **The `.ssh` directory with the wrong mode.** `sshd` refuses to use `~/.ssh/authorized_keys` if the file or its parent directory is group- or world-writable (`StrictModes yes` is the default). The three checks are: home directory not world-writable, `~/.ssh` mode `0700` (or stricter), `~/.ssh/authorized_keys` mode `0600` (or stricter). The error is `Authentication refused: bad ownership or modes for file /home/<user>/.ssh/authorized_keys` in `auth.log`/`secure`. The `ls -ld ~ ~/.ssh ~/.ssh/authorized_keys` is the diagnostic; the `chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys && chmod go-w ~` is the fix. This is the single most common "I copied my key but SSH still asks for a password" cause.

6. **The Nginx `403 Forbidden` on a file that is readable.** Three causes, in order: (a) the file is not readable by the `nginx` user (the worker runs as `www-data`/`nginx`/`httpd`, not as the deploying user, so `chmod 600` on the file blocks it); (b) the parent directory lacks `x` for the `nginx` user (the traverse check from §1); (c) SELinux/AppArmor is denying the read (the `restorecon` fix from §4.1). The diagnostic chain is `namei -l /var/www/html/file` (the traverse), `sudo -u www-data cat /var/www/html/file` (the file read as the worker user), and `ausearch -m AVC` (the MAC check) — in that order, because the first failure is the one to fix.

7. **The `chmod 777` that "fixed" it and broke the security audit.** A `chmod 777` makes the file accessible, which is the symptom the operator was chasing, and it makes the file accessible to *every* user on the host, which is the vulnerability the audit will find. The correct fix is the *specific* permission for the *specific* user/group that needs it — a `chown` to the right owner, a `chmod 640` with the right group, an ACL entry for the one user, or a capability for the one syscall. The 777 is the sledgehammer; the audit finding is the cost of using it.

8. **The `umask` in `.bashrc` that affects the whole shell, not just the project.** A `umask 077` in `~/.bashrc` is a *shell-wide* policy for that session. A developer who set it for a security-sensitive project will discover that every file they create, in every project, is now `0600`. The `umask` is set per-process; the "project-specific umask" is a project-specific *shell* (`direnv`, a `make` wrapper, a Docker `RUN`) that sets the umask for that project's build process only. The global `umask` belongs in `/etc/login.defs` (system policy) or in a systemd unit (service policy), not in `~/.bashrc` (per-session interactive policy).

9. **The ACL that disappeared after a `cp`.** `cp` without `-a` does not preserve ACLs; `cp -a` does (`-a` implies `--preserve=all`, which includes `xattr` and `context`). A backup that uses `cp -r` (not `cp -a`) restores files without their ACLs, and the "the ACL was there before the backup" bug is the `-a` flag on the restore. The `rsync -aHAX` form (see [[Copying and Renaming]] §3) is the same fix for `rsync`. The `getfacl` on the restored file shows no `+`, and the `getfacl` on the original shows one, which is the diagnostic.

10. **The `setfacl -R` that takes forever on a large tree.** ACLs are per-inode extended attributes, and `setfacl -R` walks every file and modifies its xattr. On a tree with millions of files, this is a multi-hour operation. The `setfacl -d` (default ACL on the directory) is the O(1) fix for *new* files, but it does not retroactively apply to existing files. The combination is `setfacl -d` for new files and `setfacl -R` once for the existing ones, and then never `-R` again (the default ACL handles new files, the existing ones were fixed once).

11. **The immutable file that "the backup cannot update."** A file with `chattr +i` cannot be modified by `rsync`, `cp -a`, or any restore operation. The restore reports the failure as a permission error, and the operator looks at `ls -l` (which shows the normal mode, not the immutable flag). The `lsattr` is the check, and `chattr -i` is the fix. A fleet where a config management tool fails to update one host's `/etc/resolv.conf` is often this — someone ran `chattr +i` on it "to prevent DHCP from overwriting it" and then the config management could not change it either.

12. **The `suid` binary that works for one user and not another.** A SUID binary runs as its **owner**, regardless of who invokes it — except when the filesystem is mounted `nosuid` (in which case the SUID bit is ignored, and the binary runs as the invoking user). The "it works for `alice` and not `bob`" bug is often `alice` running the binary from `/usr/bin` (a `suid`-enabled mount) and `bob` running it from `/home/alice/bin` (a `nosuid` mount). The `findmnt -no OPTIONS /home` and `ls -l /path/to/binary` are the diagnostics; the fix is to install the binary on a `suid`-enabled mount (or use capabilities, which are *not* blocked by `nosuid` — capabilities are xattrs, and `nosuid` does not strip them).

13. **The capability that works from a shell and not from systemd.** Capabilities are stored on the binary (as an xattr), and the `securebits` settings plus the `NoNewPrivileges=` directive in a systemd unit can interfere. A binary with `setcap cap_net_bind_service=+ep` that runs fine from a shell fails with `Operation not permitted` from a systemd service with `NoNewPrivileges=true` — because `NoNewPrivileges` blocks the capability's effect for the service's children. The fix is either to drop `NoNewPrivileges` (a security regression) or to grant the capability differently (a `CapabilityBoundingSet=CAP_NET_BIND_SERVICE` on the unit, which is the systemd-native form). See [[Creating New Services]] §2 for the sandbox family.

14. **The `/tmp` `noexec` that breaks `pip`, `npm`, and `screen`.** A `noexec` mount on `/tmp` blocks any executable in `/tmp`, which is correct for security and breaks some installers that build in `/tmp` and run the build. The `pip install`, `npm install`, and `screen -S` (which uses a SUID `screen` binary from `/usr/bin`, not `/tmp`, but the `screen` session may try to run other things from `/tmp`) are the common complaints. The `TMPDIR=/var/tmp` per-command override is the fix for the installer; the fleet-wide `noexec` stays.

15. **The `umask 077` that breaks `git clone`.** A `git clone` into a directory with `umask 077` creates the working tree as `0600` files and `0700` dirs — the clone succeeds, and `git status` shows every file as `-rw-------`, and any web server serving that tree returns 403. The `umask` is the shell's, and `git clone` inherits it. The fix is `umask 022` for the deploy shell, or `git clone` then `chmod -R u+rwX,go+rX` to relax to the intended mode. The `git init --shared=group` is the correct way to make a repo group-readable *and* writable, and it is the "shared repo" answer that does not require a `chmod` after every clone.

16. **The `/root` home that is world-readable on an old host.** Older distros created `/root` as `0755` (world-readable), which lets any user list and read root's files (`~/.ssh/`, `.bash_history`, `.aws/`). Ubuntu 21.04+ changed the default to `0700`, and every modern hardening guide requires `/root` at `0700`. The `ls -ld /root` is the check; the `chmod 700 /root` is the fix. The same applies to `/home/<user>` on distros that default to `0755` — the "private by default" policy is `UMASK 077` in `/etc/login.defs` plus `chmod 700 /home/*` for the existing homes.

17. **The `setgid` directory whose files are still group-unreadable.** SGID inherits the *group ownership*, not the *group permission*. A file created in a `2775` (SGID) directory with `umask 022` is `0644` — the group is the directory's group, but the group has only `r--`, not `rw-`. The "the team directory works but the team cannot write" bug is the umask, not the SGID. The fix is `umask 002` in the team's shell (giving `0664`) or a default ACL on the directory (`setfacl -d -m g::rwX`), which applies the group-write permission to new files regardless of the umask.

18. **The `getfacl` output that shows an ACL the `ls -l` does not.** A file can have ACL entries and no `+` in `ls -l` if the ACL entries are entirely redundant with the mode bits (e.g., an ACL of `user::rw-`, `group::r--`, `other::r--` is identical to `0644` and shows no `+`). Conversely, the `+` shows when the ACL has *any* entry the mode cannot express (a named user, a named group, or a mask that differs from the group bits). The `getfacl` is always authoritative; the `ls -l` `+` is a fast check that can be absent when an ACL is present.

19. **The `mount -o remount,ro /` that does not take effect because a process has a file open for write.** A remount to read-only fails with `mount: /: mount point is busy` if any process has a file open for writing on the filesystem. The `fuser -mv /` / `lsof +D /` (expensive on a whole root) / `lsof +L1` for deleted-but-open are the diagnostics, but the practical answer is to `systemctl isolate rescue.target` (stops services) and then remount. The "remount ro for a snapshot" operation that matters for backups is this, and the reason `fsfreeze` (freeze the filesystem for a consistent snapshot) exists as an alternative.

20. **The `chown -R` on a large tree that takes hours and is interrupted.** A `chown -R` on a tree with millions of files can take hours, and a Ctrl+C or a session drop leaves the tree half-chowned. The `chown -R --from=old:old new:new` form makes the operation idempotent and resumable (only touches the wrong ones), and the `rsync`/`tar`-with-`--numeric-ids` patterns (see [[Copying and Renaming]] §3) are the batch alternatives. The `find <tree> -user <old> -exec chown <new> {} +` is the per-file form for incremental fixes.

---

## 5. Hands-On Certification Checklist
- [ ] Practice setting `0600`, `0640`, `0644`, `0750`, and `0755` permissions and test access using `sudo -u nobody`
- [ ] Create a collaborative SGID directory (`chmod 2775`) and verify that files created by different users automatically inherit the directory's group
- [ ] Run `sudo find / -xdev -perm -4000 -type f 2>/dev/null` and `getcap -r /usr/bin 2>/dev/null` to audit privileged binaries on your host
- [ ] Inspect extended attributes with `lsattr` and POSIX ACLs with `getfacl` / `setfacl`
- [ ] Create a file with mode `0600`, then `chmod 640` and `chmod 604`; explain why a user in the file's group gets different access in each case (the owner/group/other precedence rule from §1)
- [ ] Use `namei -l /srv/app/config.yaml` on a path where one parent directory is `0644` (no `x`); identify the failing component and explain why the error message names the file, not the directory
- [ ] Demonstrate the `X` flag: `chmod -R u=rwX,g=rX,o= /tmp/tree` on a tree with a `.json` file and a `.sh` script; verify the `.json` is `0644` and the `.sh` is `0755`
- [ ] Create a SUID binary (a copy of `/bin/true` with `chmod 4755`); run it as an unprivileged user and inspect `ps -o euid,ruid,cmd` to confirm the effective UID is the owner's; then `chmod 0755` and re-run, observing the effective UID
- [ ] Create an SGID directory (`chmod 2775`), create a file as user A, and verify `ls -l` shows the directory's group; then `chmod 0755` the directory and create another file as user A, observing the group is now A's primary group
- [ ] Demonstrate the sticky bit: create `/tmp/sticky-test` at `0777`, create a file as user A, try to `rm` it as user B (succeeds), then `chmod 1777 /tmp/sticky-test`, create another file as A, try to `rm` it as B (fails); explain what `+t` did
- [ ] Set `umask 077` in a shell, create a file and a directory, and verify `0600`/`0700`; run a `chmod -R 755` on a tree and observe every file became executable; then `chmod -R u=rwX,g=rX,o= /tmp/tree` and verify only the executable files stayed executable
- [ ] `setcap cap_net_bind_service=+ep /usr/local/bin/<a test binary>`; run it as an unprivileged user on port 80 and confirm it binds; `getcap` shows the capability; `setcap -r` removes it
- [ ] On an SELinux host, move a file from `/root` to `/var/www/html` and try to serve it with nginx (403); run `ausearch -m AVC -ts recent`, `restorecon -Rv /var/www/html`, and confirm it now serves
- [ ] `chattr +i /tmp/immutable-test`; try `rm`, `mv`, and `echo >> /tmp/immutable-test`; observe the `Operation not permitted` for all three; `chattr -i` and confirm all three work again
- [ ] Set a default ACL on a directory (`setfacl -d -m u:nobody:r--`), create a new file inside as the owner, and confirm `getfacl` shows the inherited `nobody` entry
- [ ] Set a named-user ACL on a file, `getfacl` it, `setfacl -x u:<name>` to remove it, `setfacl -b` to remove all ACLs; verify the `+` in `ls -l` appears and disappears
- [ ] On a host with `cp -r` vs. `cp -a` available, copy a file with an ACL and a file with a capability: `cp -a` preserves both, `cp -r` preserves neither; verify with `getfacl` and `getcap`
- [ ] `chown -R --from=root:root nobody:nogroup /tmp/tree` on a mixed-ownership tree; verify only the root-owned files changed, and the operation is idempotent (re-run changes nothing)
- [ ] On an NFS host with `root_squash`, run `chown` as `root` on the client and observe the `Operation not permitted`; explain what the server's `nobody` mapping did
- [ ] In a container, run as `USER 1000:1000` and bind-mount a host directory owned by `0:0` (`0755`); observe the `Permission denied`; `chown -R 1000:1000 /host/path` on the host and confirm the container can write
- [ ] On a Podman rootless host, `podman unshare chown -R 1000:1000 /host/path` and `podman inspect | grep -A2 UidMap` to see the subuid mapping; explain why the host's `chown 1000:1000` is not the same as the container's
- [ ] Set `umask 022`, then run `sudo visudo`, `sudo crontab -e` (as a user), `sudo systemctl edit <unit>`, and a `touch` in an interactive shell; verify the modes of the created files and explain which launcher's umask each uses
- [ ] `chmod 755 /root`, `ls -la /root` as an unprivileged user (you can read root's dotfiles); `chmod 700 /root` and confirm the unprivileged user cannot; explain why the default changed in Ubuntu 21.04
- [ ] On a `nosuid` mount (`/tmp` on most modern systems), copy a SUID binary into `/tmp` and run it as an unprivileged user; confirm the effective UID is the caller's (the SUID bit was ignored); then run the same binary from `/usr/local/bin` and confirm the effective UID is the owner's
- [ ] Set `chattr +a /tmp/append-only.log`; `echo more >> /tmp/append-only.log` succeeds, `> /tmp/append-only.log` fails (`Operation not permitted`), `rm /tmp/append-only.log` fails; explain why `logrotate` needs `chattr -a` before it can rotate
- [ ] Demonstrate the owner-bits-beat-group-bits rule: `chown deploy:www-data /tmp/owner-test; chmod 0604 /tmp/owner-test`; as `deploy` (owner), read succeeds, write succeeds; as a `www-data` member, read fails (group bits are `---`, other bits are `r--`, and the group match short-circuits before the other check)
- [ ] Use `getfacl --all-effective` and `getfacl -e` to see the *effective* permissions when a mask is in play; explain why a `user:promtail:rwx` entry with `mask::r--` is effectively `r--`
- [ ] On a host with `/proc` mounted `hidepid=2`, try `cat /proc/<another-users-pid>/environ` as an unprivileged user and confirm it is denied; then on a host with default `hidepid=0`, confirm it is readable — and explain why the environment-variable secret pattern from [[Environment Variables]] §4.1 is a leak
- [ ] Compare `stat -c '%a %U:%G %n'` and `ls -l` on a file with an ACL; explain which mode the `ls -l` group bits show (the mask, not the group entry)

---

## Self-Check Questions

> [!question]- 1. What does each of `r`, `w` and `x` allow on a directory?
> `r`: list the names inside. `w`: create, rename and delete entries, even files you don't own (unless the sticky bit is set). `x`: enter and traverse it and reach the inodes inside; without it, `ls -l` shows `???` and nothing inside can be opened.

> [!question]- 2. alice owns a file with mode `0470` and is also in its group. Can she write to it?
> No. The kernel uses only the owner bits for the owner (`r--` here) and ignores the group bits; the classes are checked in order, not combined.

> [!question]- 3. A file is `0644`, yet a user gets "Permission denied" reading it. Where do you look?
> At every directory on the path: reading needs `x` on each one. `namei -l /full/path` shows the mode of every component, and the error names the file, not the directory that blocked it.

> [!question]- 4. Give the usual mode for: an SSH private key, a config holding a DB password for a service group, a public config, `~/.ssh`, a script in `/usr/local/bin`.
> `0600`, `0640` (e.g. `root:postgres`), `0644`, `0700`, `0755`.

> [!question]- 5. With a umask of `027`, what modes do a new file and a new directory get?
> Files start from `666`, directories from `777`, and the umask bits are removed: file `640`, directory `750`.

> [!question]- 6. What does capital `X` do in `chmod -R u=rwX,g=rX,o= /srv/app`?
> It adds execute to directories, and to files only if they already had an execute bit. Directories stay traversable without making every `.conf` and `.json` executable.

> [!question]- 7. What is the difference between `chown alice file`, `chown alice: file` and `chown :staff file`?
> The first changes only the user. The trailing colon also sets the group to alice's primary group. `:staff` changes only the group.

> [!question]- 8. Where does the umask come from for a cron job and for a systemd service?
> Cron uses its own default (`022`) unless the job sets one. A service uses `UMask=` in its unit (default `0022`), or `DefaultUMask=` in `/etc/systemd/system.conf`.

> [!question]- 9. What do SUID, SGID and the sticky bit do, and what are their octal values?
> SUID (`4000`): an executable runs as the file's owner (e.g. `passwd`). SGID (`2000`): on a directory, new files inherit the directory's group. Sticky (`1000`): in a shared directory like `/tmp`, users can delete only their own files.

> [!question]- 10. How do you set up a team directory where everyone in `devs` can edit each other's files?
> `chgrp devs /srv/team`, `chmod 2770 /srv/team` (SGID so new files get the `devs` group), and a umask of `002` for the members or a default ACL such as `setfacl -d -m g:devs:rwX /srv/team`.

> [!question]- 11. What does the `+` at the end of `-rw-r-----+` mean, and how do you read and change it?
> The file has a POSIX ACL. `getfacl FILE` shows it; `setfacl -m u:promtail:r FILE` adds an entry; `setfacl -x u:promtail FILE` removes it.

> [!question]- 12. In an ACL, what does the `mask` entry do?
> It caps the effective rights of every named user, named group and the owning group. A `group::rw-` entry with `mask::r--` is effectively read-only.

> [!question]- 13. root gets "Operation not permitted" deleting a file it owns. Name two causes.
> The immutable or append-only attribute (`lsattr` shows `i` or `a`; remove with `chattr -i`), or a mandatory access control denial from SELinux or AppArmor.

> [!question]- 14. How can a non-root web server bind to port 443 without running as root or being SUID?
> Give it the capability: `setcap cap_net_bind_service=+ep /path/to/binary` (or `AmbientCapabilities=CAP_NET_BIND_SERVICE` in its systemd unit). Check with `getcap`.

> [!question]- 15. A container running as UID 1000 can't write to a bind-mounted host directory owned by root. What is the right fix, and what is the wrong one?
> Right: make the numeric owner match, `chown -R 1000:1000 /host/data` (and on SELinux hosts, mount with `:Z`). Wrong: `chmod 777`, which lets every user on the host write there.

> [!question]- 16. How do you audit SUID and SGID files across a fleet?
> `find / -xdev \( -perm -4000 -o -perm -2000 \) -type f`, saved per host and diffed against a known baseline; anything new needs review. Add `getcap -r /` for capabilities.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Exact mode, owner, inode | `stat FILE` · `stat -c '%a %U:%G %n' FILE` |
| Every directory on a path | `namei -l /full/path` |
| Set the whole mode / one class | `chmod 0640 FILE` · `chmod u+x FILE` · `chmod g+rw,o-rwx FILE` |
| Tree without making files executable | `chmod -R u=rwX,g=rX,o= DIR` |
| Owner / group | `chown alice:staff FILE` · `chown alice: FILE` · `chown :staff FILE` |
| Current umask | `umask` · `umask -S` |
| SGID team directory | `chmod 2770 DIR` |
| Sticky shared directory | `chmod 1777 DIR` |
| ACL read / add / default / remove | `getfacl F` · `setfacl -m u:bob:rw F` · `setfacl -d -m g:devs:rwX DIR` · `setfacl -x u:bob F` |
| Immutable flag | `lsattr F` · `chattr +i F` · `chattr -i F` |
| Capabilities | `getcap -r / 2>/dev/null` · `setcap cap_net_bind_service=+ep BIN` |
| SUID/SGID audit | `find / -xdev \( -perm -4000 -o -perm -2000 \) -type f -ls` |
| SELinux denials | `ls -Z F` · `ausearch -m AVC -ts recent` |

---

## Connections
- **Parent:** [[04 - Working with Files]]
- **Sibling Sub-Nodes:** [[Archiving and Compressing]], [[Copying and Renaming]], [[Soft Links / Hard Links]]
- **Related Spine Notes:** [[08 - User Management]], [[01 - Navigation Basics]], [[16 - Containerization]], [[SSH & Tunneling|SSH]]
