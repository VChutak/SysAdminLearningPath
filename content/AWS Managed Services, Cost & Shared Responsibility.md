---
title: "AWS Managed Services, Cost & Shared Responsibility"
parent: "[[D11 - A Cloud Provider (AWS)]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Amazon EKS"
  - "AWS Lambda"
  - "Amazon Bedrock"
  - "FinOps"
  - "AWS Budgets"
  - "Shared responsibility model"
tags: [devops, aws, eks, lambda, bedrock, finops]
category: DevOps Roadmap
verified: 2026-12-17
---

# AWS Managed Services, Cost & Shared Responsibility

**Parent:** [[D11 - A Cloud Provider (AWS)]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The further up you go from EC2, the less you operate and the more you pay AWS to operate for you: containers on EKS or ECS, functions on Lambda, AI models on Bedrock. Each step moves a line in the shared responsibility model. And everything costs money by the hour, the request or the gigabyte, so cost becomes an operational metric like latency. This note compares the managed compute options, looks at Bedrock from an operator's side, then tags resources, finds the ones nobody tagged, and sets a budget.

> [!abstract] What you will be able to do after this note
> - Choose between EC2, ECS, EKS, Fargate and Lambda for a workload
> - Explain what AWS and what you are responsible for in each service
> - Operate Amazon Bedrock: model access, IAM, quotas, logging and cost
> - Tag resources consistently and find untagged and orphaned ones
> - Set budgets and alerts, read the main cost drivers, and apply FinOps basics

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **AWS Solutions Architect Associate** | Design cost-optimized architectures; choose compute services; shared responsibility |
> | **AWS CloudOps Engineer Associate** | Cost and performance optimization; monitoring and governance with tags and budgets |
> | **AWS AI Practitioner** | Amazon Bedrock, security and governance of AI services |

---

## 0. Set Up a Practice Area

moto, the AWS CLI and the Terraform project from the earlier notes, with `cost.tf`.

> [!warning] Not run in the lab
> EKS clusters, Lambda invocations and Bedrock calls need a real account (Lambda invocation in moto also needs Docker inside the emulator, and moto has no Bedrock runtime). The tagging and budget commands below ran against moto.

---

## 1. Managed Compute

> [!model] Mental model: the more AWS manages, the less you patch
> The responsibility line moves with the service. On EC2 you own the operating system and everything above it; on Fargate AWS runs the hosts and you own the container; on Lambda you own just your code and its permissions. In every service you still own your data, who has access to it, and how it is configured: that part never moves to AWS.

```layers
title: Who looks after what
your data, access and configuration | always yours
your code | yours in every service
container and runtime | EC2, Fargate: yours ;; Lambda runtime | AWS
operating system | EC2: yours ;; Fargate and Lambda hosts | AWS
hardware, hypervisor, facilities | always AWS
```

| Service | You run | AWS runs | Choose it when |
| :--- | :--- | :--- | :--- |
| **EC2** | OS, runtime, app | Hardware, hypervisor | You need full control or the software is not containerised |
| **ECS** on EC2 | Container hosts, images | Scheduler | Simple container services, AWS-native |
| **ECS / EKS on Fargate** | Images, task or pod definitions | Hosts too: no nodes to patch | You want containers without managing machines |
| **EKS** | Nodes (or Auto Mode / Fargate), add-ons, workloads | Kubernetes control plane | You need Kubernetes: portability, its ecosystem, GitOps ([[D10 - GitOps and Deployment Strategies]]) |
| **Lambda** | Function code, its configuration | Everything else; scales to zero | Event handlers, scheduled jobs, small APIs with spiky traffic |
| **App Runner / Elastic Beanstalk** | Code or image | The whole stack | Small apps, teams with no platform people |

**EKS** is the managed version of everything in [[D09 - Kubernetes]]. What changes: the control plane is AWS's (with an hourly fee per cluster), nodes are managed node groups, Karpenter or EKS Auto Mode, pods get AWS permissions through EKS Pod Identity, the AWS Load Balancer Controller turns Services and Gateways into load balancers, and the EBS CSI driver provides volumes. You still upgrade the Kubernetes version regularly; each version gets about 14 months of standard support, then costs extra.

**Lambda** runs a function per event (an HTTP request through API Gateway or a function URL, an S3 upload, a queue message, a schedule). You pay per request and per GB-second. Limits to plan for: 15 minutes maximum run time, cold starts after idle periods, and concurrency limits per account. Give each function its own execution role with only what it needs.

**Practice:**

- [ ] For three workloads you know, choose EC2, ECS/EKS on Fargate or Lambda and justify it

---

## 2. The Shared Responsibility Model

AWS is responsible for the security **of** the cloud: data centres, hardware, the hypervisor, the global network, and the managed parts of each service. You are responsible for security **in** the cloud: your data, identities, network rules, encryption settings, and whatever software you run.

| | EC2 | RDS | Lambda | S3 |
| :--- | :--- | :--- | :--- | :--- |
| Physical, hypervisor | AWS | AWS | AWS | AWS |
| OS patching | **You** | AWS | AWS | AWS |
| Database or runtime patching | **You** | AWS (you schedule) | AWS | n/a |
| Network rules (security groups) | **You** | **You** | **You** (if in a VPC) | n/a |
| IAM, who can access | **You** | **You** | **You** | **You** |
| Data encryption settings, backups | **You** | **You** | **You** | **You** |
| Your application code | **You** | **You** | **You** | n/a |

The line moves up as services get more managed, but the bottom rows never move: identity, data and configuration are always yours. Almost every breach report about a cloud is about those rows (a public bucket, a leaked key, an open security group), not about AWS's side.

**Practice:**

- [ ] Fill in the shared responsibility table for one service you use

---

## 3. Amazon Bedrock from an Operator's Side

Bedrock offers foundation models from several providers (Anthropic's Claude, Amazon Nova, Meta Llama, Mistral and others) through one AWS API, inside your account's IAM, networking and billing. What the operator owns:

- **Model access**: models are enabled per account and region, and some need an agreement first. Cross-region inference profiles spread load over several regions; check that this fits your data-residency rules.
- **IAM**: `bedrock:InvokeModel` (and `InvokeModelWithResponseStream`) scoped to specific model ARNs, in the role of the application, never broad `bedrock:*`.
- **Network**: an interface VPC endpoint keeps calls off the internet.
- **Quotas**: tokens per minute and requests per minute per model and region. Throttling (`ThrottlingException`) is the most common production error; request increases early, add retries with backoff, or buy provisioned throughput for steady high volume.
- **Logging**: model invocation logging to S3 or CloudWatch (off by default) records prompts and responses. Useful for debugging and audits; it also stores whatever users typed, so treat the log bucket as sensitive data.
- **Guardrails**: Bedrock Guardrails filter harmful content and sensitive data in prompts and responses.
- **Cost**: billed per input and output token, with large differences between models. Set a budget for it, tag the calling applications, and watch tokens per request: a prompt that grew by a large document multiplies the bill.

AWS does not use your Bedrock prompts to train the models. The same operator questions apply to any AI API: who may call it, what is logged, what it costs, and what happens when it is throttled.

**Practice:**

- [ ] Write the IAM policy an application needs to call one Bedrock model

---

## 4. Tags

Tags are key-value labels on resources. Without them nobody can say which team or project a cost belongs to, or who to ask before deleting something. The lab sets them once for every resource Terraform creates:

```hcl
provider "aws" {
  region = var.region
  default_tags {
    tags = {
      project     = "shop"
      environment = var.environment
      owner       = "platform-team"
      managed-by  = "terraform"
    }
  }
}
```

```text
$ aws resourcegroupstaggingapi get-resources --tag-filters Key=project,Values=shop --query "length(ResourceTagMappingList)"
15
```

Then the volumes without a `project` tag:

```text
$ aws ec2 describe-volumes --query 'Volumes[?!not_null(Tags[?Key==`project`])].[VolumeId,Size,State]' --output text
vol-7a38a8e3bd3c4356d	8	in-use
vol-142b3ab3ed6d7a2ec	8	in-use
vol-b279ff357f813b053	50	available
```

Two findings:

- **The two 8 GiB `in-use` volumes** are the root disks of the instances the Auto Scaling group launched. `default_tags` tags what Terraform creates; the instances and their volumes are created by the Auto Scaling service, so they carry only what the launch template's `tag_specifications` give them. Add a `tag_specifications` block for `volume` as well as `instance`, or set `propagate_at_launch` tags on the group.
- **The 50 GiB `available` volume** is attached to nothing: an orphan left from a test. It costs money every month and nobody knows whether its data matters. Snapshot it, ask around, then delete it. On a real account, AWS Compute Optimizer and Trusted Advisor list such idle resources.

Activate the tag keys as **cost allocation tags** in the billing console so the bill can be grouped by them. Enforce tags with **tag policies** in Organizations, SCPs that deny creating resources without them, or checks in CI (the capstone script checks every taggable Terraform resource).

**Practice:**

- [ ] Set `default_tags` and find every resource without a `project` tag
- [ ] Find unattached volumes and decide what to do with each

---

## 5. Budgets and Cost Drivers

A budget alerts before the bill surprises you. Forecasted alerts warn while there is still time to act:

```hcl
resource "aws_budgets_budget" "monthly" {
  name         = "shop-${var.environment}-monthly"
  budget_type  = "COST"
  limit_amount = "300"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_filter {
    name   = "TagKeyValue"
    values = ["user:project$shop"]
  }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = ["platform-team@example.com"]
  }
}
```

```text
$ aws budgets describe-budgets --account-id 123456789012 --query "Budgets[].[BudgetName,BudgetLimit.Amount,BudgetLimit.Unit,TimeUnit]" --output text
shop-staging-monthly	300	USD	MONTHLY
```

> [!note] Lab detail
> moto created the budget, but Terraform then waited for it forever ("Still creating... [09m41s elapsed]"), and later plans hung while refreshing it; the budget was removed from the state to continue. This was an emulator problem. The Terraform code is what you would use on AWS, where budgets need the account ID (the provider looks it up unless told to skip that).

The first thing to do in any new account is a budget with an alert, before anything else exists. **Cost Anomaly Detection** adds alerts for unusual spending patterns without a fixed limit.

The usual cost drivers, and what to do:

| Driver | Typical surprise | Lever |
| :--- | :--- | :--- |
| Compute (EC2, Fargate, EKS nodes) | Oversized instances running all night | Right-size, autoscale, Graviton, Savings Plans for the base, Spot for interruptible work, stop non-production at night |
| NAT gateway | Per-GB processing of image pulls and S3 traffic | VPC endpoints for S3, ECR and others |
| Data transfer | Traffic out to the internet and between AZs | Caching (CloudFront), keep chatty services in one AZ where sensible |
| Storage | Old snapshots, unattached volumes, unversioned-to-forever buckets | Lifecycle rules, Data Lifecycle Manager, delete orphans |
| Public IPv4 addresses | Charged per address per hour | Fewer public IPs, IPv6, load balancers instead of public instances |
| Managed services left running | A test RDS or EKS cluster forgotten for months | Tags with an owner and expiry, budgets per team, cleanup jobs |
| AI APIs | Token use growing with prompt size and traffic | Budgets, smaller models where they suffice, caching |

**Practice:**

- [ ] Create a budget with a forecasted alert at 80%

---

## 6. FinOps Basics

FinOps is the practice of making cost a shared responsibility of engineering, finance and product, the same way DevOps made operations a shared responsibility. Its cycle:

1. **Inform**: everyone can see what their services cost (tags, cost allocation, dashboards per team).
2. **Optimize**: right-size, commit (Savings Plans), remove waste.
3. **Operate**: budgets, alerts, cost reviews in the normal sprint rhythm, cost as a design criterion ("what does this cost per 1000 users?").

Useful habits: review the bill monthly by service and tag; estimate before building (the AWS Pricing Calculator, or `infracost` on Terraform plans in CI); and make the cheapest safe option the default in templates (the golden path from [[Feature Flags & Platform Engineering]]).

---

## 7. The Same Ideas in Azure and GCP

| Concept | AWS | Azure | GCP |
| :--- | :--- | :--- | :--- |
| Isolation unit | Account | Subscription (in resource groups) | Project |
| Hierarchy and guardrails | Organizations, SCPs | Management groups, Azure Policy | Folders, Organization Policy |
| Identity for workloads | IAM roles | Managed identities | Service accounts |
| Private network | VPC | Virtual Network (VNet) | VPC (global) |
| VMs, scaling | EC2, Auto Scaling groups | Virtual Machines, Scale Sets | Compute Engine, managed instance groups |
| Objects | S3 | Blob Storage | Cloud Storage |
| Managed PostgreSQL | RDS, Aurora | Azure Database for PostgreSQL | Cloud SQL, AlloyDB |
| Managed Kubernetes | EKS | AKS | GKE |
| Functions | Lambda | Azure Functions | Cloud Run functions |
| Foundation models | Bedrock | Azure AI Foundry | Vertex AI |

Learn one cloud well; the concepts in this spine carry over, and the differences are mostly names and defaults.

---

## 8. What You Will Stumble Upon at Work

- **A bill that doubled** because of NAT traffic or a forgotten test environment. Cost Explorer grouped by service and then by tag finds it.
- **Resources with no tags** created by hand in the console. Find them with the tagging API, give them owners or delete them.
- **EKS clusters on an old Kubernetes version** paying extended-support fees.
- **Lambda functions that time out** at 15 minutes because they grew into batch jobs. Move them to a container task.
- **Bedrock throttling** in production because the quota was never raised.
- **"AWS is responsible for security"**: the shared responsibility table, again.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Three volumes have no project tag. What is each, and what do you do?
> ```text
> vol-7a38a8e3bd3c4356d	8	in-use
> vol-142b3ab3ed6d7a2ec	8	in-use
> vol-b279ff357f813b053	50	available
> ```
> The two 8 GiB volumes in use are root disks of instances the Auto Scaling group launched; `default_tags` does not reach them, so add volume tags to the launch template. The 50 GiB volume is attached to nothing: an orphan that costs money monthly. Snapshot it if unsure, find its owner, then delete it.

> [!output] Terraform has been "creating" this for ten minutes. What now?
> ```text
> aws_budgets_budget.monthly: Still creating... [09m31s elapsed]
> aws_budgets_budget.monthly: Still creating... [09m41s elapsed]
> ```
> Something is not reaching the state Terraform waits for. Check with the CLI whether the resource exists (here it did); then stop Terraform cleanly (Ctrl-C once), and either import the resource or remove it from state and fix the cause. In the lab the cause was the emulator, not the code.

---

## Self-Check Questions

> [!question]- 1. In the shared responsibility model, who patches the operating system of an RDS database, and who configures its security group?
> AWS patches the OS and database engine (you choose the maintenance window). You configure the security group, IAM access, encryption settings and backups.

> [!question]- 2. Why do instances launched by an Auto Scaling group miss Terraform's `default_tags`?
> Terraform creates the group and the launch template, not the instances; the Auto Scaling service creates those. They get tags only from the launch template's `tag_specifications` or the group's propagated tags.

> [!question]- 3. Name three ways to lower NAT gateway costs.
> Gateway endpoints for S3 and DynamoDB, interface endpoints for heavily used services such as ECR, and pulling images through a pull-through cache or keeping traffic inside the VPC.

> [!question]- 4. What should an operator set up before an application starts calling Bedrock?
> Model access, a role with `bedrock:InvokeModel` on specific models only, quotas sized for the traffic, a budget and cost tags, invocation logging if required (with the log bucket protected), and retries with backoff for throttling.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Resources with a tag | `aws resourcegroupstaggingapi get-resources --tag-filters Key=project,Values=shop` |
| Untagged volumes | `aws ec2 describe-volumes --query 'Volumes[?!not_null(Tags[?Key==\`project\`])]'` |
| Unattached volumes | `aws ec2 describe-volumes --filters Name=status,Values=available` |
| Budgets | `aws budgets describe-budgets --account-id ACCOUNT` |
| Cost by service | `aws ce get-cost-and-usage --time-period Start=2026-11-01,End=2026-12-01 --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE` |
| EKS kubeconfig | `aws eks update-kubeconfig --name CLUSTER` |
| Bedrock models | `aws bedrock list-foundation-models --query 'modelSummaries[].modelId'` |

---

## Connections

- **Parent:** [[D11 - A Cloud Provider (AWS)]]
- **Before this:** [[AWS Storage & Databases]]
- **Related:** [[D09 - Kubernetes]], [[Cloud Basics]], [[Feature Flags & Platform Engineering]], [[EC2, Auto Scaling & Load Balancers]]
- **Where this leads:** [[D12 - Observability]]
