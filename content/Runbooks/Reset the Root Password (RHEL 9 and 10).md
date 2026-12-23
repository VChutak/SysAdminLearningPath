---
title: "Reset the Root Password (RHEL 9 and 10)"
type: runbook
tags: [runbook, boot, security, rhcsa]
created: 2026-12-15
verified: 2026-12-23
---
> [!abstract] Goal
> Get back into a RHEL 9 or 10 machine whose root password nobody knows, by stopping the boot inside the initramfs, changing the password and making SELinux relabel the changed file. This is a classic RHCSA task: the exam starts you on a system with an unknown root password.

## Before you start

- [ ] Console access to the machine (VM console or physical screen); SSH is not enough
- [ ] The boot loader is not password-protected (a GRUB password blocks the `e` key)
- [ ] The root file system is not LUKS-encrypted, or you know the passphrase

## Steps

### 1. Stop at the GRUB menu

Reboot. When the GRUB menu appears, press an arrow key to stop the countdown. If the menu is hidden, press `Esc` (or hold `Shift` on BIOS machines) as soon as the firmware screen disappears.

### 2. Edit the boot entry

Highlight the normal kernel (not the rescue entry) and press `e`. Find the line that starts with `linux` and go to its end (`Ctrl+e`). Append:

```text
rd.break
```

Press `Ctrl+x` to boot. You land in a `switch_root:/#` shell inside the initramfs. The real root file system is mounted read-only at `/sysroot`.

### 3. Make the real root writable and switch into it

```bash
mount -o remount,rw /sysroot
chroot /sysroot
```

### 4. Set the new password

```bash
passwd root
```

### 5. Ask SELinux to relabel at next boot

`passwd` wrote a new `/etc/shadow` without its SELinux label, because no policy was loaded. Without a relabel, nobody can log in after the reboot.

```bash
touch /.autorelabel
```

### 6. Leave and reboot

```bash
exit      # leave the chroot
exit      # leave the initramfs shell; boot continues
```

The first boot runs a full relabel and reboots once more by itself. On a large file system this takes minutes; do not interrupt it.

## Verify

Log in on the console as root with the new password, then:

```bash
getenforce                     # Enforcing
ls -Z /etc/shadow              # system_u:object_r:shadow_t:s0
```

## Faster alternative (no full relabel)

Append `rd.break enforcing=0` instead of `rd.break`, do steps 3 and 4, skip `touch /.autorelabel`, and exit twice. After you log in:

```bash
restorecon -v /etc/shadow
setenforce 1
```

This avoids a long relabel on big systems. Do not forget `setenforce 1`: `enforcing=0` only lasts until the next boot, but until then the machine runs permissive.

## Ubuntu equivalent

Ubuntu has no `rd.break` initramfs shell and no SELinux. Edit the `linux` line, replace `ro quiet splash` with `rw init=/bin/bash`, boot with `Ctrl+x`, then:

```bash
passwd root          # or: passwd <your-admin-user>
sync
exec /sbin/init      # continue a normal boot
```

## Roll back

Nothing to roll back: the change is the new password. If the relabel was interrupted, `touch /.autorelabel` again and reboot.

## Pitfalls

- Forgetting `touch /.autorelabel` (or `restorecon`): the password is right but every login fails, because `/etc/shadow` has the wrong SELinux label.
- Running `passwd` before `chroot /sysroot`: you change the password of the initramfs, which is thrown away.
- Forgetting `mount -o remount,rw /sysroot`: `passwd` fails with "Authentication token manipulation error".
- The `rd.break` shell never appears, or the screen stays blank: cloud and KVM images often have `console=ttyS0` on the `linux` line, which sends the shell to the serial console. Remove the `console=` options together with `rhgb quiet` and boot again.
- `rd.break` asks for the root password: some RHEL 9 and 10 installs protect the initramfs emergency shell. Use `init=/bin/bash` instead: `mount -o remount,rw /`, `passwd root`, `touch /.autorelabel`, then `exec /sbin/init`.
- Editing the rescue kernel entry: it works, but you are now booting a different kernel than the one the system normally uses.
- On the exam, type the password slowly: the keyboard layout on the console can differ from your own.

## Related notes

- [[GRUB]]
- [[Boot Sequence & Kernel]]
- [[SELinux]]
- [[Super User]]
