---
title: "S09 - Web & Cloud Security"
parent: "[[Security Roadmap]]"
order: 209
status: core-concept
track: security
planned: true
requires:
  - "[[S08 - Vulnerability Management]]"
  - "[[22 - Cloud & Virtualization]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S09 - Web & Cloud Security

**Parent:** [[Security Roadmap]] | **Previous:** [[S08 - Vulnerability Management]] | **Next:** [[S10 - Incident Response & Forensics]]

> [!info] Planned spine
> Defend web applications and cloud accounts, the most attacked surfaces today.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[S08 - Vulnerability Management]]
- [[22 - Cloud & Virtualization]]

Already in your notes:

- [[HTTP in Depth for Operators]]
- [[Web Servers & Reverse Proxy]]
- [[Cloud Basics]]
- [[TLS Certificates]]

## What this spine will cover

- OWASP Top 10 explained from the defender's side, with what each looks like in logs
- Reading web server and WAF logs for injection, path traversal and credential stuffing
- A WAF (ModSecurity with the OWASP Core Rule Set, or Coraza) in front of an app
- Security headers, cookies and TLS configuration
- Cloud identity misconfigurations: over-privileged roles, public buckets, leaked keys
- Cloud audit logs (CloudTrail, Azure Activity Log, Entra sign-ins) and posture tools (Prowler)
- API security: authentication, rate limits, the OWASP API Top 10

## Certifications

- CompTIA Security+
- AWS Security Specialty or Microsoft AZ-500 (later)

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
