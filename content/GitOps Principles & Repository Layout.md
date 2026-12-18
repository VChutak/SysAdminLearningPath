---
title: "GitOps Principles & Repository Layout"
parent: "[[D10 - GitOps and Deployment Strategies]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "GitOps"
  - "GitOps principles"
  - "GitOps repository"
  - "SOPS"
  - "Environment promotion"
tags: [devops, gitops, kubernetes, sops]
category: DevOps Roadmap
verified: 2026-12-16
---

# GitOps Principles & Repository Layout

**Parent:** [[D10 - GitOps and Deployment Strategies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> In D06 the pipeline ran `kubectl apply` or `helm upgrade` against the cluster. GitOps turns that around: an agent inside the cluster pulls the desired state from Git and keeps applying it, so Git is the only way to change what runs. This note explains the four principles, what changes compared with push-based deployment, how to lay out the repository for several environments and teams, how a release moves from staging to production, and how secrets live in Git without being readable.

> [!abstract] What you will be able to do after this note
> - Explain the four GitOps principles and what each one gives you
> - Compare push-based deployment from CI with pull-based reconciliation
> - Lay out a GitOps repository with a base, environments, and one folder per cluster
> - Promote a release from staging to production with a commit, and roll back with `git revert`
> - Keep secrets in Git encrypted with SOPS and age, or outside Git with External Secrets

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CAPA** (Certified Argo Project Associate) | GitOps principles, declarative configuration, reconciliation |
> | **CNPA** (Cloud Native Platform Engineering Associate) | GitOps as the delivery layer of a platform |
> | **CKAD** | Application deployment: Kustomize overlays |

---

## 0. Set Up a Practice Area

The lab used the three-node kind cluster from [[D09 - Kubernetes]] (Kubernetes 1.37), a Gitea 1.25 server inside the cluster as the Git host (reachable on port 30300 of the nodes), Flux 2.10, and SOPS 3.13 with age 1.4.

Any Git host works: GitHub, GitLab or a Gitea container. What matters is that the cluster can reach it and that you push to it like any other repository.

```bash
# The Git server used in the lab: Gitea with SQLite, admin user created by hand
kubectl apply -f gitea.yaml
kubectl -n git exec deploy/gitea -- su git -c \
  "gitea admin user create --admin --username lab --password ... --email lab@example.com"
```

---

## 1. The Four Principles

> [!model] Mental model: Git is the thermostat setting, the agent is the thermostat
> You set the temperature (desired state) in Git. An agent in the cluster keeps checking the room (actual state) against it and corrects any difference, whether the change came from a new commit or from someone editing the cluster by hand. Nobody pushes changes into the cluster; you change the setting and the agent follows.

The OpenGitOps project (part of the CNCF) defines GitOps by four principles:

| Principle | Meaning | What it gives you |
| :--- | :--- | :--- |
| **Declarative** | The system is described as the state you want, not as steps to get there | Manifests can be reviewed, diffed and validated |
| **Versioned and immutable** | That state is stored in Git (or another versioned store), and every change is a new version | History, blame, review, and rollback by reverting a commit |
| **Pulled automatically** | Agents in the target environment fetch the state themselves | The cluster needs no inbound access; CI needs no cluster credentials |
| **Continuously reconciled** | Agents compare the real state with the desired state and correct any difference | Manual changes (drift) are reverted; a deleted resource comes back |

The tools that implement this for Kubernetes are **Flux** and **Argo CD**, both CNCF graduated projects. They are covered in [[GitOps with Flux]] and [[GitOps with Argo CD]].

**Practice:**

- [ ] Explain in one sentence each what the four principles give you

---

## 2. Push vs Pull

| | Push (CI deploys) | Pull (GitOps) |
| :--- | :--- | :--- |
| Who applies | The CI runner runs `kubectl apply` or `helm upgrade` | An agent in the cluster |
| Credentials | CI holds a kubeconfig or cloud credentials for every cluster | The cluster holds read access to Git; CI holds none for the cluster |
| Drift | Stays until the next deploy | Reverted at the next reconciliation (every minute in the lab) |
| Rollback | Re-run an old pipeline or `helm rollback` | `git revert`, which the agent applies |
| What is running | Whatever the last pipeline did | What the branch says, and the agent reports whether it matches |
| Many clusters | One pipeline step per cluster | Each cluster pulls its own folder |

CI does not go away. It still tests, builds and pushes the image. Its last step changes to "update the image tag in the GitOps repository" (a commit or a pull request) instead of "deploy".

```flow
title: Where CI stops and GitOps takes over
CI | test, build, push image shop/api:1.2.0
-> commit: tag 1.1.0 to 1.2.0
GitOps repository | reviewed and merged like code
-> pulled every minute
Flux or Argo CD in the cluster | compares Git with the cluster
-> applies the difference
cluster | runs 1.2.0; drift is reverted at the next check
```

---

## 3. Repository Layout

The lab repository, after Flux was bootstrapped and the shop app added:

```text
fleet/
├── apps/
│   └── shop/
│       ├── base/                 # Deployment, Service, ConfigMap generator
│       ├── staging/              # namespace shop-staging, encrypted secret
│       └── production/           # namespace shop-production
├── charts/
│   └── shop-api/                 # a Helm chart kept in the same repo
├── clusters/
│   └── lab/                      # what this cluster runs
│       ├── flux-system/          # Flux's own manifests (written by bootstrap)
│       ├── shop.yaml             # Flux Kustomizations for staging and production
│       └── demo.yaml
├── teams/                        # one folder per team (used by an Argo CD ApplicationSet)
│   ├── alpha/
│   └── beta/
└── .sops.yaml                    # which files SOPS encrypts, with which key
```

The ideas behind it:

- **Separate what from where.** `apps/` describes applications; `clusters/` says which of them run on which cluster. A new cluster is a new folder under `clusters/`.
- **Base plus environments.** Environments differ by a small overlay (namespace, replicas, image tag, secrets). This is the same Kustomize pattern as in [[Helm, Kustomize & Operators]].
- **Environments are folders, not branches.** One branch (`main`), one folder per environment. Branch-per-environment (`staging` and `production` branches) looks simple but drifts: merges between them carry unrelated changes and conflicts. Folders make the difference between environments a visible diff.
- **One repository or several.** Small teams keep apps and cluster config together. Larger organisations split a platform repository (clusters, shared controllers, policies) from application repositories, owned by different teams and protected by CODEOWNERS (see [[Branching Workflows & Pull Requests]]).

**Practice:**

- [ ] Create a repository with `apps/<app>/base`, two environment overlays and `clusters/<name>/`

---

## 4. Promotion and Rollback Are Commits

A release to staging is a commit that changes the staging image tag. Promotion to production is a second commit (or pull request) that changes the production tag to the same value. In the lab, a bad release was made in the shared base, so it hit staging first:

```text
$ git log --oneline -3
93f948e Release api 9.9.9
45bb1ae Add shop app for staging and production
a226e9e Add Flux sync manifests
```

Staging failed its health check, and production, which depends on staging, was never changed (see [[GitOps with Flux]]). The rollback is a revert, which is itself a reviewed, recorded commit:

```text
$ git revert --no-edit HEAD
[main c1b0e17] Revert "Release api 9.9.9"
 1 file changed, 1 insertion(+), 1 deletion(-)
```

Within a minute, Flux applied `c1b0e17` and staging was healthy again. Nobody ran `kubectl` against the cluster.

Promotion can be automated: a CI job that opens a pull request to production once staging has been healthy for a while, or tools such as Kargo. Image update automation (Flux's image-reflector and image-automation controllers, or Argo CD Image Updater) watches a registry and commits new tags for you.

> [!warning] Not run in the lab
> Image update automation and automated promotion tools were not installed. Their controllers are published on registries that the lab network could not reach.

**Practice:**

- [ ] Make a release commit, promote it with a second commit, and roll back with `git revert`

---

## 5. Secrets in a GitOps Repository

Everything in the repository is readable by everyone who can clone it, and a Kubernetes Secret is only base64 (see [[Config, Storage & Pod Security]]). There are two safe patterns.

**Encrypt in Git with SOPS.** SOPS encrypts only the values of a YAML file, so keys and structure stay reviewable. The cluster holds the private key and decrypts when applying.

```bash
age-keygen -o age.key                                  # private key: never commit
kubectl -n flux-system create secret generic sops-age --from-file=age.agekey=age.key

cat > .sops.yaml <<'EOF'
creation_rules:
  - path_regex: .*\.sops\.yaml$
    encrypted_regex: ^(data|stringData)$
    age: age1...                                       # the public key
EOF

kubectl create secret generic api-secret -n shop-staging \
  --from-literal=api-key=sk-staging-42 --dry-run=client -o yaml > api-secret.sops.yaml
sops --encrypt --in-place api-secret.sops.yaml
```

The committed file:

```text
apiVersion: v1
data:
    api-key: ENC[AES256_GCM,data:w7EEIbVAzrRs/lDS+h7C5mHoX3o=,iv:...,tag:...,type:str]
kind: Secret
metadata:
    name: api-secret
    namespace: shop-staging
sops:
    age:
        - enc: |
            -----BEGIN AGE ENCRYPTED FILE-----
            ...
          recipient: age1...
    encrypted_regex: ^(data|stringData)$
```

Without decryption configured, Flux refuses to apply it rather than apply ciphertext:

```text
NAME          READY  MESSAGE
shop-staging  False  Secret/shop-staging/api-secret is SOPS encrypted, configuring decryption is required for this secret to be reconciled
```

After adding `spec.decryption` (provider `sops`, `secretRef: sops-age`) to the Flux Kustomization, it applied, and the secret in the cluster held `sk-staging-42`.

**Keep secrets outside Git.** The External Secrets Operator syncs values from a secret manager (Vault, AWS Secrets Manager, Azure Key Vault) into Kubernetes Secrets; Git holds only an `ExternalSecret` that names the entry. This is the usual choice when a secret manager already exists, because rotation happens there. Sealed Secrets (encrypt with a controller's public key) is an older third option.

> [!warning] Not run in the lab
> External Secrets Operator and Sealed Secrets were not installed; only SOPS was tested.

**Practice:**

- [ ] Encrypt a Secret with SOPS and age, commit it, and check that only the values are encrypted
- [ ] Explain when you would use External Secrets instead of SOPS

---

## 6. What GitOps Does Not Do

- It does not test anything. A broken manifest that passes validation is applied faithfully. Tests stay in CI (see [[Testing & Scanning Infrastructure Code]]) and health checks in the cluster.
- It does not order releases across services by itself. Dependencies (`dependsOn` in Flux, sync waves in Argo CD) must be declared.
- It does not cover data. A revert rolls back manifests, not a database migration that already ran.
- It does not replace emergency access. When Git or the agent is down, someone still needs a documented break-glass path, and the change must be written back to Git afterwards or it will be reverted.

---

## 7. What You Will Stumble Upon at Work

- **"I fixed it in the cluster and it came back."** The agent reverted a manual change. Fix it in Git, or suspend reconciliation for that app while you investigate and write the fix back.
- **Plaintext secrets in history.** Removing the file is not enough: the value is in every clone. Rotate the secret, then clean history if policy requires.
- **Environment branches that drifted apart.** Moving to folders is a common migration project.
- **Huge single repositories** where every team waits on one review queue. Split by ownership.
- **CI that still deploys "just this one thing".** Two writers fight: the agent reverts what CI applied.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The Secret is in Git and the Kustomization is not Ready. What is missing?
> ```text
> NAME          READY  MESSAGE
> shop-staging  False  Secret/shop-staging/api-secret is SOPS encrypted, configuring decryption is required for this secret to be reconciled
> ```
> The file is encrypted, but the Flux Kustomization has no `spec.decryption`. Add `decryption: {provider: sops, secretRef: {name: sops-age}}` and create that Secret with the age private key in `flux-system`. Flux refuses to apply ciphertext instead of creating a broken Secret.

> [!output] Which parts of this file can a reviewer read?
> ```text
> data:
>     api-key: ENC[AES256_GCM,data:w7EEIbVAzrRs/lDS+h7C5mHoX3o=,iv:...,type:str]
> kind: Secret
> metadata:
>     name: api-secret
>     namespace: shop-staging
> ```
> Everything except the value: kind, name, namespace and the key name `api-key`. `encrypted_regex: ^(data|stringData)$` limits encryption to the values, so reviews and diffs still make sense.

---

## Self-Check Questions

> [!question]- 1. Which principle is responsible for a manual `kubectl scale` being undone?
> Continuously reconciled: the agent compares the cluster with Git on every interval and corrects differences.

> [!question]- 2. Why does pull-based delivery improve security compared with CI deploying?
> CI no longer needs credentials for the cluster, and the cluster needs no inbound access. The cluster only needs read access to the repository.

> [!question]- 3. Why prefer one folder per environment over one branch per environment?
> Differences between environments are visible in one tree and one diff; promotion is a small commit; there are no long-lived branches to merge between, which carry unrelated changes and conflicts.

> [!question]- 4. A release ran a database migration and is now reverted in Git. Is the system back where it was?
> Not necessarily. The manifests are, but the migration already changed the data. Migrations must be backward compatible (expand, then contract) so the old version runs on the new schema.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Roll back a release | `git revert --no-edit <commit>` and push |
| See what changed in an environment | `git log -p -- apps/shop/production` |
| Create an age key | `age-keygen -o age.key` |
| Encrypt in place | `sops --encrypt --in-place FILE.sops.yaml` |
| Edit encrypted file | `sops FILE.sops.yaml` (decrypts in the editor, re-encrypts on save) |
| Render an environment | `kubectl kustomize apps/shop/staging` |

---

## Connections

- **Parent:** [[D10 - GitOps and Deployment Strategies]]
- **Next:** [[GitOps with Flux]]
- **Related:** [[Git for Sysadmins]], [[Branching Workflows & Pull Requests]], [[Building & Releasing from CI]], [[Helm, Kustomize & Operators]], [[Config, Storage & Pod Security]]
- **Where this leads:** [[D14 - Reliability and Incident Response]]
