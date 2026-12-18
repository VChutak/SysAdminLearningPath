---
title: "Kubernetes Architecture & Workloads"
parent: "[[D09 - Kubernetes]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Kubernetes control plane"
  - "Deployments"
  - "kubectl rollout"
  - "Jobs and CronJobs"
tags: [devops, kubernetes, containers, deployment]
category: DevOps Roadmap
verified: 2026-12-15
---

# Kubernetes Architecture & Workloads

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Kubernetes Basics]] explains the idea: you declare what should run and the cluster keeps it that way. This note runs it on a real three-node cluster (kind, Kubernetes 1.37): what the control plane is made of, how a Deployment owns ReplicaSets that own Pods, how a rolling update and a rollback actually happen, and which workload type fits which job.

> [!abstract] What you will be able to do after this note
> - Name the control plane parts (API server, etcd, scheduler, controller manager) and what runs on every node (kubelet, container runtime, kube-proxy)
> - Write a Deployment and explain the Deployment, ReplicaSet, Pod chain
> - Roll out a new version, watch a bad one get stuck, and roll back
> - Choose between Deployment, StatefulSet, DaemonSet, Job and CronJob
> - Find the static pods and etcd keys behind the cluster

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Cluster architecture; workloads and scheduling; rolling updates and rollbacks |
> | **CKAD** | Application design and build (Jobs, CronJobs); application deployment (rolling updates) |
> | **KCNA** | Kubernetes fundamentals: architecture, resources |

---

## 0. Set Up a Practice Area

kind runs each Kubernetes node as a Docker container. The lab used kind 0.33 with node image `kindest/node:v1.37.0` and `kubectl` 1.37:

```yaml
# kind.yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
name: lab
nodes:
  - role: control-plane
    extraPortMappings:
      - containerPort: 30080
        hostPort: 30080
  - role: worker
  - role: worker
```

```bash
kind create cluster --config kind.yaml
kubectl get nodes -o wide
```

```text
NAME                STATUS   ROLES           AGE   VERSION   INTERNAL-IP   ...   CONTAINER-RUNTIME
lab-control-plane   Ready    control-plane   28s   v1.37.0   172.22.0.2    ...   containerd://2.3.4
lab-worker          Ready    <none>          13s   v1.37.0   172.22.0.3    ...   containerd://2.3.4
lab-worker2         Ready    <none>          13s   v1.37.0   172.22.0.4    ...   containerd://2.3.4
```

Load locally built images into the nodes instead of pushing to a registry: `kind load docker-image shop/api:1.0.0 --name lab`. The demo app is a small Python HTTP server with `/healthz` and `/ready` endpoints.

> [!warning] Two fixes the lab host needed
> The lab machine used cgroup v1, and the 1.37 kubelet refuses that by default (`kubelet is configured to not run on a host using cgroup v1`). The sandbox also forbids lowering a process's OOM score, so every pod failed with `failed to update /proc/self/oom_score_adj: Permission denied`. Both were solved in the kind config: `failCgroupV1: false` and `oomScoreAdj: 0` for the kubelet, and containerd's `restrict_oom_score_adj = true`. On a normal machine with cgroup v2 you need neither; see [[Debugging Kubernetes Workloads]].

---

## 1. The Parts of a Cluster

```text
                       control plane
   kubectl ──> kube-apiserver ──> etcd (all cluster state)
                 │     ▲
                 │     ├── kube-scheduler        (which node for a new pod?)
                 │     └── kube-controller-manager (make reality match the spec)
                 ▼
   every node:  kubelet ──> containerd ──> containers
                kube-proxy (Service rules)   CNI plugin (pod network)
```

> [!model] Mental model: a database of wishes and robots that grant them
> The API server and etcd are a **database of wishes**: "3 replicas of api:1.2", "this pod on some node". Everything else is a robot in a loop: watch the database, compare a wish with reality, take one step to close the gap, repeat. `kubectl apply` only writes a wish; the scheduler, controllers and kubelets make it real, and keep making it real when something breaks.

```flow
title: kubectl apply -f deployment.yaml, step by step
kubectl | sends the Deployment to the API
-> stored in etcd
Deployment controller | creates a ReplicaSet, which creates Pods
-> pods without a node
scheduler | picks a node for each pod
-> pod bound to a node
kubelet on that node | asks containerd to start the containers
-> status reported back
API server | reality now matches the wish (until something changes)
```

Everything talks to the API server; nothing else talks to etcd. Controllers watch the API for objects, compare desired with actual state, and act: that loop is the whole of Kubernetes.

On a kubeadm-built cluster (kind is one), the control plane itself runs as **static pods**: manifests on disk that the kubelet starts without asking the API server.

```bash
docker exec lab-control-plane ls /etc/kubernetes/manifests
```

```text
etcd.yaml
kube-apiserver.yaml
kube-controller-manager.yaml
kube-scheduler.yaml
```

Objects end up as keys in etcd:

```bash
kubectl -n kube-system exec etcd-lab-control-plane -- etcdctl \
  --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key \
  get /registry/deployments/shop/api --keys-only
```

```text
/registry/deployments/shop/api
```

Back up etcd (`etcdctl snapshot save`) and you have backed up the cluster's state; not the data in its volumes. Health of the API server: `kubectl get --raw='/readyz?verbose'` ends with `readyz check passed`.

On managed clusters (EKS, GKE, AKS) the provider runs the control plane; you never see these pods, but they still exist.

**Practice:**

- [ ] Create a three-node kind cluster and find the static pod manifests

---

## 2. A Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: shop
  labels:
    app: api
spec:
  replicas: 3
  revisionHistoryLimit: 5
  selector:
    matchLabels:
      app: api              # which pods this Deployment owns
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1           # at most one extra pod during an update
      maxUnavailable: 0     # never fewer than 3 ready pods
  template:                 # the pod to create
    metadata:
      labels:
        app: api            # must match the selector
    spec:
      containers:
        - name: api
          image: shop/api:1.0.0
          imagePullPolicy: IfNotPresent
          ports:
            - containerPort: 8080
```

```bash
kubectl create namespace shop
kubectl apply -f deploy.yaml
kubectl -n shop get deploy,rs,pods -o wide
```

```text
NAME                  READY   UP-TO-DATE   AVAILABLE   AGE   CONTAINERS   IMAGES           SELECTOR
deployment.apps/api   3/3     3            3           1s    api          shop/api:1.0.0   app=api

NAME                            DESIRED   CURRENT   READY   AGE   CONTAINERS   IMAGES           SELECTOR
replicaset.apps/api-6fcd5f58f   3         3         3       1s    api          shop/api:1.0.0   app=api,pod-template-hash=6fcd5f58f

NAME                      READY   STATUS    RESTARTS   AGE   IP           NODE
pod/api-6fcd5f58f-42hx4   1/1     Running   0          1s    10.244.1.3   lab-worker
pod/api-6fcd5f58f-cqtjr   1/1     Running   0          1s    10.244.2.2   lab-worker2
pod/api-6fcd5f58f-h82hc   1/1     Running   0          1s    10.244.1.2   lab-worker
```

The chain: the Deployment created a ReplicaSet named after a hash of the pod template (`6fcd5f58f`), and the ReplicaSet created three pods. Delete one pod and the ReplicaSet makes a new one within seconds (`api-6fcd5f58f-nz7b8` replaced `-42hx4` in the lab). Never manage pods or ReplicaSets of a Deployment directly; change the Deployment.

**Practice:**

- [ ] Deploy three replicas, delete a pod, and watch it come back

---

## 3. Rolling Update and Rollback

```bash
kubectl -n shop set image deploy/api api=shop/api:1.1.0
kubectl -n shop annotate deploy/api kubernetes.io/change-cause="release 1.1.0" --overwrite
kubectl -n shop rollout status deploy/api
kubectl -n shop get rs
```

```text
Waiting for deployment "api" rollout to finish: 1 out of 3 new replicas have been updated...
Waiting for deployment "api" rollout to finish: 2 out of 3 new replicas have been updated...
Waiting for deployment "api" rollout to finish: 1 old replicas are pending termination...
deployment "api" successfully rolled out
NAME             DESIRED   CURRENT   READY   AGE
api-548b6c654b   3         3         3       2s
api-6fcd5f58f    0         0         0       44s
```

A new template means a new ReplicaSet; the old one is scaled to 0 but kept for rollbacks (up to `revisionHistoryLimit`).

Then a release with a tag that does not exist:

```bash
kubectl -n shop set image deploy/api api=shop/api:1.2.0
kubectl -n shop get pods
```

```text
NAME                   READY   STATUS             RESTARTS   AGE
api-548b6c654b-gmvj6   1/1     Running            0          22s
api-548b6c654b-mwrll   1/1     Running            0          21s
api-548b6c654b-vvrl9   1/1     Running            0          23s
api-5f678f49bc-ld2tx   0/1     ImagePullBackOff   0          21s
```

Thanks to `maxUnavailable: 0`, the rollout created one new pod, which could not start, and stopped there. All three old pods kept serving. Roll back:

```bash
kubectl -n shop rollout history deploy/api
kubectl -n shop rollout undo deploy/api
```

```text
REVISION  CHANGE-CAUSE
1         <none>
2         release 1.1.0
3         release 1.2.0

Warning: resource deployments/api was previously managed with 'kubectl apply'. Rolling back will not update the
kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future
'kubectl apply' operations. Consider using 'kubectl apply' with your previous configuration file instead.
deployment.apps/api rolled back
```

The warning matters: `rollout undo` and `set image` change the live object, not your YAML in Git. The next `kubectl apply` of the old file brings back whatever the file says. In a team, roll back by reverting the commit and applying (or letting GitOps apply) it; keep `rollout undo` for emergencies, then fix the file. `kubectl rollout status` exits non-zero on timeout, which is what makes it useful in a pipeline.

> [!note] Why the old pods stayed "Terminating" for 30 seconds
> The demo app ran Python as PID 1 without a SIGTERM handler, so it ignored the stop signal and was killed after the 30-second `terminationGracePeriodSeconds`. Real apps should handle SIGTERM: stop accepting connections, finish in-flight requests, exit. See [[Resources, Probes & Autoscaling]].

**Practice:**

- [ ] Roll out a new version, then a broken one, and roll back
- [ ] Read `rollout history` with change causes

---

## 4. Workload Types

| Kind | Use for | Lab example |
| :--- | :--- | :--- |
| **Deployment** | Stateless services; any pod can replace any other | the `api` above |
| **StatefulSet** | Databases, queues: stable names (`db-0`, `db-1`), one volume per pod, ordered start | see [[Config, Storage & Pod Security]] |
| **DaemonSet** | One pod per node: log shippers, CNI, monitoring agents | `kindnet`, `kube-proxy` |
| **Job** | Run to completion: migrations, reports | below |
| **CronJob** | Jobs on a schedule | below |

```bash
kubectl -n shop create job report --image=busybox:1.37 -- sh -c 'echo report done; exit 0'
kubectl -n shop get job report && kubectl -n shop logs job/report
kubectl -n shop create cronjob cleanup --image=busybox:1.37 --schedule='*/5 * * * *' -- echo cleanup
kubectl get ds -n kube-system
```

```text
NAME     STATUS     COMPLETIONS   DURATION   AGE
report   Complete   1/1           3s         3s
report done
NAME      SCHEDULE      TIMEZONE   SUSPEND   ACTIVE   LAST SCHEDULE   AGE
cleanup   */5 * * * *   <none>     False     0        <none>          0s
NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   NODE SELECTOR            AGE
kindnet      3         3         3       3            3           kubernetes.io/os=linux   2m53s
kube-proxy   3         3         3       3            3           kubernetes.io/os=linux   2m54s
```

Useful Job settings: `backoffLimit` (retries), `activeDeadlineSeconds` (time limit), `ttlSecondsAfterFinished` (clean up). For CronJobs: `concurrencyPolicy: Forbid` so a slow run does not overlap the next, and `timeZone: Europe/Berlin` instead of guessing UTC.

**Practice:**

- [ ] Run a Job and a CronJob, and list the DaemonSets

---

## 5. Imperative vs. Declarative

`kubectl create`, `set image` and `scale` are quick for learning and emergencies. Production changes are files applied from Git (`kubectl apply -f`, Helm, Kustomize or GitOps). Generate a starting file instead of typing it:

```bash
kubectl create deployment api --image=shop/api:1.0.0 --replicas=3 --dry-run=client -o yaml > deploy.yaml
kubectl apply -f deploy.yaml --dry-run=server     # validated by the real API server, not stored
kubectl diff -f deploy.yaml                       # what would change
```

---

## 6. What You Will Stumble Upon at Work

- **`latest` image tags**: nodes cache different "latest" images, and rollbacks are impossible. Use version tags or digests.
- **Selectors that do not match the template labels**: the API rejects the Deployment. Selectors are immutable after creation.
- **Rollbacks with `rollout undo`** that the next pipeline run silently reverts. Roll back in Git.
- **Pods created by hand** in production, which nobody recreates when the node dies.
- **CronJobs that pile up** because each run takes longer than the interval. Use `concurrencyPolicy: Forbid`.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A release is in progress. Are users affected?
> ```text
> NAME                   READY   STATUS             RESTARTS   AGE
> api-548b6c654b-gmvj6   1/1     Running            0          22s
> api-548b6c654b-mwrll   1/1     Running            0          21s
> api-548b6c654b-vvrl9   1/1     Running            0          23s
> api-5f678f49bc-ld2tx   0/1     ImagePullBackOff   0          21s
> ```
> No. Three pods from the old ReplicaSet (`548b6c654b`) are still running and ready. The one pod from the new ReplicaSet cannot pull its image, and with `maxUnavailable: 0` the rollout will not remove old pods until new ones are ready. Fix the tag or roll back.

> [!output] Why are there two ReplicaSets, and what is the one with 0 for?
> ```text
> NAME             DESIRED   CURRENT   READY   AGE
> api-548b6c654b   3         3         3       2s
> api-6fcd5f58f    0         0         0       44s
> ```
> Each pod template version gets its own ReplicaSet. After the update, the new one (`548b6c654b`) runs the pods and the old one is scaled to zero but kept, so `kubectl rollout undo` can scale it back up.

> [!output] The rollback worked. What is this warning telling you to do?
> ```text
> Warning: resource deployments/api was previously managed with 'kubectl apply'. Rolling back will not update
> the kubectl.kubernetes.io/last-applied-configuration annotation, which may cause unexpected behavior on future
> 'kubectl apply' operations.
> ```
> The live Deployment now differs from the file it was applied from. The next `kubectl apply` of the file will reapply the bad version. Revert the change in the file (in Git) too.

---

## Self-Check Questions

> [!question]- 1. Which component decides on which node a new pod runs, and which one starts it?
> The scheduler picks the node (by writing `spec.nodeName`); the kubelet on that node starts the containers through the container runtime.

> [!question]- 2. What do `maxSurge: 1` and `maxUnavailable: 0` guarantee during an update?
> At most one extra pod exists at a time, and the number of ready pods never drops below the desired count.

> [!question]- 3. Why should you not delete a Deployment's ReplicaSet to "restart" the app?
> The Deployment recreates it. To restart pods use `kubectl rollout restart deploy/api`, which rolls them one by one.

> [!question]- 4. When is a DaemonSet the right choice?
> When every node (or every node matching a selector) needs exactly one copy, such as a log shipper, a node exporter or a CNI agent.

> [!question]- 5. What does an etcd snapshot not contain?
> The data in persistent volumes, and container images. It holds cluster objects only.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Everything in a namespace | `kubectl -n shop get all` |
| Update image | `kubectl -n shop set image deploy/api api=shop/api:1.1.0` |
| Watch rollout | `kubectl -n shop rollout status deploy/api --timeout=120s` |
| History, undo | `kubectl rollout history deploy/api`, `kubectl rollout undo deploy/api --to-revision=2` |
| Restart pods | `kubectl rollout restart deploy/api` |
| Scale | `kubectl scale deploy/api --replicas=5` |
| Generate YAML | `kubectl create deploy api --image=... --dry-run=client -o yaml` |
| Validate, diff | `kubectl apply --dry-run=server -f f.yaml`, `kubectl diff -f f.yaml` |
| Field docs | `kubectl explain deployment.spec.strategy` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Kubernetes Basics]], [[D05 - Containers in Depth]]
- **Next:** [[Services, DNS & Gateway API]]
- **Related:** [[cgroups]], [[Building & Releasing from CI]]
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]]
