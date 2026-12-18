---
title: "GitLab CI & Jenkins"
parent: "[[D06 - CI-CD]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "GitLab CI"
  - ".gitlab-ci.yml"
  - "Jenkins"
  - "Jenkinsfile"
  - "gitlab-ci-local"
tags: [devops, ci-cd, gitlab, jenkins, pipelines]
category: DevOps Roadmap
verified: 2026-12-15
---

# GitLab CI & Jenkins

**Parent:** [[D06 - CI-CD]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Many companies run GitLab (often self-hosted) or Jenkins rather than GitHub Actions. The ideas from [[CI-CD Pipeline Fundamentals]] carry over completely; the syntax and a few concepts differ. This note writes the demo project's pipeline for GitLab and runs it locally, then reads the same pipeline as a Jenkinsfile.

> [!abstract] What you will be able to do after this note
> - Write a `.gitlab-ci.yml` with stages, `needs`, `rules`, a matrix, cache and artifacts
> - Reuse configuration with `extends`, hidden jobs and `include`
> - Tell cache from artifacts in GitLab terms, and use protected variables and environments
> - Run and debug a GitLab pipeline locally with `gitlab-ci-local`
> - Read a declarative Jenkinsfile and map it to the GitHub and GitLab versions

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **GitLab Certified CI/CD Associate** | Pipeline configuration, jobs, stages, variables, artifacts, caching, environments |
> | **Certified Jenkins Engineer** | Pipelines as code, declarative syntax (concepts only here) |

---

## 0. Set Up a Practice Area

Use the demo project from [[CI-CD Pipeline Fundamentals]] and install `gitlab-ci-local` (Node.js 18 or newer):

```bash
npm install -g gitlab-ci-local       # the lab used 4.76
git remote add origin https://gitlab.example.com/lab/ci-demo.git   # it reads project info from the remote
```

It runs jobs in Docker when a job has an `image:`, or directly in your shell with `--force-shell-executor`.

---

## 1. The Same Pipeline in GitLab

> [!model] Mental model: the same pipeline, different words
> Every CI system has the same concepts: a trigger, jobs that run on a runner or agent, an order between them, files passed between jobs, and secrets. GitLab expresses them with `stages`, `needs`, `rules`, `artifacts` and `cache` in `.gitlab-ci.yml`; Jenkins with `stages` and `steps` in a Jenkinsfile. Translate the concept first, then look up the syntax.

`.gitlab-ci.yml` at the repository root:

```yaml
stages: [lint, test, package]

default:
  image: python:3.12-slim
  interruptible: true            # a newer pipeline on the branch may cancel this one

variables:
  PIP_CACHE_DIR: "$CI_PROJECT_DIR/.cache/pip"

.python:                         # hidden job: starts with a dot, never runs by itself
  cache:
    key:
      files: [requirements-dev.txt]   # a new cache when dependencies change
    paths: [.cache/pip]
  before_script:
    - pip install -q -r requirements-dev.txt

lint:
  extends: .python
  stage: lint
  script:
    - ruff check .

test:
  extends: .python
  stage: test
  needs: [lint]
  parallel:
    matrix:
      - PY: ["3.12", "3.13"]
  image: python:${PY}-slim
  script:
    - python -m pytest -q --junitxml=report.xml
  artifacts:
    when: always                 # keep the report even when tests fail
    reports:
      junit: report.xml          # shown in the merge request's test tab

package:
  stage: package
  needs: [test]
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
  script:
    - mkdir -p dist
    - tar -czf dist/app-${CI_COMMIT_SHORT_SHA}.tar.gz app/
  artifacts:
    paths: [dist/]
    expire_in: 1 week
```

| Key | Meaning |
| :--- | :--- |
| `stages:` | Order of stages. Without `needs:`, a job waits for **every** job of the previous stage |
| `needs:` | Start as soon as these jobs finish, ignoring stage order (a directed acyclic graph) |
| `rules:` | When the job is added to the pipeline. The first matching rule wins; no match means the job is left out |
| `extends:` | Merge another (usually hidden) job's keys into this one |
| `parallel: matrix:` | One job per value, named `test: [3.12]` and so on |
| `image:` | The container the job runs in (with the Docker or Kubernetes executor) |
| `interruptible:` | Allows auto-cancelling redundant pipelines when a newer commit arrives |
| `artifacts:` / `cache:` | Results to keep and pass on / speed-ups between pipelines |

Predefined variables you will use constantly: `CI_COMMIT_SHA`, `CI_COMMIT_SHORT_SHA`, `CI_COMMIT_BRANCH`, `CI_COMMIT_TAG`, `CI_DEFAULT_BRANCH`, `CI_PIPELINE_SOURCE` (`push`, `merge_request_event`, `schedule`...), `CI_PROJECT_DIR`, `CI_REGISTRY_IMAGE`.

**Practice:**

- [ ] Add a rule so `package` runs only on the default branch, and confirm with `--list` on another branch
- [ ] Add `artifacts:reports:junit` and `when: always`

---

## 2. Run It Locally

```bash
gitlab-ci-local --list
```

```text
name          description  stage    when        allow_failure  needs
lint                       lint     on_success  false
test: [3.12]               test     on_success  false          [lint]
test: [3.13]               test     on_success  false          [lint]
package                    package  on_success  false          [test]
```

`--list` also validates the file against GitLab's schema, so it catches most typos without running anything.

```bash
gitlab-ci-local                     # the whole pipeline
gitlab-ci-local test                # one job (and nothing else)
gitlab-ci-local --needs package     # a job plus everything it needs
gitlab-ci-local --variable KEY=VAL  # set a variable
```

```text
 PASS  lint
 PASS  test: [3.12]
 PASS  test: [3.13]
 PASS  package
pipeline finished in 1.7 s
```

When a test fails, the summary shows the failing lines and stops the jobs that need it:

```text
 PASS  lint
 FAIL  test: [3.12]
  > FAILED tests/test_main.py::test_add - assert 5 == 6
  >  +  where 5 = add(2, 3)
 FAIL  test: [3.13]
  > FAILED tests/test_main.py::test_add - assert 5 == 6
pipeline finished in 1.52 s
```

`package` does not appear at all: it needed `test`, which failed.

**Practice:**

- [ ] Write the `.gitlab-ci.yml` above for your project and validate it with `gitlab-ci-local --list`
- [ ] Run the pipeline locally and make a test fail on purpose; note which jobs are skipped

---

## 3. Rules: When Does a Job Run?

```yaml
deploy-staging:
  stage: deploy
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: never                         # not for merge requests
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
      changes: [app/**/*, Dockerfile]     # only when the app changed
    - when: manual                        # anything else: a play button
      allow_failure: true
  script: ./deploy.sh staging
  environment:
    name: staging
    url: https://staging.example.com
```

Avoid duplicate pipelines (one for the push, one for the merge request) with a top-level `workflow: rules:` block, or start from GitLab's `Workflows/MergeRequest-Pipelines.gitlab-ci.yml` template.

---

## 4. Reuse: `extends`, Anchors and `include`

```yaml
include:
  - project: platform/ci-templates       # shared templates in another project
    ref: v3.2.0                          # pin to a tag or commit, like actions
    file: /python.yml
  - template: Jobs/SAST.gitlab-ci.yml    # GitLab's built-in templates
  - component: $CI_SERVER_FQDN/my-org/components/trivy@1.4.0   # CI/CD catalog components
```

`extends:` merges hashes deeply and is easier to read than YAML anchors (`&name` / `*name`). CI/CD components are GitLab's answer to reusable actions: versioned, with typed inputs, published in a catalog.

**Practice:**

- [ ] Move the shared setup into a hidden job and use `extends:`

---

## 5. Variables, Secrets and Environments

- **CI/CD variables** are set under **Settings → CI/CD → Variables**. Mark secrets **Masked** (hidden in logs) and **Protected** (only available to protected branches and tags, so a feature branch cannot read the production password).
- **Environments** (`environment: name: production`) record deployments, show what is running where, can be **protected** so only certain roles can deploy, and can require approvals.
- **ID tokens** (`id_tokens:` in a job) give OIDC tokens for cloud federation, the same idea as GitHub's `id-token: write` (see [[Securing CI-CD Pipelines]]).
- **Runners** are registered to an instance, group or project. Shared runners on GitLab.com are ephemeral; self-hosted ones with the shell executor keep state between jobs, so prefer the Docker or Kubernetes executor.

---

## 6. Jenkins: Reading a Jenkinsfile

Jenkins is a self-hosted Java server with a huge plugin ecosystem. Modern Jenkins jobs keep the pipeline in a `Jenkinsfile` in the repository. The demo pipeline in declarative syntax:

> [!warning] Not run in the lab
> This Jenkinsfile was written for comparison and has not been executed, because the lab has no Jenkins server. The structure follows the declarative pipeline documentation; check it on a real controller before relying on it.

```groovy
pipeline {
  agent { docker { image 'python:3.12-slim' } }
  options {
    timeout(time: 10, unit: 'MINUTES')
    disableConcurrentBuilds(abortPrevious: true)
  }
  stages {
    stage('Install') { steps { sh 'pip install -q -r requirements-dev.txt' } }
    stage('Lint')    { steps { sh 'ruff check .' } }
    stage('Test') {
      steps { sh 'python -m pytest -q --junitxml=report.xml' }
      post  { always { junit 'report.xml' } }
    }
    stage('Package') {
      when { branch 'main' }
      steps {
        sh 'mkdir -p dist && tar -czf dist/app-${GIT_COMMIT}.tar.gz app/'
        archiveArtifacts artifacts: 'dist/*.tar.gz'
      }
    }
  }
}
```

| Concept | GitHub Actions | GitLab CI | Jenkins |
| :--- | :--- | :--- | :--- |
| File | `.github/workflows/*.yml` | `.gitlab-ci.yml` | `Jenkinsfile` |
| Where it runs | `runs-on` | `image`, runner tags | `agent` |
| Unit of work | job, step | job, script line | stage, step |
| Order | `needs` | `stages`, `needs` | stage order, `parallel` |
| Condition | `if:` | `rules:` | `when { }` |
| Keep a result | upload-artifact | `artifacts:` | `archiveArtifacts` |
| Test report | third-party action | `artifacts:reports:junit` | `junit` step |
| Secrets | secrets, environments | protected, masked variables | Credentials plugin, `withCredentials` |
| Manual approval | environment reviewers | `when: manual`, protected environments | `input` step |

What makes Jenkins work different: plugins must be patched and are a frequent source of vulnerabilities, the controller itself is a server you operate and back up, and old installations are full of jobs configured by clicking in the web UI instead of in a Jenkinsfile. When you inherit one, move jobs into Jenkinsfiles first.

**Practice:**

- [ ] Translate your GitHub workflow into GitLab syntax, then into a Jenkinsfile, using the comparison table

---

## 7. What You Will Stumble Upon at Work

- **`This job is stuck because you don't have any active runners`**: no runner matches the job's tags, or shared runners are disabled for the project.
- **Jobs not appearing**: no `rules:` entry matched. Check `CI_PIPELINE_SOURCE`, and test with `gitlab-ci-local --list`.
- **Two pipelines per push** (branch and merge request). Add `workflow: rules:`.
- **A protected variable that is empty**: the branch is not protected.
- **Huge caches** uploaded after every job slow pipelines down. Use `cache: policy: pull` in jobs that only read the cache.
- **Jenkins plugin upgrade hell**: one plugin needs a newer core, which breaks another plugin. Keep a plugin list in version control (for example `plugins.txt` for the official Docker image) and upgrade on a test controller first.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The pipeline has four jobs but only three appear in the result. Why?
> ```text
>  PASS  lint
>  FAIL  test: [3.12]
>   > FAILED tests/test_main.py::test_add - assert 5 == 6
>  FAIL  test: [3.13]
> pipeline finished in 1.52 s
> ```
> `package` has `needs: [test]`. Both matrix jobs of `test` failed, so `package` never started. That is the intended behaviour: a failed test must stop packaging.

> [!output] `gitlab-ci-local` printed this before running anything. Is the pipeline broken?
> ```text
> Unable to retrieve default remote branch, falling back to `main`.
> ```
> No. The local clone has no `origin/HEAD`, so the tool assumes `main` as `CI_DEFAULT_BRANCH`. Fix it with `git remote set-head origin main` (after a fetch) if your default branch has a different name, or rules that compare with `CI_DEFAULT_BRANCH` will behave differently.

---

## Self-Check Questions

> [!question]- 1. What changes when a GitLab job has `needs:`?
> It starts as soon as the listed jobs finish, instead of waiting for every job in the previous stage.

> [!question]- 2. A job has `rules:` and none of them match. What happens?
> The job is not added to the pipeline at all.

> [!question]- 3. What is a hidden job, and how do you use it?
> A job whose name starts with a dot. It never runs; other jobs reuse its keys with `extends:`.

> [!question]- 4. Why mark a deployment password variable as Protected?
> So only pipelines on protected branches or tags can read it. A feature branch, or a merge request from anyone with push access, cannot.

> [!question]- 5. What are the Jenkins equivalents of `rules:` and `artifacts:`?
> `when { }` on a stage, and the `archiveArtifacts` step.

> [!question]- 6. Why is `artifacts: when: always` useful for test reports?
> By default artifacts are kept only for successful jobs. The report is most useful when tests fail.

---

## Quick Cheat Sheet

| Task | GitLab |
| :--- | :--- |
| Validate and list | `gitlab-ci-local --list` |
| Run locally | `gitlab-ci-local [job]` |
| Order | `stages:`, `needs:` |
| Condition | `rules: - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH` |
| Matrix | `parallel: matrix: - PY: ["3.12", "3.13"]` |
| Reuse | hidden `.job`, `extends:`, `include:` |
| Cache by lock file | `cache: key: files: [requirements.txt]` |
| Keep results | `artifacts: paths:`, `reports: junit:` |
| Manual job | `when: manual` |
| Secrets | Masked and Protected CI/CD variables |

---

## Connections

- **Parent:** [[D06 - CI-CD]]
- **Before this:** [[CI-CD Pipeline Fundamentals]], [[GitHub Actions Workflows]], [[Securing CI-CD Pipelines]]
- **Next:** [[Building & Releasing from CI]]
- **Related:** [[Git for Sysadmins]], [[Writing Scripts]]
- **Where this leads:** [[D07 - Infrastructure as Code]] (Terraform pipelines in GitLab), [[D08 - Config Management at Scale]] (Ansible from CI)
