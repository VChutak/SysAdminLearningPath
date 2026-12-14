---
title: "D05 - Containers in Depth"
parent: "[[DevOps Roadmap]]"
order: 105
status: core-concept
track: devops
planned: true
requires:
  - "[[16 - Containerization]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
---

# D05 - Containers in Depth

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D04 - Web Servers and Reverse Proxies]] | **Next:** [[D06 - CI-CD]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> The Linux spine explains what a container is; this one is about building, shipping and securing images the way production teams do.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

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

## What this spine will cover

- Good Dockerfiles: layers, caching, multi-stage builds with BuildKit
- Minimal and distroless base images, running as non-root, rootless Podman
- Multi-architecture images (amd64 and arm64)
- Registries, tags vs digests, pinning by digest
- SBOMs, image scanning and signing
- Compose for local stacks, dev containers for reproducible development environments
- Container networking and volumes in practice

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

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
