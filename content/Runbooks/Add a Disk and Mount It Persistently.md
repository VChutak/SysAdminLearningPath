---
title: "Add a Disk and Mount It Persistently"
type: runbook
tags: [runbook, storage, rhcsa]
created: 2026-12-13
---
> [!abstract] Goal
> Take a new, empty disk, give it a GPT partition with an XFS file system, and mount it at `/data` so it comes back after every reboot. An example runbook: edit it into your own words, or use it as a model for new ones.

## Before you start

- [ ] Root or sudo access on the machine
- [ ] The new disk is attached and **empty** (everything on it will be erased)
- [ ] A snapshot of the VM, if you are practising

## Steps

### 1. Find the new disk

The new disk has no partitions and no mount point. Note its name (here `/dev/vdb`).

```bash
lsblk                     # the new disk shows up without partitions
sudo fdisk -l /dev/vdb    # confirm size and that it is empty
```

### 2. Create a GPT label and one partition

```bash
sudo parted /dev/vdb mklabel gpt
sudo parted /dev/vdb mkpart data xfs 1MiB 100%
sudo udevadm settle       # wait for /dev/vdb1 to appear
lsblk /dev/vdb
```

### 3. Make the file system

```bash
sudo mkfs.xfs /dev/vdb1
```

### 4. Create the mount point and find the UUID

Device names can change between boots; UUIDs do not.

```bash
sudo mkdir -p /data
sudo blkid /dev/vdb1      # copy the UUID="..." value
```

### 5. Add it to /etc/fstab

Append one line (use your UUID):

```bash
echo 'UUID=<your-uuid>  /data  xfs  defaults  0 0' | sudo tee -a /etc/fstab
```

### 6. Mount everything from fstab

```bash
sudo systemctl daemon-reload
sudo mount -a             # no output means no errors
```

## Verify

```bash
findmnt --verify          # checks /etc/fstab for mistakes
findmnt /data             # shows the device and file system
df -h /data
```

Reboot once and run `findmnt /data` again. A typo in `/etc/fstab` can drop the system into emergency mode, which is why `findmnt --verify` comes first.

## Roll back

```bash
sudo umount /data
sudo sed -i '\#/data #d' /etc/fstab   # remove the fstab line
sudo wipefs -a /dev/vdb1 && sudo wipefs -a /dev/vdb
```

## Pitfalls

- Using `/dev/vdb1` instead of the UUID in fstab: works until the disk order changes.
- Forgetting `mount -a` before rebooting: you find the fstab typo at boot time instead.
- Running `mkfs` on the wrong disk. Check `lsblk` twice.
- Add `nofail` to the options for disks that may be missing at boot, so the machine still starts.

## Related notes

- [[Adding Disks]]
- [[Filesystems]]
- [[Mounts]]
