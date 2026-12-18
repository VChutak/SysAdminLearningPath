---
title: "systemd Targets"
parent: "[[12 - Booting Linux]]"
status: sub-node
difficulty: medium
tags: [devops, linux, rhcsa, linux-plus, systemd, targets, runlevels, rescue-mode, emergency-mode, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# `systemd` Targets (Replacing Legacy Runlevels, Boot Targets & Rescue/Emergency Recovery)

**Parent:** [[12 - Booting Linux]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> Modern `systemd` replaces the legacy SysVinit numeric **runlevels (`0`-`6`)** with flexible, dependency-driven **`.target` units** (`multi-user.target`, `graphical.target`, `rescue.target`, `emergency.target`). **RHCSA** and **CompTIA Linux+** both test whether you can **set the default boot target**, **switch targets at runtime**, **map runlevels to targets**, **boot into rescue/emergency mode from GRUB**, and **recover a server that drops into emergency mode** because of a bad `/etc/fstab` line (and, on RHEL, **reset a forgotten root password**).

> [!abstract] What you will be able to do after this note
> - Explain what a **target** is (a named synchronisation point that groups units) and how it differs from a runlevel
> - Read and change the **default target**, and **isolate** a target safely
> - Boot into **rescue** or **emergency** mode from the GRUB menu, on **RHEL** and **Ubuntu**
> - Recover from a broken **`/etc/fstab`**, a **locked root account**, and a **forgotten root password**
> - Understand **why** a boot hangs or stops in emergency mode (which target or unit failed)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Boot systems into different targets manually**, **change the default target**, **interrupt the boot process to gain access to a system** (root password reset with `rd.break`), manage services with `systemctl` |
> | **CompTIA Linux+ (XK0-006)** | **1.1** Basic Linux concepts; **2.5** systemd; **5.2** Hardware, storage and OS issues. Topics: System management: boot process, targets/runlevels, `systemctl isolate/set-default`, rescue mode, recovering from boot failures, GRUB |
> | **LPIC-1 (v5.0)** | **101.3** Change runlevels / boot targets and shutdown or reboot the system. Topics: `systemctl`, `telinit`, `runlevel`, `shutdown`, default target |
> | **LFCS** | Operations Deployment: Recover from hardware, operating system, or filesystem failures; Operations Deployment: Diagnose, identify, manage, and troubleshoot processes and services |

> [!warning] Exam tip
> Three commands to memorise: **`systemctl get-default` / `set-default TARGET`**, **`systemctl isolate TARGET`**, and the GRUB kernel-line option **`systemd.unit=rescue.target`** (or `emergency.target`). For lost root passwords on RHEL the answer is **`rd.break`**, followed by `mount -o remount,rw /sysroot`, `chroot /sysroot`, `passwd`, **`touch /.autorelabel`**.

---

## 0. Set Up a Practice Area

Use a **lab VM with console access** (VirtualBox/KVM/VMware window, or a cloud serial console). Boot-time exercises cannot be done safely over SSH, and a mistake can leave the machine unbootable, so **take a snapshot first**.
```bash
systemctl get-default                                   # what does this machine boot into?
systemctl list-units --type=target                      # which targets are active right now?
ls -l /etc/systemd/system/default.target                # symlink created by set-default (may not exist: then see /usr/lib/systemd/system/default.target)
ls -l /usr/lib/systemd/system/runlevel?.target          # the legacy runlevel names are just symlinks
sudo passwd root                                        # RHEL labs: give root a known password so rescue/emergency mode works (Ubuntu: see Section 5)
sudo cp /etc/fstab /root/fstab.good                     # ALWAYS keep a copy before experiments
```
Verified on a systemd 255 system: `runlevel0.target → poweroff.target`, `runlevel1 → rescue`, `runlevel2/3/4 → multi-user`, `runlevel5 → graphical`, `runlevel6 → reboot`.

---

## 1. `systemd` Targets vs. Legacy SysVinit Runlevels

> [!model] Mental model: targets are milestones on the way up
> A target is a named milestone that groups units: reaching `multi-user.target` means networking, logins and normal services are up. Targets build on each other, so the default target pulls in everything below it. `rescue.target` stops at a minimal system with local filesystems and a root shell; `emergency.target` gives you a shell with almost nothing started, for when even mounting fails.

```layers
title: How the normal targets stack (each pulls in the ones below)
graphical.target | display manager, desktop
multi-user.target | network, sshd, your services: the server default
basic.target | sockets, timers, paths
sysinit.target | mounts from fstab, swap, udev
```

A **target** is a unit that does nothing by itself: it **groups other units** and marks a **stage of the boot**. Units attach to targets with `WantedBy=multi-user.target` (set when you `systemctl enable` a service). Targets can be **reached in parallel** and combined, whereas runlevels were exclusive numbered states run by shell scripts.

| Legacy SysV runlevel | Modern `systemd` target unit | Operational state & purpose |
| :--- | :--- | :--- |
| **Runlevel `0`** | **`poweroff.target`** (`runlevel0.target`) | Stops all services, unmounts filesystems, powers off (`systemctl poweroff`) |
| **Runlevel `1` / `S`** | **`rescue.target`** (`runlevel1.target`) | **Single-user rescue:** runs basic system initialisation (`sysinit.target`, which **mounts local filesystems from `/etc/fstab`**), starts a root shell, and **does not start networking or normal services** |
| **Runlevel `2`, `3`, `4`** | **`multi-user.target`** (`runlevel2/3/4.target`) | **Standard server target:** full multi-user text environment with networking, SSH and daemons (no graphical login) |
| **Runlevel `5`** | **`graphical.target`** (`runlevel5.target`) | Everything in `multi-user.target` **plus** a display manager (GDM/SDDM) and desktop |
| **Runlevel `6`** | **`reboot.target`** (`runlevel6.target`) | Clean shutdown, then reboot (`systemctl reboot`) |
| *(No SysV equivalent)* | **`emergency.target`** | **Minimal emergency shell:** only the root filesystem (mounted **read-only**), no `/etc/fstab` mounts, almost no services: for corrupted filesystems or a `/etc/fstab` that blocks `rescue.target` |

Verified from the unit files: `rescue.target` has `Requires=sysinit.target rescue.service`, while `emergency.target` requires only `emergency.service`. That one line explains why emergency mode works when rescue mode fails: **rescue needs the local filesystems to mount, emergency needs nothing**.

### Other targets you will meet
| Target | Purpose |
| :--- | :--- |
| `default.target` | Alias (symlink) to the target the system boots into, usually `multi-user.target` or `graphical.target` |
| `sysinit.target` / `basic.target` | Early-boot stages: devices, swap, local mounts, then sockets, timers, paths |
| `local-fs.target` / `remote-fs.target` | All local / network filesystems from `fstab` are mounted. **A failed required local mount makes boot fall into emergency mode** |
| `network.target` / `network-online.target` | Network stack up / actually **has connectivity** (order services that need the network with `network-online.target` plus `Wants=`) |
| `sockets.target`, `timers.target`, `paths.target` | Groups of socket, timer and path units |
| `getty.target` | Login prompts on consoles |
| `shutdown.target`, `halt.target`, `reboot.target`, `poweroff.target` | Shutdown stages |
| `sleep.target`, `suspend.target`, `hibernate.target` | Power saving states |
| `cloud-init.target` (cloud images) | Waits for cloud-init to finish |

---

## 2. Managing Default & Runtime Targets (`systemctl get-default`, `set-default`, `isolate`)

```bash
# 1. Check which target the system boots into by default:
systemctl get-default
# Output: multi-user.target   (or graphical.target)

# 2. Change the persistent default boot target (updates the /etc/systemd/system/default.target symlink):
sudo systemctl set-default multi-user.target
sudo systemctl set-default graphical.target

# 3. Switch targets IMMEDIATELY in the live session without rebooting ('isolate'):
#    (isolate stops every unit NOT wanted by the target. Never isolate rescue.target or emergency.target over SSH!)
sudo systemctl isolate multi-user.target

# 4. List active targets and inspect what a target pulls in:
systemctl list-units --type=target
systemctl list-dependencies multi-user.target
```
More commands:
```bash
systemctl list-unit-files --type=target            # every target and whether it is static/enabled
systemctl list-dependencies --reverse sshd.service # which targets pull this service in?
systemctl cat rescue.target                        # the real unit file (Requires, After, AllowIsolate)
ls /etc/systemd/system/multi-user.target.wants/    # symlinks = services enabled for this target (what 'systemctl enable' creates)
systemctl rescue ; systemctl emergency             # shortcuts that isolate those targets (and warn all users)
systemctl default                                  # (re)start the default target: e.g. leave rescue mode
systemd-analyze                                    # how long did boot take (firmware, loader, kernel, userspace)?
systemd-analyze blame | head                       # slowest units
systemd-analyze critical-chain                     # the chain of units that determined the boot time
```
**Key ideas:**
- **`set-default`** is **persistent** (next boot), **`isolate`** is **immediate and temporary**. They are independent: isolating `multi-user.target` on a graphical machine does not change what it boots into next time.
- Only targets with **`AllowIsolate=yes`** can be isolated (check with `systemctl cat`).
- `systemctl start X.target` adds units; **`isolate`** also **stops everything that does not belong**.
- **One-off boot into another target:** add `systemd.unit=multi-user.target` on the GRUB kernel line (Section 3); it does not change the default.

> [!note] Rescue mode and networking
> - Booted into `rescue.target`, networking is **never started**; **isolating** it from a running system **stops** `sshd` and the network (that is the reason for the SSH warning below).
> - **`runlevel`** output can differ (`unknown` in containers or without `systemd-sysv`), see Section 6.

---

> [!lab] Lab `target-default`: Choose what the server boots into
> This server has no desktop. Make it boot into the text-mode target, and write in `/root/answers/target.txt` the target you would boot into to repair a broken `/etc/fstab`.
>
> ```bash
> lab setup target-default
> lab shell
> lab check target-default
> ```
>
> - [ ] Lab `target-default` passed

## 3. Booting Directly into `rescue.target` or `emergency.target` from GRUB2

Use this when the system does not boot normally, or when a task says "boot into rescue mode".

**RHEL / Rocky / Alma (GRUB2):**
1. Reboot and press **any key / `Esc`** at the GRUB menu to stop the countdown (on a VM hold `Shift` or press `Esc` early).
2. With the default kernel entry selected press **`e`** to edit.
3. Move to the end of the line starting with **`linux`** (`Ctrl+e` or arrow keys) and append, after a space:
```text
systemd.unit=rescue.target
```
   *(or **`systemd.unit=emergency.target`** if `/etc/fstab` is broken and `rescue.target` stops because a mount fails)*.
4. Press **`Ctrl+x`** (or `F10`) to boot **once** with the changed line. The change is **not saved**.
5. At `Give root password for maintenance (or press Control-D to continue)` enter the **root password**.

**Ubuntu:** the menu is hidden by default: hold **`Shift`** (BIOS) or press **`Esc`** (UEFI) right after the firmware screen. Choose **Advanced options for Ubuntu → ... (recovery mode)** for a menu with `root` (root shell), `fsck`, `network` and so on, or edit the entry with `e` and append `systemd.unit=rescue.target` (or `emergency.target`) to the `linux` line, exactly as above.

Other useful kernel-line options (all one-time, not saved): `systemd.unit=multi-user.target` (skip the graphical login), `single` or `1` (older alias for rescue), `systemd.debug-shell` (an extra root shell on `tty9`: useful but a security risk), `systemd.log_level=debug`, `rd.break` (RHEL initramfs shell, Section 4), `init=/bin/bash` (last resort: bypass systemd entirely; run `mount -o remount,rw /` first; reboot with `exec /sbin/init` or `reboot -f`), `nomodeset` (graphics problems), `enforcing=0` / `selinux=0` (diagnose SELinux problems; **temporary**).

> [!danger] The root password prompt: locked root accounts
> Rescue and emergency mode need to authenticate the **root user** (via `sulogin`). If **root has no password or is locked** (default on Ubuntu and on most cloud images), you see: *"Cannot open access to console, the root account is locked."* and cannot continue. Ways out:
> - **Ubuntu:** the **recovery mode** menu normally gives a root shell even with a locked root password.
> - **RHEL labs/exam:** set a root password in advance, or use **`rd.break`** (Section 4) to reset it.
> - **Cloud VMs:** attach the disk to another instance (Section 5).

---

## 4. Real-World Incident Playbook: Recovering from `/etc/fstab` Emergency Mode

One of the most common Linux outages: someone adds a typo to `/etc/fstab` (wrong UUID, wrong mount point, a detached cloud disk, a network share that is offline, a missing `nofail`) and reboots. The server stops at:
`You are in emergency mode. After logging in, type "journalctl -xb" to view system logs, "systemctl reboot" to reboot, or "exit" to continue bootup.`

**Why this happens:** each `fstab` line becomes a `.mount` unit that `local-fs.target` **requires**. If a required mount fails (and has no `nofail`), `local-fs.target` fails and systemd starts `emergency.target`.

### Exact recovery sequence
```bash
# 1. Enter the root password at the prompt, then see what failed:
systemctl --failed
journalctl -xb -p err --no-pager | less

# 2. The root filesystem is mounted READ-ONLY: remount it read-write:
mount -o remount,rw /

# 3. Fix or comment out the broken line in /etc/fstab, then verify:
vi /etc/fstab                         # or nano; comment the bad line with #, or add 'nofail', or correct the UUID
findmnt --verify --verbose            # checks fstab syntax, devices, filesystem types, mount points
systemctl daemon-reload               # regenerate the mount units from the edited fstab
mount -a                              # try to mount everything now; there must be no error

# 4. Prove the fix with a clean boot (recommended), or continue the current boot:
systemctl reboot                      # or: systemctl default   (or exit) to carry on without rebooting
```
**Finding the right UUID:** `lsblk -f`, `blkid`, `ls -l /dev/disk/by-uuid/`. Prefer **UUID** (or LABEL) over `/dev/sdb1`, which can change between boots.

**Robust `fstab` options** for non-essential or removable filesystems:
```text
UUID=3f6a...  /data    xfs   defaults,nofail,x-systemd.device-timeout=10s   0 0     # boot continues if the disk is missing
nas01:/export /mnt/nas nfs   _netdev,nofail,x-systemd.automount,noauto       0 0     # network share: mounted on first access
```

### RHEL root password reset (`rd.break`): RHCSA classic
1. At GRUB press `e`, append **`rd.break`** to the `linux` line, press `Ctrl+x`. You get a shell in the initramfs (no password asked).
2. Run:
```bash
mount -o remount,rw /sysroot       # the real root is mounted at /sysroot, read-only
chroot /sysroot                    # make it your root
passwd root                        # set the new password
touch /.autorelabel                # SELinux: files must be relabelled, or logins fail
exit                               # leave the chroot
exit                               # continue booting (first boot relabels: it can take minutes)
```
3. Log in with the new password. This works because **physical or console access = full control**: protect consoles and GRUB (see [[GRUB]]). On Ubuntu use the recovery menu's `root` shell, then `passwd root`.

---

## 5. What You Will Stumble Upon at Work

1. **Runlevel commands still exist as compatibility wrappers:** `runlevel` prints something like `N 3`/`N 5` (or `unknown` in containers and on systems without the SysV compatibility package); `sudo telinit 3` is forwarded to `systemctl isolate runlevel3.target` → `multi-user.target`. Use `systemctl` in scripts and on exams.
2. **Never `systemctl isolate rescue.target` (or `emergency.target`) over SSH:** isolating stops `sshd` and the network manager and **cuts you off** until someone uses the console (IPMI/iDRAC/iLO/virtual console/serial). Run them only from a console.
3. **Cloud VMs (AWS/GCP/Azure) have no monitor:**
   - Use the provider's **serial console** (EC2 Serial Console, GCP serial port, Azure Serial Console). Output on it needs a kernel console parameter such as `console=ttyS0,115200n8`, which most official cloud images already include, and **logging in needs a user with a password** (cloud images usually have none).
   - The **dependable fix** is to **stop the instance, detach the root volume, attach it to a helper instance**, mount it (`sudo mount -o nouuid /dev/xvdf1 /mnt/rescue` for XFS clones with duplicate UUIDs), fix `/etc/fstab` (`/mnt/rescue/etc/fstab`), unmount, re-attach, start.
   - Prevent the problem: add `nofail` to non-root mounts in `fstab`, test with `findmnt --verify` before every reboot.
4. **Default target on servers:** keep servers on **`multi-user.target`** (no graphical stack = less attack surface and RAM). Desktop-installed servers often boot `graphical.target`.
5. **Services that "do not start at boot":** they are not **enabled** (`systemctl enable`), or `WantedBy=` points to a target that is not reached. Check `systemctl list-dependencies multi-user.target`.
6. **Boot hangs for 90 seconds:** a unit waits for a device/network (`A start job is running for ...`). Use `systemd-analyze blame`, `critical-chain`, shorten with `x-systemd.device-timeout`, `nofail`, or fix the dependency.
7. **GRUB password and Secure Boot** restrict editing the kernel line (good security): you need the GRUB superuser password or the cloud/BMC console tools.
8. **`systemd.unit=` vs `systemctl set-default`:** one-time boot option vs persistent change. Exams often check **persistence**.
9. **Changing target in a container** is meaningless: containers have no boot targets of their own (a service manager may run, but not `rescue`).
10. **`isolate` kills your session processes** (logged-in desktops, non-service background jobs). Use it deliberately.
11. **After a rescue-mode fix, always reboot** to prove the machine boots unattended: many outages recur because the fix was never tested with a real boot.
12. **SELinux relabel after password resets or restores** (`/.autorelabel`); skipping it leaves the system unable to log in.

---

## 6. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default target (server install) | `multi-user.target` (Minimal / Server), `graphical.target` (Server with GUI, Workstation) | `multi-user.target` (Server), `graphical.target` (Desktop) |
| Show GRUB menu | `Esc`/any key (menu usually visible with timeout) | Hold `Shift` (BIOS) or press `Esc` (UEFI): menu hidden by default |
| Recovery menu entry | Rescue kernel entry (`rescue`) | **Advanced options → recovery mode** |
| Root login in rescue/emergency | Needs the **root password** (set during install) | Root usually **locked**; recovery mode gives a root shell, `sulogin` alone may refuse |
| Lost root password | `rd.break` + `chroot /sysroot` + `passwd` + `touch /.autorelabel` | Recovery mode → `root` shell → `mount -o remount,rw /` → `passwd` (or `passwd USER`) |
| MAC relabel needed | **SELinux**: `/.autorelabel` | No relabel (AppArmor) |
| GRUB config files | `/etc/default/grub`, `grub2-mkconfig -o /boot/grub2/grub.cfg` (BIOS **and** UEFI on RHEL 9/10; the EFI-partition file is only a stub, never overwrite it); `grubby` for kernel args | `/etc/default/grub`, `sudo update-grub` |
| Permanent kernel argument | `sudo grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"` | edit `GRUB_CMDLINE_LINUX`, then `update-grub` |
| `fstab` safety | `nofail`, `x-systemd.*`, `findmnt --verify` | same |
| Runlevel compatibility | `runlevel`, `telinit` provided by systemd | `runlevel`/`telinit` from `systemd-sysv` |

---

## 7. Legacy vs. Modern Patterns

| You'll see | Modern equivalent | Why |
| :--- | :--- | :--- |
| `init 3`, `init 5`, `telinit 1` | `systemctl isolate multi-user.target`, `graphical.target`, `rescue.target` | Native, dependency-aware |
| `/etc/inittab` (`id:3:initdefault:`) | `systemctl set-default multi-user.target` | Symlink, no inittab |
| `/etc/rc.d/rc3.d/` S/K scripts, `chkconfig` | Unit files and `systemctl enable` (symlinks in `*.target.wants/`) | Parallel startup, supervision |
| `single` on the kernel line | `systemd.unit=rescue.target` (or `1`/`single`) | Same effect, explicit |
| `service NAME start` | `systemctl start NAME` | Uniform tooling |
| `shutdown -h now`, `halt`, `reboot` | `systemctl poweroff / reboot` (the old commands still work as wrappers) | One interface |
| Editing GRUB files by hand | `grubby` (RHEL), `update-grub` (Ubuntu), configuration management | Consistent across kernels |
| Console-only recovery | Cloud serial consoles, rescue instances, cloud-init fixes, immutable infrastructure (re-create the VM from the image) | No physical access in the cloud |
| Hand-written `fstab` lines that block boot | `nofail`, `x-systemd.automount`, `x-systemd.device-timeout`, systemd `.mount` units | Boot continues when optional storage is missing |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Isolating `rescue.target`/`emergency.target` over SSH**, losing remote access.
> 2. Confusing **`set-default`** (persistent) with **`isolate`** (immediate, temporary).
> 3. **Editing `/etc/fstab` and rebooting without `mount -a`/`findmnt --verify`.**
> 4. Forgetting that emergency mode mounts `/` **read-only** and trying to edit files (`mount -o remount,rw /` first).
> 5. Forgetting `systemctl daemon-reload` after changing `fstab`.
> 6. Not knowing the **root password** (or that root is locked) before needing rescue mode.
> 7. Using `/dev/sdX` names in `fstab` instead of UUIDs.
> 8. Forgetting `touch /.autorelabel` after `rd.break` (RHEL).
> 9. Expecting a GRUB edit (`e`) to persist: it applies to **one boot only**.
> 10. Setting the default target to `rescue.target` or `emergency.target`, producing a machine that always boots to a shell.
> 11. Disabling or masking `local-fs.target`/`sysinit.target` dependencies "to speed up boot".

---

## 9. Hands-On Certification Checklist

- [ ] Run `systemctl get-default`, switch between `multi-user.target` and `graphical.target` with `sudo systemctl set-default`, and inspect the `/etc/systemd/system/default.target` symlink with `ls -l`; reboot to confirm
- [ ] Use `systemctl isolate multi-user.target` from a console on a graphical VM, then `systemctl isolate graphical.target` to return; note the default did not change
- [ ] Boot a lab VM into **`systemd.unit=rescue.target`** through GRUB2, enter the root password, check `findmnt`, and continue with `systemctl default`
- [ ] Boot into **`systemd.unit=emergency.target`**, notice `/` is read-only (`findmnt /`), remount it read-write, and exit
- [ ] Simulate a broken `/etc/fstab` entry (wrong UUID) in a lab VM, reboot into **emergency mode**, read `systemctl --failed` and `journalctl -xb -p err`, remount `/` read-write, fix `fstab`, verify with `findmnt --verify` and `mount -a`, and **reboot cleanly**
- [ ] Add `nofail` to a non-essential mount, remove the disk, and confirm the VM still boots
- [ ] **RHEL:** reset the root password with `rd.break` (including `/.autorelabel`) and log in
- [ ] **Ubuntu:** reach a root shell through **Advanced options → recovery mode**
- [ ] Map every runlevel 0-6 to its target with `ls -l /usr/lib/systemd/system/runlevel*.target`
- [ ] Use `systemd-analyze blame` and `systemd-analyze critical-chain` and explain the slowest unit
- [ ] Make a permanent kernel argument change (`grubby` on RHEL, `update-grub` on Ubuntu) and verify in `cat /proc/cmdline`

---

## 10. Self-Check Questions

> [!question]- 1. How do you set the default boot target to text mode permanently, and what changes on disk?
> `sudo systemctl set-default multi-user.target`: the `/etc/systemd/system/default.target` symlink now points to `multi-user.target`.

> [!question]- 2. What is the difference between `set-default` and `isolate`?
> `set-default` changes what the system boots into next time; `isolate` changes the running system now by starting the target's units and stopping everything else.

> [!question]- 3. Which targets correspond to runlevels 1, 3, 5 and 6?
> `rescue.target`, `multi-user.target`, `graphical.target`, `reboot.target`.

> [!question]- 4. How do you boot a system into rescue mode once from GRUB?
> Press `e` on the entry, append `systemd.unit=rescue.target` to the `linux` line, and press `Ctrl+x`.

> [!question]- 5. What is the difference between `rescue.target` and `emergency.target`?
> Rescue runs `sysinit.target` and mounts the local filesystems (needs `fstab` to work); emergency starts only an emergency shell with `/` read-only and nothing else.

> [!question]- 6. Why does a typo in `/etc/fstab` stop the boot in emergency mode?
> A required `.mount` unit failed, so `local-fs.target` failed, and systemd falls back to `emergency.target`.

> [!question]- 7. In emergency mode you cannot save changes to `fstab`. Why?
> `/` is mounted read-only; run `mount -o remount,rw /` first.

> [!question]- 8. How do you check an `fstab` before rebooting?
> `findmnt --verify` (static check), then `systemctl daemon-reload` and `mount -a` (real mount test).

> [!question]- 9. What are the steps to reset the root password on RHEL?
> `rd.break` on the kernel line, `mount -o remount,rw /sysroot`, `chroot /sysroot`, `passwd root`, `touch /.autorelabel`, `exit`, `exit`.

> [!question]- 10. Why must you never `systemctl isolate rescue.target` over SSH?
> It stops `sshd` and networking, so your session dies and you cannot log back in without console access.

> [!question]- 11. How do you boot once into text mode without changing the default?
> Add `systemd.unit=multi-user.target` to the kernel line in GRUB for that boot.

---

## 11. Advanced (Read After You're Comfortable With Sections 1-10)

> [!info] This section is optional for now
> Writing targets, ordering, and boot analysis.

### A1. Create a custom target
```ini
# /etc/systemd/system/maintenance.target
[Unit]
Description=Maintenance mode (SSH + networking only)
Requires=multi-user.target
Conflicts=graphical.target
After=multi-user.target
AllowIsolate=yes
```
```bash
sudo systemctl daemon-reload
sudo systemctl isolate maintenance.target          # careful: still run from a console during tests
```
Attach services with `WantedBy=maintenance.target` or `systemctl add-wants maintenance.target UNIT`.

### A2. Ordering vs dependency
`Wants=`/`Requires=` decide **whether** a unit is pulled in; `After=`/`Before=` decide **order**. A target usually `Requires`/`Wants` its members and the members use `WantedBy=`. `Conflicts=` makes starting one stop the other (that is how `rescue.target` and `multi-user.target` exclude each other). Inspect with `systemctl list-dependencies --all TARGET` and `systemd-analyze dot | dot -Tsvg > boot.svg` (Graphviz).

### A3. Temporary vs persistent kernel command line
```bash
cat /proc/cmdline                                       # what this boot used
sudo grubby --info=ALL ; sudo grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"     # RHEL, persistent
sudo grubby --update-kernel=ALL --remove-args="rhgb quiet"
# Ubuntu: edit GRUB_CMDLINE_LINUX in /etc/default/grub, then:  sudo update-grub
```

### A4. Debugging a stuck boot
`systemd.log_level=debug systemd.log_target=console` on the kernel line, `systemd.debug-shell=1` (root shell on tty9), `journalctl -b -1 -p err` after reboot (if the journal is persistent: see [[System Logging|System Logging (rsyslog & journald)]]), `systemctl list-jobs` (what is still running or waiting while the boot hangs), `systemd-analyze verify UNIT`.

### A5. initramfs and early boot
`rd.break` has variants: `rd.break=pre-mount`, `pre-pivot`, `cmdline`. If the **initramfs** cannot find the root filesystem you land in a `dracut` emergency shell (RHEL) or `initramfs` (BusyBox, Ubuntu): check `lsblk`, `blkid`, kernel and `root=` argument, missing drivers. Rebuild with `dracut -f` (RHEL) or `update-initramfs -u` (Ubuntu). More in [[Boot Sequence & Kernel]].

### A6. Immutable and cloud-native approach
Instead of repairing, many teams **replace** the broken VM from a known-good image (autoscaling, Terraform) and keep logs/data on separate volumes. Use rescue skills for pets (single critical servers) and as a way to collect evidence before destroying an instance.

### A7. Related power targets and shutdown behaviour
`systemctl reboot --firmware-setup` (reboot into UEFI setup), `systemctl kexec`, `systemctl suspend`, scheduled `shutdown +10 "message"`, `systemctl list-jobs`, and why `poweroff` can hang (a unit with `TimeoutStopSec` waiting; check `journalctl -b -1` after the next boot).

---

## Quick Cheat Sheet

| Goal | Command / option |
| :--- | :--- |
| Show / set default | `systemctl get-default` · `sudo systemctl set-default multi-user.target` |
| Change now | `sudo systemctl isolate TARGET` · `systemctl rescue` · `systemctl emergency` |
| List targets | `systemctl list-units --type=target` · `systemctl list-unit-files --type=target` |
| What a target contains | `systemctl list-dependencies TARGET` · `systemctl cat TARGET` |
| Runlevel map | 0 poweroff · 1 rescue · 2-4 multi-user · 5 graphical · 6 reboot |
| One-time boot target | GRUB `e` → append `systemd.unit=rescue.target` → `Ctrl+x` |
| Emergency target | `systemd.unit=emergency.target` (root read-only, almost nothing started) |
| Remount root rw | `mount -o remount,rw /` |
| Check fstab | `findmnt --verify` · `systemctl daemon-reload` · `mount -a` |
| Failed units / errors | `systemctl --failed` · `journalctl -xb -p err` |
| Leave rescue mode | `systemctl default` · `exit` · `systemctl reboot` |
| RHEL root reset | `rd.break` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd` → `touch /.autorelabel` |
| Boot time analysis | `systemd-analyze` · `systemd-analyze blame` · `systemd-analyze critical-chain` |
| Persistent kernel arg | RHEL `grubby --update-kernel=ALL --args=...` · Ubuntu edit `/etc/default/grub` + `update-grub` |
| Optional mounts | `nofail,x-systemd.device-timeout=10s` in `/etc/fstab` |

---

## Connections
- **Parent:** [[12 - Booting Linux]]
- **Sibling Sub-Nodes:** [[Boot Sequence & Kernel]], [[GRUB]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[Mounts]], [[15 - Troubleshooting]]
