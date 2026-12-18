---
title: "Package Repositories"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: medium
tags: [devops, linux, rhcsa, linux-plus, dnf, apt, repositories, gpg, epel, appstream, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Package Repositories (`dnf` / `yum`, `apt`, GPG Keys, AppStream & EPEL)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA + CompTIA Linux+)
> A **repository** ("repo") is a server or directory full of packages plus an index describing them, signed so your system can trust it. Your package manager (`dnf` on RHEL, `apt` on Ubuntu) downloads software **only** from the repositories it's configured to use. Configuring repositories, including **local or offline BaseOS + AppStream repos** from an ISO or HTTP server, is a **Day-1 RHCSA skill**: without working repos, you can't install anything for the other exam tasks. For **Linux+** and real work you also need Ubuntu's sources (classic `.list` and modern **DEB822 `.sources`**), **per-repo GPG keys** (`signed-by=`), **EPEL**, and **pinning/priorities**.

> [!abstract] What you will be able to do after this note
> - Explain what a repository is, and how signing (GPG) protects you
> - Understand RHEL's **BaseOS / AppStream / CRB** split and Ubuntu's **main / universe / restricted / multiverse**
> - Write a **`.repo` file** from memory, including a local ISO repo (RHCSA)
> - Add third-party repos the modern, secure way on both distros
> - Enable/disable repos, refresh metadata, and fix common errors (`NO_PUBKEY`, mirror 404s, EOL releases)
> - Use **EPEL**, PPAs, backports, and pinning, and know their risks
> - Understand how companies mirror and control repositories

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Configure access to RPM repositories* (RHEL 10 *Manage software* group) and *install and update software packages from Red Hat Content Delivery Network, a remote repository, or from the local file system*, which in practice means **configuring repositories** (often given a URL by the exam). Flatpak remotes are the other half of that group: see [[Flatpak]] |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software. Topics: System Management: package management, repositories, GPG verification |
> | **LPIC-1 (v5.0)** | **102.4** Use Debian package management; **102.5** Use RPM and YUM package management. Topics: `sources.list`, `apt`; `.repo` files, `dnf`/`yum`, `zypper` repositories |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

> [!warning] Exam tip
> On the RHCSA you're typically given repository URLs (BaseOS and AppStream) and must configure them **first**. Verify with `dnf repolist` and test with `dnf install -y <something small>` before moving on, because many later tasks depend on it. A typo in `baseurl` or a missing GPG key can cost you half the exam.

---

## 0. Concepts: How Repositories Work

```text
  Repository server (or local directory / ISO)
  ├── packages:  nginx-1.20.1-14.el9.x86_64.rpm   /   nginx_1.24.0-2ubuntu7_amd64.deb
  └── metadata:  an index of all packages, versions, dependencies, checksums
                 + a GPG SIGNATURE over the metadata (and/or the packages)
           │
           ▼  your package manager downloads the metadata, verifies the signature,
              resolves dependencies, downloads packages, checks their checksums/signatures
   dnf (RHEL) / apt (Ubuntu)
```

| | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Package format | `.rpm` | `.deb` |
| High-level tool | **`dnf`** (`yum` = an alias for it) | **`apt`** (`apt-get`/`apt-cache` in scripts) |
| Low-level tool | `rpm` | `dpkg` |
| Repo config | **`/etc/yum.repos.d/*.repo`** | **`/etc/apt/sources.list.d/*.sources`** (DEB822) or `*.list`; legacy `/etc/apt/sources.list` |
| Trusted keys | `/etc/pki/rpm-gpg/` + the RPM keyring (`rpm -q gpg-pubkey`) | `/usr/share/keyrings/`, **`/etc/apt/keyrings/`** (per-repo) |
| Metadata cache | `/var/cache/dnf/` | `/var/lib/apt/lists/` (+ `/var/cache/apt/archives/` for .deb files) |
| Refresh metadata | automatic (`metadata_expire`), or `dnf makecache` | **manual: `apt update`** before installing |

> [!important] Why signatures matter
> The GPG signature proves the packages come from whoever owns the key (Red Hat, Canonical, Docker, …) and weren't modified on a mirror or in transit. Trusting a repo's key means trusting that organization **with root access** to your system, because package install scripts run as root. Only add repos you actually trust.

---

## 1. RHEL / Alma / Rocky Repositories

> [!model] Mental model: a repository is a signed catalogue plus a shelf of packages
> A repository is a web directory with packages and **metadata**: the catalogue of what is available and what each package depends on. The metadata and packages are signed with the publisher's GPG key. `dnf` and `apt` download the catalogue, check the signature against keys you imported on purpose, and only then trust it. Adding a repository therefore means trusting its owner with root on your machine.

```flow
title: How dnf or apt trusts a repository
repo config | .repo file or .sources entry
-> download metadata
signed catalogue | packages and dependencies
-> check with the imported GPG key
trusted | install resolves against it
```

### 1.1 The standard repos

Since RHEL 8, the OS is split into:

| Repo | Contains |
| :--- | :--- |
| **BaseOS** | The core OS: kernel, systemd, glibc, bash, coreutils, networking, boot tools |
| **AppStream** | Applications and runtimes: Python, Node.js, PostgreSQL, MariaDB, nginx, httpd, Podman, compilers, desktop software |
| **CRB** (CodeReady Builder) | Development libraries and headers that some other packages (especially from **EPEL**) depend on. **Disabled by default** |
| Extras / HighAvailability / … | Additional content (names differ: RHEL vs. Alma/Rocky) |

You need **both BaseOS and AppStream** for a normal system; many AppStream packages depend on BaseOS ones.

> [!note] Real RHEL vs. Alma/Rocky
> - **RHEL** gets repos through a **subscription** (free for individual developers): `sudo subscription-manager register`. Red Hat's repos appear in the generated **`/etc/yum.repos.d/redhat.repo`** (don't edit it; use `subscription-manager repos --enable ...`).
> - **AlmaLinux / Rocky Linux** ship ready-made `.repo` files pointing to public mirrors (`almalinux-baseos.repo`, `rocky.repo`, …).
> - In the **exam** (and in air-gapped companies), you write `.repo` files pointing to a **local or internal** server.

### 1.2 Inspecting repos

```bash
dnf repolist                  # enabled repos (ID + name)
dnf repolist all              # including disabled ones
dnf repolist -v               # details: baseurl/mirrors, package count, last metadata update
dnf repoinfo appstream        # one repo in detail
ls /etc/yum.repos.d/
cat /etc/dnf/dnf.conf         # global settings ([main] section)
```

### 1.3 Writing a `.repo` file by hand (RHCSA skill)

`dnf` reads **every file ending in `.repo`** in `/etc/yum.repos.d/`. Each `[section]` is one repo:

```ini
# /etc/yum.repos.d/local-rhel.repo
[BaseOS]
name=RHEL 10 BaseOS
baseurl=http://content.example.com/rhel10/x86_64/dvd/BaseOS
enabled=1
gpgcheck=1
gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release

[AppStream]
name=RHEL 10 AppStream
baseurl=http://content.example.com/rhel10/x86_64/dvd/AppStream
enabled=1
gpgcheck=1
gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release
```

| Key | Meaning |
| :--- | :--- |
| `[ID]` | The **repo ID** (no spaces), used in commands (`--enablerepo=AppStream`) |
| `name=` | Human-readable name |
| `baseurl=` | Where the repo lives: `http://`, `https://`, `ftp://`, or **`file:///path`** (three slashes: `file://` + `/path`) |
| `mirrorlist=` / `metalink=` | Alternatives to `baseurl`: a URL returning a list of mirrors (used by Alma/Rocky/Fedora/EPEL) |
| `enabled=1/0` | Use this repo or not |
| `gpgcheck=1/0` | Verify package signatures (**keep it on** in real life) |
| `gpgkey=` | Where to get the key (`file://` or `https://`) |
| `repo_gpgcheck=1` | Also verify the **metadata** signature (stricter; not all repos sign metadata) |
| `priority=N` | Lower number = preferred when several repos offer the same package (default 99) |
| `exclude=pkg*` / `includepkgs=` | Hide or allow only certain packages from this repo |
| `skip_if_unavailable=1` | Don't fail everything if this repo is down |
| `$releasever`, `$basearch` | Variables, e.g. `9` and `x86_64`, so one file works across versions |

> [!tip] The RHCSA shortcut, and its trap
> ```bash
> sudo dnf config-manager --add-repo http://content.example.com/rhel10/x86_64/dvd/BaseOS
> sudo dnf config-manager --add-repo http://content.example.com/rhel10/x86_64/dvd/AppStream
> ```
> This creates `.repo` files with `baseurl` and `enabled=1` automatically, but **no GPG settings** (tested with dnf 4: the generated file has only `name=created by dnf config-manager from ...`, `baseurl=` and `enabled=1`). Since `gpgcheck=1` is the global default in `/etc/dnf/dnf.conf`, installs then fail with `GPG check FAILED` / `Public key ... is not installed`. Fix it by importing the key (`sudo rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release`, or the URL you were given), or by adding `gpgkey=` lines. Use `gpgcheck=0` **only** if the task explicitly allows it. Check the result with `cat /etc/yum.repos.d/*.repo`.

### 1.4 A local repository from the installation ISO (offline)

Every RHEL/Alma/Rocky **DVD ISO** contains complete BaseOS and AppStream repos. This is perfect for labs, air-gapped servers, and exam practice:

```bash
# 1. Mount the ISO (attached as a virtual DVD → /dev/sr0, or as a file)
sudo mkdir -p /mnt/disc
sudo mount -o ro /dev/sr0 /mnt/disc                  # virtual DVD drive
# or: sudo mount -o loop,ro /root/rhel-9-x86_64-dvd.iso /mnt/disc
ls /mnt/disc                                          # BaseOS  AppStream  EFI  images  ...

# 2. Make the mount permanent (so the repo survives reboots)
echo '/dev/sr0  /mnt/disc  iso9660  ro,nofail  0 0' | sudo tee -a /etc/fstab
sudo systemctl daemon-reload && sudo mount -a         # see [[11 - Disks and Filesystems]]

# 3. Repo file pointing to the mounted directories
sudo tee /etc/yum.repos.d/dvd.repo > /dev/null <<'EOF'
[dvd-BaseOS]
name=DVD BaseOS
baseurl=file:///mnt/disc/BaseOS
enabled=1
gpgcheck=1
gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release

[dvd-AppStream]
name=DVD AppStream
baseurl=file:///mnt/disc/AppStream
enabled=1
gpgcheck=1
gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release
EOF

# 4. Test
sudo dnf clean all
dnf repolist
sudo dnf install -y tree
```
On Alma/Rocky, the key files are named differently (e.g. `RPM-GPG-KEY-AlmaLinux-9`, `RPM-GPG-KEY-Rocky-9`): check with `ls /etc/pki/rpm-gpg/`.

### 1.5 Enabling, disabling, and one-off use

```bash
sudo dnf config-manager --set-enabled crb            # Alma/Rocky repo ID 'crb'
sudo subscription-manager repos --enable codeready-builder-for-rhel-10-$(arch)-rpms  # real RHEL 10 (rhel-9 on RHEL 9)
sudo dnf config-manager --set-disabled docker-ce-nightly

sudo dnf --enablerepo=crb install some-devel-pkg      # enable for ONE command
sudo dnf --disablerepo='*' --enablerepo=dvd-BaseOS install tree   # use ONLY one repo
sudo dnf --repo=epel list available | head            # query just one repo
```
`dnf config-manager` comes from **`dnf-plugins-core`** (installed on most systems). RHEL 10 still uses **DNF 4**, so this syntax is the exam syntax; Fedora 41+ moved to DNF 5, where the forms are `dnf config-manager addrepo --from-repofile=URL` and `dnf config-manager setopt REPO.enabled=1`. It just edits `enabled=` in the `.repo` files, which you can also do by hand. Newer **dnf5** (Fedora 41+) uses a different syntax (`dnf config-manager setopt crb.enabled=1`), so you'll meet both in docs.

### 1.6 Metadata cache

```bash
sudo dnf clean all          # delete cached metadata and packages
sudo dnf makecache          # download fresh metadata now
dnf check-update            # refresh (if expired) and list available updates
```
dnf refreshes metadata automatically when it's older than `metadata_expire` (and via `dnf-makecache.timer`). After changing repo files or seeing 404 errors from mirrors, `dnf clean all` fixes stale cache problems.

### 1.7 EPEL: Extra Packages for Enterprise Linux

**EPEL** is a Fedora-project repository with thousands of extra packages for RHEL-family systems (`htop`, `ncdu`, `fail2ban`, `age`, `moreutils`, `pv`, and more). It's community-maintained, **not supported by Red Hat**, but widely used.

```bash
# AlmaLinux / Rocky (epel-release is in their 'extras' repo)
sudo dnf install -y epel-release
sudo dnf config-manager --set-enabled crb            # many EPEL packages need CRB

# Real RHEL 10 (epel-release is NOT in Red Hat's repos; use 9 in both lines on RHEL 9)
sudo subscription-manager repos --enable codeready-builder-for-rhel-10-$(arch)-rpms
sudo dnf install -y https://dl.fedoraproject.org/pub/epel/epel-release-latest-10.noarch.rpm

dnf repolist | grep -i epel
```

> [!warning] Third-party repos in production
> Every added repo can **replace** or **conflict with** base packages, and it's another party you trust with root. Companies often allow EPEL but require approval for others, and some regulated environments forbid unsupported repos. Prefer packages from BaseOS/AppStream when they exist.

### 1.8 Third-party vendor repos (RHEL)

```bash
# Option A: the vendor provides a .repo file
sudo dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
# Option B: write it yourself
sudo tee /etc/yum.repos.d/grafana.repo > /dev/null <<'EOF'
[grafana]
name=Grafana OSS
baseurl=https://rpm.grafana.com
enabled=1
gpgcheck=1
repo_gpgcheck=1
gpgkey=https://rpm.grafana.com/gpg.key
EOF
sudo dnf makecache          # on first use, dnf asks to import the key (shows its fingerprint)
rpm -q gpg-pubkey --qf '%{NAME}-%{VERSION}-%{RELEASE}\t%{SUMMARY}\n'   # list imported keys
```

### 1.9 Module streams (RHEL 8 legacy, mostly gone)

RHEL 8 introduced **modules**: several versions ("streams") of software in AppStream (`dnf module list nodejs`, `dnf module enable nodejs:20`). RHEL 9 uses far fewer of them (alternative versions are mostly normal packages, e.g. `postgresql16`), and RHEL 10 drops modularity. You'll still meet it on RHEL 8 servers and in older docs.

---

## 2. Ubuntu Repositories (`apt`)

### 2.1 Components and pockets

**Components** (what kind of software):

| Ubuntu component | Contains | Supported by Canonical? |
| :--- | :--- | :--- |
| **`main`** | Free software, officially supported | ✓ Security updates for the LTS lifetime |
| **`restricted`** | Proprietary drivers and firmware (e.g. some GPU/Wi-Fi) | ✓ (as far as possible) |
| **`universe`** | Community-maintained free software (most packages: `htop`, `jq`, `nginx-extras`, …) | ✗ Community best effort (security fixes via **Ubuntu Pro/ESM**) |
| **`multiverse`** | Software with license or patent restrictions | ✗ |

For comparison, **Debian** uses `main` (all free software), `contrib` (free software that **depends** on non-free parts), `non-free`, and `non-free-firmware`. Ubuntu's `universe` corresponds roughly to the parts of Debian `main` that Canonical doesn't support, **not** to `contrib`.

**Pockets** (suites) for a release, e.g. **`noble`** (24.04):

| Suite | Contains |
| :--- | :--- |
| `noble` | The release as shipped |
| **`noble-updates`** | Bug-fix updates |
| **`noble-security`** | Security updates (served from `security.ubuntu.com`) |
| `noble-backports` | Newer versions of some software (lower priority, opt-in) |
| `noble-proposed` | Testing area for updates. **Don't enable on servers** |

```bash
. /etc/os-release && echo "$VERSION_CODENAME"     # noble (24.04), jammy (22.04), focal (20.04)
lsb_release -cs                                   # same, if lsb-release is installed
```

### 2.2 Where sources are configured

| Format | File | Used by |
| :--- | :--- | :--- |
| **DEB822** (modern, multi-line) | **`/etc/apt/sources.list.d/ubuntu.sources`** (Ubuntu's own repos) and other `*.sources` | **Ubuntu 24.04+ default**; Debian 13 default; supported since apt 1.1 |
| One-line (classic) | `/etc/apt/sources.list` and `*.list` in `sources.list.d/` | Ubuntu ≤ 23.10, Debian ≤ 12, countless tutorials |

Ubuntu 24.04's own sources look like this:
```text
# /etc/apt/sources.list.d/ubuntu.sources
Types: deb
URIs: http://archive.ubuntu.com/ubuntu/
Suites: noble noble-updates noble-backports
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://security.ubuntu.com/ubuntu/
Suites: noble-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
```
The equivalent classic line: `deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] http://archive.ubuntu.com/ubuntu noble main restricted universe multiverse`.

```bash
ls /etc/apt/sources.list.d/
cat /etc/apt/sources.list.d/*.sources /etc/apt/sources.list 2>/dev/null
apt-cache policy              # every source, its priority, and its release info
sudo apt update               # REQUIRED after any change (and regularly): downloads the indexes
```

> [!important] `apt update` ≠ `apt upgrade`
> `apt update` only refreshes the **package lists** (like `dnf makecache`). `apt upgrade` actually installs newer versions. Forgetting `apt update` after adding a repo gives `Unable to locate package`.

### 2.3 Adding a third-party repo securely (modern method)

Legacy tutorials used `curl ... | sudo apt-key add -`, which put the vendor's key into the **global** keyring and allowed it to sign packages for **any** repo, including replacements for `linux-image` or `sudo`. **`apt-key` is deprecated** (warnings on 22.04, removed in the newest releases). The modern way **scopes each key to its own repo** with `Signed-By`/`signed-by=`:

```bash
# Step 1: store the vendor's key in /etc/apt/keyrings/ (world-readable, root-owned)
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc   # ASCII key: fine as .asc
sudo chmod 0644 /etc/apt/keyrings/docker.asc
# (Alternative for tools that want binary keys: curl ... | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg)

# Step 2: a DEB822 source file (note: unquoted EOF so $(...) expands to your release/arch)
sudo tee /etc/apt/sources.list.d/docker.sources > /dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

# Step 3: refresh and check where the package would come from
sudo apt update
apt-cache policy docker-ce
```
Classic one-line equivalent (`/etc/apt/sources.list.d/docker.list`):
```bash
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

> [!tip] Verify the key's fingerprint
> `gpg --show-keys /etc/apt/keyrings/docker.asc` prints the fingerprint. Compare it with the one published on the vendor's website. On RHEL, `dnf` shows the fingerprint when it asks to import a key.

### 2.4 PPAs (Personal Package Archives)

PPAs are repos hosted on Launchpad by individuals or teams, often with newer software:
```bash
sudo add-apt-repository ppa:deadsnakes/ppa      # adds the source + key, then runs apt update
sudo add-apt-repository --remove ppa:deadsnakes/ppa
sudo add-apt-repository universe                # also enables standard components
```
PPAs are convenient, but they're maintained by whoever owns them: there are no security guarantees, they can break upgrades to the next Ubuntu release, and they're often disallowed on production servers. They're **disabled automatically during release upgrades**.

### 2.5 Priorities and pinning (`/etc/apt/preferences.d/`)

When several sources offer the same package, apt picks the version with the **highest priority**, and among equal priorities, the **highest version**:

| Priority | Behavior |
| :--- | :--- |
| **> 1000** | Install this version **even if it's a downgrade** |
| **990** | The default for the target release (if you set `APT::Default-Release`) |
| **500** | **Normal** for enabled repos |
| **100** | The currently **installed** version; also **backports** by default (so they're only used when you ask) |
| 1–99 | Only installed if no other version is installed |
| **< 0** | **Never** install from here |

```ini
# /etc/apt/preferences.d/99-nginx-backports
# Take nginx from backports, everything else from the normal release
Package: nginx*
Pin: release a=noble-backports
Pin-Priority: 500
```
```ini
# /etc/apt/preferences.d/50-no-thirdparty-openssl
# Never let a third-party repo replace openssl
Package: openssl libssl*
Pin: origin download.example-vendor.com
Pin-Priority: -1
```
```bash
apt-cache policy nginx           # shows each candidate version and its priority
sudo apt install -t noble-backports nginx    # one-off: prefer backports for this install
```

---

## 3. RHEL vs. Ubuntu Quick Reference (for this topic)

| Task | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Repo config location | `/etc/yum.repos.d/*.repo` | `/etc/apt/sources.list.d/*.sources` / `*.list`, legacy `/etc/apt/sources.list` |
| List repos | `dnf repolist [all\|-v]` | `apt-cache policy` (or `grep -r ^ /etc/apt/sources.list.d/`) |
| Refresh metadata | `dnf makecache` (often automatic) | **`apt update`** (always manual) |
| Clean cache | `dnf clean all` | `apt clean` (packages) · `rm -rf /var/lib/apt/lists/*` (indexes, rarely needed) |
| Add a repo quickly | `dnf config-manager --add-repo URL` | `add-apt-repository ...` (PPAs/components) or write a `.sources` file |
| Enable/disable | `dnf config-manager --set-enabled/--set-disabled ID` · `enabled=` | Remove or comment out the source, or `Enabled: no` (DEB822) |
| One-off repo use | `dnf --enablerepo=ID ...` | `apt install -t SUITE pkg` |
| Import a key | `rpm --import KEY` (or let dnf prompt) | Put the key in `/etc/apt/keyrings/` + `Signed-By:` |
| List keys | `rpm -q gpg-pubkey` | `ls /etc/apt/keyrings/ /usr/share/keyrings/` · `gpg --show-keys FILE` |
| Extra community repo | **EPEL** (+ CRB) | `universe` (built in) · PPAs |
| Choose between sources | `priority=` per repo, `exclude=` | Pinning (`/etc/apt/preferences.d/`) |
| Official subscription tool | `subscription-manager` | `pro` (Ubuntu Pro: ESM, livepatch) |
| Extended support repos | RHEL EUS / ELS (subscription) | **Ubuntu Pro ESM** (`esm-infra`, `esm-apps`; free for personal use on a few machines) |
| Global config | `/etc/dnf/dnf.conf` | `/etc/apt/apt.conf.d/` |
| Proxy | `proxy=` in `dnf.conf` | `Acquire::http::Proxy` in `apt.conf.d` (see [[Environment Variables]]) |

---

## 4. What You Will Run Into at Work & on Exams

| Scenario / error | Distro | Cause and fix |
| :--- | :--- | :--- |
| **`Cannot find a valid baseurl for repo`** / `Curl error (6): Couldn't resolve host` | RHEL | Typo in `baseurl`, no network/DNS, or a proxy is required. Test the URL: `curl -I <baseurl>/repodata/repomd.xml` |
| **`Status code: 404 for .../repodata/repomd.xml`** | RHEL | `baseurl` points to the wrong level: it must be the directory **containing `repodata/`** (e.g. `.../BaseOS`, not `.../dvd`) |
| **`GPG check FAILED` / `Public key for X is not installed`** | RHEL | Key missing: `rpm --import <key>` or a correct `gpgkey=` (common after `config-manager --add-repo`) |
| **`NO_PUBKEY ABCD1234`** / `The following signatures couldn't be verified` | Ubuntu | Key missing or rotated: download the current key into `/etc/apt/keyrings/` and reference it with `Signed-By` |
| **`Error: Failed to download metadata for repo`**, `Cannot prepare internal mirrorlist: No URLs in mirrorlist` | CentOS 7/8 | **CentOS 7 and 8 are end-of-life** and their mirrors are gone. Point `baseurl` to `vault.centos.org` as a stopgap, and **migrate** (Alma/Rocky/RHEL; tools like `almalinux-deploy`, `migrate2rocky`, `convert2rhel`) |
| **`E: The repository ... noble Release' does not have a Release file`** | Ubuntu | Wrong URL/suite, or a vendor doesn't support your release yet. Check the codename |
| **`404 Not Found` for an old Ubuntu release** | Ubuntu | Non-LTS or very old releases move to **`old-releases.ubuntu.com`** when their support ends. Upgrade, or switch the URIs temporarily |
| **`Release file ... is not valid yet`** | Ubuntu | The system clock is wrong (VMs restored from snapshots!). Fix time sync: `timedatectl`, chrony |
| **`Conflicting values set for option Signed-By`** | Ubuntu | The same repo is defined twice with different keys (e.g. a `.list` and a `.sources` file). Remove the duplicate |
| **`W: ... is stored in legacy trusted.gpg keyring`** | Ubuntu | An old `apt-key` key. Migrate it to `/etc/apt/keyrings/` + `Signed-By`, then delete the old key |
| **`yum` vs. `dnf`** | RHEL 8+ | `/usr/bin/yum` is just a link to `dnf`. They're the same tool, and RHCSA docs use `dnf` |
| **Air-gapped / proxied fleets** | Both | Servers point to **internal mirrors**: Red Hat **Satellite** (or Foreman/Katello, Pulp), **Ubuntu Landscape**, `aptly`, **[[Artifactory]]**, **[[Nexus]]**. Public internet repos are often blocked |
| **Mixed third-party versions break upgrades** | Both | A vendor repo replaced a base library. Use `exclude=`/`priority=` (RHEL) or pinning (Ubuntu); remove the repo and `distro-sync` (RHEL) |

---

## 5. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `curl ... \| sudo apt-key add -` | Key in `/etc/apt/keyrings/` + `Signed-By:` | A key can only sign its own repo |
| `/etc/apt/sources.list` one-liners | DEB822 `.sources` files (one per repo) | Readable, explicit keys, `Enabled: no` |
| `gpgcheck=0` "to make it work" | Import the right key; `repo_gpgcheck=1` where supported | Signature checking is the whole point |
| CentOS 7/8 servers | AlmaLinux / Rocky / RHEL (or CentOS Stream for upstream testing) | CentOS Linux is EOL, with no security updates |
| `yum` commands in scripts | `dnf` (yum still works on RHEL 8–10) | Current tool name |
| Adding PPAs and random repos on servers | Base repos, vendor repos with pinning, or containers for newer software | Supportability, security |
| Every server talks to the internet | Internal mirrors with **snapshots** (Satellite content views, Pulp, aptly) | Reproducible patch levels, staged rollouts (dev → test → prod), offline security |
| Hand-written repo files on each server | Repos configured by **Ansible** (`ansible.builtin.yum_repository`, `deb822_repository`, `apt_repository`) | Consistency across fleets |
| RHEL 8 module streams | Versioned packages in RHEL 9 (`postgresql16`), application streams | Modularity is removed in RHEL 10 |

---

## 6. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Configuring only BaseOS** (or only AppStream) on RHEL: many installs fail on dependencies.
> 2. **`baseurl` pointing at the wrong directory** (it must contain `repodata/`).
> 3. **`file://mnt/disc`** instead of **`file:///mnt/disc`**.
> 4. **A repo file not ending in `.repo`** (e.g. `local.repo.txt`): dnf ignores it.
> 5. **`gpgcheck=0` everywhere**, or forgetting the key after `config-manager --add-repo`.
> 6. **Mounting the ISO without an fstab entry**: the repo vanishes after reboot (exam!).
> 7. **Forgetting `apt update`** after adding an Ubuntu repo.
> 8. **Using `apt-key`** or putting keys in `trusted.gpg.d/`, which trusts them for everything.
> 9. **Hard-coding the wrong codename** (`jammy` on a `noble` system).
> 10. **Enabling `-proposed`** on Ubuntu servers.
> 11. **Adding many third-party repos/PPAs** and then fighting conflicts during upgrades.
> 12. **Duplicate source definitions** (`.list` + `.sources` for the same repo).

---

## 7. Hands-On Certification Checklist

**RHEL family (RHCSA focus)**
- [ ] `dnf repolist all`, `dnf repolist -v`, `cat /etc/yum.repos.d/*.repo`, `cat /etc/dnf/dnf.conf`; note the repo IDs
- [ ] Attach the DVD ISO to your VM, mount it at `/mnt/disc`, add the fstab line, and write `dvd.repo` **from memory** with BaseOS + AppStream
- [ ] **Disable** the online repos (`dnf config-manager --set-disabled ...`, or `enabled=0`) and install `tree` and `httpd` using only the DVD repos; reboot and confirm the repo still works
- [ ] Repeat using `dnf config-manager --add-repo file:///mnt/disc/BaseOS` (and AppStream), observe the GPG failure, then fix it with `rpm --import`
- [ ] Break `baseurl` (point it at `/mnt/disc`), read the 404/error, then fix it
- [ ] `rpm -q gpg-pubkey --qf '%{NAME}-%{VERSION}\t%{SUMMARY}\n'` and `ls /etc/pki/rpm-gpg/`
- [ ] Enable CRB and install EPEL (Alma/Rocky: `epel-release`; RHEL: the EPEL RPM URL), then install `htop`
- [ ] `dnf --disablerepo='*' --enablerepo=dvd-BaseOS list available | head`
- [ ] `sudo dnf clean all && sudo dnf makecache`

**Ubuntu**
- [ ] Read `/etc/apt/sources.list.d/ubuntu.sources` (24.04+) or `/etc/apt/sources.list` (older) and identify the suites and components
- [ ] `apt-cache policy` and `apt-cache policy nginx`
- [ ] Add the Docker (or Grafana) repo with a key in `/etc/apt/keyrings/` and a DEB822 `.sources` file; `apt update`; `apt-cache policy docker-ce`
- [ ] Check the key fingerprint with `gpg --show-keys`
- [ ] Disable that source with `Enabled: no`, run `apt update`, and confirm it's gone from `apt-cache policy`
- [ ] Create a pin that makes `nginx` come from `noble-backports` (if it's available there), check `apt-cache policy nginx`, then remove the pin
- [ ] Look for legacy keys: `apt-key list 2>/dev/null` / `ls /etc/apt/trusted.gpg.d/`
- [ ] Set a wrong date (`sudo timedatectl set-ntp false; sudo date -s '2020-01-01'`), run `apt update`, read the error, then restore with `sudo timedatectl set-ntp true`

---

## 8. Self-Check Questions

> [!question]- 1. What's the difference between BaseOS and AppStream?
> BaseOS holds the core OS (kernel, systemd, libraries, basic tools); AppStream holds applications and runtimes. You normally need both.

> [!question]- 2. Which directory and file extension does dnf read repo definitions from?
> `/etc/yum.repos.d/`, files ending in `.repo`.

> [!question]- 3. Write the minimum lines for a working repo pointing to `/mnt/disc/BaseOS` with GPG checking.
> `[dvd-BaseOS]`, `name=...`, `baseurl=file:///mnt/disc/BaseOS`, `enabled=1`, `gpgcheck=1`, `gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release`.

> [!question]- 4. You used `dnf config-manager --add-repo URL` and installs fail with a GPG error. Why, and what do you do?
> The generated repo file has no `gpgkey=`, but GPG checking is on globally. Import the key with `rpm --import` (or add `gpgkey=`).

> [!question]- 5. Where must `baseurl` point?
> To the directory that contains the `repodata/` directory.

> [!question]- 6. How do you make an ISO-based repo survive a reboot?
> Add the mount to `/etc/fstab` (and keep the `.repo` file).

> [!question]- 7. What is EPEL, and what's usually also needed for it?
> Extra Packages for Enterprise Linux, a community repo from the Fedora project. Many EPEL packages need the CRB (CodeReady Builder) repo enabled.

> [!question]- 8. What does `apt update` do, and why is it needed?
> It downloads fresh package indexes from all sources. Without it, apt doesn't know about new repos or versions.

> [!question]- 9. Why is `apt-key add` considered insecure?
> It adds the key to the global keyring, so it's trusted to sign packages from any repo. `Signed-By:` scopes a key to one repo.

> [!question]- 10. What are Ubuntu's four components?
> `main` (supported free), `restricted` (supported proprietary drivers), `universe` (community free), `multiverse` (restricted by license or patents).

> [!question]- 11. What do apt pin priorities of 100, 500, and -1 mean?
> 100: installed versions and backports (used only when asked); 500: normal repos; -1: never install from that source.

> [!question]- 12. A CentOS 8 server can't download metadata. Why?
> CentOS 8 is end-of-life and its mirrors were removed. Use `vault.centos.org` temporarily and migrate to a supported distro.

> [!question]- 13. `apt update` says a Release file "is not valid yet". What's wrong?
> The system clock is behind. Fix time synchronization.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–8)

> [!info] This section is optional for now
> Building your own repos, mirroring, and how signing works.

### A1. Building your own RPM repository

```bash
sudo dnf install -y createrepo_c httpd
sudo mkdir -p /var/www/html/repos/internal
sudo cp *.rpm /var/www/html/repos/internal/
sudo createrepo_c /var/www/html/repos/internal          # generates repodata/
sudo restorecon -Rv /var/www/html/repos                 # SELinux labels for httpd (see [[File Permissions]])
sudo systemctl enable --now httpd
sudo firewall-cmd --add-service=http --permanent && sudo firewall-cmd --reload
# clients: baseurl=http://reposerver/repos/internal
```
Sign your packages (`rpmsign --addsign`) and metadata (`gpg --detach-sign --armor repodata/repomd.xml`) so clients can keep `gpgcheck=1` / `repo_gpgcheck=1`.

### A2. Mirroring repos for air-gapped environments

| Tool | Distro | Notes |
| :--- | :--- | :--- |
| `dnf reposync` (+ `createrepo_c`) | RHEL | `dnf reposync --repoid=baseos --download-metadata -p /srv/mirror` |
| **Red Hat Satellite** / Foreman + Katello / **Pulp** | RHEL (Pulp: both) | Content views = **frozen snapshots** promoted through dev → test → prod lifecycle environments |
| `apt-mirror`, `debmirror` | Ubuntu | Full mirrors |
| **`aptly`** | Ubuntu | Snapshots, partial mirrors, publishing your own repos |
| **Landscape** | Ubuntu | Canonical's management tool, with repository mirroring |
| [[Artifactory]], [[Nexus]] | Both (plus PyPI, npm, Docker, …) | Proxy/cache repos, a single point for all artifact types |

Snapshot-based patching ("everyone gets the package set from 1 November, tested in staging first") is standard in banks, telecoms, and other regulated EU environments.

### A3. How apt verifies repositories

- Each suite has an **`InRelease`** file (or `Release` + `Release.gpg`) listing checksums of all index files, signed by the archive key.
- apt verifies that signature with the key named in `Signed-By`, then the index checksums, then the checksum of each downloaded `.deb`.
- `.deb` files themselves are usually **not** individually signed. Trust comes from the signed `Release` chain. (RPMs are individually signed, which `gpgcheck=1` verifies.)
- `Valid-Until` in Release files protects against replaying old (vulnerable) metadata, and it's why a wrong clock breaks `apt update`.

### A4. dnf repository settings worth knowing

```ini
# /etc/dnf/dnf.conf  [main]
gpgcheck=1
installonly_limit=3          # keep at most 3 kernels
clean_requirements_on_remove=True
best=True                    # fail if the newest version can't be installed (instead of silently using older)
skip_if_unavailable=False
max_parallel_downloads=10
fastestmirror=True           # measure mirror speed (Alma/Rocky/Fedora with mirrorlists)
proxy=http://proxy.corp.example:3128
```
Per-repo `cost=` (lower = preferred when the same package is available) and `priority=` work alongside `exclude=` to control which repo wins.

### A5. Release upgrades and repos

- **Ubuntu:** `do-release-upgrade` rewrites the sources to the new codename and **disables** third-party sources and PPAs (re-enable them afterwards for the new release).
- **RHEL:** major upgrades (8 → 9 → 10) use **Leapp** (`leapp preupgrade`, `leapp upgrade`), which needs specific repos for both versions. Alma/Rocky have ELevate.
- After any major upgrade, check that third-party repos point at the **new** release (`$releasever`, codenames).

### A6. Supply-chain hygiene

- Prefer repos over `curl | bash` installers: you get signatures, updates, and uninstalls.
- Pin keys and fingerprints in configuration management, not "download whatever is at the URL".
- Review repo additions in code review (Ansible changes).
- Watch for key rotations and expirations: vendors announce them, and expired keys break updates fleet-wide overnight.
- SBOMs and package provenance (signatures, reproducible builds) are increasingly expected under EU regulations such as the Cyber Resilience Act.

---

## Quick Cheat Sheet

| Goal | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Show repos | `dnf repolist [all]` · `dnf repolist -v` | `apt-cache policy` |
| Config files | `/etc/yum.repos.d/*.repo` | `/etc/apt/sources.list.d/*.sources` / `*.list` |
| Add repo by URL | `dnf config-manager --add-repo URL` (then fix the GPG key!) | write a `.sources` file / `add-apt-repository` |
| Local ISO repo | `mount -o ro /dev/sr0 /mnt/disc` + fstab + `baseurl=file:///mnt/disc/BaseOS` and `/AppStream` | (use `apt-cdrom add` for install media, rarely needed) |
| Enable / disable | `dnf config-manager --set-enabled\|--set-disabled ID` | `Enabled: yes\|no` in `.sources` |
| Use a repo once | `dnf --enablerepo=ID install pkg` | `apt install -t SUITE pkg` |
| Refresh / clean | `dnf makecache` · `dnf clean all` | `apt update` · `apt clean` |
| Import / list keys | `rpm --import KEY` · `rpm -q gpg-pubkey` | key in `/etc/apt/keyrings/` + `Signed-By:` · `gpg --show-keys FILE` |
| Extra packages | `dnf install epel-release` (+ enable `crb`) | `universe`, PPAs |
| Prefer/block sources | `priority=`, `exclude=` | `/etc/apt/preferences.d/` pinning |
| Subscription / support | `subscription-manager register`, `... repos --enable` | `pro attach`, `pro enable esm-apps` |
| Test a repo URL | `curl -I URL/repodata/repomd.xml` | `curl -I URL/dists/CODENAME/InRelease` |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]], [[Install / Remove / Upgrade Packages]], [[Snap, Flatpak & AppImage|Snap]]
- **Related Spine Notes:** [[Artifactory]], [[Nexus]]
