---
title: "04 - Working with Files"
parent: "[[Linux Roadmap]]"
order: 4
status: core-concept
tags: [devops, linux, permissions, chmod, chown, tar, symlinks, files]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Manage permissions, ownership, links and archives, and fix the everyday 'Permission denied' and 'disk full of old archives' problems."
---

# 04 - Working with Files

**Parent:** [[Linux Roadmap]] | **Previous:** [[03 - Shell and Other Basics]] | **Next:** [[05 - Text Processing|05 - Text Processing]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Misconfigured file permissions (`Permission denied` on [[SSH & Tunneling|SSH]] keys or web roots), broken symlinks, and bloated log archives are among the most common daily Linux issues. Mastering ownership, octal/symbolic permissions, `tar` compression, and soft vs. hard links is essential for reliable operations.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[File Permissions]]: Misconfigured file permissions are behind a massive share of production incidents: sshd refusing key authentication (UNPROTECTED PRIVATE KEY FILE),
1. [[Copying and Renaming]]: Copy files and directories with `cp`, and know exactly what plain `cp`, `cp -p`, and `cp -a` keep or lose
1. [[Soft Links / Hard Links]]: Explain **inodes**, and why a file can have several names
1. [[Archiving and Compressing]]: Explain archiving vs
1. [[ACLs, umask & Special Permissions]]: Add, view, modify and remove a **POSIX ACL** entry with `setfacl`/`getfacl`

## 1. File Permissions & Ownership (`chmod`, `chown`, `umask`)

Running `ls -l` reveals a 10-character mode string (`-rwxr-x---`):
- **1st char:** File type (`-` regular file, `d` directory, `l` symbolic link)
- **Chars 2–4 (`rwx`):** **Owner (`u`)** permissions
- **Chars 5–7 (`r-x`):** **Group (`g`)** permissions
- **Chars 8–10 (`---`):** **Others (`o`)** permissions

### Octal (Numeric) Permission Values
- **`r` (Read) = `4`**, **`w` (Write) = `2`**, **`x` (Execute / Enter Directory) = `1`**

| Octal | Symbolic | Typical DevOps Use Case |
| :--- | :--- | :--- |
| **`600`** | `rw-------` | Private SSH keys (`~/.ssh/id_ed25519`), TLS private keys (`privkey.pem`), `.env` secrets |
| **`644`** | `rw-r--r--` | Standard config files (`/etc/nginx/nginx.conf`), public SSH keys (`id_ed25519.pub`), HTML/static assets |
| **`700`** | `rwx------` | `~/.ssh` directory, private user/service directories |
| **`755`** | `rwxr-xr-x` | Executable scripts (`/usr/local/bin/deploy.sh`) and public web directories |

```bash
# Change permissions using octal or symbolic notation
chmod 600 ~/.ssh/id_ed25519
chmod +x ./deploy.sh
chmod -R 755 /var/www/html

# Change owner and group recursively
sudo chown -R www-data:www-data /var/www/html

# Check/set default permission mask for newly created files (022 -> files 644, dirs 755)
umask
```

### Special Permission Bits (`SUID`, `SGID`, `Sticky Bit`)
- **Sticky Bit (`1777` / `t` on `/tmp`):** Everyone can create files in `/tmp`, but users can only delete files *they own*.
- **SGID (`2775` / `s` on shared directories):** New files created inside the directory automatically inherit the directory's **group** rather than the creator's primary group.

---

## 2. Archiving and Compressing (`tar`, `gzip`, `xz`, `zstd`)

Linux separates **archiving** (bundling many files into one `.tar` stream) from **compressing** (`gzip`, `bzip2`, `xz`, `zstd`):

```bash
# Create (-c) a gzip-compressed (-z) archive (-f file) preserving permissions (-p)
tar -czvf backup-2026-11-19.tar.gz /etc/nginx /var/www/app

# Create a modern ultra-fast zstd-compressed archive
tar --zstd -cvf backup-2026-11-19.tar.zst /var/lib/app

# List (-t) contents of an archive WITHOUT extracting it
tar -tvf backup-2026-11-19.tar.gz

# Extract (-x) archive into a specific target directory (-C)
mkdir -p /tmp/restore
tar -xzvf backup-2026-11-19.tar.gz -C /tmp/restore
```

---

## 3. Copying and Renaming (`cp`, `mv`)

```bash
# Archive copy (-a preserves permissions, timestamps, ownership & symlinks!)
cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak

# Copy entire directory recursively
cp -r /opt/app-v1 /opt/app-v2

# Rename or move files/directories atomically on the same filesystem
mv /etc/nginx/conf.d/app.conf /etc/nginx/conf.d/app.conf.disabled
```

---

## 4. Soft Links (Symlinks) vs. Hard Links (`ln`)

| Feature | Soft Link / Symbolic Link (`ln -s`) | Hard Link (`ln`) |
| :--- | :--- | :--- |
| **What it points to** | Stores the **text path** to the target file/directory | Points directly to the **same underlying Inode** (data blocks on disk) |
| **Works across filesystems/partitions?** | **Yes** | **No** (same filesystem/mount only) |
| **Works on directories?** | **Yes** | **No** |
| **If original file is deleted** | Becomes a **broken (dangling) symlink** | Data remains completely intact until **all** hard links are deleted (`link count == 0`) |
| **Common DevOps Usage** | Zero-downtime atomic deployments (`/var/www/current -> /var/www/releases/v2.4.1`), Nginx `sites-enabled` | Deduplicated snapshots & backups (`rsync --link-dest`) |

```bash
# Create or atomically repoint (-sfn) a symbolic link to a new release directory
ln -sfn /var/www/releases/v2.4.1 /var/www/current

# Verify where a symlink points
ls -l /var/www/current
readlink -f /var/www/current
```

---


> [!example] RHCSA (RHEL 10) file tasks, in exam form
> ```bash
> # Archive, compress, unpack, uncompress (tar, star, gzip, bzip2)
> tar -czf /root/etc.tar.gz /etc ; tar -tzf /root/etc.tar.gz | head
> tar -cjf /root/home.tar.bz2 /home ; tar -xjf /root/home.tar.bz2 -C /tmp/restore
> gzip file ; gunzip file.gz ; bzip2 file ; bunzip2 file.bz2
> # Hard and soft links
> ln /srv/a.c /srv/a.hard ; ln -s /etc/hosts /root/hosts.sym ; stat -c '%h %n' /srv/a.hard
> # List, set and change standard ugo/rwx permissions
> chmod 750 /srv/proj ; chmod u+x,g-w file ; chown alice:devs file
> chmod g+s /srv/shared ; chmod +t /srv/drop        # set-GID dir, sticky bit
> ```
> Tested on a test system: the link count went to 2, `ls -ld` showed `drwxr-x---` and `drwxr-sr-x`, and both archives listed and extracted. `star` usage is in [[Archiving and Compressing]].

---

## 5. Hands-On Checklist
- [ ] Practice setting `600`, `644`, `700`, and `755` permissions and verify access behavior as a non-owner user
- [ ] Bundle `/etc` into a `.tar.gz` archive, inspect its contents with `tar -tvf`, and extract it to `/tmp/test-restore`
- [ ] Create both a hard link (`ln`) and a soft link (`ln -s`) to a test file, delete the original file, and inspect `ls -li` to see what happens to each

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[03 - Shell and Other Basics]] | **Next:** [[05 - Text Processing|05 - Text Processing]]
- **Related Notes:** [[08 - User Management]], [[11 - Disks and Filesystems]], [[SSH & Tunneling|SSH]]
