---
title: "DevOps Roadmap"
parent: "[[Linux Roadmap]]"
status: index
track: devops
tags: [devops, roadmap, index]
category: DevOps Roadmap
---

# DevOps Roadmap

**Parent:** [[Linux Roadmap]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] The second track
> DevOps builds on everything in the [[Linux Roadmap]]: a DevOps engineer is first a good Linux system administrator. This track is the outline for later. Its spines are planned pages with the topics they will cover and the Linux spines they build on. Each spine shows how ready you are for it, from the Linux notes you have learned.

## How this track works

- **Linux first.** Your daily plan, mixed review and the dashboard follow the Linux track until you switch the active track on this page.
- **Planned spines** are greyed out in the menus and kept out of your plan and statistics until you start writing them: remove `planned: true` from the spine's frontmatter.
- **Ready when**: a spine counts as ready when 80% of the notes in each Linux spine it builds on are marked Learned.
- **Start anytime:** [[D01 - Git and Version Control]] is open now. Git is daily sysadmin work too.

## The spines and what they build on

| DevOps spine | Builds on |
|---|---|
| [[D01 - Git and Version Control]] | [[17 - Shell Programming]] |
| [[D02 - Programming for Ops]] | [[17 - Shell Programming]] |
| [[D03 - Networking for DevOps]] | [[13 - Networking]] |
| [[D04 - Web Servers and Reverse Proxies]] | [[09 - Service Management (systemd)]], [[13 - Networking]] |
| [[D05 - Containers in Depth]] | [[16 - Containerization]] |
| [[D06 - CI-CD]] | [[D01 - Git and Version Control]], [[D05 - Containers in Depth]] |
| [[D07 - Infrastructure as Code]] | [[22 - Cloud & Virtualization]] |
| [[D08 - Config Management at Scale]] | [[19 - Automation & Config Management]] |
| [[D09 - Kubernetes]] | [[D05 - Containers in Depth]], [[13 - Networking]] |
| [[D10 - GitOps and Deployment Strategies]] | [[D06 - CI-CD]], [[D09 - Kubernetes]] |
| [[D11 - A Cloud Provider (AWS)]] | [[22 - Cloud & Virtualization]], [[D07 - Infrastructure as Code]] |
| [[D12 - Observability]] | [[14 - Logs Management]], [[20 - Monitoring & Observability]] |
| [[D13 - Secrets and Supply-Chain Security]] | [[18 - Security Hardening]] |
| [[D14 - Reliability and Incident Response]] | [[15 - Troubleshooting]] |

## Stages

1. **Foundations**: Git, a programming language, networking above the kernel, web servers and proxies.
2. **Build and ship**: containers in depth and CI/CD.
3. **Infrastructure**: infrastructure as code, configuration management at scale, a cloud provider.
4. **Run at scale**: Kubernetes, GitOps and deployment strategies.
5. **Operate**: observability, secrets and supply-chain security, reliability and incident response.

## Modern practices

The spines teach current practice, not the way things were done ten years ago:

- **Everything as code, reviewed in Git**: infrastructure, pipelines, cluster state, policies and dashboards.
- **No long-lived keys**: pipelines and workloads get short-lived credentials through OIDC and workload identity.
- **Supply chain you can verify**: pinned dependencies, SBOMs, signed images and build provenance.
- **Small, frequent, reversible releases**: trunk-based development, progressive delivery and feature flags, measured with the DORA metrics.
- **OpenTelemetry and SLOs**: one standard for telemetry, alerts on what users feel.
- **Platform engineering**: paved roads that make the safe way the easy way for other teams.

## AI across the track

Every spine has a *Using AI here* section. The same rules apply in all of them:

1. **AI drafts, tools verify.** Accept nothing you have not checked with the real tool: `plan`, `--dry-run`, `nginx -t`, tests, linters, a scan.
2. **Learn it first, then speed it up.** You cannot review a Terraform plan or a manifest you do not understand. This is why the Linux track comes first.
3. **Least privilege for agents.** Read-only by default; changes go through a pull request that a person approves. Never give an agent production write access or your own credentials.
4. **Untrusted input stays untrusted.** Logs, issues, pull request text and web pages can carry prompt injection. Agents that read them must not also hold secrets or deploy rights.
5. **Nothing sensitive in prompts.** No keys, customer data or internal details in tools your organisation has not approved.
6. **Know the cost.** AI calls, like cloud resources, need budgets and monitoring.

Running AI workloads is part of the job too: GPU scheduling in [[D09 - Kubernetes]], managed AI services in [[D11 - A Cloud Provider (AWS)]], observing LLM-backed services in [[D12 - Observability]], and AI-specific risks in [[D13 - Secrets and Supply-Chain Security]].
