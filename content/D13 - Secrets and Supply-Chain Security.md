---
title: "D13 - Secrets and Supply-Chain Security"
parent: "[[DevOps Roadmap]]"
order: 113
status: core-concept
track: devops
planned: true
requires:
  - "[[18 - Security Hardening]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Keep secrets out of Git, trust only software you can verify, and apply least privilege across pipelines and clusters."
---

# D13 - Secrets and Supply-Chain Security

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D12 - Observability]] | **Next:** [[D14 - Reliability and Incident Response]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> DevOps moves fast, so security has to be built into the pipeline: secrets that never touch Git, software you can trust, least privilege everywhere, and AI tools treated as part of the attack surface.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[18 - Security Hardening]]

Already in your notes (each of these links back here under *Where this leads*):

- [[TLS Certificates]]
- [[SELinux]]
- [[AppArmor]]
- [[Sudoers & PAM]]
- [[Auditd]]
- [[CIS Baselines & OpenSCAP]]
- [[LUKS Disk Encryption]]
- [[Package Repositories]]
- [[Firewall]]

## What this spine will cover

- Secrets management: HashiCorp Vault or OpenBao, cloud secret managers, External Secrets Operator, SOPS
- Workload identity (OIDC) instead of static keys
- Scanning code, dependencies and images in CI
- SBOMs, signing and provenance (Sigstore/cosign, SLSA)
- Kubernetes security: RBAC, network policies, Pod Security, admission policies (Kyverno)
- Least privilege for pipelines and cloud roles
- AI-specific risks: prompt injection, leaked secrets in prompts, made-up package names, untrusted MCP servers and agent permissions

## Using AI here

Where it helps:

- Triage of scanner findings: which vulnerabilities are reachable and matter
- Explaining a CVE and the fix in your context
- Reviewing policies (RBAC, IAM, network) for over-broad rules

Keep it safe:

- Treat an AI agent like a new employee with production access: least privilege, logged, reviewed
- Allow only MCP servers and tools you trust, and keep secrets out of their reach
- Pin and verify dependencies an assistant adds

## Certifications

- CKS (Certified Kubernetes Security Specialist)
- KCSA (associate)

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
