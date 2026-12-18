---
title: "Adding Disks"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
aliases:
  - "Adding Disks (lsblk, MBR vs. GPT, fdisk, gdisk, parted & Cloud Volumes)"
tags: [devops, linux, rhcsa, linux-plus, partitioning, fdisk, gdisk, parted, gpt, mbr, lsblk, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Adding Disks (`lsblk`, MBR vs. GPT, `fdisk`, `gdisk`, `parted` & Cloud Volumes)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> Attaching a raw block device (AWS EBS, GCP Persistent Disk, VMware VMDK, or bare-metal NVMe) and taking it cleanly from **unpartitioned hardware → MBR/GPT partition table → kernel partition refresh → filesystem/LVM → persistent `/etc/fstab` mount** is a foundational skill tested on both **RHCSA** and **CompTIA Linux+**.
>
> The modern sysadmin layer on top of the exam objectives is **repeatability and non-ambiguity**: never trust a kernel device name to stay the same, always make the verification step machine-readable when a script is going to act on the result, and understand which cloud operations are whole-disk versus partition-table operations.

> [!abstract] What you will be able to do after this note
> - Identify the **right** new disk with `lsblk` before touching anything, and rescan buses when a disk doesn't show up
> - Choose **MBR or GPT** and explain why
> - Partition with `fdisk` (interactive), `parted -s` (scripted) and know where `gdisk`/`sgdisk`/`sfdisk` fit
> - Make the kernel see the change (`partprobe`, `partx`, `udevadm settle`)
> - Finish the job: filesystem or LVM, persistent mount by UUID, verification
> - Use stable device names (UUID, PARTUUID, by-id) and grow cloud volumes (`growpart`, `xfs_growfs`, `resize2fs`)
> - Practice everything safely with a **loopback disk**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **List, create, and delete partitions on GPT disks** (RHEL 10 wording; RHEL 9 also listed MBR, and Linux+/LPIC still expect it); create and configure file systems; mount persistently by UUID/label; swap partitions; LVM |
> | **CompTIA Linux+ (XK0-006)** | **1.2** Device management; **1.3** Storage. Topics: Storage: `lsblk`, `fdisk`, `parted`, `partprobe`, `mkfs`, `fstab`, device naming, LVM |
> | **LPIC-1 (v5.0)** | **102.1** Design hard disk layout; **104.1** Create partitions and filesystems; **104.3** Control mounting and unmounting of filesystems. Topics: `fdisk`, `gdisk`, `parted`, `mkfs`, `blkid`, device naming, mounting the new filesystem |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems |

> [!warning] Exam tip
> The exam disk is real. **Read the task for the exact device, size and filesystem**, run `lsblk` first, and finish with a **reboot-safe** result: filesystem created, mounted by `UUID=` in `/etc/fstab`, and checked with `mount -a` (or `findmnt --verify`). A partition that works until reboot scores zero.

---

## 0. Set Up a Practice Area (a Loopback "Disk")

You don't need real hardware. A sparse file can act as a disk:
```bash
truncate -s 2G /tmp/disk.img                       # sparse 2 GiB file: takes almost no real space
sudo losetup --find --show -P /tmp/disk.img        # attaches it, prints the device, e.g. /dev/loop0   (-P = scan for partitions)
lsblk /dev/loop0                                   # appears as a 2G "loop" device
export D=/dev/loop0                                # use the name printed above for the rest of this note
```
Partitions on a loop device are named `/dev/loop0p1`, `/dev/loop0p2` (a **`p`** before the number, as on NVMe).

**Clean up at the end:** `sudo umount /mnt/data 2>/dev/null; sudo losetup -d $D; rm /tmp/disk.img`.

> [!warning] Never practice on a disk that holds data
> Every command below that writes (`fdisk … w`, `parted -s`, `mkfs`, `wipefs -a`) destroys what was there. Always check the device name first (Section 1). In a VM, adding a spare virtual disk is the cleanest lab.

---

## 1. Discovering Newly Attached Disks Without Rebooting (`lsblk`)

> [!model] Mental model: six steps from a new disk to a mounted filesystem
> Adding storage is always the same pipeline, and skipping a step causes the classic failures: formatting the wrong disk (step 1), the kernel not seeing a new partition (step 4), or a mount that disappears at reboot or breaks the boot (step 6). Identify first, mount by UUID last.

```flow
title: From a blank disk to a persistent mount
1. identify | lsblk: the right disk, by size and serial
->
2. partition table | GPT (or MBR for old BIOS)
->
3. partition | fdisk, parted, or the whole disk for LVM
->
4. tell the kernel | partprobe, udevadm settle
->
5. filesystem or LVM | mkfs.xfs, pvcreate
->
6. mount by UUID in fstab | then test with mount -a
```

Modern Linux kernels (`udev`) detect hot-plugged NVMe and VirtIO (`/dev/nvme1n1`, `/dev/vdb`) drives automatically. On older VMware/SAN SCSI controllers (`/dev/sdb`), if a newly attached disk doesn't appear immediately, rescan the SCSI host bus without rebooting:

```bash
# 1. Inspect all block devices, partitions, sizes, filesystem types, UUIDs & mountpoints:
lsblk -f
lsblk -o NAME,SIZE,TYPE,FSTYPE,PARTTYPENAME,UUID,MOUNTPOINTS

# 2. Rescan SCSI host buses if a hot-added SAN/VMware disk is not yet visible:
for host in /sys/class/scsi_host/host*; do echo "- - -" | sudo tee "$host/scan" > /dev/null; done
```

`lsblk` reads the live kernel device tree via sysfs, not `/etc/fstab` or any stored configuration file. That makes it the authoritative answer to "what does the system actually see right now," and the first command to run before any destructive operation.

**How to recognize the new disk:** it has the **expected size**, **no children** (no partitions), **no `MOUNTPOINTS`**, and usually an empty `FSTYPE`. Other helpful commands: `sudo fdisk -l` (all disks, root needed), `ls -l /dev/disk/by-id/`, `dmesg | tail` (kernel messages from the attach), `journalctl -k -n 30`.

When the output feeds a script, prefer the JSON form over column parsing:

```bash
lsblk -Jf  # -J = JSON, -f includes FSTYPE and UUID
```

The root key is `blockdevices`, and the structure is stable enough for `jq` or `python -c 'import json,sys; ...'` to consume without brittle awk field counting. A read-only pre-flight check should look like this before anything is written:

```bash
lsblk -Jf /dev/nvme1n1 | jq -r '.blockdevices[] | [.name, .fstype // "none", (.mountpoints // [] | map(select(. != null)) | join(",") | if . == "" then "unmounted" else . end)] | @tsv'
```

If the target device is already formatted as a whole-disk filesystem, this step is what stops you from running `fdisk` over a live superblock.

> [!warning] `mountpoint` vs `mountpoints`
> Older `lsblk` (util-linux < 2.37, e.g. **RHEL 8**) emits a single `"mountpoint"` string. Newer versions (**RHEL 9/10, Ubuntu 22.04+**) emit a `"mountpoints"` **array**, and `null` entries for unmounted devices. A `jq` filter using `.mountpoint` silently returns `null` (looks "unmounted") on new systems, which is the dangerous direction. The filter above reads the array form; for both versions use `(.mountpoints // [.mountpoint])`.

---

## 2. Partition Table Standards: MBR (DOS) vs. GPT (Modern Standard)

| Feature | MBR (`dos` label), legacy | GPT (`gpt` label), modern standard |
| :--- | :--- | :--- |
| Maximum disk size | **2 TiB** hard ceiling (32-bit LBA sectors) | **8 ZiB** (64-bit LBA sectors) |
| Maximum partitions | 4 primary (or 3 primary + 1 extended containing logical partitions) | **128** primary partitions by default (no extended/logical complexity) |
| Metadata redundancy | Single MBR sector at LBA 0 (corrupted LBA 0 loses the partition table) | Primary GPT header at start **and** backup header at end of disk, with CRC32 checksums |
| Firmware boot support | Legacy BIOS | UEFI (requires a vfat **EFI System Partition**); BIOS via a small `bios_grub` partition |

The practical sysadmin distinction is not "old versus new" but **failure mode**. If an MBR disk's first sector is overwritten (by a stray `dd`, a misdirected bootloader install, or a hostile `wipefs`) the partition table is gone with no on-disk copy. GPT survives that class of accident because the backup header lives at the end of the disk, outside the region most accidental writes touch.

GPT also carries partition type GUIDs, which is why `lsblk -o PARTTYPENAME` can tell you "this partition is marked Linux LVM" without you having to remember that MBR uses a single-byte type code (`8e`). In automated environments, that label is a contract: LVM tooling, systemd generators, and cloud-init can all make decisions from it.

**Rule of thumb for new work: use GPT**, unless the disk is under 2 TiB **and** the machine boots only via old BIOS **and** you have a reason. The RHEL 10 RHCSA objective names **GPT disks only**; RHEL 9 and Linux+/LPIC also expect MBR (`o` in `fdisk`, `msdos` in `parted`), so know how to create both.

---

## 3. Partitioning Tools Compared (`fdisk`, `gdisk`, `parted`)

| Tool | Style | Labels | Notes |
| :--- | :--- | :--- | :--- |
| **`fdisk`** | Interactive; nothing is written until `w` | MBR and GPT | Default on both RHEL and Ubuntu; **know this one for the exam** |
| **`gdisk`** / `sgdisk` | Interactive / scriptable | GPT only | Package `gdisk` (both distros); `sgdisk` is the scripting form; can convert MBR→GPT |
| **`parted`** | Interactive **and** `-s` script mode | MBR and GPT | **Writes immediately** (no `w` step), good for automation |
| `sfdisk` | Scripting from a text description | MBR and GPT | Dump/restore partition layouts |
| `cfdisk` | Text menu | MBR and GPT | Friendly curses UI |

Modern `fdisk` (util-linux 2.23+; RHEL 8 to 10 and Ubuntu 20.04+) supports both MBR (`o`) and GPT (`g`) natively. Since util-linux 2.36 the `t` prompt also accepts **aliases** such as `lvm`, `swap`, `linux`, `uefi` and `raid` instead of GUIDs (tested with util-linux 2.39).

### Interactive `fdisk` Workflow (GPT + 10 GiB Partition + LVM Type Code)

```bash
sudo fdisk /dev/nvme1n1
# Inside fdisk interactive prompt:
#   g         -> Create a new empty GPT partition table ('o' for legacy MBR)
#   n         -> Add a new partition (accept default partition number 1 and first sector 2048)
#   +10G      -> Set size to 10 GiB (press Enter directly to use 100% of remaining disk)
#   t         -> Change partition type (enter 'L' to list codes:
#                  GPT: 'lvm' or 'E6D6D379-F507-44C2-A23C-238F2A3DF928' (Linux LVM)
#                       'swap' or '0657FD6D-A4AB-43C4-84E5-0933C84B4F4F' (Linux swap)
#                  MBR: '8e' = Linux LVM, '82' = Linux swap, '83' = Linux native)
#   p         -> Print partition table to verify before committing
#   w         -> Write partition table to disk and exit ('q' quits WITHOUT saving!)
```

`fdisk` is the right tool when a human is at the console and wants a confirmation loop. Two habits matter more than memorizing every prompt: **always run `p` before `w`**, and never assume the first sector is "obvious" on a disk that previously held a bootloader or another partition table. If old signatures are present, `fdisk` may refuse or offer to wipe them; on a repurposed disk, `wipefs -n` first is safer than discovering the conflict mid-write.

**Reading the prompts as a beginner:**
- *Partition number* (default 1) → accept.
- *First sector* → accept the default (2048 = 1 MiB alignment, correct for modern disks).
- *Last sector* → type `+10G`, or press Enter for "all remaining space".
- *Type* only matters if the partition is for **LVM, swap or EFI**; for a normal filesystem the default "Linux filesystem" is right.
- If you make a mistake **before `w`**: `d` deletes a partition; `q` quits and throws everything away; `o`/`g` starts a fresh table.

### Non-Interactive Scripted Partitioning (`parted` & `wipefs`)

In [[Ansible Basics|Ansible]] playbooks or cloud user-data provisioning scripts, use `parted -s` (`--script`):

```bash
# 1. Read-only signature check FIRST — never skip this in automation:
sudo wipefs -n /dev/nvme1n1

# 2. ONLY if the disk is being repurposed and you have confirmed it is disposable:
#    wipe old filesystem/RAID/GPT signatures BEFORE creating the new table
sudo wipefs -a /dev/nvme1n1

# 3. Create GPT label and a single 100% partition aligned optimally (-a optimal):
sudo parted -s -a optimal /dev/nvme1n1 mklabel gpt
sudo parted -s -a optimal /dev/nvme1n1 mkpart primary xfs 0% 100%
sudo parted -s /dev/nvme1n1 set 1 lvm on      # Optional: mark partition flag as LVM
```

> [!warning] Run `wipefs -a` before partitioning, not after
> On a whole disk, `wipefs -a` erases the partition-table signature, so running it *after* `mklabel`/`mkpart` **destroys the table you just created**. Wipe first, then partition. In the `parted mkpart` command, `primary` is just the partition **name** on GPT, and `xfs` is only a type hint: **it does not create a filesystem** (that is `mkfs.xfs`, Section 5).

The ordering above is deliberate. `parted -s` and `mkfs` execute without asking for confirmation the moment they are pointed at a device; the only protection against writing to the wrong disk is a read-only pre-check immediately before the write. `wipefs -n` lists existing filesystem, RAID, and partition-table signatures without removing them (**empty output means no signatures found**). `lsblk -Jf` confirms which device is actually the one you intend to target. Only after both checks should `mklabel` or `mkpart` run.

`parted` also has a `--wipesignatures` option for `mkpart`, but explicit `wipefs` before partitioning is easier to audit and works identically across partitioning tools. In Ansible, the pattern is:

```yaml
- name: Assert target device shows no conflicting signatures
  ansible.builtin.command:
    cmd: "wipefs -n {{ target_disk }}"
  become: true
  register: sig_check
  changed_when: false
  failed_when: sig_check.stdout | trim | length > 0

- name: Create GPT label
  community.general.parted:
    device: "{{ target_disk }}"
    label: gpt
    state: present
```

The `failed_when` guard is what separates a production-safe playbook from a lab script. It refuses to proceed when the disk already carries a filesystem or partition table, forcing an explicit decision rather than silently destroying data.

> [!note] Why the guard tests for any output
> `wipefs -n` prints a table whose header contains `UUID` only when signatures exist, and it labels partition tables by type (`gpt`, `PMBR`, `dos`), never with words like "PARTITION TABLE". Matching on specific strings misses cases; testing for **any output** covers every signature type. It also needs `become: true` (root).

---

## 4. Informing the Kernel of Partition Changes (`partprobe` / `udevadm settle`)

If you add or resize a partition on a disk that already has another mounted partition in use, the kernel may keep the old in-memory partition table until notified:

```bash
sudo partprobe /dev/nvme1n1
sudo udevadm settle
lsblk /dev/nvme1n1
```

These two commands solve different problems and are often run together for that reason:

- **`partprobe`** tells the kernel to re-read the partition table on the device. `fdisk` and `parted` already issue the underlying `BLKRRPART` / `BLKPG` ioctls after writing, so a manual `partprobe` is strictly necessary only when the tool did not refresh or when the table changed outside those tools.
- **`udevadm settle`** waits for the udev event queue to drain. It does not re-read the partition table itself; it ensures that the device nodes and `/dev/disk/by-*` symlinks corresponding to the new partitions exist before the next command tries to open them.

In scripts, the reliable sequence is `partprobe` → `udevadm settle` → `lsblk` verification. Accessing `/dev/nvme1n1p1` immediately after `partprobe` without settling can race the udev rules and produce "No such file or directory" even though the kernel already knows about the partition.

**When `partprobe` complains** (`Device or resource busy`, or "the kernel was unable to re-read the partition table"): a partition on that disk is mounted or otherwise in use. Options: unmount it, use **`sudo partx -u /dev/DISK`** (updates the kernel's view of changed partitions without touching ones in use), or reboot as a last resort. `partx -a` adds, `partx -d` removes partitions from the kernel view.

---

## 5. After the Partition: Filesystem (or LVM) and a Persistent Mount

A partition is just a container. To use it:

### Option A: a plain filesystem
```bash
sudo mkfs.xfs  /dev/nvme1n1p1               # RHEL default filesystem          (ext4: sudo mkfs.ext4 /dev/nvme1n1p1)
sudo mkdir -p /mnt/data
sudo mount /dev/nvme1n1p1 /mnt/data         # test mount (temporary)
sudo blkid /dev/nvme1n1p1                   # shows UUID="…" TYPE="xfs"
echo "UUID=$(sudo blkid -s UUID -o value /dev/nvme1n1p1)  /mnt/data  xfs  defaults,nofail  0 0" | sudo tee -a /etc/fstab   # no copy-paste typos
sudo systemctl daemon-reload                # regenerate mount units from fstab
sudo umount /mnt/data && sudo mount -a      # the real test: fstab alone must mount it
findmnt --verify                            # syntax/consistency check of fstab (util-linux 2.29+)
df -hT /mnt/data
```
`nofail` stops a missing disk from dropping the whole boot into **emergency mode**. It is a good habit for data disks, but **not** for filesystems the system needs to start. Details of filesystem types and mount options: [[Filesystems]], [[Mounts]].

### Option B: LVM (flexible, resizable)
```bash
sudo pvcreate /dev/nvme1n1p1                  # physical volume (partition type "Linux LVM" is conventional but optional)
sudo vgcreate vg_data /dev/nvme1n1p1
sudo lvcreate -n lv_data -L 5G vg_data
sudo mkfs.xfs /dev/vg_data/lv_data            # then mount it as above
```
See [[LVM]].

### Option C: swap
```bash
sudo mkswap /dev/nvme1n1p2 && sudo swapon /dev/nvme1n1p2
echo 'UUID=<uuid>  none  swap  defaults  0 0' | sudo tee -a /etc/fstab        # see [[Swap]]
```

---

> [!lab] Lab `disk-partition`: Partition a new disk and mount it by UUID [VM]
> On the first spare disk, create a GPT partition of 1 GiB, format it XFS, and mount it on `/data` at boot by its UUID. `lab setup` prints nothing about the disk; find it yourself with `lsblk`.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup disk-partition
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check disk-partition
> ```
>
> - [ ] Lab `disk-partition` passed

## 6. Persistent Device Naming: Why `/dev/sdb` Is Not a Contract

The kernel device names `sda`, `vdb`, and `nvme1n1` are discovery-order artifacts. They are created dynamically, can change across reboots, after a cable swap, after adding a disk, or during hot-plug, and an `/etc/fstab` or script that hardcodes `/dev/sdb` can silently point at a different device on the next boot. `udev` maintains stable symlinks under `/dev/disk/` to solve this, but the symlink families have different reliability characteristics.

| Symlink family | Basis | Persistence caveat |
| :--- | :--- | :--- |
| `/dev/disk/by-uuid/` | Filesystem UUID | Tied to the filesystem, not the disk; changes if the filesystem is recreated |
| `/dev/disk/by-label/` | Filesystem label | Human-chosen; not unique unless you enforce uniqueness |
| `/dev/disk/by-partuuid/` | **GPT partition** UUID | Stays with the partition entry even if the filesystem is recreated; does not exist for filesystem-less or whole-disk use |
| `/dev/disk/by-id/` | Hardware serial / WWN / NVMe namespace identifiers | Persistent for disks; for partitions, the partition number is appended and can shift if partitions are reordered |
| `/dev/disk/by-path/` | Physical PCI/SCSI path | Changes if the disk is moved to a different port or controller |

For `/etc/fstab`, `UUID=` is the default recommendation because it follows the filesystem through partition-table changes and disk replacements with cloned data. For scripts that need to identify the disk itself, not its current filesystem, `/dev/disk/by-id/` is the right layer. For NVMe, udev constructs the by-id link from namespace identifiers in priority order (newer udev versions: UUID from the NS ID Descriptor list, NVMe 1.3+ → NGUID → EUI-64 → vendor+serial+model+NSID fallback), so the exact link names differ between distro releases. You can inspect what udev has decided:

```bash
udevadm info --query=symlink --name=/dev/nvme1n1
ls -l /dev/disk/by-id/ | grep nvme1n1
```

The modern principle is not "always use UUID" or "always use by-id," but **match the identifier to the object whose identity you care about**. `/etc/fstab` cares about the filesystem → UUID. An automation script deciding "is this the scratch disk?" cares about the physical device → by-id. A diagnostic command cares about the current kernel view → `lsblk`.

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Default partition tool to learn | `fdisk`; `parted`; `gdisk` | `fdisk`; `parted`; `cfdisk` |
| Install `gdisk` / `parted` | `dnf install gdisk parted` (`parted` usually present) | `apt install gdisk parted` |
| Default new-data filesystem | **XFS** (`mkfs.xfs`) | **ext4** (`mkfs.ext4`) |
| Grow filesystem | XFS: `xfs_growfs <mountpoint>` (**cannot shrink**); ext4: `resize2fs <device>` | ext4: `resize2fs <device>`; XFS: `xfs_growfs <mountpoint>` |
| `growpart` package | `cloud-utils-growpart` | `cloud-guest-utils` |
| `lsblk` JSON key for mounts | RHEL 8: `mountpoint`; RHEL 9/10: `mountpoints` (array) | 20.04: `mountpoint`; 22.04+: `mountpoints` |
| Tool that applies fstab | `mount -a`; `systemctl daemon-reload` | same |
| Boot-time mount failures | Emergency shell; `systemctl status`, fix `/etc/fstab` | same (use `nofail` for data disks) |
| SELinux context on new mount | `restorecon -Rv /mnt/data` and `semanage fcontext` if a service uses it | n/a (AppArmor profiles may need the path) |
| Disk-in-use check | `lsof`, `fuser -vm /mnt/data` | same |

---

## 8. What You Will Stumble Upon at Work (Cloud & Virtualization Realities)

1. **Whole-Disk Formatting vs. Partitioned Disks in Cloud Environments:**
   - On AWS EBS or GCP Persistent Disks, you will frequently see teams format the raw block device directly (`sudo mkfs.xfs /dev/nvme1n1` with no partition table) because resizing a cloud volume (`aws ec2 modify-volume`) then requires only a single command (`sudo xfs_growfs /mnt/data`) without resizing partitions first.
   - Caveat: always check `lsblk -f` before partitioning an unfamiliar disk. Running `fdisk` on a whole-disk formatted volume will overwrite its superblock. Whole-disk formatting is a legitimate choice on single-purpose cloud data volumes; it is not a legitimate assumption about an unknown disk.
2. **Cloud-Init Auto-Grow (`growpart`) on Root Volumes:**
   - When you expand an AWS EC2 or Azure root EBS disk from 20 GB to 100 GB in the cloud console, cloud-init automatically invokes `growpart /dev/nvme0n1 1` + `resize2fs`/`xfs_growfs` on reboot, or you can run `sudo growpart /dev/nvme0n1 1` live without rebooting. (Note the **space** between disk and partition number: `nvme0n1 1`, not `nvme0n1p1`.)
   - `growpart` resizes the partition to fill available disk space; it does not resize the filesystem. The full online sequence is: console/API expands the block device → `growpart <disk> <partition-number>` → `resize2fs` for ext4 or `xfs_growfs <mountpoint>` for XFS → `df -h` verification. XFS growth targets the **mountpoint**, not the raw device, which is a common scripting mistake.
   - cloud-init's `cc_growpart` module defaults to `mode: auto` and `devices: ["/"]`, which is why root volumes grow automatically on many images; the module is enabled by default on the root partition and is a per-always module, not a one-shot provisioner. If a cloud image is not growing its root partition, check whether `growpart` is installed and whether `/etc/growroot-disabled` exists; both growroot and `cc_growpart` honor that file.
3. **Device Naming Evolution (`hdX` → `sdX` → `vdX` → `nvme0n1p1`):**
   - IDE drives (`hda`, obsolete), SCSI/SATA/SAS (`sda1`), KVM/QEMU VirtIO (`vda1`), and modern NVMe (`nvme0n1p1`). The NVMe scheme is `/dev/nvme<CONTROLLER_NUMBER>n<NAMESPACE>p<PARTITION>`: `nvme0` is the first registered controller, `n1` is namespace 1 on that controller, and `p1` is the first partition on that namespace. The `n` is not "number"; it stands for **namespace**. NVMe controllers can expose multiple namespaces, which is why the controller and namespace are separate identifiers rather than one flat device number.
   - Always rely on `UUID=` in `/etc/fstab` rather than hardware device names. For script logic that must identify the physical disk, use `/dev/disk/by-id/` and verify with `udevadm info --query=symlink`.
4. **The wrong disk:** device letters shift when you attach another volume (`vdb` becomes `vdc`). Confirm by **size and serial** (`lsblk -o NAME,SIZE,SERIAL,MODEL`) every time, never from memory.
5. **AWS NVMe naming:** the console says `/dev/sdf`, the OS shows `/dev/nvme1n1`. Map them with `lsblk -o NAME,SERIAL` (the serial is the EBS volume ID) or `nvme list`.
6. **Reboots into emergency mode** after a bad `/etc/fstab` entry or a disk detached in the console: add `nofail` for non-essential disks and always test with `mount -a` before rebooting.
7. **A "new" disk that isn't empty:** a disk cloned from a snapshot already has a filesystem. `mkfs` would erase the data; check with `lsblk -f` and `blkid` first.
8. **Duplicate UUIDs** after cloning/snapshotting a disk and attaching it to the same host (XFS refuses to mount: `nouuid` option or `xfs_admin -U generate`; ext4: `tune2fs -U random`). LVM has the same problem with duplicate VG names.
9. **Hypervisor-side resize** needs a rescan before Linux sees the new size: `echo 1 | sudo tee /sys/class/block/sdb/device/rescan` (SCSI); NVMe/virtio usually update by themselves.
10. **Alignment:** use the 1 MiB default start (sector 2048) and `parted -a optimal`; odd starts hurt performance on SSDs and RAID.
11. **Encrypted or multipath disks** (`dm-crypt/LUKS`, `multipath`) show up as `crypt`/`mpath` devices; don't partition the underlying paths directly.
12. **Containers/Kubernetes** hand you volumes as PVCs; you rarely partition them, but you do format and grow them with the same tools.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `/dev/sdb1` in `/etc/fstab` | `UUID=…` (or `LABEL=`/`PARTUUID=`) | Names change |
| `fdisk` with MBR (`o`) on new disks | GPT (`g`) | 2 TiB limit, redundancy, 128 partitions |
| Extended/logical partitions | GPT, or LVM | No 4-partition limit |
| `fdisk -l` parsed by `awk` | `lsblk -J`, `lsblk -P`, `lsblk -no` with `jq` | Machine-readable |
| Rebooting to see a new partition | `partprobe`/`partx -u`/`udevadm settle` | No downtime |
| Fixed partition layouts | **LVM** or whole-disk volumes in cloud | Grow without repartitioning |
| `parted` interactive in scripts | `parted -s`, `sgdisk`, `sfdisk`, Ansible `community.general.parted`/`lvg`/`filesystem`/`mount` | Idempotent automation |
| Hand-edited partition tables on cloud VMs | `cloud-init` `disk_setup`, `fs_setup`, `mounts` modules; Terraform + `user_data` | Repeatable builds |
| Installer-time partitioning only | Kickstart (`part`, `logvol`) / Ubuntu autoinstall (`storage:`) | Unattended installs |
| Manual `mke2fs`-then-`mount` per host | Configuration management (Ansible, Puppet) | Consistency, audit |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Partitioning the wrong disk** (the root disk is `/dev/sda` or `nvme0n1`; the new one is often `sdb`/`nvme1n1`, but verify).
> 2. **Forgetting `w`** in `fdisk` (nothing is saved) or typing `q` by reflex.
> 3. **Creating a partition and not a filesystem** (`mount: wrong fs type, bad option, bad superblock`).
> 4. **Mounting with `mount` only** and never adding `/etc/fstab`, so the mount vanishes on reboot.
> 5. **Using `/dev/sdb1` in fstab** instead of `UUID=`.
> 6. **Skipping `mount -a`** and finding a typo only at reboot.
> 7. **Running `mkfs` on the disk (`/dev/sdb`) when you meant the partition (`/dev/sdb1`)**, or the reverse.
> 8. **MBR on a disk larger than 2 TiB** (the rest is unusable).
> 9. **Growing the partition but not the filesystem** (`growpart` without `xfs_growfs`/`resize2fs`).
> 10. **Running `xfs_growfs` on the device** instead of the mountpoint.
> 11. **Trying to shrink XFS** (not supported; back up, recreate, restore).
> 12. **`wipefs -a`/`dd` on the wrong target** with no `wipefs -n` check first.

---

## 11. Hands-On Certification Checklist

- [ ] Attach a spare virtual disk (or create a 2 GB loopback disk via `truncate -s 2G /tmp/disk.img && sudo losetup -fP /tmp/disk.img`), create a GPT partition table with `fdisk`, and create two partitions (one Linux filesystem, one Linux LVM)
- [ ] Run `sudo partprobe` and `sudo udevadm settle`, then inspect partition types and UUIDs with `lsblk -o NAME,SIZE,FSTYPE,PARTTYPENAME,UUID`
- [ ] Practice non-interactive GPT partitioning using `sudo parted -s -a optimal <dev> mklabel gpt` and `mkpart`
- [ ] Before the automated run, execute `wipefs -n <dev>` and `lsblk -Jf <dev>` and explain what each output tells you about whether the write is safe
- [ ] Use `udevadm info --query=symlink --name=<dev>` to list the persistent symlinks for the disk and identify which one you would use in a script versus in `/etc/fstab`
- [ ] On a cloud instance (or a local VM with cloud-init), run `growpart <disk> <partnum>` followed by the correct filesystem grow command for the installed filesystem type, and verify with `df -h`
- [ ] Format the first partition with XFS (RHEL) or ext4 (Ubuntu), mount it, add a `UUID=` line to `/etc/fstab`, and prove it with `umount` + `mount -a` + `findmnt --verify`
- [ ] Turn the second partition into a PV/VG/LV and mount the LV the same way
- [ ] Make a partition for swap, enable it with `swapon`, and make it persistent
- [ ] Convert the same disk between `dos` and `gpt` labels on the loop device and compare `fdisk -l` output
- [ ] Delete a partition in `fdisk` **before** pressing `w`, then repeat and recover it by re-creating it with the same start sector (and notice the data is still there if no `mkfs` ran)
- [ ] Write a pre-flight script that refuses to continue if `wipefs -n` prints anything or the device is mounted
- [ ] Clean up: `umount`, `losetup -d`, remove the image, delete your test lines from `/etc/fstab`

---

## 12. Self-Check Questions

> [!question]- 1. Which command shows what block devices the kernel sees right now?
> `lsblk` (or `lsblk -f` with filesystems and UUIDs). It reads sysfs, not `/etc/fstab`.

> [!question]- 2. Give two advantages of GPT over MBR.
> Disks over 2 TiB (up to 8 ZiB), 128 partitions without extended/logical types, and a backup header plus CRC checksums.

> [!question]- 3. In `fdisk`, which keys create a GPT table, add a partition, change the type, print, and save?
> `g`, `n`, `t`, `p`, `w`.

> [!question]- 4. What does `partprobe` do and what does `udevadm settle` do?
> `partprobe` asks the kernel to re-read the partition table; `udevadm settle` waits for udev to finish creating device nodes and symlinks.

> [!question]- 5. Why use `UUID=` in `/etc/fstab` instead of `/dev/sdb1`?
> Kernel names can change between boots; UUIDs belong to the filesystem.

> [!question]- 6. What is the correct order: `wipefs -a` and `parted mklabel`?
> `wipefs` first (to clear old signatures), then `mklabel`. Wiping afterwards erases the new table.

> [!question]- 7. After `growpart`, which command grows an XFS filesystem and what is its argument?
> `xfs_growfs <mountpoint>` (not the device). For ext4: `resize2fs <device>`.

> [!question]- 8. What does the `n` in `nvme0n1p1` mean?
> Namespace. `nvme0` is the controller, `n1` the namespace, `p1` the partition.

> [!question]- 9. How do you test that an fstab entry is correct without rebooting?
> `sudo umount <mp>; sudo mount -a`, plus `findmnt --verify`.

> [!question]- 10. Which identifier would you use to recognize "the scratch disk" in a script, and which in fstab?
> `/dev/disk/by-id/…` for the physical disk; `UUID=` for the filesystem in fstab.

> [!question]- 11. How can a disk be "full" size but `lsblk` shows no partitions and a filesystem type?
> It was formatted whole-disk (common in the cloud); partitioning it would destroy that filesystem.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Scripting layouts, UEFI/boot partitions, GPT repair, secure erase, and cloud-init storage modules.

### A1. Scripted layouts with `sfdisk` and `sgdisk`
```bash
sudo sfdisk --dump /dev/vda > layout.txt                         # save a layout
sudo sfdisk /dev/vdb < layout.txt                                # clone it onto another disk (same size or larger)
printf 'label: gpt\n,10G,L\n,,U\n' | sudo sfdisk /dev/vdb        # 10 GiB Linux + the rest as EFI System (shortcuts: L Linux, S swap, U EFI, V LVM, R RAID; E is MBR-extended only)
sudo sgdisk -n1:0:+10G -t1:8300 -c1:data /dev/vdb                # GPT partition 1, type Linux, named "data"
sudo sgdisk -R=/dev/vdc /dev/vdb && sudo sgdisk -G /dev/vdc      # replicate partition table to vdc, then randomize GUIDs
```

### A2. A boot disk needs more than a data disk
A UEFI system needs an **EFI System Partition** (FAT32, ~512 MiB–1 GiB, mounted at `/boot/efi`), often a separate `/boot` (1 GiB), and the rest for `/` (LVM or plain). BIOS-on-GPT needs a 1 MiB `bios_grub` partition. Don't build these by hand unless you must; use the installer, Kickstart/autoinstall, or `bootc`/image builders. See [[12 - Booting Linux]].

### A3. GPT damage and repair
```bash
sudo gdisk -l /dev/sdb                  # reports "Main and backup partition tables differ" or "corrupt"
sudo sgdisk -e /dev/sdb                 # move the backup header to the true end of a (grown) disk
sudo gdisk /dev/sdb                     # then: r (recovery menu) → b/c (use backup/main header) → w
```
After growing a **virtual disk** under a GPT table, the backup header is stranded in the middle; `sgdisk -e` (or `parted` offering to "Fix") moves it. `growpart` does this for you.

### A4. Secure and fast erase
```bash
sudo wipefs -a /dev/vdb                 # signatures only (quick, not secure)
sudo blkdiscard /dev/vdb                # TRIM the whole SSD/virtual disk (fast; data not recoverable on most devices)
sudo shred -n1 -v /dev/vdb              # overwrite (slow; not meaningful on SSD wear-levelling or cloud volumes)
```
For decommissioned cloud volumes rely on the provider's deletion and, if required, **encryption + key destruction** (LUKS).

### A5. cloud-init declarative storage
```yaml
#cloud-config
disk_setup:
  /dev/nvme1n1:
    table_type: gpt
    layout: true          # one partition using the whole disk
    overwrite: false      # SAFETY: refuse if the disk already has a table/filesystem
fs_setup:
  - label: data
    filesystem: xfs
    device: /dev/nvme1n1
    partition: 1
mounts:
  - [ /dev/nvme1n1p1, /mnt/data, xfs, "defaults,nofail", "0", "2" ]
```
Remember: device names in user-data are still names. Prefer by-id or a label where the platform allows, and keep `overwrite: false`.

### A6. Use LVM or Stratis when you expect change
LVM lets you add disks to a volume group and grow online; **Stratis** (RHEL) and **ZFS/Btrfs** pool disks with snapshots. Choose them for data that will grow; keep plain partitions for simple, fixed roles ([[LVM]]).

### A7. Check health before trusting a disk
`sudo smartctl -a /dev/sdb` (package `smartmontools`), `nvme smart-log /dev/nvme1`, `badblocks` (slow, read-only by default), and monitoring (`node_exporter` disk metrics, `smartd`).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| See disks and partitions | `lsblk -f` · `lsblk -o NAME,SIZE,TYPE,FSTYPE,UUID,MOUNTPOINTS` |
| Machine-readable | `lsblk -Jf` + `jq` (mounts key: `mountpoints` on RHEL 9/10 / Ubuntu 22.04+) |
| Rescan SCSI bus | `echo "- - -" \| sudo tee /sys/class/scsi_host/hostN/scan` |
| Signature pre-check | `sudo wipefs -n DEV` |
| Wipe signatures (destructive) | `sudo wipefs -a DEV` (**before** partitioning) |
| Interactive partitioning | `sudo fdisk DEV`: `g` `n` `t` `p` `w` |
| GPT label (MBR: `o`) | `g` in fdisk · `parted -s DEV mklabel gpt` |
| Scripted partition | `parted -s -a optimal DEV mkpart primary xfs 0% 100%` |
| Mark as LVM | `t` → `lvm` in fdisk · `parted -s DEV set 1 lvm on` |
| Refresh kernel view | `partprobe DEV` · `partx -u DEV` · `udevadm settle` |
| Filesystem | `mkfs.xfs PART` · `mkfs.ext4 PART` |
| UUID | `blkid PART` · `lsblk -f` |
| Persist | `UUID=… /mnt/data xfs defaults,nofail 0 0` → `mount -a` · `findmnt --verify` |
| Stable names | `ls -l /dev/disk/by-{uuid,partuuid,id,path}` · `udevadm info --query=symlink --name=DEV` |
| Grow in the cloud | `growpart DISK N` → `xfs_growfs MOUNTPOINT` / `resize2fs PART` → `df -h` |
| Loopback lab | `truncate -s 2G f && sudo losetup -fP --show f` · cleanup `sudo losetup -d DEV` |

---

Connections

- Parent: [[11 - Disks and Filesystems]]
- Sibling Sub-Nodes: [[Inodes]], [[Filesystems]], [[Mounts]], [[LVM]], [[Swap Space|Swap]]
- Related Spine Notes: [[12 - Booting Linux]], [[Available Memory / Disk]]
