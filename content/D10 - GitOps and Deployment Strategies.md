---
title: "D10 - GitOps and Deployment Strategies"
parent: "[[DevOps Roadmap]]"
order: 110
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[D06 - CI-CD]]"
  - "[[D09 - Kubernetes]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-16
outcome: "Release safely with GitOps, progressive delivery and rollbacks, so deployments are routine rather than events."
---

# D10 - GitOps and Deployment Strategies

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D09 - Kubernetes]] | **Next:** [[D11 - A Cloud Provider (AWS)]]

> [!info] Core Spine Node (DevOps track)
> GitOps makes Git the source of truth for what runs in a cluster, deployment strategies make releasing safe, and platform engineering turns both into a paved road for other teams.

> [!abstract] Spine node
> Five notes, each tested on a three-node kind cluster (Kubernetes 1.37) with a Gitea server as the Git host, Flux 2.10, Argo CD 3.6, Argo Rollouts 1.11, SOPS 3.13 with age, and the OpenFeature Python SDK. Lay out a GitOps repository, let Flux and Argo CD reconcile it, stop a bad release before production and roll it back with `git revert`, release with blue/green and canary steps that measure the new version, and separate deploying from releasing with feature flags.

## Before you start

Builds on (learn these first):

- [[D06 - CI-CD]]
- [[D09 - Kubernetes]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Kubernetes Basics]]
- [[Patch Management]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| The four principles, push vs pull, repository layout, promotion and rollback as commits, secrets with SOPS or External Secrets | [[GitOps Principles & Repository Layout]] |
| Bootstrap, the controllers, Kustomizations with health checks and `dependsOn`, drift, prune, suspend, HelmRelease remediation | [[GitOps with Flux]] |
| Applications, sync and health status, self-heal, hooks and sync waves, ApplicationSets, Projects, rollback, Argo CD vs Flux | [[GitOps with Argo CD]] |
| Recreate, rolling, blue/green and canary; Argo Rollouts with analysis; traffic routing; Flagger | [[Deployment Strategies & Progressive Delivery]] |
| Deploy vs release, OpenFeature, safe defaults, flag debt; internal developer platforms, golden paths, Backstage | [[Feature Flags & Platform Engineering]] |

## Using AI here

Where it helps:

- Agents that propose changes as pull requests to the GitOps repository: review is built in
- Summarising what a sync will change across many applications
- Reading canary metrics and explaining why a rollout was stopped

Keep it safe:

- Agents change Git, never the cluster directly; the reconciler applies only what was merged
- Keep automated rollback rules based on metrics, not on an AI verdict alone

## Certifications

- Certified Argo Project Associate (CAPA)
- Certified Cloud Native Platform Engineering Associate (CNPA)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[GitOps Principles & Repository Layout]]: Explain the four GitOps principles and what each one gives you
1. [[GitOps with Flux]]: Bootstrap Flux so that it manages itself from a Git repository
1. [[GitOps with Argo CD]]: Install Argo CD and log in with the CLI
1. [[Deployment Strategies & Progressive Delivery]]: Choose between recreate, rolling, blue/green and canary for a service
1. [[Feature Flags & Platform Engineering]]: Separate deployment from release with feature flags, and pick the right kind of flag

## Capstone task

> [!example] Scenario
> Your team deploys the shop API from CI with `kubectl apply`, and last month a bad release went straight to production. Move it to GitOps so that every change goes through Git, a bad release stops before production, and rolling back is one commit.

- [ ] A GitOps repository with a base and at least two environment folders (staging, production) that render with Kustomize
- [ ] Flux Kustomizations or Argo CD Applications (or an ApplicationSet) point at those folders
- [ ] Reconciliation is automated and prunes what was removed from Git (Argo CD: `prune` and `selfHeal`)
- [ ] Production changes only after staging is healthy (Flux `dependsOn` with health checks) or only when a person syncs it (Argo CD manual sync)
- [ ] No secret is readable in the repository: SOPS-encrypted, or External Secrets / Sealed Secrets
- [ ] The service is released with a canary or blue/green Rollout (or a Flagger Canary) that runs an automated analysis
- [ ] Every image in every environment has a fixed tag or digest
- [ ] You rolled back a bad release with `git revert`, and the history shows it
- [ ] A feature was released behind a flag with a safe default, and you tested the analysis against a version you know is broken

Done when a colleague can see from Git alone what runs in each environment, a broken image never reaches production, and you can undo any release with one reviewed commit.

### Check it

Download [verify-d10.sh](/labs/verify-d10.sh) and read it before running it. It reads your GitOps repository and its Git history, and renders each Kustomize folder; it never contacts a cluster. It needs `git`, `kubectl` and Python 3 with PyYAML. Run it on the repository:

```bash
bash verify-d10.sh ~/fleet
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d10 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
