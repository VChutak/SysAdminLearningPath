---
title: "D06 - CI-CD"
parent: "[[DevOps Roadmap]]"
order: 106
status: core-concept
track: devops
planned: true
requires:
  - "[[D01 - Git and Version Control]]"
  - "[[D05 - Containers in Depth]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Turn a commit into a tested, built and deployed release automatically, with pipelines you can trust and debug."
---

# D06 - CI-CD

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D05 - Containers in Depth]] | **Next:** [[D07 - Infrastructure as Code]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Continuous integration and delivery turn a commit into a tested, deployed release without manual steps. This is the backbone of DevOps.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[D01 - Git and Version Control]]
- [[D05 - Containers in Depth]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Writing Scripts]]
- [[Containers]]
- [[Patch Management]]

## What this spine will cover

- Pipeline stages: build, test, scan, package, deploy
- GitHub Actions: workflows, jobs, runners, caching, matrices, reusable workflows
- GitLab CI and Jenkins: the same ideas, different syntax
- OIDC from the pipeline to the cloud: no long-lived keys stored as secrets
- Pinning third-party actions by commit SHA, least-privilege tokens
- Artifacts, container images and build attestations as pipeline outputs
- Merge queues, preview environments, release strategies and rollbacks
- DORA metrics: deployment frequency, lead time, change failure rate, recovery time

## Using AI here

Where it helps:

- AI review of every pull request as a pipeline step
- Summarising a failed job's log and pointing at the failing step
- Generating missing tests for a change
- Coding agents that pick up an issue in CI and open a pull request

Keep it safe:

- Pull request text, issues and logs are untrusted input to an agent: they can carry prompt injection
- Give AI jobs a read-only token and no deploy secrets; never run them with secrets on pull requests from forks
- A human approves merges and deployments

## Certifications

- GitHub Actions certification
- GitLab Certified CI/CD Associate

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
