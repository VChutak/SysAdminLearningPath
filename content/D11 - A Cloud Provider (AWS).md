---
title: "D11 - A Cloud Provider (AWS)"
parent: "[[DevOps Roadmap]]"
order: 111
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[22 - Cloud & Virtualization]]"
  - "[[D07 - Infrastructure as Code]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-17
outcome: "Build and run services on AWS with sound networking, identity, cost control, and the ideas that carry over to other clouds."
---

# D11 - A Cloud Provider (AWS)

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D10 - GitOps and Deployment Strategies]] | **Next:** [[D12 - Observability]]

> [!info] Core Spine Node (DevOps track)
> One cloud learned well transfers to the others. AWS is the most common choice; the same ideas map to Azure and GCP.

> [!abstract] Spine node
> Five notes, each tested with AWS CLI v2 (2.44) and Terraform 1.17 with the AWS provider 6.75 against moto 5.2, an open-source emulator of the AWS APIs. No real AWS account was used: commands, Terraform code and API responses are real, but nothing ran on real machines and nothing was billed, and each note says where the emulator behaved differently from AWS. Give workloads roles instead of keys, build a two-tier VPC, run instances in an Auto Scaling group behind a load balancer, keep data private, versioned and backed up, and keep cost visible with tags and budgets.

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

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Root, users, roles, policies and their evaluation, STS, Identity Center, OIDC for CI, Organizations and SCPs | [[AWS Accounts, IAM & Organizations]] |
| Address planning, public and private subnets, route tables, NAT and endpoints, security groups, NACLs, connecting networks | [[VPC Networking on AWS]] |
| Instance types and Graviton, purchase options, launch templates, IMDSv2, Auto Scaling groups, load balancers, Session Manager | [[EC2, Auto Scaling & Load Balancers]] |
| S3 security, versioning and lifecycle, EBS snapshots, RDS, AWS Backup | [[AWS Storage & Databases]] |
| EKS, ECS, Fargate, Lambda, Bedrock for operators, the shared responsibility model, tags, budgets, FinOps, other clouds | [[AWS Managed Services, Cost & Shared Responsibility]] |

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

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[AWS Accounts, IAM & Organizations]]: Explain the account, the root user, IAM users, roles and policies, and why roles with short-lived credentials beat access keys
1. [[VPC Networking on AWS]]: Plan a VPC address range and subnets across availability zones
1. [[EC2, Auto Scaling & Load Balancers]]: Choose an instance family, size, architecture and purchase option
1. [[AWS Storage & Databases]]: Choose between S3, EBS, EFS and instance storage
1. [[AWS Managed Services, Cost & Shared Responsibility]]: Choose between EC2, ECS, EKS, Fargate and Lambda for a workload

## Capstone task

> [!example] Scenario
> The shop API moves from a rented server to AWS. Write the Terraform for a staging environment that a security reviewer and the finance team would both sign off: private by default, highly available, no long-lived credentials, data protected, and every euro attributable.

- [ ] A VPC with public and private subnets in two availability zones, an internet gateway for the public ones and a NAT gateway for the private ones
- [ ] Only HTTP and HTTPS are open to the internet; app and database accept traffic only from the security group in front of them
- [ ] An Auto Scaling group of at least two instances in the private subnets, behind a load balancer with ELB health checks, IMDSv2 required
- [ ] No IAM access keys or admin wildcards in the code; instances get credentials from an instance profile
- [ ] S3 buckets block all public access, are versioned and encrypted
- [ ] The database is encrypted, not public, keeps backups for at least 7 days, has deletion protection, and its password is not in Terraform
- [ ] Every taggable resource has `project`, `environment` and `owner` tags
- [ ] A budget with an alert exists
- [ ] You worked through a role with short-lived credentials, restored a deleted object from a version, and estimated the monthly cost

Done when `terraform plan` shows the whole environment, a reviewer finds nothing open to the internet but the load balancer, and you can say what it costs per month and who owns each part.

### Check it

Download [verify-d11.sh](/labs/verify-d11.sh) and read it before running it. It reads the JSON that Terraform prints for a plan or for the current state; it never calls AWS. It needs Python 3. In your Terraform folder:

```bash
terraform plan -out tfplan && terraform show -json tfplan > plan.json
bash verify-d11.sh plan.json
```

The plan JSON can contain secrets in plain text (a database password set in Terraform, for example), so do not commit or share it.

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d11 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
