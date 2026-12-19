---
title: "01 - Navigation Basics"
parent: "[[Linux Roadmap]]"
order: 1
status: core-concept
difficulty: medium
tags: [devops, linux, navigation, fhs, filesystem, cli, bash]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Move around any Linux system from the terminal, create, copy and delete files and directories, and find your way in the filesystem layout without a GUI."
---

# 01 - Navigation Basics

**Parent:** [[Linux Roadmap]] | **Next:** [[02 - Editing Files]]

> [!info] Core Spine Node
> **Navigation Basics** is the starting point of the Linux spine—covering terminal movement, file/directory creation and deletion, and understanding where configuration files, logs, binaries, and runtime state live across the Linux **Filesystem Hierarchy Standard (FHS)**.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Basic Commands]]: Command-line fluency is not about memorizing hundreds of obscure flags—it is about understanding how the shell parses arguments, how paths resolve,
   - [[machine-id vs cloud instance id]]: What uses /etc/machine-id: systemd-journald (/var/log/journal/<machine-id/), DHCP clients (DUID generation), D-Bus, and monitoring agents
   - [[OS Machine ID]]: When auditing or automating Linux cloud servers, it is important to distinguish between the OS-level installation ID and the cloud provider's
   - [[tips]]: take a backup, validate the config before reloading (nginx -t, sshd -t, visudo -c), and keep a second session open when you edit anything that can
   - [[tracking original vs. current user]]: When working on Linux servers and switching accounts via sudo or su, your session tracks two distinct identities:
   - [[useful commands]]: MIME type rather than human description:
   - [[what are magic bytes]]: Magic bytes (also called file signatures) are a short sequence of bytes at the very beginning (and occasionally the end) of a file that identify its
   - [[what is a spool directories]]: A spool (Simultaneous Peripheral Operations On-Line) is a persistent holding queue under /var/spool/ where data waits on disk until a background
1. [[Moving Files / Directories]]: Move and rename files and directories with `mv`
1. [[Creating & Deleting Files / Dirs]]: Create empty files, files with content, and whole directory trees in one command
1. [[Directory Hierarchy Overview]]: Explain what each top-level directory under `/` is for

## 1. Basic Commands & Path Navigation

Linux uses a single unified directory tree rooted at `/` (unlike Windows drive letters `C:\`, `D:\`):

| Command | Meaning & Essential Flags | Practical DevOps Usage |
| :--- | :--- | :--- |
| **`pwd`** | Print Working Directory (`-P` resolves symlinks) | Confirm exact physical directory before running destructive commands |
| **`ls -laht`** | List directory contents (`-l` long, `-a` hidden dotfiles, `-h` human sizes, `-t` sort by time) | Inspect permissions, ownership, hidden `.env` files, and newest logs |
| **`cd`** | Change Directory (`cd ~`, `cd -`, `cd ..`) | `cd -` toggles instantly between your current and previous directory |
| **`tree -L 2`** | Visualize directory structure up to depth 2 | Quickly inspect unfamiliar repositories or `/etc` config layouts |
| **`which` / `type`** | Locate executable binary or shell alias/builtin | `type -a python3` shows whether a command is an alias, builtin, or binary path |

**Practice:**

- [ ] Navigate `/etc`, `/var/log`, and `/proc` using `cd`, `ls -laht`, and `pwd -P`

---

## 2. Creating, Moving & Deleting Files and Directories

```bash
# Create nested directories safely without error if parents already exist (-p)
mkdir -p /opt/apps/orders-api/{config,logs,releases}

# Create empty files or update modification timestamps
touch /opt/apps/orders-api/config/app.env

# Move or rename files/directories
mv /tmp/nginx.conf /etc/nginx/conf.d/api.conf

# Remove files (-f force, -i interactive prompt)
rm -f /tmp/old-build.tar.gz

# Remove empty directories vs. recursive directory trees
rmdir /tmp/empty-dir
rm -rf /tmp/build-cache          # DANGER: Always double-check variable expansion before rm -rf!
```

> [!danger] Guarding Against `rm -rf` Disasters
> Never run `rm -rf $BUILD_DIR/` in scripts without quoting and asserting the variable is non-empty (`rm -rf "${BUILD_DIR:?}/"`). If `$BUILD_DIR` is unset, `rm -rf /` would otherwise execute against root.

**Practice:**

- [ ] Create a nested project skeleton in a single command using `mkdir -p` and brace expansion `{a,b,c}`

---

## 3. Linux Directory Hierarchy Overview (FHS)

Knowing where Linux stores files lets you troubleshoot any distribution (Ubuntu/Debian or RHEL/Rocky/Alma) immediately:

| Directory | Purpose & What Lives Here |
| :--- | :--- |
| **`/`** | Root of the entire filesystem hierarchy |
| **`/bin` & `/usr/bin`** | Essential user binaries (`ls`, `cp`, `curl`, `git`, `python3`) |
| **`/sbin` & `/usr/sbin`** | System administration binaries (`iptables`, `fdisk`, `sshd`, `systemctl`) |
| **`/etc`** | Host-specific system & service configuration files (`/etc/nginx/`, `/etc/ssh/sshd_config`, `/etc/fstab`) |
| **`/var`** | Variable data that grows over time: logs (`/var/log/`), caches (`/var/cache/`), container/lib state (`/var/lib/docker/`) |
| **`/tmp` & `/var/tmp`** | Temporary scratch space (`/tmp` is often RAM-backed `tmpfs` and wiped on reboot) |
| **`/opt`** | Third-party / optional self-contained software packages (`/opt/prometheus/`, `/opt/vault/`) |
| **`/home` & `/root`** | Regular user home directories (`/home/ubuntu`) and the `root` superuser home (`/root`) |
| **`/proc` & `/sys`** | Virtual kernel filesystems exposing live process info (`/proc/<PID>/`) and hardware/kernel parameters (`/proc/sys/`) |
| **`/dev`** | Device nodes representing disks (`/dev/sda`, `/dev/nvme0n1`), terminals (`/dev/pts/0`), and `/dev/null` |
| **`/mnt` & `/media`** | Temporary mount points for disks, NFS shares, and external volumes |

---

> [!example] RHCSA (RHEL 10): "Create, delete, copy, and move files and directories"
> ```bash
> mkdir -p /srv/proj/{src,docs}          # parents + several dirs at once
> touch /srv/proj/src/a.c
> cp -a /srv/proj /srv/proj.bak          # -a keeps modes, owners, times (and SELinux labels)
> mv /srv/proj.bak /root/                 # move (or rename)
> rm -r /root/proj.bak                    # rmdir only removes EMPTY directories
> find /etc -name '*.conf' -size +20k -type f        # locate files by name/size/type
> find / -user harry -type f -exec cp -a {} /root/harry-files/ \; 2>/dev/null   # classic task
> ```
> All of these except the `find -user harry ... -exec cp` line were run on a test system (`find -user` itself was tested with another account).

**Practice:**

- [ ] Inspect `/proc/cpuinfo`, `/proc/meminfo`, and `/etc/os-release` to see live kernel/OS metadata exposed as files

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Next in Spine:** [[02 - Editing Files]]
- **Related Notes:** [[04 - Working with Files]], [[11 - Disks and Filesystems]]
