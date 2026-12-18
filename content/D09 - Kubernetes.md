---
title: "D09 - Kubernetes"
parent: "[[DevOps Roadmap]]"
order: 109
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[D05 - Containers in Depth]]"
  - "[[13 - Networking]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Deploy, operate and debug applications on Kubernetes: workloads, networking, storage, security and upgrades."
---

# D09 - Kubernetes

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D08 - Config Management at Scale]] | **Next:** [[D10 - GitOps and Deployment Strategies]]

> [!info] Core Spine Node (DevOps track)
> Kubernetes runs most containerised production workloads, including AI workloads. This spine covers using it, operating it and debugging it: what the cluster is made of, how traffic reaches a pod, how configuration, storage and security are attached, how pods are sized and scaled, how applications are packaged, and what to do when a pod will not start.

> [!abstract] Spine node
> Six notes, each tested on a three-node kind 0.33 cluster running Kubernetes 1.37 (containerd 2.3), with Envoy Gateway 1.10 for the Gateway API, Helm 4.3, Kustomize from `kubectl`, and metrics-server 0.8 for autoscaling. Deploy and roll back an app, expose it with a Service and an HTTPRoute, give it configuration, secrets, storage and a restricted security context, size and scale it, package it with Helm and Kustomize, and debug the failures you will meet most.

## Before you start

Builds on (learn these first):

- [[D05 - Containers in Depth]]
- [[13 - Networking]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Kubernetes Basics]]
- [[Containers]]
- [[cgroups]]
- [[VPN & Overlay Networking]]
- [[DNS & Name Resolution]]
- [[Firewall & Packet Filtering]]
- [[Mounts]]
- [[NFS, autofs & Samba]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Control plane and nodes, static pods, etcd, Deployments and ReplicaSets, rolling updates and rollbacks, Jobs, CronJobs, DaemonSets | [[Kubernetes Architecture & Workloads]] |
| Service types, EndpointSlices, cluster DNS, Gateway API (HTTPRoute, canary weights, header matches), NetworkPolicy | [[Services, DNS & Gateway API]] |
| ConfigMaps and Secrets, StorageClasses, PVCs, StatefulSets, security contexts, Pod Security Admission, RBAC | [[Config, Storage & Pod Security]] |
| Requests and limits, QoS, OOMKilled, scheduling failures, probes, HPA, placement, GPUs and Dynamic Resource Allocation | [[Resources, Probes & Autoscaling]] |
| Helm charts, releases and rollbacks, Kustomize bases and overlays, CRDs and operators | [[Helm, Kustomize & Operators]] |
| A fixed debugging order, pod statuses and their causes, CrashLoopBackOff, empty Services, `kubectl debug`, node debugging | [[Debugging Kubernetes Workloads]] |

Managed Kubernetes (EKS, GKE, AKS) is not a separate note: everything above works the same there. What changes is that the provider runs the control plane, and load balancers, storage classes and identity come from the cloud (see [[D11 - A Cloud Provider (AWS)]]).

## Using AI here

Where it helps:

- Explaining events, `describe` output and a CrashLoopBackOff
- Drafting manifests and Helm values from a description
- Cluster triage assistants (such as the open-source K8sGPT) that scan for common problems

Keep it safe:

- Validate generated manifests with `kubectl apply --dry-run=server` and a schema checker before applying
- Give AI tools a read-only kubeconfig; changes go through Git (see GitOps)
- Check API versions: models often suggest deprecated ones, and Ingress examples for ingress-nginx, which is retired

## Certifications

- CKA (Certified Kubernetes Administrator)
- CKAD (Certified Kubernetes Application Developer)
- KCNA (Kubernetes and Cloud Native Associate)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Kubernetes Architecture & Workloads]]: Name the control plane parts (API server, etcd, scheduler, controller manager) and what runs on every node (kubelet, container runtime, kube-proxy)
1. [[Services, DNS & Gateway API]]: Choose between ClusterIP, NodePort, LoadBalancer and headless Services
1. [[Config, Storage & Pod Security]]: Inject configuration with ConfigMaps and Secrets as environment variables or files, and roll pods when they change
1. [[Resources, Probes & Autoscaling]]: Set CPU and memory requests and limits, and predict the QoS class and what happens at each limit
1. [[Helm, Kustomize & Operators]]: Write a Helm chart with templates, helpers and values, and lint and render it
1. [[Debugging Kubernetes Workloads]]: Work through a fixed order: `get`, `describe` (events), `logs`, `exec` or `debug`, then the node

## Capstone task

> [!example] Scenario
> Your team is moving a small web API from a VM to Kubernetes. Write the manifests (plain YAML, a Kustomize overlay or a Helm chart) so that it runs safely in production, then prove you can operate it.

- [ ] The manifests render (Kustomize or Helm) and pass `kubectl apply --dry-run=server`
- [ ] A Deployment with at least 2 replicas (or an HPA), an image with a fixed tag, and rolling updates
- [ ] Every container has CPU and memory requests and a memory limit
- [ ] Every container has a readiness probe and a liveness probe
- [ ] Containers run as non-root with no privilege escalation, all capabilities dropped, the RuntimeDefault seccomp profile and a read-only root filesystem
- [ ] A Service selects the pods, and an HTTPRoute (or Ingress) sends traffic to that Service
- [ ] Configuration comes from a ConfigMap, and no secret values are in the manifests
- [ ] An HPA and a PodDisruptionBudget protect the service
- [ ] On a cluster you rolled out a new version, rolled back a broken one, and found the cause of a failing pod with `describe`, `logs` and events

Done when a colleague can apply your manifests to an empty cluster, reach the API through the gateway, and a broken image or a drained node does not take it down.

### Check it

Download [verify-d09.sh](/labs/verify-d09.sh) and read it before running it. It renders your manifests and checks them; if your kubeconfig points at a cluster it also runs a server-side dry run, which creates and changes nothing. It needs `kubectl` and `python3`, and `helm` for a chart. Run it on your manifests folder:

```bash
bash verify-d09.sh ~/shop-k8s            # plain YAML or a Kustomize folder
bash verify-d09.sh ~/charts/shop-api values-prod.yaml
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d09 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
