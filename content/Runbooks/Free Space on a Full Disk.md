---
title: "Free Space on a Full Disk"
type: runbook
tags: [runbook, storage, troubleshooting]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> A write fails with "No space left on device". Find out whether it is blocks or inodes, find what is using the space, free it safely, and stop it from filling up again.

## Before you start

- [ ] Root or sudo access
- [ ] Know which file system is full (the error message or the failing service tells you the path)
- [ ] Do not delete anything you cannot identify; on a production host, check with its owner first

## Steps

### 1. Blocks or inodes?

```bash
df -h          # Use% at 100: out of blocks
df -i          # IUse% at 100: out of inodes (many small files)
```

### 2. Find the big directories (blocks)

Stay on one file system with `-x`, so other mounts are not counted:

```bash
sudo du -xh --max-depth=1 / 2>/dev/null | sort -h | tail -15
sudo du -xh --max-depth=1 /var 2>/dev/null | sort -h | tail -15     # then drill down
```

### 3. Check the usual suspects

```bash
sudo journalctl --disk-usage                       # systemd journal
sudo find /var/log -xdev -type f -size +100M -exec ls -lh {} +
sudo find / -xdev -type f -size +1G -exec ls -lh {} + 2>/dev/null
```

Package caches:

```bash
sudo dnf clean all        # RHEL
sudo apt clean            # Ubuntu
```

Container images, if the host runs containers: `podman system df` or `docker system df`.

### 4. Check for deleted files still held open

If `df` says full but `du` adds up to much less, a process is still writing to a file that was deleted:

```bash
sudo lsof +L1             # lists open files with link count 0
```

Restart (or reload) the process shown, and the space comes back.

### 5. Free the space

```bash
sudo journalctl --vacuum-size=500M                 # shrink the journal
sudo truncate -s 0 /var/log/app/huge.log           # empty a log a process still writes to
```

For inode exhaustion, find the directory with the most files and remove what is not needed:

```bash
sudo find / -xdev -type f 2>/dev/null | cut -d/ -f2-3 | sort | uniq -c | sort -n | tail
```

## Verify

```bash
df -h /var
df -i /var
```

Then retry the operation that failed, and check the service that was writing (`systemctl status <unit>`).

## Prevent it

- Cap the journal: `SystemMaxUse=1G` in `/etc/systemd/journald.conf.d/size.conf`, then `systemctl restart systemd-journald`.
- Check that the noisy log is rotated: `/etc/logrotate.d/<app>`, test with `logrotate -d`.
- On LVM, grow the volume instead of deleting: see [[Extend a Logical Volume and Its File System]].
- Alert at 80% instead of discovering 100%.

## Roll back

Deleted data cannot be rolled back. This is why the steps above truncate logs and clean caches rather than removing unknown files.

## Pitfalls

- `rm` on a log a process still has open: the name disappears but the space does not. Truncate it instead, or restart the process.
- `du` without `-x` counts `/proc` and other mounts and gives misleading totals.
- ext4 keeps 5% of blocks for root: a normal user sees "full" while root can still write. `tune2fs -m 1` lowers it; it is a design choice, not a fix.
- A file system mounted on top of a non-empty directory hides the files underneath; `du` cannot see them but they still use space.
- Deleting from `/var/lib/rpm`, `/var/lib/dpkg` or database directories breaks the system. Leave them alone.

## Related notes

- [[Available Memory / Disk]]
- [[Inodes (Links & Deleted Files)]]
- [[Log Rotation]]
- [[Reading & Filtering Logs]]
- [[LVM]]
