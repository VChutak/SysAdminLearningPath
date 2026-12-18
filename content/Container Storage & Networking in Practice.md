---
title: "Container Storage & Networking in Practice"
parent: "[[D05 - Containers in Depth]]"
order: 6
status: sub-node
difficulty: medium
aliases:
  - "Docker volumes"
  - "Bind mounts"
  - "Docker networks"
  - "Port publishing"
  - "Docker disk usage"
tags: [devops, containers, volumes, networking, iptables, logging, disk]
category: DevOps Roadmap
verified: 2026-12-15
---

# Container Storage & Networking in Practice

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Containers are disposable; their data and their network exposure are not. This note covers the operational side of running containers on a host: where data lives and how to back it up, how containers find each other, what `-p` really does to the firewall, and the two ways a container host fills its disk. Each point was tested on Docker Engine 29; Podman behaves the same unless noted.

> [!abstract] What you will be able to do after this note
> - Choose between named volumes, bind mounts and tmpfs, and back up and restore a volume
> - Explain why a bind mount hides files from the image while a new volume is seeded with them
> - Use user-defined networks for name resolution, and internal networks to cut off the internet
> - Publish ports safely, knowing how Docker's iptables rules interact with host firewalls
> - Find and reclaim disk used by images, build cache, volumes and container logs

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers: volumes, networking; **1.4** network concepts (bridges, NAT) |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |
> | **RHCSA (EX200)** | RHEL 9 objectives only: configure persistent storage for containers |
> | **CKA** | Storage and networking concepts carried over to volumes, PVCs and Services |

---

## 0. Set Up a Practice Area

Docker Engine, `alpine:3.22`, and the `lab/good` image from [[Dockerfiles, Layers & BuildKit]]. A tiny image with data in it:

```dockerfile
FROM alpine:3.22
RUN mkdir /data && echo from-image > /data/seed.txt
```

```bash
docker build -t lab/seed .
```

---

## 1. Three Kinds of Mounts

> [!model] Mental model: the container is disposable, the data must not be
> A container's own filesystem is a thin writable layer that disappears with the container. Anything worth keeping goes into a **named volume** (managed by the engine, seeded from the image on first use) or a **bind mount** (a host directory placed over the path, hiding what the image had there). Networking follows the same split: containers come and go, user-defined networks give them stable names.

```layers
title: Where a container's files live
container layer | writable, deleted with the container
named volume | survives, seeded from the image ;; bind mount | host directory, hides the image's files ;; tmpfs | RAM only
image layers | read-only, shared by every container from this image
```

| Type | Syntax | Lives in | Use for |
| :--- | :--- | :--- | :--- |
| **Named volume** | `-v vol1:/data` | `/var/lib/docker/volumes/vol1/_data`, managed by Docker | Databases and any data the container owns |
| **Bind mount** | `-v /srv/app/conf:/etc/app:ro` | Any host path you choose | Config files, source code in development, sharing with host tools |
| **tmpfs** | `--mount type=tmpfs,destination=/scratch,tmpfs-size=10m` | RAM | Scratch files, secrets that must not touch disk, writable dirs with `--read-only` |

The difference that surprises people:

```bash
docker volume create vol1
docker run --rm -v vol1:/data lab/seed ls /data          # seed.txt      <- an empty volume is filled from the image
docker run --rm -v "$PWD/host":/data lab/seed ls -A /data   # (nothing)   <- a bind mount hides what the image had there
```

An empty named volume is **seeded** with the image's content at that path the first time it is mounted. A bind mount simply covers the directory. This is why an official database image initialises itself into a new volume, and why bind-mounting an empty host directory over `/etc/nginx` leaves nginx without its config.

Other details worth knowing:

- `:ro` makes a mount read-only: `touch: /data/x: Read-only file system`.
- `--mount type=volume,src=vol1,dst=/data` is the long form; it errors on mistakes where `-v` silently creates a directory or volume.
- Ownership is by numeric UID; a non-root container needs the volume owned by its UID ([[Minimal, Non-Root & Rootless Containers]]).
- On SELinux hosts (RHEL), bind mounts need `:Z` or `:z`.
- `docker volume ls -f dangling=true` lists volumes no container uses; `docker volume prune` deletes them.

### Backing up a volume

A volume is a directory; back it up with a throwaway container that mounts it next to a backup directory:

```bash
docker run --rm -v vol1:/data -v "$PWD":/backup alpine:3.22 tar czf /backup/vol1.tgz -C /data .
# restore into a fresh volume
docker volume create vol1-restored
docker run --rm -v vol1-restored:/data -v "$PWD":/backup alpine:3.22 tar xzf /backup/vol1.tgz -C /data
docker run --rm -v vol1-restored:/data alpine:3.22 cat /data/seed.txt     # from-image
```

> [!warning] Databases need a consistent backup
> A `tar` of a running database's files can be corrupt. Use the database's own tool (`pg_dump`, `mysqldump`, `redis-cli BGSAVE` then copy) or stop the container first. Test the restore, not just the backup ([[Backups]]).

**Practice:**

- [ ] Show that a new named volume is seeded from the image and a bind mount is not
- [ ] Back up a volume with `tar`, delete it, restore it into a new volume and check the content

---

## 2. Networks and Name Resolution

```bash
docker run -d --name a1 alpine:3.22 sleep 300                   # default "bridge" network
docker run --rm alpine:3.22 ping -c1 a1
# ping: bad address 'a1'

docker network create appnet
docker run -d --name a2 --network appnet alpine:3.22 sleep 300
docker run --rm --network appnet alpine:3.22 sh -c 'ping -c1 a2; grep nameserver /etc/resolv.conf'
# 64 bytes from 172.18.0.2 ...
# nameserver 127.0.0.11       <- Docker's embedded DNS server
```

| Network | Behaviour |
| :--- | :--- |
| Default `bridge` | Legacy: no DNS between containers by name. Avoid for anything with more than one container |
| User-defined bridge | DNS by container name and by network alias; isolated from other networks. Compose creates one per project |
| `--internal` | No route out of the host: `wget: can't connect to remote host (1.1.1.1): Network unreachable`. Use for databases that only the app needs |
| `--network host` | Shares the host's network stack: no isolation, no port mapping, best performance |
| `--network none` | Loopback only |
| `macvlan` / `ipvlan` | The container gets an address on the physical LAN |

A container can join several networks: put the web tier on `frontnet` and `backnet`, the database on `backnet` only (internal). The underlying mechanics (veth pairs, the bridge, NAT) are in [[Container Networking, Service Meshes & Zero Trust]].

**Practice:**

- [ ] Ping one container from another on the default bridge and on a user-defined network

---

## 3. Publishing Ports and the Firewall

```bash
docker run -d --name pub -p 18090:8000 lab/good
docker run -d --name loc -p 127.0.0.1:18091:8000 lab/good
ss -tlnp | grep 1809
# LISTEN 127.0.0.1:18091 ... docker-proxy
# LISTEN 0.0.0.0:18090   ... docker-proxy      <- every interface, including public ones
sudo iptables -t nat -S DOCKER | grep 1809
# -A DOCKER ! -i docker0 -p tcp --dport 18090 -j DNAT --to-destination 172.17.0.5:8000
# -A DOCKER -d 127.0.0.1/32 ! -i docker0 -p tcp --dport 18091 -j DNAT --to-destination 172.17.0.6:8000
```

`-p 18090:8000` listens on **all interfaces**. Docker adds its own NAT and filter rules, and these are evaluated before the rules that tools such as **ufw** and **firewalld's default zone** put in the `INPUT` chain, because published traffic is forwarded to the container, not delivered to the host. The result: a port "blocked" by ufw is reachable from the internet once a container publishes it.

Safe habits:

- Bind to an address: `-p 127.0.0.1:5432:5432` for anything only the host or a local proxy needs.
- Do not publish database or cache ports at all; reach them over a Docker network.
- To filter published ports, add rules to the `DOCKER-USER` chain, which Docker leaves for you and evaluates first.
- Podman (rootful) also writes netfilter rules; rootless Podman listens through its user-space network stack, so normal host firewall rules apply.

`docker port <container>` shows the mappings; `docker network inspect appnet` shows each container's address.

**Practice:**

- [ ] Create an `--internal` network and confirm containers on it cannot reach the internet
- [ ] Publish a port on all interfaces and on `127.0.0.1`; compare with `ss -tlnp` and the `DOCKER` NAT chain

---

## 4. Where the Disk Goes

```bash
docker system df
# TYPE            TOTAL   ACTIVE   SIZE      RECLAIMABLE
# Images          22      3        2.041GB   1.079GB (52%)
# Containers      3       3        15.25MB   0B (0%)
# Local Volumes   3       2        707.9MB   11B (0%)
# Build Cache     65      0        991.6MB   442.7MB
```

After building this spine's labs, the build cache alone was about 1 GB. Clean-up commands, from safe to dangerous:

| Command | Removes |
| :--- | :--- |
| `docker builder prune` | Unused build cache |
| `docker image prune` | Dangling images (untagged layers left by rebuilds) |
| `docker image prune -a` | Every image not used by a container |
| `docker container prune` | Stopped containers |
| `docker system prune` | Stopped containers, unused networks, dangling images, build cache |
| `docker system prune -a --volumes` | All of the above plus unused images and **unused volumes: data loss** |

### Container logs grow without limit

```bash
docker run -d --name lg alpine:3.22 sh -c 'while true; do echo spam; done'
sleep 3; ls -l "$(docker inspect -f '{{.LogPath}}' lg)"      # 129,893,180 bytes after 3 seconds
docker inspect -f '{{json .HostConfig.LogConfig}}' lg         # {"Type":"json-file","Config":{}}   <- no limit
```

The default `json-file` driver keeps everything a container prints, forever, under `/var/lib/docker/containers/<id>/`. A chatty container fills the disk. Set a limit for the whole host in `/etc/docker/daemon.json` (applies to containers created afterwards):

```json
{
  "log-driver": "local",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
```

The `local` driver is compressed and rotated by default; `journald` sends logs to the journal ([[Checking Service Logs]]), where `journalctl CONTAINER_NAME=web` finds them and journald's own limits apply. Per container: `--log-opt max-size=10m`, or `logging:` in Compose. Podman logs to the journal by default on most distributions.

Moving Docker's data to a bigger disk: set `"data-root": "/srv/docker"` in `daemon.json`, stop Docker, copy `/var/lib/docker` there, start it.

**Practice:**

- [ ] Run `docker system df`, then reclaim build cache and dangling images
- [ ] Reproduce the unlimited log growth, then set `log-opts` in `daemon.json` and repeat

---

## 5. What You Will Stumble Upon at Work

- **"The disk is full" on a Docker host**: build cache, old images, and unlimited logs. `docker system df` first, then targeted prunes; fix the log configuration so it does not come back.
- **A database container that "lost its data"**: it was started without a volume, or with a new volume name, or someone ran `prune --volumes`.
- **A Redis or Elasticsearch port open to the internet** despite ufw, because of `-p 6379:6379`. Bind to `127.0.0.1` or do not publish.
- **"Could not resolve host db"** between containers on the default bridge. Use a user-defined network or Compose.
- **Permission errors on bind mounts** after changing the container's user; compare `ls -ln` on the host with the container's UID.
- **A config directory that is suddenly empty** because a bind mount covered it.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Two commands from the same image, which has a file in /data. Why do they differ?
> ```text
> $ docker run --rm -v vol1:/data lab/seed ls /data
> seed.txt
> $ docker run --rm -v "$PWD/host":/data lab/seed ls -A /data
> $
> ```
> A new, empty named volume is seeded with the image's files at the mount point the first time it is used. A bind mount simply covers the directory, so the container sees the (empty) host directory.

> [!output] What is the security problem in this output?
> ```text
> LISTEN 0.0.0.0:6379   users:(("docker-proxy",pid=18435,fd=9))
> ```
> A container's Redis port is published on all interfaces (`-p 6379:6379`). Docker's NAT rules forward this traffic before host firewall rules such as ufw's are evaluated, so it can be reachable from the internet. Publish on `127.0.0.1` only, or do not publish and use a Docker network.

---

## Self-Check Questions

> [!question]- 1. You mount an empty named volume at `/data` and, separately, an empty host directory at `/data`. The image has files in `/data`. What does each container see?
> The named volume is seeded with the image's files on first use. The bind mount covers the directory, so the container sees the empty host directory.

> [!question]- 2. Why can containers on the default `bridge` network not reach each other by name?
> The default bridge does not use Docker's embedded DNS for container names. User-defined networks do, through the resolver at `127.0.0.11`.

> [!question]- 3. ufw denies port 6379, yet a container published with `-p 6379:6379` is reachable from outside. Why?
> Docker's NAT rule redirects the traffic to the container, so it is forwarded rather than delivered to the host's `INPUT` chain, where ufw's rule sits. Bind to `127.0.0.1`, do not publish, or filter in `DOCKER-USER`.

> [!question]- 4. What does `docker system prune -a --volumes` delete that `docker system prune` does not?
> All images not used by a container (not only dangling ones) and all volumes not used by a container, which can be databases.

> [!question]- 5. A host's disk fills up and `/var/lib/docker/containers` is huge. What happened and how do you prevent it?
> Container logs under the default `json-file` driver grow without limit. Set `log-opts` (`max-size`, `max-file`) or use the `local` or `journald` driver in `daemon.json`.

> [!question]- 6. How do you back up a named volume safely when it holds a database?
> Use the database's dump tool, or stop the container and then `tar` the volume through a helper container; test restoring into a new volume.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Create / list / inspect volume | `docker volume create v`, `docker volume ls`, `docker volume inspect v` |
| Back up a volume | `docker run --rm -v v:/data -v "$PWD":/b alpine tar czf /b/v.tgz -C /data .` |
| Read-only bind mount | `-v /host/path:/ctr/path:ro` |
| tmpfs | `--mount type=tmpfs,destination=/tmp,tmpfs-size=64m` |
| User network | `docker network create appnet`; `--network appnet` |
| Internal network | `docker network create --internal backnet` |
| Localhost-only port | `-p 127.0.0.1:8080:80` |
| Port mappings | `docker port <c>` |
| Disk usage | `docker system df` (`-v` for details) |
| Log path of a container | `docker inspect -f '{{.LogPath}}' <c>` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Compose & Dev Containers]], [[Containers]], [[Podman]]
- **Related:** [[Container Networking, Service Meshes & Zero Trust]] (veth, bridges and NAT underneath), [[Backups]], [[Checking Service Logs]], [[Log Rotation]]
- **Where this leads:** [[D09 - Kubernetes]] (PersistentVolumes, Services, NetworkPolicies), [[D12 - Observability]] (shipping container logs)
