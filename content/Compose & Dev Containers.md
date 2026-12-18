---
title: "Compose & Dev Containers"
parent: "[[D05 - Containers in Depth]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Docker Compose"
  - "compose.yaml"
  - "Dev Containers"
  - "devcontainer.json"
  - "podman compose"
tags: [devops, containers, compose, devcontainers, local-development]
category: DevOps Roadmap
verified: 2026-12-15
---

# Compose & Dev Containers

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Real applications are several containers: an app, a database, a cache, perhaps a worker. **Compose** describes them in one file and starts them together, with their network and volumes. **Dev containers** go one step further: the whole development environment (language version, tools, editor extensions) is defined in the repository, so every laptop and CI runner gets the same one. This note builds a two-service stack and a dev container for it, and runs into the usual surprises.

> [!abstract] What you will be able to do after this note
> - Write a `compose.yaml` with services, a named volume, health checks and start-up order
> - Know the difference between a container being started and being ready
> - Use `.env` interpolation, override files and profiles for different situations
> - Run the daily Compose commands: `up --wait`, `logs`, `exec`, `down -v`, `config`
> - Define a dev container with `devcontainer.json` and start it from the command line or an editor
> - Know where Compose stops being enough

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers: multi-container applications, volumes, networking |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |
> | **DevOps and platform roles** | Local stacks for development and testing; reproducible developer environments |

---

## 0. Set Up a Practice Area

Docker Engine with the `compose` plugin (`docker compose version`; the lab used Compose 5.7). With Podman, use `podman compose`, which calls `docker-compose` or `podman-compose` with the same file format.

```bash
mkdir -p ~/lab-stack && cd ~/lab-stack
```

The app is the Python server from [[Dockerfiles, Layers & BuildKit]], changed to count hits in Redis (`redis.Redis(host=os.environ["REDIS_HOST"])`, `r.incr("hits")`), with a `/healthz` path. `requirements.txt` holds `redis==6.4.0`.

---

## 1. A Two-Service Stack

> [!model] Mental model: one file describes the whole stack, and started is not ready
> `compose.yaml` describes services, networks and volumes; `docker compose up` creates whatever is missing and starts it, and services find each other by name on the project's network. A container being **started** only means its process is running. To wait until a database actually accepts connections, give it a health check and make dependants wait for `condition: service_healthy`.

`compose.yaml` (the preferred file name; `docker-compose.yml` still works):

```yaml
name: shop

services:
  web:
    build: .
    image: shop/web:dev
    ports:
      - "127.0.0.1:${WEB_PORT:-8000}:8000"
    environment:
      REDIS_HOST: cache
    depends_on:
      cache:
        condition: service_healthy
    init: true
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz')"]
      interval: 5s
      timeout: 3s
      retries: 5
      start_period: 5s

  cache:
    image: redis:8-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - cache-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 2s
      timeout: 2s
      retries: 10

  debug:
    image: redis:8-alpine
    command: ["sleep", "infinity"]
    profiles: ["debug"]

volumes:
  cache-data:
```

There is no `version:` line: it is obsolete, and Compose now warns `the attribute 'version' is obsolete, it will be ignored`.

```bash
docker compose config -q && echo ok        # validate, and print nothing on success
docker compose up -d --build
#  Container shop-cache-1 Started
#  Container shop-cache-1 Waiting
#  Container shop-cache-1 Healthy           <- web waited for this
#  Container shop-web-1   Started
docker compose ps
curl -s 127.0.0.1:8000/                     # {"hits": 1, "host": "..."}
```

What Compose created:

| Object | Name | Purpose |
| :--- | :--- | :--- |
| Network | `shop_default` | A bridge network for this project; every service can reach the others **by service name** (`cache` resolved to `172.18.0.2` through Docker's internal DNS) |
| Volume | `shop_cache-data` | Redis data, kept when containers are removed |
| Containers | `shop-web-1`, `shop-cache-1` | Named `<project>-<service>-<n>` |

### Started is not ready

The first version of this stack had no health check on `web`. Right after `up -d`, three requests in a row returned nothing: the container was "Started", but Python had not opened its port yet. Two tools fix this:

- **`depends_on` with `condition: service_healthy`** delays a service until its dependency's health check passes. Without the condition, `depends_on` only orders the *start*, not readiness.
- **`docker compose up -d --wait`** returns only when every service is running and healthy (8 seconds in the lab), which is what scripts and CI need before running tests.

Applications should still retry their connections: in production the cache can restart at any time.

### Data lives in volumes

```bash
for i in 1 2 3; do curl -s 127.0.0.1:8000/; done      # hits 2, 3, 4
docker compose down && docker compose up -d --wait
curl -s 127.0.0.1:8000/                                # {"hits": 5, ...}   new containers, same volume
docker compose down -v && docker compose up -d --wait
curl -s 127.0.0.1:8000/                                # {"hits": 1, ...}   -v deleted the volume
```

`down -v` is the "reset everything" button, and the way to lose a local database by accident. More on volumes in [[Container Storage & Networking in Practice]].

**Practice:**

- [ ] Write the two-service stack, start it with `--wait`, and call it
- [ ] Remove the `web` health check and reproduce the "started but not ready" failure
- [ ] Show that data survives `down` but not `down -v`

---

## 2. Variations Without Copying the File

### `.env` and interpolation

`${WEB_PORT:-8000}` takes `WEB_PORT` from the shell or from a `.env` file next to `compose.yaml`, defaulting to 8000:

```bash
echo "WEB_PORT=8081" > .env
docker compose config | grep published      # published: "8081"
```

`.env` is for Compose's own variables. To pass variables into a container, use `environment:` or `env_file:`. Keep `.env` out of Git when it holds secrets, and prefer Compose `secrets:` (mounted as files under `/run/secrets/`) for passwords.

### Override files

Compose automatically merges `compose.override.yaml` into `compose.yaml`. Use it for development-only settings:

```yaml
# compose.override.yaml
services:
  web:
    environment:
      DEBUG: "1"
    volumes:
      - ./app.py:/app/app.py:ro      # edit code on the host, see it in the container
```

```bash
docker compose config | grep DEBUG                  # DEBUG: "1"     (override merged)
docker compose -f compose.yaml config | grep DEBUG  # nothing        (only the named file)
```

For other environments, name files explicitly: `docker compose -f compose.yaml -f compose.ci.yaml up`. `docker compose watch` (with a `develop.watch` section) can sync or rebuild on file changes instead of bind mounts.

### Profiles

Services with `profiles:` only start when the profile is asked for: debugging tools, admin UIs, load generators.

```bash
docker compose --profile debug up -d
docker compose exec debug redis-cli -h cache get hits      # "1"
```

**Practice:**

- [ ] Move the host port into `.env` and confirm with `docker compose config`
- [ ] Add a `compose.override.yaml` with a bind mount and edit code without rebuilding
- [ ] Start the `debug` profile and use it to inspect Redis

---

## 3. Daily Commands

| Command | Does |
| :--- | :--- |
| `docker compose up -d --build --wait` | Build if needed, start in the background, wait until healthy |
| `docker compose ps` | Services, state, health, ports |
| `docker compose logs -f web` | Follow one service's logs |
| `docker compose exec web sh` | Shell in a running service |
| `docker compose run --rm web python -m pytest` | One-off command in a new container of the service |
| `docker compose restart web` | Restart one service (does not re-read the file) |
| `docker compose up -d web` | Recreate `web` if its configuration changed |
| `docker compose down` | Remove containers and the network; keep volumes |
| `docker compose down -v` | Also remove named volumes |
| `docker compose config` | The fully merged and interpolated file: the first thing to check when something is "ignored" |

### Scaling and its limit

```bash
docker compose up -d --scale web=2
# Bind for 127.0.0.1:8000 failed: port is already allocated
```

Two replicas cannot publish the same host port. Remove the fixed host port (let Docker pick one), or put a reverse proxy service in front ([[D04 - Web Servers and Reverse Proxies]]). This is one of the points where Compose stops being enough:

| Compose is good for | Move on when you need |
| :--- | :--- |
| Local development and tests | Several machines, failover between hosts |
| CI service containers | Rolling updates with health-gated traffic shifting |
| Small single-host deployments (with `restart:` and backups) | Autoscaling, self-healing across nodes, fine-grained access control |

That next step is Kubernetes ([[D09 - Kubernetes]]); tools like Kompose convert a Compose file to manifests as a starting point. On a single server, Podman Quadlet files run containers as systemd services, which is often better than Compose for production on one host ([[Podman]]).

**Practice:**

- [ ] Try `--scale web=2`, read the error, and fix it by removing the fixed host port or adding nginx

---

## 4. Dev Containers

A **dev container** is a container you develop *inside*: your editor (VS Code, JetBrains IDEs, GitHub Codespaces, or the command line) connects to it and runs the language tools there. The definition lives in `.devcontainer/devcontainer.json` in the repository, an open specification (containers.dev).

```json
{
  "name": "shop-dev",
  "image": "python:3.13-slim",
  "containerEnv": { "REDIS_HOST": "localhost" },
  "postCreateCommand": "pip install --user -r requirements.txt",
  "forwardPorts": [8000]
}
```

With the reference CLI (`npm install -g @devcontainers/cli`):

```bash
devcontainer up --workspace-folder .
#  Successfully installed redis-6.4.0
devcontainer exec --workspace-folder . sh -c 'pwd; ls; python --version'
# /workspaces/dc
# app.py
# requirements.txt
# Python 3.13.18
```

The repository is mounted at `/workspaces/<folder>`; edits from the host editor appear inside immediately.

| Key | Use |
| :--- | :--- |
| `image` or `build.dockerfile` | The base environment |
| `dockerComposeFile` + `service` | Develop inside one service of a Compose stack, with the database next to it |
| `features` | Add tools from a catalogue without writing Dockerfile lines: `"ghcr.io/devcontainers/features/docker-in-docker:2": {}`, `.../node:1`, `.../aws-cli:1` |
| `postCreateCommand` | Install dependencies once after creation |
| `customizations.vscode.extensions` | Editor extensions everyone gets |
| `remoteUser` | Run as a non-root user (the official `mcr.microsoft.com/devcontainers/*` images have `vscode`) |

Why bother: a new team member is productive in minutes, "works on my machine" problems shrink, and CI can run tests in the same image (`devcontainer exec ... make test`). The cost: everything runs in a container, so file access on macOS and Windows is slower, and Docker must be running.

Dev containers are also the safe place to let an AI coding agent run commands: it can install and execute whatever it wants inside the container without touching your host, its network can be restricted, and you can throw the container away afterwards.

**Practice:**

- [ ] Create a `devcontainer.json` for one of your projects and open it with the CLI or your editor

---

## 5. What You Will Stumble Upon at Work

- **"Connection refused" on start-up** because `depends_on` has no health condition. Add health checks; make the app retry.
- **A setting that "does nothing"**: a typo in an override file, an indentation error, or the wrong `.env`. Run `docker compose config`.
- **The local database is gone** after `down -v` or `docker system prune --volumes`.
- **Port conflicts** with another project or a service on the host: make host ports variables.
- **Two projects with the same folder name** sharing container names: set `name:` at the top of the file.
- **A dev container that takes 10 minutes to start** because `postCreateCommand` reinstalls everything; prebuild the image in CI and use `image:` instead.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Compose printed this, but curl to the app right afterwards returned nothing. Why?
> ```text
> Container shop-cache-1 Healthy
> Container shop-web-1 Started
> ```
> "Started" means the process was launched, not that it is listening. `web` had no health check, so nothing waited for it to be ready. Add a health check to `web` and use `docker compose up -d --wait`, which returns only when services are healthy.

> [!output] What does this error mean?
> ```text
> docker compose up -d --scale web=2
> Bind for 127.0.0.1:8000 failed: port is already allocated
> ```
> Both replicas try to publish the same host address and port, and only one process can bind it. Remove the fixed host port (let Docker choose) or put a reverse proxy service in front of the replicas.

---

## Self-Check Questions

> [!question]- 1. How do services in one Compose project find each other?
> By service name: Compose puts them on a project network, and Docker's embedded DNS resolves `cache` to the cache container's address.

> [!question]- 2. What is the difference between `depends_on: [cache]` and `depends_on: {cache: {condition: service_healthy}}`?
> The first only starts `cache` before `web`. The second waits until `cache`'s health check passes before starting `web`.

> [!question]- 3. What does `docker compose down -v` remove that `down` does not?
> Named volumes declared in the file, and with them the data, such as a database.

> [!question]- 4. Where do `${VAR}` values in `compose.yaml` come from, and how do you check the result?
> From the shell environment, then the `.env` file in the project directory, then the `:-default` in the expression. `docker compose config` prints the result.

> [!question]- 5. Why does `--scale web=2` fail with a fixed host port?
> Only one process can bind a given host address and port. Both replicas try to publish `127.0.0.1:8000`.

> [!question]- 6. What problem do dev containers solve?
> Every developer, and CI, gets the same tools and versions, defined in the repository, without installing them on their own machine.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Validate | `docker compose config -q` |
| Start and wait | `docker compose up -d --build --wait` |
| Status / logs | `docker compose ps`, `docker compose logs -f <svc>` |
| Shell | `docker compose exec <svc> sh` |
| One-off task | `docker compose run --rm <svc> <cmd>` |
| Extra files | `docker compose -f compose.yaml -f compose.ci.yaml up` |
| Profile | `docker compose --profile debug up -d` |
| Stop, keep data | `docker compose down` |
| Stop, delete data | `docker compose down -v` |
| Dev container | `devcontainer up --workspace-folder .` / `devcontainer exec --workspace-folder . <cmd>` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Dockerfiles, Layers & BuildKit]], [[Containers]], [[Podman]]
- **Next:** [[Container Storage & Networking in Practice]]
- **Related:** [[D04 - Web Servers and Reverse Proxies]] (a proxy in front of replicas), [[Creating New Services]] (systemd as the single-host alternative)
- **Where this leads:** [[D06 - CI-CD]] (service containers in pipelines), [[D09 - Kubernetes]]
