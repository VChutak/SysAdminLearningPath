---
title: "Podman"
parent: "[[16 - Containerization]]"
status: sub-node
difficulty: medium
tags: [devops, linux, rhcsa, linux-plus, podman, rootless, quadlet, systemd, selinux, ubi, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Podman (Rootless Containers, SELinux `:Z`/`:z`, Pods & `systemd` Quadlets)

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node Scope & Certification Focus (Everyday RHEL Work; RHCSA on RHEL 9, EX188)
> Red Hat replaced Docker in RHEL 8+ with the **Podman / Buildah / Skopeo** toolchain, and Podman is how containers run on RHEL, Fedora and many Ubuntu hosts today: **rootless containers as a regular user**, **host directories mounted with SELinux `:Z` labels**, **registries configured in `/etc/containers/registries.conf`**, and **containers started at boot by systemd (Quadlets + `loginctl enable-linger`)**.
>
> **Exam status:** container management was an RHCSA objective group on **RHEL 9**. The **RHEL 10** RHCSA (current) no longer lists it. Containers are now tested in **Red Hat Certified Specialist in Containers (EX188)** and remain core for [[D05 - Containers in Depth]] and the DevOps track. If you are booking an RHCSA based on RHEL 9 at a testing partner, check which version you get.

> [!abstract] What you will be able to do after this note
> - Explain what a container is (and isn't) and why Podman is **daemonless** and **rootless**
> - Find, pull, inspect, run, stop, and clean up containers and images with `podman` and `skopeo`
> - Configure **registries** and understand short-name resolution
> - Publish ports and attach **persistent storage** with the right **SELinux** label (`:Z`/`:z`) and the right **UID mapping**
> - Build an image from a **Containerfile**
> - Make a container **start at boot** as a systemd service (Quadlet and `generate systemd`), including **lingering**
> - Group containers in a **pod**, and debug the usual failures (ports, permissions, SELinux, `systemctl --user`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **RHEL 9 only** (not on the RHEL 10 objectives). The RHEL 9 group was *Manage containers*: find/retrieve images from a registry, inspect, run/start/stop/list, **build from a Containerfile**, persistent storage, **run a container as a systemd service that starts at boot** |
> | **CompTIA Linux+ (XK0-006)** | **1.7** Virtualization; **2.6** Containers. Topics: Containers and virtualization concepts: images, registries, `podman`/`docker`, volumes, networking, orchestration basics |
> | **LPIC-1 (v5.0)** | **102.6** Linux as a virtualization guest. Topics: Container concepts (the objective asks for awareness of containers, not `podman` commands) |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |

> [!warning] Exam tip
> Read **who** must run the container (**root or a named user**), the **port**, the **host directory**, and whether it must **survive a reboot**. Typical exam order: log in as the user → `podman login`/pull → `podman run` with `-d --name -p -v …:Z` → create the systemd unit/Quadlet → `loginctl enable-linger` → **reboot and check**. A container that works until reboot earns nothing.

---

## 0. Set Up a Practice Area

```bash
# RHEL (container-tools is the supported module/meta-package):
sudo dnf install -y container-tools           # podman, buildah, skopeo (+ extras)
# Ubuntu (22.04+ has podman; 24.04 ships a Quadlet-capable version):
sudo apt install -y podman uidmap slirp4netns passt fuse-overlayfs

podman --version
podman info | head -30                          # rootless? cgroup v2? storage paths? registries?
getenforce                                      # RHEL: Enforcing
grep "$USER" /etc/subuid /etc/subgid            # rootless needs a range like: deploy:100000:65536
```
Practice **as a normal user** (not `sudo`) unless a step says otherwise. A test user: `sudo useradd -m deploy && sudo passwd deploy` (this also creates the `/etc/subuid` entries). Clean up at the end with `podman rm -af; podman rmi -af; podman pod rm -af`.

---

## 1. Containers in One Minute

> [!model] Mental model: no daemon: the container is a child of whoever started it
> Docker sends your request to a root daemon that owns every container. Podman has no daemon: `podman run` sets up the container itself, hands it to a small monitor (`conmon`) and the OCI runtime (`crun`), and exits. The container is an ordinary process owned by **you** or by a systemd unit. Rootless, your UID is mapped to root inside the container through `/etc/subuid`, so "root" in the container is just you on the host.

```flow
dir: right
title: podman run, with no daemon in between
podman run | your user
->
conmon | watches the container, keeps logs
->
crun | creates namespaces and cgroups
->
container process | owned by you on the host
```

A container is **an ordinary Linux process (or a few) isolated by kernel features**: **namespaces** (own view of processes, network, mounts, hostname, users), **cgroups** (resource limits), and security layers (**SELinux/AppArmor, seccomp, capabilities**). It is not a small VM: it shares the host kernel. An **image** is a read-only stack of layers (the template); a **container** is a running (or stopped) instance with a thin writable layer on top, which **disappears with the container**. Anything that must persist belongs in a **volume or bind mount**.

| Term | Meaning |
| :--- | :--- |
| **Image** | The packaged filesystem + metadata (e.g. `docker.io/library/nginx:alpine`) |
| **Container** | A running instance of an image |
| **Registry** | A server hosting images (`registry.access.redhat.com`, `quay.io`, `docker.io`, your own) |
| **Containerfile / Dockerfile** | The recipe for building an image |
| **OCI** | The open standard for images and runtimes; Podman and Docker images are compatible |
| **Pod** | A group of containers sharing a network namespace (the Kubernetes idea) |
| **UBI** | Red Hat **Universal Base Image**: free to use and redistribute, good base for your own images |

---

## 2. The Red Hat Container Toolchain (`Podman`, `Buildah`, `Skopeo`)

| Tool | Role | Docker Equivalent / Advantage |
| :--- | :--- | :--- |
| **`podman`** | Run, manage, network, and inspect containers & pods (`podman run`, `ps`, `exec`, `logs`, `pod`, `volume`, `network`) | CLI-compatible drop-in replacement for `docker` (`alias docker=podman`, or the `podman-docker` package), **daemonless & rootless-capable** |
| **`buildah`** | Build OCI container images from `Containerfile`/`Dockerfile` or directly from shell scripts without requiring a daemon or root privileges (`podman build` uses Buildah's library under the hood) | Replaces `docker build` / BuildKit; rootless builds use the kernel's native overlay on modern kernels, with `fuse-overlayfs` as the fallback |
| **`skopeo`** | Inspect remote image manifests/tags, copy images directly between registries (`quay.io` → internal registry), and delete tags **without pulling the image locally first** | No native Docker CLI equivalent (`skopeo inspect docker://...`, `skopeo copy ...`) |

**Daemonless** means there is no always-running `dockerd` as root: each `podman` command is a normal process, and each container is a child of a tiny monitor (`conmon`). Nothing is lost if "the daemon" restarts, and a rootless container cannot give its user more power than the user already has.

---

## 3. Core CLI Workout (the Commands to Know by Heart)

```bash
# Find, pull, inspect images
podman search nginx --limit 5                       # search registries (may need login for some)
podman pull docker.io/library/nginx:alpine          # always prefer FULLY QUALIFIED names
podman images                                       # local images     (podman image ls)
podman inspect nginx:alpine | less                  # JSON details (ports, env, cmd, user)
skopeo inspect docker://registry.access.redhat.com/ubi9/ubi    # look at a remote image WITHOUT pulling it

# Run
podman run -d --name web -p 8080:80 docker.io/library/nginx:alpine   # detached, named, publish host 8080 → container 80
podman run -it --rm registry.access.redhat.com/ubi9/ubi bash         # interactive throwaway container
podman run -d --name db -e MYSQL_ROOT_PASSWORD=secret -v dbdata:/var/lib/mysql:Z docker.io/library/mariadb:11
podman run --rm docker.io/library/alpine echo hello                  # run one command and clean up

# Look at it
podman ps                       # running        (podman ps -a: all, incl. stopped)
podman logs -f web              # output (stdout/stderr) of the container
podman top web                  # processes inside
podman stats --no-stream        # CPU/memory
podman port web                 # published ports
podman exec -it web sh          # shell inside a RUNNING container
curl -s http://localhost:8080 | head -3

# Lifecycle
podman stop web ; podman start web ; podman restart web
podman rm web                   # remove a stopped container   (rm -f: force)
podman rmi nginx:alpine         # remove an image
podman system prune -a          # remove all unused containers/images (asks first)
podman system df                # disk usage of containers/images
```
**Common `podman run` options:**

| Option | Meaning |
| :--- | :--- |
| `-d` / `-it` | Detached (background) / interactive terminal |
| `--name N` | Name the container |
| `--rm` | Delete the container when it exits |
| `-p HOST:CTR` | Publish a port (`-p 127.0.0.1:8080:80` binds only to localhost) |
| `-v SRC:DEST[:opts]` | Bind mount or named volume (`:Z`, `:z`, `:ro`, `:U`) |
| `-e VAR=val` / `--env-file F` | Environment variables |
| `--user UID` / `--userns=keep-id` | Run as a UID / map your UID into the container |
| `--restart=always\|on-failure` | Restart policy (see Section 8 for systemd) |
| `--memory 512m --cpus 1` | Resource limits |
| `--network NAME` / `--pod NAME` | Attach to a network / pod |
| `--entrypoint`, `--workdir`, `--hostname` | Override image settings |
| `--security-opt label=disable` | Turn SELinux separation off for this container (**last resort**; not for the exam) |

> [!note] Containers are disposable
> The container's own filesystem is thrown away on `podman rm`. Config goes into **environment variables or mounted files**, data into **volumes**, and the image stays immutable.

**Practice:**

- [ ] Search, pull, inspect (`podman inspect`, `skopeo inspect`), run, stop, and remove an image/container; clean up with `podman system prune`
- [ ] Create a named volume, run a database with it, remove and recreate the container, and confirm the data survived

---

## 4. Configuring Container Registries (`/etc/containers/registries.conf`)

On RHEL/Rocky/AlmaLinux, Podman does **not** assume unqualified image names (`podman pull nginx`) come from `docker.io` unless configured—it searches registries listed in **`/etc/containers/registries.conf`** (or per-user `~/.config/containers/registries.conf`, and drop-ins in `/etc/containers/registries.conf.d/`):

```toml
# /etc/containers/registries.conf
unqualified-search-registries = ["registry.access.redhat.com", "registry.redhat.io", "docker.io", "quay.io"]

# Example: Configure an internal insecure/HTTP lab registry (a classic lab and RHEL 9 exam scenario):
[[registry]]
location = "registry.lab.example.com:5000"
insecure = true
```
*(Verify the active search order with **`podman info --format '{{.Registries}}'`** or **`podman info | grep -A5 registries`**. `podman login registry.redhat.io` is a different thing: it **authenticates** to a registry that requires an account.)*

**Short names and the prompt.** With several search registries, a name like `nginx` can resolve to different images. Modern Podman uses `short-name-mode = "enforcing"` (the RHEL default): it **asks you to choose** interactively (and fails in scripts) unless an **alias** exists in `/etc/containers/registries.conf.d/000-shortnames.conf` (RHEL ships common ones). Always use fully qualified names in scripts, units and Containerfiles: `docker.io/library/nginx:alpine`, `registry.access.redhat.com/ubi9/ubi`.

**Login and credentials:**
```bash
podman login registry.redhat.io                 # prompts for user/password (Red Hat account / registry service account)
podman login --get-login registry.redhat.io     # who am I logged in as?
podman logout --all
```
Rootless credentials are stored in `${XDG_RUNTIME_DIR}/containers/auth.json`, a **tmpfs that is cleared at logout/reboot**. For unattended jobs use `podman login --authfile ~/.config/containers/auth.json` (and `REGISTRY_AUTH_FILE`/`--authfile` on pulls), protect the file (`chmod 600`), and prefer robot/service accounts or tokens.

**Verify images:** `skopeo inspect`, signature policy in `/etc/containers/policy.json`, `podman image trust`. Red Hat's registries serve signed images; with the default policy Podman checks them.

**Practice:**

- [ ] Configure `/etc/containers/registries.conf` and verify search registries with `podman info`

---

## 5. Rootless Podman Architecture (`/etc/subuid`, `/etc/subgid` & Storage Paths)

When a regular non-root user (`deploy`, `UID 1001`) runs `podman run ...`, Podman leverages **Linux User Namespaces** (`/etc/subuid` & `/etc/subgid`) so `root` (`UID 0`) inside the container maps safely to an unprivileged host UID (the user's own UID), and the container's other UIDs map to the user's **subordinate range** (for example `100000+`; the exact start is whatever `/etc/subuid` says for that user):

- **Rootless Image & Volume Storage:** Stored in **`~/.local/share/containers/storage/`** (whereas rootful `sudo podman` stores in `/var/lib/containers/storage/`—**rootful and rootless Podman maintain completely separate image/container stores!** An image you pulled as root is invisible to your user and vice versa.)
- **Rootless Networking (`pasta` / `slirp4netns`):** Because unprivileged users cannot create host bridge interfaces (`podman0`) or modify host `nftables`, rootless Podman uses **`pasta`** (the default in newer Podman 5.x releases and available from RHEL 9.3-era packages) or **`slirp4netns`** (older default) to provide user-space TCP/UDP networking. Check which one yours uses with `podman info | grep -i -E 'rootlessNetworkCmd|slirp|pasta'`.
- **Rootless Privileged Port Rule (`< 1024`):** Non-root users cannot bind host ports `< 1024` (e.g., `-p 80:8080` fails with `rootlessport cannot expose privileged port 80`)! Either bind an unprivileged host port (**`-p 8080:80`**), or lower the limit **persistently**: `echo 'net.ipv4.ip_unprivileged_port_start=80' | sudo tee /etc/sysctl.d/99-unpriv-ports.conf && sudo sysctl --system`. (Or put a reverse proxy/firewall redirect in front.)
- **No access to the host firewall:** published ports in rootless mode are forwarded by user-space helpers; `firewalld` still must allow inbound traffic to the published host port for **remote** clients: `sudo firewall-cmd --add-port=8080/tcp --permanent && sudo firewall-cmd --reload`.
- **Limits:** rootless containers can't use host devices freely, can't bind low ports by default, and need **cgroup delegation** for `--memory/--cpus` (works on cgroup v2 with systemd).

### Inspecting Rootless UID Mapping (`podman unshare`)
Inside a rootless container, if a directory on the host is owned by `deploy:deploy` (`UID 1001`), inside the container it appears owned by **`root` (`UID 0`)**. If a container process runs as internal `UID 1000` (like `nginx` or `postgres`), files written to a host bind mount will be owned on the host by **`UID 100999`** (`100000 + 1000 - 1`, assuming the subuid range starts at 100000)!
- Use **`podman unshare chown -R 1000:1000 ~/app-data`** on the host to set ownership matching the container's internal UID without needing `sudo`!
- See the mapping: `podman unshare cat /proc/self/uid_map`, and `grep deploy /etc/subuid`.
- Shortcuts: **`-v ~/data:/data:Z,U`** (the `:U` option chowns the mount to the container's user) and **`--userns=keep-id`** (your UID appears as the same UID inside, ideal for development containers).

**Practice:**

- [ ] Practice `podman unshare chown` on a host directory mapped to a non-root container UID
- [ ] Publish a port (`-p 8080:80`), test with `curl`, open it in `firewalld` for a remote test, and try `-p 80:80` rootless to see the error; then fix it with the sysctl

---

## 6. Persistent Storage & The Mandatory SELinux `:Z` / `:z` Volume Flag (The #1 Trap)

> [!danger] The #1 Podman-on-RHEL Failure: Forgetting `:Z` on Host Bind Mounts!
> On RHEL/Rocky/AlmaLinux where **SELinux is `Enforcing`**, mounting a host directory into a container (`-v /home/deploy/web:/usr/share/nginx/html`) **fails with `403 Forbidden` or `Permission denied` inside the container**—even if host file permissions are `0777`—because the host directory has SELinux type `user_home_t` instead of `container_file_t`!
> Always append **`:Z`** (private exclusive label for this container) or **`:z`** (shared label across multiple containers):
> ```bash
> # ':Z' automatically relabels ~/web-content to 'container_file_t' with unique MCS categories!
> podman run -d --name web-prod -p 8080:80 \
>   -v /home/deploy/web-content:/usr/share/nginx/html:Z \
>   docker.io/library/nginx:alpine
> ```
> *(Warning: **NEVER** apply `:Z` to critical system directories like `/`, `/etc`, `/home`, or `/usr`—relabeling `/home` to `container_file_t` breaks SSH logins! Always bind-mount a dedicated subdirectory like `/home/deploy/web-content:Z`.)*

**More things to know about volumes:**
- **`:Z` vs `:z`:** `:Z` gives the directory a label private to **this** container (MCS categories); a second container mounting it later can't read it. `:z` gives a shared label so several containers can use the same data.
- **Check the label:** `ls -Zd ~/web-content` (`container_file_t:s0:c123,c456` after `:Z`). To undo or fix: `restorecon -Rv ~/web-content` (back to the default type).
- **Persistent relabeling without `:Z`:** `sudo semanage fcontext -a -t container_file_t '/srv/web(/.*)?' && sudo restorecon -Rv /srv/web`, or a temporary `chcon -Rt container_file_t /srv/web`. Use this for shared server directories.
- **Diagnose SELinux denials:** `sudo ausearch -m avc -ts recent`, `sudo sealert -a /var/log/audit/audit.log` (package `setroubleshoot-server`), `journalctl -t setroubleshoot`. **Do not** disable SELinux to "fix" it; on the exam that loses points.
- **The host directory must exist.** Unlike Docker, `podman run -v /nonexistent:/data` errors out (`statfs … no such file or directory`) instead of creating it.
- **Named volumes** are managed by Podman and get the correct SELinux label automatically (no `:Z` needed): `podman volume create dbdata` · `podman volume ls` · `podman volume inspect dbdata` (stored under `~/.local/share/containers/storage/volumes/…` for rootless). Use them for databases; use bind mounts for config/content you edit from the host.
- **`:ro`** mounts read-only (`-v ~/conf:/etc/app:ro,Z`).
- **Ubuntu (AppArmor, no SELinux):** `:Z` is harmless but has no effect; permissions problems there come from UID mapping instead.

**Practice:**

- [ ] Run a **rootless** container as a standard non-root user with a host bind mount labeled **`:Z`**, and verify read/write access under `SELinux Enforcing` (`getenforce`)
- [ ] Reproduce the SELinux failure: bind mount a home directory **without** `:Z`, read the denial with `ausearch -m avc`, then fix it with `:Z`, and again with `semanage fcontext` + `restorecon`

---

## 7. Building Your Own Image (`Containerfile`)

```dockerfile
# ~/build/Containerfile
FROM registry.access.redhat.com/ubi9/ubi
RUN dnf install -y httpd && dnf clean all
COPY index.html /var/www/html/index.html
EXPOSE 80
CMD ["/usr/sbin/httpd", "-DFOREGROUND"]
```
```bash
mkdir -p ~/build && cd ~/build
echo '<h1>Hello from my image</h1>' > index.html
podman build -t localhost/myweb:1.0 .                      # -t = name:tag   ("." = build context containing the Containerfile)
podman images
podman run -d --name myweb -p 8080:80 localhost/myweb:1.0
curl -s http://localhost:8080
podman history localhost/myweb:1.0                         # layers
podman tag localhost/myweb:1.0 registry.lab.example.com:5000/myweb:1.0
podman push registry.lab.example.com:5000/myweb:1.0        # (needs login / registry config)
podman save -o myweb.tar localhost/myweb:1.0               # export to a file;  podman load -i myweb.tar
```
Key instructions: `FROM` (base), `RUN` (build-time commands, each makes a layer), `COPY`/`ADD` (files), `ENV`, `WORKDIR`, `USER`, `EXPOSE` (documentation only), `ENTRYPOINT`/`CMD` (the command to run). Services must run in the **foreground**: a container ends when its main process ends (no `systemd`, no `service start`). Prefer a **non-root `USER`**, one process per container, small base images, and pinned versions. Red Hat also publishes ready-made app images (`ubi9/httpd-24`, `ubi9/nginx-124`, `ubi9/python-312`, …) that already run as non-root on port 8080.

**Practice:**

- [ ] Build an image from a `Containerfile` based on UBI, run it, and tag/push it to a local registry (or `podman save`/`load` it)

---

## 8. Running Rootless Podman Containers as `systemd` Services at Boot

In production (and on the RHEL 9 RHCSA), **a container must survive a full server reboot running as a non-root user** (unless the task says to run it as root; in that case use system-level units). You must know both the modern **Podman Quadlet (`.container`)** approach (RHEL 9.2+ / Podman 4.4+ standard) and the classic **`podman generate systemd`** workflow. `--restart=always` alone is **not** enough: Podman doesn't start containers by itself at boot (without a systemd unit or `podman-restart.service`).

### Critical Prerequisite: Enable User Lingering (`loginctl enable-linger`)!
By default, `systemd --user` instances start only when a user logs in via SSH and **terminate immediately when the user logs out**. To allow a non-root user's container services to start automatically at boot without interactive login:
```bash
sudo loginctl enable-linger deploy
loginctl show-user deploy | grep Linger    # Must output: Linger=yes
```

> [!warning] `systemctl --user` needs a real login session
> `sudo su - deploy` or `su deploy` and then `systemctl --user …` often fails with **`Failed to connect to bus: No medium found`** (no `XDG_RUNTIME_DIR`). Log in properly (**`ssh deploy@localhost`**, or a console login), or use **`sudo machinectl shell deploy@`**, or `sudo systemctl --user -M deploy@ status web-prod.service`. This costs people minutes on the exam.

### Method A: Modern Podman Quadlets (`~/.config/containers/systemd/*.container` — RHEL 9.2+ Standard!)
Instead of ugly generated unit files, **Quadlets** let you write clean declarative `.container` INI files that the **Podman systemd generator** (`podman-system-generator` / `podman-user-generator`, which calls `/usr/libexec/podman/quadlet`) automatically compiles into native `systemd` services on `systemctl --user daemon-reload`:

```ini
# ~/.config/containers/systemd/web-prod.container
[Unit]
Description=Production Rootless Nginx Container

[Container]
Image=docker.io/library/nginx:alpine
ContainerName=web-prod
PublishPort=8080:80
Volume=/home/deploy/web-content:/usr/share/nginx/html:Z
Environment=NGINX_ENTRYPOINT_QUIET_LOGS=1
AutoUpdate=registry

[Service]
Restart=always
TimeoutStartSec=90

[Install]
WantedBy=default.target
```
(Tip: don't copy `After=network-online.target` into a **user** unit. A user manager has no real `network-online.target` to wait for, so it has no useful effect; the first start can fail if the network isn't ready, which is why `Restart=always` and a longer `TimeoutStartSec` (image pull on first start) matter. In **system-level** Quadlets, `After=network-online.target` + `Wants=network-online.target` is appropriate.)

Activate and verify the Quadlet service as the regular user (`deploy`, **without `sudo`!**):
```bash
mkdir -p ~/.config/containers/systemd           # create the directory first and put the file in it
systemctl --user daemon-reload
systemctl --user start web-prod.service
systemctl --user status web-prod.service
# (Note: Quadlet-generated units are already enabled via [Install] WantedBy=default.target on daemon-reload!
#  `systemctl --user enable web-prod.service` is NOT needed and refuses with "generated unit".)
journalctl --user -u web-prod.service -n 30     # logs of the unit (container output goes here too)
podman ps                                        # the container is visible to the user's Podman
```
**Where Quadlet files can live:**

| Location | Runs as |
| :--- | :--- |
| `~/.config/containers/systemd/` | **That user's** rootless services (`systemctl --user`) |
| `/etc/containers/systemd/` | **Rootful** system services (`systemctl`, as root) |
| `/etc/containers/systemd/users/` and `…/users/<UID>/` | User services for **all users** / one UID |
| `/usr/share/containers/systemd/` | Distribution/package-provided units |

The unit name comes from the **file name**: `web-prod.container` → `web-prod.service`. Other Quadlet types: `.volume`, `.network`, `.pod`, `.kube` (run a Kubernetes YAML), `.build`, `.image`. They reference each other (`Volume=dbdata.volume:/var/lib/mysql`, `Network=lab.network`, `Pod=orders.pod`).

**Troubleshooting a Quadlet that doesn't appear:**
```bash
/usr/libexec/podman/quadlet -dryrun -user       # prints the generated unit or the syntax error (use -dryrun without -user for system units)
systemctl --user daemon-reload                  # re-run the generator after EVERY edit
systemctl --user list-unit-files | grep web
journalctl --user -b | grep -i quadlet
```
Typical causes: file in the wrong directory, wrong extension, a typo in a key (`PublishPort=` vs `Port=`), a missing `[Container]` `Image=`, forgetting `daemon-reload`, or **missing linger**.

**Automatic image updates:** `AutoUpdate=registry` (needs a **fully qualified** image) plus the timer: `systemctl --user enable --now podman-auto-update.timer`; check with `podman auto-update --dry-run`.

### Method B: Legacy `podman generate systemd` (Still Valid on RHEL 8 / Early RHEL 9)
```bash
# 1. Start your rootless container manually first:
podman run -d --name web-prod -p 8080:80 -v /home/deploy/web-content:/usr/share/nginx/html:Z nginx:alpine

# 2. Generate systemd user unit file & remove manual container so systemd owns its lifecycle:
mkdir -p ~/.config/systemd/user
podman generate systemd --new --files --name web-prod
mv container-web-prod.service ~/.config/systemd/user/
podman rm -f web-prod

# 3. Enable & start via user systemd + enable lingering:
systemctl --user daemon-reload
systemctl --user enable --now container-web-prod.service
sudo loginctl enable-linger "$USER"
```
`podman generate systemd` still works but is **deprecated in favour of Quadlet** (new work should use Quadlet). `--new` makes the unit create/remove the container itself on each start/stop, so settings live in the unit file. Without `--new` the unit just starts and stops a container that already exists.

### Rootful containers as system services (when the task says "as root")
```bash
sudo podman run -d --name web-root -p 80:80 docker.io/library/nginx:alpine
sudo podman generate systemd --new --files --name web-root
sudo mv container-web-root.service /etc/systemd/system/ && sudo restorecon -v /etc/systemd/system/container-web-root.service
sudo systemctl daemon-reload && sudo systemctl enable --now container-web-root.service
# or: a .container file in /etc/containers/systemd/ + sudo systemctl daemon-reload
```
No lingering is needed for system services.

---

> [!lab] Lab `podman-quadlet`: Run a container as a systemd service with Quadlet
> Write `/etc/containers/systemd/notes.container` so systemd runs a container from `localhost/lab-base` that serves `/srv/notes` on port 8091 (`httpd -f -p 8080 -h /www`). It must start at boot and come back by itself if it dies. Here the lab runs it rootful; the RHCSA asks for the same file, rootless, in `~/.config/containers/systemd/`.
>
> ```bash
> lab setup podman-quadlet
> lab shell
> lab check podman-quadlet
> ```
>
> - [ ] Lab `podman-quadlet` passed

**Practice:**

- [ ] Enable user lingering (`sudo loginctl enable-linger $USER`), configure a rootless container via **Podman Quadlet (`~/.config/containers/systemd/app.container`)** (and practice `podman generate systemd --new --files`), reboot the VM, and confirm the container starts automatically without logging in!
- [ ] Make a **rootful** container start at boot as a system service as well, and compare with the rootless setup
- [ ] Break a Quadlet on purpose (typo), find the error with `/usr/libexec/podman/quadlet -dryrun -user` and the journal, and fix it
- [ ] Use `ssh user@localhost` (or `machinectl shell`) to run `systemctl --user` commands; reproduce and explain the "No medium found" error
- [ ] Enable `podman-auto-update.timer` for a container with `AutoUpdate=registry` and run `podman auto-update --dry-run`

## 9. Multi-Container Podman Pods (`podman pod`) & Essential CLI Reference

A **Podman Pod** groups multiple containers into a shared `net`, `ipc`, and `uts` namespace (managed by an ultra-lightweight infra "pause" container that uses `catatonit` as its init)—allowing an `app` container and a `redis`/`sidecar` container to talk over **`localhost`** while publishing only one port to the host:

```bash
# 1. Create a pod publishing host port 8080 -> container port 80:
podman pod create --name orders-pod -p 8080:80

# 2. Launch two containers inside the same pod (they share localhost!):
podman run -d --pod orders-pod --name orders-redis docker.io/library/redis:7-alpine
podman run -d --pod orders-pod --name orders-web docker.io/library/nginx:alpine

# 3. Inspect pods & containers:
podman pod ps
podman ps -a
podman logs -f orders-web
podman exec -it orders-web /bin/sh
```
**Notes:** ports are published **on the pod** (at creation), not on the containers inside it; two containers in one pod can't listen on the same port; `podman pod stop|start|rm orders-pod` acts on all of them. Export a pod to Kubernetes YAML with **`podman generate kube orders-pod > orders.yaml`**, and run YAML again with **`podman kube play orders.yaml`** (`podman kube down`). That is the bridge to [[Kubernetes Basics|Kubernetes]]. For multi-container apps with separate networks, use **`podman network create`** and give containers names that resolve via the network's DNS (`--network lab`), or **`podman-compose`**/`docker-compose` with the Podman socket (`systemctl --user enable --now podman.socket`).

**Practice:**

- [ ] Create a pod with two containers talking over `localhost`; export it with `podman generate kube`; run it again with `podman kube play`

---

## 10. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Install | `sudo dnf install container-tools` (podman, buildah, skopeo) | `sudo apt install podman` (+ `uidmap slirp4netns passt fuse-overlayfs`) |
| Version | RHEL 9: Podman 4.x (Quadlet from 9.2); RHEL 10: Podman 5.x | 22.04: Podman 3.4 (**no Quadlet**); 24.04: Podman 4.9 (Quadlet works) |
| Default registries | `registry.access.redhat.com`, `registry.redhat.io`, `docker.io` (short-name aliases shipped) | `docker.io` and others; config may need creating in `/etc/containers/` |
| Security layer | **SELinux** (`:Z`/`:z`, `container_t`/`container_file_t`) | **AppArmor** (profile `containers-default`); `:Z` has no effect |
| Base images | **UBI** (`registry.access.redhat.com/ubi9/*`) | Ubuntu/Debian official images (`docker.io/library/ubuntu`) |
| Rootless prerequisites | `/etc/subuid`/`subgid` (created by `useradd`), `slirp4netns`/`passt` (included) | Same, but install `uidmap` (provides `newuidmap`) |
| Quadlet / user units | `~/.config/containers/systemd/`, needs `loginctl enable-linger` | Same (with a Quadlet-capable Podman) |
| Docker | Not shipped; use Podman (`podman-docker` provides a `docker` command) | Docker Engine available from Docker's repos or `docker.io`; both can coexist |
| Firewall | `firewalld` | `ufw` / nftables |
| Compose | `podman compose` / `podman-compose` (EPEL) | `podman-compose` (apt) / `docker compose` |
| Kubernetes-flavoured | OpenShift/OKD (RHEL-based), `podman kube play` | k3s/microk8s/kubeadm; `podman kube play` |

---

## 11. What You Will Stumble Upon at Work (Real-World Traps)

1. **`403`/`Permission denied` on a bind mount:** SELinux label missing (`:Z`), or the host directory's UID doesn't match the container user (use `podman unshare chown` or `:U`). Check **both**; `ls -Zd` and `ls -ln`.
2. **"Works as root, not as my user" (and the reverse):** separate image stores, separate networks, separate container names, separate systemd managers. `podman ps` as the other user shows nothing. Always know which user you are (`id`, `podman info | grep rootless`).
3. **Port already in use / privileged port:** `ss -tlnp | grep :8080`; rootless `<1024` ports.
4. **Container exits immediately:** its main process ended (a shell with no TTY, a service that daemonizes). Look at `podman logs NAME` and `podman ps -a`; run with `-it` for debugging; keep the process in the foreground.
5. **Container can't resolve names or reach the internet:** rootless network helper issues, corporate proxy (`--env http_proxy=…`), DNS in `/etc/resolv.conf`, VPN. Test `podman run --rm alpine ping -c1 1.1.1.1`/`nslookup`.
6. **After reboot nothing is running:** no systemd unit/Quadlet, or **lingering not enabled**, or the unit isn't enabled/Quadlet in the wrong directory. Check `loginctl show-user $USER | grep Linger`, `systemctl --user status`, `journalctl --user -b`.
7. **`systemctl --user` "No medium found" / "Failed to connect to bus"** after `su`/`sudo -u`: see Section 8.
8. **Short-name prompt in automation:** `Error: short-name resolution enforced but cannot prompt without a TTY`. Use fully qualified names.
9. **`:Z` on shared data** breaks the other containers/host services that use the same directory; use `:z` or a persistent `semanage fcontext` rule.
10. **Disk fills up** from images, stopped containers and volumes: `podman system df`, `podman system prune -a --volumes`; in rootless mode the data lives in the user's home (`du -sh ~/.local/share/containers`).
11. **Docker-only assumptions:** Docker socket mounts (`/var/run/docker.sock`), `docker compose` features, `--link`, BuildKit syntax. Podman has a compatible API socket (`podman.socket`) and mostly compatible Compose support, but test it.
12. **Time zone/limits/cgroups in rootless:** `--memory`/`--cpus` need cgroup v2 delegation (`systemctl show user@$(id -u) -p Delegate`); without it the flags are ignored with a warning.
13. **Image trust and supply chain:** don't run random images as root; pin tags/digests, scan (`trivy`, `grype`, Clair), use UBI/minimal bases, and rebuild regularly for CVE fixes.
14. **Secrets in `-e` variables** are visible in `podman inspect` and process lists. Use `podman secret create` + `--secret`, or mounted files with strict permissions.
15. **Orchestrators:** single-host Podman is for services on one machine; for scheduling, scaling and self-healing across hosts, you will meet [[Kubernetes Basics|Kubernetes]] (or OpenShift). Containers in production are rarely managed by hand.

---

## 12. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `docker` + `dockerd` as root | **Podman rootless** (daemonless) | Smaller attack surface; integrates with systemd |
| `podman generate systemd` units | **Quadlet** `.container` files | Declarative, maintained, auto-regenerated |
| `--restart=always` as the "start at boot" mechanism | systemd unit/Quadlet (+ linger for rootless) | Boot ordering, logging, dependencies |
| `docker-compose.yml` | `podman compose`, Quadlet files, or Kubernetes YAML (`podman kube play`) | Native integration; path to Kubernetes |
| `slirp4netns` | `pasta` (newer Podman) | Faster, better IPv6 support |
| Disabling SELinux (`setenforce 0`) to make mounts work | `:Z`/`:z`, `semanage fcontext` + `restorecon` | Keeps the protection |
| Running as root inside the container | `USER` non-root, `--userns=keep-id`, read-only root fs (`--read-only`), `--cap-drop=all` | Defense in depth |
| `latest` tags | Pinned versions/digests (`@sha256:…`), automatic updates by policy | Reproducible deployments |
| Building with a full OS image | Minimal/UBI-micro/distroless bases, multi-stage builds | Smaller, safer images |
| `docker save`/scp images around | Registry (Quay, Harbor, Artifactory), `skopeo copy` | Versioned, scanned, access-controlled |
| Hand-written `systemctl` + `podman run` in cron | Quadlets, systemd timers | One consistent mechanism |
| Running pet containers on one VM | Kubernetes/OpenShift or managed container services | Scale, HA, rolling updates |

---

## 13. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `:Z`** on a bind mount under SELinux Enforcing.
> 2. **Applying `:Z` to `/home`, `/etc`, or other system directories.**
> 3. **Using `sudo podman` for something that must be rootless** (or the reverse); the stores are separate.
> 4. **Publishing a port below 1024 rootless.**
> 5. **Not enabling lingering**, so the container disappears at logout or never starts at boot.
> 6. **Editing a Quadlet and not running `systemctl --user daemon-reload`.**
> 7. **Trying `systemctl --user enable` on a Quadlet unit.**
> 8. **Running `systemctl --user` after `su`/`sudo -u` without a session.**
> 9. **Using unqualified image names** in scripts.
> 10. **Storing data inside the container** and losing it on `podman rm`.
> 11. **Containers whose main process daemonizes** and exit immediately.
> 12. **Not testing with a reboot.**
> 13. **`podman rm -af` / `system prune -a --volumes`** on a machine with data you care about.
> 14. **Disabling SELinux** instead of fixing labels.

---

## 14. Self-Check Questions

> [!question]- 1. What are the roles of Podman, Buildah and Skopeo?
> Podman runs and manages containers/pods; Buildah builds images; Skopeo inspects and copies images between registries without pulling them.

> [!question]- 2. What does "daemonless" and "rootless" mean?
> No central root daemon is needed; containers run as the invoking unprivileged user (using user namespaces) and cannot exceed that user's privileges.

> [!question]- 3. Where does rootless Podman store images, and why can't `deploy` see images pulled with `sudo podman`?
> `~/.local/share/containers/storage/`; rootful uses `/var/lib/containers/storage/`: they are separate stores.

> [!question]- 4. Why does a bind mount fail with `Permission denied` under SELinux Enforcing, and how do you fix it?
> The host directory lacks the `container_file_t` label. Add `:Z` (private) or `:z` (shared), or label it with `semanage fcontext` + `restorecon`.

> [!question]- 5. Which directories must you never relabel with `:Z`?
> System directories such as `/`, `/etc`, `/usr`, `/home`.

> [!question]- 6. How does a non-root user publish a service on host port 80?
> Use an unprivileged port (`-p 8080:80`) or lower `net.ipv4.ip_unprivileged_port_start` persistently via `/etc/sysctl.d/`.

> [!question]- 7. What command makes a user's services start at boot without a login?
> `sudo loginctl enable-linger USER` (check with `loginctl show-user USER | grep Linger`).

> [!question]- 8. Where do rootless and rootful Quadlet files go, and which command applies changes?
> `~/.config/containers/systemd/` (rootless, `systemctl --user daemon-reload`) and `/etc/containers/systemd/` (rootful, `systemctl daemon-reload`).

> [!question]- 9. Why can't you `systemctl --user enable` a Quadlet service?
> It's a generated unit; its `[Install]` section is processed by the generator when you run `daemon-reload`.

> [!question]- 10. What does `podman unshare chown -R 1000:1000 dir` do?
> Changes ownership inside the user namespace so the host files map to container UID 1000 (a subordinate host UID).

> [!question]- 11. What is the difference between `podman generate systemd` and Quadlet?
> Generate creates a static unit from an existing container (deprecated); Quadlet generates units from declarative `.container` files and is the current method.

> [!question]- 12. How do containers in one pod communicate, and where are ports published?
> Over `localhost` (shared network namespace); ports are published on the pod when it is created.

> [!question]- 13. What does `podman info --format '{{.Registries}}'` show?
> The registries configuration (search list) Podman is using.

> [!question]- 14. Why use fully qualified image names in scripts?
> Short names can prompt interactively or resolve to unexpected registries and fail without a TTY.

---

## 15. Advanced (Read After You're Comfortable With Sections 1–15)

> [!info] This section is optional for now
> Hardening, resource control, secrets, health checks, networks, and moving toward Kubernetes.

### A1. Harden a container
```bash
podman run -d --name api \
  --read-only --tmpfs /tmp \
  --cap-drop=all --cap-add=NET_BIND_SERVICE \
  --security-opt no-new-privileges \
  --user 1001 --memory 512m --pids-limit 200 \
  -p 8080:8080 registry.example.com/api:1.4
```
Combine with SELinux (default confinement `container_t`), seccomp (default profile), non-root `USER`, minimal images, and image scanning.

### A2. Health checks and restart behaviour
```bash
podman run -d --name web --health-cmd 'curl -fs http://localhost || exit 1' --health-interval 30s --health-retries 3 docker.io/library/nginx:alpine
podman healthcheck run web ; podman inspect --format '{{.State.Health.Status}}' web
```
In Quadlet: `HealthCmd=`, `HealthInterval=`, `Notify=healthy`, and `Restart=on-failure` in `[Service]`. `Notify=conmon`/`sdnotify` lets systemd know when the container is really ready.

### A3. Networks and name resolution
```bash
podman network create lab
podman run -d --network lab --name db docker.io/library/postgres:16
podman run -d --network lab --name app -e DB_HOST=db myapp   # "db" resolves via the network's DNS
podman network inspect lab
```
Rootless networks are user-space; rootful Podman uses netavark with real bridges (`podman1`, firewall integration). Pods share one namespace, networks connect separate containers.

### A4. Secrets
```bash
printf 'S3cret!' | podman secret create db_pass -
podman run -d --secret db_pass,type=env,target=POSTGRES_PASSWORD docker.io/library/postgres:16
```
Quadlet: `Secret=db_pass,type=env,target=POSTGRES_PASSWORD`. Prefer mounted secrets/files over plain `-e`.

### A5. Resource limits via systemd (rootless needs delegation)
```bash
sudo mkdir -p /etc/systemd/system/user@.service.d
printf '[Service]\nDelegate=cpu cpuset io memory pids\n' | sudo tee /etc/systemd/system/user@.service.d/delegate.conf
sudo systemctl daemon-reload      # then log the user out/in
```
After that, `--memory`, `--cpus` and `PidsLimit=` take effect for rootless containers (cgroup v2).

### A6. Images: signing, mirroring and size
`skopeo copy docker://quay.io/org/img:1 docker://registry.lab.example.com:5000/org/img:1` mirrors an image; `cosign`/`podman image sign` sign it; `podman build --layers` caches layers; multi-stage builds (`FROM … AS build` … `COPY --from=build`) keep compilers out of the final image; `dive`/`podman history` show where size comes from.

### A7. Other Podman tooling
`podman machine` (macOS/Windows VM for Podman), **Podman Desktop**, `buildah` scripts without a Containerfile, `toolbox`/`distrobox` (dev containers using Podman), `bootc` (image-based OS built from container images), and **Cockpit** (`cockpit-podman` web UI on RHEL).

### A8. From Podman to Kubernetes
`podman generate kube` / `podman kube play` use Kubernetes-style YAML, so you can test Pods locally and hand the same manifests to a cluster ([[Kubernetes Basics|Kubernetes]]). The mental model carries over: images, registries, pods, volumes, environment, probes, resource limits, and **declarative desired state** managed by something that restarts failures for you.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Install | `dnf install container-tools` · `apt install podman` |
| Registries / search order | `/etc/containers/registries.conf` · `podman info --format '{{.Registries}}'` |
| Login | `podman login registry.redhat.io` |
| Pull / list / inspect | `podman pull IMG` · `podman images` · `podman inspect IMG` · `skopeo inspect docker://IMG` |
| Run | `podman run -d --name N -p 8080:80 -v /dir:/path:Z IMG` |
| Interactive, disposable | `podman run -it --rm IMG bash` |
| List / logs / shell | `podman ps -a` · `podman logs -f N` · `podman exec -it N sh` |
| Stop / remove | `podman stop N` · `podman rm N` · `podman rmi IMG` |
| Clean | `podman system prune -a` · `podman system df` |
| UID mapping | `podman unshare chown -R 1000:1000 DIR` · `:U` · `--userns=keep-id` |
| SELinux label | `:Z` private · `:z` shared · `ls -Zd DIR` · `restorecon -Rv` |
| Volumes | `podman volume create V` · `-v V:/path:Z` |
| Build | `podman build -t localhost/app:1 .` |
| Pods | `podman pod create --name P -p 8080:80` · `podman run --pod P …` |
| Lingering | `sudo loginctl enable-linger USER` |
| Quadlet (rootless) | `~/.config/containers/systemd/x.container` → `systemctl --user daemon-reload` → `systemctl --user start x.service` |
| Quadlet debug | `/usr/libexec/podman/quadlet -dryrun -user` · `journalctl --user -u x.service` |
| Legacy unit | `podman generate systemd --new --files --name N` |
| Export to Kubernetes | `podman generate kube POD > app.yaml` · `podman kube play app.yaml` |
| Auto-update | `AutoUpdate=registry` + `systemctl --user enable --now podman-auto-update.timer` |
| Real login session for `--user` | `ssh user@localhost` · `sudo machinectl shell user@` |

---

## Connections
- **Parent:** [[16 - Containerization]]
- **Sibling Sub-Node:** [[Containers]]
- **Related Spine Notes:** [[09 - Service Management (systemd)]], [[Creating New Services]], [[Containers|Docker]], [[Kubernetes Basics|Kubernetes]]
