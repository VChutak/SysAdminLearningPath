---
title: "Directory Hierarchy Overview"
parent: "[[01 - Navigation Basics]]"
status: sub-node
difficulty: easy
tags: [devops, linux, fhs, filesystem, hierarchy, proc, sys, etc, var, run]
category: Linux Roadmap
verified: 2026-12-14
---

# Directory Hierarchy Overview

**Parent:** [[01 - Navigation Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Linux follows the **Filesystem Hierarchy Standard (FHS 3.0)**, extended by systemd conventions. Every top-level directory has a job: configuration goes here, logs go there, programs live somewhere else. Once you know the map, you can find configs, logs, running-service files, kernel settings, and container storage on **any** Linux server in seconds, even one you've never seen before.

> [!abstract] What you will be able to do after this note
> - Explain what each top-level directory under `/` is for
> - Know where to look for **configs, logs, programs, user data, and temporary files**
> - Know where **RHEL and Ubuntu put things differently** (network configs, repos, logs, boot files)
> - Tell real disk directories apart from **virtual** ones (`/proc`, `/sys`, `/dev`, `/run`)
> - Find which package owns a file, and where a package put its files
> - Understand why you put your changes in `/etc`, never in `/usr`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Underpins almost every task: *locate and interpret system log files and journals*, *preserve system journals* (`/var/log/journal`), *configure systems to mount file systems* (`/etc/fstab`, `/mnt`), bootloader files in `/boot`, documentation in `/usr/share/doc` |
> | **CompTIA Linux+ (XK0-006)** | **1.1** Basic Linux concepts. Topics: System Management domain: filesystem hierarchy and file locations |
> | **LPIC-1 (v5.0)** | **104.7** Find system files and place files in the correct location. Topics: FHS, `which`, `whereis`, `locate`, `updatedb`, `type` |
> | **LFCS** | Storage: Manage and configure the virtual file system |

---

## 0. Exploring Safely

Everything in this note is **read-only exploration**. Look, don't change. You can use a normal user for almost all of it; prefix with `sudo` only when you get "Permission denied".

```bash
cd /
ls -l /                 # the top-level directories
man hier                # the classic description of the hierarchy (built into the system!)
man file-hierarchy      # systemd's modern version: more accurate for RHEL and Ubuntu today
```

> [!tip] Exam tip
> `man hier` and `man file-hierarchy` are available **offline** during the RHCSA. If you forget what a directory is for, look it up there.

**Practice:**

Do these on **both** VMs and note the differences in a table in Obsidian.

- [ ] Run `ls -l /` and identify every directory using this note, then compare with `man hier` and `man file-hierarchy`

---

## 1. The Big Picture

> [!model] Mental model: one tree, three kinds of content
> Everything hangs off `/`. Most of the tree is ordinary files on disk, sorted by **who changes them**: packages own `/usr`, you own `/etc`, and running programs own `/var`. A few directories are not on disk at all: `/proc`, `/sys` and `/dev` are windows into the kernel, and `/run` lives in RAM. When you wonder "where would this be?", first ask "who writes it, and does it survive a reboot?"

```layers
title: The tree sorted by who writes it
/ | one tree, other disks are mounted into it
/usr | programs, written by packages ;; /etc | config, written by you ;; /var | logs, data, caches, written by services ;; /home | user files
/proc, /sys, /dev | kernel views, not on disk ;; /run | in RAM, empty after every boot
```

There are **no drive letters** in Linux (no `C:` or `D:`). There is **one tree**, starting at `/`. Additional disks, partitions, USB sticks, and network shares are **mounted** (attached) at directories somewhere in that tree.

```text
/                      ← "root" of the tree (not the same as the root USER or /root)
├── bin  → usr/bin     programs (symlink on modern systems)
├── sbin → usr/sbin    admin programs (symlink)
├── lib  → usr/lib     libraries (symlink)
├── boot               kernel + bootloader
├── dev                devices (disks, terminals, /dev/null)       [virtual]
├── etc                CONFIGURATION for this machine
├── home               users' personal directories
├── root               the root user's home directory
├── media              auto-mounted removable media (USB, DVD)
├── mnt                temporary mounts by the admin
├── opt                self-contained third-party software
├── proc               running processes + kernel info              [virtual]
├── run                runtime state since boot (PIDs, sockets)     [RAM, wiped at boot]
├── srv                data served by this machine (websites, repos)
├── sys                hardware + kernel structure, cgroups         [virtual]
├── tmp                temporary files for everyone
├── usr                installed software (programs, libraries, docs)
└── var                VARIABLE data: logs, databases, caches, spools
```

### The 5 directories you'll use every single day

| You need… | Look in… | Example |
| :--- | :--- | :--- |
| A **configuration** file | `/etc` | `/etc/ssh/sshd_config` |
| A **log** file | `/var/log` (or `journalctl`) | `/var/log/nginx/error.log` |
| A **program** | `/usr/bin`, `/usr/sbin`, `/usr/local/bin` | `/usr/bin/ssh` |
| A **user's files** | `/home/<user>` (root: `/root`) | `/home/deploy/.ssh/` |
| **Service data** (databases, containers, websites) | `/var/lib`, `/var/www`, `/srv` | `/var/lib/mysql/` |

> [!example] Memory trick
> - **`/etc`** = "**E**dit **T**o **C**onfigure": text files you change
> - **`/usr`** = "**U**nix **S**ystem **R**esources": installed by packages; **don't edit**
> - **`/var`** = "**var**iable": grows and changes while the system runs (watch its disk space!)

---

## 2. Core System & Administration Directories

| Path | FHS Role | What you'll find there |
| :--- | :--- | :--- |
| **`/etc`** | Host-specific **configuration** (text files) | `/etc/ssh/sshd_config`, `/etc/fstab`, `/etc/hosts`, `/etc/resolv.conf`, `/etc/passwd`, `/etc/group`, `/etc/sudoers`, `/etc/systemd/system/`, `/etc/sysctl.d/`, `/etc/os-release`. *Never put programs here.* |
| **`/usr`** | Installed software, **read-only** in principle; managed by the package manager | `/usr/bin` (most commands), `/usr/sbin` (admin commands and daemons), `/usr/lib` (libraries, vendor systemd units in `/usr/lib/systemd/system/`), `/usr/share/man` (man pages), `/usr/share/doc` (package docs) |
| **`/usr/local`** | Software **you** installed outside the package manager | `/usr/local/bin/kubectl`, `/usr/local/bin/terraform`, `helm`, scripts you wrote. Package upgrades never touch it |
| **`/bin`, `/sbin`, `/lib`, `/lib64`** | Historically "essential" programs and libraries | On current RHEL and Ubuntu, these are **symlinks** into `/usr` (**UsrMerge**) |
| **`/boot`** | Kernel and bootloader | Kernel (`vmlinuz-<version>`), initial RAM disk, GRUB2 config, and on UEFI systems the EFI partition at `/boot/efi`. See the distro table in section 6 |
| **`/home`** | Regular users' home directories | `/home/alice`: personal files, dotfiles (`.bashrc`, `.ssh/`) |
| **`/root`** | The **root user's** home | Deliberately *not* under `/home`, so root can still log in if `/home` is a separate disk that fails to mount |

> [!note] What's in a home directory, and where it comes from
> New users get a copy of **`/etc/skel/`** (default `.bashrc`, `.bash_profile`, etc.) when they're created. Want every new user to get a file? Put it in `/etc/skel`. User management is covered in later notes.

> [!warning] Why you never edit files in `/usr`
> Files under `/usr` belong to **packages**. The next `dnf upgrade` or `apt upgrade` will silently overwrite your changes. The rule:
> - **Vendor defaults** live in `/usr/lib/...`
> - **Your overrides** go in `/etc/...` (and win)
>
> Example: systemd unit files ship in `/usr/lib/systemd/system/nginx.service`; you customize with `sudo systemctl edit nginx`, which creates `/etc/systemd/system/nginx.service.d/override.conf`. See [[09 - Service Management (systemd)]].

---

## 3. Variable Data, Runtime State & Temporary Files

| Path | FHS Role | What you'll find there |
| :--- | :--- | :--- |
| **`/var`** | Data that **changes** and **survives reboots** | See the breakdown just below. **The #1 directory to fill up a disk** |
| **`/run`** | **RAM-backed (tmpfs)** runtime state, **wiped at every boot** | PID files (`/run/nginx.pid`), sockets (`/run/docker.sock`, `/run/containerd/containerd.sock`, `/run/podman/podman.sock`), systemd state, `/run/user/<UID>` (per-login-user runtime dir). Replaces the legacy `/var/run` (now a symlink to `/run`) |
| **`/tmp`** | Scratch space for everyone (sticky bit: you can only delete your own files) | May be RAM (tmpfs) or disk, depending on distro and version: check with `findmnt /tmp`. Cleaned by `systemd-tmpfiles` |
| **`/var/tmp`** | Temporary files that should **survive a reboot** | Disk-backed; cleaned less often than `/tmp` |
| **`/opt`** | Self-contained add-on software | Vendor bundles and tarballs: `/opt/prometheus/`, `/opt/cni/bin/`, monitoring/security agents, Google Chrome, `/opt/aws/` |
| **`/srv`** | Data **served** by this system | Web roots, Git repos, FTP or app data: `/srv/orders-api/`, `/srv/git/`. Use is a local convention; many places still use `/var/www` |
| **`/mnt`** | Temporary mounts by the admin | `sudo mount /dev/sdb1 /mnt`; NFS shares, rescue mounts |
| **`/media`** | Removable media, auto-mounted on desktops | `/media/<user>/USB-STICK`. On servers, mostly empty |

### Inside `/var`

| Path | Contains |
| :--- | :--- |
| `/var/log/` | Log files: system, auth, services (`/var/log/nginx/`, `/var/log/httpd/`) |
| `/var/log/journal/` | **Persistent** systemd journal (if this directory exists) |
| `/var/lib/` | **State/data of services**: `/var/lib/mysql/`, `/var/lib/pgsql/` (RHEL) or `/var/lib/postgresql/` (Ubuntu), `/var/lib/docker/`, `/var/lib/containers/` (Podman), package databases (`/var/lib/rpm`, `/var/lib/dpkg`) |
| `/var/cache/` | Re-creatable caches: `/var/cache/dnf/`, `/var/cache/apt/` |
| `/var/spool/` | Queues waiting to be processed: cron jobs, mail, print jobs |
| `/var/www/` | Default web root (`/var/www/html` on both RHEL and Ubuntu) |
| `/var/tmp/` | Reboot-surviving temp files |

> [!danger] Day-to-day: `/var` fills up
> Runaway logs, Docker images, database growth, or a package cache can fill `/var`, which breaks logging, package installs, databases, and sometimes logins. That's why enterprise servers often give `/var` (or `/var/log`, `/var/lib/docker`) **its own partition or LVM volume**. Quick triage:
> ```bash
> df -h /var
> sudo du -xh --max-depth=1 /var | sort -h      # which subdirectory is big?
> sudo journalctl --disk-usage                  # how much the journal uses
> ```

> [!note] Anything in `/run` is gone after a reboot
> Don't put anything there by hand that you expect to keep. Services recreate their `/run` directories at start (systemd `RuntimeDirectory=`, or `tmpfiles.d`). See [[Creating & Deleting Files / Dirs]].

**Practice:**

- [ ] Find the main system log and the auth log on each distro (section 6), and view the last lines with `sudo tail /var/log/...`
- [ ] Run `sudo du -xh --max-depth=1 /var | sort -h` and `sudo journalctl --disk-usage`. What uses the most space?

---

## 4. Virtual Filesystems: Directories That Aren't on Disk

These look like normal directories, but the **kernel generates their contents live**. They use (almost) no disk space, and the "files" show the system's **current state** when you read them.

| Path | Type | Purpose & safe things to try |
| :--- | :--- | :--- |
| **`/proc`** | `proc` (kernel interface) | One directory per **running process** (`/proc/<PID>/`), plus system info: `cat /proc/cpuinfo`, `cat /proc/meminfo`, `cat /proc/loadavg`, `cat /proc/version`. Kernel settings in `/proc/sys/` (e.g. `/proc/sys/net/ipv4/ip_forward`) |
| **`/sys`** | `sysfs` | Hardware and drivers as a tree: `ls /sys/class/net/` (network interfaces), `ls /sys/block/` (disks). **cgroups v2** resource controls in `/sys/fs/cgroup/` (how systemd and containers limit CPU/memory) |
| **`/dev`** | `devtmpfs` (managed by `udev`) | **Device files**: disks (`/dev/sda`, `/dev/vda`, `/dev/nvme0n1`), partitions (`/dev/sda1`, `/dev/nvme0n1p1`), LVM volumes (`/dev/mapper/*`), `/dev/null` (discards anything written to it), `/dev/zero`, `/dev/urandom`, terminals (`/dev/pts/*`) |

```bash
cat /proc/loadavg            # system load right now
cat /proc/sys/net/ipv4/ip_forward   # 0 or 1: is this host routing packets?
ls /sys/class/net/           # network interface names (e.g. lo, ens3, eth0)
lsblk                        # friendly view of the disks found in /dev
ls -l /dev/disk/by-uuid/     # stable disk IDs (used in /etc/fstab)
echo "test" > /dev/null      # "black hole": output disappears
```

> [!warning] Change kernel settings the supported way
> You *can* write to `/proc/sys/...` (`echo 1 > /proc/sys/net/ipv4/ip_forward`), but it's **lost at reboot**. The proper way:
> - Live: `sudo sysctl -w net.ipv4.ip_forward=1`
> - Persistent: a file in **`/etc/sysctl.d/`** (e.g. `/etc/sysctl.d/90-forwarding.conf` containing `net.ipv4.ip_forward = 1`), then `sudo sysctl --system`
>
> This "runtime vs. persistent" split is a recurring RHCSA theme.

> [!note] Disk device names you'll see
> | Name | Typical where |
> | :--- | :--- |
> | `/dev/sda`, `/dev/sdb` | SATA/SCSI/USB disks; many VMware and Hyper-V VMs |
> | `/dev/vda`, `/dev/vdb` | KVM/QEMU VMs (virtio): **very common in RHCSA lab VMs** |
> | `/dev/nvme0n1`, `/dev/nvme0n1p1` | NVMe SSDs and many cloud instances (AWS Nitro) |
> | `/dev/xvda` | Older Xen-based cloud instances |
> | `/dev/mapper/rhel-root`, `/dev/mapper/ubuntu--vg-ubuntu--lv` | **LVM** logical volumes (default install layout on both RHEL and Ubuntu Server) |
>
> Names like `sda` can change between boots, which is why `/etc/fstab` uses **UUIDs**. See [[11 - Disks and Filesystems]].

**Practice:**

- [ ] Use `lsblk` and `ls -l /dev/disk/by-uuid/`, then compare with `cat /etc/fstab`
- [ ] Run `ls /etc/*.d/` and count how many **drop-in directories** exist
- [ ] Run `systemctl cat sshd` (RHEL) / `systemctl cat ssh` (Ubuntu) to see which file a unit comes from
- [ ] Read `/proc/cpuinfo`, `/proc/meminfo`, `/proc/loadavg`, and `/proc/version`
- [ ] Inspect your own shell: `echo $$` (your shell's PID), `ls -l /proc/$$/fd`, and `tr '\0' '\n' < /proc/$$/environ`
- [ ] Run `sysctl net.ipv4.ip_forward` and `cat /proc/sys/net/ipv4/ip_forward`. Same value, two interfaces
- [ ] Run `ls /sys/class/net/` to find your network interface names

---

## 5. The FHS Logic: Static vs. Variable, Shareable vs. Local

The FHS sorts directories along two questions. You don't need to memorize it, but it explains *why* things are where they are.

| | **Shareable** (could be on a network share for many machines) | **Unshareable** (specific to this machine) |
| :--- | :--- | :--- |
| **Static** (changes only when an admin/package changes it) | `/usr`, `/opt` | `/etc`, `/boot` |
| **Variable** (changes while running) | `/var/mail`, `/var/spool/news` | `/var/run` → `/run`, `/var/lock`, `/var/log` |

Practical consequence: in theory, `/usr` can be **read-only**. Modern **image-based** systems (RHEL *image mode* / bootc, Fedora Silverblue, Ubuntu Core) do exactly that: `/usr` is an immutable image, and only `/etc` and `/var` are writable. You'll see this more and more in container- and edge-focused environments.

---

## 6. RHEL vs. Ubuntu: Where Things Live (Big Day-to-Day Differences)

The **top-level layout is the same** on both. The differences are in **what's inside `/etc` and `/var`**:

| What | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Main system log (text) | `/var/log/messages` | `/var/log/syslog` |
| Authentication / sudo / SSH log | `/var/log/secure` | `/var/log/auth.log` |
| Persistent journal | `/var/log/journal/` (not always present: if missing, the journal is in `/run/log/journal`, **lost at reboot**; making it persistent is an **RHCSA task**) | `/var/log/journal/` (persistent by default) |
| Package manager repos | `/etc/yum.repos.d/*.repo` | `/etc/apt/sources.list.d/` (newer releases: `ubuntu.sources` in deb822 format; older: `/etc/apt/sources.list`) |
| Package cache | `/var/cache/dnf/` | `/var/cache/apt/archives/` |
| Package database | `/var/lib/rpm/` | `/var/lib/dpkg/` |
| Network configuration | **NetworkManager** keyfiles: `/etc/NetworkManager/system-connections/*.nmconnection` (managed with `nmcli`/`nmtui`). Legacy `/etc/sysconfig/network-scripts/ifcfg-*` was deprecated in RHEL 9 and dropped in RHEL 10 | **Netplan**: `/etc/netplan/*.yaml` → applied with `netplan apply` (renders to systemd-networkd or NetworkManager) |
| Service default options | `/etc/sysconfig/<service>` | `/etc/default/<service>` |
| Apache | `/etc/httpd/`, logs `/var/log/httpd/` | `/etc/apache2/`, logs `/var/log/apache2/` |
| Nginx sites | `/etc/nginx/conf.d/*.conf` | `/etc/nginx/sites-available/` + `sites-enabled/` (symlinks) |
| Vendor systemd units | `/usr/lib/systemd/system/` | `/usr/lib/systemd/system/` (older releases: `/lib/systemd/system/`, the same place thanks to UsrMerge) |
| Kernel + initramfs | `/boot/vmlinuz-*`, `/boot/initramfs-*.img` | `/boot/vmlinuz-*`, `/boot/initrd.img-*` |
| GRUB config | `/boot/grub2/grub.cfg` (generated); boot entries in `/boot/loader/entries/` (BLS), managed with **`grubby`**; defaults in `/etc/default/grub` | `/boot/grub/grub.cfg` (generated); defaults in `/etc/default/grub` → `sudo update-grub` |
| SELinux / AppArmor config | `/etc/selinux/config` | `/etc/apparmor.d/` |
| Firewall config | `/etc/firewalld/` (`firewall-cmd`) | `/etc/ufw/` (`ufw`) |
| Default filesystem for `/` | **XFS** | **ext4** (has a `/lost+found` directory; XFS doesn't) |
| Container storage | Podman: `/var/lib/containers/` (root), `~/.local/share/containers/` (rootless) | Docker: `/var/lib/docker/` (if Docker is installed) |
| Snap packages | Not used | `/snap/`, `/var/snap/`, and `loop` devices with `squashfs` in `df`/`lsblk` output |

> [!warning] Never edit `grub.cfg` directly
> It's **generated**. On RHEL, change kernel arguments with `grubby` (e.g. `sudo grubby --update-kernel=ALL --args="..."`) or edit `/etc/default/grub` and regenerate. On Ubuntu, edit `/etc/default/grub`, then `sudo update-grub`.

> [!note] "Why are there 10 `loop` devices on my Ubuntu server?"
> Each **snap** package is a compressed image mounted as a loop device. That's normal. Filter them out with `df -h -x squashfs` or `lsblk -e7`.

**Practice:**

- [ ] Check whether `/var/log/journal/` exists on your RHEL VM. If not, note that the journal is not persistent there
- [ ] Look at the network config on each: `ls /etc/NetworkManager/system-connections/` (RHEL) and `ls /etc/netplan/` (Ubuntu)
- [ ] Look at the repo config: `ls /etc/yum.repos.d/` (RHEL) vs. `ls /etc/apt/sources.list.d/` (Ubuntu)

---

## 7. Finding Your Way: Tools for "Where Is…?"

| Question | Command |
| :--- | :--- |
| Where is the program `ssh`? | `type -a ssh` or `command -v ssh` (see [[Basic Commands]]) |
| Where are its binary, man page, and source? | `whereis ssh` |
| Which package owns this file? | RHEL: `rpm -qf /etc/ssh/sshd_config` · Ubuntu: `dpkg -S /etc/ssh/sshd_config` |
| Which files did a package install? | RHEL: `rpm -ql openssh-server` · Ubuntu: `dpkg -L openssh-server` |
| Which **config** files does a package have? | RHEL: `rpm -qc openssh-server` · Ubuntu: `dpkg-query -W -f='${Conffiles}\n' openssh-server` |
| Which package *would* provide a file I don't have yet? | RHEL: `dnf provides '*/semanage'` · Ubuntu: `apt-file search semanage` (install `apt-file` first) |
| Find a file by name, fast (uses a database) | `locate sshd_config` (package `plocate` or `mlocate`; refresh with `sudo updatedb`) |
| Find a file by name/size/age, live | `sudo find /etc -name '*.conf' -mmin -60` (covered in [[04 - Working with Files]]) |
| What filesystem is this path on? | `findmnt -T /var/log` · `df -hT /var/log` |
| Show all mounts as a tree | `findmnt` |

> [!tip] RHCSA tip
> "Which package do I need for command X?" comes up constantly: **`dnf provides`** answers it offline from the configured repos. Also, `rpm -qd <package>` lists a package's documentation files.

---

> [!lab] Lab `dir-hierarchy-where`: Where does it live?
> Write `/root/answers/where.txt` with four `key=value` lines, finding each answer on the machine rather than from memory: `nginx_config=` the directory with nginx's configuration, `nginx_logs=` where nginx writes its logs, `ls_package=` the package that installed `/usr/bin/ls`, `cpu_model_file=` the file the kernel uses to describe the CPUs.
>
> ```bash
> lab shell
> lab check dir-hierarchy-where
> ```
>
> - [ ] Lab `dir-hierarchy-where` passed

**Practice:**

- [ ] Run `df -hT` and `findmnt` to see which directories are real disks, which are `tmpfs` (RAM), and which are virtual (`proc`, `sysfs`, `cgroup2`)
- [ ] Run `rpm -qf /etc/ssh/sshd_config` (RHEL) and `dpkg -S /etc/ssh/sshd_config` (Ubuntu)
- [ ] Run `rpm -ql openssh-server | head` / `dpkg -L openssh-server | head`. Which top-level directories does the package use?
- [ ] On RHEL, run `dnf provides '*/tree'`
- [ ] Run `whereis ls` and `type -a ls` and compare the output

## 8. Legacy vs. Modern Standards You Will Encounter at Work

| Legacy Path / Pattern | Modern Standard | What You Will Run Into at Work |
| :--- | :--- | :--- |
| **`/var/run` & `/var/lock`** | **`/run` & `/run/lock`** | Old init scripts and third-party configs still reference `/var/run/docker.sock` or `/var/run/mysqld/mysqld.sock`. They keep working because `/var/run` is a symlink to `/run` |
| **Editing `/usr/lib/systemd/system/*`** | **`/etc/systemd/system/*`** and drop-ins | Vendor packages install units into `/usr/lib/systemd/system/`. Put custom units or `.d/override.conf` drop-ins in `/etc/systemd/system/` (or use `systemctl edit`) so package upgrades never overwrite your changes |
| **Editing one big config file** (`/etc/sysctl.conf`, `/etc/sudoers`, `sources.list`) | **Drop-in directories** (`/etc/sysctl.d/`, `/etc/sudoers.d/`, `/etc/apt/sources.list.d/`, `/etc/ssh/sshd_config.d/`, `/etc/security/limits.d/`) | Put your change in its own small file. Upgrades don't conflict with it, config management tools can own a single file, and removal is just deleting that file |
| **Dotfiles in `$HOME`** (`~/.aws`, `~/.kube`, `~/.vimrc`) | **XDG Base Directories**: `~/.config/` (config), `~/.local/share/` (data), `~/.cache/` (cache), `~/.local/bin/` (personal scripts) | Modern CLIs (`gh`, `helm`, `k9s`, `starship`, Podman) use `~/.config/<app>/`. Older tools still write their own dotfiles, so you'll see both |
| **Split `/bin` vs `/usr/bin`** | **UsrMerge** (`/bin → usr/bin`, `/sbin → usr/sbin`, `/lib → usr/lib`) | Merged on RHEL 7 and later and on all current Ubuntu LTS releases. Split layouts survive on very old systems (RHEL 6, older Debian/Ubuntu installs). Because of the merge, `type -a ls` may list both `/usr/bin/ls` and `/bin/ls`: same file |
| **`ifcfg-*` files in `/etc/sysconfig/network-scripts/`** | **NetworkManager keyfiles** (RHEL) / **Netplan YAML** (Ubuntu) | You'll still find `ifcfg` files on RHEL 7/8 servers and in older docs and Ansible roles |
| **`/etc/sysconfig/iptables`** | **firewalld** (RHEL) / **ufw**, **nftables** (`/etc/nftables.conf`) | Legacy rule files still exist on older hosts |
| **`/mnt` vs. `/media`** | **`/mnt`** (or dedicated paths like `/data`, `/backup`) for admin mounts, **`/media`** for desktop removable media | On servers, block volumes and NFS shares are mounted under `/mnt/<name>` or a purpose-named top-level directory |
| **Writable everything** | **Image-based / immutable OS** (read-only `/usr`) | Edge devices, container hosts, and RHEL image mode treat `/usr` as read-only; you configure via `/etc` and keep data in `/var` |

**Practice:**

- [ ] Run `ls -ld /bin /sbin /lib /lib64 /var/run /var/lock` to see UsrMerge and the `/run` symlinks firsthand
- [ ] Compare `ls /usr/lib/systemd/system/ | wc -l` (vendor) with `ls /etc/systemd/system/` (admin overrides and enablement symlinks)

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Confusing `/` (root directory), `/root` (root's home), and "root" (the admin user).**
> 2. **Editing vendor files in `/usr/lib/...`**: your change is lost on the next upgrade. Override in `/etc`.
> 3. **Editing generated files** like `/boot/grub2/grub.cfg` or files that say "DO NOT EDIT" at the top (e.g. `/etc/resolv.conf` when managed by systemd-resolved or NetworkManager).
> 4. **Storing important data in `/tmp` or `/run`**: it disappears.
> 5. **Installing your own tools into `/usr/bin`**: package managers own it. Use `/usr/local/bin` or `/opt`.
> 6. **Trying to `rm` or `vi` files in `/proc` or `/sys` as if they were normal files.** Use `sysctl` and proper tools.
> 7. **Forgetting that `/var` can fill up** and break things.
> 8. **Assuming paths are identical on RHEL and Ubuntu** (logs, Apache, network config). Check section 6.

---

## 10. Self-Check Questions

> [!question]- 1. Where do configuration files live? Logs? Installed programs?
> Configs: `/etc`. Logs: `/var/log` (plus the journal via `journalctl`). Programs: `/usr/bin` and `/usr/sbin` (your own: `/usr/local/bin` or `/opt`).

> [!question]- 2. What's the difference between `/`, `/root`, and the root user?
> `/` is the top of the filesystem tree. `/root` is the root user's home directory. "root" is the administrator account.

> [!question]- 3. Why shouldn't you edit `/usr/lib/systemd/system/nginx.service`?
> It belongs to the package and gets overwritten on upgrade. Put overrides in `/etc/systemd/system/` (e.g. with `systemctl edit nginx`).

> [!question]- 4. What happens to files in `/run` after a reboot?
> They're gone. `/run` is a RAM-backed tmpfs, recreated empty at every boot.

> [!question]- 5. What's the difference between `/tmp` and `/var/tmp`?
> Both are for temporary files. `/var/tmp` is meant to survive reboots and is cleaned less often; `/tmp` may be RAM-backed and cleaned at boot or after a shorter age.

> [!question]- 6. Do `/proc` and `/sys` use disk space?
> No. They're virtual filesystems generated live by the kernel.

> [!question]- 7. You set `/proc/sys/net/ipv4/ip_forward` to 1 and it reset after reboot. How do you make it permanent?
> Put `net.ipv4.ip_forward = 1` in a file in `/etc/sysctl.d/` and run `sudo sysctl --system`.

> [!question]- 8. Where are the main system log and auth log on RHEL vs. Ubuntu?
> RHEL: `/var/log/messages` and `/var/log/secure`. Ubuntu: `/var/log/syslog` and `/var/log/auth.log`.

> [!question]- 9. How do you find which package installed `/etc/ssh/sshd_config`?
> RHEL: `rpm -qf /etc/ssh/sshd_config`. Ubuntu: `dpkg -S /etc/ssh/sshd_config`.

> [!question]- 10. Where would you install a tool like `kubectl` you downloaded yourself?
> `/usr/local/bin` (or `/opt/<tool>` for a bundle). Package managers don't touch these.

> [!question]- 11. Why is `/root` not inside `/home`?
> So the admin can still log in and fix things even if `/home` is on a separate disk that fails to mount.

> [!question]- 12. What is a "drop-in directory", and why is it preferred?
> A `*.d/` directory (e.g. `/etc/sysctl.d/`, `/etc/sudoers.d/`) where each small file adds config. It avoids editing one big file, survives upgrades, and is easy to automate and remove.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> These details explain how the hierarchy interacts with the boot process, systemd, security, and containers.

### A1. UsrMerge and early boot

Historically, `/bin`, `/sbin`, and `/lib` held the minimum needed to boot and mount `/usr` (which might be on another disk or NFS). Today the **initramfs** (the small RAM-based system in `/boot` that runs before your real root filesystem) mounts `/usr` early, so the split is pointless. systemd-based distros therefore require `/usr` to be available at boot, and merge everything into it. Consequences you'll see:
- `/bin/sh` and `/usr/bin/sh` are the same file
- Package file lists may show either path
- Very old scripts that hard-code `/sbin/ifconfig` still work via the symlink, as long as the tool is installed

### A2. systemd configuration precedence

For units and most systemd configs, files are searched in this order (first wins, or drop-ins are merged):

| Priority | Directory | Who writes it |
| :--- | :--- | :--- |
| Highest | `/etc/systemd/system/` | You, the admin (and `systemctl enable` symlinks) |
| | `/run/systemd/system/` | Runtime-generated, gone at reboot |
| Lowest | `/usr/lib/systemd/system/` | Packages (vendor) |

The same **`/etc` > `/run` > `/usr/lib`** pattern applies to `tmpfiles.d`, `sysctl.d`, `modules-load.d`, `udev/rules.d`, `journald.conf.d`, and others. A file in `/etc` with the **same name** as one in `/usr/lib` **replaces** it entirely. A symlink to `/dev/null` with that name **disables** it ("masking"). `systemd-delta` shows every override on the system.

### A3. `/proc/<PID>/` in depth

| Entry | Shows |
| :--- | :--- |
| `cmdline` | The exact command line (NUL-separated: `tr '\0' ' ' < /proc/PID/cmdline`) |
| `environ` | Environment variables at process start (root or owner only; can contain secrets!) |
| `cwd` | Symlink to the process's current directory |
| `exe` | Symlink to the binary (shows `(deleted)` if it was upgraded while running: a hint you need a restart after patching) |
| `fd/` | Every open file, socket, and pipe, as symlinks (see deleted-but-open files in [[Creating & Deleting Files / Dirs]]) |
| `limits` | Effective resource limits (open files, processes): first stop when an app hits "Too many open files" |
| `status` | State, memory usage, UID/GID, capabilities, thread count |
| `cgroup` | Which cgroup (and therefore which systemd unit or container) the process belongs to |
| `mountinfo` | The mounts as seen by this process (differs inside containers: mount namespaces) |

Tools like `ps`, `top`, `lsof`, and `free` are mostly friendly readers of `/proc`.

### A4. cgroups v2 at `/sys/fs/cgroup`

Current RHEL (9+) and Ubuntu (22.04+) use **cgroups v2** (a single unified hierarchy). systemd places every service in its own cgroup, e.g. `/sys/fs/cgroup/system.slice/nginx.service/`, with files like `memory.current`, `memory.max`, and `cpu.stat`. Containers (Podman, Docker, Kubernetes) use the same mechanism for CPU and memory limits. Inspect with `systemd-cgls` and `systemd-cgtop` rather than raw files. Older RHEL 7/8 and Ubuntu 20.04 hosts use **cgroups v1** (separate `/sys/fs/cgroup/memory/`, `/sys/fs/cgroup/cpu/` trees), and you'll see that layout in older docs and Kubernetes troubleshooting guides.

### A5. SELinux labels follow the hierarchy (RHEL)

SELinux assigns default labels **by path**, which is why files must live in the expected directories:

```bash
ls -Zd /etc /var/www/html /home/* /tmp /var/log
# etc_t, httpd_sys_content_t, user_home_dir_t, tmp_t, var_log_t
sudo semanage fcontext -l | grep '/var/www'   # the path → label rules
```
If you serve a website from a **non-standard** path (e.g. `/srv/web`), you must add a rule with `semanage fcontext` and run `restorecon`. Otherwise access is denied. This is a classic RHCSA task, and it's why the FHS layout matters on RHEL even more than elsewhere.

### A6. Mount points, separate partitions, and hardening

Security baselines (CIS Benchmarks, DISA STIG, which RHEL ships profiles for via OpenSCAP) recommend putting `/tmp`, `/var`, `/var/log`, `/var/log/audit`, `/var/tmp`, and `/home` on **separate filesystems** with restrictive mount options:
- `nodev` (no device files), `nosuid` (ignore setuid bits), `noexec` (no executing programs) on `/tmp`, `/var/tmp`, `/dev/shm`
- This limits what an attacker can do with a writable directory, and stops a full `/var/log` from filling `/`

You'll see these in `/etc/fstab` and `findmnt -o TARGET,OPTIONS` output on hardened enterprise servers. Note: `noexec` on `/tmp` occasionally breaks installers that run scripts from `/tmp` (a common day-to-day surprise; set `TMPDIR` to another directory as a workaround).

### A7. Containers see a different `/`

Inside a container, `/` is the container image's root filesystem (an overlay of image layers), with its own `/proc` view, `/dev` (minimal), and often a read-only `/usr`. Paths like `/var/lib/docker/overlay2/...` or `/var/lib/containers/storage/overlay/...` on the **host** are where those layers physically live. Never edit them directly. Bind-mounted host paths (e.g. `-v /srv/data:/data`) and named volumes are how containers persist data. See [[16 - Containerization]].

### A8. XDG variables and per-user systemd

- `$XDG_CONFIG_HOME` (default `~/.config`), `$XDG_DATA_HOME` (`~/.local/share`), `$XDG_CACHE_HOME` (`~/.cache`), and `$XDG_RUNTIME_DIR` (`/run/user/<UID>`, created at login and removed at logout)
- **User services**: `systemctl --user` units live in `~/.config/systemd/user/`. Rootless Podman uses this together with `loginctl enable-linger <user>` so a user's containers keep running after logout (RHEL 9 RHCSA container objectives; RHEL 10 user timers rely on it too)

---

## Quick Cheat Sheet

| Directory | One-line purpose |
| :--- | :--- |
| `/etc` | Configuration (edit here) |
| `/usr` | Installed software (don't edit) |
| `/usr/local`, `/opt` | Software you installed yourself |
| `/var/log` | Logs |
| `/var/lib` | Service data (databases, containers) |
| `/var/cache` | Re-creatable caches |
| `/run` | Runtime state, RAM, wiped at boot |
| `/tmp`, `/var/tmp` | Temp files (short-lived / reboot-surviving) |
| `/home`, `/root` | Users' homes / root's home |
| `/boot` | Kernel, initramfs, GRUB |
| `/dev` | Devices |
| `/proc`, `/sys` | Live kernel and process info (virtual) |
| `/mnt`, `/media` | Admin mounts / removable media |
| `/srv` | Data served by this host |
| `/bin`, `/sbin`, `/lib` | Symlinks into `/usr` |

| Task | Command |
| :--- | :--- |
| Describe the layout | `man hier`, `man file-hierarchy` |
| What's mounted where | `findmnt`, `df -hT`, `lsblk` |
| Which package owns a file | `rpm -qf FILE` / `dpkg -S FILE` |
| A package's files | `rpm -ql PKG` / `dpkg -L PKG` |
| Which package provides X | `dnf provides '*/X'` / `apt-file search X` |
| Where is a command | `type -a CMD`, `whereis CMD` |
| What fills `/var` | `sudo du -xh --max-depth=1 /var \| sort -h` |
| Kernel setting (persistent) | file in `/etc/sysctl.d/` + `sudo sysctl --system` |

---

## Connections
- **Parent:** [[01 - Navigation Basics]]
- **Sibling Sub-Nodes:** [[Basic Commands]], [[Moving Files / Directories]], [[Creating & Deleting Files / Dirs]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[10 - Package Management]], [[11 - Disks and Filesystems]], [[16 - Containerization]]
