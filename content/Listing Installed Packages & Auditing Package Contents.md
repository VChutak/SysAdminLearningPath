---
title: "Listing Installed Packages & Auditing Package Contents"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: easy
aliases:
  - "Listing Installed Packages"
  - "Listing Installed Packages & Auditing Package Contents (rpm, dpkg, dnf, apt)"
tags: [devops, linux, rhcsa, linux-plus, rpm, dpkg, dnf, apt, audit, integrity, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Listing Installed Packages & Auditing Package Contents (`rpm`, `dpkg`, `dnf`, `apt`)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> During troubleshooting, security audits, incident response, and exams, you need to answer these questions **in seconds**:
> 1. **Is package X installed, and which version?**
> 2. **Which files (and which config files) did package X install?**
> 3. **Which package owns this file** (e.g. `/usr/sbin/sshd`)?
> 4. **Has anything been changed** since the package was installed (`rpm -V` / `dpkg --verify`)?
> 5. **What changed recently**, and **who installed what** (history and logs)?
>
> The package database (`rpm` on RHEL, `dpkg` on Ubuntu) knows the answers. This note shows how to ask.

> [!abstract] What you will be able to do after this note
> - List and search installed packages, and print clean inventories for reports and scripts
> - Show a package's details, files, config files, docs, dependencies, and install scripts
> - Find the package that owns a file (and recognize files that **no** package owns)
> - Inspect **packages that aren't installed** (`.rpm`/`.deb` files, and repo packages)
> - **Verify** installed files against the database and interpret the output
> - Read package history and logs to see what changed and when
> - Find manually installed packages, and export or replicate a package list

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Querying packages is used constantly: finding which package provides/owns something, locating config files (`rpm -qc`) and docs (`rpm -qd`, *use documentation in /usr/share/doc*) |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software; **3.6** Compliance and audit. Topics: System Management: `rpm`/`dpkg` queries, verification; Security: integrity checks |
> | **LPIC-1 (v5.0)** | **102.4** Use Debian package management; **102.5** Use RPM and YUM package management. Topics: `dpkg -l/-L/-S/-s`, `dpkg-query`; `rpm -q` options, `rpm -V`, `rpm --checksig` |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

---

## 0. Set Up a Practice Area

```bash
# RHEL
sudo dnf install -y tree openssh-server
# Ubuntu
sudo apt update && sudo apt install -y tree openssh-server debsums
```
Everything in this note is **read-only** except the small tamper test in the checklist, which you undo with a reinstall.

---

## 1. Master Side-by-Side Query Matrix

> [!model] Mental model: the package database is the system's inventory
> Every installed package is recorded in a database: its version, its files, their checksums and permissions, and its scripts. Almost every question here is a query against that database (`rpm -q`, `dpkg -L`, `dnf repoquery`), and verification (`rpm -V`, `debsums`) compares the files on disk with what the database says they should be. A file **no** package owns was put there by a person or a script.

| Question | RHEL / Alma / Rocky (`rpm` & `dnf`) | Ubuntu (`dpkg` & `apt`) |
| :--- | :--- | :--- |
| **List all installed packages** | `rpm -qa` · `dnf list installed` | `dpkg -l` · `apt list --installed` |
| **Is X installed? (yes/no + version)** | `rpm -q openssh-server` | `dpkg -l openssh-server` · `dpkg-query -W openssh-server` |
| **Search installed by name** | `rpm -qa '*ssl*'` | `dpkg -l '*ssl*'` |
| **Details** (version, size, vendor, install date, signature) | `rpm -qi openssh-server` · `dnf info openssh-server` | `dpkg -s openssh-server` · `apt show openssh-server` |
| **All files of a package** | **`rpm -ql openssh-server`** | **`dpkg -L openssh-server`** |
| **Only config files** | **`rpm -qc openssh-server`** | `dpkg-query -W -f='${Conffiles}\n' openssh-server` |
| **Only documentation files** | **`rpm -qd openssh-server`** | `dpkg -L openssh-server \| grep /usr/share/doc/` |
| **Which package owns this file?** | **`rpm -qf /etc/ssh/sshd_config`** | **`dpkg -S /etc/ssh/sshd_config`** |
| **What does it depend on?** | `rpm -qR openssh-server` · `dnf repoquery --requires openssh-server` | `apt-cache depends openssh-server` · `dpkg -s` (`Depends:` line) |
| **What depends on it?** | `rpm -q --whatrequires openssh-server` · `dnf repoquery --installed --whatrequires openssh-server` | `apt-cache rdepends --installed openssh-server` |
| **Install/remove scripts** | `rpm -q --scripts openssh-server` | `ls /var/lib/dpkg/info/openssh-server.*` (`.postinst`, `.prerm`, …) |
| **Changelog** | `rpm -q --changelog openssh-server \| head` | `apt changelog openssh-server` · `zless /usr/share/doc/openssh-server/changelog.Debian.gz` |
| **Verify files against the DB** | **`rpm -V openssh-server`** · `sudo rpm -Va` | **`sudo dpkg --verify openssh-server`** · `sudo debsums -c` |
| **Recently installed** | `rpm -qa --last \| head` | `grep " install " /var/log/dpkg.log \| tail` |
| **Which repo it came from** | `dnf list installed openssh-server` (`@baseos`) · `dnf info` (`From repo`) | `apt-cache policy openssh-server` (the `***` line) |
| **Manually installed (not as dependencies)** | `dnf repoquery --userinstalled` · `dnf history userinstalled` | `apt-mark showmanual` |
| **Count packages** | `rpm -qa \| wc -l` | `dpkg -l \| grep -c '^ii'` |

> [!tip] RHCSA memory aid for `rpm -q` options
> **`-q`** query, then: **`a`** all · **`i`** info · **`l`** list files · **`c`** config files · **`d`** docs · **`f`** file → owner · **`p`** package file (not installed) · **`R`** requires. Combine them: `rpm -qlp file.rpm`, `rpm -qcf /usr/sbin/sshd` (config files of the package that owns sshd).

---

## 2. Listing and Searching Installed Packages

### 2.1 RHEL

```bash
rpm -qa | sort | less                       # everything (name-version-release.arch)
rpm -qa '*python3*'                         # glob search
rpm -q bash nginx                           # specific ones: "package nginx is not installed" if missing (exit code 1)
dnf list installed | grep -i ssl            # with the repo each came from (@baseos, @appstream, @epel, @commandline)
dnf list installed kernel                   # all installed kernel versions
```

### 2.2 Ubuntu

```bash
dpkg -l | less                              # everything, with status codes (section 2.3)
dpkg -l '*ssl*'                             # glob search (includes packages known but not installed)
dpkg -l | grep '^ii' | grep -i ssl          # only really installed ones
apt list --installed 2>/dev/null | grep -i ssl
dpkg-query -W -f='${Package} ${Version}\n' openssh-server   # one clean line
```

> [!warning] `apt` in scripts
> `apt list` prints `WARNING: apt does not have a stable CLI interface. Use with caution in scripts.` That's because its output format may change between versions. In scripts, use **`dpkg-query`** (Ubuntu) and **`rpm -q --qf`** (RHEL), which have stable formats (section 7).

### 2.3 Reading `dpkg -l` status codes

```text
Desired=Unknown/Install/Remove/Purge/Hold
| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend
|/ Err?=(none)/Reinst-required
||/ Name            Version        Architecture Description
ii  openssh-server  1:9.6p1-3ubuntu13  amd64   secure shell (SSH) server
rc  nginx           1.24.0-2ubuntu7    amd64   small, powerful, scalable web/proxy server
hi  postgresql-16   16.4-0ubuntu0.24.04 amd64  ...
```

| 1st letter: **desired** state | 2nd letter: **actual** state | 3rd (if present): error |
| :--- | :--- | :--- |
| `i` = install | `i` = installed | `R` = reinstall required |
| `r` = remove | `c` = only **config files** remain | |
| `p` = purge | `n` = not installed | |
| `h` = **hold** (see [[Install / Remove / Upgrade Packages]]) | `U` = unpacked, not configured | |
| `u` = unknown | `F` = half-configured · `H` = half-installed | |
| | `W`/`t` = waiting for / pending triggers | |

| Code | Meaning | Action |
| :--- | :--- | :--- |
| **`ii`** | Installed and fine | — |
| **`rc`** | Removed, but config files remain (`apt remove`, not `purge`) | `sudo apt purge $(dpkg -l \| awk '/^rc/ {print $2}')` to clean up |
| **`hi`** | Installed and **held** | Intentional? Check `apt-mark showhold` |
| **`iU`**, **`iF`**, **`iH`** | An install or upgrade was **interrupted** | `sudo dpkg --configure -a` then `sudo apt -f install` |
| `un` | Known, not installed | — |

---

## 3. Package Details, Files, and Config Files

```bash
# RHEL
rpm -qi openssh-server        # Name, Version, Release, Install Date, Size, Signature, Vendor, URL, Summary
rpm -ql openssh-server        # every file
rpm -qc openssh-server        # config files only: /etc/ssh/sshd_config, /etc/sysconfig/sshd, ...
rpm -qd openssh-server        # documentation: man pages, /usr/share/doc/...
rpm -ql openssh-server | grep systemd     # find its unit files

# Ubuntu
dpkg -s openssh-server        # Status, Version, Depends, Conffiles (with checksums), Description
apt show openssh-server       # similar, plus repo info (also works for NOT installed packages)
dpkg -L openssh-server        # every file
dpkg-query -W -f='${Conffiles}\n' openssh-server    # config files (+ their original MD5)
dpkg -L openssh-server | grep -E 'systemd|/etc/'
```

> [!example] Day-to-day uses
> - "Where's the config for this service?" → `rpm -qc nginx` / `dpkg -L nginx | grep /etc/`
> - "Which systemd units does this package install?" → `rpm -ql pkg | grep '\.service$'`
> - "Where are the example configs/docs?" → `rpm -qd pkg` / `ls /usr/share/doc/pkg/` (see [[Command Help]])
> - "What does this package do?" → `rpm -qi` / `apt show`

> [!note] `Signature` in `rpm -qi`
> `Signature : RSA/SHA256, ..., Key ID 199e2f91fd431d51` means the package was signed by Red Hat (or your distro's key). **`Signature : (none)`** means an **unsigned** package: someone built or installed it from an untrusted source. That's worth investigating on production systems.

---

## 4. Which Package Owns This File?

```bash
# RHEL
rpm -qf /usr/bin/dig                 # bind-utils-9.16.23-18.el9.x86_64
rpm -qf /etc/ssh/sshd_config         # openssh-server-...
rpm -qf "$(command -v ss)"           # iproute-...  (resolve the command's path first)

# Ubuntu
dpkg -S /usr/bin/dig                 # bind9-dnsutils: /usr/bin/dig
dpkg -S /etc/ssh/sshd_config         # openssh-server: /etc/ssh/sshd_config
dpkg -S sshd                         # (!) a SUBSTRING search: lists every path containing 'sshd'
```

> [!warning] UsrMerge path trap on Ubuntu (`dpkg -S`)
> Because `/bin` → `/usr/bin` (see [[Directory Hierarchy Overview]]), a file can be reachable under two paths, but dpkg recorded only **one**. `dpkg -S /bin/ls` may answer `no path found` while `dpkg -S /usr/bin/ls` works (or the other way round, depending on the release). Try both, or resolve the real path first: `dpkg -S "$(readlink -f /bin/ls)"`. `rpm -qf` on RHEL generally handles this.

### "Not owned by any package"

```text
$ rpm -qf /usr/local/bin/terraform
file /usr/local/bin/terraform is not owned by any package
$ dpkg -S /usr/local/bin/terraform
dpkg-query: no path found matching pattern /usr/local/bin/terraform
```
This means the file was put there **outside** the package manager: a manual download, `make install`, a tarball, a script, Ansible, or `pip`/`npm`. Consequences:
- **OS updates won't update it** (`dnf upgrade`/`apt upgrade` don't know it exists), so it needs its own update process
- It won't show up in package-based vulnerability scans
- On a server you're investigating, unexpected unowned binaries in system paths (`/usr/bin`, `/usr/sbin`) are **suspicious**

Other places software comes from: `snap list` (Ubuntu; see [[Snap, Flatpak & AppImage|Snap]]), `flatpak list`, `pip list` / `pipx list`, `npm ls -g`, container images (`podman images`), `/opt/*`.

```bash
# Find unowned files in a system directory (RHEL; slow, but thorough)
for f in /usr/bin/* /usr/sbin/*; do rpm -qf "$f" >/dev/null 2>&1 || echo "UNOWNED: $f"; done
# Ubuntu equivalent
for f in /usr/bin/* /usr/sbin/*; do dpkg -S "$(readlink -f "$f")" >/dev/null 2>&1 || echo "UNOWNED: $f"; done
```

---

> [!lab] Lab `pkg-owner`: Which package owns this file?
> In `/root/answers/owners.txt` write, one per line, the package that owns `/usr/bin/scp`, the one that owns the `sshd` binary (follow the link first), and the one that owns `/etc/crontab`.
>
> ```bash
> lab setup pkg-owner
> lab shell
> lab check pkg-owner
> ```
>
> - [ ] Lab `pkg-owner` passed

## 5. Inspecting Packages That Aren't Installed

### 5.1 A downloaded package file

```bash
# RHEL: -p = query a package FILE
rpm -qip ./tree-*.rpm          # info
rpm -qlp ./tree-*.rpm          # files it would install
rpm -qcp ./tree-*.rpm          # config files
rpm -q --scripts -p ./x.rpm    # scripts it would run as root: read these for third-party packages!
rpm -K ./tree-*.rpm            # check the signature and digests (= rpm --checksig)

# Ubuntu
dpkg -I ./tree_*.deb           # info (control data)
dpkg -c ./tree_*.deb           # files it contains
dpkg-deb -e ./x.deb /tmp/ctrl && ls /tmp/ctrl    # extract the maintainer scripts to read them
```

### 5.2 A package in the repos (without downloading)

```bash
# RHEL
dnf info nginx                       # works for available (not installed) packages too
dnf repoquery -l nginx               # files of a package in the repos
dnf provides /usr/sbin/semanage      # which package WOULD provide this file
dnf repoquery --requires nginx

# Ubuntu
apt show nginx
apt-file list nginx                  # needs: sudo apt install apt-file && sudo apt-file update
apt-file search /usr/sbin/semanage
apt-cache depends nginx
```

---

## 6. Verifying Installed Files (Integrity Checks)

The package database remembers what each file looked like when installed. Verification compares the **current** file with that record.

### 6.1 RHEL: `rpm -V`

```bash
rpm -V openssh-server          # no output = everything matches the package
sudo rpm -Va                   # verify ALL packages (takes a minute or two)
sudo rpm -Va | grep -v ' c '   # hide config files: show only non-config changes
```

Example output:
```text
S.5....T.  c /etc/ssh/sshd_config
.M.......    /usr/bin/tree
missing      /usr/share/doc/tree/README
```

Each position in the 9-character code is one test (`.` = passed, `?` = couldn't test, e.g. no read permission):

| Pos | Char | Meaning |
| :--- | :--- | :--- |
| 1 | **`S`** | **S**ize differs |
| 2 | **`M`** | **M**ode differs (permissions or file type) |
| 3 | **`5`** | Digest (checksum, SHA-256 on RHEL 8+) differs: **the content changed** |
| 4 | `D` | **D**evice major/minor number differs |
| 5 | `L` | Symlink target (rea**L**path) differs |
| 6 | **`U`** | **U**ser (owner) differs |
| 7 | **`G`** | **G**roup differs |
| 8 | **`T`** | Modification **T**ime differs |
| 9 | `P` | File ca**P**abilities differ |

The letter before the path is the file type in the package: **`c`** config, **`d`** documentation, `g` ghost (not shipped, created at runtime), `l` license, `r` readme. `missing` means the file was deleted.

> [!important] Interpreting verify output
> - **`S.5....T. c /etc/...`**: a **config** file was edited. That's usually normal admin work.
> - **`.M....... /usr/bin/x`** or **`..5...... /usr/sbin/sshd`** on a **binary** or library (no `c`): **not normal**. It could be corruption, a hand-patched file, or **tampering** (rootkits replace binaries like `ls`, `ps`, `sshd`). Investigate, and restore with `dnf reinstall`.
> - `.....UG..` on files in `/var` or `/etc`: ownership changed, often by an admin or an app. It may also explain permission problems (see [[File Permissions]]).
> - Useful repairs: `sudo dnf reinstall pkg` (content); `sudo rpm --setperms pkg` / `--setugids pkg` (modes/owners only).

### 6.2 Ubuntu: `dpkg --verify` and `debsums`

```bash
sudo dpkg --verify openssh-server     # no output = OK
sudo dpkg --verify                    # all packages
sudo debsums -c                       # list changed files (all packages; package: debsums)
sudo debsums -ce                      # only changed CONFIG files
sudo debsums -s openssh-server        # silent, errors only
```
Output looks like `rpm -V`, but with fewer tests:
```text
??5??????  c /etc/ssh/sshd_config
??5??????    /usr/bin/tree
```

> [!note] What dpkg can and can't check
> dpkg stores only an **MD5 checksum** per file (`/var/lib/dpkg/info/<pkg>.md5sums`). So `dpkg --verify` and `debsums` detect **content** changes, but **not** permission, owner, or timestamp changes (the `?` positions). RPM records and checks much more (size, mode, SHA-256 digest, owner, group, mtime, capabilities). MD5 is fine for spotting accidental changes but isn't strong against a deliberate attacker.

> [!danger] Verification isn't proof against a root-level attacker
> Someone with root can modify the package database (or the verification tools) as well. For real tamper detection, use **file integrity monitoring** with a baseline stored **off the server**, or tools run from trusted media: **AIDE** (`aide --init` / `aide --check`; available on both, and in RHEL's security profiles), Tripwire, Wazuh/OSSEC, or `rpm -Va` run from a rescue boot. See [[Super User]] Advanced (auditd).

---

> [!lab] Lab `pkg-verify`: Find a tampered file and restore it
> Someone changed a file that belongs to an installed package. Find it with the package database, write its path to `/root/answers/tampered.txt`, and restore the original from `/root/pkgs`.
>
> ```bash
> lab setup pkg-verify
> lab shell
> lab check pkg-verify
> ```
>
> - [ ] Lab `pkg-verify` passed

## 7. Clean Inventories for Scripts and Reports

```bash
# RHEL: custom query format (stable for scripts)
rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\t%{ARCH}\n' | sort
rpm -qa --qf '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}\n' | sort > /tmp/packages-$(hostname)-$(date +%F).txt
rpm -qa --qf '%{SIZE}\t%{NAME}\n' | sort -n | tail -10          # 10 biggest packages (bytes)
rpm -qa --qf '%{INSTALLTIME}\t%{INSTALLTIME:date}\t%{NAME}\n' | sort -n | tail   # newest installs
rpm -qa --qf '%{VENDOR}\n' | sort | uniq -c | sort -rn           # packages per vendor (spot third-party ones)
rpm --querytags | less                                          # all available fields

# Ubuntu: dpkg-query format
dpkg-query -W -f='${Package}\t${Version}\t${Architecture}\n' | sort
dpkg-query -W -f='${db:Status-Abbrev}\t${Package}\n' | grep -v '^ii'   # anything NOT cleanly installed
dpkg-query -W -f='${Installed-Size}\t${Package}\n' | sort -n | tail -10  # biggest (KiB)
dpkg-query -W -f='${Package}\t${Origin}\t${Maintainer}\n' | head
```

### Comparing two servers ("why does it work on web01 but not web02?")

```bash
diff <(ssh web01 "rpm -qa --qf '%{NAME}-%{VERSION}-%{RELEASE}\n'" | sort) \
     <(ssh web02 "rpm -qa --qf '%{NAME}-%{VERSION}-%{RELEASE}\n'" | sort)
# Ubuntu: replace with dpkg-query -W -f='${Package}=${Version}\n'
```
See process substitution in [[Redirects]].

### Exporting and replicating a package list

```bash
# Ubuntu
apt-mark showmanual > manual-packages.txt                 # what someone chose to install
xargs -a manual-packages.txt sudo apt install -y          # reinstall them on another machine
dpkg --get-selections > selections.txt                    # classic full selection list
sudo dpkg --set-selections < selections.txt && sudo apt-get dselect-upgrade

# RHEL
dnf repoquery --userinstalled --qf '%{name}' > userinstalled.txt
xargs -a userinstalled.txt sudo dnf install -y
```
For real fleets, the package list belongs in **Ansible** (or kickstart/cloud-init), so servers are built reproducibly instead of copied.

---

> [!lab] Lab `pkg-inventory`: A clean package inventory for a report
> Write `/root/answers/packages.txt`: the names of all installed packages (not removed ones that only left config behind), one per line, sorted, without versions.
>
> ```bash
> lab setup pkg-inventory
> lab shell
> lab check pkg-inventory
> ```
>
> - [ ] Lab `pkg-inventory` passed

## 8. Auditing Package History

```bash
# RHEL
sudo dnf history                         # ID | Command line | Date | Action(s) | Altered
sudo dnf history info 14                 # exactly which packages/versions changed in #14, and who ran it
sudo dnf history list openssl            # every transaction that touched openssl
dnf history userinstalled                # packages explicitly installed by users
sudo less /var/log/dnf.rpm.log           # timestamped rpm-level log
sudo less /var/log/dnf.log               # detailed dnf log

# Ubuntu
less /var/log/apt/history.log            # every apt run: Start-Date, Commandline, Requested-By (user), Install/Upgrade/Remove
grep -E 'Commandline|Requested-By|Install:|Upgrade:|Remove:' /var/log/apt/history.log | tail -20
zcat /var/log/apt/history.log.*.gz | grep -E 'Install:' | head    # rotated history
grep -E ' (install|upgrade|remove) ' /var/log/dpkg.log | tail      # low-level dpkg actions
less /var/log/unattended-upgrades/unattended-upgrades.log          # automatic updates
```

> [!example] "Things broke after last night's patching"
> 1. `dnf history` / `/var/log/apt/history.log`: what changed, and when?
> 2. Compare the time with the first errors: `journalctl --since ... -p err` (see [[Checking Service Logs]])
> 3. `rpm -q --changelog pkg | head -30` / `apt changelog pkg`: what's in the new version?
> 4. Decide: fix the config, `dnf history undo`, or downgrade (see [[Install / Remove / Upgrade Packages]])

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Package database | `/var/lib/rpm/` (`rpm --dbpath`); newer systems: `/usr/lib/sysimage/rpm` | `/var/lib/dpkg/` (`status`, `info/*.list`, `info/*.md5sums`) |
| Low-level query tool | `rpm -q…` | `dpkg -l/-L/-S/-s`, `dpkg-query` |
| High-level query tool | `dnf list/info/repoquery/provides` | `apt list/show/policy`, `apt-cache`, `apt-file` |
| File checksums recorded | SHA-256 + size, mode, owner, group, mtime, capabilities | **MD5 only** |
| Verify | `rpm -V`, `rpm -Va` | `dpkg --verify`, `debsums` |
| Signature of a package file | `rpm -K file.rpm` | (repo-level signing; `.deb` usually unsigned; see [[Package Repositories]] A3) |
| Manually installed list | `dnf repoquery --userinstalled` | `apt-mark showmanual` |
| History | `dnf history`, `/var/log/dnf*.log` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |
| "Removed but config remains" | Modified configs saved as `.rpmsave` | `rc` state in `dpkg -l` |
| File → package not installed yet | `dnf provides PATH` | `apt-file search PATH` |

---

## 10. What You Will Run Into at Work

1. **Vulnerability reports ("is openssl affected?").** `rpm -q openssl` / `dpkg -l openssl` give the exact version. Compare it with the vendor advisory: Red Hat and Ubuntu **backport** fixes into older version numbers, so `openssl-3.0.7-27.el9` can be patched even though upstream 3.0.7 is vulnerable. Check the **release** part and the changelog (`rpm -q --changelog openssl | grep CVE-2026-`), not just the upstream version.
2. **Software inventory for compliance and audits.** Package lists per server (or an SBOM) are standard audit evidence. Tools like Red Hat Insights, Ubuntu Landscape, osquery (`SELECT name, version FROM rpm_packages`/`deb_packages`), and Ansible facts (`ansible.builtin.package_facts`) collect them fleet-wide.
3. **`rpm -Va` noise after hardening.** CIS/STIG hardening changes permissions and configs, so `rpm -Va` lists many expected changes. Keep a **baseline** of the output after hardening and diff against it later, or use AIDE.
4. **Manually installed binaries** (`/usr/local/bin`, `/opt`) that nobody patches. Inventory them separately (who installed it, from where, which version, and who updates it).
5. **"Which package do I need for this command?"** That's a different question (the file isn't on the system yet): `dnf provides` / `apt-file search`.
6. **Containers.** Inside images, the same tools work (`rpm -qa` in UBI, `dpkg -l` in Ubuntu images), and scanners (Trivy, Grype) read those databases. Minimal/distroless images may have **no** package database at all.

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`rpm -ql` with a file path, or `rpm -qf` with a package name**: `-l` lists a **package's** files; `-f` takes a **file** and finds its package.
> 2. **Forgetting `-p` for package files** (`rpm -ql ./x.rpm` fails; use `rpm -qlp`).
> 3. **`dpkg -S name`** expecting an exact match: it's a substring search. Give a full path.
> 4. **UsrMerge paths** with `dpkg -S` (`/bin/...` vs. `/usr/bin/...`).
> 5. **Parsing `apt list` in scripts** instead of `dpkg-query -W -f`.
> 6. **Treating every `rpm -V` line as an attack**: config edits (`c`) are normal. Focus on binaries and libraries.
> 7. **Assuming `dpkg --verify` checks permissions**: it doesn't (MD5 only).
> 8. **Trusting verification on a possibly compromised host**: use AIDE/external baselines or a rescue boot.
> 9. **Judging vulnerability status by upstream version numbers alone** (backports!).
> 10. **Ignoring `rc`/`iU`/`iF` states** in `dpkg -l`.

---

## 12. Hands-On Certification Checklist

**Listing and details**
- [ ] Count installed packages on both VMs (`rpm -qa | wc -l` / `dpkg -l | grep -c ^ii`)
- [ ] `rpm -q openssh-server bash nginx`, and note the exit code for the missing one (`echo $?`)
- [ ] `rpm -qi openssh-server` / `dpkg -s openssh-server`: find the install date, size, and (RHEL) the signature key ID
- [ ] Read `dpkg -l | head -20` on Ubuntu and explain each status code you see; find any `rc` packages

**Files**
- [ ] `rpm -ql`, `-qc`, `-qd` for `openssh-server`; `dpkg -L` and the `Conffiles` query on Ubuntu
- [ ] Find the systemd unit files of `openssh-server` from the package file list
- [ ] Find the owners of `/usr/bin/ssh`, `/etc/hosts`, `/usr/sbin/sshd`, and `$(command -v ss)` on both distros
- [ ] Ubuntu: compare `dpkg -S /bin/ls` and `dpkg -S /usr/bin/ls`
- [ ] Create `/usr/local/bin/hello` (a tiny script) and query its owner on both: "not owned"

**Packages not installed**
- [ ] `dnf download tree` / `apt download tree`; inspect it with `rpm -qip/-qlp/--scripts -p` / `dpkg -I`/`dpkg -c`; check `rpm -K`
- [ ] `dnf repoquery -l nginx` / `apt-file list nginx` without installing nginx

**Verification (safe tamper test)**
- [ ] `rpm -V tree` / `sudo dpkg --verify tree` (no output)
- [ ] `sudo chmod 700 /usr/bin/tree && sudo touch /usr/bin/tree`, then verify again: RHEL shows `.M.....T.`; Ubuntu shows **nothing** (MD5 unchanged). Explain why
- [ ] `echo "#" | sudo tee -a /usr/bin/tree >/dev/null` (changes content!), then verify on both (`5` appears)
- [ ] **Restore:** `sudo dnf reinstall -y tree` / `sudo apt install --reinstall -y tree`, and verify again (clean)
- [ ] Edit `/etc/ssh/sshd_config` (add a comment), run `rpm -V openssh-server` / `sudo debsums -ce`, and note the `c` marker
- [ ] RHEL: `sudo rpm -Va | grep -v ' c ' | head`: what non-config differences exist on your system?

**Inventory and history**
- [ ] Produce a sorted `name<TAB>version` list with `rpm --qf` / `dpkg-query -f` and save it with the hostname and date
- [ ] Find the 10 largest packages on each VM
- [ ] `dnf repoquery --userinstalled` vs. `apt-mark showmanual`: which packages did **you** install?
- [ ] `dnf history info <last ID>` / the last block of `/var/log/apt/history.log`: who ran it, and what changed?
- [ ] If you have two VMs of the same distro, diff their package lists with process substitution

---

## 13. Self-Check Questions

> [!question]- 1. How do you check whether `nginx` is installed, and which version?
> RHEL: `rpm -q nginx`. Ubuntu: `dpkg -l nginx` (or `dpkg-query -W nginx`).

> [!question]- 2. How do you list all files installed by a package?
> `rpm -ql PKG` / `dpkg -L PKG`.

> [!question]- 3. How do you list only the configuration files of a package on RHEL?
> `rpm -qc PKG`.

> [!question]- 4. Which command tells you which package owns `/etc/ssh/sshd_config`?
> `rpm -qf /etc/ssh/sshd_config` / `dpkg -S /etc/ssh/sshd_config`.

> [!question]- 5. How do you list the files inside a downloaded `.rpm` without installing it?
> `rpm -qlp file.rpm` (Ubuntu: `dpkg -c file.deb`).

> [!question]- 6. `rpm -qf /usr/local/bin/terraform` says the file isn't owned by any package. What does that mean?
> It was installed outside the package manager, so OS updates won't update it and package-based scans won't see it.

> [!question]- 7. What does `S.5....T.  c /etc/httpd/conf/httpd.conf` in `rpm -V` output mean?
> A config file whose size, content (digest), and mtime changed. That's normally an admin's edit.

> [!question]- 8. Why is `..5...... /usr/sbin/sshd` in `rpm -V` output alarming?
> A system binary's content differs from the package: possible corruption or tampering. Investigate and reinstall.

> [!question]- 9. Why doesn't `dpkg --verify` report a changed file permission?
> dpkg stores only MD5 checksums, not permissions or owners.

> [!question]- 10. What do the `dpkg -l` codes `ii`, `rc`, and `iF` mean?
> `ii`: installed OK. `rc`: removed, config files left. `iF`: half-configured (an interrupted install; run `dpkg --configure -a`).

> [!question]- 11. How do you list packages that were explicitly installed (not pulled in as dependencies)?
> RHEL: `dnf repoquery --userinstalled` (or `dnf history userinstalled`). Ubuntu: `apt-mark showmanual`.

> [!question]- 12. How do you see what a dnf transaction changed, and who ran it?
> `sudo dnf history info ID`. On Ubuntu, read `/var/log/apt/history.log` (`Commandline`, `Requested-By`).

> [!question]- 13. Why isn't comparing the upstream version number enough to decide whether a package is vulnerable on RHEL or Ubuntu?
> Distros backport security fixes into older version numbers. Check the release and the changelog/advisories.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Database internals, query formats, and integrity tooling.

### A1. Package database internals

- **RPM:** a SQLite database (RHEL 9+). RHEL 9 keeps it in `/var/lib/rpm`; RHEL 10 and Fedora 36+ use `/usr/lib/sysimage/rpm`, with `/var/lib/rpm` left as a compatibility link. `rpm --rebuilddb` repairs index problems. `rpm -qa --dbpath /mnt/sysimage/var/lib/rpm` queries a **mounted** system (rescue scenarios).
- **dpkg:** plain text. `/var/lib/dpkg/status` holds every package's state and metadata; `/var/lib/dpkg/info/PKG.list` the files; `PKG.md5sums` the checksums; `PKG.conffiles`, `.postinst`, … the rest. Backups live in `/var/backups/dpkg.status.*`, which is useful if `status` gets corrupted.
- `dpkg --root=/mnt/target -l` / `dpkg-query --admindir=/mnt/var/lib/dpkg -l` query another root.

### A2. Advanced query formats

```bash
rpm -q --qf '[%{FILENAMES}  %{FILEMODES:perms}  %{FILEUSERNAME}\n]' openssh-server | head   # per-file info
rpm -q --qf '%{NAME}: %{SOURCERPM}  built %{BUILDTIME:date} on %{BUILDHOST}\n' openssh-server
rpm -q --provides openssh-server       # capabilities it provides (libraries, virtual names)
rpm -q --whatprovides 'libssl.so.3()(64bit)'
dnf repoquery --installed --qf '%{name} %{from_repo}' | sort -k2     # which repo every package came from
dpkg-query -W -f='${binary:Package}\t${Status}\t${Source}\n' | head
```

### A3. Building an integrity baseline with AIDE

```bash
sudo dnf install aide          # Ubuntu: sudo apt install aide
sudo aide --init               # build the database (RHEL: /var/lib/aide/aide.db.new.gz)
sudo mv /var/lib/aide/aide.db.new.gz /var/lib/aide/aide.db.gz
sudo aide --check              # later: report added/removed/changed files
```
Copy the baseline database **off the host** (or to read-only media), and run checks on a schedule (timer/cron) with alerts. CIS and STIG baselines require file integrity monitoring.

### A4. Package-level security inventory

- **SBOMs**: `syft dir:/` or `syft <image>` produce CycloneDX/SPDX lists from package databases.
- **Scanners** (Trivy, Grype, OpenSCAP with OVAL feeds) compare installed versions against advisories, taking distro backports into account. They're much more reliable than manual version comparisons.
- **`dnf updateinfo list --installed --security`** (RHEL) shows which installed advisories are already applied. **`pro security-status`** (Ubuntu) shows coverage per package source (main, universe, ESM).

### A5. Orphans and leftovers

```bash
# RHEL: packages no longer available from any enabled repo (often from removed third-party repos or old releases)
dnf list --extras
dnf repoquery --unneeded               # installed as dependencies, no longer needed (same set as dnf autoremove)
# Ubuntu
apt list '?obsolete' 2>/dev/null       # installed, but no longer in any repo (apt 2.x patterns)
apt list '?config-files' 2>/dev/null   # the 'rc' packages
deborphan                              # (package) libraries nothing depends on
```

---

## Quick Cheat Sheet

| Goal | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| All installed | `rpm -qa` · `dnf list installed` | `dpkg -l` · `apt list --installed` |
| Is X installed | `rpm -q X` | `dpkg -l X` · `dpkg-query -W X` |
| Search installed | `rpm -qa '*name*'` | `dpkg -l '*name*'` |
| Details | `rpm -qi X` · `dnf info X` | `dpkg -s X` · `apt show X` |
| Files / configs / docs | `rpm -ql X` · `rpm -qc X` · `rpm -qd X` | `dpkg -L X` · `dpkg-query -W -f='${Conffiles}\n' X` |
| Owner of a file | `rpm -qf /path` | `dpkg -S /path` (full path; watch UsrMerge) |
| Package file contents | `rpm -qlp f.rpm` · `rpm -qip f.rpm` · `rpm -K f.rpm` | `dpkg -c f.deb` · `dpkg -I f.deb` |
| Repo package files | `dnf repoquery -l X` | `apt-file list X` |
| Depends / reverse | `rpm -qR X` · `rpm -q --whatrequires X` | `apt-cache depends X` · `apt-cache rdepends --installed X` |
| Scripts | `rpm -q --scripts X` | `/var/lib/dpkg/info/X.*inst` |
| Verify | `rpm -V X` · `sudo rpm -Va` | `sudo dpkg --verify X` · `sudo debsums -c` |
| Manually installed | `dnf repoquery --userinstalled` | `apt-mark showmanual` |
| Recent installs | `rpm -qa --last \| head` | `grep ' install ' /var/log/dpkg.log` |
| Origin repo | `dnf list installed X` | `apt-cache policy X` |
| History | `dnf history` · `dnf history info ID` | `/var/log/apt/history.log` |
| Script-safe inventory | `rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\n'` | `dpkg-query -W -f='${Package}\t${Version}\n'` |
| Clean `rc` leftovers | — | `sudo apt purge $(dpkg -l \| awk '/^rc/{print $2}')` |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Package Repositories]], [[Install / Remove / Upgrade Packages]], [[Snap, Flatpak & AppImage|Snap]]
- **Related Spine Notes:** [[06 - Server Review]]
