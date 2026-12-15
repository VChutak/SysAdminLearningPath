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
verified: 2026-12-15
outcome: "Use Git daily and in teams: branches, rebases, reviews, recovering lost work, and the workflows that CI/CD and GitOps build on."
---

# D01 - Git and Version Control

**Parent:** [[DevOps Roadmap]] | **Next:** [[D02 - Programming for Ops]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> Everything in DevOps lives in Git: application code, pipelines, infrastructure and cluster state. This spine goes from daily Git use to the workflows teams use to change production safely.

> [!abstract] Spine node
> [[Git for Sysadmins]] (in the Linux track) is the starting point: commits, `log`, `diff`, `blame`, `revert`, branches, conflicts and remotes. The five notes below build on it, in reading order: working as a team through pull requests, fixing and recovering history, naming releases, keeping authorship and secrets under control, and organising repositories and parallel work.

## Before you start

Builds on (learn these first):

- [[17 - Shell Programming]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Git for Sysadmins]]
- [[Writing Scripts]]
- [[SSH & Tunneling]]
- [[Vim]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Commits, branches, merges, remotes, reading history (`log`, `blame`) | [[Git for Sysadmins]] |
| Trunk-based development, GitFlow and why most teams left it, pull requests, code review, protecting `main` | [[Branching Workflows & Pull Requests]] |
| Rebase, `reset` modes, `reflog`, cherry-pick, reverting merges, `bisect` | [[Rewriting History & Recovering Work]] |
| Commit messages, Conventional Commits, semantic versioning, tags, changelogs | [[Commit Conventions, Tags & Releases]] |
| Signed commits (SSH signing), pre-commit hooks, secret scanning (`gitleaks`), leaked-secret response | [[Signed Commits & Secret Scanning]] |
| Worktrees (how AI agents work in parallel), monorepo vs polyrepo, submodules, sparse checkout, LFS | [[Worktrees & Repository Layout]] |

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

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Branching Workflows & Pull Requests]]: Explain **trunk-based development** and why most teams moved away from GitFlow
1. [[Rewriting History & Recovering Work]]: Clean up a branch before review with **`rebase -i`**, `--fixup` and `--autosquash`
1. [[Commit Conventions, Tags & Releases]]: Write good commit messages: a short subject, a body that explains **why**
1. [[Signed Commits & Secret Scanning]]: Sign commits and tags with your **SSH key**, and verify signatures with an **allowed signers** file
1. [[Worktrees & Repository Layout]]: Check out several branches at once with **`git worktree`**, and clean worktrees up

## Capstone task

> [!example] Scenario
> Your team is moving its nginx and Ansible configuration from a shared folder into Git. Set the repository up the way a team should run it, then prove the safety nets work.

Use a bare repository as the server (or a private repository on GitHub or GitLab) and two clones as two people.

- [ ] Create the repository with a `.gitignore`, a `CODEOWNERS` file and a `.pre-commit-config.yaml` with the standard hooks and gitleaks; run `pre-commit install` in both clones
- [ ] Turn on SSH commit signing in one clone and verify the signatures with an allowed signers file (`%G?` shows `G`)
- [ ] Make two changes as short-lived branches; merge one as a squash merge with a Conventional Commits title, and get the other's push rejected and fix it with `git pull --rebase`
- [ ] Rebase a pushed feature branch and update it with `--force-with-lease --force-if-includes`
- [ ] Tag `v1.0.0` (annotated), make a `fix:` and a `feat:` change, tag the next version you choose, and generate the changelog between the two tags
- [ ] Commit a fake token with `--no-verify`, find it with `gitleaks git .`, and write down the response steps in the right order
- [ ] Break a setting on purpose a few commits back and find the commit with `git bisect run`
- [ ] "Lose" a commit with `reset --hard` and recover it from the reflog
- [ ] Do an urgent fix in a second worktree without touching your unfinished branch

Done when every safety net has fired at least once (hook, rejected push, lease refusal, gitleaks finding) and you can explain what each one protects against.

### Check it

Download [verify-d01.sh](/labs/verify-d01.sh) and read it before running it. It only reads the repository. Run it on the lab machine:

```bash
bash verify-d01.sh ~/capstone/alice
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d01 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
