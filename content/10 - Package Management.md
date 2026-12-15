---
title: "10 - Package Management"
parent: "[[Linux Roadmap]]"
order: 10
status: core-concept
tags: [devops, linux, package-management, apt, dnf, yum, snap, repositories]
category: Linux Roadmap
verified: 2026-12-15
outcome: "Install, update, verify and remove software with apt and dnf, manage repositories and keys, and fix broken dependencies."
---

# 10 - Package Management

**Parent:** [[Linux Roadmap]] | **Previous:** [[09 - Service Management (systemd)]] | **Next:** [[11 - Disks and Filesystems]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> **Package Management** automates installing, upgrading, verifying cryptographic GPG signatures, resolving shared library dependencies, and cleanly removing software on Linux. Mastering both major enterprise ecosystems—**`apt` / `dpkg`** (Ubuntu/Debian) and **`dnf` / `rpm`** (RHEL/Rocky/Alma)—plus universal formats like **`snap`** is essential for building golden VM images and [[Containers|Docker]] containers.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Package Repositories]]: Explain what a repository is, and how signing (GPG) protects you
1. [[Listing Installed Packages & Auditing Package Contents]]: List and search installed packages, and print clean inventories for reports and scripts
1. [[Install / Remove / Upgrade Packages]]: Install packages from repos **and** from local `.rpm`/`.deb` files, including groups and specific versions
1. [[Snap, Flatpak & AppImage]]: Explain **why** universal packages exist and how they differ from `.deb`/`.rpm`
1. [[Patch Management]]: Install / Remove / Upgrade Packages covers running apt upgrade/dnf upgrade by hand
1. [[Shared Libraries]]: Explain **static vs dynamic** linking and what a **soname** is
1. [[Flatpak]]: Explain **remotes**, **refs**, **apps** and **runtimes**, and how they differ from RPM repositories and packages

## 1. Cross-Distro Package Manager Cheat Sheet (`apt` vs. `dnf`)

| Operation | Ubuntu/Debian (`apt` / `dpkg`) | RHEL/Rocky/Alma (`dnf` / `rpm`) |
| :--- | :--- | :--- |
| **Refresh repository metadata** | `sudo apt update` | `sudo dnf check-update` (or `makecache`) |
| **Install a package** | `sudo apt install -y nginx` | `sudo dnf install -y nginx` |
| **Remove package (keep vs. purge configs)** | `sudo apt remove nginx` / `sudo apt purge nginx` | `sudo dnf remove nginx` |
| **Upgrade all installed packages** | `sudo apt update && sudo apt upgrade -y` | `sudo dnf upgrade -y` |
| **Remove orphaned dependencies** | `sudo apt autoremove -y` | `sudo dnf autoremove -y` |
| **Search repositories** | `apt search prometheus` | `dnf search prometheus` |
| **Show package details & version** | `apt show nginx` / `apt-cache policy nginx` | `dnf info nginx` |
| **List all installed packages** | `apt list --installed` (or `dpkg -l`) | `dnf list installed` (or `rpm -qa`) |
| **Find which package owns a file** | `dpkg -S /usr/sbin/sshd` | `rpm -qf /usr/sbin/sshd` |
| **Install a local `.deb` or `.rpm` file** | `sudo apt install ./pkg.deb` | `sudo dnf install ./pkg.rpm` |

---

## 2. Package Repositories & GPG Signing Keys

Linux package managers verify every downloaded `.deb` or `.rpm` against a cryptographic **GPG public key** before installation to prevent supply-chain tampering:

### Adding Third-Party Repositories Safely
- **Ubuntu / Debian (`/etc/apt/sources.list.d/*.sources` or `.list`):**
  Modern Debian/Ubuntu stores repository GPG keys in `/etc/apt/keyrings/` scoped per repository via `[signed-by=/etc/apt/keyrings/docker.asc]` (replacing deprecated global `apt-key add`).
- **RHEL / Rocky / AlmaLinux (`/etc/yum.repos.d/*.repo`):**
  ```ini
  [nginx-stable]
  name=nginx stable repo
  baseurl=https://nginx.org/packages/rhel/$releasever/$basearch/
  gpgcheck=1
  enabled=1
  gpgkey=https://nginx.org/keys/nginx_signing.key
  ```
  - Enable **EPEL** (*Extra Packages for Enterprise Linux*) on RHEL clones for common DevOps tools (`htop`, `jq`, `ncdu`): `sudo dnf install -y epel-release`.

---

## 3. Snap (Universal Sandboxed Packages)

**Snap** (developed by Canonical, pre-installed on Ubuntu) bundles an application together with all its dependencies into a self-contained, auto-updating SquashFS image isolated via AppArmor/seccomp:

```bash
snap find certbot                    # Search the Snap Store
sudo snap install --classic certbot  # Install a snap (--classic disables strict confinement when needed)
snap list                            # List installed snaps and channels (latest/stable, etc.)
sudo snap refresh                    # Manually trigger updates for all snaps
sudo snap revert <package>           # Roll back instantly to the previous working revision!
```

### Flatpak (RHCSA on RHEL 10)

Red Hat ships desktop applications as **Flatpaks**: apps plus a shared runtime, installed from **remotes** instead of RPM repositories. On RHEL 10 it is part of the RHCSA *Manage software* group:

```bash
sudo flatpak remote-add --if-not-exists lab http://repo.lab.example.com/flatpak/lab.flatpakrepo
flatpak remote-ls --app lab                   # what the remote offers
sudo flatpak install -y lab org.example.App   # system-wide (all users)
flatpak list --app ; flatpak info org.example.App
sudo flatpak uninstall -y org.example.App
```
Full coverage, with a local practice repository: [[Flatpak]].

> [!example] RHCSA (RHEL 10) software tasks, in exam form
> ```bash
> # Configure the given repositories (and keep signature checking on)
> dnf config-manager --add-repo http://content.example.com/rhel10/x86_64/dvd/BaseOS
> dnf config-manager --add-repo http://content.example.com/rhel10/x86_64/dvd/AppStream
> rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release     # or the key URL you are given
> dnf repolist ; dnf install -y httpd
> # Install from the local file system
> dnf install -y ./tool-1.2-1.el10.x86_64.rpm                   # resolves dependencies, unlike rpm -i
> # Find, verify, inspect
> dnf provides '*/semanage' ; rpm -qf /usr/bin/ls ; rpm -ql httpd | head ; rpm -V httpd
> dnf history ; dnf history undo last
> # Flatpak
> flatpak remote-add --if-not-exists lab http://repo.lab.example.com/flatpak/lab.flatpakrepo
> flatpak install -y lab org.example.App ; flatpak list --app ; flatpak uninstall -y org.example.App
> ```
> `dnf config-manager --add-repo` writes no `gpgcheck`/`gpgkey` lines (tested), so import the key or add `gpgkey=` before installing. Details: [[Package Repositories]], [[Install - Remove - Upgrade Packages]], [[Flatpak]].

---

## 4. Production Best Practices (Golden Images & Containers)

1. **Pin Exact Package Versions in Production & IaC:** Avoid unpinned `apt upgrade` runs inside automated CI/CD or [[Ansible Basics|Ansible]] playbooks (`apt install nginx=1.26.2-1~noble`), and use `apt-mark hold <pkg>` (or `dnf versionlock`) on critical kernels/databases to prevent unintended major upgrades.
2. **Clean Package Caches in [[Containers|Docker]] Builds:** Always wipe `/var/lib/apt/lists/*` (`rm -rf /var/lib/apt/lists/*`) or run `dnf clean all` in the **same `RUN` layer** where packages are installed so cached metadata doesn't bloat container image sizes.
3. **Libraries Installed Outside the Package Manager:** Software unpacked into `/opt` or built into `/usr/local` often fails with `error while loading shared libraries`. Register its library directory in `/etc/ld.so.conf.d/` and run `ldconfig` instead of exporting `LD_LIBRARY_PATH` globally (see [[Shared Libraries]]).
4. **Internal Mirroring:** In air-gapped or large enterprise fleets, proxy public apt/yum repositories through [[Artifactory]] or [[Nexus]] for reproducible builds and immunity to upstream outages.

---

## 5. Hands-On Checklist
- [ ] Query installed packages, inspect package dependencies (`apt-cache depends` / `dnf repoquery --requires`), and trace which package owns `/bin/ls`
- [ ] Add an official third-party repository (e.g., Docker CE or HashiCorp) with scoped GPG key verification (`signed-by=`)
- [ ] Practice installing, listing, and reverting a package with `snap` on an Ubuntu VM
- [ ] RHEL 10: add a Flatpak remote, install an app system-wide, verify it with `flatpak list --app`, and remove it (see [[Flatpak]])

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[09 - Service Management (systemd)]] | **Next:** [[11 - Disks and Filesystems]]
- **Related Notes:** [[Shared Libraries]], [[Flatpak]], [[Ansible Basics|Ansible]], [[Containers|Docker]], [[Artifactory]], [[Nexus]]
