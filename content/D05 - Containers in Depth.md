---
title: "D05 - Containers in Depth"
parent: "[[DevOps Roadmap]]"
order: 105
status: core-concept
track: devops
requires:
  - "[[16 - Containerization]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Build small, non-root, multi-architecture images, ship them by digest with an SBOM, a scan and a signature, and run them as stacks safely."
---

# D05 - Containers in Depth

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D04 - Web Servers and Reverse Proxies]] | **Next:** [[D06 - CI-CD]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> The Linux spine explains what a container is; this one is about building, shipping and securing images the way production teams do.

> [!abstract] Spine node
> Six notes, each tested on Docker Engine 29 with BuildKit, Podman 4.9 (rootless), a local registry, Syft, Trivy and cosign. Build images well, make them small and unprivileged, ship them through registries by digest and for several CPU types, prove what is inside and who built them, then run them as stacks with their data and network exposure under control.

## Before you start

Builds on (learn these first):

- [[16 - Containerization]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Containers]]
- [[Podman]]
- [[cgroups]]
- [[ulimits]]
- [[Package Repositories]]
- [[File Permissions]]
- [[Super User]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Good Dockerfiles: layers, caching, multi-stage builds, BuildKit mounts, PID 1 and signals | [[Dockerfiles, Layers & BuildKit]] |
| Minimal and distroless base images, non-root, capabilities, rootless Podman | [[Minimal, Non-Root & Rootless Containers]] |
| Registries, tags vs digests, multi-architecture images, `skopeo` | [[Registries, Digests & Multi-Arch Images]] |
| SBOMs, vulnerability scanning, signing and attestations | [[SBOMs, Scanning & Signing Images]] |
| Compose for local stacks, dev containers | [[Compose & Dev Containers]] |
| Volumes, backups, networks, published ports and the firewall, disk and logs | [[Container Storage & Networking in Practice]] |

## Using AI here

Where it helps:

- Reviewing a Dockerfile for size, caching and security
- Explaining a failed build or a scanner report
- Converting a `docker run` command into a Compose file

Keep it safe:

- Check that every base image and tag it suggests exists, then pin it by digest
- Scan the image yourself; an AI review is not a vulnerability scan
- Keep model weights and large data out of images: mount or download them at run time

## Certifications

- Docker Certified Associate (topics still useful)
- Part of CKA/CKAD

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Dockerfiles, Layers & BuildKit]]: Explain layers and the build cache, and order instructions so dependency installs stay cached
1. [[Minimal, Non-Root & Rootless Containers]]: Choose between full, slim, Alpine, distroless and scratch base images
1. [[Registries, Digests & Multi-Arch Images]]: Run a local registry, push to it and read its API
1. [[SBOMs, Scanning & Signing Images]]: Generate an SBOM in SPDX or CycloneDX format and know what it is used for
1. [[Compose & Dev Containers]]: Write a `compose.yaml` with services, a named volume, health checks and start-up order
1. [[Container Storage & Networking in Practice]]: Choose between named volumes, bind mounts and tmpfs, and back up and restore a volume

## Capstone task

> [!example] Scenario
> Take a small web service (yours, or the Python app from these notes) from "it runs on my laptop" to an image a security team would accept, running as a two-service stack.

- [ ] A multi-stage Dockerfile with dependency caching, a `.dockerignore`, a non-root numeric `USER`, exec-form `CMD`, and a clean `docker build --check`
- [ ] The container stops in under a second on `docker stop`
- [ ] Runs with `--read-only`, `--cap-drop ALL` and `no-new-privileges`
- [ ] Built for `linux/amd64` and `linux/arm64`, pushed to a local registry, referenced by digest
- [ ] An SBOM, a Trivy scan with no fixable HIGH or CRITICAL findings (or each one documented), and a cosign signature that verifies
- [ ] A `compose.yaml` with a database or cache on an internal network, health checks, a named volume, and the app published on `127.0.0.1` only
- [ ] A tested volume backup and restore, and log limits in `daemon.json`

Done when someone else can clone the repository, run `docker compose up -d --wait`, and verify the image's signature with your public key.

### Check it

Download [verify-d05.sh](/labs/verify-d05.sh) and read it before running it. It reads your project files and starts a few short-lived test containers, which it removes. Run it on the lab machine:

```bash
bash verify-d05.sh ~/myapp registry.example.com/myapp@sha256:<digest> cosign.pub myapp.cdx.json
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d05 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
