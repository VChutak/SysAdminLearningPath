---
title: "Config, Storage & Pod Security"
parent: "[[D09 - Kubernetes]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "ConfigMaps and Secrets"
  - "PersistentVolumeClaims"
  - "StatefulSets"
  - "Pod Security Admission"
  - "Kubernetes RBAC"
tags: [devops, kubernetes, storage, security, rbac]
category: DevOps Roadmap
verified: 2026-12-15
---

# Config, Storage & Pod Security

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> An image should run unchanged in every environment, so configuration and secrets come from the cluster. Data that must outlive a pod goes on a persistent volume. And every pod should run with as little power as possible, while every person and program gets only the API permissions it needs. This note does all four on the lab cluster: ConfigMaps and Secrets (and why a changed ConfigMap did nothing), a StatefulSet whose data survives a deleted pod, a hardened pod, Pod Security Admission rejecting a root pod, and RBAC checked with `kubectl auth can-i`.

> [!abstract] What you will be able to do after this note
> - Inject configuration with ConfigMaps and Secrets as environment variables or files, and roll pods when they change
> - Explain why a Kubernetes Secret is only base64-encoded, and what actually protects it
> - Request storage with PersistentVolumeClaims and StorageClasses, and use StatefulSets for per-pod volumes
> - Harden pods with `securityContext` and enforce it with Pod Security Admission
> - Grant least-privilege API access with ServiceAccounts, Roles and RoleBindings

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Storage (PV, PVC, StorageClass); workloads (ConfigMaps, Secrets); cluster architecture (RBAC) |
> | **CKAD** | Application environment, configuration and security (ConfigMaps, Secrets, SecurityContexts, ServiceAccounts) |
> | **CKS** | Pod Security Standards, RBAC, least privilege |

---

## 0. Set Up a Practice Area

The `shop` namespace and `api` Deployment from the earlier notes. The demo app reads `GREETING` from its environment and reports whether `/etc/shop/secret/api-key` exists.

---

## 1. ConfigMaps and Secrets

> [!model] Mental model: keep the image generic and attach everything else
> The same image should run in every environment; what differs is **attached** at runtime: configuration from ConfigMaps, credentials from Secrets (only base64-encoded, so access control and encryption at rest are what protect them), and data from PersistentVolumeClaims. Security is attached the same way: a pod's `securityContext` and the namespace's Pod Security level decide what the container may do.

```bash
kubectl -n shop create configmap api-config --from-literal=GREETING=hi --from-literal=LOG_LEVEL=info
kubectl -n shop create secret generic api-secret --from-literal=api-key='sk-lab-123456'
```

In the Deployment's pod template:

```yaml
      containers:
        - name: api
          image: shop/api:1.1.0
          envFrom:
            - configMapRef:
                name: api-config        # every key becomes an environment variable
          volumeMounts:
            - name: secret
              mountPath: /etc/shop/secret
              readOnly: true
      volumes:
        - name: secret
          secret:
            secretName: api-secret      # every key becomes a file
```

```text
hi from api-567db4bff8-97vv6 version 1.1.0 api-key set
```

### A Secret is not encrypted

```bash
kubectl -n shop get secret api-secret -o jsonpath='{.data.api-key}'; echo
kubectl -n shop get secret api-secret -o jsonpath='{.data.api-key}' | base64 -d; echo
```

```text
c2stbGFiLTEyMzQ1Ng==
sk-lab-123456
```

Base64 is encoding, not encryption: anyone who can read the Secret object has the value. What protects Secrets is RBAC (few people may `get` them), encryption at rest in etcd (an `EncryptionConfiguration` on the API server, on by default on most managed clusters), and keeping them out of Git. In practice teams sync them from a secrets manager with the External Secrets Operator, or commit encrypted versions with Sealed Secrets or SOPS; see [[D13 - Secrets and Supply-Chain Security]].

### Changing a ConfigMap does not change running pods

```bash
kubectl -n shop patch configmap api-config -p '{"data":{"GREETING":"servus"}}'
curl -s http://127.0.0.1:30080/
kubectl -n shop rollout restart deploy/api && kubectl -n shop rollout status deploy/api
curl -s http://127.0.0.1:30080/
```

```text
configmap/api-config patched
hi from api-567db4bff8-97vv6 version 1.1.0 api-key set
deployment "api" successfully rolled out
servus from api-6fc4c7d885-jj9qg version 1.1.0 api-key set
```

Environment variables are read once, when the container starts. Mounted files are updated by the kubelet after a delay (about a minute), but only if the app rereads them, and never for `subPath` mounts. The dependable approaches: restart with `rollout restart`, or make the ConfigMap name part of the template so a change creates a rollout (Kustomize's `configMapGenerator` and Helm checksum annotations do this; see [[Helm, Kustomize & Operators]]).

**Practice:**

- [ ] Inject a ConfigMap as environment variables and a Secret as files; change the ConfigMap and roll the pods
- [ ] Decode a Secret with `base64 -d` and explain what actually protects it

---

## 2. Persistent Storage

```text
Pod ──> PersistentVolumeClaim ("I need 1Gi, ReadWriteOnce, class standard")
            │  bound to
            ▼
        PersistentVolume  (created on demand by the StorageClass's provisioner)
```

```bash
kubectl get storageclass
```

```text
NAME                 PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
standard (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  13m
```

- **Provisioner**: who creates the disk. On clouds a CSI driver (EBS, Persistent Disk, Azure Disk); in kind, local directories on the node.
- **Reclaim policy `Delete`**: deleting the claim deletes the disk and its data. Use `Retain` for anything precious.
- **`WaitForFirstConsumer`**: the volume is created only when a pod is scheduled, in that pod's zone or node.

Access modes: `ReadWriteOnce` (one node), `ReadOnlyMany`, `ReadWriteMany` (many nodes; needs shared storage such as NFS or CephFS, see [[NFS, autofs & Samba]]), `ReadWriteOncePod`.

### StatefulSets

A StatefulSet gives each pod a stable name and its own claim:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: kv
  namespace: data
spec:
  clusterIP: None            # headless: DNS names per pod
  selector:
    app: kv
  ports:
    - port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: kv
  namespace: data
spec:
  serviceName: kv
  replicas: 2
  selector:
    matchLabels:
      app: kv
  template:
    metadata:
      labels:
        app: kv
    spec:
      containers:
        - name: kv
          image: busybox:1.37
          command: ["sh", "-c", "echo started $(hostname) $(date +%T) >> /data/log; sleep 3600"]
          volumeMounts:
            - name: data
              mountPath: /data
  volumeClaimTemplates:      # one PVC per pod: data-kv-0, data-kv-1
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        resources:
          requests:
            storage: 1Gi
```

```text
NAME       READY   STATUS    RESTARTS   AGE
pod/kv-0   1/1     Running   0          9s
pod/kv-1   1/1     Running   0          4s

NAME                              STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS
persistentvolumeclaim/data-kv-0   Bound    pvc-fd8b8272-2ce4-4c91-abe8-d9b4112ec705   1Gi        RWO            standard
persistentvolumeclaim/data-kv-1   Bound    pvc-c7b230dc-b99d-46ff-8086-0a23348284e5   1Gi        RWO            standard
```

Deleting `kv-0` brought back a pod with the same name and the same volume:

```bash
kubectl -n data delete pod kv-0
kubectl -n data exec kv-0 -- cat /data/log
```

```text
started kv-0 04:38:56
started kv-0 04:39:32
```

Two start lines in one file: the data outlived the pod. Each pod also gets a DNS name, `kv-1.kv.data.svc.cluster.local`, which is how database replicas find each other. Pods start in order (`kv-0` before `kv-1`), and deleting the StatefulSet leaves the claims in place on purpose.

For real databases, prefer a managed database or an operator (CloudNativePG, for example) over a hand-written StatefulSet: backups, failover and upgrades are the hard part. Volume snapshots (`VolumeSnapshot`) need a CSI driver that supports them.

**Practice:**

- [ ] Run a StatefulSet, delete a pod, and confirm the data survived

---

## 3. Hardening Pods

```yaml
    spec:
      automountServiceAccountToken: false      # the app does not call the Kubernetes API
      securityContext:                         # pod level
        runAsNonRoot: true
        runAsUser: 10001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: api
          securityContext:                     # container level
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp                  # the one writable place
      volumes:
        - name: tmp
          emptyDir: {}
```

Inside the running pod:

```bash
kubectl -n shop exec <pod> -- sh -c 'id; ls -l /etc/shop/secret/; touch /newfile; touch /tmp/ok && echo tmp-writable'
```

```text
uid=10001 gid=0(root) groups=0(root)
total 0
lrwxrwxrwx 1 root root 14 Dec 16 04:37 api-key -> ..data/api-key
touch: cannot touch '/newfile': Read-only file system
tmp-writable
```

Not root, no capabilities, nothing writable except `/tmp`. An attacker who gets code execution cannot install tools or modify the app. Note `gid=0`: set `runAsGroup` (and `fsGroup` for volume ownership) too. The secret file is a symlink into `..data/`, which is how the kubelet swaps all keys at once when the Secret changes.

**Practice:**

- [ ] Harden a pod (non-root, read-only root, no capabilities) and keep it working with an `emptyDir`

---

## 4. Pod Security Admission

Pod Security Admission enforces the Pod Security Standards (`privileged`, `baseline`, `restricted`) per namespace, with labels:

```bash
kubectl label ns shop pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted --overwrite
kubectl -n shop run rootpod --image=busybox:1.37 -- sleep 3600
```

```text
Warning: existing pods in namespace "shop" violate the new PodSecurity enforce level "restricted:latest"
Warning: api-next-6b648dcb8b-p6mng (and 3 other pods): allowPrivilegeEscalation != false, unrestricted capabilities, runAsNonRoot != true, seccompProfile
namespace/shop labeled
Error from server (Forbidden): pods "rootpod" is forbidden: violates PodSecurity "restricted:latest": allowPrivilegeEscalation != false (container "rootpod" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "rootpod" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "rootpod" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "rootpod" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
```

Two things to notice. Labelling a namespace does not evict running pods; it only warns about them (here `api-next`, created without a security context). And the error lists exactly what to add. Roll out in steps: `warn` and `audit` first, fix the workloads, then `enforce`. Pin a version (`enforce-version=v1.37`) so a cluster upgrade cannot tighten rules unexpectedly. For rules beyond the standards (only images from our registry, required labels), use a policy engine: Kyverno, OPA Gatekeeper, or the built-in `ValidatingAdmissionPolicy`.

**Practice:**

- [ ] Enforce `restricted` on a namespace and read the rejection of a root pod

---

## 5. RBAC

Who may do what in the API:

| Object | Says |
| :--- | :--- |
| `ServiceAccount` | An identity for programs running in pods |
| `Role` / `ClusterRole` | A set of permissions (verbs on resources), in one namespace or cluster-wide |
| `RoleBinding` / `ClusterRoleBinding` | Gives a Role to users, groups or ServiceAccounts |

```bash
kubectl -n shop create serviceaccount reporter
kubectl -n shop create role pod-reader --verb=get,list,watch --resource=pods
kubectl -n shop create rolebinding reporter-reads-pods --role=pod-reader --serviceaccount=shop:reporter
kubectl auth can-i list pods    -n shop        --as=system:serviceaccount:shop:reporter
kubectl auth can-i delete pods  -n shop        --as=system:serviceaccount:shop:reporter
kubectl auth can-i list secrets -n shop        --as=system:serviceaccount:shop:reporter
kubectl auth can-i list pods    -n kube-system --as=system:serviceaccount:shop:reporter
```

```text
yes
no
no
no
```

Exactly what was granted, in one namespace, and nothing more. `kubectl auth can-i --list --as=...` prints everything an identity may do. People usually come in through the cloud's identity system or OIDC, mapped to groups that are bound to roles; avoid handing out `cluster-admin`, and remember that permission to create pods in a namespace is effectively permission to read every Secret that pods there can mount.

**Practice:**

- [ ] Create a read-only ServiceAccount and test it with `kubectl auth can-i`

---

## 6. What You Will Stumble Upon at Work

- **Secrets committed to Git as base64**, believed to be safe.
- **Config changes that "did not work"** because pods were never restarted.
- **PVCs stuck in `Pending`** because the StorageClass does not exist or the volume is in another zone than the node.
- **Data lost after deleting a claim** with reclaim policy `Delete`.
- **Containers that only work as root** and need `/` writable. Fix the image (a non-root user, writable paths as volumes) rather than relaxing the namespace.
- **ServiceAccounts with `cluster-admin`** because "it needed some permission".

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The PVC has been Pending for minutes. What is wrong?
> ```text
> NAME   STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS
> fast   Pending                                      fast-ssd
> Events:
>   Warning  ProvisioningFailed  3s    persistentvolume-controller  storageclass.storage.k8s.io "fast-ssd" not found
> ```
> The claim asks for StorageClass `fast-ssd`, which does not exist in this cluster, so nothing can provision a volume. Use a class from `kubectl get storageclass` (or leave it out to get the default).

> [!output] The ConfigMap was changed. Why does the app still say "hi"?
> ```text
> configmap/api-config patched
> hi from api-567db4bff8-97vv6 version 1.1.0 api-key set
> ```
> The value reaches the app as an environment variable, which is set when the container starts. Running pods keep the old value until they are recreated: `kubectl rollout restart deploy/api`.

> [!output] Why was this pod rejected, and what happened to pods already running?
> ```text
> Warning: existing pods in namespace "shop" violate the new PodSecurity enforce level "restricted:latest"
> Error from server (Forbidden): pods "rootpod" is forbidden: violates PodSecurity "restricted:latest":
> allowPrivilegeEscalation != false ... runAsNonRoot != true ...
> ```
> The namespace now enforces the `restricted` Pod Security Standard, and the new pod sets none of the required security fields. Existing pods keep running; only new pods are checked. Add the listed `securityContext` settings.

> [!output] Is this API key protected?
> ```text
> c2stbGFiLTEyMzQ1Ng==
> sk-lab-123456
> ```
> No. Secret values are only base64-encoded, and anyone allowed to read the Secret can decode it. Protection comes from RBAC, encryption at rest in etcd, and keeping Secrets out of Git.

---

## Self-Check Questions

> [!question]- 1. Why does a StatefulSet need a headless Service?
> It gives each pod a stable DNS name (`kv-0.kv.data.svc.cluster.local`), which replicas use to find each other.

> [!question]- 2. What happens to the data when you delete a PVC whose StorageClass has `reclaimPolicy: Delete`?
> The PersistentVolume and the underlying disk are deleted with it, and the data is gone.

> [!question]- 3. Why set `automountServiceAccountToken: false`?
> Most apps never call the Kubernetes API. Not mounting the token means a compromised container has no credentials to use against the cluster.

> [!question]- 4. Why roll out Pod Security Admission with `warn` before `enforce`?
> `warn` shows which workloads would be rejected without breaking deployments, so they can be fixed first.

> [!question]- 5. A developer may create pods in a namespace but not read Secrets. Can they still get at the Secrets?
> Yes: they can create a pod that mounts the Secret and read the file. Pod creation rights in a namespace imply access to its Secrets.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| ConfigMap, Secret | `kubectl create configmap NAME --from-literal=K=V`, `kubectl create secret generic NAME --from-file=key=./file` |
| Decode | `kubectl get secret NAME -o jsonpath='{.data.KEY}' \| base64 -d` |
| Roll pods after a change | `kubectl rollout restart deploy/api` |
| Storage | `kubectl get sc,pv,pvc -A` |
| Pod Security | `kubectl label ns NAME pod-security.kubernetes.io/enforce=restricted` |
| RBAC test | `kubectl auth can-i VERB RESOURCE -n NS --as=system:serviceaccount:NS:SA` |
| All permissions | `kubectl auth can-i --list --as=...` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Services, DNS & Gateway API]]
- **Next:** [[Resources, Probes & Autoscaling]]
- **Related:** [[Mounts]], [[NFS, autofs & Samba]], [[Sudoers & PAM]] (least privilege on hosts)
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]]
