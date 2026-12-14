---
title: "D04 - Web Servers and Reverse Proxies"
parent: "[[DevOps Roadmap]]"
order: 104
status: core-concept
track: devops
planned: true
requires:
  - "[[09 - Service Management (systemd)]]"
  - "[[13 - Networking]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
---

# D04 - Web Servers and Reverse Proxies

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D03 - Networking for DevOps]] | **Next:** [[D05 - Containers in Depth]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Almost every service sits behind nginx, HAProxy or a cloud load balancer. Configuring, securing and debugging them is daily DevOps work.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[09 - Service Management (systemd)]]
- [[13 - Networking]]

Already in your notes:

- [[Web Servers & Reverse Proxy]]

## What this spine will cover

- nginx: server blocks, locations, `proxy_pass`, upstreams
- TLS termination and HTTP to HTTPS redirects
- HAProxy basics: frontends, backends, health checks
- Rate limiting, caching and compression
- Access and error logs: reading them during an incident
- Zero-downtime reloads

## Certifications

- No dedicated exam

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
