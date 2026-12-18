---
title: "Kubernetes Basics"
parent: "[[16 - Containerization]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Kubernetes"
tags: [devops, linux, containers, kubernetes, orchestration, k8s]
category: Linux Roadmap
verified: 2026-12-17
---

# Kubernetes Basics

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node
> [[cgroups]] and [[ulimits]] explained the kernel primitives a single container runs on, and the containerization parent covers running containers on one host (Podman/Docker). Kubernetes is the layer above all of that: it doesn't replace containers, it **orchestrates many containers across many hosts** — deciding where they run, restarting them when they die, routing traffic to them, and rolling out changes without downtime. This note is the conceptual map a novice needs before touching `kubectl` for real, not a full administration guide (that's a much larger, likely multi-note, topic of its own).

---

## 1. The Problem Kubernetes Actually Solves

> [!model] Mental model: small building blocks, each wrapping the one below
> Kubernetes never runs a container on its own. A **pod** wraps one or more containers that share a network address; a **Deployment** keeps the right number of identical pods running and replaces them on updates; a **Service** gives that changing set of pods one stable name and address. You describe these objects; the cluster keeps them true.

```layers
title: The basic building blocks, outermost on top
Service | one stable name and IP for a set of pods
Deployment | keeps N identical pods running, rolls out new versions
Pod | one or more containers sharing an IP and volumes
container | your image, running as a process
```

A single `podman run` or `docker run` is fine for one container on one machine. The moment there's more than one machine, or more than a handful of containers, a predictable set of questions appears that neither Docker nor Podman alone answer:

- If a container crashes at 3am, who restarts it?
- If a host dies entirely, how do the containers that were on it get rescheduled somewhere else?
- If there are five replicas of the same app spread across three hosts, how does traffic get load-balanced to all of them, and how does that list update automatically as replicas come and go?
- How is a new version of the application rolled out to all replicas without taking the whole service offline at once?
- How does an application discover where its database container currently lives, when that location can change?

Kubernetes (often shortened to **K8s** — "K," 8 letters, "s") is a system whose entire job is answering these questions automatically, based on a **desired state** the administrator declares, rather than a sequence of manual commands run by hand.

---

## 2. The Core Mental Model: Declarative, Not Imperative

This is the single biggest mindset shift from running containers directly:

```bash
# Imperative (what you did with Podman/Docker): "do this action now"
podman run -d --name web nginx

# Declarative (Kubernetes): "this is what should exist — go make it true, and keep it true"
kubectl apply -f deployment.yaml
```
With Kubernetes, the administrator writes a YAML file describing the **desired end state** ("there should be 3 replicas of this nginx image running at all times"), and a continuously-running **control loop** inside Kubernetes compares that desired state against the actual current state, and takes whatever action is needed to close the gap — forever, without being told to do so again. If a replica crashes, the control loop notices the actual count dropped to 2 and starts a new one, with no human intervention and no re-run of any command. This "desired state reconciliation" pattern is the conceptual core of nearly everything Kubernetes does.

---

## 3. The Building Blocks, Smallest to Largest

| Object | What it actually is | Analogy |
| :--- | :--- | :--- |
| **Pod** | The smallest deployable unit — one or more containers that always run together on the same host, sharing network and storage | A single running instance of an app (usually just one container per Pod in practice) |
| **Deployment** | Declares "keep N replicas of this Pod running" and manages rolling updates between versions | A supervisor that keeps a specific number of copies alive and handles upgrades |
| **Service** | A stable network identity (a name and virtual IP) that load-balances traffic across whichever Pods currently match a label, even as Pods are created/destroyed/rescheduled | A permanent phone number that always rings whichever replica is currently available |
| **Namespace** | A logical partition within one cluster — for separating environments or teams (`dev`, `staging`, `kube-system`) | Folders within the same cluster |
| **Node** | A single physical or virtual machine that's part of the cluster and actually runs Pods | A single server (what [[16 - Containerization]]'s Podman material already runs on — Kubernetes is a layer above this) |

> [!note] Why a Pod, not just "a container"?
> A Pod exists because some applications genuinely need more than one tightly-coupled container running together — sharing the same network namespace and IP, able to talk over `localhost` to each other (a common pattern: a main app container plus a "sidecar" container handling logging or TLS). In the overwhelming majority of real day-to-day deployments, though, a Pod contains exactly one container, and "Pod" can be read as "one running instance of my app" without losing much.

---

## 4. A Minimal, Real Example

```yaml
# deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web-app
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web-app
  template:
    metadata:
      labels:
        app: web-app
    spec:
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - containerPort: 80
---
# service.yaml
apiVersion: v1
kind: Service
metadata:
  name: web-app-service
spec:
  selector:
    app: web-app
  ports:
    - port: 80
      targetPort: 80
  type: ClusterIP
```
```bash
kubectl apply -f deployment.yaml -f service.yaml
kubectl get pods                 # see the 3 running replicas
kubectl get deployments          # see desired vs. current replica count
kubectl get services             # see the Service's stable virtual IP
```
Notice the `selector`/`labels` pairing: the Service doesn't point at specific Pods by name — it continuously matches any Pod currently carrying the label `app: web-app`. This is exactly how traffic keeps flowing correctly even as individual Pods are destroyed and replaced with new ones carrying new, different internal IPs — the label is the stable link, not the Pod's identity.

---

> [!lab] Lab `k8s-manifest`: Fix a Kubernetes Deployment manifest
> `/root/k8s/web.yaml` is a Deployment the API server would refuse, or run badly. Fix it: replicas must be a number, the selector must match the pod labels, the image must be pinned to a version, the port must be a `containerPort`, and the container needs a memory limit.
>
> ```bash
> lab setup k8s-manifest
> lab shell
> lab check k8s-manifest
> ```
>
> - [ ] Lab `k8s-manifest` passed

**Practice:**

- [ ] Install a single-node local cluster (`minikube`, `kind`, or `k3s`) purely to run real `kubectl` commands without needing a multi-host setup
- [ ] Deploy the minimal example in Section 4 and confirm `kubectl get pods` shows 3 running replicas
- [ ] Delete one Pod manually (`kubectl delete pod <name>`) and watch the Deployment controller automatically replace it — the clearest possible demonstration of Section 2's reconciliation loop
- [ ] Scale the Deployment up/down (`kubectl scale deployment web-app --replicas=5`) and watch Pods appear/disappear accordingly

## 5. How It Actually Works Under the Hood (High Level)

```
         ┌─────────────────────────┐
         │      Control Plane       │   ← the "brain" — usually its own dedicated node(s)
         │  API Server │ Scheduler  │
         │  etcd (state store) │... │
         └────────────┬────────────┘
                       │
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
   ┌─────────┐   ┌─────────┐    ┌─────────┐
   │  Node 1  │   │  Node 2  │    │  Node 3  │   ← "worker" nodes, run actual Pods
   │ kubelet  │   │ kubelet  │    │ kubelet  │
   │ (Pods...)│   │ (Pods...)│    │ (Pods...)│
   └─────────┘   └─────────┘    └─────────┘
```
- **API Server**: the single front door for everything — `kubectl` talks to it, and every other control-plane component talks to it too; nothing touches the cluster's state directly.
- **etcd**: a distributed key-value store holding the entire cluster's actual state (what Pods exist, their status, config) — effectively the cluster's single source of truth.
- **Scheduler**: decides *which node* a new Pod should run on, based on resource availability and constraints.
- **kubelet**: an agent running on every worker node — it's the component that actually talks to the container runtime (commonly containerd, having mostly displaced direct Docker integration) to start/stop containers, and continuously reports that node's real status back to the API server.
- **Controller Manager**: runs the reconciliation loops described in Section 2 — e.g. the Deployment controller that notices "2 replicas running, 3 desired" and asks the scheduler for one more.

A sysadmin working day-to-day mostly interacts only with the API Server (via `kubectl`), and rarely needs to touch `etcd` or the scheduler directly — but understanding that this separation exists makes troubleshooting ("is this a scheduling problem, a networking problem, or is the Pod itself crashing?") far more tractable than treating Kubernetes as one undifferentiated black box.

---

## 6. Where This Fits RHCSA / Linux+ / Real Work

> [!warning] Scope check for certification prep
> Neither the RHCSA nor CompTIA Linux+ exam objectives include Kubernetes administration — both stay focused on single-host system administration, with Podman (not Kubernetes) as RHEL's current containerization focus. Kubernetes itself is usually tested separately (Red Hat's own **EX280/DO280** OpenShift exam, or the vendor-neutral **CKA**, Certified Kubernetes Administrator). This note exists because Kubernetes is extremely common in real devops/sysadmin work even where it isn't on the certification syllabus — not because it's exam material.

In day-to-day work, a Linux sysadmin is far more likely to be:
- Troubleshooting *why* a Pod won't start (`kubectl describe pod <name>` — almost always the first command reached for, since it shows events like image-pull failures or resource limits being hit)
- Reading logs from a container running inside a Pod (`kubectl logs <pod-name>`, directly analogous to `podman logs`/`journalctl` already covered in [[16 - Containerization]] and [[System Logging]])
- Applying YAML manifests someone else wrote, rather than authoring an entire cluster's architecture from scratch
- Managing a managed cloud Kubernetes service (EKS, GKE, AKS — see [[22 - Cloud & Virtualization]]) where the control plane itself is handled by the cloud provider, and only worker-node-level and application-level concerns are the sysadmin's responsibility

---

## 7. Advanced / Troubleshooting

- **`kubectl describe` vs `kubectl logs`**: `describe` shows the *scheduling and lifecycle story* (events — why a Pod is Pending, CrashLoopBackOff, ImagePullBackOff); `logs` shows the *application's own stdout/stderr output* (see [[Centralized Logging]]'s point about containers logging to stdout rather than files) — a common real mistake is reaching for `logs` on a Pod that never actually started, which produces nothing useful, when `describe` would show the actual scheduling failure immediately.
- **ConfigMaps and Secrets**: Kubernetes' own mechanisms for injecting configuration and sensitive values into Pods without baking them into the container image itself — conceptually similar in purpose to environment-variable injection in plain Podman/Docker, but managed and versioned as first-class cluster objects.
- **Persistent Volumes**: Pods are ephemeral by design — any data written inside a container's own filesystem is lost when the Pod is replaced. PersistentVolumes/PersistentVolumeClaims are the abstraction for durable storage that survives a Pod's own lifecycle, directly analogous in purpose to why [[Software RAID (mdadm)|RAID]] and [[LUKS Disk Encryption|LUKS Encryption]] matter at the single-host storage layer, just one layer further removed.
- **Helm**: a package manager for Kubernetes — bundles a related set of YAML manifests (Deployment, Service, ConfigMap, etc.) into one versioned, parameterized "chart" that can be installed/upgraded/rolled-back as a single unit, rather than hand-managing dozens of individual YAML files.
- **StatefulSets vs Deployments**: Deployments assume replicas are interchangeable and stateless; StatefulSets exist for workloads (databases, for instance) that need a stable, predictable identity and storage per replica — worth knowing the distinction exists even without deep StatefulSet experience yet.
- **Ingress**: a Service (Section 3) only handles traffic *within* the cluster by default; an Ingress is the object that actually exposes HTTP(S) routing rules to the outside world, conceptually playing a very similar role to the [[Web Servers & Reverse Proxy|nginx/HAProxy reverse-proxy]] material already covered, just implemented as a native cluster object rather than a hand-configured server.

**Practice:**

- [ ] Deliberately break something (typo an image name) and practice using `kubectl describe pod` to diagnose it, rather than `kubectl logs`

---

## Self-Check Questions

> [!question]- 1. Which problems appear once containers run on more than one machine?
> Restarting crashed containers, moving work off a dead host, load-balancing across replicas as they come and go, rolling out new versions without downtime, and finding services whose location keeps changing. Kubernetes answers all of them from a declared desired state.

> [!question]- 2. What is the difference between `podman run -d nginx` and `kubectl apply -f deployment.yaml`?
> The first is imperative: do this once, now. The second is declarative: this is what should exist. Controllers keep comparing the real state with it and correct any drift, for as long as the object exists.

> [!question]- 3. What is a pod, and why isn't the smallest unit just a container?
> One or more containers scheduled together on one node, sharing an IP address (they talk over `localhost`) and volumes. Some apps need a tightly coupled helper, such as a log shipper or a proxy sidecar.

> [!question]- 4. What does a Deployment do that a bare pod doesn't?
> It keeps N identical pods running (through a ReplicaSet), replaces any that die, and rolls out a new version gradually, with a rollback if needed.

> [!question]- 5. How does a Service find the pods it sends traffic to?
> Through its label selector. Every ready pod whose labels match (e.g. `app: web-app`) becomes an endpoint, and the list updates as pods come and go. The Service keeps one stable name and virtual IP.

> [!question]- 6. In the Deployment manifest, which two places must carry the same label, and why?
> `spec.selector.matchLabels` and `spec.template.metadata.labels`. The Deployment manages only the pods its selector matches; if they differ, the API rejects it.

> [!question]- 7. What are a namespace and a node?
> A namespace is a logical partition of one cluster (`dev`, `staging`, `kube-system`). A node is a machine, physical or virtual, that runs pods.

> [!question]- 8. Name the main control-plane parts and what each does.
> The API server (every change goes through it), etcd (stores the cluster state), the scheduler (picks a node for each new pod) and the controller manager (runs the loops that drive real state towards desired state).

> [!question]- 9. What runs on every worker node?
> The kubelet (starts and watches the node's pods through the container runtime), a container runtime such as containerd or CRI-O, and kube-proxy or an equivalent that programs Service routing.

> [!question]- 10. A pod is stuck in `CrashLoopBackOff`. Which commands do you run first?
> `kubectl describe pod NAME` (events, exit codes, OOMKilled) and `kubectl logs NAME --previous` (output of the crashed attempt).

> [!question]- 11. What does a `ClusterIP` Service give you, and what does it not?
> A virtual IP and DNS name reachable only inside the cluster. To reach it from outside you need a `NodePort`, a `LoadBalancer`, an Ingress or Gateway, or `kubectl port-forward` for testing.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Apply desired state | `kubectl apply -f deployment.yaml` |
| What is running | `kubectl get pods,deploy,svc -o wide` · `kubectl get all -n NS` |
| Why is it unhappy | `kubectl describe pod NAME` · `kubectl get events --sort-by=.lastTimestamp` |
| Logs | `kubectl logs NAME` · `kubectl logs NAME --previous` · `kubectl logs deploy/NAME` |
| Shell inside | `kubectl exec -it NAME -- sh` |
| Scale | `kubectl scale deploy/NAME --replicas=5` |
| Roll out / undo | `kubectl set image deploy/NAME nginx=nginx:1.28` · `kubectl rollout status deploy/NAME` · `kubectl rollout undo deploy/NAME` |
| Which pods a Service uses | `kubectl get endpointslices -l kubernetes.io/service-name=SVC` |
| Test a Service locally | `kubectl port-forward svc/NAME 8080:80` |
| Explain a field | `kubectl explain deployment.spec.selector` |
| Remove | `kubectl delete -f deployment.yaml` |

---

## Connections
- **Parent Node:** [[16 - Containerization]]
- **Related Notes:** [[cgroups]], [[ulimits]], [[Web Servers & Reverse Proxy]], [[Centralized Logging]], [[22 - Cloud & Virtualization]], [[System Logging|System Logging (rsyslog, journald)]]
