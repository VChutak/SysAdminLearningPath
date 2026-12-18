---
title: "Dockerfiles, Layers & BuildKit"
parent: "[[D05 - Containers in Depth]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Dockerfile best practices"
  - "Multi-stage builds"
  - "BuildKit"
  - "Containerfile"
tags: [devops, containers, docker, dockerfile, buildkit, multi-stage]
category: DevOps Roadmap
verified: 2026-12-15
---

# Dockerfiles, Layers & BuildKit

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A Dockerfile (Podman calls it a Containerfile; the format is the same) is a recipe that produces an image as a stack of layers. Writing one that works takes five minutes. Writing one that builds in seconds after a code change, produces a small image, stops cleanly, and does not leak secrets takes knowing how layers and the build cache work. This note builds the same small app badly and well, and measures the difference.

> [!abstract] What you will be able to do after this note
> - Explain layers and the build cache, and order instructions so dependency installs stay cached
> - Keep the build context small with `.dockerignore`
> - Use multi-stage builds to ship only the result, not the compiler
> - Use BuildKit features: cache mounts, secret mounts, `docker build --check`
> - Write `CMD` and `ENTRYPOINT` so the container stops on `docker stop` instead of being killed after 10 seconds

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers: images, building, registries |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |
> | **RHCSA (EX200)** | RHEL 9 objectives only: build an image from a Containerfile |
> | **CKAD** | Application Design and Build: define, build and modify container images |

---

## 0. Set Up a Practice Area

Any Linux machine with Docker Engine (with the buildx plugin) or Podman. Commands below use `docker`; `podman build` accepts the same Dockerfiles and most of the same flags ([[Podman]]).

```bash
mkdir -p ~/lab-img/py && cd ~/lab-img/py
docker version --format '{{.Server.Version}}'     # the lab used Docker Engine 29 with BuildKit
```

The app: a tiny Python web server with one real dependency, so that dependency caching shows.

```python
# app.py
import json, os, socket
from http.server import BaseHTTPRequestHandler, HTTPServer
import requests  # noqa: F401  (a real dependency, to show dependency caching)

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"host": socket.gethostname(), "uid": os.getuid(), "path": self.path}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(body)

HTTPServer(("0.0.0.0", 8000), H).serve_forever()
```

```bash
echo "requests==2.32.3" > requirements.txt
mkdir -p node_modules && head -c 30000000 /dev/urandom > node_modules/big.bin   # stand-in for junk in a real repo
```

---

## 1. Layers and the Cache

> [!model] Mental model: a stack of layers where a change rebuilds everything above it
> An image is a stack: each `RUN`, `COPY` or `ADD` adds a layer on top of the one before. The cache works from the bottom up, and the first instruction whose inputs changed is rebuilt **together with every layer above it**. So put what rarely changes (base image, system packages, dependencies) low in the stack and what changes on every commit (your code) at the top.

```layers
title: The better Dockerfile below, as a stack (top = changes most often)
container layer | writable, created per container, thrown away with it
COPY app.py . | your code: changes every commit, rebuilds only this
RUN pip install | dependencies: cached while requirements.txt is unchanged
COPY requirements.txt . | changes rarely
FROM python:3.13-slim | base image layers, pulled once
```

Each instruction that changes files (`RUN`, `COPY`, `ADD`) creates a **layer**: a tar of the changes. An image is the base image's layers plus yours, and a container adds one writable layer on top ([[Containers]]).

When building, BuildKit reuses a layer from cache if the instruction and its inputs are unchanged. For `COPY`, the inputs are the checksums of the copied files. **Once one step misses the cache, every step after it is rebuilt.** That single rule decides how to order a Dockerfile.

A first attempt:

```dockerfile
FROM python:3.13-slim
COPY . /app
WORKDIR /app
RUN pip install -r requirements.txt
CMD python app.py
```

```bash
docker build -f Dockerfile.bad -t lab/bad .
#  => [internal] load build context   transferring context: 30.01MB
# change one line in app.py and build again:
#  => [2/4] COPY . /app                  DONE 0.1s
#  => [4/4] RUN pip install -r requirements.txt   DONE 4.3s     <- reinstalled for a code change
```

Three problems: the whole directory (30 MB of junk included) is sent to the builder and copied into the image; every code change reinstalls every dependency; and `CMD` in shell form (more on that in section 5).

A better one:

```dockerfile
# syntax=docker/dockerfile:1
FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt
COPY app.py .
USER 10001
EXPOSE 8000
CMD ["python", "app.py"]
```

`.dockerignore`:

```text
.git
node_modules
*.md
Dockerfile*
```

```bash
docker build -t lab/good .
#  => [internal] load build context   transferring context: 63B
# change app.py and build again:
#  => CACHED [3/5] COPY requirements.txt .
#  => CACHED [4/5] RUN --mount=type=cache,target=/root/.cache/pip pip install ...
#  => [5/5] COPY app.py .                DONE 0.0s
docker images 'lab/*' --format '{{.Repository}} {{.Size}}'
# lab/good 181MB
# lab/bad  257MB
```

| Change | Effect |
| :--- | :--- |
| Copy the dependency list first, install, then copy the code | Code changes no longer invalidate the install layer |
| `.dockerignore` | The context went from 30 MB to 63 bytes; secrets such as `.env` and `.git` stay out of the image |
| `--mount=type=cache` | pip's download cache lives in the builder, not in a layer; it survives between builds even when the layer is rebuilt |
| `USER 10001` | The process does not run as root (see [[Minimal, Non-Root & Rootless Containers]]) |
| `PYTHONUNBUFFERED=1` | Logs appear immediately in `docker logs` |

`docker history lab/good` shows each layer and its size; the install layer is 3.67 MB, the code layer 12 kB.

> [!warning] Deleting files in a later layer does not shrink the image
> `RUN apt-get install ...` followed by `RUN rm -rf /var/lib/apt/lists/*` still ships the lists in the first layer. Clean up **in the same `RUN`** that created the files, or use a cache mount, or use multi-stage builds.

For Debian-based images, the usual pattern is:

```dockerfile
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
```

`update` and `install` belong in one `RUN`: in separate steps, a cached `update` layer means `install` uses an outdated package list.

**Practice:**

- [ ] Build the bad and good Dockerfiles; compare context size, image size and rebuild time after a code change
- [ ] Add `RUN rm` for a large file in a separate layer and confirm the image does not shrink

---

## 2. Multi-Stage Builds

A compiled program needs a compiler to build and nothing to run. Multi-stage builds use one stage to build and copy only the result into a small final stage:

```dockerfile
# syntax=docker/dockerfile:1
FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/hello .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/hello /hello
EXPOSE 8080
ENTRYPOINT ["/hello"]
```

```bash
docker images 'lab/hello*' --format '{{.Repository}} {{.Size}}'
# lab/hello-single 448MB      (same app built in the golang image and run from it)
# lab/hello        14.2MB
docker run --rm -d --name hello1 -p 127.0.0.1:18080:8080 lab/hello
curl -s 127.0.0.1:18080          # host=e5f08fc10efe uid=65532
docker exec hello1 sh            # exec: "sh": executable file not found in $PATH
```

The final image has the binary and a few files (CA certificates, `/etc/passwd` with the `nonroot` user, timezone data), nothing else: no shell, no package manager, no compiler. 97 percent smaller, and almost nothing for a vulnerability scanner to find.

Other uses of stages:

- **Python and Node:** install and build in a full image, copy the virtual environment or `dist/` into a slim one.
- **A test stage:** `FROM build AS test` + `RUN go test ./...`, built in CI with `docker build --target test .`; the final image never contains test tools.
- **Several targets** from one Dockerfile: `--target dev` and `--target prod`.

**Practice:**

- [ ] Build the Go app single-stage and multi-stage onto distroless; compare sizes
- [ ] Try to `docker exec ... sh` into the distroless container

---

## 3. BuildKit Features Worth Knowing

BuildKit is the build engine in Docker since 23.0 and in `docker buildx`. Podman uses Buildah, which supports most of the same syntax. The `# syntax=docker/dockerfile:1` line opts into the newest stable Dockerfile syntax.

| Feature | Syntax | Use |
| :--- | :--- | :--- |
| Cache mount | `RUN --mount=type=cache,target=/root/.cache/pip ...` | Package manager caches that survive rebuilds without being in the image |
| Secret mount | `RUN --mount=type=secret,id=token,env=TOKEN ...` | Tokens for private registries, never written to a layer |
| SSH mount | `RUN --mount=type=ssh git clone git@...` | Use the host's SSH agent for private Git repos |
| Bind mount | `RUN --mount=type=bind,source=.,target=/src ...` | Read files from the context without a `COPY` layer |
| Here-documents | `RUN <<EOF` ... `EOF` | Multi-line scripts without `&& \` chains |
| Checks | `docker build --check .` | Lint the Dockerfile without building |
| Remote cache | `--cache-to type=registry,ref=... --cache-from ...` | Share the cache between CI runners ([[D06 - CI-CD]]) |

### Secrets: `ARG` leaks, secret mounts do not

```bash
# ARG version
docker build --build-arg TOKEN=s3cr3t-abc -f Dockerfile.arg -t lab/arg .
docker history --no-trunc lab/arg --format '{{.CreatedBy}}' | grep -o 'TOKEN=[^ ]*'
# TOKEN=s3cr3t-abc                 <- anyone who can pull the image can read it

# secret mount version
echo -n s3cr3t-abc > token.txt
docker build --secret id=token,src=token.txt -f Dockerfile.secret -t lab/secret .
docker save lab/secret | grep -c s3cr3t      # 0
```

`docker build --check` warns about this (`SecretsUsedInArgOrEnv`) and about shell-form `CMD` (`JSONArgsRecommended`). Run it in CI. `ENV` with a secret is just as bad as `ARG`: it is stored in the image configuration.

**Practice:**

- [ ] Run `docker history` on both and find the largest layer
- [ ] Prove that `ARG` leaks a secret and a secret mount does not
- [ ] Run `docker build --check` on a Dockerfile from a project you use

---

## 4. `COPY` vs `ADD`, Tags vs Versions

- Use `COPY`. `ADD` also downloads URLs and unpacks local tar files, which surprises readers. `ADD` is only worth it for those features on purpose (for example `ADD --checksum=sha256:... https://...`).
- Pin the base image to a specific version (`python:3.13-slim`, not `python` or `latest`), and in production by digest ([[Registries, Digests & Multi-Arch Images]]).
- Put `LABEL org.opencontainers.image.source=...` and `...revision=...` on images so you can tell later what built them.

---

## 5. PID 1 and Stopping Cleanly

`docker stop` sends `SIGTERM` to the container's PID 1, waits 10 seconds, then sends `SIGKILL`. In the lab:

```bash
docker run -d --name s-bad lab/bad;   docker exec s-bad cat /proc/1/cmdline   # /bin/sh -c python app.py
time docker stop s-bad          # 10.17 s
docker run -d --name s-good lab/good; docker exec s-good cat /proc/1/cmdline  # python app.py
time docker stop s-good         # 10.17 s  (!)
docker run -d --init --name s-init lab/good
time docker stop s-init         # 0.14 s
```

Two separate causes:

1. **Shell form** (`CMD python app.py`) runs `/bin/sh -c`, so the shell is PID 1 and may not pass the signal on. Use **exec form** (`CMD ["python", "app.py"]`).
2. **PID 1 is special.** The kernel does not apply default signal actions to PID 1 of a namespace: a `SIGTERM` with no handler is simply ignored. Python installs no `SIGTERM` handler, so even exec form waits for the kill. Go's runtime does handle it, which is why the Go image stopped in 0.19 s.

Fixes, best first: handle `SIGTERM` in the application (finish requests, close connections, exit), which you need anyway for zero-downtime deploys ([[D10 - GitOps and Deployment Strategies]]); or run a tiny init as PID 1 with `docker run --init` (Docker's `tini`), `init: true` in Compose, or `tini` installed in the image. Kubernetes does not have `--init`; there the application must handle the signal.

A wrapper script as `ENTRYPOINT` must end with `exec "$@"` so the real program replaces the shell and receives signals.

**Practice:**

- [ ] Time `docker stop` for shell form, exec form, and `--init`; add a `SIGTERM` handler to `app.py` and time it again

---

## 6. What You Will Stumble Upon at Work

- **A 2 GB image** with a compiler, caches and test data inside. Multi-stage builds and `.dockerignore` usually cut it by 80 percent or more.
- **CI builds that take 10 minutes for a one-line change** because `COPY . .` comes before the dependency install, or because each runner starts with an empty cache.
- **A token in an image layer** from `ARG` or `ENV`, found by a scanner or worse, by someone else. Rotate the token, then fix the Dockerfile.
- **Deploys where every pod takes 30 seconds to stop**: PID 1 ignores `SIGTERM` and Kubernetes waits for its grace period.
- **"It builds on my laptop but not in CI"**: a file missing from the context because of `.dockerignore`, or a different CPU architecture ([[Registries, Digests & Multi-Arch Images]]).
- **AI-written Dockerfiles** that use `latest`, run as root, `ADD` URLs and install with `apt-get` in separate `RUN` steps. Run `docker build --check` and review against this note.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] You changed one line of app.py and rebuilt. What does this build output say about the Dockerfile?
> ```text
> #6 [2/4] COPY . /app                         DONE 0.1s
> #7 [3/4] WORKDIR /app                         DONE 0.0s
> #8 [4/4] RUN pip install -r requirements.txt  DONE 4.3s
> ```
> The dependency install ran again for a code change: `COPY . /app` comes before `pip install`, so any changed file invalidates the cache for every later step. Copy `requirements.txt` first, install, then copy the code.

> [!output] `docker stop` took 10 seconds. Why, given this?
> ```text
> $ docker exec s-good cat /proc/1/cmdline
> python app.py
> ```
> Exec form is right (no shell in between), but Python is PID 1 and installs no `SIGTERM` handler, and the kernel does not apply default signal actions to PID 1. The signal is ignored until Docker sends `SIGKILL` after 10 seconds. Handle `SIGTERM` in the app or run with `--init`.

---

## Self-Check Questions

> [!question]- 1. Why copy `requirements.txt` before the rest of the code?
> The install step's cache depends on the files copied before it. If only the dependency list is copied first, code changes do not invalidate the install layer, and rebuilds skip the install.

> [!question]- 2. A Dockerfile has `RUN apt-get install ... ` then `RUN rm -rf /var/lib/apt/lists/*`. Why is the image still big?
> Each `RUN` makes a layer. The lists are stored in the first layer; the second only records that they are hidden. Clean up in the same `RUN`.

> [!question]- 3. What does a multi-stage build give you?
> A final image containing only what is copied into the last stage, typically the built program and its runtime, without compilers, caches, source code or test tools. Smaller, faster to pull, less to patch.

> [!question]- 4. Why should secrets not be passed with `--build-arg`?
> Build arguments used in `RUN` are recorded in the image history and configuration, readable by anyone who pulls the image. Use `RUN --mount=type=secret`.

> [!question]- 5. `CMD ["python", "app.py"]` is exec form, yet `docker stop` still takes 10 seconds. Why?
> The program is PID 1, and the kernel ignores signals to PID 1 that have no handler. Python sets none for `SIGTERM`. Add a handler or run with an init (`--init`, `tini`).

> [!question]- 6. What is the build context and why does `.dockerignore` matter?
> The directory sent to the builder, which `COPY` can read from. Without `.dockerignore`, large or secret files are sent every build and may be copied into the image by `COPY . .`.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Build and tag | `docker build -t name:tag .` |
| Show build steps | `BUILDKIT_PROGRESS=plain docker build .` |
| Lint Dockerfile | `docker build --check .` |
| Build one stage | `docker build --target test .` |
| Build without cache | `docker build --no-cache .` |
| Pass a secret | `docker build --secret id=token,src=token.txt .` |
| Layers and sizes | `docker history name:tag` |
| Clear build cache | `docker builder prune` |
| Run with an init | `docker run --init ...` |
| Podman equivalent | `podman build -t name:tag -f Containerfile .` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Containers]], [[Podman]], [[16 - Containerization]]
- **Next:** [[Minimal, Non-Root & Rootless Containers]]
- **Related:** [[Process Signals & Killing Processes]] (`SIGTERM`, `SIGKILL`), [[Go Basics for Ops]] (static binaries)
- **Where this leads:** [[D06 - CI-CD]] (building images in pipelines), [[SBOMs, Scanning & Signing Images]]
