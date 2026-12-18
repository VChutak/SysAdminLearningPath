---
title: "Registries, Digests & Multi-Arch Images"
parent: "[[D05 - Containers in Depth]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "Container registry"
  - "Image digest"
  - "Multi-architecture images"
  - "docker buildx"
  - "skopeo"
tags: [devops, containers, registry, oci, digest, buildx, multi-arch, skopeo]
category: DevOps Roadmap
verified: 2026-12-15
---

# Registries, Digests & Multi-Arch Images

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> An image becomes useful when it is in a registry, where servers, CI and Kubernetes can pull it. This note looks at what a registry actually stores (manifests, layers, indexes), why a tag is only a movable label and a digest is the real identity, how one image name can serve both Intel and ARM machines, and how to move and inspect images without pulling them.

> [!abstract] What you will be able to do after this note
> - Run a local registry, push to it and read its API
> - Explain the parts of an OCI image: index, manifest, config, layers
> - Tell tags from digests, and pin images by digest
> - Build one image for `amd64` and `arm64` with `docker buildx`, cross-compiling instead of emulating
> - Inspect and copy images between registries with `skopeo` without pulling them
> - Handle registry rate limits, authentication and clean-up

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers: images and registries |
> | **LFCS** | Operations Deployment: Configure container engines, create and manage containers |
> | **RHCSA (EX200)** | RHEL 9 objectives only: find and retrieve images from a remote registry, inspect images |
> | **CKA / CKAD** | Image references, pull policies, private registry secrets |

---

## 0. Set Up a Practice Area

```bash
docker run -d --name reg -p 127.0.0.1:5000:5000 registry:3     # the CNCF Distribution registry
sudo apt install skopeo jq                                      # skopeo is preinstalled on RHEL with container-tools
```

Docker treats `localhost:5000` as allowed over plain HTTP; any other plain-HTTP registry must be listed in `insecure-registries` in `/etc/docker/daemon.json` (Podman: `/etc/containers/registries.conf`).

---

## 1. Names, Tags and Digests

> [!model] Mental model: a tag is a sticky note, a digest is a fingerprint
> A tag like `api:1.4` is a movable label: someone can push a different image under it tomorrow. A digest (`sha256:…`) is computed from the content itself, so it always means exactly one image. For multi-architecture images, the tag points at an **index**, which lists one manifest per platform; your engine picks the one for its CPU.

```layers
title: What a multi-arch tag points at
tag api:1.4 | movable label
index | sha256:... lists one manifest per platform
manifest linux/amd64, manifest linux/arm64 | one per platform, each with its own digest
config + layers for each platform | the actual image content
```

A full image reference is:

```text
registry.example.com/team/app:1.4.2@sha256:2b272dd5...
└──── registry ────┘ └ repo ┘ └tag┘ └──── digest ────┘
```

Leave out the registry and Docker assumes `docker.io` (and `library/` for official images); leave out the tag and it assumes `latest`. Podman asks which registry to use unless the name is fully qualified, which is safer: always write full names in production files.

Push the Go image from [[Dockerfiles, Layers & BuildKit]] and look:

```bash
docker tag lab/hello localhost:5000/hello:1.0
docker push localhost:5000/hello:1.0
curl -s localhost:5000/v2/_catalog              # {"repositories":["hello"]}
curl -s localhost:5000/v2/hello/tags/list        # {"name":"hello","tags":["1.0"]}
skopeo inspect --tls-verify=false docker://localhost:5000/hello:1.0 | jq '{Digest,Architecture,Layers:(.Layers|length)}'
# { "Digest": "sha256:2b272dd5...", "Architecture": "amd64", "Layers": 13 }
```

Now change the code, rebuild and push **the same tag**:

```bash
docker build -t localhost:5000/hello:1.0 . && docker push localhost:5000/hello:1.0
skopeo inspect --tls-verify=false docker://localhost:5000/hello:1.0 | jq -r .Digest
# sha256:6067888f...          <- same tag, different image
docker pull localhost:5000/hello@sha256:2b272dd521ff35620f9812244638d2612a03800ae87a0f72020f00f619208850
# still works: the old image is still there, only the tag moved
```

| | Tag | Digest |
| :--- | :--- | :--- |
| What it is | A name pointing at a manifest | The SHA-256 of the manifest itself |
| Can change | Yes, by anyone allowed to push | Never: different content gives a different digest |
| Use for | Humans, release names | Deployments, base images, anything that must be reproducible |

Pin base images and deployed images by digest, and let a bot (Renovate, Dependabot) open pull requests when a new digest appears for the tag you follow:

```dockerfile
FROM python:3.13-slim@sha256:<digest>
```

```yaml
image: registry.example.com/team/app:1.4.2@sha256:<digest>   # Kubernetes uses the digest; the tag is a comment
```

Many registries can also make tags **immutable** (ECR, Harbor, Artifact Registry, GitHub with rulesets), which stops the overwrite above.

**Practice:**

- [ ] Run `registry:3`, push an image, and list the catalog and tags with `curl`
- [ ] Overwrite a tag and show that the old digest is still pullable
- [ ] Pin a base image by digest in a Dockerfile
- [ ] Copy an image between registries with `skopeo copy` without `docker pull`

---

## 2. What Is Inside: The OCI Image Format

A registry stores **blobs** addressed by digest and **manifests** that list them. The format is standardised by the Open Container Initiative (OCI), so Docker, Podman, containerd and every registry interoperate.

| Object | Contains |
| :--- | :--- |
| **Image index** (manifest list) | A list of manifests, one per platform (`linux/amd64`, `linux/arm64`, ...) |
| **Manifest** | The config blob digest and the list of layer digests for one platform |
| **Config** | Environment, entrypoint, user, labels, the history you see in `docker history` |
| **Layers** | Compressed tar files of filesystem changes |

```bash
skopeo inspect --raw docker://localhost:5000/hello:1.0 | jq .            # the manifest
skopeo inspect --config docker://localhost:5000/hello:1.0 | jq .config   # User, Entrypoint, Env
```

Layers are shared: ten images on the same base image store the base once in the registry and once on each host. That is another reason to standardise on a few base images.

**Practice:**

- [ ] Read a manifest and a config with `skopeo inspect --raw` and `--config`

---

## 3. Multi-Architecture Images

ARM servers (AWS Graviton, Ampere, Apple Silicon laptops) need `arm64` images; an `amd64` binary fails with:

```text
exec /hello: exec format error
```

A multi-arch image is an index with one manifest per platform; the engine picks the one matching the host. Build it with `docker buildx`, which needs a builder that can produce several platforms:

```bash
docker buildx create --name multi --driver docker-container --use
docker buildx inspect --bootstrap | grep Platforms
```

There are two ways to build for another CPU:

| Method | How | Speed |
| :--- | :--- | :--- |
| **Emulation** | QEMU through `binfmt_misc` runs `arm64` `RUN` steps on an `amd64` machine: `docker run --privileged --rm tonistiigi/binfmt --install arm64` | Slow: 5 to 20 times |
| **Cross-compilation** | Build stage runs on the native platform and compiles for the target | Native speed |
| Native builders | One builder per architecture (`docker buildx create --append` with an ARM node, or ARM CI runners) | Native speed |

Cross-compiling with Go is simple because BuildKit provides `BUILDPLATFORM`, `TARGETOS` and `TARGETARCH`:

```dockerfile
FROM --platform=$BUILDPLATFORM golang:1.25-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/hello .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/hello /hello
ENTRYPOINT ["/hello"]
```

```bash
docker buildx build --platform linux/amd64,linux/arm64 -t localhost:5000/hello:2.0 --push .
docker buildx imagetools inspect localhost:5000/hello:2.0
# MediaType: application/vnd.oci.image.index.v1+json
#   Platform: linux/amd64
#   Platform: linux/arm64
#   Platform: unknown/unknown   vnd.docker.reference.type: attestation-manifest
```

The lab builder had no QEMU installed, and the build still succeeded, because no `RUN` step executed on `arm64`: the final stage only copies files. The `unknown/unknown` entry is the build's **provenance attestation** (what built the image, from which source), which BuildKit adds by default ([[SBOMs, Scanning & Signing Images]]).

To check the result without an ARM machine:

```bash
skopeo copy --override-arch arm64 docker://localhost:5000/hello:2.0 dir:arm
# extract the layer containing /hello, then:
file hello    # ELF 64-bit LSB executable, ARM aarch64, statically linked
```

Interpreted languages (Python, Node) need the right base image per platform and usually work with emulation; native extensions (C modules in Python wheels) are where `arm64` builds fail.

A multi-platform build with the default `docker` driver can only be pushed, or loaded with the containerd image store enabled; `--load` into the classic store takes one platform.

**Practice:**

- [ ] Build the Go image for `amd64` and `arm64` with cross-compilation and inspect the index
- [ ] Try to run the `arm64` variant on an `amd64` machine and read the error

---

## 4. Working With Registries

### Copy and inspect without pulling

```bash
skopeo copy docker://docker.io/library/alpine:3.22 docker://registry.example.com/mirror/alpine:3.22
skopeo list-tags docker://registry.example.com/team/app
skopeo inspect docker://registry.example.com/team/app:1.4.2 | jq .Digest
```

`skopeo` (and `crane` from go-containerregistry, or `oras` for non-image artifacts) talks to registries directly, so it needs no daemon and does not fill the local disk. `skopeo copy --all` copies every architecture in an index.

### Authentication

```bash
docker login registry.example.com              # stores a token in ~/.docker/config.json
podman login registry.example.com              # ${XDG_RUNTIME_DIR}/containers/auth.json
```

Without a credential helper, `config.json` holds the credentials base64-encoded, which is not encryption. Use a credential helper (`docker-credential-pass`, `secretservice`, the cloud providers' helpers) on workstations, and short-lived tokens from OIDC in CI ([[D06 - CI-CD]]). Kubernetes pulls private images with an `imagePullSecret` or, on cloud clusters, the node's identity.

### Rate limits and mirrors

Docker Hub limits anonymous and free-plan pulls per IP. Shared CI runners and NAT gateways hit those limits quickly: during this note's lab, Docker Hub answered `429 Too Many Requests` and the images had to come from `mirror.gcr.io`, Google's cache of popular Docker Hub images. In production:

- Log in even for public images (higher limits).
- Run a pull-through cache: Harbor, Nexus, Artifactory, a cloud registry's "remote repository", or `registry:3` with `proxy.remoteurl` set.
- Copy the base images you depend on into your own registry.

### Clean-up

Registries grow forever unless told otherwise. Set retention rules (keep the last N tags, delete untagged images after a number of days) in the registry, and remember that deleting a tag does not free space until garbage collection removes unreferenced blobs (`registry garbage-collect` for the CNCF registry, automatic in cloud registries).

**Practice:**

- [ ] Look at `~/.docker/config.json` after `docker login` and decode the `auth` field

---

## 5. What You Will Stumble Upon at Work

- **"It worked yesterday"**: a mutable tag such as `:latest` or `:3` now points to a newer image. Pin digests.
- **`exec format error`** on ARM nodes or an Apple Silicon laptop: an `amd64`-only image.
- **`429 Too Many Requests`** from Docker Hub in CI: rate limits; use a mirror or authenticate.
- **`ImagePullBackOff`** in Kubernetes: wrong name, missing tag, missing pull secret, or a private registry the node cannot reach. `kubectl describe pod` shows the registry's error.
- **`x509: certificate signed by unknown authority`** pulling from an internal registry: install the company CA on the host (`/etc/docker/certs.d/<registry>/ca.crt`) or in the build tool.
- **A full registry disk** with thousands of CI tags; add a retention policy.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A container fails immediately with this on a new server. What is the likely cause?
> ```text
> exec /hello: exec format error
> ```
> The binary is for a different CPU architecture: typically an `amd64`-only image on an `arm64` host (or the reverse). Check with `docker buildx imagetools inspect` whether the image has a manifest for the host's platform, and build a multi-arch image.

> [!output] This index has three entries. What is the third one?
> ```text
> Platform:    linux/amd64
> Platform:    linux/arm64
> Platform:    unknown/unknown
> Annotations:
>   vnd.docker.reference.type:   attestation-manifest
> ```
> A build attestation (provenance, and an SBOM if enabled) that BuildKit attaches by default. It is not a runnable image, which is why its platform is `unknown/unknown`; engines skip it when picking an image to run.

---

## Self-Check Questions

> [!question]- 1. Why is deploying `app:1.4.2` not fully reproducible?
> A tag can be moved to a different image by anyone with push rights (or by a rebuild). Only the digest identifies exact content.

> [!question]- 2. What is the difference between an image index and a manifest?
> A manifest describes one image for one platform (config and layers). An index lists several manifests, one per platform, so one name works on several architectures.

> [!question]- 3. Why is cross-compilation preferred over QEMU emulation for multi-arch builds?
> The compile runs at native speed on the build machine. Emulation runs every `RUN` step for the other architecture through QEMU, which is many times slower.

> [!question]- 4. What does `FROM --platform=$BUILDPLATFORM` do?
> Runs that stage on the build machine's own architecture, whatever target platform is being built, so the compiler runs natively and is told the target through `TARGETOS` and `TARGETARCH`.

> [!question]- 5. Why use `skopeo` instead of `docker pull` and `docker push` to copy an image?
> It copies blobs directly between registries without a daemon or local storage, can copy all architectures at once, and can inspect images without downloading layers.

> [!question]- 6. CI suddenly fails pulling `python:3.13-slim` with HTTP 429. Why, and what are the fixes?
> Docker Hub's pull rate limit for the runner's IP was reached. Authenticate, use a pull-through cache or mirror, or copy base images into your own registry.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Local registry | `docker run -d -p 5000:5000 registry:3` |
| List repositories / tags | `curl localhost:5000/v2/_catalog`, `.../v2/<repo>/tags/list` |
| Digest of a remote image | `skopeo inspect docker://img:tag \| jq -r .Digest` |
| Digest of a local image | `docker inspect -f '{{json .RepoDigests}}' img:tag` |
| Raw manifest | `skopeo inspect --raw docker://img:tag` |
| Multi-arch builder | `docker buildx create --name multi --driver docker-container --use` |
| Multi-arch build | `docker buildx build --platform linux/amd64,linux/arm64 -t img --push .` |
| Inspect an index | `docker buildx imagetools inspect img:tag` |
| Copy between registries | `skopeo copy --all docker://a/img:1 docker://b/img:1` |
| Log in | `docker login registry` / `podman login registry` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Dockerfiles, Layers & BuildKit]], [[Minimal, Non-Root & Rootless Containers]]
- **Next:** [[SBOMs, Scanning & Signing Images]]
- **Related:** [[Package Repositories]] (the same idea for packages: mirrors, signing, pinning), [[TLS Certificates]] (private registry CAs)
- **Where this leads:** [[D06 - CI-CD]] (build and push in pipelines), [[D09 - Kubernetes]] (image pull policies and secrets), [[D11 - A Cloud Provider (AWS)]] (ECR)
