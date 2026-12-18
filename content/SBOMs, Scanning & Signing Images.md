---
title: "SBOMs, Scanning & Signing Images"
parent: "[[D05 - Containers in Depth]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "SBOM"
  - "Image scanning"
  - "Trivy"
  - "Syft"
  - "cosign"
  - "Image signing"
tags: [devops, containers, sbom, trivy, syft, cosign, sigstore, supply-chain]
category: DevOps Roadmap
verified: 2026-12-15
---

# SBOMs, Scanning & Signing Images

**Parent:** [[D05 - Containers in Depth]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Three questions about any image you run: what is inside it, does any of it have known vulnerabilities, and did it really come from your build? A **software bill of materials** (SBOM) answers the first, a **scanner** the second, and a **signature** the third. This note produces all three for the lab images with Syft, Trivy and cosign, and shows how to read a scanner report without panicking or ignoring it.

> [!abstract] What you will be able to do after this note
> - Generate an SBOM in SPDX or CycloneDX format and know what it is used for
> - Scan an image or an SBOM with Trivy, filter by severity and fix status, and fail a CI job on the right findings
> - Decide what to do with a finding: rebuild, upgrade, accept, or ignore with a reason
> - Sign an image with cosign, verify it, and attach an SBOM as a signed attestation
> - Explain keyless signing, provenance and SLSA at a high level

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **2.6** Containers; **3.5** Cryptography (signatures, keys) |
> | **CKS** | Supply chain security: SBOMs, image scanning, signing, allowed registries |
> | **DevOps and platform roles** | Security gates in CI, answering "are we affected by CVE-X?" across all images |

---

## 0. Set Up a Practice Area

The tools are single binaries and also ship as container images; the lab used the images:

```bash
docker pull anchore/syft:latest          # SBOM generator
docker pull aquasec/trivy:latest         # scanner (also: anchore/grype)
docker pull gcr.io/projectsigstore/cosign:v2.5.0
docker save lab/good -o good.tar         # scan saved images, or pass the image name with the Docker socket mounted
```

Lab versions: Syft 1.57, Trivy 0.77, cosign 2.5. Images `lab/good` (Python on `python:3.13-slim`) and `lab/hello` (Go on distroless) come from [[Dockerfiles, Layers & BuildKit]]; the registry on `localhost:5000` from [[Registries, Digests & Multi-Arch Images]].

---

## 1. SBOMs: What Is Inside

> [!model] Mental model: an ingredients list, a recall check and a seal
> An **SBOM** lists every package and version inside an image, like an ingredients label. A scanner compares that list with vulnerability databases, like checking ingredients against recalls, so you can rescan old images when new vulnerabilities appear. A **signature** is the seal: it proves which identity built the image and that it has not changed since.

```flow
dir: right
title: Supply-chain checks on one image
image | built in CI
-> syft or trivy
SBOM | packages and versions
-> scan
findings | by severity, fixable or not
-> cosign sign
signed image | verified before deploy
```

```bash
syft docker-archive:good.tar -o table
# NAME          VERSION                 TYPE
# adduser       3.152                   deb
# apt           3.0.4                   deb
# openssl       3.5.9-1~deb13u1         deb
# python        3.13.18                 binary
# requests      2.32.3                  python
# ... 95 packages in total

syft docker-archive:good.tar -o spdx-json=good.spdx.json -o cyclonedx-json=good.cdx.json
```

Syft found the Debian packages (from dpkg's database), the Python interpreter (by reading the binary) and the pip packages (from their metadata). The two output formats are both standards: **SPDX** (Linux Foundation, ISO/IEC 5962) and **CycloneDX** (OWASP). Use whichever your tools accept; CycloneDX is common in security tooling, SPDX in licence compliance.

What an SBOM is for:

- **"Are we affected?"** When the next big vulnerability lands (Log4Shell, the xz backdoor), you search stored SBOMs instead of pulling and unpacking hundreds of images.
- **Rescanning later.** A scan is a snapshot; new CVEs are published every day. Rescanning an SBOM takes seconds and needs no image.
- **Licences**: which open-source licences ship in the product.
- **Customers and regulation**: US federal suppliers must provide SBOMs, and the EU Cyber Resilience Act requires manufacturers to keep them from 2027.

`docker buildx build --sbom=true` (or `--attest type=sbom`) makes BuildKit generate an SBOM and attach it to the image in the registry.

**Practice:**

- [ ] Generate SPDX and CycloneDX SBOMs for one of your images and find your own dependencies in them

---

## 2. Scanning for Known Vulnerabilities

```bash
trivy image --input good.tar
```

Trivy downloads its vulnerability database (from GitHub's container registry, refreshed every few hours), matches every package and version against it, and reports **CVEs** (Common Vulnerabilities and Exposures). Summary of the lab image, as JSON processed with `jq`:

```bash
trivy image -q --input good.tar --format json -o good.trivy.json
jq -r '.Results[] | "\(.Target) \(.Class) \((.Vulnerabilities // []) | length)"' good.trivy.json
# good.tar (debian 13.8) os-pkgs  254
# Python                 lang-pkgs 10
jq -r '[.Results[].Vulnerabilities[]? | .Status] | group_by(.) | map("\(.[0]) \(length)") | .[]' good.trivy.json
# affected      188       <- no fixed version exists yet
# fix_deferred    8       <- the distribution decided not to fix (yet)
# fixed          68       <- a fixed version exists: you can act on these
```

264 findings sounds alarming. Read it in layers:

| Question | Lab answer |
| :--- | :--- |
| How many can be fixed today? | 68: rebuilding on a newer base image and updating pinned Python packages clears most |
| Which are in my own dependencies? | 10 in Python packages: `requests 2.32.3` has CVE-2024-47081 (fixed in 2.32.4), and `urllib3` and `setuptools` have HIGH findings with fixes |
| Is the vulnerable code reachable? | Usually unknown to the scanner; a flaw in `tar` hardly matters in an image that never runs `tar` |
| Is it in a package the app does not need? | `apt`, `perl-base`, `login`: removing them (distroless) removes the findings |

The Go image on distroless had 4 OS findings (`ca-certificates`, `tzdata`) and 20 in `stdlib v1.25.14`: the Go standard library compiled into the binary. Go 1.25 was no longer supported, so the fix is to build with a supported Go release. A scanner finds this only because Go embeds its version and module list in the binary.

> [!tip] Images age without changing
> The same image gets more findings every week, because new CVEs are published against old packages. Rebuild images regularly (weekly, and when the base image updates) even if your code has not changed, and redeploy.

### Gating CI

```bash
trivy image --input good.tar --ignore-unfixed --severity HIGH,CRITICAL --exit-code 1
echo $?     # 1: there are fixable HIGH or CRITICAL findings, fail the build
```

Sensible gates fail on **fixable** HIGH and CRITICAL findings, not on everything: a gate that is always red gets switched off. Accept specific findings with a reason and an expiry date in `.trivyignore` (or a VEX document, which states formally that a product is "not affected" and why).

Scanning the SBOM instead of the image gives the same matches without the image:

```bash
trivy sbom good.cdx.json --format json | jq '[.Results[].Vulnerabilities[]?] | length'
# 38
```

The number differs from the image scan (38 versus 264) because Trivy uses different detection for an SBOM it did not generate itself; for a full picture, scan the image, and use SBOM rescans as a fast check.

Other scanners: Grype (Anchore), Docker Scout, the scanning built into registries (Harbor uses Trivy, ECR, Artifact Registry, GitHub). Results differ between scanners because databases differ; pick one and be consistent.

Trivy also scans filesystems, Git repositories, Kubernetes clusters, IaC files for misconfigurations, and secrets: `trivy fs --scanners vuln,secret,misconfig .`

**Practice:**

- [ ] Scan the image with Trivy and split the findings by `Status` and `Class`
- [ ] Rebuild on the newest base image and update one dependency; scan again and compare
- [ ] Scan a distroless image and a full image of the same app and compare counts
- [ ] Add a Trivy step to a CI pipeline that fails only on fixable HIGH and CRITICAL findings

---

## 3. Signing Images with cosign

A digest proves the content has not changed; it does not prove **who** built it. A signature does. cosign (part of the Sigstore project) stores signatures in the registry next to the image.

```bash
cosign generate-key-pair                         # cosign.key (encrypted with a password) and cosign.pub
cosign sign --key cosign.key localhost:5000/hello@sha256:93e6568a...
cosign verify --key cosign.pub localhost:5000/hello:2.0
# Verification for localhost:5000/hello:2.0 --
# The following checks were performed on each of these signatures:
#   - The cosign claims were validated
#   - The signatures were verified against the specified public key
curl -s localhost:5000/v2/hello/tags/list
# {"name":"hello","tags":["1.0","2.0","sha256-93e6568a....sig"]}    <- the signature is stored as a tag
```

Always sign by **digest**: signing a tag signs whatever the tag points to at that moment. Now replace the image behind the tag:

```bash
docker tag lab/hello localhost:5000/hello:2.0 && docker push localhost:5000/hello:2.0
cosign verify --key cosign.pub localhost:5000/hello:2.0
# Error: no signatures found
```

The new content has a new digest, and no signature exists for it. A cluster that only runs verified images would refuse it.

(The lab registry used plain HTTP and no transparency log, so the commands also had `--allow-http-registry`, `--tlog-upload=false` and `--insecure-ignore-tlog=true`. Do not use those against real registries.)

### Keyless signing

Managing a long-lived private key is itself a risk. With **keyless** signing, cosign gets a short-lived certificate from Sigstore's CA (Fulcio) based on an OIDC identity, typically the CI job's own identity, and records the signature in a public transparency log (Rekor):

```bash
# in a GitHub Actions job with id-token: write permission
cosign sign registry.example.com/team/app@${DIGEST}
# verify: the image must be signed by this workflow in this repository
cosign verify registry.example.com/team/app:1.4.2 \
  --certificate-identity-regexp 'https://github.com/team/app/.github/workflows/release.yml@.*' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

No key to store or rotate; the verification states *which pipeline* must have built the image.

### Attestations and provenance

An **attestation** is signed metadata about an image. Attach the SBOM:

```bash
cosign attest --key cosign.key --type cyclonedx --predicate good.cdx.json localhost:5000/hello@sha256:93e6568a...
cosign verify-attestation --key cosign.pub --type cyclonedx localhost:5000/hello@sha256:93e6568a... \
  | jq -r .payload | base64 -d | jq -r .predicateType
# https://cyclonedx.org/bom
```

**Provenance** attestations record how the image was built: source repository, commit, builder, parameters. BuildKit adds a basic one by default (the `unknown/unknown` entry in the multi-arch index). **SLSA** (Supply-chain Levels for Software Artifacts) defines levels of trust in that provenance; GitHub's artifact attestations and the SLSA GitHub generator produce level 3 provenance.

### Enforcing it

Signatures matter only if something checks them before running the image:

- **Kubernetes admission control**: Sigstore policy-controller, Kyverno `verifyImages`, or a cloud equivalent rejects unsigned images or images from other registries ([[D09 - Kubernetes]]).
- **Podman and CRI-O**: `/etc/containers/policy.json` can require sigstore signatures per registry.
- **CI**: verify base images before building on them.

**Practice:**

- [ ] Generate a cosign key pair, sign an image by digest, verify it, then overwrite the tag and verify again
- [ ] Attach the SBOM as an attestation and read it back
- [ ] Read the Sigstore documentation on keyless signing in your CI system

---

## 4. What You Will Stumble Upon at Work

- **A security team's spreadsheet** of 2,000 CVEs across all images. Sort by fixable and severity, rebuild on current bases, move to minimal images, and the list shrinks to the real work.
- **"Are we affected by CVE-2026-xxxx?"** answered in minutes from stored SBOMs, or in days without them.
- **A CI gate everyone bypasses** because it fails on unfixable LOW findings. Narrow it to fixable HIGH and CRITICAL with a documented ignore list.
- **An image nobody can trace**: no labels, no provenance, built on a laptop. Signed provenance from CI prevents that.
- **A leaked signing key**: rotate the key and re-sign, or move to keyless signing so there is no key to leak.
- **AI-assisted triage**: asking an assistant to explain a CVE and whether your use is affected is useful, but the CVE record and the vendor's advisory are the source of truth; do not mark findings "not affected" on a model's word alone.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A Trivy scan of one image, grouped by status. Where do you start?
> ```text
> affected      188
> fix_deferred    8
> fixed          68
> ```
> With the 68 `fixed` findings: a fixed version exists, so rebuilding on a newer base and updating dependencies clears them. `affected` has no fix yet (track, mitigate, or remove the package), and `fix_deferred` means the distribution chose not to fix for now. A CI gate should fail on fixable HIGH and CRITICAL findings only.

> [!output] You verified the image yesterday. Today the same command prints this. What happened?
> ```text
> $ cosign verify --key cosign.pub registry.example.com/app:2.0
> Error: no signatures found
> ```
> The tag now points to a different image (different digest), and no signature exists for that digest. Someone pushed over the tag, or a rebuild was pushed without signing. Find the digest the tag points to, and treat an unexpected one as a supply-chain incident until explained.

---

## Self-Check Questions

> [!question]- 1. What is an SBOM, and why keep one per image?
> A machine-readable list of every component in the image, with versions. Stored SBOMs let you answer "which images contain X?" instantly, rescan for new CVEs without the image, and meet customer or regulatory requirements.

> [!question]- 2. A scan shows 264 vulnerabilities. How do you decide what to do first?
> Filter to findings with a fix available and HIGH or CRITICAL severity, separate OS packages from your own dependencies, rebuild on a current base image, update dependencies, and remove packages the app does not need. Record accepted risks with a reason.

> [!question]- 3. Why does an unchanged image get more findings over time?
> New vulnerabilities are published against existing package versions. The image does not change, but the database it is compared with does. Rebuild and redeploy regularly.

> [!question]- 4. Why sign by digest rather than by tag?
> A tag can move. The signature must be bound to exact content, which only the digest identifies.

> [!question]- 5. What does keyless signing replace, and what does verification check instead?
> It replaces a long-lived private key with a short-lived certificate issued for an OIDC identity, such as a CI workflow. Verification checks the identity and issuer recorded in the certificate and the transparency log entry.

> [!question]- 6. Signatures are pushed for every image, but an unsigned image was still deployed. What is missing?
> Enforcement: an admission controller or runtime policy that verifies signatures before running images. Signing alone changes nothing.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| SBOM as table | `syft <image> -o table` |
| SBOM files | `syft <image> -o spdx-json=x.spdx.json -o cyclonedx-json=x.cdx.json` |
| SBOM at build time | `docker buildx build --sbom=true --provenance=true ...` |
| Scan an image | `trivy image <image>` |
| CI gate | `trivy image --ignore-unfixed --severity HIGH,CRITICAL --exit-code 1 <image>` |
| Scan an SBOM | `trivy sbom x.cdx.json` |
| Scan a repo | `trivy fs --scanners vuln,secret,misconfig .` |
| Key pair | `cosign generate-key-pair` |
| Sign / verify | `cosign sign --key cosign.key img@sha256:...` / `cosign verify --key cosign.pub img:tag` |
| Attach SBOM | `cosign attest --key cosign.key --type cyclonedx --predicate x.cdx.json img@sha256:...` |

---

## Connections

- **Parent:** [[D05 - Containers in Depth]]
- **Before this:** [[Registries, Digests & Multi-Arch Images]], [[Minimal, Non-Root & Rootless Containers]]
- **Next:** [[Compose & Dev Containers]]
- **Related:** [[TLS Certificates]] (certificates and CAs, as used by Sigstore), [[Package Repositories]] (signed packages)
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]] (the full supply-chain picture), [[D06 - CI-CD]] (scan and sign in pipelines), [[D09 - Kubernetes]] (admission policies)
