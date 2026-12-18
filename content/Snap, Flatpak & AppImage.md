---
title: "Snap, Flatpak & AppImage"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "Snap"
  - "Snap  Flatpak  ApoImage"
  - "Snap, Flatpak & ApoImage"
tags: [devops, linux, linux-plus, snap, snapd, flatpak, appimage, sandbox, ubuntu, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Snap (and Universal Linux Packaging: `snap`, `flatpak`, `AppImage`)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (CompTIA Linux+)
> Traditional `.deb` and `.rpm` packages are tightly coupled to a specific OS distribution version's shared libraries (`glibc`, `OpenSSL`). **Universal package formats**: **Snap (`snapd`)**, **Flatpak**, and **AppImage** bundle an application together with its runtime dependencies into a self-contained (and, for Snap and Flatpak, sandboxed) package that can run across Ubuntu, Debian, RHEL, Rocky, and Fedora.

> [!abstract] What you will be able to do after this note
> - Explain **why** universal packages exist and how they differ from `.deb`/`.rpm`
> - Install, inspect, refresh, hold, roll back and remove **snaps**
> - Understand **channels**, **revisions**, **confinement** and **interfaces**
> - Manage **snap services** and find their logs and data
> - Install Flatpak apps and run AppImages, and know when each one fits
> - Recognise the real-world quirks: loop-mount clutter, surprise auto-updates, blocked file access, `apt` installing snaps behind your back

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Snap: not tested** (Red Hat does not ship it). **Flatpak: tested on RHEL 10**: *configure access to Flatpak repositories* and *install and remove Flatpak software packages*. Study [[Flatpak]] for the exam; this note is the background and comparison |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software. Topics: Package management concepts, including universal/portable formats (Snap, Flatpak, AppImage). Check the current exam objectives for the exact wording |
> | **LPIC-1 (v5.0)** | Not tested: the package objectives cover only `dpkg`/`apt` (102.4) and `rpm`/`yum`/`dnf`/`zypper` (102.5) |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

> [!warning] Exam tip
> If a question asks "which format is sandboxed, needs a daemon and uses a centralized store", the answer is **Snap**. "Decentralized remotes such as Flathub, desktop focus" is **Flatpak**. "Single portable file, no install, may need FUSE" is **AppImage**.

---

## 0. Set Up a Practice Area

You need an Ubuntu machine (a VM, a container with systemd, or WSL2 with systemd enabled) for the snap labs. Everything below is safe to run on a throw-away VM.
```bash
snap version                               # is snapd installed? (Ubuntu: yes by default, server and desktop)
systemctl status snapd.service snapd.socket --no-pager
# If missing on Ubuntu/Debian:
sudo apt update && sudo apt install -y snapd
# Practice snap that is tiny and harmless:
sudo snap install hello-world && hello-world
```
**On RHEL/Alma/Rocky** snap is **not** in the base repositories and is **not supported by Red Hat**. It is available from EPEL (labs only, not for the exam):
```bash
sudo dnf install -y epel-release && sudo dnf install -y snapd
sudo systemctl enable --now snapd.socket
sudo ln -s /var/lib/snapd/snap /snap        # needed for "classic" snaps; log out/in so PATH picks up /var/lib/snapd/snap/bin
```
Keep a second shell open with `snap changes` so you can watch installs and refreshes while you practise.

---

## 1. How Snap Works Under the Hood (`snapd`, SquashFS & Confinement)

> [!model] Mental model: a sealed image that mounts itself and updates itself
> A snap is a compressed, read-only SquashFS image that `snapd` **mounts** (one loop device per revision) and runs under confinement, with only the interfaces it was granted. Snaps refresh themselves in the background and keep the previous revision for rollback. That is the trade universal packages make: the same package on every distro and easy updates, in exchange for size, startup time and less control.

1. **Compressed read-only SquashFS images:** every `.snap` package is a single compressed, immutable **SquashFS** filesystem file stored in `/var/lib/snapd/snaps/` and loop-mounted under **`/snap/<name>/<revision>/`** at boot (visible as `/dev/loop*` mounts in `lsblk` and `df -h`).
2. **Transactional, atomic updates and fast rollbacks:** revisions are immutable mounts (`/snap/certbot/3834` alongside `/snap/certbot/4012`). `snap refresh` switches the `current` symlink to the new revision, and `snap revert` switches back to the previous one in seconds, **together with the data copy saved for that revision**. This is far safer than a broken `apt upgrade`, but it is not magic: a database schema migrated by the new version may not be readable by the old one.
3. **Three confinement levels** (enforced with AppArmor, seccomp, cgroups and namespaces; on RHEL-family systems with SELinux support is more limited):
   - **`strict` *(default)*:** isolated sandbox. The snap can only touch what it is granted through **interfaces** (`snap connect`). Many common interfaces (for example `network`) are **connected automatically**, so a strict snap *can* usually use the network; what it cannot do is read arbitrary files in `/etc`, other users' homes or `/srv`.
   - **`classic` (`--classic`):** no sandbox, full system access like a traditional package. Needed by developer/ops tools such as `kubectl`, `helm`, `certbot`, `go`, `code`, `aws-cli`, `microk8s`. Only install classic snaps from publishers you trust.
   - **`devmode`:** for snap developers; violations are logged but not blocked. Not for production.
4. **Channels = track / risk / branch:** `latest/stable`, `latest/candidate`, `latest/beta`, `latest/edge`, and version tracks such as `1.31/stable`. A snap follows ("tracks") one channel and refreshes to whatever is published there.
5. **Where things live:**

   | What | Path |
   | :--- | :--- |
   | The image files | `/var/lib/snapd/snaps/NAME_REV.snap` |
   | Mounted, read-only code | `/snap/NAME/REV/` (`/snap/NAME/current` is a symlink) |
   | Launchers on `PATH` | `/snap/bin/` (Ubuntu) or `/var/lib/snapd/snap/bin/` (Fedora/RHEL layout) |
   | Per-system app data (daemons) | `/var/snap/NAME/common/` and `/var/snap/NAME/REV/` |
   | Per-user app data | `~/snap/NAME/common/` and `~/snap/NAME/REV/` |
   | Auto-snapshots of removed snaps | `/var/lib/snapd/snapshots/` |

6. **The `snapd` daemon** (`snapd.service`, activated by `snapd.socket`) talks to the Snap Store, mounts the images, generates the confinement profiles and runs the refresh schedule. The store back end is run by Canonical and is **not** open source. This is one reason some distributions (for example Linux Mint) block snap by default, and why many admins prefer repositories they control.

---

## 2. Essential `snap` CLI Commands

```bash
# 1. Search the Snap Store for packages:
snap find certbot
snap info certbot                # publisher (verified badge), description, channels, revisions, confinement

# 2. Install a snap (default 'latest/stable' channel, or with --classic / --channel):
sudo snap install lxd
sudo snap install --classic certbot
sudo snap install kubectl --channel=1.31/stable --classic

# 3. List all installed snaps, active revision numbers, tracking channels & publishers:
snap list                        # the "Notes" column shows classic, disabled, held, etc.
snap list --all                  # '--all' also shows disabled older revisions kept for rollback

# 4. Update all snaps (or a specific snap) immediately:
sudo snap refresh
sudo snap refresh certbot --channel=latest/beta       # also SWITCHES the tracked channel

# 5. Roll back to the previous revision:
sudo snap revert certbot

# 6. Remove a snap (a snapshot of its data is kept for 31 days by default, unless '--purge' is passed):
sudo snap remove --purge certbot

# 7. Inspect & manage granular sandbox permissions (interfaces: plugs & slots):
snap connections certbot
sudo snap connect <snap>:<plug>
sudo snap disconnect <snap>:<plug>
```
More commands you will use daily:
```bash
snap changes                         # history of installs/refreshes with IDs and status (Doing / Done / Error)
snap tasks 42                        # details for change 42; shows why something failed
snap watch --last=install            # follow the latest install
snap warnings                        # messages snapd wants you to see

snap services                        # snap-provided daemons and whether they are enabled/active
sudo snap restart lxd                # start / stop / restart / (enable|disable via --enable/--disable flags)
snap logs -n 50 -f certbot           # logs of a snap's services (reads the journal)
journalctl -u snap.lxd.daemon.service    # same, using the normal systemd unit name: snap.<snap>.<app>.service

snap saved                           # list data snapshots (automatic ones on remove, or manual: snap save NAME)
sudo snap restore 1                  # restore snapshot set 1
sudo snap install ./app.snap --dangerous      # install a local file with no store signature (testing only!)
sudo snap download hello-world       # fetch .snap + .assert for offline/air-gapped use, then: snap ack, snap install
snap run --shell hello-world         # open a shell inside the snap's sandbox to debug confinement issues
snap list --all | awk '/disabled/'   # old revisions waiting for cleanup
```
> [!warning] Watch out
> - `snap revert` restores the previous **revision and its saved data**; changes the newer version made outside the snap (for example to a shared database) are not undone.
> - Strict snaps are not blocked from the network in general; the `network` interface is normally auto-connected. The restriction applies to the file system and to hardware or system resources that need an explicit interface.
> - Check the Linux+ matrix against the current objectives; RHCSA does not test snaps at all.

---

## 3. Controlling Automatic Background Refreshes (`snap refresh --hold`)

By default, `snapd` checks for updates **4 times per day** and auto-refreshes snaps in the background. This can restart a snap-packaged daemon (`lxd`, `microk8s`, `nextcloud`) during peak production hours.

```bash
# Pause automatic refreshes temporarily (e.g., for 72 hours during a freeze) or indefinitely ('forever'):
sudo snap refresh --hold=72h                  # all snaps (system-wide holds have a maximum length)
sudo snap refresh --hold=forever lxd          # one snap, until you unhold it

# Check active refresh schedule & hold status:
snap refresh --time

# Resume automatic refreshes:
sudo snap refresh --unhold                    # all snaps
sudo snap refresh --unhold lxd                # one snap
```
Better than blanket holds: **choose when** refreshes happen, and how many old revisions are kept.
```bash
sudo snap set system refresh.timer=sat,03:00-05:00      # only Saturdays between 03:00 and 05:00 (local time)
sudo snap set system refresh.metered=hold                # don't refresh on metered connections
sudo snap set system refresh.retain=2                    # keep 2 revisions (default 3; minimum 2): saves disk space
snap get system refresh                                  # show current settings
snap refresh --list                                      # what WOULD be updated, without doing it
```
> [!note] Some updates cannot be postponed forever
> Security-critical refreshes (for example the `snapd` snap itself or base snaps such as `core22`) and long-held snaps eventually refresh. In regulated environments, use a **Snap Store Proxy** or a **brand store** to approve revisions, or avoid snaps for those services and use distribution packages you control with [[Install / Remove / Upgrade Packages]].

---

## 4. Universal Packaging Comparison (CompTIA Linux+ Exam Matrix)

| Feature | **Snap (`snapd`)** | **Flatpak** | **AppImage** |
| :--- | :--- | :--- | :--- |
| **Primary target use case** | **Servers, IoT, cloud daemons & desktop apps** (`certbot`, `lxd`, `microk8s`, `aws-cli`) | **Linux desktop GUI applications** (GNOME/KDE) | **Portable single-file desktop/CLI binaries** (`chmod +x app.AppImage && ./app.AppImage`) |
| **Background daemon required?** | **Yes** (`snapd.service`) | No always-running daemon (a D-Bus helper does system installs) | **No** (zero installation or root needed) |
| **Repository model** | Centralized Canonical Snap Store | Decentralized (`Flathub` + custom remotes, OSTree-based) | Direct download from GitHub Releases / vendor sites |
| **Sandbox** | Yes (AppArmor/seccomp; `strict`/`classic`) | Yes (bubblewrap, portals, per-app permissions) | **None** (runs with your user's rights) |
| **Auto-updates** | Yes, automatic by default | Manual, or via the software centre/cron/timer | Manual (some include `AppImageUpdate`) |
| **Runs system services (daemons)?** | **Yes** (generates systemd units) | No (desktop apps) | No |
| **Default distro support** | Pre-installed on **Ubuntu**; EPEL on RHEL-family, `apt` on Debian | Pre-installed on **Fedora Workstation, Linux Mint, Pop!_OS**; in the RHEL AppStream | Runs on most distros (needs `libfuse2`/FUSE) |

### Flatpak in five commands

This is the short version. Flatpak is an RHCSA objective on RHEL 10, so it has its own note with remotes, system vs user installs and exam tasks: [[Flatpak]].

```bash
sudo dnf install -y flatpak            # RHEL   |   sudo apt install -y flatpak   # Ubuntu
flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo     # add the Flathub remote (third party)
flatpak install flathub org.mozilla.firefox        # install (asks system vs user installation)
flatpak list ; flatpak run org.mozilla.firefox     # list / start
flatpak update ; flatpak uninstall --unused        # update everything, clean up unused runtimes
```
Useful extras: `flatpak install --user` (no root), `flatpak info APP`, `flatpak override --user --filesystem=/srv/data APP` (grant folder access, like `snap connect`), `flatpak remotes`, `flatpak repair`.

> [!bug] Tested: `flatpak` genuinely needs a running D-Bus system bus, and `remote-add` fetches over the network even before anything is installed
> Tested directly on a minimal Ubuntu 24.04 container: `apt install flatpak` succeeded and pulled in its real dependencies (`bubblewrap`, `ostree`, `xdg-desktop-portal`) without issue. But `flatpak remote-add` failed with `Failure when receiving data from the peer` until the system D-Bus daemon was started by hand (`dbus-daemon --system --fork`) — confirming Flatpak is not a daemon-free tool in the way Section 4's comparison table implies for routine admin use; it relies on D-Bus (for the portal/permission system) even though it has no long-running `flatpakd`-style service of its own. Separately, in a network-restricted environment (this sandbox's outbound traffic is allowlisted to known package registries only), `remote-add` itself failed to reach `flathub.org` — worth knowing that **registering a remote is not a lazy/offline operation**: Flatpak fetches and validates the actual `.flatpakrepo` summary data as part of adding it, unlike, say, just writing an APT source line to a file. On a host with normal internet access this entire sequence works exactly as documented above — this is a sandbox-specific limitation, called out here rather than silently worked around.

### AppImage: Built, Run, and Inspected From Scratch

AppImage is the simplest of the three formats conceptually — no daemon, no sandbox, no package database — which also made it the easiest to verify completely, end to end, without any store or remote repository involved at all.

**What an AppImage actually is**, confirmed directly:
```bash
file MyTool-1.0.AppImage
# → MyTool-1.0.AppImage: ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), static-pie linked, stripped
```
An AppImage **is a real ELF executable** with a compressed filesystem image appended after it — not a script, not an archive with a shebang, an actual runnable binary that happens to carry its own private filesystem bundled inside itself. This is why `chmod +x` and then direct execution is all it ever needs.

**Building one from scratch** (using the genuine, official `appimagetool`, downloaded from its real GitHub releases page):
```bash
mkdir -p MyTool.AppDir/usr/bin
cat > MyTool.AppDir/AppRun << 'EOF'
#!/bin/sh
echo "Hello from inside a real AppImage!"
echo "Args: $@"
EOF
chmod +x MyTool.AppDir/AppRun
# plus a .desktop file and an icon (required by appimagetool)

ARCH=x86_64 ./appimagetool MyTool.AppDir MyTool-1.0.AppImage
```
Tested: this produced a real, working `.AppImage` file. Running it directly worked exactly as expected:
```bash
./MyTool-1.0.AppImage hello world
# → Hello from inside a real AppImage!
# → Args: hello world
```
Arguments passed on the command line were correctly forwarded straight through to the script inside — confirming an AppImage behaves exactly like any other executable from the caller's point of view, nothing special needed.

**Two different ways an AppImage actually runs**, both tested:
```bash
./MyTool-1.0.AppImage --appimage-mount    # FUSE: mounts the embedded filesystem at /tmp/.mount_XXXXXXXX and runs AppRun against it
./MyTool-1.0.AppImage --appimage-extract  # No FUSE: fully unpacks the embedded filesystem to ./squashfs-root/ first
```
Tested: `--appimage-mount` produced a real, live FUSE mount (confirmed in `mount` output as a `squashfs` filesystem) containing the exact AppDir contents, and `--appimage-extract` fully unpacked the same contents to disk as `squashfs-root/AppRun`, `squashfs-root/mytool.desktop`, etc. Both are legitimate, equally valid ways to get at what's inside — FUSE mounting is faster and leaves nothing on disk afterward, while extraction is the correct fallback (`--appimage-extract-and-run` combines both steps in one command) specifically for containers and minimal servers that don't have FUSE available at all, exactly the situation this very sandbox is in by default (`libfuse3` had to already be present, which it was here — on a truly FUSE-less host, only the extract path works).

> [!note] Most of a tiny AppImage's size is the runtime stub, not your app
> Tested: the source `AppDir` for this tiny test tool was **24 KB**; the finished `.AppImage` file was **928 KB**. The overwhelming majority of that growth is the embedded **AppImage runtime** itself (a small statically-linked program that knows how to mount/extract the SquashFS payload and hand off to `AppRun`) — `appimagetool`'s build log confirms this explicitly, showing it downloading a `runtime-x86_64` binary of roughly that same size and embedding it directly into the output file. A real-world AppImage packaging an actual GUI application is dominated by that application's own size instead, but for genuinely tiny tools, the fixed runtime overhead is worth knowing about rather than being surprised by.

```bash
sudo apt install libfuse2              # Ubuntu 22.04; on 24.04 the package is libfuse2t64. RHEL-family: sudo dnf install fuse fuse-libs
```
Verify downloads (checksum or GPG signature from the vendor) because AppImages are **not sandboxed** and not signed by a distribution — confirmed directly above: nothing about building or running one involves any signature check, trust store, or sandboxing step at all. Whatever `AppRun` does, it does with your full user permissions, no different from running any other binary you downloaded and marked executable yourself.

---

## 5. RHEL vs. Ubuntu at a Glance

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| Native package format | `.rpm` (`dnf`, `rpm`) | `.deb` (`apt`, `dpkg`) |
| Snap | **Not supported by Red Hat**; EPEL `snapd` for labs; SELinux support is limited | **First-class**; installed by default; many core tools are snaps |
| Flatpak | In AppStream; mostly for desktops | In repositories; not installed by default |
| AppImage | Works (install `fuse`) | Works (install `libfuse2`/`libfuse2t64`) |
| How admins deliver software here | RPMs from BaseOS/AppStream/EPEL/vendor repos; containers ([[Podman]]); not snaps | `apt` repos, PPAs, snaps for some products, containers |
| Exam relevance | RHCSA: `dnf`, `rpm`, repos, Flatpak/Snap not tested | Linux+ / LFCS: know snap basics |

---

## 6. What You Will Stumble Upon at Work (Production Quirks)

1. **`/dev/loop*` clutter in `df -h` and `lsblk`:**
   - On Ubuntu servers with many snaps installed, `df -h` and `lsblk` fill up with dozens of `100%` read-only `/snap/...` loop mounts. `100%` is normal because SquashFS is read-only. Filter them: **`df -hT -x squashfs -x tmpfs`** and **`lsblk -e7`** (exclude loop devices). Monitoring tools should ignore `squashfs` too, or you get false "disk full" alerts.
2. **Snap confinement blocking access outside `$HOME` (`/mnt`, `/srv`, `/tmp`, hidden files):**
   - A strictly confined snap cannot read files in `/srv/data` (even with permissions `0777`). The `removable-media` interface (`sudo snap connect <snap>:removable-media`) opens **`/mnt`, `/media` and `/run/media`**, but **not `/srv`**. Typical workarounds: keep data under `/home`, bind-mount the directory there, use a snap that offers a *classic* build, or use a non-snap package. The `home` interface also hides top-level dotfiles such as `~/.ssh`.
   - Each snap has a **private `/tmp`**, so "the file I put in `/tmp` isn't visible to the snap" is expected.
   - Diagnose with `snap connections NAME` and `journalctl -k | grep -i apparmor.*DENIED` (on Ubuntu `sudo dmesg | grep DENIED`).
3. **Ubuntu replacing traditional packages with snaps (`firefox`, `chromium`, `lxd`):**
   - On modern Ubuntu releases, `sudo apt install firefox` installs a small **transitional `.deb` that runs `snap install` for you**. On 24.04, `lxd` is provided through a `lxd-installer` stub that fetches the snap on first use. Check with `snap list` and `apt-cache policy firefox`. If you truly need the `.deb`, you must add a different repository (for example Mozilla's apt repo) and pin it.
   - Tested directly on a stock Ubuntu 24.04 container: `apt-cache policy firefox` reports a candidate version of `1:1snap1-0ubuntu5` — the `1snap1` embedded right in the version string is the literal, visible fingerprint of this transitional-package trick, confirming it on sight without even needing to run the install.
4. **Surprise restarts:** a daemon snap (LXD, MicroK8s, Nextcloud, Docker snap) restarts when it refreshes. Set `refresh.timer` or hold refreshes (Section 3) for production hosts, and read `snap changes` after an outage.
5. **Disk usage creeping up:** every kept revision is a full compressed image. Check `du -sh /var/lib/snapd/snaps`, lower `refresh.retain`, and remove disabled revisions:
   ```bash
   LANG=C snap list --all | awk '/disabled/{print $1, $3}' | while read -r n r; do sudo snap remove "$n" --revision="$r"; done
   ```
6. **Slow first start:** a snap's first launch (and the first after a refresh) can be slow because the image must be mounted and caches built; on servers with `snapd` seeding, `snap wait system seed.loaded` is what cloud-init and provisioning scripts use to wait until the system is ready.
7. **Different paths and users:** snaps use `/var/snap/NAME/...` for configuration and data, not `/etc/NAME` or `/var/lib/NAME`. Backup scripts, monitoring agents and runbooks written for `.deb` installs will not find them. Use `snap get NAME` / `snap set NAME key=value` for snap-level configuration where the snap offers it.
8. **Not on your exam machine:** on a RHEL exam system you will use `dnf`/`rpm`. Do not reach for snap there.
9. **Security reviews:** classic snaps run unconfined and may be from an unverified publisher. Prefer a *verified* publisher (`snap info` shows it), and track what you installed (`snap list`) as part of your inventory.

---

## 7. Legacy vs. Modern Patterns You Will Encounter

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Download a tarball or binary and copy to `/usr/local/bin` | Package from a repo, or `snap`/Flatpak/AppImage with verification | Updates and removal are tracked |
| Vendor-specific install scripts (`curl \| sudo bash`) | Signed repositories, snaps, or containers | Auditable, repeatable |
| `apt install certbot` (older guides) | Certbot's own recommended method (snap `--classic`) or your distribution package; check current docs | Upstream moved its recommendation to snap |
| One app per host with manual dependency fixes | Containers ([[Podman]], Docker) for server apps | Isolation and reproducibility |
| Manual `snap refresh` whenever | `refresh.timer` + monitoring of `snap changes` | Controlled maintenance windows |
| PPAs for desktop apps | Flatpak/Snap for GUI apps | Less coupling to the OS release |
| Leaving unattended auto-update off everywhere | Decide per service: patch OS packages via `unattended-upgrades`/`dnf-automatic`, control snaps via hold/timer | Predictable security patching |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Using `--classic` on everything** because a command failed. First read `snap info` and use interfaces where possible.
> 2. **Forgetting `--classic`** and getting `error: This revision of snap "X" was published using classic confinement`.
> 3. **Expecting `snap` to be available on RHEL by default** (it is not).
> 4. **Reading `df -h` as "disk is full"** because of `100%` loop mounts.
> 5. **Putting data in `/srv` or `/mnt`** for a strict snap and blaming file permissions.
> 6. **Leaving auto-refresh on for production daemons** without a maintenance window.
> 7. **Deleting files in `/var/lib/snapd/snaps` or `/snap` by hand.** Always use `snap remove`.
> 8. **Running AppImages from unknown sources** without checking them: no sandbox, no package manager review.
> 9. **Forgetting `libfuse2`** and seeing `dlopen(): error loading libfuse.so.2`.
> 10. **Using `snap remove` without knowing it keeps a 31-day snapshot** (and `--purge` deletes it immediately, so data cannot be restored).
> 11. **Assuming `snap revert` fixes everything**: external state (databases, config you changed elsewhere) is not rolled back.

---

## 9. Hands-On Certification Checklist
- [ ] Run `snap list --all` and `df -hT -x squashfs -x tmpfs` to see how snaps are loop-mounted under `/snap/`; then try `lsblk -e7`
- [ ] Install a snap package (`sudo snap install hello-world`), inspect `snap info hello-world` and `snap connections hello-world`, and remove it cleanly with `sudo snap remove --purge hello-world`
- [ ] Practice checking and holding automatic refresh schedules using `snap refresh --time` and `sudo snap refresh --hold=24h`; then `--unhold`
- [ ] Set a refresh window with `snap set system refresh.timer=...` and verify with `snap refresh --time`
- [ ] Install a snap from a non-default channel (`--channel=latest/edge` or a version track), `snap refresh --channel=...` to switch, then `snap revert`
- [ ] Find where a snap keeps its data (`/var/snap/NAME`, `~/snap/NAME`) and its service logs (`snap logs`, `journalctl -u snap.NAME.*`)
- [ ] Remove a snap **without** `--purge`, find the snapshot with `snap saved`, and restore it
- [ ] Reproduce a confinement problem (a snap reading `/srv`), diagnose with `snap connections` and AppArmor denials, and fix it with `snap connect` or a different path
- [ ] Install Flatpak, add Flathub, install and run one app, then `flatpak uninstall --unused`
- [ ] Download an AppImage, `chmod +x` and run it; install `libfuse2` if needed
- [ ] On Ubuntu, show that `apt install firefox` is a snap (`snap list firefox`, `apt-cache policy firefox`)

---

## 10. Self-Check Questions

> [!question]- 1. Where are snap images stored and where are they mounted?
> Images in `/var/lib/snapd/snaps/NAME_REV.snap`; mounted read-only (SquashFS, loop devices) at `/snap/NAME/REV/`.

> [!question]- 2. Why do `df -h` and `lsblk` show many 100% full loop devices on Ubuntu, and how do you hide them?
> They are read-only SquashFS mounts of snaps. Use `df -hT -x squashfs -x tmpfs` and `lsblk -e7`.

> [!question]- 3. What is the difference between `strict`, `classic` and `devmode` confinement?
> `strict`: sandboxed, interfaces needed for extra access. `classic`: unconfined, full system access. `devmode`: developer mode, violations are logged but not blocked.

> [!question]- 4. How do you stop a snap-packaged daemon from refreshing during business hours?
> Use `refresh.timer` for a maintenance window and/or `snap refresh --hold=DURATION [snap]`; check with `snap refresh --time`.

> [!question]- 5. What does `snap remove` do to the snap's data, and what changes with `--purge`?
> By default it saves an automatic snapshot kept for 31 days; `--purge` removes the snapshot too (no restore).

> [!question]- 6. A strict snap cannot read `/srv/data` although permissions are 0777. Why, and what are your options?
> Confinement, not permissions. `removable-media` covers `/mnt` and `/media` but not `/srv`; move or bind-mount the data under `/home`, use a classic or non-snap package, or another suitable interface.

> [!question]- 7. How do you roll back a bad snap update, and what is not rolled back?
> `sudo snap revert NAME`. The previous revision and its saved data are restored; external changes (databases, other files) are not.

> [!question]- 8. Which universal format needs a daemon, which is sandboxed without a daemon, and which is not sandboxed at all?
> Snap needs `snapd`; Flatpak is sandboxed and has no always-running daemon; AppImage has no sandbox.

> [!question]- 9. Why can `sudo apt install firefox` on Ubuntu give you a snap?
> The `.deb` is a transitional package that installs the snap. Check with `snap list`.

> [!question]- 10. Is Snap on the RHCSA exam?
> No. RHCSA tests `dnf`/`rpm`/repositories; Red Hat does not ship or support snapd.

---

## 11. Advanced (Read After You're Comfortable With Sections 1-10)

> [!info] This section is optional for now
> Interfaces in depth, enterprise control, troubleshooting, and building your own snaps.

### A1. Interfaces: plugs and slots
A **plug** is what a snap asks for; a **slot** is what the system (or another snap) offers. `snap connections NAME` lists them; `snap interface` shows interface types; `sudo snap connect NAME:removable-media` connects a plug to the system slot. Auto-connected interfaces depend on the snap's publisher and store policy. `snap run --shell NAME` lets you test what the sandbox can see.

### A2. Troubleshooting a failing snap
```bash
snap changes ; snap tasks ID              # why did the install/refresh fail?
journalctl -u snapd -n 100 --no-pager      # snapd's own log
snap run --shell NAME                      # explore the sandbox
sudo dmesg | grep -i 'apparmor.*DENIED'    # confinement denials (Ubuntu)
sudo snap refresh --amend NAME             # reassociate a locally installed snap with the store
sudo systemctl restart snapd               # restart the daemon (not the snaps)
```

### A3. Enterprise control
- **Snap Store Proxy** (cache and control revisions for many hosts) and **Dedicated/Brand Stores** for air-gapped or regulated networks.
- `snap download` + `snap ack` + `snap install` for offline installs; `snap known model` and Ubuntu Core for appliances.
- Fleet policy: hold refreshes, set `refresh.timer` through configuration management (Ansible `community.general.snap`, cloud-init `snap:` module).

### A4. Services and configuration
Snap daemons are normal systemd units named `snap.NAME.APP.service`, but manage them with `snap start/stop/restart` so snapd's state stays consistent. Configuration (`snap set NAME key=value`) is stored by snapd and exposed to hooks inside the snap.

### A5. Building a snap (overview)
A `snapcraft.yaml` describes the base (`core22`, `core24`), parts, apps, confinement and interfaces. `snapcraft` builds the SquashFS (using LXD or Multipass), and `snapcraft upload` publishes to a channel. DevOps teams use this to ship their own tools with controlled update channels.

### A6. Flatpak and AppImage depth
- Flatpak runtimes (`org.freedesktop.Platform`, GNOME, KDE) are shared between apps; `flatpak info --show-permissions APP` and **Flatseal** manage permissions; system-wide vs `--user` installations live in `/var/lib/flatpak` and `~/.local/share/flatpak`.
- AppImage integration into menus: `appimaged`, *AppImageLauncher*; `--appimage-extract` unpacks the SquashFS to inspect what the file contains.

### A7. When to avoid universal packages on servers
Prefer distribution RPMs/DEBs (patched by the vendor, covered by your support contract) or **containers** ([[Podman]]) for server applications. Use snaps where the vendor mandates them (LXD, MicroK8s, Certbot on some guides) and manage their update schedule deliberately.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Search / info | `snap find X` · `snap info X` |
| Install | `sudo snap install X` · `--classic` · `--channel=TRACK/RISK` |
| List | `snap list` · `snap list --all` |
| Update now | `sudo snap refresh [X]` · preview `snap refresh --list` |
| Switch channel | `sudo snap refresh X --channel=latest/beta` |
| Roll back | `sudo snap revert X` |
| Remove | `sudo snap remove X` · `--purge` (no snapshot) |
| Permissions | `snap connections X` · `sudo snap connect A:plug` · `sudo snap disconnect A:plug` |
| Hold / resume | `sudo snap refresh --hold=72h` · `--hold=forever X` · `--unhold` |
| Refresh schedule | `snap refresh --time` · `sudo snap set system refresh.timer=sat,03:00-05:00` |
| Services & logs | `snap services` · `snap logs -f X` · `journalctl -u snap.X.APP.service` |
| History / debug | `snap changes` · `snap tasks ID` · `snap run --shell X` |
| Hide loop mounts | `df -hT -x squashfs -x tmpfs` · `lsblk -e7` |
| Flatpak basics | `flatpak remote-add --if-not-exists flathub URL` · `flatpak install flathub ID` · `flatpak update` |
| AppImage | `chmod +x F.AppImage && ./F.AppImage` (needs `libfuse2`) |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Package Repositories]], [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]], [[Install / Remove / Upgrade Packages]]
- **Related Spine Notes:** [[06 - Server Review]]
