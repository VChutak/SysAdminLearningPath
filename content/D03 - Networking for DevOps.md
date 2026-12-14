---
title: "D03 - Networking for DevOps"
parent: "[[DevOps Roadmap]]"
order: 103
status: core-concept
track: devops
planned: true
requires:
  - "[[13 - Networking]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
---

# D03 - Networking for DevOps

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D02 - Programming for Ops]] | **Next:** [[D04 - Web Servers and Reverse Proxies]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Distributed systems fail at the network. This spine takes the Linux networking spine up a layer: how requests travel from a user through DNS, load balancers and proxies to a service, and how to debug every hop.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[13 - Networking]]

Already in your notes:

- [[DNS & Name Resolution]]
- [[TLS Certificates]]
- [[HTTP Clients & File Transfers]]

## What this spine will cover

- HTTP/1.1, HTTP/2 and HTTP/3, status codes, headers, keep-alive
- DNS in depth: records, TTLs, split horizon, service discovery
- TLS: certificate chains, ACME/Let's Encrypt, mTLS
- Load balancing: L4 vs L7, health checks, sticky sessions
- CDNs and caching
- Debugging with `curl -v`, `dig`, `openssl s_client`, `tcpdump`

## Certifications

- Part of CKA and cloud associate exams

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
