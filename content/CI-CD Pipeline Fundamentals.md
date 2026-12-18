---
title: "CI-CD Pipeline Fundamentals"
parent: "[[D06 - CI-CD]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "CI/CD"
  - "Continuous integration"
  - "Continuous delivery"
  - "Pipeline"
  - "DORA metrics"
tags: [devops, ci-cd, pipelines, automation, dora]
category: DevOps Roadmap
verified: 2026-12-15
---

# CI-CD Pipeline Fundamentals

**Parent:** [[D06 - CI-CD]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A pipeline is a script that runs on someone else's machine every time you push. Every CI system (GitHub Actions, GitLab CI, Jenkins, and the rest) is built from the same few parts: a trigger, jobs, steps, artifacts and caches. Learn those parts once and each new system is mostly new syntax. This note builds a small Python service's pipeline from the commands you already run by hand, and runs it locally.

> [!abstract] What you will be able to do after this note
> - Explain the difference between continuous integration, continuous delivery and continuous deployment
> - Lay out a pipeline as stages, jobs and steps, and decide what runs in parallel
> - Keep the real commands in a `Makefile` so the pipeline and your laptop run the same thing
> - Tell an **artifact** (a result you keep) from a **cache** (a speed-up you can lose)
> - Run a pipeline locally before you push, with `act` and `gitlab-ci-local`
> - Measure delivery with the four DORA metrics

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **GitHub Actions certification** | Author and maintain workflows: triggers, jobs, runners |
> | **GitLab CI/CD Associate** | Pipeline structure: stages, jobs, artifacts, caching |
> | **CompTIA Linux+ (XK0-006)** | **4.x** Automation and orchestration: CI/CD concepts |

---

## 0. Set Up a Practice Area

Everything here was run on the lab machine with Docker Engine, Python 3.12, `act` 0.2 and `gitlab-ci-local` 4. Create a small project:

```bash
mkdir -p ~/ci-demo/app ~/ci-demo/tests && cd ~/ci-demo && git init -b main
python3 -m venv .venv && . .venv/bin/activate
printf 'pytest==8.3.4\nruff==0.8.4\n' > requirements-dev.txt
pip install -r requirements-dev.txt
```

`app/main.py` holds a function `add()` and a tiny HTTP server with a `/healthz` endpoint; `tests/test_main.py` tests `add()`. Any small project of your own works the same way.

---

## 1. CI, CD and CD

| Term | What happens automatically | Who presses the button for production |
| :--- | :--- | :--- |
| **Continuous integration (CI)** | Every push is built and tested; broken changes are caught within minutes | Not applicable |
| **Continuous delivery** | Every change that passes is packaged and **ready** to release | A person approves the release |
| **Continuous deployment** | Every change that passes goes to production | Nobody: the pipeline does |

Most teams run continuous delivery: the pipeline does everything, and production needs one approval. The point of all three is small, frequent changes. A release of ten commits is easy to understand and roll back; a release of three hundred is not.

---

## 2. The Parts of Every Pipeline

> [!model] Mental model: a pipeline is a recipe of clean rooms
> Each job runs in a fresh, empty machine, does one thing, and leaves behind only what it explicitly saves (artifacts). Jobs run side by side unless one needs another's result. The outcome is a single tested artifact, usually an image, that moves unchanged from staging to production, so what you tested is exactly what you ship.

| Part | Meaning | GitHub Actions | GitLab CI |
| :--- | :--- | :--- | :--- |
| **Trigger** | What starts a run | `on: push`, `pull_request`, `schedule`, `workflow_dispatch` | Pushes, merge requests, schedules; filtered by `rules:` |
| **Pipeline** | One run for one commit | A workflow run | A pipeline |
| **Stage** | A group that must finish before the next starts | Expressed with `needs:` | `stages:` |
| **Job** | A unit that runs on one machine (runner), in a fresh environment | `jobs.<id>` | A top-level key |
| **Step** | One command or action inside a job | `steps:` | Lines in `script:` |
| **Runner** | The machine or container that runs a job | `runs-on:` | Tags, `image:` |
| **Artifact** | A file a job produces that you keep | `actions/upload-artifact` | `artifacts:` |
| **Cache** | Files reused between runs only to save time | `actions/cache`, setup actions' `cache:` | `cache:` |

Two facts shape every design decision:

- **Each job starts clean.** Nothing from one job exists in the next unless you pass it as an artifact. That is a feature: no hidden state from yesterday's run.
- **Jobs run in parallel unless you say otherwise.** Order them with `needs:` (or GitLab `stages:`) only where one really depends on another.

A typical layout:

```flow
title: A typical pipeline: build once, deploy the same image everywhere
push or pull request | trigger
->
lint and test | run in parallel, test as a matrix: 3.12, 3.13
-> both pass
build image | once, tagged with the commit
->
scan, then push | to the registry
->
deploy staging | automatic
-> approval
deploy production | the same image digest
```

Lint and test run at the same time because neither needs the other. The image is built once, and that exact image is scanned, pushed and deployed everywhere: **build once, deploy many**.

**Practice:**

- [ ] Draw your project's pipeline: what can run in parallel, what must wait

---

## 3. Keep the Commands in the Repository, Not in the YAML

The pipeline file should say *when* and *where*; the *how* belongs in a script or `Makefile` that you can run on your laptop:

```make
.PHONY: lint test build
lint:
	ruff check .
test:
	python -m pytest -q
build:
	docker build -t ci-demo:$${VERSION:-dev} --build-arg VERSION=$${VERSION:-dev} .
```

```bash
make lint test
```

```text
ruff check .
All checks passed!
python -m pytest -q
.                                                                        [100%]
1 passed in 0.03s
```

Then the pipeline steps are just `make lint` and `make test`. Benefits:

- A failure in CI can be reproduced locally with the same command
- Moving from GitHub to GitLab (or back) means rewriting the trigger file, not the build
- The YAML stays short enough to review

> [!warning] Fast feedback first
> Order work so the cheapest checks fail first: lint (seconds), unit tests (seconds to minutes), then image builds, integration tests and scans. A developer should know within five minutes that a push is broken. If the main pipeline takes 40 minutes, people stop waiting for it.

**Practice:**

- [ ] Create the demo project and run `make lint test` locally
- [ ] Write a GitHub workflow or GitLab file whose steps only call `make`
- [ ] Break a test on purpose and watch the pipeline fail at the right step

---

## 4. Artifacts vs. Caches

| | Artifact | Cache |
| :--- | :--- | :--- |
| Purpose | Keep a **result**: a test report, a built package, a binary | Save **time**: downloaded dependencies |
| If it is missing | The pipeline is wrong | The pipeline is slower |
| Passed between | Jobs of the same run, and to people (download) | Runs (yesterday's run helps today's) |
| Keyed by | The run | A hash of the lock file, for example `requirements-dev.txt` |

Never put something in a cache that the next job *needs* to be correct, and never trust a cache to be clean. A cache key built from the dependency file means a changed dependency gets a fresh cache.

**Practice:**

- [ ] Add a cache keyed by your dependency file, and an artifact (the test report)

---

## 5. Run the Pipeline Before You Push

Waiting for a remote runner to tell you about a YAML typo is slow. Two tools run pipelines on your machine with Docker:

**GitHub Actions with `act`** (from [nektos/act](https://github.com/nektos/act); the output below has its status icons removed):

```bash
act push -W .github/workflows/local.yml
```

```text
[local/test-1] Matrix: map[python:3.12]
[local/test-1]   Success - Main ruff check .
[local/test-1]   | 1 passed in 0.03s
[local/test-1]   Success - Main python -m pytest -q
[local/test-1] Job succeeded
[local/test-2]   | ref=refs/heads/main sha=95b00a9 python=Python 3.13.18
[local/test-2] Job succeeded
```

**GitLab CI with `gitlab-ci-local`:**

```bash
gitlab-ci-local --list       # what would run
gitlab-ci-local              # run it
```

```text
name          description  stage    when        allow_failure  needs
lint                       lint     on_success  false
test: [3.12]               test     on_success  false          [lint]
test: [3.13]               test     on_success  false          [lint]
package                    package  on_success  false          [test]

 PASS  lint
 PASS  test: [3.12]
 PASS  test: [3.13]
 PASS  package
pipeline finished in 1.7 s
```

> [!warning] Local runs are close, not identical
> `act` runs `run:` steps in a container job with `sh` unless you set `defaults: run: shell: bash`, and its images lack tools that GitHub's hosted runners include. In the lab, `${GITHUB_SHA::7}` failed with `Bad substitution` until the shell was set to bash. Secrets, OIDC, caches and the `GITHUB_TOKEN` do not exist locally. Use local runs to catch syntax and logic errors; the remote run is still the real test.

Also lint the files themselves: `actionlint` for GitHub workflows (see [[GitHub Actions Workflows]]); `gitlab-ci-local --list` validates GitLab files against the schema.

**Practice:**

- [ ] Run it locally with `act` or `gitlab-ci-local`

---

## 6. Measure Delivery: the DORA Metrics

The DevOps Research and Assessment program found four measures that separate high-performing teams from the rest:

| Metric | Question | Throughput or stability |
| :--- | :--- | :--- |
| **Deployment frequency** | How often do we release to production? | Throughput |
| **Lead time for changes** | How long from commit to running in production? | Throughput |
| **Change failure rate** | What share of releases cause a failure that needs a fix or rollback? | Stability |
| **Time to restore service** | How long to recover from a failed release? | Stability |

The finding that matters: speed and stability rise *together*. Teams that deploy small changes often also break things less and recover faster. A pipeline is how you get there. Track the numbers for your own team over time rather than comparing with other companies.

**Practice:**

- [ ] Write down your team's (or your own project's) four DORA numbers, even if rough

---

## 7. What You Will Stumble Upon at Work

- **"It passes on my machine"**: the runner has a different tool version. Pin versions in the pipeline (Python, Node, tools) and in lock files.
- **Flaky tests** that fail one run in ten. People learn to press "re-run" and ignore red. Quarantine and fix them; a red pipeline must mean something.
- **A pipeline nobody understands**, 900 lines of YAML with logic in shell one-liners. Move the logic into scripts in the repository.
- **Secrets printed in logs** by `set -x` or a debug step. CI systems mask known secrets, but not values derived from them.
- **Long queues** on shared runners at 10:00. Cancel superseded runs (`concurrency` in GitHub Actions, `interruptible` in GitLab).
- **Jenkins servers** that grew for ten years with jobs configured by clicking. The modern fix is the same: a pipeline file in each repository (see [[GitLab CI & Jenkins]]).

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The same workflow passes on GitHub but `act` fails at this step. Why?
> ```text
> [local/test-1]   | /var/run/act/workflow/4.sh: 2: Bad substitution
> [local/test-1]   Failure - Main Show where we are
> ```
> The step used a bash-only expansion (`${GITHUB_SHA::7}`), and `act` ran it with `sh`, which does not support it. Set `defaults: run: shell: bash` in the workflow (or `shell: bash` on the step) so both environments use the same shell.

> [!output] `gitlab-ci-local --list` shows this. Which jobs run at the same time?
> ```text
> name          stage    needs
> lint          lint
> test: [3.12]  test     [lint]
> test: [3.13]  test     [lint]
> package       package  [test]
> ```
> The two `test` jobs, generated by a `parallel: matrix`, run at the same time after `lint` finishes. `package` waits for both of them.

---

## Self-Check Questions

> [!question]- 1. What is the difference between continuous delivery and continuous deployment?
> In continuous delivery every passing change is ready to release and a person approves production. In continuous deployment every passing change goes to production automatically.

> [!question]- 2. Why put the build commands in a `Makefile` instead of the pipeline file?
> So you can run exactly the same commands locally, reproduce CI failures, keep the YAML short, and switch CI systems without rewriting the build.

> [!question]- 3. A job needs the wheel file that the previous job built. Artifact or cache?
> Artifact. The job is wrong without it. A cache can be missing or stale at any time.

> [!question]- 4. Why should lint run before integration tests?
> Cheap, fast checks first give feedback in seconds and save runner time when a change is obviously broken.

> [!question]- 5. What does "build once, deploy many" mean?
> One image (one digest) is built per change, and that same artifact is tested, promoted to staging and to production. Nothing is rebuilt per environment.

> [!question]- 6. Name the four DORA metrics.
> Deployment frequency, lead time for changes, change failure rate, and time to restore service.

---

## Quick Cheat Sheet

| Task | Command or idea |
| :--- | :--- |
| Run the checks locally | `make lint test` |
| Run a GitHub workflow locally | `act push -W .github/workflows/ci.yml` |
| List a GitLab pipeline | `gitlab-ci-local --list` |
| Run a GitLab pipeline locally | `gitlab-ci-local` |
| Lint GitHub workflows | `actionlint` |
| Order | Lint, unit tests, build, scan, push, deploy |
| Pass a result to a later job | Artifact |
| Speed up dependency installs | Cache keyed by the lock file |

---

## Connections

- **Parent:** [[D06 - CI-CD]]
- **Before this:** [[Git for Sysadmins]], [[Writing Scripts]], [[Dockerfiles, Layers & BuildKit]]
- **Next:** [[GitHub Actions Workflows]]
- **Related:** [[GitLab CI & Jenkins]], [[Compose & Dev Containers]] (the same environment locally and in CI)
- **Where this leads:** [[D07 - Infrastructure as Code]] (pipelines that plan and apply), [[D10 - GitOps and Deployment Strategies]]
