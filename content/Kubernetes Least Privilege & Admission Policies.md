---
title: "Kubernetes Least Privilege & Admission Policies"
parent: "[[D13 - Secrets and Supply-Chain Security]]"
order: 5
status: sub-node
difficulty: hard
aliases:
  - "ValidatingAdmissionPolicy"
  - "Kyverno"
  - "kubectl auth can-i"
  - "Workload identity"
  - "Service account tokens"
  - "Default-deny NetworkPolicy"
tags: [devops, kubernetes, security, rbac, admission, cks]
category: DevOps Roadmap
verified: 2026-12-17
---

# Kubernetes Least Privilege & Admission Policies

**Parent:** [[D13 - Secrets and Supply-Chain Security]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A cluster is secure when every identity can do only its job, every pod runs with the fewest privileges, pods talk only to what they need, and nothing reaches the cluster that breaks those rules. This note works through those four layers on a kind cluster running Kubernetes 1.37: a deploy role checked with `kubectl auth can-i`, service account tokens as workload identity, a restricted Pod Security namespace and a hardened Deployment, default-deny network policies (and a lab where they are silently not enforced), and a built-in ValidatingAdmissionPolicy that accepts only digest-pinned images from your registry.

> [!abstract] What you will be able to do after this note
> - Write a namespaced role for a deploy pipeline and prove what it cannot do
> - Explain service account tokens, audiences and how clouds trust them (workload identity)
> - Run a workload that passes the `restricted` Pod Security level
> - Write default-deny network policies that still allow DNS
> - Write a ValidatingAdmissionPolicy in CEL and know when to reach for Kyverno
> - Find over-broad permissions in an existing cluster

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKS** | Cluster hardening (RBAC, service accounts), system hardening, minimising microservice vulnerabilities (Pod Security, securityContext), supply chain (admission), network policies |
> | **KCSA** | Kubernetes security fundamentals, the 4C model |

The basics of Pod Security Admission and RBAC are in [[Config, Storage & Pod Security]]. This note uses them the way a security review would.

---

## 0. Set Up a Practice Area

The kind cluster from [[D09 - Kubernetes]] (one control plane and one worker is enough). Images are loaded into the nodes with `kind load` so pods do not need to pull.

```bash
kubectl create ns shop
kubectl label ns shop pod-security.kubernetes.io/enforce=restricted pod-security.kubernetes.io/warn=restricted
```

---

## 1. RBAC for a Deploy Pipeline

> [!model] Mental model: three gates: who are you, may you, should this run
> Every request to the API server passes three gates in order. **Authentication** decides who is asking (a user or a service account token). **Authorization** (RBAC) decides whether that identity may do this verb on this resource. **Admission** checks the object itself: Pod Security, ValidatingAdmissionPolicies or Kyverno can reject a pod that RBAC allowed, because it runs as root or uses an untrusted image.

```flow
title: A request to the API server
authentication | who: user, or service account token
-> known identity
authorization: RBAC | may this identity create pods here?
-> allowed
admission | Pod Security, CEL policies, Kyverno
-> passes
stored in etcd | any gate can reject the request
```

The pipeline that deploys the shop needs to update Deployments in one namespace. It does not need Secrets, `exec`, deletes, or other namespaces.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: deployer, namespace: shop}
rules:
  - apiGroups: ["apps"]
    resources: ["deployments"]
    verbs: ["get", "list", "watch", "create", "update", "patch"]
  - apiGroups: [""]
    resources: ["pods", "services", "configmaps"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: {name: deployer, namespace: shop}
subjects: [{kind: ServiceAccount, name: deployer, namespace: shop}]
roleRef: {apiGroup: rbac.authorization.k8s.io, kind: Role, name: deployer}
```

Prove it, including what must fail:

```bash
A=--as=system:serviceaccount:shop:deployer
kubectl auth can-i create deployments -n shop $A
```

```text
create deployments -n shop:   yes
get secrets -n shop:          no
delete deployments -n shop:   no
create deployments -n default: no
create pods/exec -n shop:     no
```

`kubectl auth can-i --list -n shop $A` prints everything the identity may do in the namespace.

Permissions that look harmless and are not:

| Permission | Why it is dangerous |
| :--- | :--- |
| `create pods` (or Deployments, Jobs, ...) | Can start a pod that mounts any Secret or service account in the namespace, so it implies reading them |
| `get/list secrets` | Every credential in the namespace; `list` returns the values too |
| `pods/exec`, `pods/attach` | A shell in a running container, with its token and files |
| `escalate`, `bind` on roles | Grant yourself more than you have |
| `impersonate` | Act as any user or group, including `system:masters` |
| `nodes/proxy` | Talk to the kubelet API directly, bypassing much of the audit trail |
| `*` on anything | Includes everything added in future versions |

This is why a deploy role that creates Deployments must be limited to a namespace with nothing more valuable in it than the app's own secrets.

**Practice:**

- [ ] Create a deploy role, then show with `kubectl auth can-i` that it can update Deployments in its namespace and cannot read Secrets, delete, exec, or act in another namespace

---

## 2. Service Account Tokens and Workload Identity

Every pod runs as a service account. Kubernetes mounts a short-lived, automatically rotated token (a signed JWT) unless you say otherwise. Create one by hand to see inside:

```bash
kubectl -n shop create token deployer --audience=sts.amazonaws.com --duration=10m \
  | cut -d. -f2 | base64 -d 2>/dev/null | jq
```

```json
{
  "aud": ["sts.amazonaws.com"],
  "exp": 1797507969,
  "iss": "https://kubernetes.default.svc.cluster.local",
  "kubernetes.io": {"namespace": "shop", "serviceaccount": {"name": "deployer"}},
  "sub": "system:serviceaccount:shop:deployer"
}
```

- **`iss`** (issuer): the cluster. It publishes its public keys at `/.well-known/openid-configuration` and `/openid/v1/jwks`, so anyone can check the signature.
- **`aud`** (audience): who the token is meant for. A token for `sts.amazonaws.com` is rejected by the Kubernetes API and vice versa, so a leaked token is only useful to its intended receiver.
- **`sub`**: exactly which service account.

This is **workload identity**: a cloud (AWS IAM roles for service accounts and EKS Pod Identity, GKE Workload Identity, Azure Workload Identity) or OpenBao's `jwt`/`kubernetes` auth trusts the cluster's issuer and maps `sub` to a role. The pod gets cloud credentials without any stored secret, which removes "secret zero" ([[Secrets Management with OpenBao]]). The same idea lets a CI job assume a cloud role with its OIDC token ([[Securing CI-CD Pipelines]], [[AWS Accounts, IAM & Organizations]]). In a trust policy, always match `sub` exactly; a wildcard trusts every service account in every namespace.

Most pods never talk to the Kubernetes API. Do not give them a token at all:

```yaml
spec:
  automountServiceAccountToken: false
```

**Practice:**

- [ ] Create a token with a custom audience, decode it, and explain `iss`, `aud` and `sub`

---

## 3. Pods That Pass `restricted`

In the `restricted` namespace, a plain pod is refused with a list of what is wrong:

```text
Error from server (Forbidden): pods "bad" is forbidden: violates PodSecurity "restricted:latest": allowPrivilegeEscalation != false (container "bad" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "bad" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "bad" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "bad" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
```

A Deployment that passes, with an image built to run as non-root:

```yaml
spec:
  template:
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        seccompProfile: {type: RuntimeDefault}
      containers:
        - name: web
          image: nginxinc/nginx-unprivileged:stable-alpine
          ports: [{containerPort: 8080}]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: {drop: ["ALL"]}
          volumeMounts: [{name: tmp, mountPath: /tmp}]
      volumes: [{name: tmp, emptyDir: {}}]
```

`readOnlyRootFilesystem` is not required by `restricted`, but it stops an attacker from writing tools into the container; give the app an `emptyDir` for the few paths it must write. Note that Pod Security checks **pods**: a Deployment with a bad template is accepted, and its ReplicaSet then fails to create pods. Look at `kubectl get rs` and events when "the Deployment applied but nothing runs". The `warn` label prints the problems at apply time too.

**Practice:**

- [ ] Get a Deployment running in a `restricted` namespace with a read-only root filesystem and no service account token

---

## 4. Network Policies: Default Deny

Without policies every pod can reach every other pod in the cluster. Start each namespace with deny-all, allow DNS, then allow each real flow:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny, namespace: shop}
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: allow-dns, namespace: shop}
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
    - to:
        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: kube-system}}
          podSelector: {matchLabels: {k8s-app: kube-dns}}
      ports: [{protocol: UDP, port: 53}, {protocol: TCP, port: 53}]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: web-from-client, namespace: shop}
spec:
  podSelector: {matchLabels: {app: web}}
  policyTypes: [Ingress]
  ingress:
    - from: [{podSelector: {matchLabels: {role: client}}}]
      ports: [{protocol: TCP, port: 8080}]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: client-to-web, namespace: shop}
spec:
  podSelector: {matchLabels: {role: client}}
  policyTypes: [Egress]
  egress:
    - to: [{podSelector: {matchLabels: {app: web}}}]
      ports: [{protocol: TCP, port: 8080}]
```

A flow needs to be allowed on **both** ends: egress from the client and ingress to the server. The port is the container port (8080), not the Service port (80), because policies apply after the Service has translated the address.

The lab test, from a pod labelled `role=client` and one labelled `role=other`:

```text
before   client: 200   other: 200
after    client: 200   other: 200
```

Nothing changed, and nothing reported an error. The lab host's kernel lacked the nftables support kind's network plugin needs to enforce policies, exactly as in [[Services, DNS & Gateway API]]. The API accepts NetworkPolicy objects whether or not the network plugin enforces them. On a working setup (Calico, Cilium, or kind on a normal kernel) `other` times out. **Test every policy with a request that must fail**, and include that test in the cluster's acceptance checks.

**Practice:**

- [ ] Apply default-deny plus allow rules, then test one allowed and one denied connection, and explain the result you got

---

## 5. Admission Policies: Stop It Before It Runs

RBAC decides *who* may create something; admission policies decide *what* may be created. Kubernetes has a built-in, in-process way since 1.30: **ValidatingAdmissionPolicy**, with rules written in CEL. No webhook to run or keep available.

Only digest-pinned images from the company registry, in namespace `shop`:

```yaml
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicy
metadata: {name: images-pinned}
spec:
  failurePolicy: Fail
  matchConstraints:
    resourceRules:
      - apiGroups: ["apps"]
        apiVersions: ["v1"]
        operations: ["CREATE", "UPDATE"]
        resources: ["deployments"]
  validations:
    - expression: >-
        object.spec.template.spec.containers.all(c,
          c.image.startsWith('registry.example.com/') && c.image.contains('@sha256:'))
      message: "images must come from registry.example.com and be pinned by digest"
---
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicyBinding
metadata: {name: images-pinned}
spec:
  policyName: images-pinned
  validationActions: [Deny]
  matchResources:
    namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: shop}}
```

```text
$ kubectl -n shop create deployment t1 --image=nginx:latest
error: failed to create deployment: deployments.apps "t1" is forbidden: ValidatingAdmissionPolicy 'images-pinned' with binding 'images-pinned' denied request: images must come from registry.example.com and be pinned by digest

$ kubectl -n shop create deployment t2 --image=registry.example.com/shop@sha256:93b67dc5... --dry-run=server
deployment.apps/t2 created (server dry run)

$ kubectl -n default create deployment t3 --image=nginx --dry-run=server
deployment.apps/t3 created (server dry run)
```

It also caught the existing Deployment when someone tried to change its image to a tag:

```text
$ kubectl -n shop set image deploy/web web=nginxinc/nginx-unprivileged:latest
error: failed to patch image update to pod template: deployments.apps "web" is forbidden: ValidatingAdmissionPolicy 'images-pinned' ...
```

Policies do not re-check objects that already exist, which is why `web` (created before the policy) is still running with a tag. Roll out new policies with `validationActions: [Warn, Audit]` first, fix what they report, then switch to `Deny`. This example also only covers `containers` in Deployments; a real policy must include `initContainers`, `ephemeralContainers` and every workload kind, or match Pods directly.

**When to use Kyverno instead.** Kyverno (a policy engine running as an admission webhook; not run here because its images are on a registry the lab could not reach) adds what CEL policies cannot do alone: **mutating** (add default security contexts and labels), **generating** resources (a default-deny NetworkPolicy in every new namespace), **verifying image signatures and attestations** (`verifyImages` with cosign keys or keyless identities, see [[Provenance, Attestations & AI Supply-Chain Risks]]), and reports for existing resources. Kubernetes is adding mutating admission policies too, but signature verification needs a webhook. OPA Gatekeeper is the other common choice, with policies in Rego.

**Practice:**

- [ ] Write a ValidatingAdmissionPolicy that denies Deployments with unpinned images in one namespace, and show one denied and one allowed request

---

## 6. Reviewing a Cluster You Inherit

1. **Who is cluster-admin?** `kubectl get clusterrolebindings -o wide | grep cluster-admin`. Every binding needs an owner and a reason.
2. **Which service accounts can read Secrets or create pods cluster-wide?** `kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>` for each one that matters; tools like `rbac-tool` or `kubectl-who-can` scan all of them.
3. **Namespaces without Pod Security labels**: `kubectl get ns -L pod-security.kubernetes.io/enforce`.
4. **Namespaces without a default-deny policy**, and a test that proves enforcement.
5. **Is the API audit log on, and are Secrets encrypted at rest?** ([[Secrets in Git & Kubernetes with SOPS]]).
6. **Is the API server reachable from the internet?** It should not be.

> [!tip] Using AI here
> Paste a Role or ClusterRole and ask what an attacker could do with it, including indirect paths (create pods, then mount a token). Assistants are good at spotting `*` and `create pods` implications. Confirm each claim with `kubectl auth can-i` before changing a binding others depend on.

**Practice:**

- [ ] List every cluster-admin binding and every namespace without a Pod Security `enforce` label in a cluster

---

## 7. What You Will Stumble Upon at Work

- **A CI service account bound to `cluster-admin`** because "it needs to deploy".
- **`list secrets` granted for a dashboard** that only wanted names. `list` returns values.
- **NetworkPolicies on a plugin that ignores them.**
- **Default-deny egress that broke DNS**: every lookup times out, and pods fail in confusing ways.
- **An admission webhook that is down**, and with `failurePolicy: Fail` nobody can deploy anything. Built-in policies avoid this; webhooks need replicas and monitoring.
- **Policies that check `containers` and miss `initContainers`.**
- **Pod Security `restricted` labels on a namespace whose existing pods break on the next rollout.** Use `warn` and `audit` first.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The policies applied without errors. What does this result tell you?
> ```text
> before   client: 200   other: 200
> after    client: 200   other: 200
> ```
> `other` should have been blocked. The NetworkPolicy objects were stored, but the network plugin is not enforcing them (in the lab, the kernel lacked the needed nftables support). The API never reports this. Always test a connection that must fail.

> [!output] Which part of the token stops it being replayed against the Kubernetes API?
> ```json
> "aud": ["sts.amazonaws.com"],
> "iss": "https://kubernetes.default.svc.cluster.local",
> "sub": "system:serviceaccount:shop:deployer"
> ```
> The audience. The token is valid only for `sts.amazonaws.com`; the API server expects its own audience and rejects it. `sub` names the service account that a cloud trust policy should match exactly.

> [!output] `create deployments` is yes. Why is this still a risk to Secrets?
> ```text
> create deployments -n shop:   yes
> get secrets -n shop:          no
> ```
> Anyone who can create a Deployment can create a pod that mounts any Secret in the namespace as a file or environment variable and prints it. Creating workloads implies reading the namespace's Secrets; keep such roles to namespaces with nothing more sensitive than the app's own secrets.

---

## Self-Check Questions

> [!question]- 1. Why is `create pods` close to `get secrets`?
> A pod spec can mount any Secret (and any service account token) in its namespace. Whoever can create a pod can read them through it.

> [!question]- 2. What does setting `automountServiceAccountToken: false` protect against?
> If the container is compromised, there is no Kubernetes API token to steal and use. Most application pods never call the API.

> [!question]- 3. You added a default-deny policy and now nothing resolves DNS. Why?
> Default deny covers egress, including UDP and TCP port 53 to CoreDNS in `kube-system`. Add an egress rule that allows DNS to the `kube-dns` pods.

> [!question]- 4. ValidatingAdmissionPolicy or Kyverno?
> ValidatingAdmissionPolicy for yes/no rules on the object itself: built in, no webhook to keep running. Kyverno (or Gatekeeper) when you need to mutate, generate resources, verify image signatures, or report on existing resources.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Can this identity do it? | `kubectl auth can-i create deployments -n shop --as=system:serviceaccount:shop:deployer` |
| Everything it can do | `kubectl auth can-i --list -n shop --as=...` |
| Cluster-admin bindings | `kubectl get clusterrolebindings -o wide \| grep cluster-admin` |
| Token with audience | `kubectl create token SA --audience=X --duration=10m` |
| Cluster OIDC issuer | `kubectl get --raw /.well-known/openid-configuration` |
| Pod Security on a namespace | `kubectl label ns NS pod-security.kubernetes.io/enforce=restricted` |
| Pod Security per namespace | `kubectl get ns -L pod-security.kubernetes.io/enforce` |
| Test a policy without creating | `kubectl create ... --dry-run=server` |
| Admission policies | `kubectl get validatingadmissionpolicies,validatingadmissionpolicybindings` |

---

## Connections

- **Parent:** [[D13 - Secrets and Supply-Chain Security]]
- **Before this:** [[Provenance, Attestations & AI Supply-Chain Risks]], [[Config, Storage & Pod Security]]
- **Related:** [[Services, DNS & Gateway API]], [[Container Networking, Service Meshes & Zero Trust]], [[AWS Accounts, IAM & Organizations]], [[SELinux]], [[AppArmor]]
- **Where this leads:** [[D14 - Reliability and Incident Response]]
