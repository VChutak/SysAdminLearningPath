---
title: "GitOps with Argo CD"
parent: "[[D10 - GitOps and Deployment Strategies]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "Argo CD"
  - "ArgoCD"
  - "ApplicationSet"
  - "Sync waves"
tags: [devops, gitops, kubernetes, argocd]
category: DevOps Roadmap
verified: 2026-12-16
---

# GitOps with Argo CD

**Parent:** [[D10 - GitOps and Deployment Strategies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Argo CD does the same job as Flux, pulling from Git and reconciling, but is built around one resource, the `Application`, and ships a web interface that shows every app as a tree of resources with its sync and health status. Many teams choose it for that interface and for its multi-team features. This note installs Argo CD, deploys an app, compares Git with the cluster, turns on self-healing, runs a migration before each sync, generates one app per team folder, and shows why rollback works differently from Flux.

> [!abstract] What you will be able to do after this note
> - Install Argo CD and log in with the CLI
> - Create an `Application`, sync it, and read its sync and health status
> - Turn on automated sync with self-heal and prune, and explain each
> - Order a sync with hooks and sync waves, for example a migration Job before the Deployment
> - Generate many Applications with an `ApplicationSet`, and limit teams with Projects
> - Choose between Argo CD and Flux

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CAPA** | Argo CD: Applications, sync policies and options, hooks and waves, ApplicationSets, Projects, RBAC |
> | **CNPA** | GitOps and continuous delivery for a platform |

---

## 0. Set Up a Practice Area

The kind cluster and the Gitea repository from [[GitOps with Flux]]. Argo CD 3.6 installed with the project's `install.yaml`:

```bash
kubectl create namespace argocd
kubectl apply -n argocd --server-side -f https://raw.githubusercontent.com/argoproj/argo-cd/v3.6.7/manifests/install.yaml
kubectl -n argocd get pods
```

```text
NAME                                                READY   STATUS    RESTARTS   AGE
argocd-application-controller-0                     1/1     Running   0          25s
argocd-applicationset-controller-58559dd76b-5n6qn   1/1     Running   0          74s
argocd-notifications-controller-597fc74476-6qdwr    1/1     Running   0          72s
argocd-redis-f975b86ff-57mgv                        1/1     Running   0          74s
argocd-repo-server-656d9c7684-wv7w8                 1/1     Running   0          73s
argocd-server-7478dd6fb-2v8sq                       1/1     Running   0          73s
```

> [!note] Lab detail
> Argo CD's images are published on `quay.io`, which the lab could not reach. Argo CD 3.6.7 was built from source and packaged into an image with the same name, the `imagePullPolicy: Always` lines were changed to `IfNotPresent` so the cluster used the local image, and Dex (single sign-on) was scaled to zero. That is why `argocd version` printed `v99.99.99+unknown`: the version is set at build time by the release process. The web interface was not built; everything here uses the CLI.

Log in through a port-forward. The first admin password is in a Secret; change it and delete the Secret afterwards.

```bash
kubectl -n argocd port-forward svc/argocd-server 8443:443 &
argocd login localhost:8443 --username admin --insecure \
  --password "$(kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d)"
```

---

## 1. The Parts

> [!model] Mental model: Git holds the desired state, Argo CD keeps the cluster equal to it
> Argo CD compares what Git says (the desired state) with what is running (the live state). If they differ, the Application is **OutOfSync**; a sync applies Git to the cluster. With automated sync, every commit is deployed; with self-heal, manual changes in the cluster are reverted; with prune, resources deleted from Git are deleted from the cluster too. Health is a separate question: in sync is not the same as working.

```flow
dir: right
title: The Argo CD loop
Git repository | desired state
-> compare
live cluster | actual state
-> differs
OutOfSync | sync applies Git
->
Synced | then: Healthy or Degraded?
```

| Component | Job |
| :--- | :--- |
| **repo-server** | Clones repositories and renders manifests (plain YAML, Kustomize, Helm, plugins) |
| **application-controller** | Compares rendered manifests with the cluster, syncs, and computes health |
| **server** | API and web interface; authentication, RBAC |
| **applicationset-controller** | Generates Applications from templates |
| **redis** | Cache for rendered manifests and cluster state |
| **dex** | Optional single sign-on bridge (OIDC, LDAP, GitHub) |
| **notifications-controller** | Messages on sync and health events |

Two statuses matter for every app:

- **Sync status**: does the cluster match Git? `Synced` or `OutOfSync`.
- **Health status**: is it working? `Healthy`, `Progressing`, `Degraded`, `Missing`, `Suspended`.

An app can be Synced and Degraded (Git was applied, the pods crash) or OutOfSync and Healthy (someone scaled it by hand).

---

## 2. An Application

```bash
argocd app create shop-argo \
  --repo http://172.22.0.2:30300/lab/fleet.git --path apps/shop/argo \
  --dest-server https://kubernetes.default.svc --dest-namespace shop-argo \
  --sync-option CreateNamespace=true
```

The CLI creates this resource, which you would normally commit (an Application is itself a manifest):

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: shop-argo
  namespace: argocd
spec:
  project: default
  source:
    repoURL: http://172.22.0.2:30300/lab/fleet.git
    path: apps/shop/argo
    targetRevision: HEAD
  destination:
    server: https://kubernetes.default.svc
    namespace: shop-argo
  syncPolicy:
    syncOptions: [CreateNamespace=true]
```

Without a sync policy, Argo CD only reports:

```text
$ argocd app get shop-argo
Sync Policy:        Manual
Sync Status:        OutOfSync from  (d0dd026)
Health Status:      Missing

GROUP  KIND        NAMESPACE  NAME                   STATUS     HEALTH
       ConfigMap   shop-argo  api-config-f655md8fbd  OutOfSync  Missing
       Service     shop-argo  api                    OutOfSync  Missing
apps   Deployment  shop-argo  api                    OutOfSync  Missing
```

```text
$ argocd app sync shop-argo
Message:            successfully synced (all tasks run)
GROUP  KIND        NAMESPACE  NAME                   STATUS   HEALTH       MESSAGE
       Namespace              shop-argo              Running  Synced       namespace/shop-argo created
       ConfigMap   shop-argo  api-config-f655md8fbd  Synced                configmap/api-config-f655md8fbd created
       Service     shop-argo  api                    Synced   Healthy      service/api created
apps   Deployment  shop-argo  api                    Synced   Progressing  deployment.apps/api created

$ argocd app list
NAME              CLUSTER                         NAMESPACE  STATUS  HEALTH   SYNCPOLICY  PATH
argocd/shop-argo  https://kubernetes.default.svc  shop-argo  Synced  Healthy  Manual      apps/shop/argo
```

Manual sync is common for production at first: Argo CD shows the diff, a person presses sync.

**Practice:**

- [ ] Create an Application with manual sync, read the diff, then sync it

---

## 3. Drift, Self-Heal and Prune

After `kubectl -n shop-argo scale deploy/api --replicas=4`:

```text
$ argocd app diff shop-argo
===== apps/Deployment shop-argo/api ======
150c150
<   replicas: 4
---
>   replicas: 2
$ argocd app get shop-argo | grep -E "Sync Status|Deployment"
Sync Status:        OutOfSync from  (d0dd026)
apps   Deployment  shop-argo  api   OutOfSync  Healthy
```

`argocd app diff` exits with 1 when there are differences, like `flux diff`. With manual sync, nothing corrects it. Automated sync has three switches:

| Setting | Effect |
| :--- | :--- |
| `automated` | New commits are synced without a person |
| `selfHeal: true` | Changes made in the cluster are reverted too (without it, only new commits trigger a sync) |
| `prune: true` | Resources removed from Git are deleted (without it they stay, marked as extra) |

```text
$ argocd app set shop-argo --sync-policy automated --self-heal --auto-prune
$ kubectl -n shop-argo get deploy api
NAME   READY   UP-TO-DATE   AVAILABLE   AGE
api    2/2     2            2           27s
$ argocd app get shop-argo | grep -E "Sync Status|Sync Policy"
Sync Policy:        Automated (Prune)
Sync Status:        Synced to  (d0dd026)
```

Fields that something else manages on purpose (replicas under an HPA, a mutating webhook's sidecar) cause endless OutOfSync. Declare them with `ignoreDifferences` in the Application, and add the sync option `RespectIgnoreDifferences=true` so a sync does not overwrite them either.

**Practice:**

- [ ] Turn on automated sync with self-heal and prune, and watch a manual change revert

---

## 4. Ordering a Sync: Hooks and Waves

A release that needs a database migration must run it before the new pods start. A Job with a hook annotation runs at that point of the sync:

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: db-migrate
  annotations:
    argocd.argoproj.io/hook: PreSync
    argocd.argoproj.io/hook-delete-policy: BeforeHookCreation
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: migrate
          image: shop/api:1.1.0
          command: ["python", "-c", "print('migrating schema to v2'); print('done')"]
```

The commit that added it also moved the image to `1.1.0`. Argo CD ran the Job, waited for it to complete, then updated the Deployment:

```text
$ kubectl -n shop-argo get jobs,deploy
NAME                   STATUS     COMPLETIONS   DURATION   AGE
job.batch/db-migrate   Complete   1/1           3s         40s
NAME                  READY   UP-TO-DATE   AVAILABLE   AGE   IMAGES
deployment.apps/api   2/2     2            2           80s   shop/api:1.1.0
$ kubectl -n shop-argo logs job/db-migrate
migrating schema to v2
done
```

If the hook fails, the sync fails and the Deployment is not touched. Other hooks: `Sync`, `PostSync` (smoke tests, notifications), `SyncFail`.

**Sync waves** order normal resources: `argocd.argoproj.io/sync-wave: "-1"` on a namespace or CRD makes it apply (and become healthy) before wave 0. Flux expresses the same with separate Kustomizations and `dependsOn`.

**Practice:**

- [ ] Add a PreSync Job and confirm it runs before the Deployment updates

---

## 5. Many Apps: ApplicationSets and Projects

Writing one Application per team, cluster or environment does not scale. An `ApplicationSet` generates them. This one creates an app for every folder under `teams/`:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: ApplicationSet
metadata:
  name: teams
  namespace: argocd
spec:
  goTemplate: true
  generators:
    - git:
        repoURL: http://172.22.0.2:30300/lab/fleet.git
        revision: HEAD
        directories:
          - path: teams/*
  template:
    metadata:
      name: 'team-{{.path.basename}}'
    spec:
      project: default
      source:
        repoURL: http://172.22.0.2:30300/lab/fleet.git
        targetRevision: HEAD
        path: '{{.path.path}}'
      destination:
        server: https://kubernetes.default.svc
        namespace: 'team-{{.path.basename}}'
      syncPolicy:
        automated: {prune: true, selfHeal: true}
        syncOptions: [CreateNamespace=true]
```

```text
$ argocd app list
NAME               NAMESPACE   STATUS  HEALTH   SYNCPOLICY  PATH
argocd/shop-argo   shop-argo   Synced  Healthy  Auto-Prune  apps/shop/argo
argocd/team-alpha  team-alpha  Synced  Healthy  Auto-Prune  teams/alpha
argocd/team-beta   team-beta   Synced  Healthy  Auto-Prune  teams/beta
```

A new team is a new folder. Other generators: `list`, `clusters` (one app per registered cluster), `matrix` (every app on every cluster), `pullRequest` (a preview environment per open pull request).

The older pattern, **app of apps**, is one Application whose path contains other Application manifests. It still works and is how many teams bootstrap Argo CD itself.

**Projects** (`AppProject`) limit what a group of apps may do: which repositories they may use, which clusters and namespaces they may deploy to, and which kinds (for example no `ClusterRole`). Everything in the lab used `default`, which allows everything; real teams each get a project.

> [!warning] Not run in the lab
> Projects with restrictions, SSO through Dex, RBAC policies, and managing several clusters were not tested.

**Practice:**

- [ ] Generate one Application per folder with an ApplicationSet

---

## 6. Rollback

Argo CD keeps a history of synced revisions and can sync an older one:

```text
$ argocd app history shop-argo
ID      DATE                           REVISION
0       2026-12-16 08:21:20 +0000 UTC   (d0dd026)
1       2026-12-16 08:22:08 +0000 UTC   (9076da0)
$ argocd app rollback shop-argo 0
{"level":"fatal","msg":"rpc error: code = FailedPrecondition desc = rollback cannot be initiated when auto-sync is enabled"}
```

With automated sync, a rollback would be undone at once, because Git still points at the new revision. So the GitOps rollback is the same as with Flux: `git revert`. `argocd app rollback` is an emergency tool for apps with manual sync (or after disabling auto-sync), and the fix must still go to Git.

**Practice:**

- [ ] Try `argocd app rollback` with auto-sync on, read the error, and roll back with `git revert`

---

## 7. Argo CD or Flux?

| | Argo CD | Flux |
| :--- | :--- | :--- |
| Interface | Web interface with resource tree, diffs, logs | CLI and Kubernetes resources; third-party dashboards |
| Unit | `Application` (source + destination) | `GitRepository` + `Kustomization` or `HelmRelease` |
| Helm | Rendered by Argo CD and applied as plain manifests (`helm list` shows nothing) | Real Helm releases with history and rollback |
| Multi-team | Projects, SSO, RBAC built in | Kubernetes RBAC and per-Kustomization service accounts |
| Many clusters | One Argo CD can manage many clusters | Usually one Flux per cluster, each pulling its folder |
| Ordering | Sync waves, hooks | `dependsOn`, health checks |
| Progressive delivery | Argo Rollouts | Flagger |

Both are CNCF graduated and both work well. Argo CD suits organisations with many teams who want a shared interface; Flux suits teams who prefer everything as Kubernetes resources and one agent per cluster. Do not run both against the same resources.

**Practice:**

- [ ] Install Argo CD, log in, and change the admin password

---

## 8. What You Will Stumble Upon at Work

- **Apps that are always OutOfSync** because of defaults the API server adds or fields controllers set. Fix with `ignoreDifferences` or server-side diff (`ServerSideDiff=true`).
- **"Unknown" health for custom resources.** Argo CD knows health only for built-in kinds and many popular CRDs; add a Lua health check for your own.
- **Large CRDs failing with client-side apply** (`metadata.annotations: Too long`). Use the sync option `ServerSideApply=true` (see [[Deployment Strategies & Progressive Delivery]]).
- **The admin password left in `argocd-initial-admin-secret`.** Rotate it and use SSO.
- **Hooks that never finish** and block every sync; give Jobs a `backoffLimit` and `activeDeadlineSeconds`.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Healthy but OutOfSync. What happened, and will Argo CD fix it?
> ```text
> Sync Policy:        Manual
> Sync Status:        OutOfSync from  (d0dd026)
> apps   Deployment  shop-argo  api   OutOfSync  Healthy
> <   replicas: 4
> ---
> >   replicas: 2
> ```
> Someone scaled the Deployment to 4 in the cluster; Git says 2. The pods work, so it is Healthy. With a manual sync policy, Argo CD only reports it. A sync, or automated sync with `selfHeal`, sets it back to 2.

> [!output] Why was the rollback refused?
> ```text
> $ argocd app rollback shop-argo 0
> rpc error: code = FailedPrecondition desc = rollback cannot be initiated when auto-sync is enabled
> ```
> Auto-sync would immediately sync back to what Git says, undoing the rollback. Revert the commit in Git instead, or, in an emergency, disable auto-sync first and fix Git afterwards.

> [!output] In what order did these happen?
> ```text
> job.batch/db-migrate   Complete   1/1   3s    40s
> deployment.apps/api    2/2        ...   80s   shop/api:1.1.0
> ```
> The Deployment existed already (80s old). In the new sync, the PreSync hook `db-migrate` ran first and completed in 3 seconds, and only then was the Deployment updated to `1.1.0`. If the Job had failed, the Deployment would still run the old image.

---

## Self-Check Questions

> [!question]- 1. What is the difference between sync status and health status?
> Sync status compares the cluster with Git. Health status says whether the resources work. They are independent: Synced and Degraded means Git was applied but is broken.

> [!question]- 2. What does `selfHeal` add to automated sync?
> Without it, only new commits trigger a sync, so manual changes in the cluster stay. With it, Argo CD also syncs when the cluster drifts from Git.

> [!question]- 3. How do you make a migration run before the new pods start?
> A Job with `argocd.argoproj.io/hook: PreSync` (or an earlier sync wave). The sync stops if it fails.

> [!question]- 4. Your company has 40 teams, each with a folder. How do you avoid writing 40 Applications?
> An ApplicationSet with a Git directory generator over the team folders, each generated app placed in that team's Project.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Log in | `argocd login HOST --username admin` |
| List, details | `argocd app list`, `argocd app get APP` |
| Diff, sync | `argocd app diff APP`, `argocd app sync APP` |
| Wait for health | `argocd app wait APP --health --timeout 300` |
| Auto-sync | `argocd app set APP --sync-policy automated --self-heal --auto-prune` |
| History, rollback | `argocd app history APP`, `argocd app rollback APP ID` |
| Refresh from Git | `argocd app get APP --refresh` |

---

## Connections

- **Parent:** [[D10 - GitOps and Deployment Strategies]]
- **Before this:** [[GitOps with Flux]]
- **Next:** [[Deployment Strategies & Progressive Delivery]]
- **Related:** [[GitOps Principles & Repository Layout]], [[Helm, Kustomize & Operators]], [[Kubernetes Architecture & Workloads]]
