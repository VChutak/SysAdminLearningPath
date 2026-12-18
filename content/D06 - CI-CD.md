---
title: "D06 - CI-CD"
parent: "[[DevOps Roadmap]]"
order: 106
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[D01 - Git and Version Control]]"
  - "[[D05 - Containers in Depth]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Turn a commit into a tested, built and deployed release automatically, with pipelines you can trust and debug."
---

# D06 - CI-CD

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D05 - Containers in Depth]] | **Next:** [[D07 - Infrastructure as Code]]

> [!info] Core Spine Node (DevOps track)
> Continuous integration and delivery turn a commit into a tested, deployed release without manual steps. This is the backbone of DevOps.

> [!abstract] Spine node
> Five notes, each tested with `act` 0.2, `gitlab-ci-local` 4.76, `actionlint` 1.7, `zizmor` 1.33, Docker Engine 29 and a local registry. Learn the parts every pipeline is made of, write GitHub Actions workflows and run them locally, secure them against the attacks that actually happen, read the same pipeline in GitLab CI and Jenkins, and finish with a release that you can trace to its commit and roll back.

## Before you start

Builds on (learn these first):

- [[D01 - Git and Version Control]]
- [[D05 - Containers in Depth]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Writing Scripts]]
- [[Containers]]
- [[Patch Management]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| CI vs. delivery vs. deployment, stages, jobs, artifacts vs. caches, running pipelines locally, DORA metrics | [[CI-CD Pipeline Fundamentals]] |
| GitHub Actions: triggers, matrices, outputs, concurrency, reusable workflows, `actionlint`, `act` | [[GitHub Actions Workflows]] |
| Token permissions, SHA pinning, script injection, `pull_request_target`, OIDC, environments, `zizmor` | [[Securing CI-CD Pipelines]] |
| GitLab CI (`rules`, `needs`, `extends`, protected variables) and reading a Jenkinsfile | [[GitLab CI & Jenkins]] |
| Semantic versions, image tags and digests, release workflow with provenance, promotion and rollback | [[Building & Releasing from CI]] |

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
- Check every action and version an AI suggests: it may invent action names or use moved tags; pin real ones by SHA

## Certifications

- GitHub Actions certification
- GitLab Certified CI/CD Associate
- Certified Jenkins Engineer (concepts)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[CI-CD Pipeline Fundamentals]]: Explain the difference between continuous integration, continuous delivery and continuous deployment
1. [[GitHub Actions Workflows]]: Read and write a workflow: triggers, jobs, steps, `runs-on`, `uses` and `run`
1. [[Securing CI-CD Pipelines]]: Give every workflow and job the least `GITHUB_TOKEN` permission it needs
1. [[GitLab CI & Jenkins]]: Write a `.gitlab-ci.yml` with stages, `needs`, `rules`, a matrix, cache and artifacts
1. [[Building & Releasing from CI]]: Version releases with semantic versioning and Git tags

## Capstone task

> [!example] Scenario
> Take the service from your D05 capstone (or the demo app from these notes) and give it the pipeline a team would rely on: every pull request is checked in minutes, and pushing a version tag produces a traceable, approved release.

- [ ] A `Makefile` (or script) with `lint` and `test` targets that pass, and a CI workflow that only calls it
- [ ] CI runs on pull requests and pushes to `main`, with a version matrix, a dependency cache, `concurrency` and `timeout-minutes`, and `actionlint` is clean
- [ ] Every workflow declares `permissions:` and every third-party action is pinned to a commit SHA
- [ ] `zizmor` reports no medium or high findings
- [ ] Dependabot keeps the action pins up to date
- [ ] A release workflow, triggered by `v*.*.*` tags, reruns the tests, pushes an image tagged with the version and `sha-<commit>`, uses a protected environment, and attests build provenance
- [ ] You ran the pipeline locally with `act` or `gitlab-ci-local`, and wrote down how to roll back to the previous image digest

Done when a pull request with a failing test is blocked, and a `v1.0.0` tag produces an image whose provenance `gh attestation verify` accepts.

### Check it

Download [verify-d06.sh](/labs/verify-d06.sh) and read it before running it. It reads your project's files and runs `make lint test`, `actionlint` and `zizmor` (install both first); it pushes nothing. Run it in your project:

```bash
bash verify-d06.sh ~/myapp
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d06 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
