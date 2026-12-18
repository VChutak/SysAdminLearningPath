---
title: "Debugging Kubernetes Workloads"
parent: "[[D09 - Kubernetes]]"
order: 6
status: sub-node
difficulty: hard
aliases:
  - "CrashLoopBackOff"
  - "ImagePullBackOff"
  - "kubectl debug"
  - "Kubernetes troubleshooting"
tags: [devops, kubernetes, troubleshooting, debugging]
category: DevOps Roadmap
verified: 2026-12-15
---

# Debugging Kubernetes Workloads

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Almost every Kubernetes problem shows up as a pod status or an event, and the same few commands find the cause. This note collects the failures met in this spine and adds new ones, each with the real output and the path to the fix: `CrashLoopBackOff`, `CreateContainerConfigError`, `ImagePullBackOff`, `Pending`, `OOMKilled`, a Service with no endpoints, and the lab cluster's own start-up failures. It ends with `kubectl debug` for pods without a shell and for nodes.

> [!abstract] What you will be able to do after this note
> - Work through a fixed order: `get`, `describe` (events), `logs`, `exec` or `debug`, then the node
> - Map each pod status to its usual causes and the command that confirms them
> - Debug a Service from the outside in: DNS, ClusterIP, endpoints, selector, readiness
> - Attach an ephemeral debug container to a running pod, and get a shell on a node
> - Read kubelet and container runtime logs when the cluster itself is broken

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Troubleshooting (the largest domain): workloads, cluster components, nodes, networking |
> | **CKAD** | Application observability and maintenance: debugging, logs, events |

---

## 0. Set Up a Practice Area

A namespace `debug` on the lab cluster. The demo app exits at start-up with `config error: DATABASE_URL is not set` when `CRASH_ON_START=1`.

---

## 1. The Order That Finds Most Problems

> [!model] Mental model: follow the same order every time
> Kubernetes debugging is fast when you always take the same path: see the state (`get`), read the **events** (`describe`), read the container's logs (including `--previous` for a crash), then look inside (`exec` or `debug`), and only then suspect the node. Most problems reveal themselves at the second step.

```flow
title: The order that finds most problems
kubectl get pods | status: Pending, CrashLoopBackOff, ImagePullBackOff
->
kubectl describe pod | events: scheduling, pulls, probes, OOM
->
kubectl logs (--previous) | what the app said before it died
->
kubectl exec or debug | look inside
->
the node | kubelet and container runtime logs
```

```bash
kubectl get pods -n NS -o wide                         # status, restarts, node
kubectl describe pod POD -n NS                         # state, last state, events at the bottom
kubectl logs POD -n NS [-c CONTAINER] [--previous]     # what the app said
kubectl get events -n NS --sort-by=.lastTimestamp      # everything recent, in order
kubectl exec -it POD -n NS -- sh                       # look inside (if it has a shell)
kubectl debug ...                                      # look inside (if it does not)
```

| Status | Usually means | Confirm with |
| :--- | :--- | :--- |
| `Pending` | No node fits (resources, taints, affinity) or a PVC is unbound | `describe pod` events (`FailedScheduling`) |
| `ContainerCreating` for long | Volume cannot mount, network plugin problem, slow image pull | `describe pod` events |
| `ImagePullBackOff` / `ErrImagePull` | Wrong name or tag, private registry without credentials | `describe pod` events |
| `CreateContainerConfigError` | Missing ConfigMap, Secret or key | `describe pod` events |
| `CrashLoopBackOff` / `Error` | The process exits: bad config, missing dependency, bug | `logs --previous`, `describe` (exit code) |
| `Running` but `0/1` | Readiness probe failing | `describe pod` (`Readiness probe failed`) |
| `OOMKilled` (last state) | Memory limit exceeded | `describe pod` (Last State, exit code 137) |
| `Terminating` for long | Process ignores SIGTERM, or a finalizer blocks deletion | grace period; `metadata.finalizers` |

---

## 2. CrashLoopBackOff

```bash
kubectl -n debug create deployment crash --image=shop/api:1.1.0
kubectl -n debug set env deploy/crash CRASH_ON_START=1
kubectl -n debug get pods -l app=crash
```

```text
NAME                     READY   STATUS   RESTARTS      AGE
crash-74b6d5658c-bhjjc   0/1     Error    3 (36s ago)   50s
```

```bash
kubectl -n debug describe pod crash-74b6d5658c-bhjjc
kubectl -n debug logs crash-74b6d5658c-bhjjc
```

```text
    State:          Terminated
      Reason:       Error
      Exit Code:    1
    Last State:     Terminated
      Reason:       Error
      Exit Code:    1
    Restart Count:  3
  Warning  BackOff    7s (x3 over 48s)  kubelet  spec.containers{api}: Back-off restarting failed container api in pod crash-74b6d5658c-bhjjc_debug(...)
config error: DATABASE_URL is not set
```

The status alternates between `Error` (it just exited) and `CrashLoopBackOff` (the kubelet waits longer and longer between restarts, up to five minutes). The exit code is the first clue: 1 is an application error, 137 a kill (OOM or liveness), 139 a segfault, 127 "command not found". The log says the rest: a required setting is missing. Use `kubectl logs --previous` to read the crashed run when a new one has already started; in the lab the runtime had sometimes already removed the old container (`unable to retrieve container logs`), and the current attempt's log showed the same message.

If a container exits too fast to inspect, override the command temporarily (`command: ["sleep", "3600"]`) or use `kubectl debug POD --copy-to=POD-debug --container=api -- sh` to start a copy with a shell instead of the app.

**Practice:**

- [ ] Break an app's start-up and find the cause from the exit code and logs
- [ ] Read the kubelet log on a node

---

## 3. CreateContainerConfigError

```text
NAME                     READY   STATUS                       RESTARTS   AGE
cfg-779cb6bf4d-mfbct     0/1     CreateContainerConfigError   0          15s
  Warning  Failed     3s (x3 over 15s)  kubelet  spec.containers{api}: Error: configmap "cfg-settings" not found
```

The container was never started: the kubelet could not build its environment because the referenced ConfigMap does not exist (or is in another namespace, or lacks the key). Create it, or fix the name; the pod starts on its own once it exists. Mark references `optional: true` only if the app really works without them.

**Practice:**

- [ ] Reference a missing ConfigMap and read `CreateContainerConfigError`

---

## 4. A Service That Does Not Answer

```text
NAME         ADDRESSTYPE   PORTS     ENDPOINTS   AGE
shop-gbg65   IPv4          <unset>   <unset>     16s
wget: can't connect to remote host (10.96.170.196): Connection refused
{"app":"shop"}
NAME                    READY   STATUS    RESTARTS   AGE   LABELS
shop-85cf8897d8-d6jtr   1/1     Running   0          19s   app=shop-api,pod-template-hash=85cf8897d8
shop-85cf8897d8-wpfg2   1/1     Running   0          19s   app=shop-api,pod-template-hash=85cf8897d8
```

DNS worked (the name resolved to the ClusterIP), but the connection was refused: the Service has no endpoints. Its selector is `app=shop`, while the pods are labelled `app=shop-api`. Work from the outside in:

1. Does the name resolve? (`nslookup shop.debug` from a pod)
2. Does the Service have endpoints? (`kubectl get endpointslices -l kubernetes.io/service-name=shop`)
3. If not: do the selector and the pod labels match (`--show-labels`)? Are the pods ready?
4. If yes: does `targetPort` match the port the container listens on? (`kubectl exec` or `debug`, then `netstat -tln`)
5. Then policies and gateways: NetworkPolicies, route status ([[Services, DNS & Gateway API]]).

`kubectl port-forward svc/shop 8080:80` tests a Service from your machine and skips everything in front of it.

**Practice:**

- [ ] Break a Service selector and debug it from DNS to endpoints to labels

---

## 5. Failures From Earlier Notes

| Output | Cause | Note |
| :--- | :--- | :--- |
| `ImagePullBackOff` on one new pod, old pods still serving | Tag `1.2.0` does not exist | [[Kubernetes Architecture & Workloads]] |
| `OOMKilled`, exit code 137 | Over the 128 MiB limit | [[Resources, Probes & Autoscaling]] |
| `0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu` | Request larger than any node | [[Resources, Probes & Autoscaling]] |
| `Readiness probe failed: HTTP probe failed with statuscode: 503` | App still warming up | [[Resources, Probes & Autoscaling]] |
| `storageclass.storage.k8s.io "fast-ssd" not found` | PVC names a missing class | [[Config, Storage & Pod Security]] |
| `ResolvedRefs=False BackendNotFound` | Route backend typo | [[Services, DNS & Gateway API]] |
| `ImagePullBackOff` for `gcr.io/k8s-staging-...` | Kustomize image override matched nothing | [[Helm, Kustomize & Operators]] |

---

## 6. `kubectl debug`

Many production images have no shell (distroless). An **ephemeral container** joins a running pod's namespaces with the tools you bring:

```bash
kubectl -n debug debug shop-85cf8897d8-d6jtr -it --image=busybox:1.37 --target=api --profile=general -- sh
# inside: ps; netstat -tln; wget -qO- http://127.0.0.1:8080/healthz
```

```text
PID   USER     TIME  COMMAND
    1 10001     0:00 python /app/app.py
   11 root      0:00 sh -c ps; netstat -tln 2>/dev/null | head -4; wget -qO- http://127.0.0.1:8080/healthz
   21 root      0:00 ps
Active Internet connections (only servers)
Proto Recv-Q Send-Q Local Address           Foreign Address         State
tcp        0      0 0.0.0.0:8080            0.0.0.0:*               LISTEN
ok
```

`--target=api` shares the app container's process namespace, so `ps` shows the app as PID 1; the network namespace is shared by the whole pod, so `netstat` shows its listening port. Ephemeral containers stay in the pod spec until the pod is replaced, and the session is logged: do not paste secrets.

A shell on a node, with the host filesystem at `/host`:

```bash
kubectl debug node/lab-worker -it --image=busybox:1.37 --profile=sysadmin -- chroot /host sh
# inside: crictl ps --name api; df -h /
```

```text
CONTAINER           IMAGE               CREATED             STATE               NAME                ATTEMPT             POD ID              POD                         NAMESPACE
77a378f5a225e       058384dc0ec84       24 seconds ago      Running             api                 0                   392e3cf069862       shop-85cf8897d8-d6jtr       debug
600b1484d3369       2618fe767e8f0       3 minutes ago       Running             api                 0                   2709dd1c5223b       api-85b8cddb8d-rpww6        production
overlay         252G   41G   29G  60% /
```

`crictl` talks to the container runtime directly, under Kubernetes: useful when the API says one thing and the node another. Delete the `node-debugger-...` pod afterwards.

> [!note] Attaching was unreliable in the lab
> In the lab, `kubectl run -i` and `kubectl debug -i` often printed `couldn't attach to pod ... falling back to streaming logs`. The commands still ran; their output came from `kubectl logs POD -c CONTAINER`.

**Practice:**

- [ ] Attach an ephemeral container with `--target` and list the app's processes
- [ ] Open a node shell with `kubectl debug node/...` and list containers with `crictl`

---

## 7. When the Cluster Itself Is Broken

The lab cluster failed to start twice, and both causes were found the same way: in the node's kubelet and runtime logs.

```bash
docker exec lab-control-plane journalctl -u kubelet --no-pager | grep -E 'E1216|err='   # on a real node: journalctl -u kubelet
```

```text
"command failed" err="failed to validate kubelet configuration, error: kubelet is configured to not run on a host using cgroup v1. cgroup v1 support is unsupported and will be removed in a future release"
```

The host used cgroup v1, which current kubelets refuse by default. After allowing it (`failCgroupV1: false`), the kubelet ran, but no control-plane pod started:

```text
"RunPodSandbox from runtime service failed" err="rpc error: code = Unknown desc = failed to start sandbox ...: failed to create containerd task: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: can't get final child's PID from pipe: EOF; runc init error(s): nsexec[1386]: failed to update /proc/self/oom_score_adj: Permission denied"
```

Kubernetes gives important pods a negative OOM score adjustment so the kernel kills them last. The lab sandbox forbids lowering it (`echo -999 > /proc/self/oom_score_adj` failed even on the host). Setting containerd's `restrict_oom_score_adj = true` (made for rootless setups) and the kubelet's and kube-proxy's `oomScoreAdj: 0` let the cluster start. You are unlikely to meet this exact problem, but the method carries over: when `kubectl` cannot reach the API, go to the node and read `journalctl -u kubelet`, `journalctl -u containerd` and `crictl ps -a`.

Other cluster-level checks:

```bash
kubectl get nodes                       # NotReady? describe the node: conditions, pressure, kubelet version
kubectl get --raw='/readyz?verbose'     # API server health checks
kubectl -n kube-system get pods         # control plane, DNS, CNI, kube-proxy
```

A NetworkPolicy plugin failing quietly ([[Services, DNS & Gateway API]]) was also found in a system pod's logs, not in `kubectl get`.

---

## 8. What You Will Stumble Upon at Work

- **"The pod is Running, so it works."** Check `READY`, restarts and the endpoints.
- **Logs gone** because the pod was replaced; ship logs off the node ([[D12 - Observability]]).
- **Events gone**: they are kept for about an hour. Look early, or export them.
- **Debugging in production by editing live objects**, which the next deploy reverts. Reproduce, fix in Git, redeploy.
- **AI explanations of `describe` output** that sound right and miss the one event that matters. Use them to speed up reading, then confirm in the output.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Restart count 3, exit code 1. Where do you look next, and what is the fix?
> ```text
>     Last State:     Terminated
>       Reason:       Error
>       Exit Code:    1
>     Restart Count:  3
>   Warning  BackOff  kubelet  Back-off restarting failed container api
> config error: DATABASE_URL is not set
> ```
> Exit code 1 is the application failing on its own, so the logs come next, and they name it: a required setting is missing. Provide `DATABASE_URL` (ConfigMap, Secret or env) and the next restart succeeds.

> [!output] The pods are Running and DNS resolves. Why is the connection refused?
> ```text
> NAME         ADDRESSTYPE   PORTS     ENDPOINTS   AGE
> shop-gbg65   IPv4          <unset>   <unset>     16s
> {"app":"shop"}
> shop-85cf8897d8-d6jtr   1/1   Running   app=shop-api,pod-template-hash=85cf8897d8
> ```
> The Service has no endpoints because its selector `app=shop` matches no pods; they are labelled `app=shop-api`. Fix the selector (or the labels).

> [!output] The pod never started a container. What is missing?
> ```text
> cfg-779cb6bf4d-mfbct     0/1     CreateContainerConfigError   0          15s
>   Warning  Failed     kubelet  spec.containers{api}: Error: configmap "cfg-settings" not found
> ```
> The ConfigMap `cfg-settings` that the pod takes its environment from does not exist in this namespace. Create it or fix the reference; the pod starts by itself afterwards.

> [!output] No control-plane pod starts. What is the node refusing to do?
> ```text
> runc create failed: unable to start container process: can't get final child's PID from pipe: EOF;
> runc init error(s): nsexec[1386]: failed to update /proc/self/oom_score_adj: Permission denied
> ```
> runc cannot set the negative OOM score adjustment Kubernetes asks for, because the host forbids lowering it. Every pod sandbox fails. Either run on a host that allows it, or tell containerd to restrict OOM adjustments (`restrict_oom_score_adj = true`).

---

## Self-Check Questions

> [!question]- 1. What do exit codes 1, 137 and 139 usually mean?
> 1: the application exited with an error. 137: killed by SIGKILL (OOM or failed liveness probe). 139: segmentation fault.

> [!question]- 2. What is the difference between `kubectl logs` and `kubectl logs --previous`?
> The first shows the current container's output; `--previous` shows the last terminated instance, which is where a crash's reason usually is.

> [!question]- 3. A Service resolves but times out. Name the checks in order.
> Endpoints exist? Selector matches pod labels? Pods ready? `targetPort` matches the listening port? Any NetworkPolicy blocking?

> [!question]- 4. Why use `kubectl debug` with an ephemeral container instead of `kubectl exec`?
> The image may have no shell or tools. The ephemeral container brings its own tools and shares the pod's network and (with `--target`) process namespace, without restarting the pod.

> [!question]- 5. `kubectl` cannot reach the API server. Where do you look?
> On the control-plane node: `crictl ps -a` for the API server and etcd containers, `journalctl -u kubelet`, the static pod manifests, certificates and disk space.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Overview | `kubectl get pods -A -o wide`, `kubectl get events -A --sort-by=.lastTimestamp` |
| Details | `kubectl describe pod POD` |
| Logs | `kubectl logs POD [-c C] [--previous] [-f] [--since=10m]`, `kubectl logs deploy/NAME` |
| Shell | `kubectl exec -it POD -- sh` |
| Ephemeral debug | `kubectl debug POD -it --image=busybox:1.37 --target=CONTAINER` |
| Debug a copy | `kubectl debug POD --copy-to=POD-dbg --container=C -- sh` |
| Node shell | `kubectl debug node/NODE -it --image=busybox:1.37 -- chroot /host sh` |
| Endpoints, labels | `kubectl get endpointslices -l kubernetes.io/service-name=SVC`, `kubectl get pods --show-labels` |
| Port forward | `kubectl port-forward svc/SVC 8080:80` |
| On the node | `journalctl -u kubelet`, `crictl ps -a`, `crictl logs ID` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Helm, Kustomize & Operators]]
- **Related:** [[Kubernetes Architecture & Workloads]], [[Resources, Probes & Autoscaling]], [[Services, DNS & Gateway API]], [[cgroups]]
- **Where this leads:** [[D12 - Observability]], [[D14 - Reliability and Incident Response]]
