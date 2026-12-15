---
title: "Extend a Logical Volume and Its File System"
type: runbook
tags: [runbook, storage, lvm, rhcsa]
created: 2026-12-15
verified: 2026-12-15
---
> [!abstract] Goal
> Give an existing logical volume more space and grow the file system on it in the same step, online, without unmounting. Add a disk to the volume group first if it has no free space.

## Before you start

- [ ] Root or sudo access
- [ ] The LV path and its mount point (`lsblk`, `findmnt /data`)
- [ ] A backup or snapshot if the data matters (growing is safe, but typos are not)
- [ ] If you need a new disk: it is attached and empty

## Steps

### 1. Look at the current layout

```bash
lsblk
sudo vgs                 # VFree column: free space in each volume group
sudo lvs                 # size of each logical volume
df -hT /data             # file system type and usage
```

### 2. If the VG has no free space, add a physical volume

```bash
sudo pvcreate /dev/vdc
sudo vgextend datavg /dev/vdc
sudo vgs datavg          # VFree has grown
```

A partition works as well as a whole disk; on the RHCSA you may be asked to create a partition first (type `lvm`).

### 3. Extend the LV and the file system together

The `-r` (`--resizefs`) option calls the right tool for the file system (`xfs_growfs` for XFS, `resize2fs` for ext4):

```bash
sudo lvextend -r -L +5G /dev/datavg/datalv        # add 5 GiB
# or
sudo lvextend -r -L 20G /dev/datavg/datalv        # grow to exactly 20 GiB
# or
sudo lvextend -r -l +100%FREE /dev/datavg/datalv  # use all free extents
```

If you extended without `-r`, grow the file system separately:

```bash
sudo xfs_growfs /data                  # XFS: takes the mount point
sudo resize2fs /dev/datavg/datalv      # ext4: takes the device
```

### 4. Swap on LVM (different procedure)

Swap cannot grow while active:

```bash
sudo swapoff /dev/datavg/swaplv
sudo lvextend -L +1G /dev/datavg/swaplv
sudo mkswap -U "$(blkid -s UUID -o value /dev/datavg/swaplv)" /dev/datavg/swaplv   # keep the UUID fstab uses
sudo swapon -a
```

## Verify

```bash
sudo lvs datavg
df -h /data              # the new size
swapon --show            # for swap
```

## Roll back

You cannot shrink XFS. To undo, you would have to back up, recreate a smaller LV and file system, and restore. ext4 can shrink, but only unmounted (`lvreduce -r` with the file system offline), and it is risky. Plan sizes before extending.

## Pitfalls

- `-L 5G` vs `-L +5G`: the first sets the total size, the second adds. `lvextend` refuses a size smaller than the current one, but the same typo with `lvresize` shrinks the volume and destroys data.
- Forgetting `-r`: `lvs` shows the new size but `df` does not.
- `-l` counts extents (or percentages), `-L` counts bytes. `-l +100%FREE` is common, `-L +100%FREE` is an error.
- `mkswap` without `-U` gives the swap a new UUID, and the `/etc/fstab` line no longer matches at boot.
- On the RHCSA, a size such as "between 900 MiB and 1100 MiB" is checked: use MiB/GiB units, not MB/GB.

## Related notes

- [[LVM]]
- [[Filesystems]]
- [[Swap Space]]
- [[Add a Disk and Mount It Persistently]]
