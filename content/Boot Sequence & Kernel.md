---
title: "Boot Sequence & Kernel"
parent: "[[12 - Booting Linux]]"
status: sub-node
difficulty: hard
aliases:
  - "Boot Sequence  Kernel"
tags: [devops, linux, rhcsa, linux-plus, boot-sequence, kernel, initramfs, dracut, sysctl, modprobe, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Boot Sequence & Kernel (`UEFI/BIOS` → `GRUB2` → `vmlinuz` + `initramfs` → `systemd` & `sysctl`)

**Parent:** [[12 - Booting Linux]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> Every server that fails to come back after a reboot fails inside one of a handful of **boot stages**. If you can name the stage, you know which tools to reach for: firmware settings, the bootloader ([[GRUB]]), the kernel and its **`initramfs`**, or `systemd` ([[systemd Targets]]). This note walks the whole path in order, then covers the three things you will touch most often on real systems: **reading boot logs**, **rebuilding the initramfs** (`dracut` on RHEL, `update-initramfs` on Ubuntu), and **tuning the running kernel** with **kernel modules** (`modprobe`) and **`sysctl`**. Everything is written for a novice; the deeper material is in the Advanced section.

> [!abstract] What you will be able to do after this note
> - Describe the boot path (firmware → bootloader → kernel → initramfs → systemd → target) and say **what breaks at each stage**
> - Tell **UEFI from legacy BIOS** and check whether **Secure Boot** is on
> - Read the **kernel version, kernel command line, installed kernels**, and boot logs (`dmesg`, `journalctl -k -b`)
> - **Profile boot time** with `systemd-analyze` and find what slows it down
> - **Rebuild the initramfs** with `dracut` / `update-initramfs` and inspect its contents
> - **Load, unload, persist and block kernel modules** correctly (`modprobe`, `modules-load.d`, `modprobe.d`)
> - **Read, change and persist kernel parameters** with `sysctl` and `/etc/sysctl.d/`
> - Recognize and recover from the common "dropped to an emergency shell" failures

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Boot, reboot and shut down normally; boot into different targets; **interrupt the boot process** to gain access; modify the bootloader; locate and read logs and journals. Kernel modules and `sysctl` come up in real tasks even where not listed as separate objectives |
> | **CompTIA Linux+ (XK0-006)** | **1.1** Basic Linux concepts; **1.2** Device management; **5.2** Hardware, storage and OS issues. Topics: **Boot process** (UEFI/BIOS, bootloader, kernel, `initrd`/`initramfs`, init); **kernel modules** (`lsmod`, `modprobe`, `modinfo`, `depmod`, `rmmod`); `sysctl`; `dmesg`; rebuilding initramfs; troubleshooting boot failures |
> | **LPIC-1 (v5.0)** | **101.1** Determine and configure hardware settings; **101.2** Boot the system; **101.3** Change runlevels / boot targets and shutdown or reboot the system. Topics: Firmware, bootloader, kernel parameters, init, boot messages (`dmesg`, `journalctl`), runlevels and targets |
> | **LFCS** | Operations Deployment: Configure kernel parameters, persistent and non-persistent; Operations Deployment: Recover from hardware, operating system, or filesystem failures |
>
> Exam objectives change between versions, so check the current official objective list for your exam.

> [!warning] Exam tip
> Two boot skills are tested more than any others: **getting into a system whose root password you don't have** (`rd.break` / `init=/bin/bash`; see [[GRUB]]) and **making a change persist**. For this note, the "persist" rule is: **`sysctl -w` and `modprobe` change only the running system.** To survive a reboot, write a file in `/etc/sysctl.d/` or `/etc/modules-load.d/`. Then **reboot and verify**. A change you never tested after a reboot is not done.

---

## 0. Set Up a Practice Area

> [!danger] Practice boot changes in a VM with a snapshot
> Rebuilding an initramfs or blacklisting the wrong module can make a machine unbootable. Use a throwaway VM (KVM, VirtualBox, a cloud instance) and **take a snapshot** first. Keep a second, older kernel installed (Section 3) as your escape hatch.

```bash
# Who am I booting? (run on both an RHEL-family and an Ubuntu VM)
cat /etc/os-release | head -n 3
uname -r                                  # the running kernel
cat /proc/cmdline                         # the exact parameters GRUB passed to it
[ -d /sys/firmware/efi ] && echo "UEFI boot" || echo "Legacy BIOS boot"
ls /boot                                  # vmlinuz-*, initramfs-* (RHEL) or initrd.img-* (Ubuntu), grub*, config-*, System.map-*
mkdir -p ~/lab-boot && cd ~/lab-boot      # a scratch directory for saved output
```

---

## 1. The Boot Pipeline

> [!model] Mental model: a relay race where each runner finds the next
> Each boot stage has one job: **find and start the next stage**, then get out of the way. Firmware finds the bootloader, GRUB finds the kernel and initramfs, the initramfs finds the real root filesystem, and systemd starts everything else. When a boot fails, the question is always "which runner dropped the baton?", and the screen you are left on tells you.

```flow
title: The boot relay
Firmware: UEFI or BIOS | finds the bootloader on disk
-> loads
GRUB | loads kernel and initramfs into RAM
-> hands over
Kernel | starts drivers, unpacks initramfs
-> runs /init
initramfs | finds and mounts the real root (LVM, LUKS)
-> switch_root
systemd, PID 1 | mounts fstab, reaches default.target
```

The same pipeline in detail:

```text
 [1. Firmware: UEFI  (or legacy BIOS)]
      │  POST hardware self-test. UEFI reads its boot entries from NVRAM and starts an EFI program from
      │  the FAT-formatted EFI System Partition (ESP, mounted at /boot/efi).
      │  With Secure Boot this is a signed "shim" (shimx64.efi), which then loads signed GRUB.
      │  Legacy BIOS instead runs boot code from the disk's first sector (MBR) which loads GRUB.
      ▼
 [2. Bootloader: GRUB2]            see [[GRUB]]
      │  Shows the menu, reads grub.cfg, loads the chosen KERNEL (/boot/vmlinuz-*) and the INITRAMFS
      │  (/boot/initramfs-*.img on RHEL, /boot/initrd.img-* on Ubuntu) into RAM, passes the kernel command line.
      ▼
 [3. Kernel start-up]
      │  Decompresses itself, sets up CPU, memory, interrupts and core drivers, unpacks the initramfs
      │  into a temporary in-memory root filesystem, and runs /init from it.
      ▼
 [4. Early userspace: initramfs]
      │  A small, temporary system whose only job is to FIND AND MOUNT THE REAL ROOT FILESYSTEM:
      │  load storage/RAID/network drivers, unlock LUKS, activate LVM, wait for the root device.
      │  dracut (RHEL) mounts it at /sysroot; initramfs-tools (Ubuntu) mounts it at /root.
      ▼
 [5. Switch to the real root, start systemd (PID 1)]
      │  The initramfs's init performs the switch_root into the real "/" and executes
      │  /usr/lib/systemd/systemd, which mounts everything in /etc/fstab.
      ▼
 [6. Target activation: default.target]    see [[systemd Targets]]
         multi-user.target (servers) or graphical.target (desktops): networking, sshd, your services.
```

| Stage | What it does | If it fails, you see… | First tools |
| :--- | :--- | :--- | :--- |
| 1 Firmware | Hardware init, finds the boot program | Black screen, "No bootable device", firmware menu | Firmware setup, `efibootmgr`, boot-order menu |
| 2 GRUB | Menu, loads kernel and initramfs | `grub>` or `grub rescue>` prompt, "file not found", "error: no such device" | GRUB prompt, rescue ISO, `grub2-install`/`grub-install` ([[GRUB]]) |
| 3 Kernel | Starts the kernel | **Kernel panic** text, hang after "Loading initial ramdisk" | Older kernel entry, boot parameters, `dmesg` |
| 4 initramfs | Finds and mounts `/` | "Cannot find root device", `dracut:/#` or `(initramfs)` shell | The emergency shell (Section 5.4), rebuild initramfs |
| 5 systemd | Mounts filesystems, starts units | "Welcome to emergency mode", failed `/etc/fstab` mounts, a hang on "A start job is running…" | `journalctl -xb`, fix `fstab` ([[Mounts]]) |
| 6 Target | Starts services | Boots, but a service is down | `systemctl --failed`, `journalctl -u` ([[Checking Service Status]]) |

> [!note] Does systemd also run inside the initramfs?
> On **RHEL**, yes: dracut's initramfs contains a small systemd that does the early work and then switches root. On **Ubuntu**, `initramfs-tools` uses a **shell script** `/init` and a BusyBox shell. The end result is the same, but the emergency shell you land in looks different (Section 5.4).

---

## 2. Firmware: UEFI vs. Legacy BIOS, and Secure Boot

| | Legacy BIOS | **UEFI** (standard on current hardware) |
| :--- | :--- | :--- |
| Boot disk layout | MBR or GPT with a small "BIOS boot" partition | **GPT** with an **EFI System Partition (ESP)**, FAT32, mounted at `/boot/efi` |
| Boot program | Boot code in the first sector of the disk | `.efi` programs in `/boot/efi/EFI/<vendor>/` (`redhat`, `rocky`, `ubuntu`…) |
| Boot order stored in | The firmware's setup screen | **NVRAM entries**, editable from Linux with `efibootmgr` |
| Secure Boot | No | **Yes**: firmware only runs signed bootloaders and kernels |

```bash
[ -d /sys/firmware/efi ] && echo UEFI || echo BIOS        # how was THIS boot done?
lsblk -o NAME,SIZE,FSTYPE,PARTTYPE,MOUNTPOINT             # find the ESP: a ~100-600 MB vfat partition on /boot/efi
findmnt /boot/efi
sudo efibootmgr -v                                        # list boot entries and order (UEFI only; package: efibootmgr)
mokutil --sb-state                                        # "SecureBoot enabled" or "disabled" (package: mokutil)
sudo systemctl reboot --firmware-setup                    # reboot straight into the firmware setup screen (UEFI)
```
- **Why it matters:** a cloned disk or a restored backup may boot on one machine and not another because the **NVRAM boot entry** doesn't exist. Re-create it with `efibootmgr` or by reinstalling GRUB ([[GRUB]]). The fallback path `/boot/efi/EFI/BOOT/BOOTX64.EFI` is what a "removable" disk uses.
- **Secure Boot** makes the kernel refuse **unsigned modules** (VirtualBox, NVIDIA, ZFS, custom builds). See Advanced A2.
- **Cloud and VM images** are often UEFI or BIOS with very small boot menus; the stages are the same.

**Practice:**

- [ ] Decide UEFI vs BIOS (`/sys/firmware/efi`), find the ESP (`findmnt /boot/efi`), run `efibootmgr -v` and `mokutil --sb-state`

---

## 3. The Kernel: Version, Files, Command Line, and Old Kernels

```bash
uname -r              # release, e.g. 6.12.0-55.el10.x86_64 (RHEL 10), 5.14.0-503.14.1.el9_5.x86_64 (RHEL 9), or 6.8.0-49-generic (Ubuntu 24.04)
uname -a              # kernel name, hostname, release, build date, architecture
uname -m              # architecture: x86_64, aarch64
cat /proc/cmdline     # parameters this boot was started with (root=, ro, quiet, rd.lvm.lv=, crashkernel=…)
cat /proc/version     # compiler and build information
```

### What is in `/boot`
| File | What it is |
| :--- | :--- |
| `vmlinuz-<version>` | The **compressed kernel** image |
| `initramfs-<version>.img` (RHEL) / `initrd.img-<version>` (Ubuntu) | The **initramfs** (Section 5) |
| `config-<version>` | The options this kernel was built with: `grep CONFIG_XFS_FS /boot/config-$(uname -r)` |
| `System.map-<version>` | Kernel symbol table (debugging) |
| `grub2/` (RHEL) / `grub/` (Ubuntu), `efi/` | Bootloader files and the ESP mount point |
| Modules (not in `/boot`) | `/lib/modules/<version>/` |

### Keep an older kernel, and clean up the rest
```bash
# RHEL
sudo dnf list --installed 'kernel*'                  # what is installed
sudo grubby --default-kernel                         # which kernel boots by default
sudo grubby --info=ALL | grep -E '^(index|kernel|args)'
grep installonly_limit /etc/dnf/dnf.conf             # normally 3: DNF keeps this many kernels
sudo dnf install kernel                              # a new kernel is installed alongside the old one, never replacing it

# Ubuntu
dpkg -l 'linux-image-*' | grep ^ii                   # what is installed
sudo apt autoremove --purge                          # remove old kernels no longer needed
ls /boot                                             # a small /boot that fills up blocks kernel updates
```
> [!tip] Kernels are installed **side by side**
> A kernel update never overwrites the working kernel. If the new one won't boot, choose the previous entry in the GRUB menu (hold `Shift` on BIOS, or `Esc` on UEFI Ubuntu; on RHEL the menu appears briefly), then fix the problem. That is the safest rollback you have. Never remove the old kernel until the new one has run for a while.

**Is a reboot needed after updates?** RHEL: `sudo needs-restarting -r` (from `dnf-utils`; exit code 1 = reboot needed). Ubuntu: `[ -f /var/run/reboot-required ] && cat /var/run/reboot-required`. A kernel update does not affect the running kernel until you reboot (live patching is the exception: Advanced A4).

**Practice:**

- [ ] `uname -r`, `uname -a`, `cat /proc/cmdline`; identify the `root=` and any `rd.*`/`crashkernel` parameters
- [ ] List `/boot` on RHEL and Ubuntu; match each `vmlinuz`/`initramfs` to a kernel version; find `config-*`
- [ ] Install a second kernel (RHEL: `dnf install kernel`; Ubuntu: a newer `linux-image-*`/HWE), reboot into the new one, then back to the old one from the GRUB menu
- [ ] Check `grubby --default-kernel` (RHEL); check `dpkg -l 'linux-image-*'` and `apt autoremove --purge --dry-run` (Ubuntu)

---

## 4. Reading the Boot: Logs and Timing

### Kernel messages: `dmesg` and the journal
```bash
sudo dmesg                                  # the kernel ring buffer (since boot): hardware, drivers, OOM kills, disk errors
sudo dmesg -T | tail -n 40                  # -T = human-readable timestamps
sudo dmesg -T -l err,crit,alert,emerg       # only serious levels
sudo dmesg -T -l warn,err                   # warnings and errors
sudo dmesg -w                               # follow new messages live (plug in a USB stick and watch)
sudo dmesg --color=always -T | less -R      # colored, paged
journalctl -k -b                            # kernel messages from THIS boot (journald)
journalctl -k -b -1                         # kernel messages from the PREVIOUS boot (needs a persistent journal)
journalctl -b -p err                        # all errors from this boot
journalctl --list-boots                     # boots the journal remembers
```
- **Permissions:** Ubuntu restricts `dmesg` for normal users (`kernel.dmesg_restrict=1`), so use `sudo`.
- **The ring buffer is small** and old messages are overwritten; the **journal** keeps more.
- **Persistent journal:** if `journalctl --list-boots` shows only one boot after a crash, the journal is volatile. Make it persistent with `sudo mkdir -p /var/log/journal && sudo systemctl restart systemd-journald` (or `Storage=persistent` in `/etc/systemd/journald.conf`). See [[Logs Location]].
- **`-T` can be a few seconds off** after suspend/resume, because it computes the time from the boot time.
- **Useful words to search:** `Out of memory`, `I/O error`, `EXT4-fs error`, `XFS`, `segfault`, `Call Trace`, `BUG:`, `link is down`, `Firmware`.

### Other "when did it boot / what happened" commands
```bash
uptime -s            who -b            last -x reboot shutdown | head       # boot times and reboot history
systemctl list-jobs                                                         # jobs still running during boot (if it hangs)
systemctl --failed                                                          # units that failed
sudo ls /var/crash   sudo ls /var/lib/systemd/coredump 2>/dev/null          # crash dumps (kdump, coredump)
```

### Boot performance: `systemd-analyze`
```bash
systemd-analyze                              # firmware, loader, kernel, INITRD, userspace, total
systemd-analyze blame | head -n 15           # units ranked by how long THEY took to start
systemd-analyze critical-chain               # the chain of units that actually delayed reaching the target
systemd-analyze critical-chain sshd.service  # why did this unit start late?
systemd-analyze plot > boot.svg              # an SVG timeline of the whole boot (open in a browser)
systemd-analyze verify /etc/systemd/system/myapp.service    # lint a unit file
```
> [!note] `blame` is not the whole story
> `blame` lists how long each unit took, but a slow unit that **nothing waits for** doesn't delay boot. **`critical-chain`** shows what really did. Virtual machines show no "firmware" time. A long `NetworkManager-wait-online.service` or a mount waiting for a missing disk (an `fstab` entry without `nofail`) are the classic culprits.

---

> [!lab] Lab `boot-analyze`: What slowed down the boot?
> In `/root/answers/boot.txt` write three lines: the unit that took longest to start this boot, the default target, and the running kernel version.
>
> ```bash
> lab setup boot-analyze
> lab shell
> lab check boot-analyze
> ```
>
> - [ ] Lab `boot-analyze` passed

**Practice:**

- [ ] `sudo dmesg -T -l err,warn`; `journalctl -k -b`; `journalctl --list-boots` (is the journal persistent?)
- [ ] `systemd-analyze`, `blame | head`, `critical-chain`; save `plot > boot.svg` and open it

## 5. The `initramfs`: Why It Exists and When to Rebuild It

The kernel can't read your root filesystem until it has the right **drivers** (NVMe, RAID, LVM, encrypted disk, network storage) and has done any **setup** (LUKS passphrase, `vgchange -ay`). Those drivers are modules stored *on* the root filesystem: a chicken-and-egg problem. The **initramfs** is a small archive holding just enough to solve it. The bootloader loads it into RAM, and it mounts the real root and hands over.

### 5.1 Rebuild it: **RHEL / Alma / Rocky (`dracut`)**
```bash
sudo lsinitrd /boot/initramfs-$(uname -r).img | head -n 30     # list the contents
sudo lsinitrd /boot/initramfs-$(uname -r).img | grep -i nvme   # is the driver inside?
sudo dracut -f                                                 # rebuild for the RUNNING kernel (-f = overwrite)
sudo dracut -f /boot/initramfs-6.12.0-55.el10.x86_64.img 6.12.0-55.el10.x86_64   # a specific kernel version
sudo dracut -f --regenerate-all                                # all installed kernels
sudo dracut -f --add-drivers "virtio_blk virtio_scsi"          # force extra drivers in
```
Configuration: `/etc/dracut.conf` and **`/etc/dracut.conf.d/*.conf`** (for example `add_drivers+=" virtio_blk "`, `omit_drivers+=" nouveau "`, `hostonly="no"` for a generic image).

### 5.2 Rebuild it: **Ubuntu / Debian (`initramfs-tools`)**
```bash
lsinitramfs /boot/initrd.img-$(uname -r) | head -n 30
sudo update-initramfs -u                                # update the image for the running kernel
sudo update-initramfs -u -k "$(uname -r)"               # same, explicit version
sudo update-initramfs -u -k all                         # every installed kernel
sudo update-initramfs -c -k 6.8.0-49-generic            # create one that does not exist yet
```
Configuration: `/etc/initramfs-tools/initramfs.conf` (`MODULES=most` or `dep`), **`/etc/initramfs-tools/modules`** (extra modules, one per line), and hooks in `/etc/initramfs-tools/hooks/`.

### 5.3 When you must rebuild
| Situation | Why |
| :--- | :--- |
| You **moved the root disk to a new controller/hypervisor** (SATA→NVMe, VMware→KVM) | The new storage driver must be inside the initramfs |
| You changed **root on RAID, LVM or LUKS** (crypttab, new volume group) | The initramfs must know how to assemble and unlock it |
| You **blacklisted or added a module** that the early boot uses (Section 6) | Early boot reads its own copy of `modprobe.d` |
| You changed **network or iSCSI/NFS-root** settings, or the **keyboard/console** for a LUKS prompt | These are part of the early environment |
| A fresh **kernel package** | Rebuilt automatically at install (`kernel-install`/`dracut`, or the `postinst` hook). You don't do it by hand |

> [!tip] Back up before you rebuild
> `sudo cp -a /boot/initramfs-$(uname -r).img{,.bak}` (RHEL) or `sudo cp -a /boot/initrd.img-$(uname -r){,.bak}` (Ubuntu). A failed rebuild leaves you with a bad image for the **running** kernel; the older kernel's image is your safety net. Check free space in `/boot` first (`df -h /boot`).

### 5.4 You landed in an emergency shell: what to do
| Where you are | What it means | First steps |
| :--- | :--- | :--- |
| **RHEL:** `dracut:/#` after `Warning: /dev/mapper/rhel-root does not exist` / `Could not boot` | The initramfs couldn't find the root device | `cat /run/initramfs/rdsosreport.txt` (a boot report), `ls /dev/disk/by-uuid`, `lvm vgscan; lvm vgchange -ay`, then compare with `root=` in `cat /proc/cmdline` |
| **Ubuntu:** `ALERT! /dev/disk/by-uuid/… does not exist. Dropping to a shell!` then `(initramfs)` | Same problem (wrong UUID, missing driver, unassembled RAID/LVM) | `blkid`, `ls /dev/disk/by-uuid`, `cat /proc/cmdline`, `lsmod`; if you can fix it: mount the root, `exit`, or boot an older kernel |
| `Welcome to emergency mode! … Give root password for maintenance` | Root **was** found, but a stage-5 problem stopped the boot (usually `fstab`) | `journalctl -xb`, `systemctl --failed`, `mount -o remount,rw /`, fix `/etc/fstab`, `systemctl daemon-reload`, `exit` |
| `Kernel panic - not syncing: VFS: Unable to mount root fs` | The kernel got no root device at all | Boot an older kernel, then rebuild the initramfs; check `root=` and the disk |

The usual fix: boot an **older kernel** or a **rescue ISO**, mount and `chroot` into the real system (bind-mount `/dev`, `/proc`, `/sys`, and on UEFI the ESP), then rebuild the initramfs and the GRUB configuration ([[GRUB]]).

**Practice:**

- [ ] List its contents with `lsinitrd` (RHEL) or `lsinitramfs` (Ubuntu); find a storage driver such as `virtio_blk` or `nvme`
- [ ] Back it up, rebuild it with `dracut -f` / `update-initramfs -u`, compare the size and the timestamp, and **reboot** to prove it still works
- [ ] Break the boot on purpose (wrong `root=` UUID once in the GRUB editor, not saved) and read the emergency shell and `rdsosreport.txt`; reboot to recover

---

## 6. Kernel Modules

Most drivers and many features (filesystems, network protocols, `overlay`, `br_netfilter`, `nf_conntrack`, USB storage) are **modules**: files ending in `.ko`, or compressed as `.ko.xz` / `.ko.zst` depending on the release (RHEL 9: `.ko.xz`; Ubuntu 22.04+: `.ko.zst`), stored in `/lib/modules/$(uname -r)/`. The kernel loads them on demand when hardware appears, or you load them by hand.

```bash
lsmod                                    # loaded modules, their size, and "Used by" (dependencies/reference count)
lsmod | grep -E 'overlay|br_netfilter'   # is it loaded?
modinfo br_netfilter                     # file, description, license, dependencies (depends:), parameters (parm:)
modinfo -p e1000e                        # only the tunable parameters
modprobe --show-depends xfs              # what would be loaded, in order
ls /lib/modules/$(uname -r)/kernel/      # the module tree (drivers/, fs/, net/…)
```

### Load and unload (this boot only)
```bash
sudo modprobe overlay                    # load a module AND its dependencies (always prefer modprobe)
sudo modprobe -r floppy                  # unload (-r); refused if "in use": check lsmod "Used by"
sudo modprobe -v dummy numdummies=2      # load with a parameter, -v = show what it did
sudo rmmod name                          # low level: no dependency handling
sudo insmod /path/mod.ko                 # low level: needs the full path, no dependencies. Use only for testing your own build
sudo depmod -a                           # rebuild the dependency map after adding a module file by hand
```

### Load at every boot: `/etc/modules-load.d/`
```bash
echo -e 'overlay\nbr_netfilter' | sudo tee /etc/modules-load.d/k8s.conf    # one module per line; # comments allowed
sudo systemctl restart systemd-modules-load.service                        # apply now, no reboot
lsmod | grep -E 'overlay|br_netfilter'
```
(Ubuntu also supports the old `/etc/modules` file.) Kubernetes nodes need `overlay` and `br_netfilter`; the matching `sysctl` keys are in Section 7.

### Set parameters and block modules: `/etc/modprobe.d/`
```bash
# set a module parameter permanently:
echo 'options e1000e InterruptThrottleRate=3000' | sudo tee /etc/modprobe.d/e1000e.conf

# block a module (e.g. a CIS hardening rule or a buggy driver):
sudo tee /etc/modprobe.d/blacklist-usb-storage.conf >/dev/null <<'EOF'
blacklist usb-storage
install usb-storage /bin/true
EOF
sudo dracut -f              # RHEL: the initramfs has its own copy of these files: rebuild it
sudo update-initramfs -u    # Ubuntu: same
```
> [!important] `blacklist` alone does not block a module
> **`blacklist`** only stops the kernel from loading the module **automatically** when it detects matching hardware. A **manual** `modprobe usb-storage`, or **another module that depends on it**, still loads it. The **`install <module> /bin/true`** line makes any load attempt run `/bin/true` instead, so it is silently skipped. (`/bin/false` also blocks it and makes `modprobe` return an error, which shows up in scripts and logs. Older CIS benchmarks used `/bin/true`; recent ones use `/bin/false`. Either blocks the load.) Verify with `sudo modprobe -n -v usb-storage` and `lsmod`. Remember that blocking `usb-storage` also blocks USB rescue sticks, so don't do it on a machine you may need to repair with one. Another route is the kernel command line: `modprobe.blacklist=name` (or `rd.driver.blacklist=name` for the initramfs).

### Troubleshooting modules
| Symptom | Check |
| :--- | :--- |
| `modprobe: FATAL: Module X not found in directory /lib/modules/…` | Module isn't built for **this** kernel (you booted a different kernel than the one the module was installed for), or the package is missing (`kernel-modules-extra` on RHEL, `linux-modules-extra-$(uname -r)` on Ubuntu) |
| `modprobe: ERROR: could not insert 'X': Key was rejected by service` | **Secure Boot** rejected an unsigned module (Advanced A2) |
| `Module X is in use` when unloading | `lsmod` shows what uses it; stop the service first |
| A module loads on one kernel and not after an update | An **out-of-tree** module (NVIDIA, VirtualBox, ZFS) must be rebuilt: `dkms status` (Advanced A5) |
| Hardware doesn't work and no driver loaded | `lspci -k` / `lsusb`: shows "Kernel driver in use" and "Kernel modules" for each device; `dmesg -T \| grep -i firmware` (missing firmware blobs) |

**Practice:**

- [ ] `lsmod`, `modinfo overlay`, `modprobe --show-depends xfs`
- [ ] `modprobe dummy` / `modprobe -r dummy`; try to unload a module that's in use and read the error
- [ ] Persist `overlay` and `br_netfilter` in `/etc/modules-load.d/k8s.conf`; reboot and verify with `lsmod`
- [ ] Block a harmless module (`dummy`) with `blacklist` **and** `install … /bin/true`; test with `modprobe -n -v dummy`; remove the file afterwards
- [ ] `lspci -k` (or `lsusb`) and match a device to its driver

---

## 7. Kernel Parameters: `sysctl`

The running kernel exposes tunable settings as files under **`/proc/sys/`**. A path such as `/proc/sys/net/ipv4/ip_forward` is written as the key **`net.ipv4.ip_forward`** (slashes become dots).

```bash
sysctl net.ipv4.ip_forward                 # read one key
sysctl -n vm.swappiness                    # value only
cat /proc/sys/net/ipv4/ip_forward          # the same, directly
sysctl -a 2>/dev/null | wc -l              # all keys (over a thousand)
sysctl -a 2>/dev/null | grep -i swappiness # search

sudo sysctl -w vm.swappiness=10            # change NOW, in RAM only; lost at reboot
echo 10 | sudo tee /proc/sys/vm/swappiness # the same thing at the lowest level
```

### Make it permanent
```bash
sudo tee /etc/sysctl.d/99-custom.conf >/dev/null <<'EOF'
# Kubernetes / container networking
net.ipv4.ip_forward = 1
net.bridge.bridge-nf-call-iptables = 1
net.bridge.bridge-nf-call-ip6tables = 1
# memory
vm.swappiness = 10
EOF
sudo sysctl --system                       # (re)load ALL sysctl files now and list which ones were applied
sysctl vm.swappiness net.ipv4.ip_forward   # verify
```
- **File format:** `key = value`, `#` or `;` for comments, one setting per line. A leading `-` (`-net.foo = 1`) means "ignore the error if this key doesn't exist".
- **Where files are read from** (lowest to highest priority, and **files with the same name in different directories: the first directory wins**): `/usr/lib/sysctl.d/`, `/run/sysctl.d/`, `/etc/sysctl.d/`, then `/etc/sysctl.conf`. Files are applied in **alphabetical order**, so a **later (higher number) file overrides an earlier one**: that's why `99-` is the convention for your own settings. Don't edit files in `/usr/lib/sysctl.d/` (the package would overwrite them); put your override in `/etc/sysctl.d/`.
- **`sysctl -p`** loads only `/etc/sysctl.conf` (or the file you name). **`sysctl --system`** loads everything. Use `--system`.
- At boot, `systemd-sysctl.service` applies the files.

### Settings you will actually meet at work
| Key | Typical use |
| :--- | :--- |
| `net.ipv4.ip_forward = 1` | Router, VPN gateway, container host, Kubernetes node |
| `net.bridge.bridge-nf-call-iptables = 1` | Kubernetes (needs the `br_netfilter` module loaded first) |
| `vm.swappiness = 10` | Prefer RAM to swap on database/app servers (see [[Swap Space\|Swap]]) |
| `vm.max_map_count = 262144` | **Elasticsearch/OpenSearch** (fails at start if too low) |
| `fs.inotify.max_user_watches = 524288` | File-watchers (IDEs, `node` tooling, log shippers) hitting "No space left on device (inotify)" |
| `fs.file-max`, `net.core.somaxconn`, `net.ipv4.tcp_max_syn_backlog` | High-connection servers (also raise per-service `LimitNOFILE=`) |
| `vm.overcommit_memory = 1` | Redis background saves (see its docs) |
| `net.ipv4.conf.all.rp_filter`, `net.ipv4.tcp_syncookies = 1`, `kernel.kptr_restrict`, `kernel.dmesg_restrict = 1` | Security hardening |
| `kernel.sysrq`, `kernel.panic = 10` | Recovery: auto-reboot 10 s after a panic |
| `net.ipv6.conf.all.disable_ipv6 = 1` | Disable IPv6 (only if you really must) |

> [!warning] Traps with `sysctl`
> - **The key may not exist yet.** `net.bridge.*` appears only after `br_netfilter` is loaded, so `sysctl -w net.bridge.bridge-nf-call-iptables=1` fails with `cannot stat /proc/sys/net/bridge/…` until you `modprobe br_netfilter`. Persist the module in `/etc/modules-load.d/` too.
> - **Something else may overwrite your value.** On RHEL the **`tuned`** service applies a profile with its own `vm.*`/`net.*` settings at boot. Check `tuned-adm active` and the profile's `[sysctl]` section if your setting "doesn't stick". Cloud-init, `systemd` network settings and vendor packages can also change values.
> - **`sysctl -w` of an unknown key or a bad value** fails with an error message; check `echo $?`. In a file, use the leading `-` only when you truly accept the failure.
> - **Not every setting is a sysctl.** Per-process limits (`ulimit`, `LimitNOFILE=`) and boot-time kernel options (`/proc/cmdline`) are different mechanisms.

**Practice:**

- [ ] Read `net.ipv4.ip_forward` with `sysctl` and `cat /proc/sys/…`; change it with `-w`; reboot and see it revert
- [ ] Create `/etc/sysctl.d/99-custom.conf` with `vm.swappiness = 10`; apply with `sysctl --system`; reboot and verify
- [ ] RHEL: run `tuned-adm active` and find a sysctl that tuned sets; see which file wins
- [ ] Find out which files `sysctl --system` applied and in what order

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Kernel (approx.) | RHEL 8: 4.18 · RHEL 9: 5.14 · RHEL 10: 6.12 (all with heavy vendor back-ports; the version number understates features) | Ubuntu 22.04: 5.15 (HWE newer) · 24.04: 6.8 |
| Kernel image / initramfs | `/boot/vmlinuz-*`, `/boot/initramfs-*.img` | `/boot/vmlinuz-*`, `/boot/initrd.img-*` |
| Initramfs tool | **`dracut`** (`lsinitrd`) | **`initramfs-tools`** (`update-initramfs`, `lsinitramfs`) |
| Initramfs config | `/etc/dracut.conf.d/` | `/etc/initramfs-tools/` |
| Early boot init / root mount point | systemd in the initramfs, root at `/sysroot`; emergency prompt `dracut:/#` | Shell script `/init`, root at `/root`; emergency prompt `(initramfs)` (BusyBox) |
| Bootloader config | `grubby`, `/etc/default/grub` + `grub2-mkconfig` ([[GRUB]]) | `/etc/default/grub` + `update-grub` |
| UEFI files | `/boot/efi/EFI/redhat/` (`shimx64.efi`, `grubx64.efi`) | `/boot/efi/EFI/ubuntu/` (`shimx64.efi`, `grubx64.efi`) |
| Module compression | `.ko.xz` (RHEL 9; check `ls /lib/modules/$(uname -r)/kernel/fs/` on yours) | `.ko.zst` (22.04+) |
| Extra modules package | `kernel-modules-extra` | `linux-modules-extra-$(uname -r)` |
| Third-party (out-of-tree) modules | `akmod`/`kmod` packages, DKMS (EPEL) | **DKMS** (very common) |
| Default `sysctl` files | `/usr/lib/sysctl.d/*.conf`; `/etc/sysctl.conf` is just a comment | `/usr/lib/sysctl.d/`, `/etc/sysctl.d/10-*.conf` and `/etc/sysctl.conf` (some settings pre-set here) |
| Performance profiles that set sysctls | **`tuned`** (default on RHEL) | Not installed by default |
| `dmesg` for normal users | Usually allowed | Restricted (`sudo`) |
| Is a reboot needed? | `needs-restarting -r` | `/var/run/reboot-required` |
| Old kernel cleanup | `installonly_limit` (default 3), `dnf remove kernel-<ver>` | `apt autoremove --purge` |
| Live kernel patching | `kpatch` (RHEL subscription) | Canonical Livepatch (Ubuntu Pro) |
| Mandatory access control | SELinux: a new kernel/module **doesn't** need relabeling, but file edits under `/etc` may | AppArmor |

**Practice:**

- [ ] Add a module via `/etc/dracut.conf.d/` (RHEL) or `/etc/initramfs-tools/modules` (Ubuntu), rebuild, and confirm with `lsinitrd`/`lsinitramfs`
- [ ] Check the reboot-needed flags (`needs-restarting -r`, `/var/run/reboot-required`)

---

## 9. What You Will Stumble Upon at Work (Real-World Traps)

1. **"It worked until the reboot."** A `sysctl -w`, `modprobe`, or `ip` change was never persisted. Write the file, then reboot a test machine and verify.
2. **A kernel update fills `/boot`.** On Ubuntu with a small `/boot` partition, old kernels accumulate and `apt` fails halfway, leaving a broken initramfs. Run `sudo apt autoremove --purge` regularly, and check `df -h /boot`.
3. **A server won't boot after a disk or hypervisor move** (`dracut` can't find the root device; `ALERT! … does not exist`). The new storage driver wasn't in the initramfs. Boot a rescue ISO, `chroot`, run `dracut -f --add-drivers …` or `update-initramfs -u`, and use a generic initramfs when preparing VM templates (`hostonly="no"`).
4. **An `fstab` line for a missing disk drops the system to emergency mode.** Add `nofail` (and `x-systemd.device-timeout=10s`) for non-critical mounts ([[Mounts]]).
5. **A boot that "hangs" for 1.5 minutes** (`A start job is running for /dev/disk/by-uuid/…` or `NetworkManager-wait-online`). That's the default timeout: use `systemd-analyze critical-chain` and fix the cause, not the timeout.
6. **A third-party module (NVIDIA, VirtualBox, ZFS) vanishes after a kernel update**, or is **rejected under Secure Boot**. Check `dkms status`, `mokutil --sb-state`, and the module signing (Advanced A2).
7. **Value reverted by `tuned` or a package.** Check `tuned-adm active`, `sysctl --system` output (it names each file), and files with higher numbers or in `/run/sysctl.d`.
8. **`vm.swappiness=0` ≠ "no swap".** It tells the kernel to avoid swapping until memory is very tight. It doesn't disable swap ([[Swap Space|Swap]]).
9. **Blacklisting a module in `/etc/modprobe.d` and it still loads** (loaded by a dependency, from the initramfs, or `modprobe` by hand). Use `install … /bin/true`, rebuild the initramfs, and verify after a reboot.
10. **Booting into the wrong kernel** after an update: some cloud and Ubuntu systems select a different "default". Check `uname -r` after reboots in automation and compare it with what you expected (`grubby --default-kernel`).
11. **Console access is the only way in** when networking is broken at boot: have a way (hypervisor console, IPMI/iDRAC/iLO, cloud serial console) *before* you reboot a remote server. Know the **single-user/rescue** route ([[GRUB]]).
12. **Rebooting without testing the change on the current kernel first**: if a setting can break boot (`fstab`, initramfs, kernel arguments), keep a second SSH session and a snapshot, and if possible do a reboot test in a maintenance window.
13. **`dmesg` output doesn't contain the old boot.** After a crash, use `journalctl -b -1 -k` (needs a persistent journal), or the **kdump** crash dump (Advanced A3).

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `/etc/sysctl.conf` edited directly | A drop-in in **`/etc/sysctl.d/99-name.conf`** | Separate, reviewable, survives package upgrades |
| `sysctl -p` | **`sysctl --system`** | Reads every file, not just one |
| `mkinitrd` (RHEL 5/6) | **`dracut`** | `mkinitrd` is gone on modern RHEL |
| `/etc/modules`, `/etc/modprobe.conf` | `/etc/modules-load.d/*.conf`, `/etc/modprobe.d/*.conf` | Standard drop-in directories |
| `insmod` | **`modprobe`** | Handles dependencies and configuration |
| BIOS + MBR + LILO/GRUB legacy | **UEFI + GPT + GRUB2** (with shim) | Large disks, Secure Boot, fast boot |
| `init` runlevels (`/etc/inittab`, `telinit`) | **systemd targets** | Parallel start-up, dependency based |
| Reading `/var/log/dmesg` | `dmesg -T`, **`journalctl -k -b`** | Timestamps, previous boots |
| Hand-tuned servers | **`tuned`** profiles (RHEL), configuration management (Ansible `sysctl`, `modprobe`/`community.general.modprobe` modules) | Repeatable, documented |
| Reboot to apply kernel fixes | **Live patching** (`kpatch`, Livepatch) where licensed, or rolling reboots | Fewer outages |
| Kernel options via manual GRUB edits | `grubby` (RHEL) / `/etc/default/grub` + `update-grub` (Ubuntu) | Persistent, scriptable |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Changing `sysctl` or loading a module and assuming it's permanent.**
> 2. **Editing files in `/usr/lib/sysctl.d/`** (overwritten by updates). Use `/etc/sysctl.d/`.
> 3. **Forgetting `sysctl --system`** after creating a drop-in (the value changes only at next boot).
> 4. **Using `insmod`** and wondering why dependencies are missing.
> 5. **`blacklist` without `install … /bin/true`** and without rebuilding the initramfs.
> 6. **Not rebuilding the initramfs** after changing storage drivers, LUKS, or LVM boot settings.
> 7. **Removing all old kernels** (or the only working one).
> 8. **Running `dracut -f` / `update-initramfs -u` with `/boot` full or unmounted.**
> 9. **Assuming `dmesg` has the previous boot.**
> 10. **Rebooting a remote machine with no console access** after changing boot-critical settings.
> 11. **Misreading `systemd-analyze blame`** as "these units caused the delay".
> 12. **Setting `net.bridge.*` keys before `br_netfilter` is loaded.**
> 13. **Treating the kernel version number as a feature list** (RHEL's 5.14 includes many newer back-ports).
> 14. **Disabling SELinux/Secure Boot "to make the module load"** instead of signing it or fixing the label.

**Practice:**

- [ ] Add the Kubernetes `net.bridge.*` keys **without** the module and read the error; then fix it with `modules-load.d`

---

## 12. Self-Check Questions

> [!question]- 1. List the boot stages in order and what each one hands over to the next.
> Firmware (UEFI/BIOS) → bootloader (GRUB2) → kernel → initramfs (finds and mounts root) → systemd as PID 1 → `default.target`.

> [!question]- 2. What is the initramfs and why is it needed?
> A small in-memory filesystem loaded with the kernel. It contains the drivers and tools needed to find and mount the real root filesystem (storage, RAID, LVM, LUKS), which the kernel cannot read before those drivers load.

> [!question]- 3. Which command rebuilds the initramfs on RHEL? On Ubuntu?
> `sudo dracut -f` (inspect with `lsinitrd`). `sudo update-initramfs -u` (inspect with `lsinitramfs`).

> [!question]- 4. When do you have to rebuild the initramfs?
> After changing storage controllers/drivers, root on LVM/RAID/LUKS, early-boot module blacklists, or network-root settings. A new kernel package rebuilds it automatically.

> [!question]- 5. How do you tell UEFI from BIOS on a running system?
> `[ -d /sys/firmware/efi ]`: the directory exists only when booted with UEFI. `efibootmgr` also works only on UEFI.

> [!question]- 6. How do you see kernel messages with readable timestamps, and from the previous boot?
> `sudo dmesg -T`; `journalctl -k -b -1` (needs a persistent journal).

> [!question]- 7. `systemd-analyze blame` shows a slow unit. Does that mean it delayed boot? How do you check?
> Not necessarily. Use `systemd-analyze critical-chain` to see the units that actually gated reaching the target.

> [!question]- 8. How do you load a module now, and make it load at every boot?
> `sudo modprobe NAME` now; add `NAME` to a file in `/etc/modules-load.d/`.

> [!question]- 9. Why prefer `modprobe` to `insmod`?
> `modprobe` resolves dependencies and honors `/etc/modprobe.d/` configuration. `insmod` loads one file and needs a full path.

> [!question]- 10. Does `blacklist usb-storage` stop the module from loading?
> Only from automatic hardware-driven loading. A manual `modprobe` or a dependency can still load it. Add `install usb-storage /bin/true`, and rebuild the initramfs if it's included there.

> [!question]- 11. How do you change a kernel parameter permanently?
> Put `key = value` in `/etc/sysctl.d/99-name.conf` and run `sudo sysctl --system`. `sysctl -w` is temporary.

> [!question]- 12. `sysctl -w net.bridge.bridge-nf-call-iptables=1` says "cannot stat". Why?
> The `br_netfilter` module isn't loaded, so the key doesn't exist. `modprobe br_netfilter` first and persist it.

> [!question]- 13. Your sysctl value is back to the old one after a reboot even though it's in `/etc/sysctl.d/`. What do you check?
> A later-sorting file overriding it, `tuned-adm active` (RHEL), cloud-init or packages that set it, and the `sysctl --system` output.

> [!question]- 14. You boot into an emergency shell with "Cannot find root device". What are your first steps?
> Check `/proc/cmdline` for `root=`, `ls /dev/disk/by-uuid`, assemble LVM/RAID, read `/run/initramfs/rdsosreport.txt` (RHEL); then boot an older kernel or a rescue ISO and rebuild the initramfs.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Kernel command-line options, Secure Boot and module signing, crash dumps, live patching, DKMS, and initramfs debugging.

### A1. Kernel command-line parameters worth knowing
Edit them with `grubby --update-kernel=ALL --args="…"` (RHEL) or `GRUB_CMDLINE_LINUX` in `/etc/default/grub` + `update-grub` (Ubuntu); see [[GRUB]].
| Parameter | Effect |
| :--- | :--- |
| `root=UUID=…` `ro` `rootflags=…` | Which device is `/`, and how it's mounted |
| `rd.lvm.lv=vg/lv`, `rd.luks.uuid=…`, `rd.md.uuid=…` | (dracut) Which LVM/LUKS/RAID to assemble early |
| `systemd.unit=rescue.target` / `emergency.target` / `multi-user.target` | Boot into a given target ([[systemd Targets]]) |
| `rd.break` (dracut) / `break=premount` (initramfs-tools) | Stop in the initramfs before mounting root (root-password reset, repairs) |
| `init=/bin/bash` | Replace systemd with a shell (last resort) |
| `rd.debug`, `rd.shell`, `systemd.log_level=debug`, `debug` | Verbose early boot |
| `quiet`, `splash` | Hide boot messages (remove them when troubleshooting) |
| `crashkernel=…` | Memory reserved for kdump |
| `modprobe.blacklist=mod`, `rd.driver.blacklist=mod` | Block a module at boot |
| `nomodeset` | Skip graphics mode-setting (fixes some black-screen boots) |
| `selinux=0` / `enforcing=0` (RHEL), `audit=0` | SELinux / audit switches |
| `net.ifnames=0 biosdevname=0` | Old-style `eth0` interface names |
| `mitigations=off` and similar | Performance vs security trade-offs (rarely appropriate) |

### A2. Secure Boot and signed modules
With Secure Boot, the kernel **only loads modules signed by a trusted key**. For out-of-tree modules, sign them and enroll your key as a **Machine Owner Key (MOK)**:
```bash
mokutil --sb-state                              # is Secure Boot on?
sudo mokutil --import /path/MOK.der             # queue a key; you confirm it on the next boot in the blue "MOK manager" screen
mokutil --list-enrolled | head
cat /proc/sys/kernel/tainted                    # non-zero: the kernel is "tainted" (e.g. out-of-tree or unsigned module loaded)
modinfo -F signer NAME                          # who signed this module
```
DKMS on Ubuntu can sign automatically with a generated MOK; on RHEL, use `kmodsign`/`sign-file` and the kernel's `kernel-devel` tools. The easy but wrong answer, "disable Secure Boot", weakens the boot chain.

### A3. Crash dumps with kdump
When the kernel panics, **kdump** boots a small "capture kernel" to save a memory dump for analysis (with the `crash` tool).
```bash
sudo dnf install kexec-tools                 # RHEL 9  (RHEL 10: kdump-utils; Ubuntu: apt install kdump-tools linux-crashdump)
sudo kdumpctl status                         # RHEL
cat /proc/cmdline | grep -o 'crashkernel=[^ ]*'
ls /var/crash                                # dumps land here (Ubuntu); RHEL: /var/crash/<host>-<date>/
sudo sysctl kernel.panic=10 kernel.sysrq=1   # auto-reboot after a panic; allow Magic SysRq
```
Magic SysRq (`echo b > /proc/sysrq-trigger` reboots immediately; **REISUB** sequence from a keyboard) is the emergency lever for hung machines. Also see `systemd-coredump` and `coredumpctl` for application crashes ([[Available Memory / Disk]]).

### A4. Live patching and kexec
- **kpatch** (RHEL) and **Canonical Livepatch** (Ubuntu Pro) apply security fixes to the running kernel without a reboot. They defer, but do not replace, the next reboot.
- **`kexec`** boots a new kernel directly from the running one, skipping firmware: `sudo systemctl kexec` after `kexec -l /boot/vmlinuz-… --initrd=… --reuse-cmdline`. It shortens reboot time on servers with slow firmware.

### A5. DKMS and out-of-tree drivers
```bash
dkms status                                  # modules DKMS manages and for which kernels they're built
sudo dkms autoinstall -k "$(uname -r)"       # build them for the running kernel
```
After a kernel update, DKMS rebuilds modules **if** the kernel headers are installed (`kernel-devel` on RHEL, `linux-headers-$(uname -r)` on Ubuntu). Missing headers are the usual reason a driver vanishes.

### A6. Customizing and debugging the initramfs
```bash
sudo lsinitrd -f etc/modprobe.d/ /boot/initramfs-$(uname -r).img      # see one directory inside (RHEL)
sudo dracut -f --add 'crypt lvm' --omit 'plymouth' ; sudo dracut --list-modules   # choose dracut modules
sudo unmkinitramfs /boot/initrd.img-$(uname -r) /tmp/initrd-extract   # unpack an Ubuntu initrd to inspect it
```
For custom early-boot logic, add a dracut module under `/usr/lib/dracut/modules.d/` or an `initramfs-tools` hook/script. Verify before rebooting: `lsinitrd | grep yourfile`. Remember that **kernel cmdline `rd.break`** is the fastest way to inspect the initramfs state live.

### A7. Kernel tunables beyond `sysctl`
- **`/sys`** (sysfs) holds per-device settings: `echo mq-deadline | sudo tee /sys/block/sda/queue/scheduler`; persist with a **udev rule** (`/etc/udev/rules.d/`), `tuned`, or a systemd unit/`tmpfiles.d` entry (`w /sys/kernel/mm/transparent_hugepage/enabled - - - - madvise`).
- **Transparent Huge Pages**, **I/O schedulers**, **CPU governors** (`cpupower`), and **cgroups** (see [[Process Priorities & Process Forking|Process Priorities & Forking]]) are common database/virtualization tuning points.
- **`tuned`** (RHEL) bundles sysctl, sysfs, and service settings into named profiles (`throughput-performance`, `virtual-guest`, `latency-performance`): `tuned-adm list`, `tuned-adm profile NAME`, `tuned-adm recommend`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Kernel version / cmdline | `uname -r` · `cat /proc/cmdline` |
| UEFI or BIOS? | `[ -d /sys/firmware/efi ] && echo UEFI` · `efibootmgr -v` · `mokutil --sb-state` |
| Installed kernels | RHEL `dnf list --installed 'kernel*'` · `grubby --default-kernel` / Ubuntu `dpkg -l 'linux-image-*'` |
| Reboot needed? | `needs-restarting -r` (RHEL) · `/var/run/reboot-required` (Ubuntu) |
| Kernel log | `sudo dmesg -T -l err,warn` · `journalctl -k -b` · `journalctl -k -b -1` |
| Boot timing | `systemd-analyze` · `blame` · `critical-chain` · `plot > boot.svg` |
| Rebuild initramfs | RHEL `sudo dracut -f` / Ubuntu `sudo update-initramfs -u` |
| Inspect initramfs | `lsinitrd FILE` (RHEL) · `lsinitramfs FILE` (Ubuntu) |
| List / inspect modules | `lsmod` · `modinfo MOD` · `modprobe --show-depends MOD` · `lspci -k` |
| Load / unload | `sudo modprobe MOD` · `sudo modprobe -r MOD` |
| Load at boot | `/etc/modules-load.d/NAME.conf` (one module per line) |
| Module options / block | `/etc/modprobe.d/NAME.conf`: `options MOD p=v` · `blacklist MOD` + `install MOD /bin/true` |
| Read / set a parameter | `sysctl KEY` · `sudo sysctl -w KEY=VALUE` |
| Persist a parameter | `/etc/sysctl.d/99-NAME.conf` → `sudo sysctl --system` |
| Boot target | `systemctl get-default` · `systemctl set-default multi-user.target` |
| Emergency info (RHEL) | `/run/initramfs/rdsosreport.txt` |
| Crash / hang tools | `kdumpctl status` · `sysctl kernel.panic=10` · Magic SysRq |

---

## Connections
- **Parent:** [[12 - Booting Linux]]
- **Sibling Sub-Nodes:** [[GRUB]], [[systemd Targets]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[11 - Disks and Filesystems]], [[16 - Containerization]]
