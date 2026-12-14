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
> Almost every service sits behind nginx, HAProxy, Caddy, Envoy or a cloud load balancer. Configuring, securing and debugging them is daily DevOps work.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[09 - Service Management (systemd)]]
- [[13 - Networking]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Web Servers & Reverse Proxy]]
- [[TLS Certificates]]
- [[Creating New Services]]
- [[Checking Service Logs]]
- [[Reading & Filtering Logs]]
- [[Log Rotation]]

## What this spine will cover

- nginx: server blocks, locations, `proxy_pass`, upstreams
- Caddy: automatic HTTPS with almost no configuration
- HAProxy and Envoy basics: frontends, backends, health checks
- TLS termination, HTTP to HTTPS redirects, HSTS
- Rate limiting, caching and compression
- Structured (JSON) access logs and reading them during an incident
- Zero-downtime reloads

## Using AI here

Where it helps:

- Drafting a server block or HAProxy backend from a description
- Explaining an unfamiliar configuration you inherited
- Finding patterns in access logs: top clients, error spikes, slow paths

Keep it safe:

- Always run `nginx -t` (or the proxy's check) and test with `curl` before reloading
- Compare TLS settings with a current reference: models suggest outdated ciphers and protocols

## Certifications

- No dedicated exam

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
