---
title: "Recover From a Broken fstab"
type: runbook
tags: [runbook, boot, storage, rhcsa]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> After a change to `/etc/fstab` the machine stops in emergency mode (or waits 90 seconds for a device and then gives up). Get a root shell, find the bad line, fix it and boot normally.

## Before you start

- [ ] Console access
- [ ] The root password, or the steps in [[Reset the Root Password (RHEL 9 and 10)]] if the root account is locked

## Steps

### 1. Get a shell

The boot stops with:

```text
You are in emergency mode. After logging in, type "journalctl -xb" to view system logs...
Give root password for maintenance (or press Control-D to continue):
```

Type the root password.

If the message is `Cannot open access to console, the root account is locked`, you cannot use emergency mode. Reboot, append `rd.break` to the `linux` line in GRUB, then:

```bash
mount -o remount,rw /sysroot
chroot /sysroot
```

and continue at step 3 (the path is the same: `/etc/fstab`).

### 2. Find what failed

```bash
systemctl --failed                    # e.g. data.mount, dev-disk-by\x2duuid-....device
journalctl -xb | grep -iE 'mount|fstab|timed out' | tail -20
```

### 3. Make root writable and fix the file

In emergency mode root may still be read-only:

```bash
mount -o remount,rw /
cp -a /etc/fstab /etc/fstab.broken
vi /etc/fstab
```

Typical faults and fixes:

| Fault | Fix |
| :--- | :--- |
| Wrong or old UUID | Get the right one with `blkid`, or comment the line out |
| Typo in file system type or option | `xfs` not `xsf`, `defaults` not `default` |
| Mount point directory missing | `mkdir -p /data` |
| A disk that was removed | Delete the line, or add `nofail` |
| Wrong number of fields | Six fields: device, mount point, type, options, dump, pass |

### 4. Test before rebooting

```bash
systemctl daemon-reload       # systemd builds mount units from fstab
findmnt --verify              # reports errors and warnings per line
mount -a                      # mounts everything; no output means success
```

### 5. Continue the boot

```bash
systemctl default             # or reboot
```

From the `rd.break` path: `exit` twice. If the system relabels on the next boot, let it finish.

## Verify

```bash
findmnt --verify
systemctl --failed            # no failed mount units
findmnt /data
```

## Roll back

```bash
cp -a /etc/fstab.broken /etc/fstab   # only if your edit made things worse
```

Better: before any future fstab change, `cp -a /etc/fstab /etc/fstab.bak`, and always run `findmnt --verify` and `mount -a` before rebooting.

## Pitfalls

- `mount -a` without `systemctl daemon-reload` first: it may still use the old generated mount units and print a hint about it.
- Commenting out the root (`/`) or `/boot` line: the system will not boot at all. Fix those lines, never remove them.
- `nofail` on a data disk keeps the machine bootable if the disk disappears; without it, the boot stops.
- Network file systems (NFS, CIFS) need `_netdev` so they wait for the network instead of failing early.
- On RHEL the installer may have locked the root account; know the `rd.break` path before you need it.

## Related notes

- [[Mounts]]
- [[Filesystems]]
- [[systemd Targets]]
- [[Boot Sequence & Kernel]]
- [[Add a Disk and Mount It Persistently]]
