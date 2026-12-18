---
title: "Resources, Probes & Autoscaling"
parent: "[[D09 - Kubernetes]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "Requests and limits"
  - "Liveness and readiness probes"
  - "HorizontalPodAutoscaler"
  - "OOMKilled"
  - "Scheduling"
tags: [devops, kubernetes, scheduling, autoscaling, reliability]
category: DevOps Roadmap
verified: 2026-12-15
---

# Resources, Probes & Autoscaling

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The scheduler places pods by what they **request**; the kernel enforces what they are **limited** to; probes tell Kubernetes when a pod can take traffic and when it needs a restart; and the autoscaler adds pods when they get busy. This note sets all of them on one Deployment and watches each one act: a pod kept out of the Service until it warmed up, a container OOM-killed at its memory limit, a pod nobody could schedule, and an autoscaler going from one pod to five and back.

> [!abstract] What you will be able to do after this note
> - Set CPU and memory requests and limits, and predict the QoS class and what happens at each limit
> - Configure startup, readiness and liveness probes for what each is for
> - Read an `OOMKilled` and a `FailedScheduling` and fix them
> - Scale on CPU with a HorizontalPodAutoscaler, and know when KEDA or the Vertical Pod Autoscaler fits better
> - Steer placement with node selectors, affinity, taints and topology spread, including GPU nodes

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Workloads and scheduling: resource limits, autoscaling, node affinity, taints and tolerations |
> | **CKAD** | Application observability and maintenance: probes; resource requirements |
> | **KCNA** | Container orchestration: scheduling, autoscaling |

---

## 0. Set Up a Practice Area

A namespace `lab` (without the restricted Pod Security label, to keep the examples short). The demo app answers `/healthz` at once, answers `/ready` with 503 until `WARMUP_SECONDS` have passed, and grabs 50 MiB of memory per request to `/hog/50`.

For `kubectl top` and the autoscaler you need metrics-server. The lab built it from source and installed it with a Kustomize overlay (the registry was blocked; see [[Helm, Kustomize & Operators]]). Normally: `kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml`, plus `--kubelet-insecure-tls` on kind.

---

## 1. The Deployment

> [!model] Mental model: requests are for the scheduler, limits are for the kernel
> A **request** is what the scheduler reserves: a pod is placed only on a node with that much unreserved room. A **limit** is enforced by the kernel while it runs: above its CPU limit a container is slowed (throttled), above its memory limit it is killed (`OOMKilled`). Probes tell Kubernetes whether to send it traffic (readiness) or restart it (liveness), and autoscalers change how many pods there are, based on usage measured against the requests.

```layers
title: One container's resources
memory limit | above it: OOMKilled ;; CPU limit | above it: throttled, not killed
actual usage | can rise above the request, up to the limit
request | reserved by the scheduler; the HPA measures against it
```

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: lab
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: api
          image: shop/api:1.1.0
          env:
            - name: WARMUP_SECONDS
              value: "20"
          ports:
            - containerPort: 8080
          resources:
            requests:            # what the scheduler reserves
              cpu: 100m          # a tenth of a core
              memory: 64Mi
            limits:
              memory: 128Mi      # the kernel kills the container above this
          startupProbe:          # give slow starters time; other probes wait for it
            httpGet:
              path: /healthz
              port: 8080
            periodSeconds: 2
            failureThreshold: 30 # up to 60 s to start
          readinessProbe:        # may it receive traffic now?
            httpGet:
              path: /ready
              port: 8080
            periodSeconds: 5
          livenessProbe:         # is it stuck and in need of a restart?
            httpGet:
              path: /healthz
              port: 8080
            periodSeconds: 10
            failureThreshold: 3
```

---

## 2. Requests, Limits and QoS

| | CPU | Memory |
| :--- | :--- | :--- |
| **Request** | Reserved for scheduling; the share of CPU under contention | Reserved for scheduling |
| **Limit** | Throttled above it (never killed) | **OOM-killed** above it |

The QoS class follows from them:

| Class | When | Evicted under node pressure |
| :--- | :--- | :--- |
| `Guaranteed` | Requests equal limits for CPU and memory in every container | Last |
| `Burstable` | Some requests or limits set | In between |
| `BestEffort` | Nothing set | First |

This pod is `Burstable` (`kubectl describe pod` shows `QoS Class: Burstable`). A common, sensible pattern: set memory request and limit (equal for predictability), set a CPU request, and leave the CPU limit off so idle CPU is not wasted to throttling. Many teams enforce defaults per namespace with a `LimitRange` and caps with a `ResourceQuota`.

### The memory limit in action

```bash
kubectl -n lab exec <pod> -- python -c "import urllib.request as u; print(u.urlopen('http://127.0.0.1:8080/hog/50').read().decode())"   # three times
```

```text
holding 50 MiB
holding 100 MiB
command terminated with exit code 137
```

```bash
kubectl -n lab describe pod <pod> | grep -A6 "Last State"
```

```text
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Wed, 16 Dec 2026 04:41:22 +0000
      Finished:     Wed, 16 Dec 2026 04:42:26 +0000
    Ready:          False
    Restart Count:  1
```

Exit code 137 is 128 + 9: killed by SIGKILL. The container went over 128 MiB, the kernel's OOM killer ended it, and the kubelet restarted it (`RESTARTS 1`). Either the limit is too low for real use, or the app leaks; `kubectl top pod` over time tells you which. The mechanism is the cgroup memory limit from [[cgroups]].

### A pod nobody can place

```text
NAME                  READY   STATUS    RESTARTS   AGE
big-67dcf5b85-vx5mf   0/1     Pending   0          5s
Events:
  Warning  FailedScheduling  5s    default-scheduler  0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu. preemption: 0/3 nodes are available: 3 Preemption is not helpful for scheduling.
```

The pod requested 64 CPUs. Of three nodes, the control plane has a taint the pod does not tolerate, and the two workers have only 4 allocatable CPUs each (`kubectl describe node` shows `Allocatable: cpu: 4`). Requests count against allocatable capacity even when nodes are idle, which is why oversized requests waste clusters. A cluster autoscaler (or Karpenter on AWS) adds nodes when pods are Pending for lack of capacity.

**Practice:**

- [ ] Set requests and limits and read the QoS class
- [ ] Push a container past its memory limit and read `OOMKilled` and exit code 137
- [ ] Request more than any node has and read the `FailedScheduling` event

Try it: set requests and limits, drag the usage sliders, and see the QoS class, scheduling, throttling and OOM kills change.

```explore k8sres
```

---

## 3. Probes

| Probe | Question | On failure |
| :--- | :--- | :--- |
| `startupProbe` | Has it finished starting? | Keep waiting up to `failureThreshold × periodSeconds`, then restart |
| `readinessProbe` | Can it take traffic now? | Removed from Service endpoints; not restarted |
| `livenessProbe` | Is it hung? | Container restarted |

During a rolling update, with the 20-second warm-up:

```text
NAME                   READY   STATUS    RESTARTS   AGE
web-5c6c8649c4-6fxhl   1/1     Running   0          44s
web-6dbf6d994-db5gj    0/1     Running   0          10s
10.244.2.20 ready=true
10.244.2.21 ready=false
...
NAME                   READY   STATUS        RESTARTS   AGE
web-5c6c8649c4-6fxhl   1/1     Terminating   0          69s
web-6dbf6d994-db5gj    1/1     Running       0          35s
10.244.2.20 ready=false
10.244.2.21 ready=true
```

The new pod was `Running` but `0/1` and marked not ready in the EndpointSlice, so it got no traffic, and the old pod was only removed once the new one became ready. `describe` showed the probe's view: `Readiness probe failed: HTTP probe failed with statuscode: 503`.

Rules that prevent outages:

- **Liveness must not check dependencies.** If the database is down and every pod's liveness probe fails, Kubernetes restarts every pod, which fixes nothing and adds a restart storm. Liveness checks only "is this process alive"; readiness may check what the pod needs to serve.
- **Use a startup probe for slow starters** instead of a long `initialDelaySeconds` on liveness.
- **Shut down gracefully.** On delete, the pod is removed from endpoints and gets SIGTERM; after `terminationGracePeriodSeconds` (30 s) it gets SIGKILL. The lab app ignored SIGTERM, so every old pod hung in `Terminating` for the full 30 seconds. Handle SIGTERM, and add a short `preStop` sleep so load balancers notice the pod is gone before it stops accepting connections.

**Practice:**

- [ ] Add a readiness probe with a warm-up and watch the EndpointSlice during a rollout

---

## 4. Autoscaling

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
  namespace: lab
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 1
  maxReplicas: 5
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 50     # percent of the CPU request
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 60 # default 300: do not flap
```

Three pods hammering the Service, then stopped:

```text
NAME   REFERENCE        TARGETS         MINPODS   MAXPODS   REPLICAS   AGE
web    Deployment/web   cpu: 1%/50%     1         5         1          41s
web    Deployment/web   cpu: 326%/50%   1         5         5          61s
web    Deployment/web   cpu: 75%/50%    1         5         5          2m1s
web    Deployment/web   cpu: 1%/50%     1         5         5          3m19s
web    Deployment/web   cpu: 1%/50%     1         5         2          4m9s
web    Deployment/web   cpu: 1%/50%     1         5         1          4m34s
```

```text
Normal  SuccessfulRescale  horizontal-pod-autoscaler  New size: 5; reason: cpu resource utilization (percentage of request) above target
Normal  SuccessfulRescale  horizontal-pod-autoscaler  New size: 2; reason: All metrics below target
Normal  SuccessfulRescale  horizontal-pod-autoscaler  New size: 1; reason: All metrics below target
```

Utilisation is measured against the **request**: 326% means three times the 100m request. Without a CPU request, the HPA cannot compute a percentage. It jumped straight to the maximum, stayed at 75% (still above target, but capped at 5), and scaled down only after the load stopped and the stabilisation window passed. Do not also set `replicas` in the Deployment manifest you apply from Git, or every apply resets the count the HPA chose.

Other scalers:

- **KEDA** scales on events (queue length, Kafka lag, Prometheus queries, cron) and can scale to zero.
- **Vertical Pod Autoscaler** recommends or sets requests from observed use; useful for right-sizing, but do not let it and the HPA both act on CPU.
- **Cluster autoscaler / Karpenter** add and remove nodes.

**Practice:**

- [ ] Install metrics-server, create an HPA, generate load, and watch it scale up and down

---

## 5. Placement

| Tool | Says | Example |
| :--- | :--- | :--- |
| `nodeSelector` | Only nodes with this label | `disktype: ssd` |
| Node affinity | Required or preferred node rules | prefer zone `eu-central-1a` |
| Pod anti-affinity | Not next to pods like this | replicas on different nodes |
| `topologySpreadConstraints` | Spread evenly across zones or nodes | `maxSkew: 1` over `topology.kubernetes.io/zone` |
| Taints and tolerations | Nodes repel pods unless tolerated | the control plane's `node-role.kubernetes.io/control-plane:NoSchedule` |
| `PodDisruptionBudget` | Keep at least N pods during voluntary disruptions | node drains during upgrades |

```yaml
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: kubernetes.io/hostname
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app: web
```

**GPU nodes** for AI workloads are usually tainted so only GPU work lands there. The NVIDIA device plugin advertises `nvidia.com/gpu` as a resource, requested like CPU (`limits: nvidia.com/gpu: 1`). Newer clusters use **Dynamic Resource Allocation** (`ResourceClaim`s, GA since 1.34) to ask for devices with specific properties, share them, or split them.

> [!warning] Not run in the lab
> Placement rules, PodDisruptionBudgets, KEDA, the VPA, cluster autoscaling and GPU scheduling were not run: the lab had two small worker nodes and no GPUs.

---

## 6. What You Will Stumble Upon at Work

- **No requests at all**, so the scheduler packs nodes until they fall over, and the HPA cannot work.
- **CPU limits that throttle** latency-sensitive apps while the node is idle.
- **Liveness probes that check the database**, turning a database blip into a restart storm.
- **Java or Node apps OOM-killed** because the runtime's heap is sized for the node, not the container limit. Set heap from the limit.
- **`replicas:` in Git fighting the HPA.**
- **Pods `Pending`** after someone added a taint or a required affinity nobody can satisfy.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The container restarted. Why, and what are the two possible fixes?
> ```text
>     Last State:     Terminated
>       Reason:       OOMKilled
>       Exit Code:    137
>     Restart Count:  1
> ```
> It used more memory than its limit, and the kernel killed it (137 = 128 + SIGKILL). Either the limit is too low for the app's real needs (raise it, and the request), or the app leaks memory (fix the app). `kubectl top pod` over time tells you which.

> [!output] Why is this pod Pending, and why does preemption not help?
> ```text
> Warning  FailedScheduling  default-scheduler  0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu.
> preemption: 0/3 nodes are available: 3 Preemption is not helpful for scheduling.
> ```
> The pod requests more CPU than either worker can ever offer, and the third node is tainted (the control plane). Evicting other pods would not free enough, so preemption cannot help. Lower the request or add bigger nodes.

> [!output] The HPA reports 326%. Of what, and why did it stop at 5 replicas?
> ```text
> web    Deployment/web   cpu: 326%/50%   1         5         5          61s
> ```
> 326% of the pods' CPU **request** (100m), against a target of 50%. It wanted far more pods, but `maxReplicas` is 5. Raise the maximum, make the app more efficient, or check that the request reflects reality.

> [!output] Two pods, one Running but 0/1. Is it getting traffic?
> ```text
> web-5c6c8649c4-6fxhl   1/1     Running   0          44s
> web-6dbf6d994-db5gj    0/1     Running   0          10s
> 10.244.2.20 ready=true
> 10.244.2.21 ready=false
> ```
> No. Its readiness probe is failing (the app is warming up), so its endpoint is marked not ready and the Service sends traffic only to the old pod. It joins once `/ready` returns 200.

---

## Self-Check Questions

> [!question]- 1. What happens when a container exceeds its CPU limit, and its memory limit?
> CPU: it is throttled and slowed down. Memory: it is killed (`OOMKilled`) and restarted.

> [!question]- 2. Why should a liveness probe not check the database?
> A database outage would fail every pod's liveness probe and restart them all, which does not fix the database and makes recovery slower. Use readiness for dependency checks.

> [!question]- 3. What does the HPA need to scale on CPU utilisation?
> metrics-server (or another metrics API) and a CPU request on the containers, since utilisation is a percentage of the request.

> [!question]- 4. How do you make sure only GPU workloads land on expensive GPU nodes?
> Taint the GPU nodes, and give GPU workloads a matching toleration plus a GPU resource request (or a ResourceClaim with DRA).

> [!question]- 5. What makes a pod `Guaranteed`?
> Every container has CPU and memory requests equal to its limits.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Usage | `kubectl top nodes`, `kubectl top pods -n lab --containers` |
| Node capacity | `kubectl describe node NODE` (Allocatable, Allocated resources) |
| Why it restarted | `kubectl describe pod POD` (Last State, Events) |
| Set resources | `kubectl set resources deploy/web --requests=cpu=100m,memory=64Mi --limits=memory=128Mi` |
| Autoscale | `kubectl autoscale deploy web --cpu-percent=50 --min=1 --max=5` |
| HPA state | `kubectl get hpa -w`, `kubectl describe hpa web` |
| Taint a node | `kubectl taint nodes NODE gpu=true:NoSchedule` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Config, Storage & Pod Security]]
- **Next:** [[Helm, Kustomize & Operators]]
- **Related:** [[cgroups]], [[Load Balancing, Health Checks & CDNs]]
- **Where this leads:** [[D12 - Observability]], [[D14 - Reliability and Incident Response]]
