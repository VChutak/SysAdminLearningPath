---
title: "Minimal, Non-Root & Rootless Containers"
parent: "[[D05 - Containers in Depth]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Distroless images"
  - "Rootless Podman"
  - "Container hardening"
  - "Linux capabilities in containers"
tags: [devops, containers, security, distroless, rootless, capabilities, podman]
category: DevOps Roadmap
verified: 2026-12-15
---

# Minimal, Non-Root & Rootless Containers

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A container is an ordinary Linux process with restrictions ([[Containers]]). How much damage a compromised container can do depends on three things: what is in the image (tools an attacker can use, vulnerable packages), which user the process runs as, and which privileges the kernel still grants it. This note shrinks all three: minimal base images, a non-root user, dropped capabilities, a read-only filesystem, and rootless engines where even "root" in the container is a normal user on the host.

> [!abstract] What you will be able to do after this note
> - Choose between full, slim, Alpine, distroless and scratch base images
> - Run containers as a non-root user and handle file ownership on volumes
> - Drop Linux capabilities, block privilege escalation, and use a read-only root filesystem
> - Explain why root in a normal container is root on the host, and how rootless Podman changes that
> - Recognise the flags that undo all isolation (`--privileged`, the Docker socket, host namespaces)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers; security hardening of services |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |
> | **RHCSA (EX200)** | RHEL 9 objectives only: rootless containers as a regular user, run as a systemd service |
> | **CKS** | Minimise base image footprint; security contexts; least privilege |

---

## 0. Set Up a Practice Area

Docker Engine and Podman on one machine, plus a normal user for rootless tests:

```bash
sudo apt install podman uidmap slirp4netns     # Debian/Ubuntu; Podman is preinstalled on RHEL and Fedora
sudo useradd -m labuser                        # gets a range in /etc/subuid and /etc/subgid
grep labuser /etc/subuid                       # labuser:231072:65536
```

Images from [[Dockerfiles, Layers & BuildKit]]: `lab/good` (Python, `USER 10001`) and `lab/hello` (Go on distroless).

---

## 1. Base Images: Less Is Less to Patch

> [!model] Mental model: less inside, less allowed, less to lose
> Every package in an image is something to patch and something an attacker can use, so start from the smallest base that works. Then take away privilege in layers: run as a non-root user, drop capabilities, block privilege escalation, and make the root filesystem read-only. In a normal container root is still root on the host kernel; rootless containers map it to an unprivileged user, so even an escape lands with no power.

| Base | Size (approx.) | Has shell and package manager | Notes |
| :--- | :--- | :--- | :--- |
| `debian:12`, `ubuntu:24.04`, `python:3.13` | 120 MB to 1 GB | Yes | Easy to debug; most CVEs to patch |
| `python:3.13-slim`, `debian:12-slim` | 75 to 180 MB | Yes | Good default for interpreted languages |
| `alpine:3.22` | 8 MB | Yes (`apk`) | musl libc: some Python wheels and glibc programs behave differently or need compiling |
| `gcr.io/distroless/static-debian12` | 2 to 6 MB | No | For static binaries (Go, Rust); has CA certificates, `/etc/passwd`, tzdata |
| `gcr.io/distroless/python3-debian12`, `.../java`, `.../nodejs` | 50 to 200 MB | No | Language runtime only |
| Red Hat UBI micro, Chainguard / Wolfi images | small | Usually no | Minimal images with commercial or community security support |
| `scratch` | 0 | No | Nothing at all; you add every file yourself |

The lab's Go service went from 448 MB to 14.2 MB on `distroless/static:nonroot`. Fewer packages means fewer CVEs in scanner reports ([[SBOMs, Scanning & Signing Images]]) and nothing for an attacker to use: there is no `sh`, `curl` or `apt` inside.

How to debug a container without a shell:

```bash
docker debug <container>                          # Docker Desktop only
kubectl debug -it pod/x --image=busybox --target=app   # Kubernetes: an ephemeral container sharing the process namespace
nsenter -t "$(docker inspect -f '{{.State.Pid}}' c)" -n ss -tlnp   # host tools inside the container's network namespace
```

Distroless images also publish `:debug` tags that add a BusyBox shell, for use in development only.

**Practice:**

- [ ] Count the packages in `python:3.13`, `python:3.13-slim` and distroless (`docker run --rm image dpkg -l | wc -l` where a shell exists)

---

## 2. Run as a Non-Root User

```bash
docker run -d --name r1 python:3.13-slim sleep 300
docker run -d --name u1 lab/good
ps -o user,pid,args -C sleep,python
# root      6436 sleep 300          <- root in the container is root on the host
# 10001     6494 python app.py
```

Without user namespaces (the Docker default), UID 0 in the container **is** UID 0 on the host, with fewer capabilities. If an attacker escapes through a kernel or runtime bug, they are root on the host. A non-root user in the image removes that.

In the Dockerfile:

```dockerfile
RUN useradd --system --uid 10001 --no-create-home app     # Debian-based; Alpine: adduser -S -u 10001 app
USER 10001
```

Use a **numeric** UID: Kubernetes' `runAsNonRoot` can only verify numbers. Distroless images provide `nonroot` (65532).

Things that break when moving to non-root, and the fixes:

| Problem | Fix |
| :--- | :--- |
| Cannot bind port 80 or 443 | Listen on 8080 and map it (`-p 80:8080`), or add only `NET_BIND_SERVICE` |
| Cannot write to `/app` or a volume | `COPY --chown=10001:10001`, create writable directories in the image, or `chown` the volume once |
| Files on a bind mount owned by a strange UID | The host sees the numeric UID; agree on it, or use rootless mode (section 4) |
| Application tries to `apt install` at start-up | Install everything at build time |

**Practice:**

- [ ] Run one container as root and one as a non-root user; find both with `ps` on the host
- [ ] Create a file from a rootless container in a bind mount and check its owner on the host
- [ ] Write a Quadlet `.container` file for the image and start it as a user service

---

## 3. Capabilities, Seccomp and Read-Only Filesystems

Root's power is split into **capabilities** ([[Super User]]). Docker gives containers 14 of them by default:

```bash
docker exec r1 grep CapEff /proc/1/status     # CapEff: 00000000a80425fb
capsh --decode=00000000a80425fb
# cap_chown,cap_dac_override,cap_fowner,cap_fsetid,cap_kill,cap_setgid,cap_setuid,cap_setpcap,
# cap_net_bind_service,cap_net_raw,cap_sys_chroot,cap_mknod,cap_audit_write,cap_setfcap
docker exec u1 grep CapEff /proc/1/status     # CapEff: 0000000000000000   (non-root: none effective)
```

Most services need none of them:

```bash
docker run --rm python:3.13-slim chown nobody /etc/passwd && echo ok      # ok
docker run --rm --cap-drop ALL python:3.13-slim chown nobody /etc/passwd
# chown: changing ownership of '/etc/passwd': Operation not permitted
```

| Flag | Effect |
| :--- | :--- |
| `--cap-drop ALL --cap-add NET_BIND_SERVICE` | Start from nothing, add back only what is needed |
| `--security-opt no-new-privileges` | setuid programs (`sudo`, `su`, `ping` on some systems) cannot raise privileges |
| `--read-only --tmpfs /tmp` | Root filesystem is read-only; an attacker cannot drop tools or change binaries. Give writable `tmpfs` or volumes only where needed |
| Default seccomp profile | Blocks about 40 risky system calls (`mount`, `kexec_load`, `bpf`, ...); never run with `seccomp=unconfined` in production |
| AppArmor / SELinux | Docker applies `docker-default` AppArmor on Ubuntu; Podman on RHEL labels containers with SELinux (`container_t`), so a bind mount needs `:Z` or `:z` |
| `--pids-limit`, `--memory`, `--cpus` | Limits through [[cgroups]], so one container cannot starve the host (fork bombs included) |

```bash
docker run --rm --read-only python:3.13-slim touch /tmp/x
# touch: cannot touch '/tmp/x': Read-only file system
docker run --rm --read-only --tmpfs /tmp python:3.13-slim sh -c 'touch /tmp/x && echo ok'    # ok
```

The same settings in Kubernetes live in the `securityContext` (`runAsNonRoot`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`), and the "restricted" Pod Security Standard requires most of them ([[D09 - Kubernetes]]).

### What undoes all of this

| Setting | Why it is dangerous |
| :--- | :--- |
| `--privileged` | All capabilities, all devices, no seccomp or AppArmor: effectively root on the host |
| `-v /var/run/docker.sock:/var/run/docker.sock` | Whoever controls the container can start a privileged container: host root |
| `--pid=host`, `--network=host`, `--ipc=host` | Shares the host's namespaces |
| `-v /:/host` | The host filesystem, writable |
| `--cap-add SYS_ADMIN` | Close to privileged; many escapes need it |

Membership in the `docker` group is equivalent to root on the machine for the same reason as the socket mount. Grant it like you would grant `sudo`.

**Practice:**

- [ ] Decode the default capability set with `capsh`
- [ ] Run a container with `--cap-drop ALL` and find what breaks
- [ ] Run your Python image with `--read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges` and confirm it still serves

---

## 4. Rootless Containers

Rootless mode runs the whole engine as a normal user, inside a **user namespace**. UID 0 in the container maps to the user's own UID; other UIDs map into the range from `/etc/subuid`.

```bash
sudo -iu labuser
podman unshare cat /proc/self/uid_map
#          0      30035          1      <- container root = labuser (UID 30035)
#          1     231072      65536      <- container UIDs 1..65536 = subordinate range
podman run -d --name sl --network none alpine:3.22 sleep 200
podman top sl user huser pid args
# USER   HUSER   PID   COMMAND
# root   30035   1     sleep 200
ps -o user,pid,args -C sleep | grep 'sleep 200'
# labuser   7552 sleep 200
podman run --rm --network none -v "$HOME":/h alpine:3.22 touch /h/fromctr
ls -ln ~/fromctr        # -rw-r--r-- 1 30035 30035 ... fromctr   (owned by labuser on the host)
```

An escape from this container lands as `labuser`, not root. Costs and limits:

- **Networking** uses a user-space network stack (`pasta` in Podman 5, `slirp4netns` in older releases), somewhat slower than a bridge, and binding ports below 1024 needs `net.ipv4.ip_unprivileged_port_start` lowered. (In the lab sandbox, `slirp4netns` could not open `/dev/net/tun`, hence `--network none`.)
- **Bind-mounted files** created by container UIDs other than 0 appear on the host as high subordinate UIDs (231072+). `podman unshare chown` fixes ownership from inside the namespace; `--userns=keep-id` maps your UID to the same UID inside.
- **Storage** lives in `~/.local/share/containers`, per user.
- Containers do not keep running after logout unless lingering is enabled: `loginctl enable-linger labuser`. Run them as systemd user services with Quadlet files in `~/.config/containers/systemd/` ([[Podman]]).

Docker also has a rootless mode (`dockerd-rootless-setuptool.sh install`) and, separately, `userns-remap` in `daemon.json`, which keeps a root daemon but maps container root to an unprivileged range.

**Practice:**

- [ ] As a normal user, run a Podman container and compare `podman top ... user huser`

---

## 5. What You Will Stumble Upon at Work

- **A security review** asking why images run as root, contain `curl` and `bash`, and have 300 CVEs. Distroless or slim plus `USER` answers most of it.
- **Monitoring or CI tools** that ask for the Docker socket. Prefer a read-only API proxy, rootless builders (BuildKit rootless, Kaniko's successors, Buildah) or a separate build machine.
- **"Permission denied" on a volume** after switching to non-root. Check the numeric owner with `ls -ln` from both sides.
- **SELinux denials** with Podman bind mounts on RHEL: add `:Z` (private) or `:z` (shared) to the volume.
- **A vendor image that only works with `--privileged`.** Find which capability or device it really needs, and grant only that.
- **Alpine surprises**: DNS behaviour and Python wheels that differ from glibc distributions. Slim Debian images avoid most of them.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What does this tell you about the process inside container r1?
> ```text
> $ docker exec r1 grep CapEff /proc/1/status
> CapEff:	00000000a80425fb
> ```
> It runs as root with Docker's default 14 capabilities (decode with `capsh --decode=00000000a80425fb`): `chown`, `dac_override`, `setuid`, `net_raw` and more. Without user namespaces this is root on the host with reduced powers. A non-root process shows `0000000000000000`.

> [!output] Rootless Podman, as user labuser (UID 30035). Read the table.
> ```text
> USER   HUSER   PID   COMMAND
> root   30035   1     sleep 200
> ```
> Inside the container the process is root (UID 0); on the host it is UID 30035, labuser. The user namespace maps container root to the user who started it, so an escape lands as labuser, not as host root.

---

## Self-Check Questions

> [!question]- 1. A container runs as root without user namespaces. What is its UID on the host?
> 0. It is host root with a reduced capability set, seccomp and AppArmor or SELinux. A container escape gives the attacker root on the host.

> [!question]- 2. Why use a numeric UID in `USER`?
> Kubernetes' `runAsNonRoot` check can only verify numeric UIDs, and the number is what file ownership on volumes uses anyway.

> [!question]- 3. What does `--read-only` protect against, and what does it usually need alongside?
> Changes to the container's filesystem: an attacker cannot replace binaries or drop tools. Applications usually need a writable `/tmp` or data directory, given as `--tmpfs` or a volume.

> [!question]- 4. Why is mounting `/var/run/docker.sock` into a container as dangerous as `--privileged`?
> Anyone who can talk to the Docker API can start a new privileged container with the host filesystem mounted, so control of the container means root on the host.

> [!question]- 5. In rootless Podman, what UID on the host does container root have?
> The UID of the user who started the container. Other container UIDs map into that user's subordinate range from `/etc/subuid`.

> [!question]- 6. What is the trade-off of distroless images?
> Far fewer packages and vulnerabilities, and no tools for an attacker, but no shell for debugging. You debug with ephemeral debug containers, `nsenter`, or `:debug` image variants.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Run as a user | `docker run --user 10001:10001 ...` |
| Hardened run | `docker run --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp ...` |
| Capabilities of PID 1 | `docker exec c grep Cap /proc/1/status` then `capsh --decode=<hex>` |
| Resource limits | `--memory 256m --cpus 0.5 --pids-limit 200` |
| Rootless UID map | `podman unshare cat /proc/self/uid_map` |
| Host vs container user | `podman top c user huser` |
| Fix ownership rootless | `podman unshare chown -R 1000:1000 ./data` |
| Keep user containers after logout | `loginctl enable-linger user` |
| SELinux bind mount | `podman run -v ./data:/data:Z ...` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Dockerfiles, Layers & BuildKit]], [[Containers]], [[Podman]], [[cgroups]], [[Super User]]
- **Next:** [[Registries, Digests & Multi-Arch Images]]
- **Related:** [[File Permissions]] (numeric ownership), [[ulimits]], [[Container Networking, Service Meshes & Zero Trust]]
- **Where this leads:** [[D09 - Kubernetes]] (security contexts, Pod Security Standards), [[D13 - Secrets and Supply-Chain Security]]
