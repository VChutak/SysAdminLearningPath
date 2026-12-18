---
title: "NFS, autofs & Samba"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
aliases:
  - "NFS - autofs - Samba"
  - "NFS, autofs & Samba (Network File Sharing)"
tags: [devops, linux, rhcsa, linux-plus, nfs, autofs, samba, cifs, smb, network-filesystems, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# NFS, autofs & Samba (Network File Sharing)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Local disks are only half of storage. Home directories, shared project folders, media libraries and VM images usually live on **another machine** and are mounted over the network. **NFS** is the native Unix/Linux way, **Samba (SMB/CIFS)** is how Linux talks to **Windows** and macOS, and **autofs** mounts either one **on demand** so a dead server doesn't hang your boot. RHCSA tests NFS client + autofs directly; Linux+ and LPIC-2 cover Samba.

> [!abstract] What you will be able to do after this note
> - Explain **NFS vs SMB** and pick the right one
> - Export a directory with **`/etc/exports`**, apply it with `exportfs`, and avoid the "one space" security trap
> - Mount NFS manually and persistently (**`/etc/fstab`** with the right options) and diagnose hangs
> - Configure **autofs** with direct, indirect and wildcard maps (the RHCSA classic: **home directories**)
> - Share a folder with **Samba**, create SMB users, test with `smbclient`, mount with **`mount.cifs`**
> - Open the right **firewall** services and set the right **SELinux** booleans on RHEL
> - Troubleshoot "stale file handle", "permission denied", and unreachable servers

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Mount and unmount network file systems using NFS**; **configure autofs** (direct + indirect maps, home directories); persistent mounts in `/etc/fstab` |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **1.4** Network services and configuration. Topics: **Network file sharing**: NFS, Samba/CIFS, `mount` options, `/etc/exports`, `exportfs`, `showmount`, `smb.conf` |
> | **LPIC-1 (v5.0)** | **104.3** Control mounting and unmounting of filesystems. Topics: Network filesystems in `/etc/fstab` and mount options only; NFS and Samba servers are LPIC-2 (209) |
> | **LFCS** | Storage: Use remote filesystems and network block devices; Storage: Configure filesystem automounters |

> [!warning] Exam tip
> RHCSA wants **NFS client work and autofs**, not Samba server administration (Samba server is outside EX200 objectives, but you will use it at work). Know: `showmount -e SERVER`, `mount -t nfs`, an `/etc/fstab` NFS line with **`_netdev`**, and autofs maps in **`/etc/auto.master.d/*.autofs`**. On the exam, **persist** everything and **reboot to prove it works**.

---

## 0. Set Up a Practice Area

Real NFS needs a server and a client; use **two VMs** (or one VM that mounts its own export through `localhost`). Samba you can try on **one machine**.
```bash
# 0.1 What does this machine already support?
grep -E "nfs|cifs|autofs" /proc/filesystems         # may be empty until a module loads
sudo modprobe nfs 2>&1 | head -2
rpm -q nfs-utils 2>/dev/null || dpkg -l nfs-common 2>/dev/null | tail -1

# 0.2 Install (pick your family)
sudo dnf install -y nfs-utils autofs samba samba-client cifs-utils         # RHEL
sudo apt install -y nfs-kernel-server nfs-common autofs samba smbclient cifs-utils   # Ubuntu

# 0.3 A directory to share
sudo mkdir -p /srv/nfs/data && sudo chmod 2775 /srv/nfs/data
echo "hello from the server" | sudo tee /srv/nfs/data/readme.txt
```
Lab IPs in this note use documentation ranges: server **192.0.2.10**, client network **192.0.2.0/24**.

> [!note] What I tested and what I could not
> My sandbox kernel has **no NFS, CIFS or autofs support** (`/proc/filesystems` lists none of them), so I **could not perform a real NFS or CIFS mount** (`mount -t nfs` answered `No such device`). What I **did** run for real: `exportfs` (parsing and the export table), `automount -m` (map parsing), `testparm`, and a **live Samba server** (`smbd`) tested with `smbclient` over localhost. Sections are marked accordingly.

---

## 1. NFS vs SMB: Which Protocol?

> [!model] Mental model: a share is a directory on one machine, mounted on another
> The server **exports** (NFS) or **shares** (Samba) a directory; the client **mounts** it, and from then on it looks local. Permissions are checked twice: by the share's own rules and by normal file permissions, using UIDs for NFS (so UIDs must match across machines) and authenticated users for SMB. autofs mounts a share only when someone first touches the path and unmounts it after it sits idle.

```flow
dir: right
title: An NFS home directory with autofs
server | /etc/exports: /home/users
-> NFS
client: autofs | mounts on first access
-> cd /home/users/alice
looks local | unmounted again when idle
```

| | **NFS** (Network File System) | **SMB / CIFS** (Samba on Linux) |
| :--- | :--- | :--- |
| Native to | Unix / Linux | Windows (also macOS, Linux) |
| Typical use | Linux-to-Linux: home dirs, `/srv` shares, VM storage, Kubernetes volumes | Windows file shares, mixed networks, Active Directory |
| Authentication | By **host/IP** (`sec=sys`: trusts the client's UID numbers); **Kerberos** (`sec=krb5`) for real security | By **username + password** (or Kerberos/AD) |
| Permissions | Normal Unix UID/GID/mode | SMB ACLs mapped onto Unix permissions |
| Port | **TCP 2049** (NFSv4 needs only this one) | **TCP 445** |
| Server daemon | `nfsd` (kernel) + `nfs-server.service` | `smbd` + `nmbd` (`smb.service`/`smbd.service`) |
| Client mount type | `nfs` / `nfs4` | `cifs` |
| Locks / caching | Good; NFSv4 has built-in locking | Good; oplocks/leases |

> [!note] Rule of thumb
> **Linux to Linux → NFS. Anything with Windows or a user login prompt → Samba.** Never expose either directly to the internet.

### NFS versions you will meet

| Version | Notes |
| :--- | :--- |
| **NFSv3** | Old, needs `rpcbind`, `mountd`, `lockd`, many ports (firewall pain). Still on legacy NAS boxes |
| **NFSv4 / 4.1 / 4.2** | **One port (TCP 2049)**, built-in locking, better security. **Default on RHEL 8/9/10 and Ubuntu 22.04/24.04** (`mount -t nfs` negotiates 4.2 first) |

---

## 2. NFS Server: Exporting a Directory

### 2.1 `/etc/exports`

One line per export: **`path   client(options)`**.
```text
# /etc/exports
/srv/nfs/data   192.0.2.0/24(rw,sync,no_subtree_check)
/srv/nfs/ro     *(ro)
```

| Client spec | Meaning |
| :--- | :--- |
| `192.0.2.0/24` | A network (the usual choice) |
| `192.0.2.50` | One host |
| `client1.example.com` | One name (DNS must work and match) |
| `*.example.com` | Wildcard domain |
| `*` | **Everyone**, avoid on anything but read-only public data |

| Option | Meaning | Default? |
| :--- | :--- | :--- |
| `rw` / `ro` | read-write / read-only | **`ro`** |
| `sync` / `async` | reply after data is on disk / before (faster, **can lose data**) | `sync` |
| `root_squash` | client **root becomes `nobody`** on the server (protects you) | **yes** |
| `no_root_squash` | client root is root on the server (**dangerous**, needed rarely, e.g. diskless boot) | no |
| `all_squash` | **every** client user becomes `nobody` (or `anonuid`/`anongid`) | no |
| `no_subtree_check` | skip subtree checks (modern default; avoids stale handles on rename) | yes |
| `sec=sys` / `krb5` / `krb5p` | authentication flavour | `sys` |
| `fsid=0` | marks the NFSv4 pseudo-root (older style layouts) | no |

### 2.2 Apply and check
```bash
sudo exportfs -ra            # re-read /etc/exports (-r resync, -a all)
sudo exportfs -v             # show the live export table WITH effective options
sudo exportfs -ua            # unexport everything (temporary)
showmount -e localhost       # what clients will see (NFSv3 view; needs rpcbind/mountd)
```
Real output from my test box (the defaults are filled in for you, which is the point of `-v`):
```text
/srv/nfs/data 	192.0.2.0/24(sync,wdelay,hide,no_subtree_check,sec=sys,rw,root_squash,no_all_squash)
```
**Always read `exportfs -v`** after a change: it shows what the kernel is really using, including `root_squash` you did not write.

> [!failure] The one-space security trap (I reproduced it)
> ```text
> /srv/nfs/data 192.0.2.0/24 (rw)        # SPACE before "("
> ```
> That is **two clients**: `192.0.2.0/24` with *default* options (**read-only**), and **the whole world `<world>` with `rw`**. Real `exportfs -v` output:
> ```text
> /srv/nfs/data  192.0.2.0/24(sync,...,ro,root_squash,...)
> /srv/nfs/data  <world>(sync,...,rw,root_squash,...)
> ```
> The share you meant to restrict is **writable by everyone**. Never put a space between the client and `(`. Always check with `exportfs -v`.

Other messages I saw from `exportfs`, and what they mean:

| Message | Meaning |
| :--- | :--- |
| `unknown keyword "bogus"` | Typo in an option. That export line is **not** applied |
| `No options for … suggest …(sync)` | You wrote a client with no `( )`: defaults apply (read-only) |
| `Neither 'subtree_check' or 'no_subtree_check' specified` | Harmless warning. Add `no_subtree_check` to silence it |

### 2.3 Start the server and open the firewall

| | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package | `nfs-utils` | `nfs-kernel-server` |
| Service | **`nfs-server.service`** | **`nfs-kernel-server.service`** (alias `nfs-server`) |
| Start | `sudo systemctl enable --now nfs-server` | `sudo systemctl enable --now nfs-kernel-server` |
| Firewall | `sudo firewall-cmd --permanent --add-service=nfs && sudo firewall-cmd --reload` | `sudo ufw allow from 192.0.2.0/24 to any port 2049 proto tcp` |
| NFSv3 extras | also `--add-service=rpc-bind --add-service=mountd` | also open 111 and the mountd ports |
| SELinux | `getsebool nfs_export_all_rw` (see Section 7) | n/a |

See [[Firewall]] for the details of those commands.

### 2.4 Permissions: the UID problem

With `sec=sys`, the server **trusts the numeric UID** sent by the client. User *alice* is UID 1001 on the client; on the server, UID 1001 might be *bob*. Files "belong" to whoever has that number.
- Keep **UIDs identical** across machines (central login: LDAP/SSSD/FreeIPA/AD), or
- Use `all_squash,anonuid=…,anongid=…` to map everyone to one service account, or
- Use **Kerberos** (`sec=krb5`) so identity is proven, not claimed.

Also remember that the **directory's own permissions** on the server still apply ([[File Permissions]]). A setgid directory (`chmod 2775`) keeps group ownership consistent for shared project folders.

**Practice:**

- [ ] Export a directory in `/etc/exports`, run `exportfs -ra`, then read `exportfs -v`

---

## 3. NFS Client: Mounting

```bash
showmount -e 192.0.2.10                        # list exports (NFSv3 info; v4-only servers may refuse)
sudo mkdir -p /mnt/data
sudo mount -t nfs 192.0.2.10:/srv/nfs/data /mnt/data          # one-off
sudo mount -t nfs4 -o vers=4.2 192.0.2.10:/srv/nfs/data /mnt/data   # pin the version (hard is the default)
findmnt -t nfs,nfs4                            # what is mounted, with options
nfsstat -m                                     # effective NFS options per mount
sudo umount /mnt/data
```
(On a machine with no NFS support, as in my sandbox, `mount` fails with `mount.nfs: No such device`.)

### 3.1 Persistent mount in `/etc/fstab`
```text
192.0.2.10:/srv/nfs/data  /mnt/data  nfs4  defaults,_netdev,nofail,x-systemd.automount  0 0
```
| Option | Why |
| :--- | :--- |
| **`_netdev`** | "needs network": mount **after** networking is up |
| **`nofail`** | don't drop to emergency mode at boot if the server is down |
| `x-systemd.automount` | mount on first access (systemd's built-in autofs, Section 5.5) |
| `x-systemd.mount-timeout=30` | stop waiting after 30 s |
| `soft` / `hard` | see below |
| `ro`, `noexec`, `nosuid` | tighten (see [[Mounts]]) |
| `vers=4.2` | pin the protocol version |
| `sec=krb5` | Kerberos |

Validate before rebooting: `sudo findmnt --verify` and `sudo mount -a`. Details in [[Mounts]].

> [!failure] The boot that hangs for 90 seconds (or forever)
> An NFS line **without `nofail`/`_netdev`** and a server that is down means the machine waits at boot, or lands in **emergency mode**. This is the most common NFS outage story. Use `nofail`, or better, **autofs** (Section 4).

### 3.2 `hard` vs `soft` (important)

| Option | Behaviour when the server stops answering | Use for |
| :--- | :--- | :--- |
| **`hard`** (default) | The client **retries forever**. Processes accessing the mount **freeze** (state `D`, unkillable) until the server returns | Data you cannot afford to corrupt: databases, writes |
| **`soft`** | After `retrans` tries the call **fails with an I/O error** | Read-mostly data; apps that handle errors. **Can silently corrupt writes** |

Tune the wait with `timeo=` (tenths of a second) and `retrans=`. A common compromise for non-critical shares is `soft,timeo=100,retrans=3`; for critical data keep `hard` and add monitoring.

### 3.3 Useful read-only checks
```bash
rpcinfo -p 192.0.2.10        # NFSv3: which RPC services answer
nc -zv 192.0.2.10 2049       # is TCP 2049 reachable?
nfsstat -c                   # client call statistics, retransmissions
mountstats /mnt/data         # per-mount performance
```

**Practice:**

- [ ] Mount the export from a client with `mount -t nfs4`; verify with `findmnt` and `nfsstat -m`
- [ ] Create an `fstab` NFS entry with `_netdev,nofail`; run `findmnt --verify` and `mount -a`

---

## 4. autofs: Mount on Demand

**autofs** mounts a share **when someone first touches it** and unmounts it after a period of **inactivity** (default 5 min; `--timeout=60` for 1 min). Benefits: no boot hangs, no stale mounts, and one rule can serve **hundreds** of directories.

```bash
sudo dnf install autofs        # RHEL        |   sudo apt install autofs   # Ubuntu
sudo systemctl enable --now autofs
```

### 4.1 How the maps fit together
```text
/etc/auto.master                   master map  ->  "mount point  map-file  options"
/etc/auto.master.d/NAME.autofs     drop-ins (preferred; RHEL exam expects this)
   |
   +-- /etc/auto.NAME              the map: "key  -options  server:/path"
```
Master map line: `MOUNT-POINT   MAP   [OPTIONS]`. The **key** on the left of a map line becomes a **subdirectory** under the mount point.

### 4.2 Indirect map (the standard)

`/etc/auto.master.d/lab.autofs`:
```text
/mnt/auto   /etc/auto.nfs   --timeout=60
```
`/etc/auto.nfs`:
```text
data   -fstype=nfs4,rw   192.0.2.10:/srv/nfs/data
```
Result: `/mnt/auto/data` appears when you access it. **`/mnt/auto` itself is managed by autofs, do not create the key folders (`data`) by hand.**
```bash
sudo systemctl reload autofs        # re-read maps (no need to restart)
ls /mnt/auto/data                   # triggers the mount
findmnt /mnt/auto/data
```
I can't mount here (no kernel autofs), but `automount -m` parses and **dumps your maps**: the best offline validation tool. Real output for the two files above plus a wildcard:
```text
Mount point: /mnt/auto
source(s):
  instance type(s): file
  map: /etc/auto.nfs

  data | -fstype=nfs4,rw 192.0.2.10:/srv/nfs/data
  * | -fstype=nfs4 192.0.2.10:/home/&
```
Run `sudo automount -m` after every edit: you see exactly how autofs read the map.

### 4.3 Wildcard map: the RHCSA home-directory pattern

Mount **`/home/guests/USER`** from the server for every user, with one line:
```text
# /etc/auto.master.d/home.autofs
/home/guests   /etc/auto.home

# /etc/auto.home
*   -fstype=nfs4,rw,sec=sys   192.0.2.10:/srv/home/&
```
`*` matches any key; **`&`** is replaced by that key. Accessing `/home/guests/alice` mounts `192.0.2.10:/srv/home/alice`.

> [!warning] Exam tip: SELinux and home directories (RHEL)
> If users' homes come from NFS, you must allow it: `sudo setsebool -P use_nfs_home_dirs on` (see [[SELinux]]). Without it, logins that need to read `~/.bashrc` or `~/.ssh` over NFS fail with confusing denials.

### 4.4 Direct map (a full path, not a base directory)
```text
# /etc/auto.master.d/direct.autofs
/-   /etc/auto.direct

# /etc/auto.direct
/opt/shared   -fstype=nfs4,ro   192.0.2.10:/srv/nfs/shared
```
Use direct maps when the target must be at an **exact existing path** (like `/opt/shared`) and not under a managed folder. Indirect maps are simpler and preferred.

### 4.5 systemd's built-in alternative

Instead of autofs you can add `x-systemd.automount,x-systemd.idle-timeout=60` to an fstab line (Section 3.1). systemd creates an automount unit with the same on-demand behaviour, **one share per fstab line, no extra daemon**. Choose autofs for **many** shares or **wildcards**; choose the fstab option for one or two fixed shares.

### 4.6 Debugging autofs
```bash
sudo automount -m                         # parse and dump maps (works without mounting)
sudo systemctl status autofs
journalctl -u autofs -n 50
sudo automount -f -v -d                   # foreground, verbose (stop the service first)
```
| Symptom | Likely cause |
| :--- | :--- |
| Key directory does not appear | map not reloaded; syntax error (check `automount -m`); typo in the master map path |
| `ls` hangs then times out | server unreachable or firewall (`nc -zv SERVER 2049`) |
| Works once, fails after reboot | `autofs` service not **enabled** |
| `Permission denied` | export options / UID mismatch / SELinux |
| You created the key folder by hand | autofs can't manage it; remove it |

**Practice:**

- [ ] Configure an autofs **indirect** map and trigger it with `ls`; dump it with `automount -m`
- [ ] Configure the **wildcard** home-directory map (`*` and `&`)
- [ ] **Reboot** and prove everything persisted

---

## 5. Samba (SMB/CIFS) Server and Client

### 5.1 Concepts
- **`smbd`**: the file-sharing daemon (TCP 445). **`nmbd`**: legacy NetBIOS names (rarely needed now). **`winbindd`**: Active Directory integration.
- Samba has its **own password database**. A Linux user needs **both** a system account (for file ownership) **and** an SMB password.
- Config: **`/etc/samba/smb.conf`**.

### 5.2 A minimal share (tested)
```ini
[global]
   workgroup = LAB
   server role = standalone server
   map to guest = never
   server min protocol = SMB2

[share]
   path = /srv/samba/share
   read only = no
   valid users = smbtest
```
Create the user and start it (I ran each of these on Ubuntu 24.04 with Samba 4.19):
```bash
sudo mkdir -p /srv/samba/share && sudo chown smbtest /srv/samba/share
sudo useradd -M -s /usr/sbin/nologin smbtest       # system account, no login
sudo smbpasswd -a smbtest                          # SMB password (can differ from the Linux one)
sudo pdbedit -L                                    # list SMB users
testparm                                           # validate smb.conf BEFORE restarting
sudo systemctl enable --now smb nmb                # RHEL
sudo systemctl enable --now smbd nmbd              # Ubuntu
```

### 5.3 `testparm`: your syntax checker
```text
$ testparm -s smb.conf
Load smb config files from smb.conf
Loaded services file OK.
Server role: ROLE_STANDALONE
```
And for a broken file (tested):
```text
Unknown parameter encountered: "pth"
Ignoring unknown parameter "pth"
set_variable_helper(maybe): value is not boolean!
Error loading services.
```
Misspelled keys are **ignored with a warning**; bad values are fatal. Always run `testparm` after editing; `testparm -sv` also prints **every default**, useful for learning.

### 5.4 Testing with `smbclient` (tested over localhost)
```bash
smbclient -L 127.0.0.1 -U smbtest%PASSWORD           # list shares
#   share   Disk
#   IPC$    IPC     IPC Service (Samba 4.19.5-Ubuntu)
smbclient //127.0.0.1/share -U smbtest -c 'put f.txt; ls; get f.txt g.txt'
smbstatus -b                                          # who is connected
```
All of `put`, `ls` and `get` worked. A wrong password gave `NT_STATUS_LOGON_FAILURE`. A Linux user who exists but **has no SMB password** failed with the **same** error: this is the classic "my user can't log in" cause. Fix: `smbpasswd -a USER`.

### 5.5 Permissions you will get by default (tested)

Files created through SMB follow **`create mask`** and **`directory mask`**. On this version the defaults gave:
```text
-rwxr--r-- 1 smbtest smbtest 6 f.txt          # file: create mask = 0744
drwxr-xr-x 2 smbtest smbtest 4096 d           # directory: directory mask = 0755
```
For a shared team folder you usually want group-writable files:
```ini
[projects]
   path = /srv/samba/projects
   valid users = @staff
   force group = staff
   create mask = 0660
   directory mask = 2770
```
(`@staff` = members of group `staff`; the setgid bit in `2770` keeps the group.)

### 5.6 Client: `mount.cifs`
```bash
sudo mount -t cifs //192.0.2.10/share /mnt/smb -o username=smbtest,uid=1000,gid=1000,vers=3.0
```
Persistent, with a **credentials file** (never put the password in `fstab`):
```bash
sudo install -m 600 /dev/null /root/.smbcred
printf 'username=smbtest\npassword=CHANGEME\n' | sudo tee /root/.smbcred >/dev/null
```
```text
//192.0.2.10/share  /mnt/smb  cifs  credentials=/root/.smbcred,uid=1000,gid=1000,vers=3.0,_netdev,nofail  0 0
```
`uid=`/`gid=` set who **owns** the files on the client (CIFS has no Unix owners). I could not test the mount itself (no `cifs` in the sandbox kernel).

### 5.7 Firewall and SELinux (RHEL)

```bash
sudo firewall-cmd --permanent --add-service=samba && sudo firewall-cmd --reload     # RHEL
sudo ufw allow from 192.0.2.0/24 to any app Samba                                    # Ubuntu
```
Samba shares on RHEL need the right **SELinux label** and often a boolean:
```bash
sudo semanage fcontext -a -t samba_share_t "/srv/samba/share(/.*)?"
sudo restorecon -Rv /srv/samba/share
sudo setsebool -P samba_enable_home_dirs on        # to share home directories
```
Details and the "label first, restorecon second" rule in [[SELinux]].

**Practice:**

- [ ] Reproduce the **space-before-parenthesis** bug and fix it
- [ ] Write a `smb.conf` share, validate it with `testparm`, create an SMB user with `smbpasswd -a`
- [ ] List and use the share with `smbclient -L` and `smbclient //host/share`
- [ ] Mount the share with `mount.cifs` and a `credentials=` file

---

## 6. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| NFS server package | `nfs-utils` | `nfs-kernel-server` |
| NFS client package | `nfs-utils` | `nfs-common` |
| NFS server service | `nfs-server` | `nfs-kernel-server` |
| NFS defaults file | `/etc/nfs.conf` | `/etc/nfs.conf` + `/etc/default/nfs-*` (legacy) |
| Samba services | `smb`, `nmb` | `smbd`, `nmbd` |
| Samba tools | `samba-client` (smbclient), `cifs-utils` | `smbclient`, `cifs-utils` |
| autofs package | `autofs` | `autofs` |
| Firewall service names | `nfs`, `mountd`, `rpc-bind`, `samba` | ufw app profiles (`Samba`), manual ports for NFS |
| SELinux booleans | `use_nfs_home_dirs`, `nfs_export_all_rw`, `samba_enable_home_dirs`, `samba_export_all_rw`, `virt_use_nfs` | AppArmor, usually nothing to do |
| Default Samba log path | `/var/log/samba/` | `/var/log/samba/` |
| Samba share label | `samba_share_t` | n/a |

**Practice:**

- [ ] On RHEL: set `use_nfs_home_dirs` and open `nfs` in firewalld

---

## 7. SELinux Cheat Sheet for Network Shares (RHEL)

| Task | Command |
| :--- | :--- |
| Export NFS read-write from any directory | `setsebool -P nfs_export_all_rw on` |
| Export NFS read-only | `setsebool -P nfs_export_all_ro on` |
| Use NFS home directories as a client | `setsebool -P use_nfs_home_dirs on` |
| Allow Samba to share any file read-write | `setsebool -P samba_export_all_rw on` |
| Allow Samba to share users' homes | `setsebool -P samba_enable_home_dirs on` |
| List all related booleans | `getsebool -a \| grep -E 'nfs\|samba'` |
| Label a custom Samba path | `semanage fcontext -a -t samba_share_t "/path(/.*)?" && restorecon -Rv /path` |

When something fails on RHEL and everything else looks right: `sudo ausearch -m avc -ts recent`.

---

## 8. What You Will Stumble Upon at Work

- **"Stale file handle".** The server exported directory was deleted, replaced, or the filesystem re-created while a client had it mounted. Fix: `umount -f` (or `umount -l` as a last resort) and remount. Prevention: `no_subtree_check`, stable `fsid=`.
- **Processes stuck in `D` state** after a NAS reboot (hard mount). They can't be killed. Restore the server, or `umount -f -l` and restart the service. Check with `ps -eo pid,stat,wchan:30,cmd | awk '$2 ~ /D/'` ([[Listing / Finding Processes]]).
- **"Permission denied" when the mode looks fine.** UID mismatch, `root_squash` (root on the client can't write), SELinux boolean, or export is `ro`.
- **Root can't `chown` on an NFS mount.** That is `root_squash` working as designed.
- **NAS appliances** (NetApp, Synology, TrueNAS, Isilon) export NFS/SMB; you manage the **client side**. Know their export policy name, NFS version and Kerberos setup.
- **NFS home directories + SSH keys:** `~/.ssh` must be mode 700 and owned by the user *as the server sees UIDs*, or `sshd` refuses keys.
- **NFS is not encrypted** by default (`sec=sys`). On untrusted networks use Kerberos `krb5p`, a VPN ([[VPN & Overlay Networking]]), or stunnel/WireGuard. SMB 3 supports encryption (`smb encrypt = required`).
- **Windows says "can't access" a Samba share.** Check: firewall 445, `SMB1` disabled (good!) and clients forced to SMB1, SMB signing/encryption mismatch, user has no SMB password, SELinux label.
- **Performance:** big `rsize`/`wsize` (`1048576`), TCP not UDP, `noatime`, and `nconnect=4` (parallel TCP connections; kernel 5.3+) can help a lot. Measure with `nfsstat` and `iostat` ([[Analyzing Disk Performance]]).
- **Kubernetes/containers** mount NFS for persistent volumes; the same export rules apply, and `no_root_squash` is often (wrongly) used to "make it work".

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| NFSv3 + `rpcbind` + many firewall ports | **NFSv4.x**, single port 2049 |
| `/etc/fstab` NFS mounts with `hard` and no `nofail` | autofs or `x-systemd.automount` + `nofail` |
| SMB1/CIFS "NT1" protocol | **SMB 3.x** (`vers=3.0`+), SMB1 disabled |
| `sec=sys` over flat networks | Kerberos `krb5p`, or VPN/overlay |
| `smbpasswd` user DB for every box | AD/winbind or SSSD with central identity |
| `/etc/exports` edited by hand | Ansible-managed or NAS policy objects |
| Samba `security = share` | `server role = standalone` / member server |

> [!failure] Common mistakes (summary)
> 1. A **space** before `(` in `/etc/exports` (world-writable share).
> 2. NFS in `fstab` without `_netdev`/`nofail`: the machine hangs at boot.
> 3. Forgetting to open the firewall (2049/445) or set the SELinux boolean.
> 4. Different UIDs on client and server.
> 5. `no_root_squash` "to make it work".
> 6. Creating the key directory inside an autofs-managed mount point.
> 7. Editing `smb.conf` without `testparm`.
> 8. A Linux user with **no `smbpasswd`** entry.
> 9. Password in `fstab` instead of a `credentials=` file (mode 600).
> 10. Using `async` or `soft` for data you care about.

---

## 9. Self-Check Questions

> [!question]- Which port does NFSv4 need?
> TCP **2049** only. NFSv3 additionally uses `rpcbind` (111) and several dynamic ports.

> [!question]- What is wrong with `/srv/data 192.0.2.0/24 (rw)`?
> The space makes `(rw)` apply to **everyone** (`<world>`), while the network gets default (read-only) options. Remove the space.

> [!question]- What does `root_squash` do?
> Maps the client's **root** to the unprivileged `nobody` user on the server, so a root user on a client can't own or alter root-owned files on the server.

> [!question]- Why add `_netdev` and `nofail` to an NFS `fstab` line?
> `_netdev` orders the mount after the network is up. `nofail` stops an unreachable server from blocking boot or dropping you into emergency mode.

> [!question]- Difference between `hard` and `soft` mounts?
> `hard` retries forever (processes hang until the server returns, no data corruption). `soft` gives up and returns an I/O error (can corrupt writes).

> [!question]- What is the advantage of autofs over `fstab`?
> Mounts on first access and unmounts when idle, so no boot dependency on the server, and one wildcard rule can cover many directories.

> [!question]- In `*  -fstype=nfs4  server:/srv/home/&`, what do `*` and `&` mean?
> `*` matches any key accessed under the autofs mount point; `&` is replaced by that key.

> [!question]- Which command validates an autofs map without mounting anything?
> `automount -m` (dumps how the maps were parsed).

> [!question]- A Linux user exists but cannot log in to Samba. Why?
> Samba has its own password database. Add the user with `smbpasswd -a USER`.

> [!question]- Which command checks `smb.conf` for errors?
> `testparm`.

> [!question]- Which SELinux boolean lets users' home directories live on NFS?
> `use_nfs_home_dirs` (`setsebool -P use_nfs_home_dirs on`).

---

## Advanced Topics

> [!warning] Beyond the exam
> Useful in production; not needed to pass RHCSA or Linux+ basics.

### A1. NFS with Kerberos

Real authentication and encryption: `sec=krb5` (auth), `krb5i` (integrity), `krb5p` (privacy/encryption). Needs a KDC (FreeIPA or Active Directory), host keytabs on server and clients (`/etc/krb5.keytab`), and the `rpc-gssd` service on clients (`nfs-secure` is its old name). On RHEL, `realm join` + SSSD makes this much easier.

### A2. Tuning NFS

```text
192.0.2.10:/srv/nfs/data  /mnt/data  nfs4  _netdev,nofail,rsize=1048576,wsize=1048576,nconnect=4,noatime  0 0
```
Check negotiated values with `nfsstat -m`. Server side: increase threads (`threads=16` in `/etc/nfs.conf`, section `[nfsd]`) for many clients; make sure the exported filesystem isn't the bottleneck ([[Analyzing Disk Performance]]).

### A3. pNFS, NFS-Ganesha, and Clustered Storage

NFS-Ganesha is a userspace NFS server (used with Ceph/Gluster). For true shared-nothing scale, teams move from NFS to **Ceph, GlusterFS, or object storage**. Know the names.

### A4. Samba as Active Directory Member

```ini
[global]
   security = ads
   realm = EXAMPLE.COM
   workgroup = EXAMPLE
   idmap config * : backend = tdb
   idmap config EXAMPLE : backend = rid
   idmap config EXAMPLE : range = 10000-999999
```
Join with `net ads join -U Administrator`, start `winbind`. Prefer **SSSD** (`realm join`) for login, and use winbind where Samba file serving needs AD identities. Samba can also act as an AD **domain controller** (`samba-tool domain provision`).

### A5. Samba Hardening

```ini
[global]
   server min protocol = SMB2_10
   server signing = mandatory
   smb encrypt = required
   restrict anonymous = 2
   hosts allow = 192.0.2.0/24
   hosts deny = ALL
```
Keep SMB1 disabled (I confirmed it is off by default on Samba 4.19: `smbclient` printed `SMB1 disabled`).

### A6. Automount for Samba Too

autofs handles CIFS:
```text
projects   -fstype=cifs,credentials=/root/.smbcred,vers=3.0,uid=1000   ://192.0.2.10/projects
```
(note `://host/share` form with the colon for CIFS in autofs maps).

### A7. Troubleshooting Order

1. Name resolution: `getent hosts SERVER`
2. Reachability: `ping`, `nc -zv SERVER 2049` (or 445)
3. Server side: `exportfs -v` / `testparm` / `smbstatus`
4. Firewall on **both** ends ([[Firewall]])
5. Client mount options: `nfsstat -m`
6. Identity: `id USER` on both, file ownership numbers with `ls -ln`
7. SELinux: `ausearch -m avc -ts recent`
8. Logs: `journalctl -u nfs-server`, `/var/log/samba/log.*`, `dmesg | grep -i nfs`

---

## Quick Cheat Sheet

```bash
# ---- NFS server ----
/etc/exports:  /path  192.0.2.0/24(rw,sync,no_subtree_check)    # NO space before "("
exportfs -ra   exportfs -v   exportfs -ua
systemctl enable --now nfs-server          # RHEL   |  nfs-kernel-server on Ubuntu
firewall-cmd --permanent --add-service=nfs && firewall-cmd --reload

# ---- NFS client ----
showmount -e SERVER
mount -t nfs4 SERVER:/path /mnt/x          findmnt -t nfs4     nfsstat -m
# fstab: SERVER:/path /mnt/x nfs4 defaults,_netdev,nofail 0 0

# ---- autofs ----
/etc/auto.master.d/X.autofs :  /mnt/auto  /etc/auto.X  --timeout=60
/etc/auto.X                 :  key  -fstype=nfs4,rw  server:/path     # * and & for wildcards
automount -m        systemctl enable --now autofs     systemctl reload autofs

# ---- Samba ----
testparm            smbpasswd -a USER      pdbedit -L
smbclient -L HOST -U USER                  smbclient //HOST/share -U USER
smbstatus -b
mount -t cifs //HOST/share /mnt/x -o credentials=/root/.smbcred,vers=3.0,uid=1000
firewall-cmd --permanent --add-service=samba && firewall-cmd --reload

# ---- RHEL SELinux ----
setsebool -P use_nfs_home_dirs on    nfs_export_all_rw on    samba_enable_home_dirs on
```

---

## Connections

- **Parent Node:** [[11 - Disks and Filesystems]]
- **Related (same group):** [[Filesystems]], [[Mounts]], [[LVM]], [[Swap Space|Swap]], [[Adding Disks]], [[Inodes]]
- **Related:** [[Firewall]], [[SELinux]], [[Users and Groups]], [[File Permissions]], [[Managing Permissions]], [[SSH & Tunneling]], [[VPN & Overlay Networking]], [[Network Troubleshooting]], [[Analyzing Disk Performance]], [[Cron Jobs]], [[Creating New Services]]
