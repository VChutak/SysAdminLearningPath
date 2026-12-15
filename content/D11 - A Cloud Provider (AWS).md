---
title: "D11 - A Cloud Provider (AWS)"
parent: "[[DevOps Roadmap]]"
order: 111
status: core-concept
track: devops
planned: true
requires:
  - "[[22 - Cloud & Virtualization]]"
  - "[[D07 - Infrastructure as Code]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Build and run services on AWS with sound networking, identity, cost control, and the ideas that carry over to other clouds."
---

# D11 - A Cloud Provider (AWS)

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D10 - GitOps and Deployment Strategies]] | **Next:** [[D12 - Observability]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> One cloud learned well transfers to the others. AWS is the most common choice; the same ideas map to Azure and GCP.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[22 - Cloud & Virtualization]]
- [[D07 - Infrastructure as Code]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Cloud Basics]]
- [[Virtualization: KVM & libvirt]]
- [[cloud-init & Images]]
- [[Subnetting]]
- [[IP Routing]]
- [[Firewall & Packet Filtering]]
- [[Backups]]
- [[Snapshots & Restore Testing]]

## What this spine will cover

- IAM: roles over users, least privilege, IAM Identity Center, no long-lived access keys
- Multi-account setups: AWS Organizations and guardrails
- Networking: VPC, subnets, route tables, security groups
- Compute: EC2, autoscaling groups, load balancers, Graviton (arm64)
- Storage: S3, EBS, backups
- Managed services: RDS, EKS, Lambda
- Managed AI services (Amazon Bedrock) from an operator's point of view
- Cost: tagging, budgets, FinOps basics; the shared responsibility model

## Using AI here

Where it helps:

- Drafting IAM policies from a description of what a role needs
- Explaining a bill or a cost spike
- Translating between AWS, Azure and GCP names for the same service

Keep it safe:

- Check generated IAM policies for wildcards and test them with IAM Access Analyzer before use
- Give AI tools short-lived, read-only roles; never your admin credentials
- AI API calls cost money too: put them under budgets like any other service

## Certifications

- AWS Solutions Architect Associate
- AWS CloudOps Engineer Associate (formerly SysOps Administrator)
- AWS AI Practitioner, optional

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
