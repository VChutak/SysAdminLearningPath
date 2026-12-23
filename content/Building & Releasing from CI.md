---
title: "Building & Releasing from CI"
parent: "[[D06 - CI-CD]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Release pipeline"
  - "Semantic versioning"
  - "Image tagging strategy"
  - "Build provenance"
  - "Promotion"
tags: [devops, ci-cd, release, semver, containers, provenance]
category: DevOps Roadmap
verified: 2026-12-15
---

# Building & Releasing from CI

**Parent:** [[D06 - CI-CD]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The end of a pipeline is a release: a versioned, immutable artifact that you can deploy, trace back to its commit, and roll back to. This note tags a release, builds and pushes the image exactly as a release job does (against a local registry), smoke-tests it, and writes the GitHub Actions release workflow that does the same with provenance and a build attestation.

> [!abstract] What you will be able to do after this note
> - Version releases with semantic versioning and Git tags
> - Tag images so every deployment points at one exact build, and deploy by digest
> - Add OCI labels that link an image back to its commit
> - Write a tag-triggered release workflow with build cache, SBOM and provenance attestation
> - Promote one artifact through environments, and roll back by redeploying a previous digest

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **GitHub Actions certification** | Publishing packages and images, attestations, environments |
> | **GitLab CI/CD Associate** | Releases, the container registry, environments |
> | **CKAD** | Application deployment: image tags and digests in manifests |

---

## 0. Set Up a Practice Area

Use the demo project with its `Dockerfile` (from [[CI-CD Pipeline Fundamentals]]) and start a local registry, as in [[Registries, Digests & Multi-Arch Images]]:

```bash
docker run -d --name reg -p 127.0.0.1:5000:5000 registry:2
```

---

## 1. Versions: Semantic Versioning and Tags

> [!model] Mental model: build once, name it exactly, promote the same thing
> A release pipeline builds an artifact **once**, from a tagged commit, and identifies it by its **digest**, not a movable tag. That exact artifact is then promoted through environments: what you tested in staging is bit for bit what runs in production. Rolling back is simply deploying the previous digest again.

```flow
dir: right
title: One artifact through every environment
git tag v1.5.0 | triggers the release
-> build once
image sha256:ab12 | labels link it to the commit
->
staging | deploy by digest
-> promote
production | the same digest
```

**Semantic versioning** (`MAJOR.MINOR.PATCH`) tells users what a release means:

| Change | Bump | Example |
| :--- | :--- | :--- |
| Breaking change (removed API, changed config format) | MAJOR | 1.4.2 → 2.0.0 |
| New feature, backwards compatible | MINOR | 1.4.2 → 1.5.0 |
| Bug fix only | PATCH | 1.4.2 → 1.4.3 |

A release is an **annotated Git tag** on the commit that was tested:

```bash
git tag -a v1.4.0 -m "v1.4.0"
git push origin v1.4.0           # this push is what starts the release workflow
```

`git describe` shows where a commit stands relative to the last release:

```bash
git describe --tags
```

```text
v1.4.0-1-ge3187d6
```

One commit after `v1.4.0`, at commit `e3187d6`: a useful version string for builds between releases. Tools such as release-please or semantic-release can choose the next version and write the changelog from **Conventional Commits** messages (`feat:`, `fix:`, `feat!:` for breaking changes).

**Practice:**

- [ ] Tag a release with an annotated tag and read `git describe --tags` one commit later

---

## 2. Tag Images So Deployments Are Exact

| Tag | Example | Use |
| :--- | :--- | :--- |
| Version | `ci-demo:1.4.0` | Human-friendly; what release notes refer to |
| Commit | `ci-demo:sha-3ef0f21` | Every build of `main`; traces straight to the code |
| Moving | `latest`, `1.4`, `main` | Convenience for people pulling by hand. **Never** for deployments |
| Digest | `ci-demo@sha256:9f79...` | What production should reference: content-addressed, cannot change |

The release job builds once and applies the tags, with OCI labels that link the image to its source:

```bash
SHA=$(git rev-parse --short HEAD); VERSION=1.4.0
docker build --build-arg VERSION=$VERSION \
  --label org.opencontainers.image.revision=$(git rev-parse HEAD) \
  --label org.opencontainers.image.version=$VERSION \
  -t localhost:5000/ci-demo:$VERSION -t localhost:5000/ci-demo:sha-$SHA .
docker push localhost:5000/ci-demo:$VERSION
docker push localhost:5000/ci-demo:sha-$SHA
curl -s localhost:5000/v2/ci-demo/tags/list
```

```text
{"name":"ci-demo","tags":["sha-3ef0f21","1.4.0"]}
```

Both tags point at the same image. Get the digest that the deployment should use:

```bash
docker inspect --format '{{index .RepoDigests 0}}' localhost:5000/ci-demo:1.4.0
```

```text
localhost:5000/ci-demo@sha256:9f7958eee3b4de6e87b7cc4cf11998afde97f2f546e27a31d7b43c01bfa9fc84
```

Then the smoke test, the last check before anything is promoted:

```bash
docker run -d --rm --name smoke -p 127.0.0.1:8000:8000 localhost:5000/ci-demo:sha-$SHA
curl -s localhost:8000/healthz
```

```text
{"status": "ok", "version": "1.4.0"}
```

The version the app reports came from the build argument, so you can always ask a running service what it is.

**Practice:**

- [ ] Build the image with a version tag, a `sha-` tag and the two OCI labels, and push both tags to a local registry
- [ ] Smoke-test the image and confirm it reports the right version

---

## 3. The Release Workflow

`.github/workflows/release.yml`, triggered by pushing a `v*.*.*` tag. It passed `actionlint`, and `zizmor` reported nothing above low severity.

```yaml
name: release
on:
  push:
    tags: ["v*.*.*"]

permissions: {}

jobs:
  test:
    uses: ./.github/workflows/reusable-test.yml     # the same tests as CI
    with:
      python-version: "3.12"

  image:
    needs: test
    runs-on: ubuntu-latest
    timeout-minutes: 20
    environment: production                         # approval and production-only secrets
    permissions:
      contents: read
      packages: write                               # push to ghcr.io
      id-token: write                               # sign the attestation (OIDC)
      attestations: write
    env:
      IMAGE: ghcr.io/${{ github.repository }}
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
        with:
          persist-credentials: false
      - uses: docker/setup-buildx-action@b5ca514318bd6ebac0fb2aedd5d36ec1b5c232a2 # v3.10.0
      - uses: docker/login-action@74a5d142397b4f367a81961eba4e8cd7edddf772 # v3.4.0
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: ver
        env:
          REF_NAME: ${{ github.ref_name }}
        run: echo "version=${REF_NAME#v}" >> "$GITHUB_OUTPUT"
      - id: build
        uses: docker/build-push-action@263435318d21b8e681c14492fe198d362a7d2c83 # v6.18.0
        with:
          context: .
          push: true
          build-args: VERSION=${{ steps.ver.outputs.version }}
          tags: |
            ${{ env.IMAGE }}:${{ steps.ver.outputs.version }}
            ${{ env.IMAGE }}:sha-${{ github.sha }}
          cache-from: type=gha                      # reuse layers from earlier runs
          cache-to: type=gha,mode=max
          provenance: mode=max                      # how it was built (SLSA provenance)
          sbom: true                                # what is inside
      - uses: actions/attest-build-provenance@e8998f949152b193b063cb0ec769d69d929409be # v2.4.0
        with:
          subject-name: ${{ env.IMAGE }}
          subject-digest: ${{ steps.build.outputs.digest }}
          push-to-registry: true
      - env:
          DIGEST: ${{ steps.build.outputs.digest }}
        run: echo "Pushed ${IMAGE}@${DIGEST}" >> "$GITHUB_STEP_SUMMARY"
```

What each part buys you:

- **Tests run again on the tag**, so a tag on an untested commit cannot be released.
- **`cache-from/cache-to: type=gha`** stores BuildKit layer cache in the Actions cache: a release that changes one line of code rebuilds in seconds.
- **`provenance` and `sbom`** attach build metadata and a software bill of materials to the image (see [[SBOMs, Scanning & Signing Images]]).
- **The attestation** is a signed statement (since v4, `attest-build-provenance` is a thin wrapper around `actions/attest`, which GitHub recommends for new workflows; the pinned v2 above keeps working), made with the job's OIDC identity, that this digest was built by this workflow from this commit. Anyone can check it:

```bash
gh attestation verify oci://ghcr.io/my-org/ci-demo:1.4.0 --owner my-org
```

- **The digest in the summary** is what the deployment step or GitOps repository should record.

> [!warning] Not run end to end in the lab
> The local build, push, digest and smoke test above were run for real. The workflow itself needs GitHub's runners, registry and OIDC issuer, so it was checked with `actionlint` and `zizmor` but not executed.

**Practice:**

- [ ] List the tags through the registry API and get the digest
- [ ] Write `release.yml` and pass `actionlint` and `zizmor`

---

## 4. Promotion and Rollback

**Build once, promote the same digest:**

```text
commit ─> CI ─> image sha256:9f79... ─> staging (automatic) ─> production (approved)
                                         same digest            same digest
```

Never rebuild for production: a rebuild can pull a newer base image or dependency and is not the thing you tested. Promotion means changing *which digest an environment runs*: a Helm value, a Kubernetes manifest in a GitOps repository ([[D10 - GitOps and Deployment Strategies]]), or a parameter of a deployment job.

**Rollback** is the same operation pointed at the previous digest. Keep a record of what ran where (environment history in GitHub or GitLab, or the Git history of the GitOps repository), and keep old images: a registry clean-up policy that deletes last month's releases also deletes your rollback.

Database changes are the exception: a migration that drops a column cannot be rolled back by redeploying old code. Make migrations backwards compatible (expand first, contract in a later release).

**Practice:**

- [ ] Write down how you would roll back: which digest, recorded where

---

## 5. What You Will Stumble Upon at Work

- **`image: myapp:latest` in production**: two nodes pull at different times and run different code. Pin digests.
- **"Which commit is running?"** with no answer. Add the revision label and a `/version` or `/healthz` endpoint that reports it.
- **Release builds from a developer's laptop** with uncommitted changes. Releases come only from CI, from a tag.
- **Tags pushed by mistake** start a release. Protect tag patterns (`v*`) so only maintainers can create them, and gate the job with an environment approval.
- **Registry storage bills** from millions of `sha-` tags. Expire commit tags after a few weeks; keep version tags.
- **Slow image builds** because the cache is never restored. Check that `cache-from` matches what `cache-to` wrote.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What version is this build?
> ```text
> $ git describe --tags
> v1.4.0-1-ge3187d6
> ```
> It is not a release. It is one commit after tag `v1.4.0`, at commit `e3187d6` (the `g` stands for git). A pipeline can use this string as the version of builds between releases.

> [!output] Two tags were pushed. How many images does the registry hold?
> ```text
> {"name":"ci-demo","tags":["sha-3ef0f21","1.4.0"]}
> localhost:5000/ci-demo@sha256:9f7958eee3b4de6e87b7cc4cf11998afde97f2f546e27a31d7b43c01bfa9fc84
> ```
> One. Both tags point at the same manifest, whose digest is the second line. Deploy the digest: the tags can later be moved, the digest cannot.

---

## Self-Check Questions

> [!question]- 1. A release removes a configuration option. Which part of the version changes?
> MAJOR, because it is a breaking change for users.

> [!question]- 2. Why should production reference a digest instead of a tag?
> A tag can be moved to another image; a digest identifies exactly one image, so every node runs the same tested build.

> [!question]- 3. Why run the tests again in the release workflow?
> So that a tag pushed on an untested or failing commit cannot produce a release.

> [!question]- 4. What does a build provenance attestation prove?
> That a specific image digest was built by a specific workflow run from a specific commit, signed with the workflow's identity.

> [!question]- 5. What is promotion, and why not rebuild for each environment?
> Pointing the next environment at the same digest that passed the previous one. A rebuild can pick up different dependencies and is not the artifact you tested.

> [!question]- 6. What makes rollback impossible even with old images available?
> A database migration that is not backwards compatible, such as dropping a column the old code still uses.

---

## Quick Cheat Sheet

| Task | Command or setting |
| :--- | :--- |
| Tag a release | `git tag -a v1.4.0 -m v1.4.0 && git push origin v1.4.0` |
| Version between releases | `git describe --tags` |
| Link image to commit | `--label org.opencontainers.image.revision=$(git rev-parse HEAD)` |
| Tags | `X.Y.Z` and `sha-<commit>`; never deploy `latest` |
| Digest | `docker inspect --format '{{index .RepoDigests 0}}' <image>` |
| Registry tags | `curl <registry>/v2/<name>/tags/list` |
| Release trigger | `on: push: tags: ["v*.*.*"]` |
| Build cache in Actions | `cache-from: type=gha`, `cache-to: type=gha,mode=max` |
| Verify an attestation | `gh attestation verify oci://<image> --owner <org>` |

---

## Connections

- **Parent:** [[D06 - CI-CD]]
- **Before this:** [[GitLab CI & Jenkins]], [[Registries, Digests & Multi-Arch Images]], [[SBOMs, Scanning & Signing Images]]
- **Next:** [[D07 - Infrastructure as Code]]
- **Related:** [[Securing CI-CD Pipelines]] (OIDC behind the attestation), [[Patch Management]] (the same discipline for servers)
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]] (promotion by Git), [[D13 - Secrets and Supply-Chain Security]]
