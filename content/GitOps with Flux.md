---
title: "GitOps with Flux"
parent: "[[D10 - GitOps and Deployment Strategies]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "Flux"
  - "Flux CD"
  - "flux bootstrap"
  - "HelmRelease"
tags: [devops, gitops, kubernetes, flux]
category: DevOps Roadmap
verified: 2026-12-16
---

# GitOps with Flux

**Parent:** [[D10 - GitOps and Deployment Strategies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Flux is a set of Kubernetes controllers that pull from Git and apply. It has no web interface of its own: you work with the `flux` CLI, `kubectl`, and the status of its custom resources. This note bootstraps Flux against a Git server, deploys an app to staging and production, watches Flux undo a manual change, stops a bad release at staging, rolls back by reverting a commit, prunes a deleted resource, and lets Flux run and roll back a Helm release.

> [!abstract] What you will be able to do after this note
> - Bootstrap Flux so that it manages itself from a Git repository
> - Write `GitRepository`, `Kustomization` and `HelmRelease` resources, and explain what each controller does
> - Use health checks and `dependsOn` so a failing staging release never reaches production
> - Find drift with `flux diff`, force a reconciliation, and suspend and resume an app
> - Read `flux get` and `flux events` output to see why something is not Ready

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CAPA** | GitOps tooling and reconciliation (Flux is not on the exam, but the concepts are shared with Argo CD) |
> | **CNPA** | Continuous delivery and GitOps for a platform |
> | **CKAD** | Kustomize and Helm in application deployment |

---

## 0. Set Up a Practice Area

The kind cluster from [[D09 - Kubernetes]], Gitea as the Git server (see [[GitOps Principles & Repository Layout]]), and Flux 2.10.2. The `flux` CLI is a single binary (official install script, Homebrew, or the `fluxcd/flux-cli` image). Check the cluster first:

```bash
flux check --pre
```

> [!note] Lab detail
> The lab could not reach `ghcr.io`, where Flux's controller images are published, so the same images were pulled from Docker Hub (`fluxcd/source-controller` and so on) and loaded into the cluster under their usual names. On a normal network you do not need this.

---

## 1. The Controllers

> [!model] Mental model: small controllers, each with one job
> Flux is not one program but a set of controllers that pass work along. The **source controller** fetches a Git repository or Helm chart and offers it as an artifact; the **kustomize controller** builds and applies it; the **helm controller** installs releases. Each resource reports Ready or not, and `dependsOn` makes one wait for another, so a release that fails in staging never reaches production.

```flow
title: How Flux deploys a commit
GitRepository | source controller fetches the repo
-> artifact
Kustomization: staging | applies, waits for health checks
-> Ready, dependsOn satisfied
Kustomization: production | applies the same commit, only after staging is Ready
```

| Controller | Custom resources | Job |
| :--- | :--- | :--- |
| **source-controller** | `GitRepository`, `OCIRepository`, `HelmRepository`, `HelmChart`, `Bucket` | Fetches sources and stores each revision as an artifact |
| **kustomize-controller** | `Kustomization` (Flux's, not Kustomize's file) | Builds a path with Kustomize, applies it server-side, prunes, runs health checks, decrypts SOPS |
| **helm-controller** | `HelmRelease` | Installs, upgrades, tests and rolls back Helm releases |
| **notification-controller** | `Provider`, `Alert`, `Receiver` | Sends events to chat or Git commit statuses; receives webhooks to reconcile at once |

Image automation (image-reflector and image-automation controllers) is optional and not installed by default.

> [!warning] Two different "Kustomizations"
> `kustomization.yaml` (`kustomize.config.k8s.io`) is Kustomize's build file. A Flux `Kustomization` (`kustomize.toolkit.fluxcd.io`) is a cluster resource that says "build this path from this source and apply it every minute". A Flux Kustomization usually points at a folder that contains a `kustomization.yaml`.

---

## 2. Bootstrap

`flux bootstrap` installs the controllers, commits their manifests to the repository, and points Flux at that same folder, so Flux then manages its own upgrades from Git:

```bash
flux bootstrap git \
  --url=http://172.22.0.2:30300/lab/fleet.git \
  --username=lab --password=... --token-auth --allow-insecure-http=true \
  --branch=main --path=clusters/lab
```

```text
> cloning branch "main" from Git repository "http://172.22.0.2:30300/lab/fleet.git"
✓ cloned repository
✓ committed component manifests to "main" ("f0f8a10bb3ff291df780666e9bd02f390b4ee682")
> installing components in "flux-system" namespace
✓ installed components
> generating source secret
✓ reconciled source secret
✓ committed sync manifests to "main" ("a226e9ec56d87d9137f786a86e0beff5e1cf66a2")
✓ GitRepository reconciled successfully
✓ Kustomization reconciled successfully
✓ all components are healthy
```

(The real output uses different symbols; they were replaced here.) On GitHub or GitLab use `flux bootstrap github` or `flux bootstrap gitlab`, which also create the repository and a deploy key. Plain HTTP and a password were only acceptable because the Git server was inside the lab.

**Practice:**

- [ ] Bootstrap Flux against your own repository and find the files it committed

---

## 3. Deploy an App

`clusters/lab/shop.yaml` tells Flux what to apply from the repository:

```yaml
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata:
  name: shop-staging
  namespace: flux-system
spec:
  interval: 1m
  path: ./apps/shop/staging
  prune: true                     # delete what was removed from Git
  sourceRef: {kind: GitRepository, name: flux-system}
  wait: true                      # health-check everything it applied
  timeout: 2m
---
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata:
  name: shop-production
  namespace: flux-system
spec:
  interval: 1m
  path: ./apps/shop/production
  prune: true
  sourceRef: {kind: GitRepository, name: flux-system}
  dependsOn: [{name: shop-staging}]  # only after staging is Ready
  wait: true
  timeout: 2m
```

After the push, `flux reconcile` asks for an immediate run instead of waiting for the interval:

```text
$ flux reconcile source git flux-system
✓ fetched revision main@sha1:45bb1ae53bdc066de15b914b043027998a42fa91
$ flux get kustomizations
NAME            REVISION            SUSPENDED  READY  MESSAGE
flux-system     main@sha1:45bb1ae5  False      True   Applied revision: main@sha1:45bb1ae5
shop-production main@sha1:45bb1ae5  False      True   Applied revision: main@sha1:45bb1ae5
shop-staging    main@sha1:45bb1ae5  False      True   Applied revision: main@sha1:45bb1ae5
```

Every resource shows the Git commit it was built from. That is the answer to "what is running": a commit you can look up.

**Practice:**

- [ ] Deploy one app to two environments with a `dependsOn` between them
- [ ] Delete a resource from Git and confirm that pruning removed it

---

## 4. Drift Is Reverted

Someone scales staging by hand and changes the image:

```text
$ kubectl -n shop-staging scale deploy/api --replicas=5
$ kubectl -n shop-staging set image deploy/api api=shop/api:1.1.0
$ kubectl -n shop-staging get deploy api -o wide
NAME   READY   UP-TO-DATE   AVAILABLE   IMAGES
api    2/5     3            2           shop/api:1.1.0
```

`flux diff` compares a local folder with the cluster and shows what Flux will change:

```text
$ flux diff kustomization shop-staging --path ./fleet/apps/shop/staging
> Deployment/shop-staging/api drifted

spec.replicas
± value change
- 5
+ 2

spec.template.spec.containers.api.image
± value change
- shop/api:1.1.0
+ shop/api:1.0.0

identified at least one change, exiting with non-zero exit code
```

At the next interval (or `flux reconcile kustomization shop-staging`), Flux applied Git again: 2 replicas, `shop/api:1.0.0`. The exit code 1 makes `flux diff` usable in CI as a check on a pull request.

A field Flux never set stays as it is: Flux applies server-side and owns only the fields in Git. If an HPA manages replicas, leave `replicas` out of Git so Flux and the HPA do not fight.

**Practice:**

- [ ] Change something by hand, see it in `flux diff`, and watch it be reverted

---

## 5. A Bad Release Stops at Staging

A commit changed the image in the shared base to `shop/api:9.9.9`, which does not exist. Two minutes later:

```text
$ flux get kustomizations
NAME            REVISION            READY  MESSAGE
shop-production main@sha1:45bb1ae5  False  dependency 'flux-system/shop-staging' is not ready
shop-staging    main@sha1:45bb1ae5  False  health check failed after 2m0.128615459s: timeout waiting for: [Deployment/shop-staging/api status: 'InProgress']

$ kubectl -n shop-staging get pods
NAME                   READY   STATUS             RESTARTS   AGE
api-5cfbbcf7ff-97824   1/1     Running            0          2m48s
api-5cfbbcf7ff-99vz9   1/1     Running            0          3m48s
api-67897bffcf-5wfnb   0/1     ImagePullBackOff   0          2m31s

$ kubectl -n shop-production get deploy api -o wide
NAME   READY   IMAGES
api    2/2     shop/api:1.0.0
```

What protected users:

- **The rolling update** kept the two old staging pods serving; only the new pod failed ([[Kubernetes Architecture & Workloads]]).
- **`wait: true`** made Flux check health, so the release was marked failed instead of "applied".
- **`dependsOn`** kept production on the last good revision `45bb1ae5`. The revision column shows it.

Events explain the timeline:

```text
$ flux events --for Kustomization/shop-staging
Normal   NewArtifact        GitRepository/flux-system   stored artifact for commit 'Release api 9.9.9'
Normal   Progressing        Kustomization/shop-staging  Deployment/shop-staging/api configured
Warning  HealthCheckFailed  Kustomization/shop-staging  health check failed after 2m0.128615459s: timeout waiting for: [Deployment/shop-staging/api status: 'InProgress']
```

The rollback was `git revert` and a push. After `flux reconcile`, all three Kustomizations were Ready at `main@sha1:c1b0e176`, and staging was back to two pods on `1.0.0`.

**Practice:**

- [ ] Push a broken image tag, confirm production stays on the old revision, then `git revert`

---

## 6. Prune, Suspend, Resume

**Prune.** With `prune: true`, removing a file from Git removes the object from the cluster. A ConfigMap `legacy-banner` was added, then deleted from Git:

```text
$ kubectl -n shop-staging get cm legacy-banner
Error from server (NotFound): configmaps "legacy-banner" not found
$ flux events --for Kustomization/shop-staging | grep -i deleted
Normal  Progressing  Kustomization/shop-staging  ConfigMap/shop-staging/legacy-banner deleted
```

Without pruning, deleted files leave orphans that nobody owns. With pruning, deleting the wrong folder deletes the app: review deletions in pull requests as carefully as additions. Mark resources that must survive with the annotation `kustomize.toolkit.fluxcd.io/prune: disabled`.

**Suspend.** To investigate in the cluster without Flux undoing your changes:

```text
$ flux suspend kustomization shop-production
✓ kustomization suspended
$ flux get kustomization shop-production
NAME             REVISION            SUSPENDED  READY  MESSAGE
shop-production  main@sha1:c1b0e176  True       False  dependency 'flux-system/shop-staging' revision is not up to date
$ flux resume kustomization shop-production
✓ applied revision main@sha1:f8a6eb4a87fb81658bd05c852653a772b3384df7
```

While suspended, production was scaled to 1 by hand; `resume` applied Git again and it was back at 2/2. A suspended app is invisible drift: alert on `SUSPENDED True` so nobody forgets one.

---

## 7. Helm Releases

Flux runs Helm itself through `HelmRelease`. The chart can come from a Helm repository, an OCI registry, or a folder in Git:

```yaml
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: shop-api
  namespace: demo
spec:
  interval: 5m
  chart:
    spec:
      chart: ./charts/shop-api
      sourceRef: {kind: GitRepository, name: flux-system, namespace: flux-system}
      reconcileStrategy: Revision     # new chart build on every commit
  install:
    remediation: {retries: 2}
  upgrade:
    remediation: {retries: 1, strategy: rollback}
  timeout: 90s
  values:
    greeting: hallo
    replicaCount: 2
```

```text
$ flux get helmreleases -n demo
NAME      REVISION            READY  MESSAGE
shop-api  0.1.0+6b08ca67f0db  True   Helm install succeeded for release demo/shop-api.v1 with chart shop-api@0.1.0+6b08ca67f0db
```

Then a commit set `image.tag: "9.9.9"`. With one retry and rollback as the remediation, Flux tried twice and rolled back twice:

```text
$ helm -n demo history shop-api
REVISION  STATUS      DESCRIPTION
2         superseded  Upgrade complete
3         failed      Upgrade "shop-api" failed: timeout waiting for: [Deployment/demo/shop-api status: 'InProgress']
4         superseded  Rollback to 2
5         failed      Upgrade "shop-api" failed: timeout waiting for: [Deployment/demo/shop-api status: 'InProgress']
6         deployed    Rollback to 4

$ flux get helmreleases -n demo
NAME      READY  MESSAGE
shop-api  False  Helm rollback to previous release demo/shop-api.v4 with chart shop-api@0.1.0+dbd535c5f5dd succeeded
```

The cluster runs the last good version, but `READY False` says Git and the cluster disagree. The fix is still in Git: revert the commit, and the next upgrade succeeds. Helm releases installed by Flux appear in `helm list` like any other, but change them only through Git.

Revision 2 ("Upgrade complete") came from an earlier commit that did not touch the chart: with `reconcileStrategy: Revision` and the chart in the same repository, every commit is a new chart version, so every commit upgrades the release. Use `ChartVersion` (the default) to upgrade only when `Chart.yaml`'s version changes.

**Practice:**

- [ ] Deploy a chart with a `HelmRelease` and watch a failed upgrade roll back

---

## 8. What You Will Stumble Upon at Work

- **A Kustomization stuck on "dependency ... is not ready".** Look at the dependency, not at this one.
- **"Health check failed ... InProgress".** The Deployment did not finish within `timeout`. Look at the pods: image pull errors, crashing containers, failing readiness probes ([[Debugging Kubernetes Workloads]]).
- **Webhook receivers** so a push reconciles at once instead of within the interval.
- **Alerts** from notification-controller to chat for every `HealthCheckFailed` and to Git commit statuses, so the commit shows whether it was deployed.
- **Multi-tenancy**: each team's Kustomizations run with their own service account (`spec.serviceAccountName`) so one team cannot apply to another team's namespace.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Production is not Ready either. Is production broken?
> ```text
> NAME            REVISION            READY  MESSAGE
> shop-production main@sha1:45bb1ae5  False  dependency 'flux-system/shop-staging' is not ready
> shop-staging    main@sha1:45bb1ae5  False  health check failed after 2m0.128615459s: timeout waiting for: [Deployment/shop-staging/api status: 'InProgress']
> ```
> No. Production is still running revision `45bb1ae5`, the last good one; it is waiting because of `dependsOn`. Staging is the problem: its Deployment did not become ready within the two-minute timeout. Look at the staging pods.

> [!output] What will Flux change at the next reconciliation?
> ```text
> > Deployment/shop-staging/api drifted
> spec.replicas
> - 5
> + 2
> spec.template.spec.containers.api.image
> - shop/api:1.1.0
> + shop/api:1.0.0
> ```
> It will set replicas back to 2 and the image back to `1.0.0`, undoing a manual `scale` and `set image`. The `-` lines are the cluster, the `+` lines are Git.

> [!output] The upgrade failed. What is running, and why is the release still not Ready?
> ```text
> 5   failed    Upgrade "shop-api" failed: timeout waiting for: [Deployment/demo/shop-api status: 'InProgress']
> 6   deployed  Rollback to 4
> shop-api  False  Helm rollback to previous release demo/shop-api.v4 with chart shop-api@0.1.0+dbd535c5f5dd succeeded
> ```
> Revision 6, a copy of the last good release. The release is not Ready because Git still asks for the failing values; the rollback only protects users. Revert or fix the commit.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a `kustomization.yaml` file and a Flux `Kustomization`?
> The file tells Kustomize how to build manifests. The Flux resource tells the kustomize-controller which path of which source to build and apply, how often, and whether to prune, wait and decrypt.

> [!question]- 2. Why did the bad image not reach production even though both environments share the base?
> Production's Kustomization `dependsOn` staging. Staging failed its health check (`wait: true`), so it was not Ready, and Flux did not apply the new revision to production.

> [!question]- 3. You need to debug an app in the cluster by changing things by hand. What do you do first?
> `flux suspend kustomization NAME`, so Flux does not undo the changes. Afterwards write the fix to Git and `flux resume`.

> [!question]- 4. What does `prune: true` protect against, and what risk does it add?
> It removes objects that were deleted from Git, so no orphans remain. It also means deleting or moving a folder by mistake deletes the running app.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Check prerequisites, health | `flux check --pre`, `flux check` |
| Status of everything | `flux get all -A`, `flux get kustomizations`, `flux get hr -A` |
| Reconcile now | `flux reconcile kustomization NAME --with-source` |
| What would change | `flux diff kustomization NAME --path ./dir` |
| Events, logs | `flux events --for Kustomization/NAME`, `flux logs --level=error` |
| Pause, continue | `flux suspend kustomization NAME`, `flux resume kustomization NAME` |
| What Flux manages | `flux tree kustomization NAME` |

---

## Connections

- **Parent:** [[D10 - GitOps and Deployment Strategies]]
- **Before this:** [[GitOps Principles & Repository Layout]]
- **Next:** [[GitOps with Argo CD]]
- **Related:** [[Helm, Kustomize & Operators]], [[Debugging Kubernetes Workloads]], [[Kubernetes Architecture & Workloads]]
