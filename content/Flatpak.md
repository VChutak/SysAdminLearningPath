---
title: "Flatpak"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "Flatpak remotes"
  - "flatpak"
tags: [devops, linux, rhcsa, linux-plus, flatpak, ostree, package-management, sandbox, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Flatpak (Remotes, System vs User Installs, RHCSA on RHEL 10)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 on RHEL 10 + CompTIA Linux+)
> **Flatpak** installs applications together with a shared **runtime** (a bundle of libraries), outside the RPM database, in a sandbox. Red Hat uses it to ship desktop applications on RHEL, and **RHEL 10 made it an RHCSA objective**: *configure access to Flatpak repositories* and *install and remove Flatpak software packages*. The skills mirror what you already do with `dnf`: add a repository (here called a **remote**), list what it offers, install, verify, remove.

> [!abstract] What you will be able to do after this note
> - Explain **remotes**, **refs**, **apps** and **runtimes**, and how they differ from RPM repositories and packages
> - Add, list, disable and delete remotes, from a URL or a `.flatpakrepo` file
> - Install, list, inspect, run, update and remove apps, **system-wide** or **per user**
> - Know where Flatpak keeps its data and configuration, and why `flatpak search` can find nothing
> - Clean up unused runtimes, and know why some are kept (pinning)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **RHEL 10 group *Manage software***: *Configure access to Flatpak repositories*; *Install and remove Flatpak software packages* (the other two items are RPM repositories and packages, see [[Package Repositories]]) |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software. Topics: Package management: sandboxed and portable application formats (Flatpak, Snap, AppImage) |
> | **LPIC-1 (v5.0)** | Not tested: the package objectives cover only `dpkg`/`apt` (102.4) and `rpm`/`yum`/`dnf`/`zypper` (102.5) |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

> [!warning] Exam tip
> The exam system has no internet access, so expect a task such as "configure the Flatpak repository at `http://…/repo` (or the `.flatpakrepo` file at `http://…`) as a remote named `X`, then install application `Y` for all users". Install **system-wide** unless the task names a user (system is the default when you run as root, but `--system` makes it explicit), and verify with `flatpak remotes` and `flatpak list --app`. Flatpak changes are on disk, so they survive the reboot the grader does.

---

## 0. Set Up a Practice Area

```bash
# RHEL 10 (installed on Workstation; on minimal servers add it):
sudo dnf install -y flatpak
# Ubuntu:
sudo apt install -y flatpak

flatpak --version
flatpak remotes                 # often empty on a server; registered RHEL desktops may already list "rhel"
```

To practise without the internet, build the tiny local repository from **Section 7**: it is the same situation as the exam (a repository you are given, not Flathub).

---

## 1. The Vocabulary (Mapped to What You Know)

> [!model] Mental model: an app plus a shared runtime, both pulled from a remote
> A Flatpak **app** carries only its own code; the libraries it needs come from a **runtime** that many apps share (for example, a GNOME or freedesktop runtime). Both are fetched from a **remote** (a repository like Flathub) and run in a sandbox, separate from the system's RPM or deb packages. Updating the host does not update them, and removing an app can leave its runtime behind until you clean up.

```layers
title: What a Flatpak app runs on
app | org.example.Editor: the program only
runtime | shared libraries, used by many apps
sandbox (bubblewrap) | limited view of files and devices
host kernel | the same kernel as everything else
```

| Flatpak term | Closest `dnf` idea | What it is |
| :--- | :--- | :--- |
| **Remote** | A repository in `/etc/yum.repos.d/` | A server or directory (an OSTree repository) that offers apps and runtimes |
| **App** | A package | An application, ID in reverse-DNS form: `org.mozilla.firefox` |
| **Runtime** | Shared libraries the package depends on | A base set of libraries many apps share, e.g. `org.freedesktop.Platform` or `org.fedoraproject.Platform` |
| **Ref** | Name-version-arch | The full name: `app/org.example.Hello/x86_64/stable` (type/ID/arch/branch) |
| **Installation** | (none) | **system** (`/var/lib/flatpak`, all users, needs root) or **user** (`~/.local/share/flatpak`, one user, no root) |

Apps run in a **sandbox** (`bubblewrap`): they see their own runtime instead of the host's `/usr`, and get access to your files, network and devices only through declared **permissions**.

> [!note] Not a replacement for RPMs on servers
> Flatpak is for **desktop applications**. Services, libraries and CLI tools on servers still come from RPM repositories. The exam tests Flatpak because RHEL delivers desktop apps this way.

---

## 2. Remotes: Configure Access to Flatpak Repositories

```bash
# Add a remote from a .flatpakrepo file (a small INI file with the URL and usually a GPG key)
sudo flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo

# Add a remote from a repository URL directly (local or lab repos; see the warning below)
sudo flatpak remote-add --if-not-exists --no-gpg-verify lab http://repo.lab.example.com/flatpak/repo

flatpak remotes                 # NAME and OPTIONS (system, user, disabled, no-gpg-verify)
flatpak remotes -d              # details: title, URL, priority
flatpak remote-ls lab           # everything the remote offers (apps and runtimes)
flatpak remote-ls --app lab     # apps only

sudo flatpak remote-modify --disable lab      # keep it configured but stop using it
flatpak remotes --show-disabled
sudo flatpak remote-modify --enable lab
sudo flatpak remote-delete lab                # remove the remote; if apps from it are installed it asks to remove them first
```

Tested on a local repository (output trimmed):
```text
$ flatpak remote-add --if-not-exists lab2 lab.flatpakrepo ; echo rc=$?
rc=0                                       # run twice: --if-not-exists makes the second run a no-op
$ flatpak remote-add lab2 lab.flatpakrepo
error: Remote lab2 already exists          # without the flag, a repeat is an error (bad in scripts)
$ flatpak remotes --show-disabled
lab   system,no-gpg-verify
lab2  system,disabled,no-gpg-verify
```

A `.flatpakrepo` file looks like this:
```ini
[Flatpak Repo]
Title=Lab repository
Url=http://repo.lab.example.com/flatpak/repo
GPGKey=mQINBF...base64...
```

> [!warning] GPG verification
> Remotes are signed like RPM repositories. A `.flatpakrepo` **with** a `GPGKey=` line turns verification on. A file **without** one (tested) adds the remote with `no-gpg-verify`, the same as passing `--no-gpg-verify`. That is acceptable for a lab or exam repository you were told to use; on real systems use signed remotes, as you would keep `gpgcheck=1` for RPMs.

**Where remotes are stored:** system remotes in `/var/lib/flatpak/repo/config` (an INI file with `[remote "NAME"]` sections), user remotes in `~/.local/share/flatpak/repo/config`. Vendor-provided remotes can also come from `/etc/flatpak/remotes.d/*.flatpakrepo`. Use the commands rather than editing these files.

> [!note] Red Hat's own remote
> Red Hat publishes RHEL Flatpaks from its registry. On a registered RHEL desktop the remote is named `rhel` and may already be configured; its documentation adds it with `flatpak remote-add --if-not-exists rhel https://flatpaks.redhat.io/rhel.flatpakrepo` and requires logging in to `registry.redhat.io` (with `podman login`) using your Red Hat account. Check the current RHEL 10 documentation before relying on the exact URL; on the exam you will be given the repository to use.

---

## 3. Apps: Install and Remove Flatpak Software Packages

```bash
flatpak remote-ls --app lab                        # find the exact ID first
sudo flatpak install -y lab org.example.Hello      # system-wide; pulls the runtime it needs too
flatpak install -y --user lab org.example.Hello    # just for you (needs a --user remote, see below)

flatpak list                       # apps AND runtimes
flatpak list --app                 # apps only (what most tasks check)
flatpak info org.example.Hello     # ref, origin remote, installation, runtime, commit
flatpak run org.example.Hello      # start it

sudo flatpak update -y             # update everything from its remotes (like dnf upgrade)
sudo flatpak uninstall -y org.example.Hello
sudo flatpak uninstall -y --unused # remove runtimes no app needs any more
```

Tested (output trimmed; the test app is the one built in Section 7):
```text
$ flatpak remote-ls lab
Hello             org.example.Hello      stable
example platform  org.example.Platform   1
$ flatpak list --app
Hello   org.example.Hello   stable   lab    system
Hello   org.example.Hello   stable   labu   user
$ flatpak info org.example.Hello
          ID: org.example.Hello
         Ref: app/org.example.Hello/x86_64/stable
      Origin: lab
Installation: system
     Runtime: org.example.Platform/x86_64/1
$ flatpak run org.example.Hello
Hello from a Flatpak
```

**System vs user:**
- A **system** install (`sudo flatpak install` or `--system`) lives in `/var/lib/flatpak/` and is available to every user. It uses a system remote.
- A **user** install (`--user`) lives in `~/.local/share/flatpak/` and needs a remote added with `--user` too (`flatpak remote-add --user …`). The same app can exist in both, as the `list` output above shows; `uninstall` asks which one, or takes `--system`/`--user`.

> [!tip] `uninstall --unused` and pinned runtimes
> Tested: after removing the app, `flatpak uninstall --unused` kept the runtime and said *"These runtimes in installation 'system' are pinned and won't be removed"*. A runtime you install **explicitly** is pinned (see `man flatpak-pin`); one pulled in automatically as a dependency is not. `flatpak pin` lists pinned refs. Remove a pinned runtime by name (`flatpak uninstall org.example.Platform`) or unpin it first (`flatpak pin --remove runtime/org.example.Platform/x86_64/1`, tested) and `--unused` then removes it.

---

## 4. Finding Apps: `search` vs `remote-ls`

`flatpak search NAME` searches **AppStream** metadata (names, descriptions). Flathub publishes it; a small lab repository usually does not. Tested on a lab repo: `flatpak search hello` printed **"No matches found"** while `flatpak remote-ls --app lab` listed the app. If search finds nothing, use `remote-ls`.

```bash
flatpak search firefox                 # works with Flathub-style remotes
flatpak remote-ls --app lab | grep -i hello
flatpak remote-info lab org.example.Hello   # details of a ref before installing
```

---

## 5. Permissions and Sandboxing (Know They Exist)

```bash
flatpak info --show-permissions org.mozilla.firefox     # what the app may access
sudo flatpak override --nofilesystem=home org.mozilla.firefox    # remove access to home (all users)
flatpak override --user --filesystem=/srv/data org.mozilla.firefox   # grant a folder (you only)
flatpak override --show org.mozilla.firefox
flatpak override --reset org.mozilla.firefox
```
Desktop users often manage this with the **Flatseal** app. Permissions are not an RHCSA objective, but they explain "the app cannot see my files" tickets.

---

## 6. Where Things Live

| Path | Contents |
| :--- | :--- |
| `/var/lib/flatpak/app/`, `/var/lib/flatpak/runtime/` | System-wide apps and runtimes |
| `/var/lib/flatpak/repo/config` | System remotes (`[remote "NAME"]` sections) |
| `~/.local/share/flatpak/` | The same for a user installation |
| `~/.var/app/APP-ID/` | Each app's own data and config for that user |
| `/etc/flatpak/remotes.d/` | Remotes preconfigured by the distribution or an admin |
| `/var/lib/flatpak/exports/share/applications/` | `.desktop` files so apps appear in menus |

---

## 7. Build a Local Repository to Practise (Tested)

This builds a one-command app on a tiny runtime made from host binaries, exports both into a local OSTree repository, and serves it like the exam does (as a path; use `python3 -m http.server` in the repo directory to serve it over HTTP).

```bash
W=~/flatpak-lab; mkdir -p $W && cd $W
# 1. A minimal runtime: a metadata file and a usr/ tree (here: sh, echo and their libraries)
mkdir -p rt/usr/bin && cp /bin/sh /bin/echo rt/usr/bin/
for l in $(ldd /bin/sh /bin/echo | grep -o '/[^ ]*' | sort -u); do mkdir -p rt/usr$(dirname $l); cp $l rt/usr$l; done
ln -s usr rt/files
printf '[Runtime]\nname=org.example.Platform\nruntime=org.example.Platform/x86_64/1\nsdk=org.example.Platform/x86_64/1\n' > rt/metadata
flatpak build-export --runtime repo rt 1               # creates the repo and adds the runtime

# 2. Make the repo a remote and install the runtime (build-init needs it installed)
sudo flatpak remote-add --if-not-exists --no-gpg-verify lab file://$W/repo
sudo flatpak install -y lab org.example.Platform

# 3. The app
flatpak build-init app org.example.Hello org.example.Platform org.example.Platform 1
mkdir -p app/files/bin && printf '#!/bin/sh\necho "Hello from a Flatpak"\n' > app/files/bin/hello && chmod +x app/files/bin/hello
flatpak build-finish app --command=hello
flatpak build-export repo app stable

flatpak remote-ls lab                   # both refs should be listed
```

> [!note] What I hit while testing this
> `build-export --runtime` needs both a `files` and a `usr` directory (the symlink handles that), and `build-init` refuses with *"org.example.Platform/\*unspecified\*/1 not installed"* until the runtime is installed. On a minimal container, Flatpak also needed the system D-Bus running (`dbus-daemon --system --fork`), which a real server or VM already has.

---

## 8. RHEL vs. Ubuntu

| Topic | RHEL 10 family | Ubuntu |
| :--- | :--- | :--- |
| Installed by default | Workstation: yes; server/minimal: `dnf install flatpak` | No; `apt install flatpak` |
| Default remote | `rhel` (Red Hat registry, login required) on registered desktops; Flathub optional | None (Snap is Ubuntu's default store) |
| Software centre | GNOME Software shows Flatpaks | Needs `gnome-software-plugin-flatpak` |

---

## 9. What You Will Stumble Upon at Work

- **"It is installed but users cannot see it"**: it was installed with `--user` by one admin. Reinstall system-wide.
- **Disk usage**: runtimes are large and several versions pile up. `flatpak uninstall --unused` and `du -sh /var/lib/flatpak`.
- **Remote added twice under different names** (`flathub` and `flathub-1`): delete the duplicate with `remote-delete`.
- **Air-gapped desktops**: mirror the remote, or move apps with `flatpak create-usb` / sideload repositories.
- **Security reviews**: apps with `--filesystem=host` permissions are barely sandboxed. Check `--show-permissions`.

---

## 10. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Desktop apps from EPEL or third-party RPM repos | Flatpak from Red Hat's remote or Flathub | Newer versions without touching system libraries |
| `remote-add` without `--if-not-exists` in scripts | `--if-not-exists` | Re-runnable, idempotent automation |
| `--no-gpg-verify` everywhere | Signed `.flatpakrepo` files with `GPGKey=` | Integrity of what you install |
| Manual installs on each desktop | Ansible `community.general.flatpak` and `flatpak_remote` modules | Repeatable fleet configuration |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Installing with `--user` when the task says "for all users" (or the reverse).
> 2. Adding a `--user` remote and then running `sudo flatpak install` from it (the system installation cannot see user remotes).
> 3. Using the app's display name ("Firefox") instead of its ID (`org.mozilla.firefox`).
> 4. Trusting `flatpak search` on a lab repo: use `remote-ls`.
> 5. Forgetting `--if-not-exists` and treating "already exists" as a failure.
> 6. Expecting `uninstall --unused` to remove a runtime you installed explicitly (it is pinned).

---

## 12. Hands-On Certification Checklist

- [ ] Install `flatpak` and show that `flatpak remotes` is empty on a fresh server
- [ ] Build the local repository from Section 7 (or use a given repo URL) and add it as remote `lab` with `--if-not-exists`; run the command twice
- [ ] Add a second remote from a `.flatpakrepo` file; show its details with `flatpak remotes -d`
- [ ] List what the remote offers with `flatpak remote-ls --app lab`, and show that `flatpak search` finds nothing there
- [ ] Install an app **system-wide**, verify with `flatpak list --app` and `flatpak info`, run it, reboot, and verify again
- [ ] Add a `--user` remote and install the same app for one user; show both installations in `flatpak list`
- [ ] Disable and re-enable a remote; delete one
- [ ] Uninstall the app from both installations, then remove unused runtimes; explain why the explicitly installed runtime stayed

---

## 13. Self-Check Questions

> [!question]- 1. Which two Flatpak objectives are on the RHEL 10 RHCSA?
> *Configure access to Flatpak repositories* and *install and remove Flatpak software packages*, both in the *Manage software* group with the RPM repository and package objectives.

> [!question]- 2. How do you add a remote so the command can be run twice without an error?
> `flatpak remote-add --if-not-exists NAME URL-or-file.flatpakrepo`. Without `--if-not-exists`, the second run fails with "Remote NAME already exists".

> [!question]- 3. What is the difference between a system and a user installation, and where does each live?
> System: `/var/lib/flatpak`, available to all users, needs root, default when run as root. User: `~/.local/share/flatpak`, only that user, no root, needs a `--user` remote.

> [!question]- 4. What is a runtime, and why does installing one app sometimes download much more than the app?
> A runtime is a shared bundle of libraries (for example `org.freedesktop.Platform`) that apps are built against. The first app needing a runtime pulls it in; later apps on the same runtime share it.

> [!question]- 5. `flatpak search` finds nothing in a lab repository. Why, and what do you use instead?
> Search uses AppStream metadata, which small repositories often do not publish. Use `flatpak remote-ls --app REMOTE`.

> [!question]- 6. How do you check which remote an installed app came from?
> `flatpak info APP-ID` (the `Origin:` line) or the origin column of `flatpak list --app`.

> [!question]- 7. Why did `flatpak uninstall --unused` keep a runtime nobody uses?
> Runtimes installed explicitly are pinned. Remove it by name or unpin it with `flatpak pin --remove`.

> [!question]- 8. What does a `.flatpakrepo` file without a `GPGKey=` line do to verification?
> The remote is added with GPG verification off (`no-gpg-verify`), the same as passing `--no-gpg-verify`.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Add remote | `flatpak remote-add --if-not-exists NAME URL\|FILE.flatpakrepo` (`--user`, `--no-gpg-verify`) |
| List / details | `flatpak remotes` · `flatpak remotes -d` · `--show-disabled` |
| Disable / enable / delete | `flatpak remote-modify --disable NAME` · `--enable` · `flatpak remote-delete NAME` |
| What a remote offers | `flatpak remote-ls --app NAME` · `flatpak remote-info NAME ID` |
| Install / remove | `flatpak install -y NAME ID` · `flatpak uninstall -y ID` · `--system` / `--user` |
| Verify | `flatpak list --app` · `flatpak info ID` · `flatpak run ID` |
| Maintain | `flatpak update -y` · `flatpak uninstall --unused` · `flatpak repair` |
| Paths | `/var/lib/flatpak` (system) · `~/.local/share/flatpak` (user) · `~/.var/app/ID` (app data) |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Package Repositories]], [[Install / Remove / Upgrade Packages]], [[Snap, Flatpak & AppImage]], [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]]
- **Related Notes:** [[Podman]] (Red Hat's Flatpaks come from the same container registry)
