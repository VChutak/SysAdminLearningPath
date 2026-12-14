---
title: "D01 - Git and Version Control"
parent: "[[DevOps Roadmap]]"
order: 101
status: core-concept
track: devops
requires:
  - "[[17 - Shell Programming]]"
tags: [devops, roadmap]
category: DevOps Roadmap
---

# D01 - Git and Version Control

**Parent:** [[DevOps Roadmap]] | **Next:** [[D02 - Programming for Ops]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> Everything in DevOps lives in Git: application code, pipelines, infrastructure and cluster state. This spine goes from daily Git use to the workflows teams use to change production safely.

## Before you start

Builds on (learn these first):

- [[17 - Shell Programming]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Writing Scripts]]
- [[SSH & Tunneling]]
- [[Vim]]

## What this spine will cover

- Commits, branches, merges and rebases, and reading history (`log`, `blame`, `bisect`)
- Remotes, pull requests and code review
- Trunk-based development with short-lived branches (GitFlow and why most teams left it)
- Undoing mistakes: `revert`, `reset`, `reflog`
- Conventional commits, tags and semantic versioning
- Signed commits (SSH signing), pre-commit hooks and secret scanning (`gitleaks`)
- Worktrees: several branches checked out at once (how AI agents work in parallel)
- Monorepo vs polyrepo

## Using AI here

Where it helps:

- Drafting commit messages and pull request descriptions from the diff
- A first review pass on a pull request before a human reviews it
- Explaining an unfamiliar history: what a range of commits changed and why
- Untangling merge conflicts and `rebase` mistakes, step by step

Keep it safe:

- Review an AI-written diff like any contributor's: read every line before you merge
- Let agents work on their own branch or worktree and open a pull request; never let them push to `main` or force-push
- Run secret scanning in a hook and in CI: assistants copy keys from context into files
- Keep attribution trailers (`Co-Authored-By`) so history shows what an AI wrote

## Certifications

- No dedicated exam; tested inside every CI/CD and GitOps certification

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
