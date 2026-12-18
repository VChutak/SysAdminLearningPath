---
title: "Install / Remove / Upgrade Packages"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: easy
aliases:
  - "Install - Remove - Upgrade Packages"
tags: [devops, linux, rhcsa, linux-plus, dnf, apt, upgrade, rollback, versionlock, patching, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Install / Remove / Upgrade Packages (`dnf`, `apt`, Version Locking, Rollbacks & Kernel Patching)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> Installing a package is one command. **Keeping a fleet patched without breaking it** takes more: knowing what `apt upgrade` vs. `apt full-upgrade` actually do, **remove vs. purge**, **holding** critical versions (`dnf versionlock` / `apt-mark hold`), **rolling back** a bad update (`dnf history undo`), handling **config-file conflicts** (`.rpmnew`, `.dpkg-dist`), **kernel** updates, and knowing when a **service restart or reboot** is needed. Disciplined patching (test first, snapshot, maintenance window, verify) is what separates calm maintenance nights from outages.

> [!abstract] What you will be able to do after this note
> - Install packages from repos **and** from local `.rpm`/`.deb` files, including groups and specific versions
> - Remove packages, with or without their configuration, and clean up unused dependencies
> - Upgrade safely: everything, security-only, or single packages, and know the `apt` upgrade variants
> - Hold/lock versions, downgrade, and roll back (`dnf history`)
> - Handle kernel updates, `/boot` space, and pick which kernel boots
> - Deal with config-file conflicts, package-manager locks, and broken package states
> - Set up **automatic security updates** on both distros
> - Know when to restart services or reboot after updates

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Install and update software packages from Red Hat Content Delivery Network, a remote repository, or from the local file system*, plus the RHEL 10 group *Manage software*: RPM repositories and packages, and **Flatpak** remotes and apps (see [[Flatpak]]). Also kernel selection (`grubby`), and services after updates |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software. Topics: System Management: install/remove/update with `dnf`/`apt`/`rpm`/`dpkg`, version locking, updates |
> | **LPIC-1 (v5.0)** | **102.4** Use Debian package management; **102.5** Use RPM and YUM package management. Topics: `apt`, `dpkg`, `dnf`/`yum`, `rpm`, `zypper` |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

Repositories are covered in [[Package Repositories]], searching in this note (`dnf search`, `apt search`), and querying installed software in [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]].

---

## 0. Set Up a Practice Area

Take a **VM snapshot** first; this note involves downgrades and rollbacks. Then make sure your repos work (see [[Package Repositories]]):
```bash
sudo dnf repolist            # RHEL
sudo apt update              # Ubuntu
```
Small, harmless packages to experiment with: `tree`, `nano`, `jq`, `zip`, `cowsay` (EPEL/universe), `nginx`.

---

## 1. Installing Packages

> [!model] Mental model: two layers of package tools
> The low layer (`rpm`, `dpkg`) installs **one package file** and records which files it owns, but it will not fetch anything. The high layer (`dnf`, `apt`) knows the **repositories**: it works out dependencies, downloads everything, and then hands the files to the low layer. Use the high layer for installing and removing; use the low layer to ask questions ("which package owns this file?").

```layers
title: Package tools: high level on top, low level underneath
dnf | RHEL: repositories and dependencies ;; apt | Ubuntu: repositories and dependencies
rpm | installs one .rpm, rpm -qf asks who owns a file ;; dpkg | installs one .deb, dpkg -S asks who owns a file
installed files + package database | the record of every file each package put on disk
```

### 1.1 From repositories

```bash
# RHEL
sudo dnf install tree                 # asks for confirmation; shows dependencies first
sudo dnf install -y tree jq zip       # several at once, no question (-y)
sudo dnf install --assumeno nginx     # show what WOULD happen, then answer "no" (a dry run)

# Ubuntu
sudo apt update                       # refresh indexes first!
sudo apt install tree
sudo apt install -y tree jq zip
sudo apt install -s nginx             # simulate (dry run)
sudo apt install --no-install-recommends nginx   # skip "recommended" extras (smaller installs, containers)
```
> [!note] Ubuntu: recommended packages
> By default `apt` also installs packages the maintainer **recommends** (not strictly required). `--no-install-recommends` keeps servers and container images lean. RHEL's dnf has "weak dependencies" (`install_weak_deps=True` in `dnf.conf`), which is the same idea.

### 1.2 From a local file (RHCSA: "from the local file system")

| | Resolves dependencies from repos? | Use |
| :--- | :--- | :--- |
| **`sudo dnf install ./package.rpm`** | ✓ yes | **Preferred** on RHEL |
| `sudo rpm -ivh package.rpm` | ✗ no (fails on missing deps) | Low-level; `-U` = upgrade, `-e` = erase |
| **`sudo apt install ./package.deb`** | ✓ yes (the `./` matters!) | **Preferred** on Ubuntu |
| `sudo dpkg -i package.deb` | ✗ no, then fix with `sudo apt -f install` | Low-level |

```bash
dnf download tree                    # fetch an RPM without installing (for practice/offline use)
sudo dnf install ./tree-*.rpm
apt download tree                    # fetch a .deb
sudo apt install ./tree_*.deb
sudo dnf install https://example.com/pkg-1.0.rpm   # dnf can install straight from a URL
```

> [!warning] Local packages bypass your repos' update path
> A package installed from a downloaded file gets **no automatic updates** unless a repo provides newer versions. Its GPG signature is still checked if `gpgcheck`/`localpkg_gpgcheck` applies, so check where it came from. Prefer the vendor's **repository** when one exists.

### 1.3 Groups and meta-packages

```bash
# RHEL: package groups
dnf group list                                  # available groups (environments + groups)
dnf group info "Development Tools"
sudo dnf group install -y "Development Tools"   # gcc, make, git, ...
sudo dnf group install "Server with GUI"        # an environment group

# Ubuntu: meta-packages and tasks
sudo apt install build-essential                # gcc, make, libc headers ...
sudo apt install ubuntu-desktop-minimal         # a desktop
tasksel --list-tasks                            # (if tasksel is installed)
```

### 1.4 Specific versions, reinstalling, downgrading

```bash
# RHEL
dnf list --showduplicates nginx                 # all versions available in the repos
sudo dnf install nginx-1.20.1-14.el9_2.1        # a specific version (name-version-release)
sudo dnf reinstall nginx                        # restore deleted/damaged package files
sudo dnf downgrade nginx                        # one version back

# Ubuntu
apt list -a nginx                               # all available versions
apt-cache policy nginx                          # versions + which repo + priority
sudo apt install nginx=1.24.0-2ubuntu7          # a specific version (may require --allow-downgrades)
sudo apt install --reinstall nginx
```

---

> [!lab] Lab `pkg-install-local`: Install a package from a .deb file
> Install `/root/pkgs/labtool_1.0_all.deb` with apt (so dependencies are handled), run `labtool`, and save the list of files the package installed to `/root/answers/labtool-files.txt`.
>
> ```bash
> lab setup pkg-install-local
> lab shell
> lab check pkg-install-local
> ```
>
> - [ ] Lab `pkg-install-local` passed

## 2. Removing Packages

| Action | RHEL (`dnf`) | Ubuntu (`apt`) |
| :--- | :--- | :--- |
| Remove the package | `sudo dnf remove nginx` | `sudo apt remove nginx` |
| What happens to **config files** in `/etc` | **Unmodified** configs are deleted; **modified** ones are kept as **`.rpmsave`** | **All conffiles are kept** (package state `rc` = removed, config remains) |
| Remove **including** configs | No purge option: `dnf remove`, then delete leftovers by hand (`find /etc -name '*.rpmsave'`) | **`sudo apt purge nginx`** (or `apt remove --purge`) |
| Remove unused dependencies | `sudo dnf autoremove` | `sudo apt autoremove` (`--purge` to drop their configs too) |
| Remove a group | `sudo dnf group remove "Development Tools"` | Remove the meta-package (+ `autoremove`) |
| Clean up "removed but config left" | — | `sudo apt purge $(dpkg -l \| awk '/^rc/ {print $2}')` |

```bash
sudo apt remove nginx
dpkg -l nginx | tail -1        # rc  nginx ...   ← 'r'emoved, 'c'onfig files still present
sudo apt purge nginx
```

> [!warning] What removal never deletes
> **Data** created at runtime is usually **not** removed by `remove` **or** `purge`: databases (`/var/lib/mysql`, `/var/lib/pgsql`), uploaded files, logs, user home content. Some packages ask (e.g. MySQL on Ubuntu). Delete data explicitly, and only when you're sure (see [[Creating & Deleting Files / Dirs]]).

> [!danger] Read the transaction summary before confirming
> `dnf remove` and `apt remove` also remove packages that **depend** on the one you're removing. Removing a library or `python3` can take half the system with it (including dnf or apt themselves). Read the "Removing:" / "The following packages will be REMOVED" list **every time**, and never use `-y` for removals you haven't previewed.

---

> [!lab] Lab `pkg-purge`: Remove a package and its configuration
> Remove `labcfg` so completely that its edited config file `/etc/labcfg.conf` is gone too and dpkg keeps no record of it.
>
> ```bash
> lab setup pkg-purge
> lab shell
> lab check pkg-purge
> ```
>
> - [ ] Lab `pkg-purge` passed

## 3. Upgrading Packages

### 3.1 Command comparison

| Goal | RHEL (`dnf`) | Ubuntu (`apt`) |
| :--- | :--- | :--- |
| Check for updates | `dnf check-update` (exit code 100 = updates available) | `sudo apt update && apt list --upgradable` |
| Upgrade everything | **`sudo dnf upgrade`** (refreshes expired metadata automatically; `--refresh` forces it) | **`sudo apt update && sudo apt upgrade`** |
| Upgrade allowing removals | `sudo dnf upgrade` (the solver handles it) | **`sudo apt full-upgrade`** (= `apt-get dist-upgrade`) |
| Upgrade one package | `sudo dnf upgrade nginx` | `sudo apt install --only-upgrade nginx` |
| Security updates only | `sudo dnf upgrade --security` (needs errata metadata; RHEL, Alma, Rocky provide it) | `sudo unattended-upgrade` (applies security-pocket updates per its config) |
| List security advisories | `dnf updateinfo list --security` · `dnf updateinfo info RHSA-2026:1234` | `apt list --upgradable \| grep -- -security` · Ubuntu Pro: `pro security-status` |
| Match the repos exactly (incl. downgrades) | `sudo dnf distro-sync` | — |
| `yum update` (old habit) | Same as `dnf upgrade` | — |

### 3.2 `apt upgrade` vs. `apt full-upgrade` (Linux+ favorite)

| Command | Installs **new** packages if needed? | **Removes** packages if needed? |
| :--- | :--- | :--- |
| `apt-get upgrade` (classic, scripts) | ✗ | ✗ |
| **`apt upgrade`** | ✓ (e.g. a new kernel package) | ✗ **never** |
| **`apt full-upgrade`** = `apt-get dist-upgrade` | ✓ | ✓ (when a dependency change requires it) |

Packages that can't be upgraded under those rules are reported as **"kept back"**:
```text
The following packages have been kept back:
  linux-generic linux-headers-generic linux-image-generic
```
Causes and fixes:
- The upgrade needs to **remove** something → `sudo apt full-upgrade` (read what it removes!)
- **Phased updates** (Ubuntu 21.04+): Canonical rolls some updates out gradually to a percentage of machines, so "kept back" for a few days is **normal** and resolves itself. (`apt-cache policy <pkg>` shows `phased`.)
- A **hold** (`apt-mark showhold`)

> [!important] Not to be confused with a **release** upgrade
> `apt full-upgrade` upgrades packages **within** your Ubuntu release (e.g. 24.04). Moving **to a new release** (22.04 → 24.04) is `sudo do-release-upgrade`. On RHEL, `dnf upgrade` moves you between **minor** releases (9.4 → 9.5) automatically; **major** upgrades (8 → 9 → 10) use **Leapp** (see [[Package Repositories]] Advanced A5).

### 3.3 Locking (holding) versions

Keep a package at its current version (a database, a kernel during a vendor certification, an app that breaks on newer libraries):

| Action | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Install the tool | `sudo dnf install python3-dnf-plugin-versionlock` | built in |
| Lock / hold | `sudo dnf versionlock add postgresql16-server` | `sudo apt-mark hold postgresql-16` |
| Unlock | `sudo dnf versionlock delete postgresql16-server` | `sudo apt-mark unhold postgresql-16` |
| List | `dnf versionlock list` | `apt-mark showhold` |
| Alternative | `exclude=kernel* postgresql*` in `/etc/dnf/dnf.conf` or a `.repo` file (`dnf upgrade --disableexcludes=all` to override once) | Pinning in `/etc/apt/preferences.d/` (see [[Package Repositories]]) |

> [!warning] Locks are technical debt
> A held package also misses its **security fixes**. Document every hold (why, who, until when), review them in patch cycles, and remove them as soon as possible.

---

## 4. Rollbacks with `dnf history` (RHEL)

dnf records every transaction, and can reverse them:
```bash
dnf history                       # list transactions: ID, command, date, action, number of packages
dnf history info 18               # exactly what transaction 18 changed
dnf history list nginx            # transactions that touched nginx
sudo dnf history undo 18          # reverse ONE transaction (remove what it installed, downgrade what it upgraded)
sudo dnf history rollback 15      # undo EVERYTHING after transaction 15
sudo dnf history redo 18          # repeat a transaction
```

> [!note] Limits of rollback
> - The **older package versions must still be available** (in enabled repos or the local cache). RHEL's repos keep older versions; **Alma/Rocky's main mirrors often keep only the latest** of the current minor release (older ones move to their vault).
> - It reverts **packages**, not **data**: database schema migrations, converted config files, or files written by the new version stay as they are.
> - Kernel and security-sensitive packages (`selinux-policy`, `glibc`) are risky to downgrade. Booting the previous kernel (section 5) is the usual way back.

**Ubuntu has no built-in undo.** The alternatives are installing the previous version explicitly (`apt install pkg=oldversion`, if the repo still has it, or from `/var/cache/apt/archives/`), reading `/var/log/apt/history.log` to see what changed, and above all **snapshots** taken before patching (VM/cloud snapshots, LVM, Btrfs/ZFS). The same is true for RHEL in practice: a snapshot is the most reliable rollback.

---

> [!lab] Lab `pkg-downgrade-hold`: Upgrade, roll back and hold a package
> `labtool` 1.0 is installed. Upgrade it to `/root/pkgs/labtool_2.0_all.deb`, see that 2.0 is broken, go back to 1.0, and hold it so the next upgrade does not bring 2.0 back.
>
> ```bash
> lab setup pkg-downgrade-hold
> lab shell
> lab check pkg-downgrade-hold
> ```
>
> - [ ] Lab `pkg-downgrade-hold` passed

## 5. Kernel Updates

Linux **never overwrites the running kernel**. A new kernel is installed **next to** the old ones, and the bootloader is updated to boot the newest one by default. The new kernel only becomes active **after a reboot**.

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Packages | `kernel`, `kernel-core`, `kernel-modules` | `linux-image-generic` (meta) → `linux-image-6.8.0-49-generic` |
| How many kept | **`installonly_limit=3`** in `/etc/dnf/dnf.conf`: the newest 3, oldest removed automatically | Running + newest (+ usually one previous); older ones are removed by **`apt autoremove`** |
| Installed kernels | `rpm -q kernel` · `ls /boot/vmlinuz-*` | `dpkg -l 'linux-image*' \| grep ^ii` · `ls /boot/vmlinuz-*` |
| Running kernel | `uname -r` | `uname -r` |
| Default boot kernel | **`grubby --default-kernel`** | GRUB menu / `/etc/default/grub` (`GRUB_DEFAULT`) |
| Choose default | `sudo grubby --set-default /boot/vmlinuz-<version>` | `GRUB_DEFAULT="Advanced options for Ubuntu>Ubuntu, with Linux 6.8.0-45-generic"` + `sudo update-grub` |
| Remove a specific old kernel | `sudo dnf remove kernel-core-<version>` (never the running one) | `sudo apt purge linux-image-<version>-generic` |
| Live patching (no reboot for many security fixes) | **kpatch** (`kpatch list`) | **Canonical Livepatch** (Ubuntu Pro: `pro enable livepatch`) |

```bash
uname -r                                   # running
rpm -q kernel --last                       # RHEL: installed, newest first
sudo grubby --info=ALL | grep -E '^(index|kernel|title)'
sudo grubby --set-default=/boot/vmlinuz-6.12.0-55.el10.x86_64    # RHCSA-style task (RHEL 10 kernel)
```

> [!example] Day-to-day: "/boot is full" (mostly Ubuntu)
> Old kernels pile up when `autoremove` is never run, until `/boot` (often a small separate partition) is full and upgrades fail mid-way. Fix:
> ```bash
> df -h /boot
> sudo apt autoremove --purge
> # if apt itself is stuck: remove one old kernel manually (NOT `uname -r`!), then
> sudo apt -f install
> ```

> [!tip] A new kernel won't boot?
> Pick the previous kernel in the GRUB menu (press `Esc`/`Shift` on Ubuntu to show it), boot, then make that the default (`grubby --set-default` / `GRUB_DEFAULT`) and investigate. This is exactly why several kernels are kept. More in [[12 - Booting Linux]].

---

## 6. After Updating: Restarting Services and Rebooting

Updating `openssl`, `glibc`, or other libraries replaces the files on disk, but **running processes keep using the old copy in memory** until they restart. Security fixes aren't effective until then.

```bash
# RHEL (dnf-plugins-core / dnf-utils)
sudo dnf needs-restarting -s       # services using outdated files
sudo dnf needs-restarting          # all such processes
sudo dnf needs-restarting -r; echo $?   # exit 1 = REBOOT required (kernel, glibc, systemd, …)

# Ubuntu
cat /var/run/reboot-required 2>/dev/null && cat /var/run/reboot-required.pkgs
sudo needrestart -r l              # list outdated services/containers (l = list only, don't restart)
```
Then restart the affected services (`systemctl restart …`, see [[Starting / Stopping Services]]) or schedule a reboot.

> [!note] Ubuntu's `needrestart` prompt
> On Ubuntu Server, `apt upgrade` may show an interactive **"Daemons using outdated libraries"** dialog, which blocks scripts and Ansible. For automation, configure `/etc/needrestart/needrestart.conf` (`$nrconf{restart} = 'a';` auto, or `'l';` list only), or set `NEEDRESTART_MODE=a`.

---

## 7. Configuration File Conflicts After Upgrades

When **you** modified a config file and the **package** ships a new version of it:

| | RHEL (`rpm`) | Ubuntu (`dpkg`) |
| :--- | :--- | :--- |
| Your file is kept, the new vendor file is saved as… | **`file.rpmnew`** (most configs, `%config(noreplace)`) | **`file.dpkg-dist`** (if you answered "keep") |
| The new file is installed, yours is saved as… | **`file.rpmsave`** (configs marked `%config` without noreplace; also when removing a package with a modified config) | **`file.dpkg-old`** (if you answered "install the maintainer's version") |
| Interaction | None: it decides silently | **Prompts**: `Configuration file '/etc/...' ==> Modified ... (Y/I/N/O/D/Z)` (`D` shows a diff) |
| Non-interactive choice | — | `-o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold` (keep yours) |

```bash
sudo find /etc \( -name '*.rpmnew' -o -name '*.rpmsave' -o -name '*.dpkg-dist' -o -name '*.dpkg-old' -o -name '*.ucf-dist' \) 2>/dev/null
diff -u /etc/ssh/sshd_config /etc/ssh/sshd_config.rpmnew     # see what the vendor changed
sudo rpmconf -a                                              # RHEL (EPEL): interactive merge helper
```
After major upgrades, **review every one of these**: new security defaults often live in them. Better still, keep your changes in **drop-in files** (`/etc/ssh/sshd_config.d/`, `/etc/nginx/conf.d/`) so vendor files stay unmodified and upgrade cleanly (see [[Directory Hierarchy Overview]]).

---

## 8. Locks, Interruptions, and Broken States

### 8.1 "Could not get lock" (Ubuntu) / "Waiting for process … to finish" (RHEL)

```text
E: Could not get lock /var/lib/dpkg/lock-frontend. It is held by process 1234 (unattended-upgr)
```
Only one package operation can run at a time. On Ubuntu, **`unattended-upgrades`** and `apt-daily` timers often run shortly after boot; on RHEL, `dnf-makecache` or `dnf-automatic`.
- **Wait.** Check what's running: `ps aux | grep -E 'apt|dpkg|unattended|dnf'`.
- **Never `kill -9`** an active `dpkg`/`rpm`, and never delete the lock files while it runs. That's how package databases get corrupted.
- In automation: `sudo apt-get -o DPkg::Lock::Timeout=300 install ...` (wait up to 5 minutes for the lock), or `systemd-run --wait` / check `systemctl is-active unattended-upgrades`. On fresh cloud VMs, also wait for **cloud-init** (`cloud-init status --wait`).

### 8.2 Repairing interrupted or broken installs

| Symptom | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Interrupted transaction (SSH dropped, power loss) | `sudo dnf check` (find problems) · `sudo dnf distro-sync` / `dnf reinstall` affected packages | **`sudo dpkg --configure -a`** (finish configuring) |
| Unmet / broken dependencies | `sudo dnf check`, then fix by installing/removing the conflicting packages | **`sudo apt --fix-broken install`** (= `apt -f install`) |
| Package database issues | `sudo rpm --rebuilddb` (rare) · `rpm -Va` (verify files) | `sudo dpkg --audit` |
| Duplicate packages after a failed upgrade | `sudo dnf remove --duplicates` (dnf-utils: `package-cleanup --dupes`) | — |

> [!tip] Run long upgrades inside `tmux`
> An SSH disconnect in the middle of `dnf upgrade` or `apt full-upgrade` can leave half-configured packages. Run maintenance in **`tmux`**/`screen`, so the upgrade continues if your connection drops (see [[Moving Files / Directories]]).

---

## 9. Automatic Updates

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Tool | **`dnf-automatic`** | **`unattended-upgrades`** (installed and **enabled by default** on Ubuntu Server, security updates only) |
| Install / enable | `sudo dnf install dnf-automatic` → edit `/etc/dnf/automatic.conf` (`upgrade_type = security`, `apply_updates = yes`) → `sudo systemctl enable --now dnf-automatic.timer` | `sudo dpkg-reconfigure -plow unattended-upgrades` · config: `/etc/apt/apt.conf.d/50unattended-upgrades` (which origins, `Automatic-Reboot`, blacklist) and `20auto-upgrades` (frequency) |
| Logs | `journalctl -u dnf-automatic` | `/var/log/unattended-upgrades/`, `/var/log/apt/history.log` |
| Dry run | `dnf-automatic --downloadupdates` (with `apply_updates = no`) | `sudo unattended-upgrade --dry-run -d` |

> [!note] Automatic updates in companies
> Policies vary: security updates applied automatically with reboots in a maintenance window, staged rollouts (dev → test → prod with frozen repo snapshots; see [[Package Repositories]] Advanced A2), or central tools (**Red Hat Satellite / Insights**, **Ubuntu Landscape**, **Ansible**, AWS SSM Patch Manager). On a personal or lab server, enabling automatic **security** updates is a good default.

---

## 10. A Safe Patching Workflow

```text
1. Plan        → read advisories (dnf updateinfo / USN), pick a maintenance window, inform users
2. Protect     → VM/cloud snapshot or backup; note versions (rpm -qa / dpkg -l > before.txt)
3. Test        → patch a staging/test server first, then run the app's checks
4. Apply       → in tmux: dnf upgrade / apt update && apt upgrade (read the summary!)
5. Merge       → handle .rpmnew/.dpkg-dist files
6. Restart     → needs-restarting / needrestart → restart services, or reboot
7. Verify      → systemctl --failed, journalctl -b -p err, app health checks (see [[Checking Service Status]])
8. Roll back if needed → previous kernel in GRUB, dnf history undo, or restore the snapshot
9. Record      → what changed, when, by whom (ticket / change log)
```

---

## 11. Full Lifecycle Command Comparison

| Action | RHEL / Alma / Rocky (`dnf`) | Ubuntu (`apt`) |
| :--- | :--- | :--- |
| Refresh metadata | `dnf makecache` (usually automatic) | **`apt update`** |
| Install | `dnf install PKG` | `apt install PKG` |
| Install a local file | `dnf install ./f.rpm` | `apt install ./f.deb` |
| Install a group | `dnf group install "NAME"` | meta-package (`build-essential`) |
| Reinstall | `dnf reinstall PKG` | `apt install --reinstall PKG` |
| Specific version | `dnf install PKG-VER-REL` | `apt install PKG=VERSION` |
| Downgrade | `dnf downgrade PKG` | `apt install PKG=OLDVERSION` |
| Remove (keep configs) | `dnf remove PKG` (modified configs → `.rpmsave`) | `apt remove PKG` |
| Remove + configs | `dnf remove` + delete leftovers | `apt purge PKG` |
| Unused dependencies | `dnf autoremove` | `apt autoremove [--purge]` |
| Check for updates | `dnf check-update` | `apt list --upgradable` |
| Upgrade all | `dnf upgrade` | `apt upgrade` / `apt full-upgrade` |
| Security only | `dnf upgrade --security` | `unattended-upgrade` |
| Lock | `dnf versionlock add PKG` | `apt-mark hold PKG` |
| Unlock | `dnf versionlock delete PKG` | `apt-mark unhold PKG` |
| History | `dnf history` | `/var/log/apt/history.log`, `/var/log/dpkg.log` |
| Undo | `dnf history undo ID` | (manual / snapshot) |
| Repair | `dnf check`, `dnf distro-sync` | `dpkg --configure -a`, `apt -f install` |
| Clean cache | `dnf clean all` | `apt clean` / `apt autoclean` |
| Reboot needed? | `dnf needs-restarting -r` | `/var/run/reboot-required` |
| Automatic updates | `dnf-automatic.timer` | `unattended-upgrades` |
| Release upgrade | Leapp (major) | `do-release-upgrade` |

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `apt update`** before `apt install`/`upgrade` on Ubuntu.
> 2. **Confirming with `-y` without reading** what will be removed.
> 3. **`dpkg -i` / `rpm -i`** and then fighting missing dependencies. Use `apt install ./file.deb` / `dnf install ./file.rpm`.
> 4. **`apt install file.deb` without `./`**: apt searches the repos for a package with that name.
> 5. **Expecting `apt remove` to delete configs** (use `purge`), or expecting `purge` to delete **data**.
> 6. **Confusing `apt full-upgrade` with a release upgrade** (`do-release-upgrade`).
> 7. **Panicking at "kept back"** (often phased updates, so wait), or blindly running `full-upgrade` without reading the removals.
> 8. **Killing a running `dpkg`/`apt`/`dnf`**, or deleting lock files.
> 9. **Not rebooting after kernel/glibc updates** and thinking the fix is active (`uname -r` shows the old kernel).
> 10. **Removing the running kernel**, or filling `/boot` by never running `autoremove`.
> 11. **Ignoring `.rpmnew`/`.dpkg-dist`** files after upgrades.
> 12. **Holding packages forever** and missing security fixes.
> 13. **Upgrading production without a snapshot** or a test run.
> 14. **Running a big upgrade over a flaky SSH session without `tmux`.**

---

## 13. Hands-On Certification Checklist

Snapshot your VMs first.

**Install and remove**
- [ ] Install `tree jq zip` in one command; preview an install with `--assumeno` (RHEL) / `-s` (Ubuntu)
- [ ] `dnf download tree` / `apt download tree`, remove `tree`, then install it from the **local file** with `dnf install ./…` / `apt install ./…`; compare with `rpm -ivh` / `dpkg -i` on a package with dependencies
- [ ] RHEL: `dnf group list`, `dnf group info "Development Tools"`, `dnf group install` it. Ubuntu: `apt install build-essential`
- [ ] Ubuntu: install nginx, modify `/etc/nginx/nginx.conf`, `apt remove nginx`, then `dpkg -l nginx` (`rc` state) and `ls /etc/nginx`; then `apt purge nginx` and check again
- [ ] RHEL: install nginx, modify `/etc/nginx/nginx.conf`, `dnf remove nginx`, and look for `nginx.conf.rpmsave`
- [ ] Run `autoremove` on both and read what it would remove

**Versions, holds, rollbacks**
- [ ] `dnf list --showduplicates nginx` / `apt list -a nginx`; install an older version, then upgrade it
- [ ] Lock it (`dnf versionlock add` / `apt-mark hold`), try `upgrade`, confirm it's skipped, then unlock
- [ ] RHEL: `dnf history`, `dnf history info <ID>` for your installs, then `dnf history undo <ID>` for one of them
- [ ] Ubuntu: read the last entries of `/var/log/apt/history.log`

**Upgrades**
- [ ] RHEL: `dnf check-update; echo $?`, `dnf updateinfo list --security`, then `sudo dnf upgrade --security`
- [ ] Ubuntu: `apt list --upgradable`, then `sudo apt upgrade`; if anything is "kept back", find out why (`apt-cache policy <pkg>`: phased? removal needed?)
- [ ] Run the full upgrade inside `tmux`; detach (`Ctrl+B D`) and reattach (`tmux attach`)

**Kernels**
- [ ] `uname -r` vs. the installed kernels (`rpm -q kernel` / `dpkg -l 'linux-image*'`); check `installonly_limit` in `/etc/dnf/dnf.conf`
- [ ] RHEL: `grubby --default-kernel`, `grubby --info=ALL`, then set the **previous** kernel as default, reboot, verify with `uname -r`, and set it back (RHCSA-style)
- [ ] `df -h /boot` on both

**After updates**
- [ ] RHEL: `dnf needs-restarting -s` and `-r; echo $?`. Ubuntu: `/var/run/reboot-required`, `needrestart -r l`
- [ ] Restart a listed service and check that it disappears from the list
- [ ] Search `/etc` for `.rpmnew`/`.rpmsave`/`.dpkg-dist`/`.dpkg-old` and diff one if found

**Locks and repair**
- [ ] Ubuntu: start `sudo apt upgrade` in one terminal (leave it at the prompt) and try `sudo apt install tree` in another, then read the lock error. Retry with `-o DPkg::Lock::Timeout=30`
- [ ] Run `sudo dpkg --audit` / `sudo dnf check`

**Automatic updates**
- [ ] Ubuntu: check `systemctl status unattended-upgrades`, read `/etc/apt/apt.conf.d/50unattended-upgrades` and `20auto-upgrades`, run `sudo unattended-upgrade --dry-run -d`
- [ ] RHEL: install `dnf-automatic`, set `upgrade_type = security` and `apply_updates = yes`, enable the timer, and check `systemctl list-timers dnf-automatic*`

---

## 14. Self-Check Questions

> [!question]- 1. How do you install a local `.rpm` or `.deb` file so that its dependencies are installed too?
> `sudo dnf install ./file.rpm` / `sudo apt install ./file.deb`. (`rpm -i`/`dpkg -i` don't resolve dependencies.)

> [!question]- 2. What's the difference between `apt remove` and `apt purge`?
> `remove` keeps the package's configuration files; `purge` deletes them too. Neither removes runtime data such as databases.

> [!question]- 3. What does `dnf remove` do with a config file you modified?
> It keeps it, renamed to `file.rpmsave`.

> [!question]- 4. What's the difference between `apt upgrade` and `apt full-upgrade`?
> `apt upgrade` may install new packages but never removes any. `full-upgrade` may also remove packages when dependencies change.

> [!question]- 5. Why might packages be "kept back" on Ubuntu, and what should you do?
> The upgrade would need to remove a package, there's a hold, or (often) the update is phased out gradually. Check `apt-cache policy`; wait for phased updates, or use `full-upgrade` after reading what it removes.

> [!question]- 6. How do you prevent a package from being upgraded on RHEL and on Ubuntu?
> RHEL: `dnf versionlock add PKG` (plugin `python3-dnf-plugin-versionlock`) or `exclude=`. Ubuntu: `apt-mark hold PKG`.

> [!question]- 7. How do you undo the package changes of a specific dnf transaction?
> Find its ID with `dnf history`, then `sudo dnf history undo ID` (the older versions must be available).

> [!question]- 8. Why are several kernels kept, and how do you choose which boots by default on RHEL?
> So you can boot a previous kernel if a new one fails. `grubby --set-default /boot/vmlinuz-VERSION` (check with `grubby --default-kernel`).

> [!question]- 9. You updated OpenSSL. Is the fix active?
> Only for processes started after the update. Find services still using the old library (`dnf needs-restarting -s` / `needrestart -r l`) and restart them, or reboot.

> [!question]- 10. How do you know a reboot is required after updates?
> RHEL: `dnf needs-restarting -r` (exit code 1). Ubuntu: `/var/run/reboot-required` exists.

> [!question]- 11. What are `.rpmnew` and `.dpkg-dist` files?
> The new vendor versions of config files you had modified (your version was kept). Review and merge them.

> [!question]- 12. `apt` says it can't get the dpkg lock. What do you do?
> Find what holds it (often `unattended-upgrades`) and wait. Never kill it or delete the lock. In scripts, use `-o DPkg::Lock::Timeout=…`.

> [!question]- 13. An upgrade was interrupted on Ubuntu. Which commands repair it?
> `sudo dpkg --configure -a`, then `sudo apt --fix-broken install`.

> [!question]- 14. How do you enable automatic security updates on each distro?
> RHEL: `dnf-automatic` with `upgrade_type = security`, `apply_updates = yes`, `systemctl enable --now dnf-automatic.timer`. Ubuntu: `unattended-upgrades` (enabled by default; configure via `dpkg-reconfigure` and `/etc/apt/apt.conf.d/`).

---

## 15. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> Package internals, scripted patching, and immutable approaches.

### A1. What happens during an install

1. Resolve dependencies (the solver: libsolv for dnf; apt's own resolver)
2. Download the packages and verify checksums and signatures
3. Run **scriptlets** (RPM `%pre`/`%post`; DEB `preinst`/`postinst`): create users (`sysusers.d`), enable/start services (presets on RHEL; Ubuntu starts them), reload systemd, update caches
4. Unpack files; handle config files (`noreplace`/conffiles)
5. Record everything in the package database (`/var/lib/rpm` or `/usr/lib/sysimage/rpm`, `/var/lib/dpkg/status`)

Inspect scriptlets: `rpm -q --scripts nginx`; `ls /var/lib/dpkg/info/nginx-common.*`. Scriptlets run **as root**, one more reason to trust only signed repositories.

### A2. Non-interactive patching for automation

```bash
# Ubuntu
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
sudo -E apt-get -o DPkg::Lock::Timeout=300 update
sudo -E apt-get -o DPkg::Lock::Timeout=300 -y \
     -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold dist-upgrade
# RHEL
sudo dnf -y upgrade --refresh
sudo dnf needs-restarting -r || echo "reboot required"
```
In Ansible: `ansible.builtin.dnf: name='*' state=latest` / `ansible.builtin.apt: upgrade=dist update_cache=yes`, `serial:` for rolling batches, and `reboot` with `reboot_timeout`.

### A3. Kernel and boot details

- RHEL uses **BLS** entries (`/boot/loader/entries/*.conf`); `grubby` edits them, and `kernel-install` creates them when kernels are installed.
- `dnf install kernel` with `installonly_limit` removes the **oldest** kernel, but never the running one.
- Ubuntu's `/etc/kernel/postinst.d/` hooks rebuild the initramfs (`update-initramfs`) and the GRUB config (`update-grub`).
- Kernel modules from third parties (NVIDIA, VirtualBox, ZFS on some setups) are rebuilt via **DKMS** (or akmods) for each new kernel. A failed DKMS build is a classic "the new kernel boots without my driver" issue.

### A4. Downgrade and rollback strategies by layer

| Layer | Strategy |
| :--- | :--- |
| One package | `dnf downgrade` / `apt install pkg=ver`, then hold |
| A transaction | `dnf history undo` |
| The kernel | Boot the previous kernel, set it as default |
| The whole OS | VM/cloud snapshot, LVM snapshot (RHEL: `boom` boot manager for LVM snapshot boot entries), Btrfs/ZFS snapshots (`snapper` on SUSE/Fedora) |
| Image-based | **RHEL image mode (bootc)**, Fedora Atomic, Ubuntu Core: updates are whole images, and **rollback** = boot the previous image (`bootc rollback`) |
| Cloud-native | Don't patch: **rebuild** images (Packer) and replace servers (immutable infrastructure) |

### A5. Errata and advisory tooling

- RHEL: errata IDs (`RHSA` security, `RHBA` bug fix, `RHEA` enhancement); `dnf updateinfo list --sec-severity=Critical`; `dnf upgrade --advisory=RHSA-2026:1234`; `dnf upgrade --cve CVE-2026-12345`. Red Hat Insights shows fleet-wide exposure.
- Ubuntu: **USN** (Ubuntu Security Notices); `pro fix CVE-2026-12345` (Ubuntu Pro client) checks and fixes a specific CVE; OVAL data for scanners (OpenSCAP, Trivy, Grype).
- Vulnerability scanners in CI and on hosts (Trivy, Grype, OpenVAS, Wazuh) map installed versions to CVEs, which is often a compliance requirement.

### A6. Cleaning up

```bash
sudo dnf clean all                         # cached packages and metadata
sudo dnf remove --oldinstallonly           # remove old kernels beyond the running one (dnf-plugins-core)
sudo apt autoclean                         # remove cached .debs that can no longer be downloaded
sudo apt clean                             # remove ALL cached .debs (/var/cache/apt/archives)
sudo journalctl --vacuum-time=30d          # (logs; see [[Checking Service Logs]])
```

---

## Quick Cheat Sheet

| Goal | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Install | `sudo dnf install PKG` | `sudo apt update && sudo apt install PKG` |
| Local file | `sudo dnf install ./f.rpm` | `sudo apt install ./f.deb` |
| Group / meta | `sudo dnf group install "Development Tools"` | `sudo apt install build-essential` |
| Dry run | `--assumeno` | `-s` |
| Remove / + configs | `dnf remove` (→ `.rpmsave`) | `apt remove` / `apt purge` |
| Unused deps | `dnf autoremove` | `apt autoremove --purge` |
| Updates available | `dnf check-update` | `apt list --upgradable` |
| Upgrade all | `sudo dnf upgrade` | `sudo apt upgrade` · with removals: `sudo apt full-upgrade` |
| Security only | `sudo dnf upgrade --security` | `sudo unattended-upgrade` |
| One package | `dnf upgrade PKG` | `apt install --only-upgrade PKG` |
| Versions / downgrade | `dnf list --showduplicates PKG` · `dnf downgrade PKG` | `apt list -a PKG` · `apt install PKG=VER` |
| Hold | `dnf versionlock add PKG` | `apt-mark hold PKG` |
| History / undo | `dnf history` · `dnf history undo ID` | `/var/log/apt/history.log` |
| Kernels | `rpm -q kernel` · `grubby --default-kernel` · `grubby --set-default=…` | `dpkg -l 'linux-image*'` · `GRUB_DEFAULT` + `update-grub` |
| Restart/reboot needed | `dnf needs-restarting -s` · `-r` | `needrestart -r l` · `/var/run/reboot-required` |
| Config conflicts | `find /etc -name '*.rpmnew' -o -name '*.rpmsave'` | `find /etc -name '*.dpkg-dist' -o -name '*.dpkg-old'` |
| Repair | `dnf check` · `dnf distro-sync` | `dpkg --configure -a` · `apt -f install` |
| Auto updates | `dnf-automatic.timer` | `unattended-upgrades` |
| Lock timeout (scripts) | — | `-o DPkg::Lock::Timeout=300` |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Package Repositories]], [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]], [[Snap, Flatpak & AppImage|Snap]]
- **Related Spine Notes:** [[12 - Booting Linux]], [[09 - Service Management (systemd)]]
