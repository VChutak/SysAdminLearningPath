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

Already in your notes (each of these links back here under *Where this leads*):

- [[TCP/IP Stack]]
- [[DNS & Name Resolution]]
- [[Subnetting]]
- [[IP Routing]]
- [[TLS Certificates]]
- [[HTTP Clients & File Transfers]]
- [[Firewall & Packet Filtering]]
- [[VPN & Overlay Networking]]
- [[Network Diagnostics & Packet Capture]]
- [[netstat & ss]]
- [[Traceroute]]

## What this spine will cover

- HTTP/1.1, HTTP/2 and HTTP/3 (QUIC), status codes, headers, keep-alive
- DNS in depth: records, TTLs, split horizon, service discovery
- TLS 1.3, certificate chains, ACME/Let's Encrypt automation, short-lived certificates, mTLS
- Load balancing: L4 vs L7, health checks, connection draining
- CDNs, caching and edge networks
- Overlay and container networking, service meshes (when you need one and when you do not)
- Zero-trust access instead of a flat VPN
- Debugging with `curl -v`, `dig`, `openssl s_client`, `tcpdump`, `mtr`

## Using AI here

Where it helps:

- Explaining `tcpdump`, `dig` or `curl -v` output you paste in
- Writing capture filters and `ss`/`nft` commands from a plain description
- Walking a request hop by hop when you are stuck

Keep it safe:

- Verify every claim with a real command; models get protocol details and defaults wrong
- Strip internal IPs, hostnames and tokens from captures before sharing them

## Certifications

- Part of CKA and cloud associate exams

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
