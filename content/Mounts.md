---
title: "Mounts"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: medium
tags: [devops, linux, rhcsa, linux-plus, mount, umount, fstab, findmnt, systemd-mount, nfs, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Mounts (`mount`, `umount`, `/etc/fstab`, `findmnt` & Network Shares)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> Linux has no drive letters (`D:\`, `E:\`). Every filesystem (local partitions, LVM volumes, ISO images, RAM disks, NFS and SMB network shares) is **attached** ("mounted") somewhere in **one directory tree** starting at `/` (see [[Directory Hierarchy Overview]]). You mount by hand with **`mount`**, make it permanent in **`/etc/fstab`**, mount on demand with **autofs** or systemd automounts, and detach with **`umount`**. On the RHCSA, storage work is checked **after a reboot**: a mount that isn't persistent counts for nothing, and a **typo in `/etc/fstab` can stop the system from booting**. Testing every change before rebooting is the core habit.

> [!abstract] What you will be able to do after this note
> - See what's mounted where, with which options (`findmnt`, `df -hT`, `lsblk -f`)
> - Mount and unmount filesystems, ISOs, bind mounts, and RAM disks; fix "target is busy"
> - Write correct **`/etc/fstab`** entries (UUID/LABEL, options, fsck order) and **test** them safely
> - **Recover** a system that won't boot because of a bad fstab line
> - Mount **NFS** and **SMB/CIFS** shares persistently and correctly
> - Configure **autofs** (RHCSA), including wildcard home directories, and systemd automounts
> - Use security and reliability options (`nofail`, `_netdev`, `noexec,nosuid,nodev`, SELinux `context=`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure systems to mount file systems at boot by UUID or label*; *mount and unmount network file systems using NFS*; **configure autofs**; *create, mount, unmount, and use vfat, ext4, and xfs file systems*; local ISO repositories (see [[Package Repositories]]) |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage. Topics: System Management: mounting, fstab, network filesystems, mount options |
> | **LPIC-1 (v5.0)** | **104.3** Control mounting and unmounting of filesystems. Topics: `/etc/fstab`, `mount`/`umount`, labels and UUIDs, systemd mount units |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems; Storage: Use remote filesystems and network block devices; Storage: Configure filesystem automounters |

> [!warning] Exam tip
> After every fstab change: **`systemctl daemon-reload` → `mount -a` → `findmnt <mountpoint>`**. If `mount -a` prints an error, fix it **now**. Before you finish, **reboot once** and check every mount (including NFS and autofs) still works. The exam content is under NDA and changes, but "persistent across reboots" is a constant theme.

---

## 0. Set Up a Practice Area

```bash
# A spare disk/partition with a filesystem (see [[Adding Disks]] and [[Filesystems]])
lsblk -f
sudo mkfs.xfs -L labdata /dev/vdb1        # (or ext4: sudo mkfs.ext4 -L labdata /dev/vdb1)
sudo mkdir -p /mnt/labdata
```
For the NFS and autofs labs (section 6), you'll use **two VMs**: e.g. the RHEL VM as NFS **server** and the Ubuntu VM as **client** (or the other way round). **Snapshot** both first, because fstab mistakes can block booting.

---

## 1. What's Mounted Where?

> [!model] Mental model: mounting grafts a filesystem onto a directory
> `mount` attaches a filesystem at a directory (the **mount point**), and from then on everything under that path comes from the new filesystem; whatever was in the directory before is hidden, not deleted. `/etc/fstab` is the list of grafts to make at every boot, so a wrong line there can stop the boot: test new lines with `findmnt --verify` and `mount -a` before rebooting.

```bash
findmnt                                   # tree of all mounts: TARGET, SOURCE, FSTYPE, OPTIONS
findmnt -t xfs,ext4,vfat,nfs4,cifs        # only "real" filesystems (hide proc/sys/cgroup/tmpfs)
findmnt /                                 # one mountpoint
findmnt -T /var/log/nginx                 # which mount CONTAINS this path?
findmnt --source /dev/vdb1                # where is this device mounted?
df -hT                                    # size, usage, and type of each mounted filesystem
df -hT -x tmpfs -x devtmpfs -x squashfs   # without RAM/snap noise (Ubuntu: squashfs = snaps)
lsblk -f                                  # devices → filesystems → mountpoints
mount | column -t                         # classic (long and noisy)
cat /proc/self/mounts                     # the kernel's list (/etc/mtab is a symlink to it)
```

> [!note] Mounting hides what was there
> If you mount over a directory that already contains files, those files are **hidden** (not deleted) until you unmount. That's a classic confusion: "my files disappeared from `/var/www`" because something got mounted on top, or "the disk is full but I can't find the files" because they're **under** a mountpoint. Check with `findmnt` and by mounting the parent filesystem elsewhere (Advanced A4).

---

## 2. Mounting and Unmounting by Hand

```bash
sudo mkdir -p /mnt/labdata                         # the mountpoint must exist for manual mounts
sudo mount /dev/vdb1 /mnt/labdata                  # type is auto-detected
sudo mount UUID="a1b2c3d4-..." /mnt/labdata        # by UUID (from: sudo blkid /dev/vdb1)
sudo mount LABEL=labdata /mnt/labdata              # by label
sudo mount -t xfs -o ro,noexec /dev/vdb1 /mnt/labdata    # explicit type and options
findmnt /mnt/labdata

sudo umount /mnt/labdata                           # by mountpoint (or device). Spelled UMOUNT: no "n"!
```

### Common one-off mounts

```bash
# ISO image (local repos, installs). Loop is set up automatically
sudo mount -o ro /root/rhel-10.0-x86_64-dvd.iso /mnt/disc

# Remount with different options, without unmounting
sudo mount -o remount,rw /                          # e.g. in rescue/emergency mode
sudo mount -o remount,ro /mnt/labdata

# Bind mount: make a directory visible at a second path
sudo mount --bind /srv/shared-assets /var/www/html/assets
sudo mount -o remount,bind,ro /var/www/html/assets  # make the bind read-only

# RAM disk (tmpfs): fast, gone at unmount/reboot
sudo mount -t tmpfs -o size=512M,mode=1777 tmpfs /mnt/ramdisk

# USB stick / vfat (FAT32) with files owned by a user
sudo mount -o uid=1000,gid=1000,umask=022 /dev/sdc1 /mnt/usb
```

### "target is busy"

```text
umount: /mnt/labdata: target is busy.
```
Something has a file open there, or a shell's **current directory** is inside it (often **your own** shell!).
```bash
cd /                                   # first: is it you?
sudo fuser -vm /mnt/labdata            # processes using the filesystem (USER, PID, ACCESS: c = cwd, f = open file)
sudo lsof /mnt/labdata                 # open files on that filesystem
# then stop the service / close the program, and try again
```
Last resorts:
- `sudo umount -l /mnt/x` (**lazy**): detaches the mount from the tree immediately, and cleans up once the files are closed. It's useful for hung NFS mounts. Never use it on a filesystem you're about to `fsck` or reformat, since processes may still be writing.
- `sudo umount -f /mnt/nfs` (**force**): mainly for unreachable NFS servers.

---

## 3. Persistent Mounts: `/etc/fstab`

Each line has **6 fields** separated by spaces or tabs:
```text
# <file system>                            <mount point>   <type>  <options>          <dump> <pass>
UUID=a1b2c3d4-5678-90ab-cdef-1234567890ab  /mnt/labdata    xfs     defaults,nofail    0      0
LABEL=backup                               /backup         ext4    defaults           0      2
/dev/mapper/vg_data-lv_web                 /var/www        xfs     defaults           0      0
UUID=3f8c9a1e-...                          none            swap    defaults           0      0
```

| Field | Meaning | Rules |
| :--- | :--- | :--- |
| **1 · device** | What to mount | **`UUID=`** (from `blkid`) or **`LABEL=`**, or an LVM path (`/dev/mapper/vg-lv`, `/dev/vg/lv`). **Not `/dev/sdb1`**: device names can change between boots (see [[Adding Disks]]). Network: `server:/export` (NFS), `//server/share` (SMB). Also `PARTUUID=`/`PARTLABEL=` (GPT) |
| **2 · mount point** | Where | An absolute path. `none` for swap |
| **3 · type** | Filesystem | `xfs`, `ext4`, `vfat`, `btrfs`, `swap`, `nfs`/`nfs4`, `cifs`, `tmpfs`, `iso9660`, `none` (bind) |
| **4 · options** | How | Comma-separated, **no spaces** (section 4). `defaults` = `rw,suid,dev,exec,auto,nouser,async` |
| **5 · dump** | Legacy `dump` backup flag | Always **`0`** |
| **6 · pass** | Boot-time `fsck` order | `1` = root (ext4), `2` = other ext4/vfat, **`0` = don't check**: use `0` for **XFS** (it checks its log at mount time and has no boot fsck), Btrfs, swap, network, tmpfs, bind |

> [!note] Do mount points have to exist?
> For **manual** `mount` and `mount -a`: yes, create them with `mkdir -p` (or add the `X-mount.mkdir` option). At **boot**, systemd creates missing mount point directories for fstab entries automatically. On the exam, **create them yourself** anyway, so `mount -a` works.

### Getting the UUID or label

```bash
sudo blkid /dev/vdb1              # /dev/vdb1: LABEL="labdata" UUID="a1b2..." TYPE="xfs" PARTUUID="..."
lsblk -f /dev/vdb
sudo blkid -s UUID -o value /dev/vdb1     # just the UUID (handy in scripts)
# Set or change a label (unmounted is safest):
sudo xfs_admin -L labdata /dev/vdb1       # XFS
sudo e2label /dev/vdb1 labdata            # ext4
sudo fatlabel /dev/sdc1 USBSTICK          # vfat
```

### Adding an entry safely

```bash
UUID=$(sudo blkid -s UUID -o value /dev/vdb1)
echo "UUID=$UUID  /mnt/labdata  xfs  defaults,nofail  0 0" | sudo tee -a /etc/fstab
sudo findmnt --verify --verbose      # syntax check of the whole fstab (types, devices, options, missing mountpoints)
sudo systemctl daemon-reload         # let systemd regenerate its .mount units from fstab
sudo mount -a                        # mount everything not yet mounted: errors show up NOW
findmnt /mnt/labdata
```
If `findmnt --verify` prints `[E] unreachable on boot required target`, the mountpoint directory doesn't exist yet: `mkdir -p` it.

**Always `tee -a`** (append), never `tee` (overwrite) or `>`: overwriting `/etc/fstab` deletes your root filesystem entry (see [[Redirects]]). Back it up first: `sudo cp -a /etc/fstab /etc/fstab.bak.$(date +%F_%H%M%S)`.

---

## 4. Mount Options

| Option | Meaning | Typical use |
| :--- | :--- | :--- |
| `defaults` | `rw,suid,dev,exec,auto,nouser,async` | Normal local filesystems |
| `ro` / `rw` | Read-only / read-write | Backups, ISOs, archives |
| **`nofail`** | **Don't fail the boot** if this device is missing or fails to mount | Secondary data disks, cloud volumes, USB |
| `x-systemd.device-timeout=10s` | Wait at most 10 s for the device at boot (default 90 s) | Together with `nofail` for faster boots |
| **`_netdev`** | It needs the network: mount after networking is up | NFS, CIFS, iSCSI (auto-assumed for nfs/cifs types) |
| **`noexec`** | Don't allow executing programs from this filesystem | `/tmp`, `/var/tmp`, `/dev/shm`, upload dirs |
| **`nosuid`** | Ignore SUID/SGID bits | Same, plus removable media and shares |
| **`nodev`** | Ignore device files | Everything except `/` and `/dev` |
| `noatime` / `relatime` | Don't update access times on reads / update them only occasionally | `relatime` is already the **default** on modern kernels; `noatime` saves a little more I/O |
| `discard` | Continuous TRIM for SSDs | Usually prefer the weekly **`fstrim.timer`** instead |
| `auto` / `noauto` | Mount (or not) at boot / with `mount -a` | `noauto` for things you mount by hand |
| `user` / `users` | Let normal users mount it (`users`: and unmount mounts by others) | Removable media on desktops |
| `uid=`, `gid=`, `umask=`, `fmask=`, `dmask=` | Owner and permissions for filesystems **without** Unix permissions | vfat, exFAT, NTFS, CIFS |
| `context="system_u:object_r:TYPE:s0"` | SELinux label for the whole mount (no per-file labels) | NFS/CIFS/vfat content used by confined services (RHEL) |
| `x-systemd.automount` | Mount on first access (section 6.4) | Network shares |
| `X-mount.mkdir` | Create the mountpoint if missing (`mount -a`) | Convenience |
| `size=`, `mode=` | tmpfs size and root directory permissions | `/tmp`, RAM disks |

> [!warning] `noexec` isn't a complete barrier
> `noexec` stops `./program`, but `bash script.sh` or `python3 script.py` still run scripts (the interpreter lives elsewhere). It's one hardening layer among several. Also, some installers and package scripts break when `/tmp` is `noexec`. Point them at another temp dir (`TMPDIR=/var/tmp/build`).

### Hardening examples (CIS-style)

```text
tmpfs                 /tmp       tmpfs  defaults,size=2G,mode=1777,noexec,nosuid,nodev  0 0
tmpfs                 /dev/shm   tmpfs  defaults,noexec,nosuid,nodev                    0 0
UUID=...              /var/tmp   xfs    defaults,noexec,nosuid,nodev                    0 0
UUID=...              /home      xfs    defaults,nosuid,nodev                           0 0
```
On RHEL, `/tmp` on tmpfs can also be enabled with `sudo systemctl enable --now tmp.mount` and customized with `systemctl edit tmp.mount`.

---

> [!lab] Lab `tmpfs-scratch`: A RAM-backed scratch area with safe options
> Mount a 64M tmpfs on `/scratch` where programs cannot be run and setuid bits are ignored, and make it permanent.
>
> ```bash
> lab setup tmpfs-scratch
> lab shell
> lab check tmpfs-scratch
> ```
>
> - [ ] Lab `tmpfs-scratch` passed

## 5. When fstab Breaks the Boot: Recovery

A wrong UUID, a missing device without `nofail`, a typo in the type, or a missing mountpoint can make systemd give up and drop into **emergency mode**:
```text
You are in emergency mode. After logging in, type "journalctl -xb" to view system logs,
"systemctl reboot" to reboot, "systemctl default" or "exit" to boot into default mode.
Give root password for maintenance
(or press Control-D to continue):
```
Or the boot waits `A start job is running for dev-disk-by\x2duuid-....device (1min 30s)`, then fails.

**Fix it:**
```bash
# 1. Log in with the root password (console!)
journalctl -xb | grep -iE 'mount|fstab|timed out' | tail     # what failed?
# 2. Root may be read-only in this state:
mount -o remount,rw /
# 3. Fix or comment out the bad line
vi /etc/fstab                 # (or: cp /etc/fstab.bak... /etc/fstab)
systemctl daemon-reload
mount -a                      # no errors now?
# 4. Continue booting
systemctl default             # or: reboot
```
- If root is **locked** (Ubuntu's default, or RHEL "lock root"), emergency mode won't let you in. Boot with **`init=/bin/bash`** or **`rd.break`** from GRUB (see [[GRUB]] section 6), remount rw, fix fstab, then continue.
- **Prevention:** `findmnt --verify`, `mount -a`, `nofail` on non-essential mounts, a backup copy of fstab, and a VM snapshot.

---

## 6. Network Filesystems and Automounting

### 6.1 NFS clients

```bash
sudo dnf install -y nfs-utils      # RHEL
sudo apt install -y nfs-common     # Ubuntu

showmount -e 10.0.10.50            # list exports (needs the server's rpcbind/mountd; works for NFSv3-style setups)
sudo mount -t nfs4 10.0.10.50:/ /mnt/nfsroot && ls /mnt/nfsroot    # NFSv4: browse the server's pseudo-root
sudo umount /mnt/nfsroot

sudo mkdir -p /mnt/nfs-shared
sudo mount -t nfs4 10.0.10.50:/exports/shared /mnt/nfs-shared       # manual
nfsstat -m                          # active NFS mounts and their effective options
```
```text
# /etc/fstab (persistent)
10.0.10.50:/exports/shared  /mnt/nfs-shared  nfs4  defaults,_netdev,nofail  0 0
# on-demand instead (no boot hang if the server is down):
10.0.10.50:/exports/shared  /mnt/nfs-shared  nfs4  _netdev,nofail,x-systemd.automount,x-systemd.idle-timeout=300  0 0
```

> [!danger] `hard` (default) vs. `soft`: don't use `soft` for writable data
> - **`hard`** (the default): if the server stops responding, programs **wait** (I/O hangs) and **retry until it comes back**. That's annoying, but **safe**: no data is lost or silently corrupted.
> - **`soft`**: after `timeo`/`retrans` expire, the operation **fails with an I/O error**. Applications that don't handle that can leave **corrupted or partially written files**. Use `soft` only for **read-only** data where hanging is worse than an error.
> - To keep a hung `hard` mount from freezing boot or logins, use `nofail` and/or **automount**. (`timeo` is in tenths of a second: `timeo=600` = 60 s, the NFS default for TCP.)

**RHEL/SELinux and NFS content:** files on NFS have the label `nfs_t`. Confined services need a **boolean**, e.g. `sudo setsebool -P httpd_use_nfs on` (web content on NFS) or `use_nfs_home_dirs on` (home directories on NFS), or a mount-wide `context=` option.

### 6.2 SMB/CIFS (Windows and Samba shares)

```bash
sudo dnf install -y cifs-utils     # RHEL
sudo apt install -y cifs-utils     # Ubuntu

# Credentials in a root-only file (never in fstab itself, which is world-readable!)
sudo tee /root/.smb-credentials > /dev/null <<'EOF'
username=svc_backup
password=CHANGE_ME
domain=CORP
EOF
sudo chmod 600 /root/.smb-credentials
```
```text
# /etc/fstab
//fileserver.corp.example/backup  /mnt/backup  cifs  credentials=/root/.smb-credentials,vers=3.1.1,uid=1000,gid=1000,file_mode=0640,dir_mode=0750,_netdev,nofail  0 0
```
- `vers=3.1.1` (or `3.0`): never use SMB1 (`vers=1.0`), which is insecure and disabled on modern Windows. Add `seal` to encrypt traffic.
- CIFS has no Unix ownership by default: `uid`/`gid`/`file_mode`/`dir_mode` decide what Linux shows.
- With Kerberos/AD-joined hosts, use `sec=krb5` instead of a password file.

### 6.3 autofs (RHCSA)

**autofs** mounts shares **when they're accessed**, and unmounts them after a period of inactivity. This is common for **home directories on NFS** and large numbers of shares.

```bash
sudo dnf install -y autofs         # RHEL   (Ubuntu: sudo apt install -y autofs)
```

**Indirect map** (shares appear as subdirectories of a managed base directory):
```bash
# 1. Master map entry: "/shares is managed by /etc/auto.shares"
echo '/shares  /etc/auto.shares  --timeout=300' | sudo tee /etc/auto.master.d/shares.autofs

# 2. The map: <key>  <options>  <location>
echo 'projects  -rw,sync,fstype=nfs4  10.0.10.50:/exports/projects' | sudo tee /etc/auto.shares

# 3. Start and enable
sudo systemctl enable --now autofs

# 4. Test: /shares exists, but 'projects' appears only when accessed
ls /shares                # (empty listing is normal)
cd /shares/projects       # triggers the mount
findmnt /shares/projects
```

**Wildcard map for home directories** (a classic RHCSA task: *"users' homes from server:/home/<user> must mount automatically under /rhome/<user>"*):
```bash
echo '/rhome  /etc/auto.rhome' | sudo tee /etc/auto.master.d/rhome.autofs
echo '*  -rw,sync,fstype=nfs4  10.0.10.50:/home/&' | sudo tee /etc/auto.rhome
sudo systemctl restart autofs
ls /rhome/alice           # mounts 10.0.10.50:/home/alice   ('*' = any key, '&' = that key)
```

**Direct map** (shares at arbitrary absolute paths):
```bash
echo '/-  /etc/auto.direct' | sudo tee /etc/auto.master.d/direct.autofs
echo '/mnt/reports  -ro,fstype=nfs4  10.0.10.50:/exports/reports' | sudo tee /etc/auto.direct
sudo systemctl restart autofs
```

| Rule | Detail |
| :--- | :--- |
| Master map | `/etc/auto.master` + files in **`/etc/auto.master.d/*.autofs`** (the name **must end in `.autofs`**) |
| Base directory | autofs **creates and owns** it (`/shares`, `/rhome`). Don't create it in fstab, and don't put files there |
| Keys | Indirect: a **name** (subdirectory); direct: an **absolute path**; `*` + `&` = wildcard |
| Options | Mount options with a leading `-`; `fstype=nfs4` (or `nfs`, `cifs`, …) |
| After changes | `sudo systemctl restart autofs` (or `reload`) |
| Debug | `sudo journalctl -u autofs -f`; `sudo automount -fv` (foreground, verbose) |

### 6.4 systemd automount (the fstab alternative)

```text
10.0.10.50:/exports/shared  /mnt/nfs-shared  nfs4  _netdev,nofail,x-systemd.automount,x-systemd.idle-timeout=300  0 0
```
systemd creates `mnt-nfs\x2dshared.automount` (it watches the directory) and `.mount` units. The first access triggers the mount, and it's unmounted after 5 idle minutes. It's simpler than autofs for a handful of fixed mounts. autofs remains better for **maps** (wildcards, many keys, maps from LDAP).

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Default root filesystem | **XFS** on LVM (`/dev/mapper/rhel-root`), `pass` = `0` | **ext4** on LVM (Server), `pass` = `1` for `/` |
| Installer's fstab style | `/dev/mapper/rhel-root`, `UUID=` for `/boot` and `/boot/efi` | `/dev/disk/by-id/dm-uuid-LVM-…` or `UUID=`; cloud images: `LABEL=cloudimg-rootfs` |
| NFS client package | `nfs-utils` | `nfs-common` |
| CIFS package | `cifs-utils` | `cifs-utils` |
| autofs | `autofs` (`/etc/auto.master.d/*.autofs`) | `autofs` (same layout) |
| `/tmp` | Depends on release and install; check `findmnt /tmp` (`tmp.mount` makes it tmpfs; Fedora already defaults to tmpfs) | Depends on release; check `findmnt /tmp` |
| SELinux on mounts | `context=` mount option; booleans `httpd_use_nfs`, `use_nfs_home_dirs`, `samba_*` | N/A (AppArmor profiles may restrict paths) |
| Firewall for an NFS **server** | `firewall-cmd --add-service={nfs,mountd,rpc-bind} --permanent` | `ufw allow from <net> to any port nfs` |
| Snap mounts | — | Many `/snap/...` squashfs loop mounts (normal) |
| Edit fstab safely | `sudoedit /etc/fstab` · `findmnt --verify` · `mount -a` | same |

---

## 8. What You Will Run Into at Work

1. **Cloud volumes and `nofail`.** If an EBS/Azure/GCP data volume isn't attached at boot (detached, renamed, or slow), a plain fstab line drops the VM into emergency mode, and on a cloud VM you may only have a serial console. Always use **`nofail`** (+ `x-systemd.device-timeout=`) for non-root volumes. Cloud providers' docs say the same.
2. **Hung NFS mounts.** A dead NFS server makes `df`, `ls`, and even logins hang (anything touching the mountpoint). Use automount for non-essential shares, `umount -f`/`-l` to clean up, and monitoring for NFS servers. `df -x nfs4` lets you check local disks without touching NFS.
3. **"Disk full" but `du` finds nothing.** The files are hidden **under** a mountpoint (written before the mount), or they're deleted-but-open (see [[Creating & Deleting Files / Dirs]] section 7). Check with a bind mount of `/` (Advanced A4).
4. **Mounts for containers.** Bind mounts are what `podman run -v /host:/ctr` does, and on RHEL they need SELinux labels (`:Z`/`:z`; see [[File Permissions]]). Kubernetes volumes are mounts too, managed by kubelet.
5. **USB sticks and removable media on servers.** Mount explicitly with `nosuid,nodev,noexec` and `uid=`/`gid=` for FAT/exFAT. Desktops auto-mount under `/media/<user>/` via udisks2.
6. **Fleet configuration.** Mounts are managed by **Ansible** (`ansible.posix.mount` with `state: mounted` writes fstab **and** mounts) or cloud-init (`mounts:`), so the fstab line on 200 servers is identical and reviewed.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `/dev/sdb1` in fstab | `UUID=` / `LABEL=` / LVM paths | Device names change |
| `cat /etc/mtab` | `findmnt` | Clear tree, filters, verification |
| fstab edits without testing | `findmnt --verify` + `daemon-reload` + `mount -a` (+ reboot test) | Catch errors before they block boot |
| Secondary disks without `nofail` | `nofail` (+ device timeout) | No emergency mode for a missing data disk |
| NFS with `soft,intr` everywhere | `hard` (default) + automount/`nofail`; `soft` only for read-only data | Data safety; `intr` is ignored on modern kernels |
| NFSv3 + `showmount` | NFSv4.1/4.2 (single port 2049, better locking and security; Kerberos `sec=krb5p` where needed) | Simpler firewalls, stronger semantics |
| SMB1 / `vers=1.0` | SMB 3.x (`vers=3.1.1`, `seal`) | SMB1 is insecure and disabled on Windows |
| Passwords inside fstab | `credentials=` file (mode 600) or Kerberos | fstab is world-readable |
| autofs everywhere / static mounts everywhere | autofs for maps; systemd automount for a few fixed shares | Right tool per case |
| `noatime` "for speed" in every guide | `relatime` is already default; use `noatime` only where it measurably helps | Avoid cargo-cult tuning |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Not testing fstab**: the typo surfaces at the next reboot, in emergency mode.
> 2. **`tee /etc/fstab` or `>` instead of `tee -a`**: the whole fstab is overwritten.
> 3. **Device names (`/dev/sdb1`) instead of UUID/LABEL.**
> 4. **Wrong `pass` value for XFS** (use `0`), or `1` on more than the root filesystem.
> 5. **Spaces inside the options field** (`defaults, nofail`): it breaks the line.
> 6. **Forgetting `nofail`** on removable or cloud data volumes.
> 7. **A missing mountpoint directory** for `mount -a`.
> 8. **`umount` from inside the mounted directory** ("target is busy": `cd /` first).
> 9. **`soft` NFS mounts for writable data.**
> 10. **Forgetting `_netdev`** on network mounts (they may try to mount before the network is up). It's automatic for `nfs`/`cifs` types, but explicit is clearer.
> 11. **autofs master map file not ending in `.autofs`**, or creating the autofs base directory yourself.
> 12. **Testing autofs with `ls /shares`** and seeing nothing: you must access the **key** (`ls /shares/projects`).
> 13. **Putting SMB passwords in fstab.**
> 14. **Mounting over a non-empty directory** and "losing" its files.

---

## 11. Hands-On Certification Checklist

Snapshot your VMs first.

**Local mounts**
- [ ] `findmnt`, `findmnt -t xfs,ext4`, `df -hT`, `lsblk -f` on both distros; read the existing `/etc/fstab` and explain each field
- [ ] Mount `/dev/vdb1` by device, by `UUID=`, and by `LABEL=`; change the label with `xfs_admin -L`/`e2label` and mount by the new label
- [ ] Add a `UUID=` fstab entry with `defaults,nofail`, then `findmnt --verify`, `daemon-reload`, `mount -a`, `findmnt /mnt/labdata`; reboot and check
- [ ] Mount an ISO read-only; bind-mount a directory to a second path; create a tmpfs RAM disk
- [ ] Remount `/mnt/labdata` read-only and try to write (`touch`): `Read-only file system`
- [ ] Open a shell inside `/mnt/labdata`, try `umount` from another terminal, find yourself with `fuser -vm` and `lsof`, then fix it

**Breaking and fixing fstab (console!)**
- [ ] Add a line with a wrong UUID **without** `nofail`, skip the test, and reboot: observe the timeout / emergency mode, fix it as in section 5
- [ ] Same wrong UUID **with** `nofail` and `x-systemd.device-timeout=10s`: the boot continues, and `systemctl --failed` shows the failed mount

**Options**
- [ ] Mount a volume with `noexec,nosuid,nodev`, copy `/usr/bin/ls` onto it and try `./ls` (Permission denied), then try `bash script.sh` (works: understand why)
- [ ] Put a FAT32 USB/loop image on `/mnt/usb` with `uid=`, `gid=`, `umask=022`, and check `ls -l`

**NFS (two VMs)**
- [ ] On the server (RHEL): `dnf install nfs-utils`, `mkdir -p /exports/{shared,projects} /home/alice` (create user alice), write `/etc/exports` (`/exports/shared *(rw,sync,no_root_squash)` etc.), `systemctl enable --now nfs-server`, `firewall-cmd --add-service={nfs,mountd,rpc-bind} --permanent && firewall-cmd --reload`, `exportfs -rav`
- [ ] On the client: `showmount -e SERVER`, mount the share manually, then persistently in fstab with `_netdev,nofail`; check `nfsstat -m`; reboot and check
- [ ] Stop `nfs-server` while the client has the share mounted and run `ls` on it (hangs with `hard`). Restart the server and watch the client continue
- [ ] Change the fstab entry to `x-systemd.automount`, `daemon-reload`, and observe `systemctl list-units '*automount*'` and the mount appearing on first access

**autofs (RHCSA)**
- [ ] Indirect map: `/shares/projects` from the server; test with `cd /shares/projects`
- [ ] Wildcard map: `/rhome/*` → `SERVER:/home/&`; `ls /rhome/alice`; check that it unmounts after the timeout (`findmnt /rhome/alice`)
- [ ] Direct map: `/mnt/reports`
- [ ] Break a map (wrong server path) and debug with `journalctl -u autofs` / `automount -fv`

**SMB (optional)**
- [ ] Mount a Windows/Samba share with a `credentials=` file (mode 600), `vers=3.1.1`, and `uid`/`gid` options

---

## 12. Self-Check Questions

> [!question]- 1. What does mounting a filesystem mean?
> Attaching it at a directory (the mount point) in the single directory tree, so its contents appear there.

> [!question]- 2. How do you see which filesystems are mounted, and where a given path is mounted from?
> `findmnt` (`findmnt -T PATH` for the mount containing a path), `df -hT`, `lsblk -f`.

> [!question]- 3. What are the six fields of an fstab line?
> Device (UUID/LABEL/path), mount point, filesystem type, options, dump (0), fsck pass order.

> [!question]- 4. Why use `UUID=` or `LABEL=` instead of `/dev/sdb1`?
> Device names can change between boots; UUIDs and labels identify the filesystem itself.

> [!question]- 5. Which `pass` value should an XFS filesystem have, and why?
> `0`. XFS replays its log at mount time and isn't checked by fsck at boot.

> [!question]- 6. How do you test fstab changes without rebooting?
> `findmnt --verify`, `systemctl daemon-reload`, `mount -a` (and `swapon -a` for swap), then `findmnt MOUNTPOINT`.

> [!question]- 7. What does `nofail` do, and when should you use it?
> It lets the boot continue if that filesystem can't be mounted. Use it for secondary/data/cloud/removable volumes.

> [!question]- 8. The system boots into emergency mode after an fstab change. How do you fix it?
> Log in as root, `mount -o remount,rw /`, fix or comment out the bad line, `systemctl daemon-reload`, `mount -a`, then `systemctl default` or reboot.

> [!question]- 9. `umount` says "target is busy". What do you do?
> Check whether your own shell is inside it (`cd /`), then find users with `fuser -vm MOUNTPOINT` or `lsof MOUNTPOINT`, and stop them. `umount -l` is a last resort.

> [!question]- 10. What's the difference between `hard` and `soft` NFS mounts?
> `hard` (default) retries forever (it hangs but is safe). `soft` returns I/O errors after a timeout, which can corrupt written data, so use it only for read-only data.

> [!question]- 11. Which options make a network mount wait for the network and avoid blocking the boot?
> `_netdev` and `nofail` (optionally `x-systemd.automount`).

> [!question]- 12. How do you configure autofs so `/rhome/<user>` mounts `server:/home/<user>`?
> `/etc/auto.master.d/rhome.autofs` with `/rhome /etc/auto.rhome`, then `/etc/auto.rhome` with `* -rw,fstype=nfs4 server:/home/&`, then `systemctl enable --now autofs` (or restart).

> [!question]- 13. Where should SMB credentials go?
> In a root-only file (mode 600) referenced with `credentials=`, never in fstab itself.

> [!question]- 14. What do `noexec`, `nosuid`, and `nodev` prevent?
> Executing binaries directly from the filesystem, honoring SUID/SGID bits, and interpreting device files, respectively.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> systemd mount units, propagation, namespaces, and investigating hidden files.

### A1. fstab → systemd mount units

At boot (and on `daemon-reload`), **`systemd-fstab-generator`** turns each fstab line into a unit:
```bash
systemctl list-units --type=mount
systemctl status mnt-labdata.mount          # /mnt/labdata → mnt-labdata.mount
systemd-escape -p --suffix=mount /mnt/nfs-shared     # → mnt-nfs\x2dshared.mount
systemctl cat mnt-labdata.mount             # the generated unit (in /run/systemd/generator/)
```
You can write mount units directly instead of fstab lines (`/etc/systemd/system/srv-data.mount`, with `What=`, `Where=`, `Type=`, `Options=`, plus `[Install] WantedBy=multi-user.target`). The file name **must** match the path. Units are useful when a mount needs dependencies (`After=`/`Requires=`) on other services. `systemd-mount` / `systemd-umount` create transient mounts from the command line.

### A2. Mount propagation and namespaces

- Every process lives in a **mount namespace**. Containers and services with `PrivateTmp=`/`ProtectSystem=` have their own (see [[Creating New Services]]), which is why a mount made on the host may not be visible inside a running container, or the reverse.
- **Propagation** controls whether new mounts inside a mount point spread to bind copies: `shared`, `private`, `slave`, `unbindable` (`mount --make-rshared /`, `findmnt -o TARGET,PROPAGATION`). systemd makes `/` shared, and container runtimes often need `rshared` for volume plugins.
- `nsenter -t <PID> -m findmnt` shows the mounts **as a given process sees them**.

### A3. Overlay and other special mounts

- **overlayfs** stacks a writable upper directory on read-only lower directories (`mount -t overlay overlay -o lowerdir=/lower,upperdir=/upper,workdir=/work /merged`). It's the basis of container image layers.
- **squashfs** (compressed read-only images): snaps on Ubuntu, live ISOs.
- **FUSE** (filesystems in userspace): `sshfs user@host:/path /mnt/remote` (quick remote access), `rclone mount` (cloud storage), NTFS via `ntfs-3g` (newer kernels: `ntfs3`).

### A4. Finding files hidden under a mountpoint

```bash
sudo mkdir -p /mnt/rootview
sudo mount --bind / /mnt/rootview         # a second view of the ROOT filesystem only (no submounts)
sudo du -xsh /mnt/rootview/var/www /mnt/rootview/data   # what's stored UNDER those mountpoints?
sudo umount /mnt/rootview
```

### A5. NFS details worth knowing

- **Versions:** v4.2 (current; server-side copy, sparse files, SELinux labels over the wire with `security_label`), v4.1 (pNFS, sessions), v3 (stateless, needs rpcbind/mountd/lockd: more firewall ports).
- **Server side** (covered in a later note): `/etc/exports` (`rw`, `ro`, `sync`, `root_squash` (the default), `no_root_squash`, `all_squash`, `anonuid=`), `exportfs -rav`, `nfs-server` service, NFSv4 ID mapping (`/etc/idmapd.conf` `Domain=`, which must match on both sides; see [[Users and Groups]] section 9).
- **Security:** `sec=sys` trusts client UIDs; `sec=krb5`/`krb5i`/`krb5p` (authentication / integrity / encryption) need Kerberos (FreeIPA/AD). Restrict exports to client networks.
- **Performance:** `rsize`/`wsize` (auto-negotiated; usually leave it), `nconnect=4` (multiple TCP connections, on newer kernels), `actimeo` (attribute cache).

### A6. autofs beyond files

- Maps can come from **LDAP/SSSD** (`automount: files sss` in `nsswitch.conf`), which is how enterprise home directories work: maps are managed centrally in FreeIPA/AD.
- **Executable maps** (a script that prints the map entry for a key) allow dynamic logic.
- `/net` (the `-hosts` map): `ls /net/servername` shows all of that server's exports. It's handy, but it's often disabled for security.
- Option `--ghost` / `browse_mode = yes` in `/etc/autofs.conf` shows map keys as directories before they're mounted (users can see what's available).

---

## Quick Cheat Sheet

| Goal | Command / line |
| :--- | :--- |
| What's mounted | `findmnt` · `findmnt -T PATH` · `df -hT` · `lsblk -f` |
| Mount / unmount | `sudo mount DEV\|UUID=…\|LABEL=… DIR` · `sudo umount DIR` |
| Options / remount | `mount -o ro,noexec …` · `mount -o remount,rw /` |
| ISO / bind / tmpfs | `mount -o ro file.iso /mnt/disc` · `mount --bind SRC DST` · `mount -t tmpfs -o size=512M tmpfs DIR` |
| Busy | `cd /` · `fuser -vm DIR` · `lsof DIR` · last resort `umount -l` |
| UUID / label | `sudo blkid DEV` · `xfs_admin -L name DEV` · `e2label DEV name` |
| fstab line | `UUID=…  /mnt/data  xfs  defaults,nofail  0 0` (ext4 secondary: pass `2`) |
| Test fstab | `sudo findmnt --verify && sudo systemctl daemon-reload && sudo mount -a` |
| Back up fstab | `sudo cp -a /etc/fstab /etc/fstab.bak.$(date +%F_%H%M%S)` |
| Emergency fix | `mount -o remount,rw /` → fix fstab → `systemctl daemon-reload` → `mount -a` → `systemctl default` |
| NFS client | RHEL `nfs-utils` · Ubuntu `nfs-common` · `showmount -e SRV` · `mount -t nfs4 SRV:/exp DIR` |
| NFS fstab | `SRV:/exp  DIR  nfs4  defaults,_netdev,nofail  0 0` (hard is default; avoid `soft` for rw) |
| CIFS fstab | `//SRV/share  DIR  cifs  credentials=/root/.smb,vers=3.1.1,uid=…,gid=…,_netdev,nofail  0 0` |
| systemd automount | add `x-systemd.automount,x-systemd.idle-timeout=300` |
| autofs indirect | `/etc/auto.master.d/x.autofs`: `/base /etc/auto.x` · `/etc/auto.x`: `key -rw,fstype=nfs4 SRV:/path` |
| autofs wildcard | `* -rw,fstype=nfs4 SRV:/home/&` |
| autofs apply | `sudo systemctl enable --now autofs` · `restart autofs` · debug `journalctl -u autofs` |
| Hardening | `noexec,nosuid,nodev` on `/tmp`, `/var/tmp`, `/dev/shm`, uploads |
| SELinux (RHEL) | `context="system_u:object_r:TYPE:s0"` · `setsebool -P httpd_use_nfs on` |

---

## Connections
- **Parent:** [[11 - Disks and Filesystems]]
- **Sibling Sub-Nodes:** [[Inodes]], [[Filesystems]], [[LVM]], [[Adding Disks]], [[Swap Space|Swap]]
- **Related Spine Notes:** [[12 - Booting Linux]], [[09 - Service Management (systemd)]], [[File Permissions]]
