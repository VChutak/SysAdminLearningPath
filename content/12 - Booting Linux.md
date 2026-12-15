---
title: "12 - Booting Linux"
parent: "[[Linux Roadmap]]"
order: 12
status: core-concept
tags: [devops, linux, boot, grub, kernel, initramfs, systemd, dmesg]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Explain each stage of the Linux boot, and recover a server that will not boot after a kernel, fstab or bootloader problem."
---

# 12 - Booting Linux

**Parent:** [[Linux Roadmap]] | **Previous:** [[11 - Disks and Filesystems]] | **Next:** [[13 - Networking|13 - Networking]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> When a Linux server fails to boot after a kernel upgrade, corrupted `/etc/fstab`, or cloud instance resize, understanding the **6-stage Linux boot pipeline**, **GRUB2 boot loader**, **`initramfs`**, and **kernel/boot logs (`dmesg`, `journalctl -b`)** lets you recover unbootable machines via serial console or rescue mode instead of rebuilding from scratch.

> [!tip] RHCSA (RHEL 10) boot tasks in this spine
> - **Interrupt the boot process to gain access** (root password reset with `rd.break` + `touch /.autorelabel`): [[GRUB]] section 6
> - **Boot into a specific target manually**, and change the **default target**: [[systemd Targets]]
> - **Modify the system bootloader** (kernel arguments, default kernel, timeout) with `grubby` and `/etc/default/grub`: [[GRUB]] sections 3-4
> - Boot, reboot and shut down normally; read boot logs: [[Boot Sequence & Kernel]]

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[GRUB]]: Explain GRUB's role in the boot process, and how RHEL (BLS entries) differs from Ubuntu
1. [[Boot Sequence & Kernel]]: Describe the boot path (firmware → bootloader → kernel → initramfs → systemd → target) and say **what breaks at each stage**
1. [[systemd Targets]]: Explain what a **target** is (a named synchronisation point that groups units) and how it differs from a runlevel
1. [[Kernel Modules, sysctl & initramfs]]: Boot Sequence & Kernel covers the high-level sequence from power-on to a running system
1. [[X11, Wayland & Desktops]]: Explain the X11 model, `DISPLAY`, and why the X *server* runs on the machine with the screen

## 1. The 6-Stage Linux Boot Sequence

```
  1. Power-On / Firmware (BIOS or UEFI)
        │  Runs POST hardware checks & locates EFI System Partition (/boot/efi) or MBR
        ▼
  2. Boot Loader (GRUB2 — /boot/grub/grub.cfg)
        │  Presents kernel menu & loads compressed vmlinuz + initramfs into RAM
        ▼
  3. Linux Kernel Initialization (vmlinuz)
        │  Initializes CPU, memory, PCI/NVMe drivers & mounts initramfs as temporary root
        ▼
  4. Initial RAM Filesystem (initramfs / initrd)
        │  Loads storage/LVM/RAID/NVMe kernel modules needed to mount the real '/' filesystem
        ▼
  5. Init System (systemd — PID 1)
        │  Mounts /etc/fstab, starts networking, SSH, and all enabled target units
        ▼
  6. Target State Reached (multi-user.target / graphical.target)
```

---

## 2. Boot Loaders (`GRUB2`) & Kernel Parameters

**GRUB2** (*Grand Unified Bootloader*) is the standard Linux boot loader. Never edit `/boot/grub/grub.cfg` directly—it is auto-generated from `/etc/default/grub` and `/etc/grub.d/`:

```bash
# View GRUB defaults (timeout, default kernel, kernel boot parameters)
cat /etc/default/grub
# Example line:
# GRUB_CMDLINE_LINUX="console=tty0 console=ttyS0,115200n8 net.ifnames=0"

# Regenerate grub.cfg safely after editing /etc/default/grub:
sudo update-grub                                      # Ubuntu
sudo grub2-mkconfig -o /boot/grub2/grub.cfg           # RHEL (menu settings such as GRUB_TIMEOUT)

# RHEL 9/10: kernel arguments live in per-kernel BLS entries, so change them with grubby:
sudo grubby --update-kernel=ALL --args="console=ttyS0,115200n8"
sudo grubby --info=ALL
```

### Emergency Single-User / Rescue Recovery via GRUB
Interrupt the GRUB menu on the VM serial/VNC console and press **`e`** to edit the kernel boot entry for one boot. Then pick the right option for the problem:

| Problem | Append to the `linux` line | Then |
| :--- | :--- | :--- |
| Broken `/etc/fstab` (you know the root password) | `systemd.unit=emergency.target` | Log in as root, `mount -o remount,rw /`, fix fstab, `systemctl daemon-reload`, `mount -a`, `systemctl default` or reboot |
| A service breaks normal boot | `systemd.unit=rescue.target` | Log in as root, `systemctl disable --now BROKEN`, `systemctl default` |
| **Lost root password** (RHEL) | `rd.break` | `mount -o remount,rw /sysroot`, `chroot /sysroot`, `passwd root`, `touch /.autorelabel`, `exit` twice |
| Lost password (Ubuntu, or no dracut) | `init=/bin/bash` (and `rw`) | `passwd USER`, `sync`, `exec /sbin/init` |

Rescue and emergency targets ask for the **root password**, so they don't help when it's lost. Full details in [[GRUB]] and [[systemd Targets]].

---

## 3. Inspecting Boot & Kernel Logs (`dmesg`, `journalctl -b`, `systemd-analyze`)

| Command | What It Diagnoses |
| :--- | :--- |
| **`dmesg -T --level=err,warn`** | Kernel ring buffer messages with human-readable timestamps (hardware errors, NVMe timeouts, OOM killer events) |
| **`journalctl -b`** | All systemd & service logs from the **current boot** (`journalctl -b -1` shows logs from the **previous boot** right before a crash!) |
| **`systemd-analyze`** | Measures exact kernel vs. userspace boot duration (`Startup finished in 1.8s (kernel) + 6.4s (userspace)`) |
| **`systemd-analyze blame`** | Ranks every systemd service by how many seconds it took to start during boot |
| **`uname -r`** | Displays the currently booted Linux kernel version (`6.8.0-48-generic`) |

---

## 4. Hands-On Checklist
- [ ] Run `systemd-analyze` and `systemd-analyze blame` on a Linux VM to identify the slowest-starting boot services
- [ ] Inspect kernel ring buffer messages with `sudo dmesg -T | head -n 30` and view previous-boot logs with `sudo journalctl -b -1`
- [ ] Inspect `/boot` (`vmlinuz-*`, `initrd.img-*`) and `/etc/default/grub` to trace which kernel image boots by default

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[11 - Disks and Filesystems]] | **Next:** [[13 - Networking|13 - Networking]]
- **Related Notes:** [[09 - Service Management (systemd)]], [[11 - Disks and Filesystems]]
