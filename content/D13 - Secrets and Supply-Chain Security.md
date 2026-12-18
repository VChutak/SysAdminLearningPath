---
title: "D13 - Secrets and Supply-Chain Security"
parent: "[[DevOps Roadmap]]"
order: 113
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[18 - Security Hardening]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-17
outcome: "Keep secrets out of Git, trust only software you can verify, and apply least privilege across pipelines and clusters."
---

# D13 - Secrets and Supply-Chain Security

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D12 - Observability]] | **Next:** [[D14 - Reliability and Incident Response]]

> [!info] Core Spine Node (DevOps track)
> DevOps moves fast, so security has to be built into the pipeline: secrets that never touch Git, software you can trust, least privilege everywhere, and AI tools treated as part of the attack surface.

> [!abstract] Spine node
> Five notes, each tested in a lab: OpenBao 2.7 with PostgreSQL 18 for dynamic secrets, SOPS 3.13 with age, Trivy 0.77, gitleaks 8.30, Syft 1.58, cosign 3.1 with a local registry, BuildKit provenance, and a kind cluster running Kubernetes 1.37. Store and issue secrets, encrypt them in Git and at rest in etcd, scan and gate builds, sign and attest images, and lock down a cluster with RBAC, Pod Security, network policies and an admission policy. External Secrets Operator, Kyverno, keyless signing and Grype are explained but were not run (their images, charts or services were out of the lab's network reach), and network policies were not enforced on the lab's kernel.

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

Earlier DevOps notes this spine goes deeper on: [[Signed Commits & Secret Scanning]], [[SBOMs, Scanning & Signing Images]], [[Securing CI-CD Pipelines]], [[Config, Storage & Pod Security]], [[AWS Accounts, IAM & Organizations]].

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Why a secrets manager, KV v2 versions, policies, AppRole and secret zero, dynamic database credentials and leases, audit, sealing | [[Secrets Management with OpenBao]] |
| SOPS with age, the MAC, recipients and rotation, Flux, Sealed Secrets and External Secrets Operator, encryption at rest in etcd | [[Secrets in Git & Kubernetes with SOPS]] |
| Scanning dependencies, secrets, Dockerfiles and images, base-image and vendored findings, scan gates, ignore files with expiry, VEX, triage | [[Vulnerability Triage & Scan Gates]] |
| Signatures, attestations and provenance, OCI referrers, moving tags, keyless signing, SLSA levels, invented packages, MCP servers and agent permissions | [[Provenance, Attestations & AI Supply-Chain Risks]] |
| RBAC for pipelines, service account tokens and workload identity, `restricted` pods, default-deny networking, ValidatingAdmissionPolicy and Kyverno | [[Kubernetes Least Privilege & Admission Policies]] |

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
- KCSA (Kubernetes and Cloud Native Security Associate)
- HashiCorp Vault Associate (the concepts carry over to OpenBao)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Secrets Management with OpenBao]]: Explain what a secrets manager adds over files and CI variables
1. [[Secrets in Git & Kubernetes with SOPS]]: Encrypt only the values of a Kubernetes manifest with SOPS and age
1. [[Vulnerability Triage & Scan Gates]]: Scan source, dependencies, Dockerfiles and images, and read the results
1. [[Provenance, Attestations & AI Supply-Chain Risks]]: Explain the difference between a signature, an attestation and provenance
1. [[Kubernetes Least Privilege & Admission Policies]]: Write a namespaced role for a deploy pipeline and prove what it cannot do

## Capstone task

> [!example] Scenario
> The shop's repository has a `.env` file someone "removed" last year, a CI job that builds an image and pushes it by tag, a scanner nobody reads, and a deploy service account bound to `cluster-admin`. Make it a repository you would hand to an auditor: secrets encrypted or fetched at run time, a pipeline that blocks real risk and proves what it built, and a namespace where the app can do its job and nothing else.

- [ ] Secrets in the repository are SOPS-encrypted, with a `.sops.yaml` naming the keys
- [ ] No plain-text keys, tokens or environment files in the files (and, with gitleaks, in history)
- [ ] OpenBao or Vault policies grant only what each app needs, on `secret/data/...` paths, without `sudo`
- [ ] CI scans for vulnerabilities and secrets, and fails on fixable HIGH and CRITICAL findings
- [ ] Third-party actions are pinned by commit SHA and scanner images by version
- [ ] Every accepted finding has a reason and an expiry date (`.trivyignore.yaml` or VEX)
- [ ] Images are signed by digest, carry an attestation or provenance, and are verified by identity
- [ ] Workloads pass `restricted` Pod Security, mount no service account token, and pin images by digest
- [ ] RBAC has no `cluster-admin` binding, wildcard or blanket Secret read; namespaces have default-deny networking with DNS allowed and an admission policy
- [ ] You rotated a secret end to end, and proved with requests that must fail that the policy, RBAC role, network policy and admission policy each deny what they should

Done when an auditor can read the repository and find no secret in it, every image in the cluster traces back to a signed build of a known commit, and a stolen deploy credential could change one namespace's Deployments and nothing else.

### Check it

Download [verify-d13.sh](/labs/verify-d13.sh) and read it before running it. It reads the repository folder and starts or contacts nothing. It needs Python 3 with PyYAML; if `gitleaks` is installed, it also scans the folder and its Git history.

```bash
bash verify-d13.sh ~/shop
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d13 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
