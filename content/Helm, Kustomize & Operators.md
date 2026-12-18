---
title: "Helm, Kustomize & Operators"
parent: "[[D09 - Kubernetes]]"
order: 5
status: sub-node
difficulty: hard
aliases:
  - "Helm"
  - "Kustomize"
  - "Helm charts"
  - "Custom resources"
  - "Kubernetes operators"
tags: [devops, kubernetes, helm, kustomize, operators]
category: DevOps Roadmap
verified: 2026-12-15
---

# Helm, Kustomize & Operators

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Copying the same YAML for every environment does not last. Helm packages manifests as templated charts with values, versions and rollbacks; Kustomize patches plain YAML per environment without templates; and operators extend the API with your own resource types and a controller that manages them. This note writes a chart and watches Helm roll back a failed upgrade by itself, builds staging and production overlays with Kustomize, installs third-party software both ways, and defines a custom resource with validation.

> [!abstract] What you will be able to do after this note
> - Write a Helm chart with templates, helpers and values, and lint and render it
> - Install, upgrade, roll back and inspect releases; use `--rollback-on-failure` in pipelines
> - Build a Kustomize base with overlays, generators, image overrides and patches
> - Choose between Helm and Kustomize, and combine them
> - Explain CRDs and the operator pattern, and read a CRD's validation errors

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Cluster architecture: use Helm and Kustomize to install components; understand CRDs and operators |
> | **CKAD** | Application deployment: Helm, Kustomize |
> | **KCNA** | Cloud native application delivery |

---

## 0. Set Up a Practice Area

The lab cluster. Helm 4.3 (built from source in the lab; normally from the official install script or a package manager). Kustomize is built into `kubectl` (`kubectl kustomize`, `kubectl apply -k`).

---

## 1. A Helm Chart

> [!model] Mental model: fill in a template, or patch a copy
> Helm and Kustomize both turn source files into plain Kubernetes YAML, in opposite ways. Helm **fills in templates** with values, and tracks each install as a numbered release you can upgrade or roll back. Kustomize **patches plain YAML**: a base, plus an overlay per environment that changes only what differs. An operator goes one step further: a controller that keeps watching a custom resource and does the work a person would.

```text
shop-api/
├── Chart.yaml            # name, chart version, app version
├── values.yaml           # defaults, overridden per install
└── templates/
    ├── _helpers.tpl      # reusable snippets
    ├── configmap.yaml
    ├── deployment.yaml
    └── service.yaml
```

`helm create` generates a full skeleton (with HPA, HTTPRoute, Ingress and ServiceAccount templates). For learning, a small chart is clearer. `values.yaml`:

```yaml
replicaCount: 2
image:
  repository: shop/api
  tag: ""            # defaults to the chart's appVersion
  pullPolicy: IfNotPresent
greeting: hello
warmupSeconds: 0
resources:
  requests:
    cpu: 100m
    memory: 64Mi
  limits:
    memory: 128Mi
service:
  port: 80
```

`templates/deployment.yaml` (part):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}
  labels:
    {{- include "shop-api.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      {{- include "shop-api.labels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "shop-api.labels" . | nindent 8 }}
      annotations:
        # changes whenever the ConfigMap changes, so pods roll
        checksum/config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
    spec:
      containers:
        - name: api
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
          envFrom:
            - configMapRef:
                name: {{ .Release.Name }}-config
          resources:
            {{- toYaml .Values.resources | nindent 12 }}
```

The checksum annotation solves the problem from [[Config, Storage & Pod Security]]: a changed ConfigMap changes the pod template, so pods roll automatically.

```bash
helm lint shop-api
helm template demo shop-api -f values-prod.yaml --show-only templates/deployment.yaml
```

```text
==> Linting shop-api
[INFO] Chart.yaml: icon is recommended

1 chart(s) linted, 0 chart(s) failed
---
# Source: shop-api/templates/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: demo
...
  replicas: 3
...
        checksum/config: 37d0b566511ffba9e702dacd6d8eebd1f12a9d8da6e9b0f786e087bd3a70fb9c
...
          image: "shop/api:1.1.0"
```

Always render before installing: `helm template` shows exactly what will reach the cluster, and feeding its output to `kubectl apply --dry-run=server` validates it against the real API.

**Practice:**

- [ ] Write a small chart, lint it, and render it with a production values file

---

## 2. Releases: Install, Upgrade, Roll Back

```bash
helm install demo shop-api -n apps --create-namespace --wait --timeout 2m
helm upgrade demo shop-api -n apps -f values-prod.yaml --wait --timeout 2m
helm list -n apps
```

```text
NAME	NAMESPACE	REVISION	UPDATED                                	STATUS  	CHART         	APP VERSION
demo	apps     	2       	2026-12-16 04:58:19.912522524 +0000 UTC	deployed	shop-api-0.1.0	1.1.0
```

Then an upgrade to an image that does not exist, as a pipeline would run it:

```bash
helm upgrade demo shop-api -n apps -f values-prod.yaml --set image.tag=9.9.9 --rollback-on-failure --wait --timeout 45s
helm history demo -n apps
```

```text
level=WARN msg="upgrade failed" name=demo error="resource Deployment/apps/demo not ready. status: InProgress, message: Updated: 1/3\ncontext deadline exceeded"
Error: UPGRADE FAILED: release demo failed, and has been rolled back due to rollback-on-failure being set: resource Deployment/apps/demo not ready. status: InProgress, message: Updated: 1/3
context deadline exceeded
REVISION	UPDATED                 	STATUS    	CHART         	APP VERSION	DESCRIPTION
1       	Wed Dec 16 04:58:18 2026	superseded	shop-api-0.1.0	1.1.0      	Install complete
2       	Wed Dec 16 04:58:19 2026	superseded	shop-api-0.1.0	1.1.0      	Upgrade complete
3       	Wed Dec 16 04:58:34 2026	failed    	shop-api-0.1.0	1.1.0      	Upgrade "demo" failed: resource Deployment/apps/demo not ready...
4       	Wed Dec 16 04:59:19 2026	deployed  	shop-api-0.1.0	1.1.0      	Rollback to 2
```

Helm waited for the Deployment, saw it was not ready within 45 seconds, and rolled back to revision 2 as a new revision 4. The command exits non-zero, so the pipeline fails visibly while production keeps running the old version. In Helm 3 this flag was called `--atomic`; Helm 4 renamed it and made `--wait` watch resource status.

Other everyday commands:

```bash
helm get values demo -n apps          # what was set for this release
helm get manifest demo -n apps        # what Helm applied
helm rollback demo 2 -n apps          # manual rollback
helm uninstall demo -n apps
```

```text
USER-SUPPLIED VALUES:
greeting: welcome
replicaCount: 3
resources:
  ...
```

Helm stores each revision as a Secret in the release's namespace; that is how it knows the history and the previous manifests.

### Installing other people's charts

```bash
helm repo add bitnami https://charts.bitnami.com/bitnami        # classic repository
helm install eg oci://docker.io/envoyproxy/gateway-helm --version v1.10.1 -n envoy-gateway-system --create-namespace
helm show values oci://docker.io/envoyproxy/gateway-helm --version v1.10.1 > defaults.yaml
```

Pin chart versions, keep your overrides in a values file in Git, and read `helm show values` before installing. Many projects now publish charts to OCI registries. The lab installed Envoy Gateway from its chart source, because the registry was blocked; see [[Services, DNS & Gateway API]].

**Practice:**

- [ ] Install, upgrade, break an upgrade with `--rollback-on-failure`, and read the history

---

## 3. Kustomize

Kustomize keeps plain YAML and layers changes on top:

```text
kust/
├── base/
│   ├── deployment.yaml
│   ├── service.yaml
│   └── kustomization.yaml
└── overlays/
    ├── staging/kustomization.yaml
    └── production/kustomization.yaml
```

```yaml
# base/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - deployment.yaml
  - service.yaml
configMapGenerator:
  - name: api-config
    literals:
      - GREETING=hello
```

```yaml
# overlays/production/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: production
resources:
  - ../../base
labels:
  - pairs:
      env: production
images:
  - name: shop/api
    newTag: 1.0.0
configMapGenerator:
  - name: api-config
    behavior: merge
    literals:
      - GREETING=welcome
patches:
  - target:
      kind: Deployment
      name: api
    patch: |-
      - op: replace
        path: /spec/replicas
        value: 3
```

```bash
kubectl kustomize overlays/production     # render
kubectl apply -k overlays/production
kubectl get cm -n production
```

```text
configmap/api-config-k59c4b8286 created
service/api created
deployment.apps/api created
NAME                    DATA   AGE
api-config-k59c4b8286   1      0s
```

The generator adds a hash of the content to the ConfigMap name and rewrites every reference to it. Change a value and `kubectl diff -k` shows a new name, which changes the pod template and rolls the pods:

```text
-            name: api-config-k59c4b8286
+            name: api-config-m4cdt2gbg5
+  GREETING: servus
```

### When an override silently does nothing

The lab installed metrics-server with an overlay whose `images:` entry named `registry.k8s.io/metrics-server/metrics-server`. Nothing failed, but the pods went into `ImagePullBackOff` trying to pull `gcr.io/k8s-staging-metrics-server/metrics-server:master`: the upstream base used a different image name, so the rule matched nothing. Render and check before applying:

```bash
kubectl kustomize overlay | grep image:
```

```text
        image: local/metrics-server:v0.8.0
```

`kubectl kustomize` also printed `Warning: 'commonLabels' is deprecated. Please use 'labels' instead.` for the upstream file: `labels` (as above) replaces it.

**Practice:**

- [ ] Build a base and two overlays with a generator, an image override and a patch
- [ ] Change a generated ConfigMap and read the `kubectl diff -k` output

---

## 4. Helm or Kustomize?

| | Helm | Kustomize |
| :--- | :--- | :--- |
| Model | Templates plus values | Plain YAML plus patches |
| Best for | Distributing software to others; many knobs | Your own apps across environments |
| Releases and rollback | Built in | None (Git and GitOps provide them) |
| Readability | Templates get hard to read | What you see is what is applied |
| Hooks (pre-upgrade jobs) | Yes | No |

Common pattern: third-party software through Helm charts, your own services through Kustomize overlays, and a GitOps tool applying both ([[D10 - GitOps and Deployment Strategies]]). Kustomize can also inflate a Helm chart (`helmCharts:` in a kustomization) and patch the result.

---

## 5. Custom Resources and Operators

A CustomResourceDefinition adds a new type to the API:

```yaml
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.ops.example.com
spec:
  group: ops.example.com
  scope: Namespaced
  names:
    plural: backups
    singular: backup
    kind: Backup
    shortNames: [bk]
  versions:
    - name: v1
      served: true
      storage: true
      additionalPrinterColumns:
        - name: Schedule
          type: string
          jsonPath: .spec.schedule
        - name: Keep
          type: integer
          jsonPath: .spec.keep
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              required: [database, schedule]
              properties:
                database:
                  type: string
                schedule:
                  type: string
                keep:
                  type: integer
                  minimum: 1
                  maximum: 30
                  default: 7
```

```text
backup.ops.example.com/orders-nightly created
The Backup "bad" is invalid:
* spec.keep: Invalid value: 90: spec.keep in body should be less than or equal to 30
* spec.schedule: Required value
NAME             SCHEDULE    KEEP
orders-nightly   0 2 * * *   7
```

The API server validates custom resources against the schema and fills in defaults (`KEEP 7`), just as for built-in types. A CRD on its own only stores objects. An **operator** is a controller that watches them and does the work: creates CronJobs, runs the backup, reports progress in `status`. That is the same reconcile loop the built-in controllers use, written for your domain, usually with Kubebuilder or Operator SDK.

You already used operators in this spine: the Gateway API resources are CRDs, and Envoy Gateway is the controller that turns them into running proxies (`kubectl api-resources --api-group=gateway.networking.k8s.io` lists them). Well-known operators: cert-manager (TLS certificates), CloudNativePG (PostgreSQL), Prometheus Operator, External Secrets Operator.

> [!warning] Not run in the lab
> No controller was written for the `Backup` resource; the lab shows the CRD, defaults and validation only.

**Practice:**

- [ ] Create a CRD with a schema and trigger a validation error

---

## 6. What You Will Stumble Upon at Work

- **Unpinned chart versions** that upgrade a database chart by surprise.
- **`helm upgrade` without `--wait`**, which reports success while pods crash.
- **Releases stuck in `pending-upgrade`** after an interrupted run; `helm history` and `helm rollback` get them unstuck.
- **Huge values files** copied from upstream. Keep only what you change.
- **Kustomize overrides that match nothing.** Render and grep before applying.
- **CRDs deleted with a chart uninstall**, taking every custom resource with them. Treat CRDs as cluster infrastructure.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The upgrade failed. What is running in production now?
> ```text
> Error: UPGRADE FAILED: release demo failed, and has been rolled back due to rollback-on-failure being set:
> resource Deployment/apps/demo not ready. status: InProgress, message: Updated: 1/3
> 3   failed     Upgrade "demo" failed: ...
> 4   deployed   Rollback to 2
> ```
> Revision 2, the last good release. Only one of three pods updated before the timeout, so Helm rolled back automatically and recorded the rollback as revision 4. The non-zero exit fails the pipeline.

> [!output] Why does the ConfigMap's name change when only a value changed?
> ```text
> -            name: api-config-k59c4b8286
> +            name: api-config-m4cdt2gbg5
> +  GREETING: servus
> ```
> Kustomize's `configMapGenerator` appends a hash of the content to the name and updates every reference. The changed name changes the Deployment's pod template, so the pods roll out with the new configuration.

> [!output] Two errors for one object. What must the YAML change?
> ```text
> The Backup "bad" is invalid:
> * spec.keep: Invalid value: 90: spec.keep in body should be less than or equal to 30
> * spec.schedule: Required value
> ```
> The CRD's schema allows `keep` from 1 to 30 and requires `schedule`. Lower `keep` to at most 30 and add a `schedule`.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a chart's `version` and `appVersion`?
> `version` is the chart's own version (bump it whenever the chart changes); `appVersion` is the version of the application it deploys, often used as the default image tag.

> [!question]- 2. Why add a checksum of the ConfigMap as a pod annotation?
> So a ConfigMap change changes the pod template, which triggers a rolling update; otherwise running pods keep the old values.

> [!question]- 3. When would you choose Kustomize over Helm for your own service?
> When the differences between environments are small and you want plain, readable YAML without a template language; releases and rollbacks come from Git.

> [!question]- 4. What does an operator add that a CRD alone does not?
> A controller that watches the custom resources and acts on them, continuously reconciling the real world with what they declare.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New chart | `helm create NAME` |
| Check, render | `helm lint CHART`, `helm template REL CHART -f values.yaml` |
| Install or upgrade | `helm upgrade --install REL CHART -n NS -f values.yaml --rollback-on-failure --wait` |
| Inspect | `helm list -A`, `helm history REL`, `helm get values REL`, `helm get manifest REL` |
| Roll back | `helm rollback REL REVISION` |
| Kustomize render, apply, diff | `kubectl kustomize DIR`, `kubectl apply -k DIR`, `kubectl diff -k DIR` |
| CRDs | `kubectl get crd`, `kubectl api-resources --api-group=GROUP`, `kubectl explain backup.spec` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Resources, Probes & Autoscaling]]
- **Next:** [[Debugging Kubernetes Workloads]]
- **Related:** [[Terraform Modules & Environments]] (the same base-and-environments idea), [[Building & Releasing from CI]]
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]]
