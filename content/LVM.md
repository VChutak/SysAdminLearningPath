---
title: "LVM"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
aliases:
  - "LVM exp"
  - "LVM — Logical Volume Manager (PV → VG → LV, Online Resize & Snapshots)"
  - "LVM_exp"
  - "Logical Volume Manager"
tags: [devops, linux, rhcsa, linux-plus, lvm, pvcreate, vgcreate, lvcreate, lvextend, storage, sysadmin]
category: Linux Roadmap
verified: 2026-12-23
---

# LVM — Logical Volume Manager (`PV` → `VG` → `LV`, Online Resize & Snapshots)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+)
> **LVM (Logical Volume Manager)** puts a flexible layer between your disks and your filesystems. Instead of fixed partitions that are hard to resize, you **pool** disks (or partitions) into a **Volume Group** and cut **Logical Volumes** out of that pool. LVs can be **grown while mounted**, can **span several disks**, can be **moved** between disks, and can be **snapshotted**. RHEL installs onto LVM by default (`/dev/mapper/rhel-root`), and so does Ubuntu Server (`ubuntu-vg/ubuntu-lv`). On the RHCSA, creating, extending, and mounting LVs (often with a **specific extent size or extent count**) is a core storage task that must **survive a reboot**.

> [!abstract] What you will be able to do after this note
> - Explain PVs, VGs, LVs, and **physical extents (PEs)**
> - Build a full stack: partition → `pvcreate` → `vgcreate` (with a chosen PE size) → `lvcreate` (by size, by extent count, by percentage) → filesystem → fstab
> - **Grow** an LV and its filesystem online, including after adding a new disk or after a cloud disk was enlarged
> - **Shrink** ext4 safely, and know why XFS can't be shrunk
> - Create, mount, and roll back **snapshots**, and size them so they don't fail
> - Inspect, rename, and cleanly **remove** LVM objects
> - Recognize the RHEL 9/10 **LVM devices file**, Stratis, and VDO when you meet them

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create and remove physical volumes*; *assign physical volumes to volume groups*; *create and delete logical volumes*; **extend existing logical volumes**; *add new partitions and logical volumes, and swap to a system non-destructively*; mount by UUID or label (see [[Mounts]]) |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage. Topics: System Management: LVM (pv/vg/lv commands, resizing, snapshots) |
> | **LPIC-1 (v5.0)** | **102.1** Design hard disk layout. Topics: Basic LVM features as part of disk layout design (deeper LVM is LPIC-2 203/204) |
> | **LFCS** | Storage: Configure and manage LVM storage |

> [!warning] Exam tip
> Read the task wording precisely: **"extent size 16 MiB"** means `vgcreate -s 16M`; **"100 extents"** means `lvcreate -l 100` (lowercase **l**), while **"size 400 MiB"** means `lvcreate -L 400M` (uppercase **L**). After every change: `lvs`, `df -hT`, `findmnt`, then `findmnt --verify && systemctl daemon-reload && mount -a`. Exam content is under NDA and changes between versions; persistence after reboot is the constant.

---

## 0. Set Up a Practice Area

Add **three extra virtual disks** (e.g. 2 GiB, 2 GiB, 5 GiB) to each VM in your hypervisor, then snapshot the VMs.

```bash
lsblk                                   # new disks: vdb, vdc, vdd (or sdb..., nvme1n1...)
sudo dnf install -y lvm2                # RHEL: normally already installed
sudo apt install -y lvm2 xfsprogs       # Ubuntu: lvm2 is on Server; xfsprogs may be missing
```

> [!note] Don't practice on the disk that holds your OS
> `lsblk -f` and `sudo pvs` show what's in use. Your system VG (`rhel` / `ubuntu-vg`) lives on the first disk. Leave it alone until Section 3.4.

---

## 1. The Three-Layer LVM Architecture

> [!model] Mental model: disks become a pool, the pool is cut into volumes
> LVM puts a pool between disks and filesystems. Disks (PVs) pour their space into a **volume group**, a pool of equal-size extents. **Logical volumes** are cut from the pool, and a filesystem never knows which disk its blocks are on. That indirection is the whole point: grow an LV by adding a disk to the pool, without moving data or unmounting.

```layers
title: LVM: from disks to mounted filesystems (top layer is what you use)
/srv/data | XFS, mkfs.xfs ;; /var/log/app | ext4, mkfs.ext4
lv_data | /dev/vg_enterprise/lv_data (lvcreate) ;; lv_logs | /dev/vg_enterprise/lv_logs (lvcreate)
vg_enterprise | one pool of 4 MiB extents (vgcreate, vgextend)
/dev/nvme1n1 | PV (pvcreate) ;; /dev/nvme2n1p1 | PV (pvcreate)
```

| Term | What it is | Analogy |
| :--- | :--- | :--- |
| **PV** (Physical Volume) | A disk or partition initialized for LVM (`pvcreate` writes a small LVM label + metadata area) | Bricks |
| **VG** (Volume Group) | A pool made of one or more PVs | A pile of bricks |
| **PE** (Physical Extent) | The VG's allocation unit, **4 MiB by default** (set at `vgcreate -s`). All LV sizes are whole multiples of the PE size | One brick |
| **LV** (Logical Volume) | A virtual block device carved from a VG. You put a filesystem (or swap) on it | A wall built from bricks |
| **LE** (Logical Extent) | An LV's extent; it maps to a PE on some PV | |

**Device names for an LV** (all the same thing):
- `/dev/vg_data/lv_web` (friendly symlink)
- `/dev/mapper/vg_data-lv_web` (device-mapper name; a `-` in a VG/LV name is doubled: `vg-data` → `vg--data`)
- `/dev/dm-3` (the real kernel node; **don't** use it in fstab, the number can change)

---

## 2. Step-by-Step LVM Provisioning (`pvcreate` → `vgcreate` → `lvcreate`)

### 2.1 (Optional) Partition the disk first

You can use a **whole disk** as a PV, or a **partition**. Many admins (and RHCSA tasks that say *"create a partition…"*) use a partition, so other tools see the disk is in use (see [[Adding Disks]]).
```bash
sudo parted -s /dev/vdb mklabel gpt mkpart lvm1 1MiB 100% set 1 lvm on
sudo udevadm settle; lsblk /dev/vdb
```
- The partition **type flag** (`lvm`; GPT GUID `E6D6D379-F507-44C2-A23C-238F2A3DF928`; MBR type `8e`; `gdisk` code `8e00`) is a **label for humans and tools**. `pvcreate` works without it, but set it anyway.

### 2.2 Create PVs, a VG, and LVs

```bash
# 1. Physical Volumes
sudo pvcreate /dev/vdb1 /dev/vdc
sudo pvs                                   # PV, VG (empty = not in a VG yet), PSize, PFree
sudo pvdisplay /dev/vdb1                   # full details

# 2. Volume Group (default PE size 4 MiB; custom with -s)
sudo vgcreate vg_data /dev/vdb1 /dev/vdc
sudo vgcreate -s 16M vg_exam /dev/vdd      # (separate example: 16 MiB extents)
sudo vgs                                   # VSize (total) and VFree (unallocated!)
sudo vgdisplay vg_data | grep -E 'PE Size|Total PE|Free  PE'

# 3. Logical Volumes
sudo lvcreate -L 1G   -n lv_postgres vg_data    # A: exact size (-L, uppercase; units M/G/T)
sudo lvcreate -l 50   -n lv_audit    vg_exam    # B: number of EXTENTS (-l, lowercase): 50 × 16 MiB = 800 MiB
sudo lvcreate -l 25%VG -n lv_logs    vg_data    # C: percentage of the whole VG
sudo lvcreate -l 100%FREE -n lv_backups vg_data # D: all remaining free space
sudo lvs                                         # LV, VG, Attr, LSize
sudo lvs -o +devices                             # which PVs each LV lives on
sudo lvdisplay /dev/vg_data/lv_postgres
```

> [!tip] Size units
> `-L 500M`, `-L 2G`: LVM units are **binary** (M = MiB, G = GiB). If the size isn't a multiple of the PE size, LVM **rounds up** (`Rounding up size to full physical extent`). That's normal, but check it matches what an exam task asked for.

### 2.3 Filesystem and persistent mount

```bash
sudo mkfs.xfs /dev/vg_data/lv_postgres
sudo mkdir -p /var/lib/pgsql
sudo cp -a /etc/fstab /etc/fstab.bak.$(date +%F_%H%M%S)
echo '/dev/mapper/vg_data-lv_postgres  /var/lib/pgsql  xfs  defaults  0 0' | sudo tee -a /etc/fstab
sudo findmnt --verify && sudo systemctl daemon-reload && sudo mount -a
df -hT /var/lib/pgsql
```
- For LVs, the `/dev/mapper/VG-LV` (or `/dev/VG/LV`) path in fstab is **stable**, because it's derived from names, not from discovery order. `UUID=` works too (and is what an exam task means if it says *"mount by UUID"*).
- Use `nofail` for **non-essential** data volumes (see [[Mounts]]). For a database's data directory, failing loudly at boot is often better than the DB starting on an empty directory.
- **Swap on an LV:** `lvcreate -L 1G -n lv_swap vg_data && mkswap /dev/vg_data/lv_swap`, fstab `/dev/mapper/vg_data-lv_swap none swap defaults 0 0`, `swapon -a` (see [[Swap Space|Swap]]).

---

> [!lab] Lab `lvm-create`: Build storage with LVM [VM]
> Use both spare disks as physical volumes in a volume group `vgdata`. Create a 2 GiB logical volume `lvweb` with ext4, mounted on `/srv/web` at boot.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup lvm-create
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check lvm-create
> ```
>
> - [ ] Lab `lvm-create` passed

## 3. Expanding LVM Storage Online (RHCSA Must-Know)

Growing is done **while mounted**, for both XFS and ext4.

### 3.1 The VG has free space (`vgs` shows `VFree > 0`)
```bash
sudo lvextend -r -L +500M /dev/vg_data/lv_postgres     # grow BY 500 MiB (+), and grow the filesystem (-r)
sudo lvextend -r -L 2G    /dev/vg_data/lv_postgres     # grow TO 2 GiB total (no +)
sudo lvextend -r -l +100%FREE /dev/vg_data/lv_postgres # take all remaining free space
df -hT /var/lib/pgsql
```
- **`-r` (`--resizefs`)** runs the filesystem resize right after the LV resize (via `fsadm`; newer lvm2 uses `--fs resize`). It's **two steps** in one command, not one atomic operation: if the filesystem step fails, the LV is already bigger, and you finish by hand.
- **Forgot `-r`?** `lvs` shows the new size but `df` shows the old one. Fix it:
  ```bash
  sudo xfs_growfs /var/lib/pgsql            # XFS: takes the MOUNTPOINT
  sudo resize2fs /dev/vg_data/lv_logs       # ext4: takes the DEVICE
  ```

### 3.2 The VG is full: add a new disk
```bash
sudo pvcreate /dev/vdd                        # 1. new PV
sudo vgextend vg_data /dev/vdd                # 2. add it to the VG
sudo vgs vg_data                              # VFree grew
sudo lvextend -r -L +1G /dev/vg_data/lv_postgres   # 3. grow LV + filesystem
```

### 3.3 The disk itself got bigger (cloud volume / VM disk resized)
Very common at work: someone enlarges the EBS/Azure/VMware disk, and you must make Linux use it.
```bash
lsblk                                          # disk shows the new size; partition doesn't yet
sudo growpart /dev/vda 3                       # grow partition 3 to the end (cloud-utils-growpart / cloud-guest-utils)
sudo pvresize /dev/vda3                        # PV now uses the bigger partition
sudo vgs                                       # VFree > 0
sudo lvextend -r -l +100%FREE /dev/rhel/root   # grow the LV and filesystem
```
(If the PV is a **whole disk** with no partition, skip `growpart`; just `pvresize /dev/vdb`.)

### 3.4 Growing the system's root LV
```bash
sudo lvs                      # RHEL: rhel/root, rhel/swap (and maybe rhel/home)
                              # Ubuntu: ubuntu-vg/ubuntu-lv
sudo vgs                      # free space?
sudo lvextend -r -L +5G /dev/rhel/root
sudo lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
```

> [!note] Ubuntu's installer leaves space unused on purpose
> The Ubuntu Server installer often creates `ubuntu-lv` with only part of the VG (e.g. 100 GiB or about half the disk) and leaves the rest **free** in `ubuntu-vg`. A "full" Ubuntu server with a large disk usually just needs `lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv`. Check `vgs` before ordering more storage.

---

> [!lab] Lab `lvm-extend`: Grow a full filesystem without unmounting it [VM]
> `/srv/app` (XFS on `vgapp/lvapp`) is almost full. Grow the volume and the filesystem to at least 1.5 GiB while it stays mounted and the data stays in place.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup lvm-extend
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check lvm-extend
> ```
>
> - [ ] Lab `lvm-extend` passed

Try it: run the commands from this section on the virtual disks and watch the extents get allocated. Try growing a volume without `-r` and see the filesystem stay behind. The fourth disk, `/dev/sde`, comes from another server: `pvs` cannot see it until you add it to the devices file (`vgimportdevices vgold`), and its volume needs `vgchange -ay` before it mounts.

```explore lvm
```

## 4. Shrinking a Logical Volume (ext4 Only — Never XFS)

> [!danger] Shrinking can destroy data
> - The **filesystem must shrink before the LV**. If you cut the LV first (`lvreduce` without `-r`), the end of the filesystem is chopped off and data is lost. `lvreduce -r` does it in the right order (check, shrink filesystem, then shrink LV).
> - **ext4 can only be shrunk while unmounted.** Growing is online; shrinking is offline.
> - **XFS can't be shrunk at all.** To "shrink" XFS: back up (`xfsdump` or `tar`/`rsync`), `lvremove`, `lvcreate` smaller, `mkfs.xfs`, restore, fix fstab if it used the UUID (new filesystem = new UUID).
> - Have a **backup** or a VM snapshot first, every time.

```bash
sudo umount /var/log/app
sudo lvreduce -r -L 1G /dev/vg_data/lv_logs     # shrink TO 1 GiB (runs e2fsck + resize2fs, then shrinks the LV)
sudo mount /var/log/app                         # (or: mount -a)
df -hT /var/log/app
```
You can't shrink below the space the data uses; `resize2fs` will refuse.

Newer lvm2 (RHEL 9.2+ and RHEL 10) has `--fsmode manage`, the default with `-r`, which can unmount and remount an ext4 filesystem for you during `lvreduce -r`. Unmounting it yourself first is still the clear, predictable way, and it is what to do on the exam.

---

## 5. Snapshots, Renaming, and Removing

### 5.1 Copy-on-write (COW) snapshots

A classic ("thick") LVM snapshot is created **instantly**. It stores the **original** version of blocks that change on the origin afterwards. It needs **free space in the same VG**.
```bash
# Snapshot before a risky change. Size = how much CHANGE you expect, not the size of the origin
sudo lvcreate -s -n snap_pg_pre -L 500M /dev/vg_data/lv_postgres
sudo lvs vg_data                 # Attr 's' = snapshot; Data% = how full the COW area is

# Read old data from the snapshot (XFS: needs nouuid, same UUID as the origin)
sudo mkdir -p /mnt/snap
sudo mount -o ro,nouuid /dev/vg_data/snap_pg_pre /mnt/snap
sudo umount /mnt/snap
```

**The change worked → remove the snapshot** (snapshots also slow down writes on the origin):
```bash
sudo lvremove -y /dev/vg_data/snap_pg_pre
```

**The change failed → roll back with merge:**
```bash
sudo systemctl stop postgresql             # stop whatever uses it
sudo umount /var/lib/pgsql
sudo lvconvert --merge /dev/vg_data/snap_pg_pre    # origin returns to the snapshot state; the snapshot disappears
sudo mount /var/lib/pgsql
```
- If the origin is still **open** (e.g. it's the root LV), LVM prints *"Delaying merge since origin is open"* and merges on the next **activation**, i.e. after a reboot or `lvchange -an` + `lvchange -ay`.

> [!warning] A snapshot that fills up becomes useless
> If more data changes than the snapshot's size, the snapshot is marked **Invalid** and can't be used for rollback. Watch `Data%` in `lvs`, size it generously, or let LVM grow it automatically (`snapshot_autoextend_threshold` / `snapshot_autoextend_percent` in `/etc/lvm/lvm.conf`). And **a snapshot is not a backup**: it lives on the same disks as the origin.

### 5.2 Renaming and inspecting

```bash
sudo lvrename vg_data lv_logs lv_applogs       # rename LV (update fstab if it used the path!)
sudo vgrename vg_data vg_prod                  # rename VG (don't rename the root VG casually: GRUB/initramfs/fstab refer to it)
sudo lvs -a -o +devices,lv_size,seg_pe_ranges  # detailed layout
sudo pvs -o +pv_used                           # how much of each PV is allocated
sudo lvmdiskscan                               # devices LVM can see (older tool; lsblk is clearer)
```

### 5.3 Clean teardown (reverse order of creation)

```bash
sudo umount /var/lib/pgsql
sudoedit /etc/fstab                          # remove the line (or the next boot fails!)
sudo systemctl daemon-reload
sudo lvremove /dev/vg_data/lv_postgres       # asks for confirmation (-y to skip)
sudo vgremove vg_data                        # removes the VG (and any remaining LVs, after confirmation)
sudo pvremove /dev/vdb1 /dev/vdc /dev/vdd    # wipes the LVM labels
sudo wipefs -a /dev/vdb                      # (optional) remove remaining signatures/partition table
```
To remove just **one disk** from a VG that's still in use, move its data away first: `pvmove` → `vgreduce` (Advanced A2).

---

## 6. What You Will Stumble Upon at Work & on RHCSA (Stratis & VDO)

- **Stratis** (`stratisd` service + `stratis` CLI): Red Hat's newer local storage manager. It builds **thin-provisioned pools** from block devices and creates **XFS filesystems** inside them, with snapshots, without you choosing sizes:
  ```bash
  sudo dnf install -y stratisd stratis-cli && sudo systemctl enable --now stratisd
  sudo stratis pool create pool1 /dev/vde
  sudo stratis filesystem create pool1 fs1
  sudo stratis filesystem snapshot pool1 fs1 fs1-snap
  sudo stratis pool list; sudo stratis filesystem list
  ```
  fstab: `UUID=<from lsblk -f>  /mnt/fs1  xfs  defaults,x-systemd.requires=stratisd.service  0 0`. Stratis was an objective on the **RHEL 8** version of EX200, and is **not** listed in the published RHEL 9 or RHEL 10 objectives. It's RHEL-only (not on Ubuntu) and you'll meet it rarely outside Red Hat shops. Check the current objectives for your exam version.
- **VDO (Virtual Data Optimizer)**: inline **deduplication** and **compression**, useful for VM images and backup storage. On RHEL 9 and 10 it's part of LVM (`lvcreate --type vdo`); the standalone `vdo` command of RHEL 8 is gone (`lvm_import_vdo` converts old volumes). Like Stratis, it was in the RHEL 8 objectives. Details in Advanced A5.

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Package | `lvm2` (installed) | `lvm2` (Server: installed; Desktop: `apt install lvm2`) |
| Default install | VG **`rhel`** (Rocky: `rl`, Alma: `almalinux`): `root`, `swap`, sometimes `home`; **XFS** | VG **`ubuntu-vg`**, LV **`ubuntu-lv`**; **ext4**; often leaves free space in the VG; no swap LV (swap file instead) |
| Root LV path | `/dev/mapper/rhel-root` | `/dev/mapper/ubuntu--vg-ubuntu--lv` (doubled dashes!) |
| Shrink root? | XFS: no | ext4: possible, but only offline (from a live/rescue system) |
| **LVM devices file** | **On by default (RHEL 9 and 10)**: `/etc/lvm/devices/system.devices` | Usually not used (filtering via `lvm.conf`) |
| `growpart` package | `cloud-utils-growpart` | `cloud-guest-utils` |
| XFS tools | `xfsprogs` (installed) | `apt install xfsprogs` |
| Stratis / VDO | Available (`stratisd`, `lvcreate --type vdo`) | Not packaged in the same way; use ZFS/Btrfs for similar features |
| Installer | Anaconda / Kickstart `logvol`, `volgroup` | Subiquity / autoinstall `storage: layout: lvm` |

---

## 8. What You Will Run Into at Work

1. **"Disk full" tickets.** The usual fix is `vgs` (free space?) → `lvextend -r`. If there's no free space: add or enlarge a disk (`pvcreate`/`vgextend`, or `growpart`/`pvresize`) and then `lvextend -r`. Before growing, find out *why* it's full (`du -xsh /var/* | sort -h`, logs, deleted-but-open files); see [[Available Memory / Disk]].
2. **Cloud disk resizes** (Section 3.3): the provider enlarges the disk, and you run `growpart` → `pvresize` → `lvextend -r`. cloud-init often does `growpart` automatically on boot, but not on a running VM.
3. **Ubuntu servers with half the VG unused** (Section 3.4 note).
4. **Snapshots for upgrades or migrations:** create one before a risky change and **remove it afterwards**. Forgotten snapshots slowly fill up, become invalid, and slow writes. On VMs, hypervisor snapshots are often used instead; on bare metal, LVM snapshots are your tool. Backup tools also use short-lived LVM snapshots to get a consistent copy.
5. **Moving data off an old disk without downtime:** `pvmove` (Advanced A2). It's a common storage migration task (e.g. SAN LUN replacement).
6. **Disks from another system don't show their VGs on RHEL 9/10:** the **devices file** only lists devices that were added on this host. Use `vgimportdevices VG` or `lvmdevices --adddev /dev/sdX` (Advanced A4).
7. **Automation:** fleets use Ansible (`community.general.lvg`, `community.general.lvol`, `community.general.filesystem`, `ansible.posix.mount`) or the `rhel-system-roles.storage` role, so the layout is defined in code.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `lvextend` then a separate `resize2fs`/`xfs_growfs` | `lvextend -r` (newer lvm2: `--fs resize`) | Fewer steps and fewer mistakes |
| `/dev/dm-N` in fstab or scripts | `/dev/mapper/VG-LV`, `/dev/VG/LV`, or `UUID=` | `dm-N` numbers change |
| One big partition per disk, resized with risky tools | LVM (or the cloud's resize + `growpart`/`pvresize`) | Online growth |
| `filter = [...]` in `lvm.conf` | RHEL 9/10: **devices file** (`lvmdevices`) | Explicit list of devices LVM may use |
| Standalone `vdo` command (RHEL 8) | `lvcreate --type vdo` (RHEL 9/10) | VDO is integrated into LVM |
| Long-lived thick snapshots as "backups" | Short-lived snapshots + real backups; thin snapshots where needed | Thick snapshots slow writes and can become invalid |
| `pvcreate` on raw disks used by nobody else knows what | Partition with type `lvm`, then `pvcreate` | Other tools see the disk is in use |
| Manual layout per server | Kickstart/autoinstall, Ansible storage roles | Reproducible layouts |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Confusing `-L` (size) and `-l` (extents/percent):** `-l 500` is 500 **extents**, not 500 MiB.
> 2. **Forgetting `+`:** `lvextend -L 10G` means *to* 10 GiB, `-L +10G` means *by* 10 GiB. `lvextend` refuses to shrink, but `lvresize -L 10G` would happily shrink!
> 3. **Forgetting `-r`:** the LV grows but the filesystem doesn't (`df` shows the old size).
> 4. **Shrinking without `-r`, or shrinking a mounted ext4 / any XFS filesystem.**
> 5. **Wrong PE size:** the extent size is fixed at `vgcreate` time (`-s`). Choose it when the task says so.
> 6. **Running `pvcreate` on the wrong disk** (e.g. the OS disk): check `lsblk -f` and `pvs` first.
> 7. **Using `xfs_growfs` with the device or `resize2fs` with the mountpoint** (it's the other way round).
> 8. **Forgetting fstab** (or leaving a stale line after `lvremove`): the next boot drops to emergency mode (see [[Mounts]] Section 5).
> 9. **Removing in the wrong order** (`pvremove` before `vgremove`, or `lvremove` with the LV still mounted).
> 10. **Undersized snapshots** that fill up and become invalid; **forgotten snapshots** that slow the system.
> 11. **Single-dash names in mapper paths:** `vg-data/lv` appears as `/dev/mapper/vg--data-lv`. Avoid dashes in VG/LV names; use underscores.
> 12. **Thinking LVM spanning = redundancy:** an LV spread over two disks with no RAID is lost if **either** disk fails.

---

## 11. Hands-On Certification Checklist

Snapshot your VMs first. Do each task on **both** RHEL and Ubuntu where it applies.

**Build**
- [ ] Partition `vdb` (GPT, type `lvm`), `pvcreate` it and the whole disk `vdc`; check `pvs`
- [ ] `vgcreate vg_data` with both PVs; read `vgdisplay` (PE size, Total PE, Free PE)
- [ ] `vgcreate -s 16M vg_exam /dev/vdd`, then `lvcreate -l 50 -n lv_audit vg_exam`: verify the size is 800 MiB (`lvs --units m`)
- [ ] Create LVs with `-L 1G`, `-l 25%VG`, and `-l 100%FREE`; see where each lives with `lvs -o +devices`
- [ ] Format one with XFS and one with ext4; mount persistently (one by `/dev/mapper/...`, one by `UUID=`); `findmnt --verify`, `mount -a`, reboot, check

**Grow**
- [ ] `lvextend -r -L +500M` on the XFS LV while it's mounted and in use (`dd` running into it); check `df -hT`
- [ ] Extend **without** `-r`, see `lvs` vs. `df` disagree, then fix with `xfs_growfs` / `resize2fs`
- [ ] With the VG full, add a new disk (`pvcreate` + `vgextend`) and grow with `-l +100%FREE`
- [ ] Enlarge a VM disk in the hypervisor, then `growpart` + `pvresize` + `lvextend -r`
- [ ] Ubuntu: check whether `ubuntu-vg` has free space; grow `ubuntu-lv` if so

**Shrink & snapshots**
- [ ] Shrink the ext4 LV offline with `umount` + `lvreduce -r -L …`; try the same on XFS and read the error
- [ ] Create a snapshot, mount it read-only (`nouuid` for XFS), change/delete files on the origin, compare
- [ ] Roll back with `lvconvert --merge` (origin unmounted) and confirm the files are back
- [ ] Create a tiny snapshot (e.g. `-L 20M`), write 50 MiB to the origin, and watch it become invalid in `lvs`

**Maintenance & teardown**
- [ ] Create a swap LV, add it to fstab, `swapon -a`, check `swapon --show`
- [ ] `lvrename` an LV and update fstab; `mount -a` still works
- [ ] Move an LV's data from one PV to another with `pvmove`, then `vgreduce` the empty PV (Advanced A2)
- [ ] Tear everything down in the right order (umount → fstab → `lvremove` → `vgremove` → `pvremove`)
- [ ] RHEL 9/10: `cat /etc/lvm/devices/system.devices` and `lvmdevices`; see your new PVs listed

---

## 12. Self-Check Questions

> [!question]- 1. What are PVs, VGs, LVs, and PEs?
> PV: a disk/partition initialized for LVM. VG: a pool of PVs. LV: a virtual block device carved from a VG. PE: the VG's allocation unit (4 MiB by default).

> [!question]- 2. How do you create a VG with 8 MiB extents and an LV of exactly 100 extents?
> `vgcreate -s 8M vgname /dev/...` then `lvcreate -l 100 -n lvname vgname` (= 800 MiB).

> [!question]- 3. What's the difference between `lvcreate -L 2G` and `lvcreate -l 2G`?
> `-L` takes a size. `-l` takes extents or a percentage, so `-l 2G` is invalid; you'd write `-l 512` (with 4 MiB PEs) or `-l 50%FREE`.

> [!question]- 4. How do you grow an LV by 1 GiB and its filesystem in one command?
> `lvextend -r -L +1G /dev/VG/LV`.

> [!question]- 5. You extended an LV but `df` shows the old size. What happened, and how do you fix it?
> The filesystem wasn't resized (no `-r`). Run `xfs_growfs MOUNTPOINT` (XFS) or `resize2fs DEVICE` (ext4).

> [!question]- 6. The VG has no free space. How do you give an LV 20 GiB more?
> Add a disk: `pvcreate /dev/new`, `vgextend VG /dev/new`, `lvextend -r -L +20G /dev/VG/LV`. Or enlarge an existing disk and run `growpart` + `pvresize`.

> [!question]- 7. Can you shrink XFS? What about ext4?
> XFS: no (back up, recreate smaller, restore). ext4: yes, offline only, with `umount` then `lvreduce -r`.

> [!question]- 8. What size should a COW snapshot be?
> Big enough for all the changes expected on the origin while the snapshot exists. If it fills up, it becomes invalid.

> [!question]- 9. How do you roll back to a snapshot?
> Stop users, unmount the origin, `lvconvert --merge /dev/VG/SNAP`, mount again. If the origin is in use, the merge happens at next activation (e.g. reboot).

> [!question]- 10. Why mount an XFS snapshot with `-o nouuid`?
> The snapshot has the same filesystem UUID as the mounted origin, and XFS refuses to mount two filesystems with the same UUID.

> [!question]- 11. What is the correct teardown order?
> `umount` → remove the fstab line → `lvremove` → `vgremove` → `pvremove`.

> [!question]- 12. Which three device paths refer to the same LV, and which shouldn't go in fstab?
> `/dev/VG/LV`, `/dev/mapper/VG-LV`, and `/dev/dm-N`. Don't use `/dev/dm-N`.

> [!question]- 13. On RHEL 9 or 10, a disk with an existing VG from another server shows nothing in `vgs`. Why?
> The LVM devices file only includes devices added on this host. Run `vgimportdevices VG` (or `lvmdevices --adddev DEV`).

> [!question]- 14. Does an LV spanning two disks protect your data?
> No. Without RAID (mdadm or LVM RAID), losing either disk loses the LV.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Thin provisioning, moving data, RAID/cache LVs, the devices file, metadata recovery, VDO and Stratis details, and LVM with encryption.

### A1. Thin provisioning
A **thin pool** hands out space on write, so LVs can be **larger than the real pool** (overcommit). Thin snapshots are cheap, don't need a preset size, and can be snapshotted again.
```bash
sudo lvcreate --type thin-pool -L 5G -n tpool vg_data
sudo lvcreate --thin -V 20G -n lv_thin1 vg_data/tpool     # 20 GiB "virtual" on a 5 GiB pool
sudo lvcreate -s -n lv_thin1_snap vg_data/lv_thin1        # thin snapshot (no -L)
sudo lvchange -ay -K vg_data/lv_thin1_snap                # thin snapshots skip activation by default
sudo lvs -o +data_percent,metadata_percent
```
**Monitor `Data%` and `Meta%`:** a full thin pool makes writes fail for **every** thin LV in it. Configure `thin_pool_autoextend_threshold`/`_percent` in `lvm.conf`, and use `discard` / `fstrim` to return freed space to the pool. This is what Stratis and many container/VM storage setups use underneath.

### A2. Moving data and removing a disk (`pvmove`, `vgreduce`)
```bash
sudo pvmove /dev/vdb1                    # move all extents off vdb1 to free space on other PVs (online!)
sudo pvmove /dev/vdb1 /dev/vdd           # ...to a specific PV
sudo pvmove -n lv_postgres /dev/vdb1     # only one LV's extents
sudo vgreduce vg_data /dev/vdb1          # remove the now-empty PV from the VG
sudo pvremove /dev/vdb1
```
`pvmove` survives interruptions (resume with `pvmove` with no arguments). The VG needs enough free space elsewhere.

### A3. RAID and cache LVs
- **LVM RAID** (uses the kernel's md code underneath): `lvcreate --type raid1 -m 1 -L 5G -n lv_mirror vg_data` (two copies), `--type raid5 -i 2` (2 data stripes + parity), `--type raid10`. Check with `lvs -a -o +devices,raid_sync_action,sync_percent`; replace a failed PV with `lvconvert --repair`. Many shops prefer `mdadm` RAID with LVM on top, or hardware RAID; know both exist.
- **Striping** (performance, no redundancy): `lvcreate -i 2 -I 64k -L 10G -n lv_fast vg_data`.
- **Caching** a slow HDD LV with an SSD: `lvcreate --type cache` / `lvconvert --type cache` or `--type writecache` (dm-cache / dm-writecache).

### A4. RHEL 9/10 devices file, filters, and system ID
- `/etc/lvm/devices/system.devices` lists the devices LVM is allowed to use. `pvcreate`/`vgcreate`/`vgextend` add devices automatically. Commands: `lvmdevices` (list), `lvmdevices --adddev /dev/sdX`, `lvmdevices --deldev`, `vgimportdevices -a` (add all devices of visible VGs).
- Older systems (and Ubuntu) use `filter`/`global_filter` in `/etc/lvm/lvm.conf` instead; `use_devicesfile = 0|1` switches between the two.
- **System ID** (`lvmlocal.conf`, `vgchange --systemid`) marks a VG as owned by one host, which prevents two hosts from activating it on shared storage. Clustered storage uses `lvmlockd` (shared VGs) instead.

### A5. Metadata backup, recovery, and VDO details
- LVM **automatically backs up metadata** after every change: `/etc/lvm/backup/VG` (current) and `/etc/lvm/archive/` (history). `vgcfgrestore --list VG` lists versions; `vgcfgrestore -f /etc/lvm/archive/<file> VG` restores the metadata (e.g. after an accidental `lvremove`, **if nothing was written over the space since**). Practice this in a lab before you need it.
- `vgcfgbackup` writes a backup by hand; `pvck` checks PV headers.
- **VDO on LVM (RHEL 9/10):** `lvcreate --type vdo -n lv_vdo -L 10G -V 30G vg_data/vdopool` (10 GiB real, 30 GiB virtual), then `mkfs.xfs -K` (skip discards at mkfs). Check savings with `vdostats --human-readable` or `lvs -o +vdo_saving_percent`. Deduplication needs RAM (the index) and suits data with many duplicates (VM images, backups), not already-compressed data.

### A6. LVM with LUKS encryption, and activation
- **LUKS + LVM:** either LVM on top of one LUKS container (the default "encrypt my disk" install on Ubuntu and RHEL: `cryptsetup luksOpen` → PV inside), or LUKS on individual LVs (`cryptsetup luksFormat /dev/vg_data/lv_secret`). `/etc/crypttab` opens them at boot (see [[Mounts]]).
- **Activation:** `vgchange -an VG` / `-ay VG` (deactivate/activate a whole VG, e.g. before moving disks to another server: `vgchange -an` → `vgexport` → move → `vgimport` → `vgchange -ay`). `lvchange -an VG/LV` for one LV. Boot-time activation is done by udev/`lvm2-pvscan` (`pvscan --cache -aay`) and, for the root VG, by the initramfs (`rd.lvm.lv=rhel/root` on the RHEL kernel command line; see [[GRUB]]). Renaming the root VG requires updating fstab, GRUB arguments, and the initramfs (`dracut -f` / `update-initramfs -u`).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Overview | `lsblk -f` · `pvs` · `vgs` · `lvs` · `lvs -o +devices` |
| Details | `pvdisplay` · `vgdisplay VG` (PE size, Free PE) · `lvdisplay VG/LV` |
| Partition type | `parted -s DISK mklabel gpt mkpart lvm1 1MiB 100% set 1 lvm on` |
| Create PV | `pvcreate DEV [DEV…]` |
| Create VG | `vgcreate VG DEV…` · custom PE: `vgcreate -s 16M VG DEV` |
| Create LV | `lvcreate -L 1G -n LV VG` · extents: `-l 100` · `-l 50%VG` · `-l 100%FREE` |
| Filesystem + mount | `mkfs.xfs /dev/VG/LV` · fstab `/dev/mapper/VG-LV  /mnt  xfs  defaults  0 0` |
| Grow LV + fs | `lvextend -r -L +1G /dev/VG/LV` · all free: `-l +100%FREE` |
| Grow fs only | XFS `xfs_growfs MOUNTPOINT` · ext4 `resize2fs DEVICE` |
| Add disk to VG | `pvcreate DEV && vgextend VG DEV` |
| Bigger cloud disk | `growpart DISK N && pvresize PART && lvextend -r -l +100%FREE /dev/VG/LV` |
| Shrink (ext4) | `umount` → `lvreduce -r -L SIZE /dev/VG/LV` → `mount` |
| Snapshot | `lvcreate -s -n SNAP -L 500M /dev/VG/LV` · mount XFS snap `-o ro,nouuid` |
| Rollback / discard | `lvconvert --merge /dev/VG/SNAP` · `lvremove /dev/VG/SNAP` |
| Rename | `lvrename VG OLD NEW` · `vgrename OLD NEW` |
| Swap LV | `lvcreate -L 1G -n lv_swap VG && mkswap /dev/VG/lv_swap && swapon -a` (after fstab) |
| Move / remove disk | `pvmove DEV` → `vgreduce VG DEV` → `pvremove DEV` |
| Teardown | `umount` → fstab → `lvremove` → `vgremove` → `pvremove` |
| RHEL 9/10 devices | `lvmdevices` · `vgimportdevices VG` |
| Metadata restore | `vgcfgrestore --list VG` · `vgcfgrestore -f FILE VG` |

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Inodes]], [[Filesystems]], [[Mounts]], [[Adding Disks]], [[Swap Space|Swap]]
- **Related Spine Notes:** [[Available Memory / Disk]]
