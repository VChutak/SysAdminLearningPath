---
title: "GRUB"
parent: "[[12 - Booting Linux]]"
status: sub-node
difficulty: hard
aliases:
  - "GRUB2"
  - "GRUB2 Bootloader"
  - "GRUB2 Bootloader (grub.cfg, grubby, update-grub & Lost root Password Recovery)"
tags: [devops, linux, rhcsa, linux-plus, grub, grub2, grubby, bootloader, root-password-reset, selinux, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# GRUB2 Bootloader (`grub.cfg`, `grubby`, `update-grub` & Lost `root` Password Recovery)

**Parent:** [[12 - Booting Linux]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> **GRUB2** (GRand Unified Bootloader, version 2) is the program that runs right after the firmware (UEFI or BIOS). It shows the boot menu, loads the **Linux kernel** and the **initramfs** into memory, and passes the **kernel command line** (boot options) to the kernel. As an admin you need to: change kernel options safely (**`grubby`** on RHEL, **`/etc/default/grub` + `update-grub`** on Ubuntu), choose which kernel boots, **edit the boot entry once** at the menu (for rescue and troubleshooting), and **reset a lost root password**. That last skill is a classic RHCSA task: practice it until it's automatic.

> [!abstract] What you will be able to do after this note
> - Explain GRUB's role in the boot process, and how RHEL (BLS entries) differs from Ubuntu
> - Find GRUB's files for **BIOS and UEFI** systems on both distros, and know which ones you must **never** edit
> - Change kernel boot options **permanently** (`grubby` / `update-grub`) and **for one boot** (the `e` key)
> - Choose the default kernel, and boot an older one when a new kernel fails
> - **Reset the root password** on RHEL (`rd.break` + `/.autorelabel`) and Ubuntu (`init=/bin/bash`)
> - Boot into rescue/emergency targets from GRUB, and know why they don't help with a lost password
> - Protect GRUB with a password, and know what to do when GRUB itself is broken

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Interrupt the boot process in order to gain access to a system* (root password reset); *boot systems into different targets manually*; **Modify the system bootloader** (RHEL 10 objective: kernel arguments and default kernel with `grubby`, GRUB timeout and settings) |
> | **CompTIA Linux+ (XK0-006)** | **1.1** Basic Linux concepts; **5.2** Hardware, storage and OS issues. Topics: System Management: boot process, bootloaders, kernel parameters, GRUB configuration |
> | **LPIC-1 (v5.0)** | **101.2** Boot the system; **102.2** Install a boot manager. Topics: GRUB 2 configuration, `grub-install`, `grub-mkconfig`, kernel parameters at boot; GRUB Legacy awareness |
> | **LFCS** | Operations Deployment: Configure kernel parameters, persistent and non-persistent; Operations Deployment: Recover from hardware, operating system, or filesystem failures |

> [!warning] Exam tip
> If the RHCSA requires a root password reset, everything else may depend on it, and a mistake (skipping **`touch /.autorelabel`**) leaves you unable to log in. The exam content is under NDA and changes, so don't assume a fixed task order: just be able to do it **fast and correctly** from memory.

> [!danger] Lab safety
> **Take a VM snapshot** before every exercise in this note. A broken GRUB config or a wrong kernel option can make a system unbootable. On cloud VMs, know how to reach the **serial console** first. Never practice on a server you care about.

---

## 1. Where GRUB Fits in the Boot Process

> [!model] Mental model: edit the source, then regenerate
> GRUB reads a generated configuration, so the files you edit are not the ones it reads. On Ubuntu you change `/etc/default/grub` and run `update-grub` to rebuild `grub.cfg`. On RHEL each kernel has its own Boot Loader Specification entry in `/boot/loader/entries/`, and `grubby` edits them. Pressing `e` at the menu changes one boot only, which is exactly what you want for rescue work.

```flow
title: Making a kernel option permanent
/etc/default/grub or grubby | Ubuntu edits the file, RHEL runs grubby
-> update-grub on Ubuntu; grubby writes directly
grub.cfg and /boot/loader/entries/ | what GRUB reads
-> next boot
kernel command line | check with cat /proc/cmdline
```

```text
 Power on
   │
   ▼
 Firmware (UEFI or legacy BIOS)  ── finds the boot loader on disk (EFI partition / MBR)
   │       (UEFI + Secure Boot: shim → signed GRUB)
   ▼
 GRUB2  ── shows the menu, reads its config, loads:
   │        • the kernel        /boot/vmlinuz-<version>
   │        • the initramfs     /boot/initramfs-<version>.img (RHEL) · /boot/initrd.img-<version> (Ubuntu)
   │        • the kernel command line (root=..., ro, quiet, ...)
   ▼
 Kernel  ── starts, mounts the initramfs, which finds and mounts the real root filesystem
   ▼
 systemd (PID 1)  ── starts services up to the default target (multi-user / graphical)
```
The full sequence is covered in [[Boot Sequence & Kernel]], and targets in [[systemd Targets]].

```bash
cat /proc/cmdline                  # the kernel command line THIS boot used
uname -r                           # the running kernel
[ -d /sys/firmware/efi ] && echo UEFI || echo BIOS    # how this system booted
ls /boot                           # kernels, initramfs images, grub directory
```

---

## 2. GRUB2 Files: What to Edit and What Never to Touch

> [!danger] Never edit `grub.cfg` directly
> `grub.cfg` is **generated**. Kernel updates and `grub2-mkconfig`/`update-grub` overwrite it, and the file says so at the top (`DO NOT EDIT THIS FILE`). Change settings through the tools below.

| Component | RHEL 9/10, Rocky, Alma | Ubuntu/Debian |
| :--- | :--- | :--- |
| **Admin settings** | **`/etc/default/grub`** | **`/etc/default/grub`** (and drop-ins in `/etc/default/grub.d/*.cfg`) |
| Menu-building scripts | `/etc/grub.d/` (`10_linux`, `40_custom`, …) | `/etc/grub.d/` |
| **Generated config** | **`/boot/grub2/grub.cfg`** (BIOS **and**, on RHEL 9+, UEFI) | **`/boot/grub/grub.cfg`** |
| UEFI EFI-partition config | `/boot/efi/EFI/redhat/grub.cfg`: on **RHEL 9+ a small stub** that loads `/boot/grub2/grub.cfg` (on RHEL 8 it was the full config) | `/boot/efi/EFI/ubuntu/grub.cfg`: a stub that loads `/boot/grub/grub.cfg` |
| **Per-kernel boot entries** | **`/boot/loader/entries/*.conf`** (Boot Loader Specification, **BLS**): one file per installed kernel | Not used: menu entries live inside `grub.cfg` |
| Saved state (default entry, etc.) | `/boot/grub2/grubenv` (`grub2-editenv list`) | `/boot/grub/grubenv` (`grub-editenv list`) |
| **Main tool** | **`grubby`** | **`update-grub`** (= `grub-mkconfig -o /boot/grub/grub.cfg`) |
| Regenerate the menu manually | `sudo grub2-mkconfig -o /boot/grub2/grub.cfg` | `sudo update-grub` |

> [!warning] RHEL 9/10 + UEFI: generate into `/boot/grub2/grub.cfg`, never into the EFI stub
> Older guides (written for RHEL 7/8) say `grub2-mkconfig -o /boot/efi/EFI/redhat/grub.cfg` for UEFI systems. On **RHEL 9+**, that **overwrites the stub** with a full config, and the system may stop booting. On RHEL 9+, always use `-o /boot/grub2/grub.cfg`, or better, use `grubby` and don't regenerate at all.

### What a BLS entry looks like (RHEL)

```bash
sudo ls /boot/loader/entries/
sudo cat /boot/loader/entries/*$(uname -r).conf
```
```text
title Red Hat Enterprise Linux (6.12.0-55.el10.x86_64) 10.0
version 6.12.0-55.el10.x86_64
linux /vmlinuz-6.12.0-55.el10.x86_64
initrd /initramfs-6.12.0-55.el10.x86_64.img
options root=/dev/mapper/rhel-root ro crashkernel=1G-4G:192M,4G-64G:256M rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap rhgb quiet
grub_users $grub_users
grub_arg --unrestricted
grub_class rhel
```
(Example from a RHEL 10.0 layout; a RHEL 9 entry looks the same with a `5.14.0-…el9` kernel. Your options line will differ.) Each installed kernel gets its own file, created by `kernel-install` when the kernel package is installed. `grubby` edits these files.

### Common `/etc/default/grub` settings

```ini
# RHEL example
GRUB_TIMEOUT=5
GRUB_DISTRIBUTOR="$(sed 's, release .*$,,g' /etc/system-release)"
GRUB_DEFAULT=saved
GRUB_DISABLE_SUBMENU=true
GRUB_TERMINAL_OUTPUT="console"
GRUB_CMDLINE_LINUX="crashkernel=1G-4G:192M,4G-64G:256M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap rhgb quiet"
GRUB_DISABLE_RECOVERY="true"
GRUB_ENABLE_BLSCFG=true
```
```ini
# Ubuntu example
GRUB_DEFAULT=0
GRUB_TIMEOUT_STYLE=hidden
GRUB_TIMEOUT=0
GRUB_DISTRIBUTOR=`( . /etc/os-release; echo ${NAME:-Ubuntu} ) 2>/dev/null || echo Ubuntu`
GRUB_CMDLINE_LINUX_DEFAULT="quiet splash"
GRUB_CMDLINE_LINUX=""
```

| Setting | Meaning |
| :--- | :--- |
| `GRUB_TIMEOUT` | Seconds the menu waits (0 = boot immediately) |
| `GRUB_TIMEOUT_STYLE` | Ubuntu: `hidden` (no menu unless you press a key), `menu`, `countdown` |
| `GRUB_DEFAULT` | `0` = the first entry, `saved` = the last one chosen with `grub2-set-default`/`grubby --set-default`, or an entry title |
| **`GRUB_CMDLINE_LINUX`** | Kernel options for **all** entries (including recovery) |
| `GRUB_CMDLINE_LINUX_DEFAULT` | Ubuntu: options for **normal** entries only (not recovery), e.g. `quiet splash` |
| `GRUB_DISABLE_RECOVERY` | Hide the "recovery mode" entries |
| `GRUB_ENABLE_BLSCFG` | RHEL: use BLS entries (`true` by default) |

---

## 3. Changing Kernel Boot Options

### 3.1 RHEL / Alma / Rocky: `grubby` (the supported way)

```bash
sudo grubby --info=ALL                              # every entry: index, kernel, args, root, initrd, title
sudo grubby --info=DEFAULT
sudo grubby --default-kernel                        # path of the default kernel
sudo grubby --default-index                         # its index (0 = first)

sudo grubby --update-kernel=ALL --args="console=ttyS0,115200n8"    # ADD an option to all kernels
sudo grubby --update-kernel=ALL --remove-args="rhgb quiet"         # REMOVE options (see boot messages)
sudo grubby --update-kernel=DEFAULT --args="audit=1"               # only the default kernel
sudo grubby --update-kernel=/boot/vmlinuz-$(uname -r) --args="..."  # one specific kernel
```
Changes apply at the **next boot**. Verify afterwards with `cat /proc/cmdline`.

> [!warning] The BLS trap: `/etc/default/grub` alone doesn't update existing kernels
> With BLS, each kernel's options live in its own `/boot/loader/entries/*.conf` file. Editing `GRUB_CMDLINE_LINUX` in `/etc/default/grub` and running `grub2-mkconfig` does **not** reliably change those existing entries (on RHEL 9.3+ only with `grub2-mkconfig --update-bls-cmdline`). `/etc/default/grub` matters for kernels installed **later**. **Use `grubby --update-kernel=ALL`.** It updates the existing entries, and `--update-kernel=ALL` also keeps the default for future kernels in sync. Then check both: `grubby --info=ALL` and `grep CMDLINE /etc/default/grub`.

### 3.1.1 Exam-style bootloader tasks (RHEL 10: *Modify the system bootloader*)

Kernel arguments and the default kernel go through `grubby`. Menu settings such as the **timeout** live only in `/etc/default/grub`, so for those you regenerate the config:
```bash
# "Set the GRUB menu timeout to 10 seconds"
sudo sed -i 's/^GRUB_TIMEOUT=.*/GRUB_TIMEOUT=10/' /etc/default/grub
sudo grub2-mkconfig -o /boot/grub2/grub.cfg       # BIOS and UEFI alike on RHEL 9/10
grep -m1 'set timeout' /boot/grub2/grub.cfg       # check

# "Add the kernel argument X to every kernel, now and for future kernels"
sudo grubby --update-kernel=ALL --args="X"
sudo grubby --info=ALL | grep -E '^(kernel|args)'

# "Make kernel V the default"
sudo grubby --set-default=/boot/vmlinuz-V && sudo grubby --default-kernel
```
Reboot and confirm with `cat /proc/cmdline` and `uname -r`, since the exam checks the system as it boots.

### 3.2 Ubuntu: edit `/etc/default/grub`, then `update-grub`

```bash
sudoedit /etc/default/grub
#   GRUB_CMDLINE_LINUX_DEFAULT="quiet splash console=ttyS0,115200n8"
sudo update-grub                            # regenerates /boot/grub/grub.cfg
grep -m3 'linux\s*/boot' /boot/grub/grub.cfg   # check that the option is in the generated entries
sudo reboot
cat /proc/cmdline
```
A drop-in like `/etc/default/grub.d/50-console.cfg` (containing `GRUB_CMDLINE_LINUX_DEFAULT="$GRUB_CMDLINE_LINUX_DEFAULT console=ttyS0"`) keeps your change separate from the vendor file. Cloud images already use this.

### 3.3 Useful kernel options

| Option | Effect | Typical use |
| :--- | :--- | :--- |
| `quiet` / `rhgb` / `splash` | Hide boot messages / graphical boot screen | Remove them to **see** what happens during boot |
| `ro` / `rw` | Mount root read-only at first (normal: `ro`, fsck then remount) / read-write | `rw` with `init=/bin/bash` |
| `root=…` | The root filesystem device | Set by the installer; don't change casually |
| `rd.lvm.lv=`, `rd.luks.uuid=` | Which LVM volumes / encrypted disks the initramfs activates | Storage changes |
| **`systemd.unit=rescue.target`** / `emergency.target` / `multi-user.target` | Boot into that target **once** (see [[systemd Targets]]) | Maintenance, broken services, broken fstab |
| `single`, `1`, `s` | Old-style single-user (mapped to `rescue.target`) | Legacy docs |
| **`rd.break`** | Stop in the initramfs before switching to the real root (RHEL) | **Root password reset** |
| **`init=/bin/bash`** | Run bash instead of systemd as PID 1 | Password reset (Ubuntu, fallback on RHEL) |
| `console=tty0 console=ttyS0,115200n8` | Where kernel and shell output go (the **last** one listed gets the interactive console) | Serial consoles, cloud VMs |
| `nomodeset` | Don't load graphics drivers' mode setting | Black screen at boot (desktops) |
| `systemd.log_level=debug` / `rd.debug` | Verbose systemd / initramfs logging | Debugging boot |
| `crashkernel=…` | Reserve memory for kdump | RHEL default |
| `enforcing=0` / `selinux=0` | SELinux permissive / **disabled** | Short-term troubleshooting only; `selinux=0` requires a full relabel later |
| `audit=1` | Enable auditing from very early boot | Security baselines (CIS) |
| `ipv6.disable=1` | Disable IPv6 | When policy requires it |
| `net.ifnames=0` | Old-style `eth0` interface names | Legacy configs |
| `fips=1` | FIPS mode. RHEL 9: `fips-mode-setup --enable`. RHEL 10 removed `fips-mode-setup`: FIPS mode must be chosen at **installation** (boot the installer with `fips=1`) | Regulated environments |

---

> [!lab] Lab `grub-cmdline`: Add a kernel parameter and boot menu timeout [VM]
> Add `audit_backlog_limit=8192` to the kernel command line of every kernel, including future ones, and make the boot menu wait 5 seconds. Regenerate the boot configuration the way your distribution expects.
>
> Needs the full VM: containers have no bootloader or initramfs. Works on both VMs (`LAB_MACHINE=rhel` for AlmaLinux).
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup grub-cmdline
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check grub-cmdline
> ```
>
> - [ ] Lab `grub-cmdline` passed

## 4. Choosing the Default Kernel

```bash
# RHEL
sudo grubby --info=ALL | grep -E '^(index|kernel)'
sudo grubby --set-default=/boot/vmlinuz-6.12.0-55.el10.x86_64      # by path (most robust)
sudo grubby --set-default-index=1                                   # by index (the order changes when kernels are added!)
sudo grubby --default-kernel                                        # verify
# low-level equivalent: sudo grub2-set-default 1 ; grub2-editenv list

# Ubuntu
grep -E "menuentry '|submenu '" /boot/grub/grub.cfg | cut -d"'" -f2     # entry titles
# in /etc/default/grub:
#   GRUB_DEFAULT="Advanced options for Ubuntu>Ubuntu, with Linux 6.8.0-45-generic"
#   or GRUB_DEFAULT=saved + GRUB_SAVEDEFAULT=true (remembers the last choice)
sudo update-grub
```
More about kernels (how many are kept, removing old ones) is in [[Install / Remove / Upgrade Packages]] section 5.

> [!tip] Booting the previous kernel once
> If a new kernel breaks something: at the GRUB menu, choose the older entry (on Ubuntu, under **"Advanced options for Ubuntu"**). That doesn't change the default. On RHEL, `sudo grub2-reboot <index>` selects an entry for the **next boot only**.

---

## 5. Using the GRUB Menu Interactively

### Showing the menu

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Menu shown by default | Yes (5-second countdown) | Often **hidden** (`GRUB_TIMEOUT_STYLE=hidden`, timeout 0) |
| To get the menu | Press any arrow key during the countdown | Hold **`Shift`** (BIOS) or tap **`Esc`** (UEFI) right after the firmware screen |
| VM consoles | Click into the console window first so it receives the key presses | same |

### Editing an entry for ONE boot

1. Highlight the entry with the arrow keys and press **`e`**.
2. Find the line starting with **`linux`** (`linuxefi` on older systems): that's the kernel command line.
3. Move to the **end** of that line with **`Ctrl+E`** (or `End`). `Ctrl+A` goes to the start of the line.
4. Add or change options (e.g. `systemd.unit=rescue.target`).
5. Boot with **`Ctrl+X`** (or `F10`). **`Esc`** discards your changes.

The change is **not saved**: the next reboot uses the normal configuration again. That's exactly what you want for troubleshooting.

| Key (in the editor) | Action |
| :--- | :--- |
| `Ctrl+E` / `End` | End of line |
| `Ctrl+A` / `Home` | Start of line |
| `Ctrl+X` / `F10` | Boot with the edited entry |
| `Esc` | Cancel, back to the menu |
| `c` (at the menu) | GRUB command line (Advanced A3) |

---

## 6. Resetting a Lost Root Password (RHCSA Classic)

You need **console access** (a VM console, physical screen, or cloud serial console). SSH doesn't work for this.

> [!note] Why not just boot into `rescue.target`?
> `rescue.target` and `emergency.target` **ask for the root password** (via `sulogin`) before giving you a shell, which is useless if you've lost it. On systems where root is **locked** (Ubuntu's default, or RHEL installed with "lock root account"), they print `Cannot open access to console, the root account is locked` instead. That's why the methods below bypass the normal startup entirely.

### Method A: `rd.break` (RHEL / Alma / Rocky, the classic RHCSA procedure)

1. **Reboot** and interrupt the GRUB countdown (press an arrow key).
2. Highlight the **normal** (top) kernel entry and press **`e`**.
3. Go to the end of the **`linux`** line (`Ctrl+E`) and append:
   ```text
   rd.break
   ```
   If you don't see a shell prompt later (serial console or graphical boot issues), also remove `rhgb quiet` and make sure the console you're looking at is the **last** `console=` option (e.g. `console=tty0` for the VM screen).
4. Press **`Ctrl+X`**. You land in an **initramfs shell**:
   ```text
   switch_root:/#
   ```
   The real root filesystem is mounted **read-only** at `/sysroot`.
5. Remount it read-write and switch into it:
   ```bash
   mount -o remount,rw /sysroot
   chroot /sysroot
   ```
6. Set the new password:
   ```bash
   passwd root
   ```
7. **Critical on RHEL: request an SELinux relabel.** The new `/etc/shadow` was written while SELinux wasn't active, so it gets the **wrong SELinux label**, and `login`/`sshd` can't read it, meaning **nobody can log in**. Mark the system for a full relabel at the next boot:
   ```bash
   touch /.autorelabel
   ```
8. Leave: **`exit`** (leaves the chroot), then **`exit`** again (continues booting). The system relabels all files (this can take a few minutes on bigger systems), **reboots automatically**, and then starts normally. Log in as root with the new password.

> [!tip] Why not `restorecon` inside the chroot?
> In the `rd.break` chroot, the SELinux policy isn't loaded, so `restorecon` can't reliably set the right label. **`touch /.autorelabel` is the safe, standard answer** for this method. (Method B below loads the policy first, which is why `restorecon` works there.)

### Method B: `init=/bin/bash` (Ubuntu, and a fallback on RHEL)

1. At the GRUB menu, press **`e`** on the normal entry.
2. On the **`linux`** line: change **`ro`** to **`rw`** (or remount later), remove `quiet splash` (Ubuntu) / `rhgb quiet` (RHEL), and append:
   ```text
   init=/bin/bash
   ```
3. **`Ctrl+X`**. You get a root shell **as PID 1**, with no systemd, no services, and no logging.
4. If you didn't change `ro` to `rw`:
   ```bash
   mount -o remount,rw /
   ```
5. Set the password:
   ```bash
   passwd root            # Ubuntu: root is normally locked; usually you reset YOUR admin user instead:
   passwd youruser        #   e.g. passwd alice
   ```
6. **RHEL only (SELinux):** fix the label of `/etc/shadow`, either the quick way:
   ```bash
   /usr/sbin/load_policy -i
   restorecon -v /etc/shadow        # (or: chcon -t shadow_t /etc/shadow)
   ```
   or the simple way: `touch /.autorelabel`.
7. Write everything to disk and continue. `reboot` doesn't work here, because there's no systemd to ask:
   ```bash
   sync
   exec /sbin/init         # start the normal boot from this shell
   # or force a reboot:  reboot -f   (after sync)
   ```

| | Method A: `rd.break` | Method B: `init=/bin/bash` |
| :--- | :--- | :--- |
| Works on | RHEL family (dracut initramfs) | Ubuntu, RHEL, almost any Linux |
| Root FS | `/sysroot`, needs remount + `chroot` | `/`, needs `rw` or remount |
| SELinux fix | `touch /.autorelabel` | `load_policy -i` + `restorecon /etc/shadow`, or `/.autorelabel` |
| Leaving | `exit`, `exit` | `sync` + `exec /sbin/init` (or `reboot -f`) |
| Ubuntu alternative | — | **Recovery mode** entry → "root – Drop to root shell prompt" (works if root isn't password-protected for recovery; then `mount -o remount,rw /`) |

> [!warning] Encrypted root disks (LUKS)
> If the root filesystem is encrypted, you'll be asked for the **disk passphrase** before you get any shell. Without it, there's no access to the files, which is the point of disk encryption.

> [!danger] Security implications
> Anyone with console access can do this in a minute. Defenses: a **GRUB password** (section 7), **disk encryption (LUKS)** so `/etc/shadow` is unreadable without the passphrase, and controlling **physical, hypervisor, and cloud-console access**. CIS benchmarks require a bootloader password and restricted permissions on GRUB config files.

---

## 7. Protecting GRUB with a Password

A GRUB password stops people from **editing** entries (adding `rd.break` / `init=/bin/bash`) and from using the GRUB command line. Normal booting still works without it.

```bash
# RHEL: one command
sudo grub2-setpassword          # creates /boot/grub2/user.cfg with a hashed password for user 'root'
sudo cat /boot/grub2/user.cfg    # GRUB2_PASSWORD=grub.pbkdf2.sha512.10000....
# remove it again: sudo rm /boot/grub2/user.cfg
```
```bash
# Ubuntu: manual
grub-mkpasswd-pbkdf2             # enter a password → prints grub.pbkdf2.sha512.10000.<hash>
sudo tee /etc/grub.d/01_password > /dev/null <<'EOF'
#!/bin/sh
cat <<'EOT'
set superusers="admin"
password_pbkdf2 admin grub.pbkdf2.sha512.10000.<paste-hash-here>
EOT
EOF
sudo chmod 755 /etc/grub.d/01_password
# Allow normal booting without the password: add --unrestricted to the menu entries
sudo sed -i 's/CLASS="--class gnu-linux --class gnu --class os"/CLASS="--class gnu-linux --class gnu --class os --unrestricted"/' /etc/grub.d/10_linux
sudo update-grub
```
Test it: the menu still boots normally, but `e` asks for the username and password. Keep the password in your password manager; you'll need it for emergencies.

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Task | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Generated config | `/boot/grub2/grub.cfg` | `/boot/grub/grub.cfg` |
| Per-kernel entries | `/boot/loader/entries/*.conf` (BLS) | inside `grub.cfg` |
| Change options (all kernels) | **`grubby --update-kernel=ALL --args/--remove-args`** | edit `GRUB_CMDLINE_LINUX[_DEFAULT]` → **`update-grub`** |
| Show entries/options | `grubby --info=ALL` | `grep menuentry /boot/grub/grub.cfg` · `cat /proc/cmdline` |
| Default kernel | `grubby --set-default=PATH` · `--default-kernel` | `GRUB_DEFAULT=...` → `update-grub` |
| Next boot only | `grub2-reboot N` | `grub-reboot N` |
| Show menu at boot | arrow key (menu shown by default) | hold `Shift` (BIOS) / `Esc` (UEFI) |
| Default "quiet" options | `rhgb quiet` | `quiet splash` |
| Initramfs | `/boot/initramfs-*.img` (dracut: `dracut -f`) | `/boot/initrd.img-*` (`update-initramfs -u`) |
| Root password reset | `rd.break` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd` → **`touch /.autorelabel`** | `init=/bin/bash` (`rw`) → `passwd` → `sync` → `exec /sbin/init` |
| Recovery menu entry | Disabled by default (`GRUB_DISABLE_RECOVERY="true"`); "rescue" kernel entry exists | "Advanced options → (recovery mode)" |
| GRUB password | `grub2-setpassword` | `grub-mkpasswd-pbkdf2` + `/etc/grub.d/` + `update-grub` |
| Reinstall GRUB (BIOS) | `grub2-install /dev/sda` | `grub-install /dev/sda` |
| Reinstall GRUB (UEFI) | `dnf reinstall shim-x64 grub2-efi-x64` | `apt install --reinstall shim-signed grub-efi-amd64-signed` (+ `grub-install` if needed) |
| UEFI boot entries | `efibootmgr -v` | `efibootmgr -v` |

---

## 9. What You Will Run Into at Work

1. **Changing kernel options for a hardening baseline** (`audit=1`, `audit_backlog_limit=8192`, `slub_debug`, `init_on_alloc=1`, `ipv6.disable=1`), **performance** (`transparent_hugepage=never` for some databases), or **consoles** (`console=ttyS0` for cloud serial consoles). On RHEL that's `grubby --update-kernel=ALL --args=…`; on Ubuntu, a `/etc/default/grub.d/*.cfg` drop-in + `update-grub`. Usually it's done by **Ansible** or tools like `tuned` (RHEL: `tuned` profiles can manage kernel arguments via the `bootloader` plugin).
2. **"Where's the GRUB menu?" on Ubuntu servers and cloud VMs.** It's hidden with a zero timeout. Set `GRUB_TIMEOUT_STYLE=menu` and `GRUB_TIMEOUT=5` for machines you troubleshoot often, or use the cloud provider's serial console and interrupt there.
3. **Cloud VMs and the root password.** Many cloud images have **no root password** and only SSH keys, and you can't reach GRUB without a serial console. Provider recovery methods (attaching the disk to a rescue instance, the serial console, or "reset password" agents) are the equivalents.
4. **Old RHEL 7/8 guides.** `grub2-mkconfig -o /boot/efi/EFI/redhat/grub.cfg`, editing `GRUB_CMDLINE_LINUX` then regenerating, and `kernelopts` in `grubenv` (RHEL 8) are all outdated for RHEL 9 and 10. Use `grubby`.
5. **A failed autorelabel reboot loop** (rare): usually a full disk or broken filesystem. Boot with `enforcing=0` once to get in, then fix the cause and relabel again.
6. **Kernel panics or hangs after an update.** Boot the previous kernel from the menu, set it as default, and investigate (see [[Install / Remove / Upgrade Packages]]).

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Editing `grub.cfg` directly**: overwritten on the next kernel update.
> 2. **On RHEL 9/10: editing `/etc/default/grub` + `grub2-mkconfig` and expecting existing kernels to change.** Use `grubby --update-kernel=ALL`.
> 3. **On RHEL 9/10 UEFI: generating the config into `/boot/efi/EFI/redhat/grub.cfg`** (overwrites the stub).
> 4. **Forgetting `touch /.autorelabel`** after an `rd.break` reset: nobody can log in.
> 5. **Forgetting `mount -o remount,rw /sysroot`** (or `/`): `passwd` fails with `Authentication token manipulation error`.
> 6. **Forgetting `chroot /sysroot`**: you change the password of the **initramfs**, not the real system.
> 7. **Adding `rd.break` to the rescue entry** instead of the normal kernel entry.
> 8. **Typing `reboot` in an `init=/bin/bash` shell** (no systemd): use `sync` + `exec /sbin/init` or `reboot -f`.
> 9. **Not seeing the shell** because `rhgb quiet`/`splash` hide it, or the console goes to `ttyS0`. Remove them, and put the console you're watching last.
> 10. **Using `--set-default-index`** and forgetting that indexes shift when kernels are added/removed. Prefer the kernel path.
> 11. **Practicing without a snapshot.**

---

## 11. Hands-On Certification Checklist

Snapshot both VMs first. Use the VM console, not SSH.

**Explore**
- [ ] `cat /proc/cmdline`, `uname -r`, and the BIOS/UEFI check on both VMs
- [ ] Read `/etc/default/grub` on both; on RHEL also `ls /boot/loader/entries/` and `cat` the entry for `uname -r`
- [ ] `sudo grubby --info=ALL` (RHEL); `grep -E "menuentry |submenu " /boot/grub/grub.cfg` (Ubuntu)
- [ ] On a UEFI VM: `sudo cat /boot/efi/EFI/redhat/grub.cfg` (RHEL 9/10: a short stub) / `/boot/efi/EFI/ubuntu/grub.cfg`, and `sudo efibootmgr -v`

**Kernel options**
- [ ] RHEL: `sudo grubby --update-kernel=ALL --remove-args="rhgb quiet"`, reboot, watch the boot messages, check `/proc/cmdline`; then add them back
- [ ] RHEL: add `audit=1` to only the DEFAULT kernel, and compare `grubby --info=ALL` output for each entry
- [ ] RHEL: change `GRUB_CMDLINE_LINUX` in `/etc/default/grub` (lab!), run `grub2-mkconfig -o /boot/grub2/grub.cfg`, and check whether the existing BLS entries changed. Revert
- [ ] Ubuntu: set `GRUB_TIMEOUT_STYLE=menu`, `GRUB_TIMEOUT=5`, remove `quiet splash`, `update-grub`, reboot, and see the menu and boot messages

**Default kernel**
- [ ] If you have two kernels: set the older one as default (`grubby --set-default=…` / `GRUB_DEFAULT`), reboot, check `uname -r`, then switch back
- [ ] RHEL: `sudo grub2-reboot 1` and reboot (one-time), then reboot again and confirm the normal default

**One-time edits**
- [ ] At the menu, press `e`, add `systemd.unit=rescue.target`, `Ctrl+X`. Get in with the root password (RHEL) and check `systemctl get-default` (unchanged). Then `systemctl default` or reboot
- [ ] On Ubuntu (root locked): try the same and read the "root account is locked" message

**Root password reset (repeat until fluent)**
- [ ] RHEL: Method A (`rd.break`) end to end, **with** `touch /.autorelabel`, and time yourself (aim for under 5 minutes including the relabel)
- [ ] RHEL: repeat **without** `/.autorelabel`, try to log in (fails), then fix it by doing the procedure again properly (or boot with `enforcing=0` once and run `restorecon -v /etc/shadow`)
- [ ] RHEL: Method B (`init=/bin/bash`) with `load_policy -i` + `restorecon /etc/shadow`
- [ ] Ubuntu: Method B to reset your admin user's password; also try the recovery-mode root shell

**Protection**
- [ ] RHEL: `sudo grub2-setpassword`, reboot, and confirm normal boot works but `e` asks for a password. Remove `/boot/grub2/user.cfg` afterwards
- [ ] Ubuntu: set a GRUB superuser password with `--unrestricted` entries (section 7), test, then remove it and `update-grub`

---

## 12. Self-Check Questions

> [!question]- 1. What does GRUB do in the boot process?
> It runs after the firmware, shows the boot menu, loads the kernel and initramfs into memory, and passes the kernel command line.

> [!question]- 2. Why shouldn't you edit `grub.cfg` directly?
> It's generated, and kernel updates and `grub2-mkconfig`/`update-grub` overwrite it.

> [!question]- 3. How do you add a kernel option to all kernels on RHEL 9 or 10?
> `sudo grubby --update-kernel=ALL --args="OPTION"`.

> [!question]- 4. How do you add a kernel option on Ubuntu?
> Edit `GRUB_CMDLINE_LINUX_DEFAULT` (or `GRUB_CMDLINE_LINUX`) in `/etc/default/grub` (or a drop-in in `/etc/default/grub.d/`), then run `sudo update-grub`.

> [!question]- 5. Where are RHEL's per-kernel boot entries stored?
> In `/boot/loader/entries/*.conf` (Boot Loader Specification).

> [!question]- 6. How do you check which options the current boot used?
> `cat /proc/cmdline`.

> [!question]- 7. How do you boot into rescue mode once without changing the configuration?
> At the GRUB menu, press `e`, append `systemd.unit=rescue.target` to the `linux` line, and press `Ctrl+X`.

> [!question]- 8. Why doesn't `rescue.target` help when the root password is lost?
> It asks for the root password before giving a shell (or refuses if root is locked).

> [!question]- 9. List the steps of the `rd.break` root password reset.
> `e` → append `rd.break` → `Ctrl+X` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd root` → `touch /.autorelabel` → `exit` → `exit`.

> [!question]- 10. Why is `touch /.autorelabel` needed after an `rd.break` reset?
> `/etc/shadow` was rewritten without SELinux active, so it has a wrong label and login programs can't read it. The relabel at the next boot fixes all labels.

> [!question]- 11. In an `init=/bin/bash` shell, why doesn't `reboot` work, and what do you use instead?
> systemd isn't running (bash is PID 1). Use `sync` then `exec /sbin/init` (or `reboot -f`).

> [!question]- 12. How do you set the default kernel on RHEL?
> `sudo grubby --set-default=/boot/vmlinuz-VERSION` (check with `grubby --default-kernel`).

> [!question]- 13. How do you show the hidden GRUB menu on Ubuntu?
> Hold `Shift` (BIOS) or press `Esc` (UEFI) during boot, or set `GRUB_TIMEOUT_STYLE=menu` and a non-zero `GRUB_TIMEOUT`.

> [!question]- 14. How do you prevent others from using `rd.break` at the GRUB menu?
> Set a GRUB password (`grub2-setpassword` on RHEL), and ideally use disk encryption and restrict console access.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> UEFI and Secure Boot, the GRUB shell, and repairing a broken bootloader.

### A1. UEFI, shim, and Secure Boot

- On UEFI systems, the firmware boots a `.efi` file from the **EFI System Partition** (FAT, mounted at `/boot/efi`): `\EFI\redhat\shimx64.efi` or `\EFI\ubuntu\shimx64.efi`.
- **shim** is signed by Microsoft's UEFI CA, and it verifies GRUB, which in turn verifies the kernel. That's the **Secure Boot** chain. Unsigned kernels or modules (some third-party drivers) are refused, unless you enroll a **MOK** (Machine Owner Key) with `mokutil --import`.
- `mokutil --sb-state` shows whether Secure Boot is on; `efibootmgr -v` lists and orders the firmware's boot entries.
- Secure Boot also enables **kernel lockdown** on some distros, which restricts things like loading unsigned modules or reading kernel memory even as root.

### A2. The initramfs and `rd.*` options

`rd.break` belongs to **dracut**, the initramfs generator on RHEL. Other `rd.` options: `rd.break=pre-mount` / `pre-pivot` (stop at other stages), `rd.shell` (drop to a shell on failure), `rd.debug` (verbose), and `rd.lvm.lv=` / `rd.luks.uuid=` (what to activate). Rebuild the initramfs with `sudo dracut -f` (current kernel) or `dracut -f --regenerate-all`, and list its contents with `lsinitrd`. Ubuntu uses **initramfs-tools** (`update-initramfs -u`, `lsinitramfs`), where the "break" equivalent is `break=premount` etc.

### A3. The GRUB command line (when the menu or config is broken)

Press `c` at the menu, or you land at `grub>` / `grub rescue>` when the config is missing:
```text
grub> ls                                   # disks and partitions: (hd0) (hd0,gpt1) (hd0,gpt2) ...
grub> ls (hd0,gpt2)/                       # find the one containing vmlinuz-* (often the /boot partition)
grub> set root=(hd0,gpt2)
grub> linux /vmlinuz-6.12.0-55.el10.x86_64 root=/dev/mapper/rhel-root ro
grub> initrd /initramfs-6.12.0-55.el10.x86_64.img
grub> boot
```
Use Tab completion for file names. After booting, regenerate the config and/or reinstall GRUB properly (A4). At `grub rescue>`, only a few commands work. Set `prefix` and `root`, then `insmod normal` and `normal` to load the full GRUB.

### A4. Repairing or reinstalling GRUB

Boot from the **installation ISO** in rescue mode (RHEL: *Troubleshooting → Rescue a Red Hat Enterprise Linux system*, which mounts the system at `/mnt/sysroot`; Ubuntu: a live session), then:
```bash
# RHEL rescue environment
chroot /mnt/sysroot
# BIOS:
grub2-install /dev/sda
grub2-mkconfig -o /boot/grub2/grub.cfg
# UEFI (Secure Boot-friendly: reinstall the signed packages; don't run grub2-install):
dnf reinstall shim-x64 grub2-efi-x64
grub2-mkconfig -o /boot/grub2/grub.cfg
exit; reboot
```
```bash
# Ubuntu live session
sudo mount /dev/sda2 /mnt                  # root
sudo mount /dev/sda1 /mnt/boot/efi         # EFI partition (UEFI)
for d in dev proc sys run; do sudo mount --bind /$d /mnt/$d; done
sudo chroot /mnt
grub-install /dev/sda        # BIOS   |   UEFI: grub-install --target=x86_64-efi --efi-directory=/boot/efi
update-grub
exit; sudo reboot
```
`efibootmgr` can recreate a missing firmware boot entry (`efibootmgr -c -d /dev/sda -p 1 -L "Red Hat" -l '\EFI\redhat\shimx64.efi'`).

### A5. Custom menu entries and one-time boots

- `/etc/grub.d/40_custom` holds extra entries (e.g. a memtest or a chainloaded OS). It's picked up by `grub2-mkconfig`/`update-grub`.
- `grub2-reboot` / `grub-reboot` with `GRUB_DEFAULT=saved` boots a specific entry **once** (handy for remote testing of a new kernel, with an automatic fallback on the following reboot).
- `systemctl reboot --boot-loader-entry=<id>` (systemd + BLS) and `--boot-loader-menu=10` (show the menu next boot) are newer alternatives where supported.
- Watchdog plus one-time boots give an unattended "try new kernel, fall back if it hangs" setup.

### A6. Alternatives to GRUB you may meet

- **systemd-boot** (Fedora options, Arch, some appliances): a simple UEFI-only boot manager that reads BLS entries directly.
- **Unified Kernel Images (UKI)**: kernel + initramfs + command line in one signed `.efi` file. They're appearing in newer distros for stronger Secure Boot chains; RHEL 9.2+ and RHEL 10 ship one as a Technology Preview for virtual machines (`kernel-uki-virt`).
- **Cloud and container hosts**: images may boot with provider-specific mechanisms, and the kernel command line is then set by the image build (e.g. Ignition/Butane for Fedora CoreOS, RHEL image mode with `bootc` kernel arguments).

---

## Quick Cheat Sheet

| Goal | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Current kernel args | `cat /proc/cmdline` | `cat /proc/cmdline` |
| List entries | `sudo grubby --info=ALL` | `grep menuentry /boot/grub/grub.cfg` |
| Add / remove arg (all) | `sudo grubby --update-kernel=ALL --args="X"` / `--remove-args="X"` | edit `/etc/default/grub` → `sudo update-grub` |
| Default kernel | `sudo grubby --set-default=/boot/vmlinuz-V` · `--default-kernel` | `GRUB_DEFAULT=...` → `update-grub` |
| Next boot only | `sudo grub2-reboot N` | `sudo grub-reboot N` |
| Regenerate config | `sudo grub2-mkconfig -o /boot/grub2/grub.cfg` | `sudo update-grub` |
| Show menu | arrow key | `Shift` (BIOS) / `Esc` (UEFI) |
| Edit once | `e` → end of `linux` line (`Ctrl+E`) → add → `Ctrl+X` | same |
| Rescue once | `systemd.unit=rescue.target` | same |
| Root reset | `rd.break` → `mount -o remount,rw /sysroot` → `chroot /sysroot` → `passwd root` → `touch /.autorelabel` → `exit` ×2 | `rw init=/bin/bash` → `passwd USER` → `sync` → `exec /sbin/init` |
| GRUB password | `sudo grub2-setpassword` | `grub-mkpasswd-pbkdf2` + `/etc/grub.d/` + `update-grub` |
| Rebuild initramfs | `sudo dracut -f` | `sudo update-initramfs -u` |
| Firmware boot entries | `efibootmgr -v` | `efibootmgr -v` |
| Secure Boot state | `mokutil --sb-state` | `mokutil --sb-state` |

---

## Connections
- **Parent:** [[12 - Booting Linux]]
- **Sibling Sub-Nodes:** [[Boot Sequence & Kernel]], [[systemd Targets]]
- **Related Spine Notes:** [[08 - User Management]]
