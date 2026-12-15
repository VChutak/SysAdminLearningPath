---
title: "D10 - GitOps and Deployment Strategies"
parent: "[[DevOps Roadmap]]"
order: 110
status: core-concept
track: devops
planned: true
requires:
  - "[[D06 - CI-CD]]"
  - "[[D09 - Kubernetes]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Release safely with GitOps, progressive delivery and rollbacks, so deployments are routine rather than events."
---

# D10 - GitOps and Deployment Strategies

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D09 - Kubernetes]] | **Next:** [[D11 - A Cloud Provider (AWS)]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> GitOps makes Git the source of truth for what runs in a cluster, deployment strategies make releasing safe, and platform engineering turns both into a paved road for other teams.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[D06 - CI-CD]]
- [[D09 - Kubernetes]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Kubernetes Basics]]
- [[Patch Management]]

## What this spine will cover

- GitOps principles: declarative, versioned, pulled, reconciled
- Argo CD and Flux
- Blue/green, canary and rolling deployments
- Progressive delivery with automated analysis (Argo Rollouts, Flagger)
- Feature flags (OpenFeature)
- Rolling back a bad release
- Platform engineering: internal developer platforms, golden paths, Backstage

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

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
