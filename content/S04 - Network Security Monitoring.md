---
title: "S04 - Network Security Monitoring"
parent: "[[Security Roadmap]]"
order: 204
status: core-concept
track: security
planned: true
requires:
  - "[[13 - Networking]]"
  - "[[15 - Troubleshooting]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S04 - Network Security Monitoring

**Parent:** [[Security Roadmap]] | **Previous:** [[S03 - Active Directory & Entra ID]] | **Next:** [[S05 - SIEM & Detection Engineering]]

> [!info] Planned spine
> See attacks in network traffic: what was talked to, how, and what was taken.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[13 - Networking]]
- [[15 - Troubleshooting]]

Already in your notes:

- [[Packet Analysis]]
- [[Firewall & Packet Filtering]]
- [[TLS Certificates]]
- [[DNS & Name Resolution]]

## What this spine will cover

- Where to collect: span ports, taps, cloud traffic mirroring and flow logs
- Zeek logs (conn, dns, http, ssl, files) and what each answers
- Suricata as an IDS with the ET Open rules; tuning noisy signatures
- Encrypted traffic: JA4+ fingerprints, certificate and SNI analysis, DNS over HTTPS
- Spotting command-and-control beaconing, DNS tunnelling and data exfiltration
- Reading a capture of a real attack in Wireshark from first packet to data leaving

## Certifications

- Blue Team Level 1 (network analysis domain)
- CompTIA CySA+

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
