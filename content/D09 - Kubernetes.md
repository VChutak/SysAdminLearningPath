---
title: "D09 - Kubernetes"
parent: "[[DevOps Roadmap]]"
order: 109
status: core-concept
track: devops
planned: true
requires:
  - "[[D05 - Containers in Depth]]"
  - "[[13 - Networking]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Deploy, operate and debug applications on Kubernetes: workloads, networking, storage, security and upgrades."
---

# D09 - Kubernetes

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D08 - Config Management at Scale]] | **Next:** [[D10 - GitOps and Deployment Strategies]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Kubernetes runs most containerised production workloads, including AI workloads. This spine covers using it, operating it and debugging it.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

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

## What this spine will cover

- Architecture: control plane, kubelet, etcd
- Pods, Deployments, Services
- Gateway API for traffic into the cluster (the successor to Ingress)
- ConfigMaps, Secrets, volumes and storage classes
- Requests and limits, probes, autoscaling (HPA, KEDA)
- Helm and Kustomize; operators and custom resources
- Managed Kubernetes (EKS, GKE, AKS) vs running your own
- GPU scheduling for AI workloads (device plugins, Dynamic Resource Allocation)
- Debugging: `kubectl describe`, events, logs, CrashLoopBackOff

## Using AI here

Where it helps:

- Explaining events, `describe` output and a CrashLoopBackOff
- Drafting manifests and Helm values from a description
- Cluster triage assistants (such as the open-source K8sGPT) that scan for common problems

Keep it safe:

- Validate generated manifests with `kubectl apply --dry-run=server` and a schema checker before applying
- Give AI tools a read-only kubeconfig; changes go through Git (see GitOps)
- Check API versions: models often suggest deprecated ones

## Certifications

- CKA (Certified Kubernetes Administrator)
- CKAD
- KCNA (associate)

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
