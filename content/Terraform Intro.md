---
title: "Terraform Intro"
parent: "[[19 - Automation & Config Management]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Terraform"
tags: [devops, linux, cloud, terraform, iac, infrastructure-as-code, automation]
category: Linux Roadmap
verified: 2026-12-14
---

# Infrastructure as Code: Terraform Intro

**Parent:** [[22 - Cloud & Virtualization]]

> [!info] Sub-Node
> [[cloud-init & Images]] covered configuring a VM once it exists. This note is one layer below that: **how the VM, its network, its storage, and every other piece of infrastructure around it gets created in the first place** — declaratively, version-controlled, and reproducibly, rather than by clicking through a cloud console or running one-off CLI commands by hand. Terraform is the industry-standard tool for this, and it shares the exact same declarative, desired-state philosophy already seen in [[Kubernetes Basics]] — just applied to infrastructure itself rather than to containers running on top of it.

---

## 1. The Problem: Clicking Through a Console Doesn't Scale or Survive

> [!model] Mental model: you describe the result; providers turn it into API calls
> You write what infrastructure should exist; Terraform compares that with its **state** (what it created before) and the real world, and plans the difference. It does not know any cloud itself: **providers** (AWS, libvirt, DNS, GitHub …) translate resources into the right API calls. That split is why the same workflow (`init`, `plan`, `apply`) works for almost anything that has an API.

```layers
title: How Terraform reaches real infrastructure
.tf files | what should exist
Terraform core | reads config and state, plans the difference
providers | aws, libvirt, dns: translate to API calls
real APIs | the cloud, the hypervisor, the DNS service
```

Creating a single VM, a firewall rule, and a storage bucket by hand through a cloud provider's web console works fine once. It breaks down immediately at any real scale or over any real amount of time:

- **No record of what was actually done.** Six months later, nobody remembers which exact settings were clicked, in what order, or why.
- **Not reproducible.** Recreating the same environment for a second region, or a disaster-recovery site, means manually re-clicking through everything again, with inevitable small inconsistencies creeping in.
- **No review process.** A manual console change can't be code-reviewed by a teammate before it's applied, the way an actual code change can.
- **Drift is invisible.** If someone manually changes a setting directly in the console later, there's no record that it happened, and no easy way to notice the live environment no longer matches whatever was originally intended.

**Infrastructure as Code (IaC)** solves all of this by describing infrastructure in version-controlled text files, applied through a tool that handles the actual creation/modification/deletion automatically — **Terraform** (by HashiCorp) is the most widely-used, cloud-agnostic tool for this specific job.

**Practice:**

- [ ] Manually change that resource's setting directly in the console/CLI (not through Terraform), then run `plan` again and observe it detect the drift

---

## 2. Declarative, Not Imperative — The Same Core Idea as Kubernetes

```hcl
# main.tf
resource "aws_instance" "web" {
  ami           = "ami-0abcd1234efgh5678"
  instance_type = "t3.micro"
  tags = {
    Name = "web01"
  }
}
```
This file doesn't say "run these specific API calls in this specific order." It says **"this is what should exist."** Terraform compares that desired state against the real, current state of actual cloud infrastructure, and figures out on its own exactly which API calls are needed to make reality match the file — create something new, leave something already-correct alone, or modify/destroy something that no longer matches. This is precisely the same reconciliation mental model [[Kubernetes Basics]] already introduced for Pods and Deployments — Terraform simply applies it one layer further down, to the cloud infrastructure Kubernetes itself (or any VM, or any application) ultimately runs on.

---

## 3. The Core Workflow: `init`, `plan`, `apply`

```bash
terraform init      # downloads the required provider plugins (AWS, Azure, GCP, libvirt, etc.)
terraform plan       # shows exactly what WOULD change, without changing anything yet
terraform apply      # actually performs those changes, after an explicit confirmation
terraform destroy    # tears down everything this configuration created
```

> [!tip] `terraform plan` is the single most important habit in this entire tool
> `plan` is a dry-run — it computes and displays the exact diff between desired and current state (what will be created, changed, or destroyed) without touching anything. Reviewing this output carefully *before* every `apply` is the standard, expected professional practice — it's the single biggest safeguard against an unintended destructive change (accidentally destroying a production database because a config edit was broader than intended, for instance) and is directly analogous in spirit to reviewing a `git diff` before committing: looking at exactly what's about to change before committing to it.

**Practice:**

- [ ] Write a minimal Terraform configuration for a single resource on a free-tier cloud account (or using the `libvirt` provider locally against KVM) and run `init`, `plan`, and `apply`
- [ ] Destroy everything cleanly with `terraform destroy` and confirm the resource is actually gone

---

## 4. Providers — How Terraform Talks to Anything

Terraform's core engine knows nothing about AWS, Azure, KVM, or any other specific platform — all of that platform-specific knowledge lives in **providers**, separate plugins that `terraform init` downloads based on what the configuration requests:

```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"   # AWS provider major version 6 (2025); pin a major version, let minors update
    }
  }
}

provider "aws" {
  region = "eu-central-1"
}
```
This plugin architecture is exactly why the same `plan`/`apply` workflow, and largely the same configuration language, works identically whether managing AWS, Azure, GCP, a local KVM/libvirt host (there's a `libvirt` provider specifically for this, letting Terraform manage local VMs the same declarative way it manages cloud resources), or even non-cloud things entirely (DNS records, GitHub repository settings, Kubernetes objects) — anything with a Terraform provider can be managed through this same single workflow.

---

## 5. Variables and Outputs — Making Configuration Reusable

```hcl
# variables.tf
variable "instance_count" {
  description = "Number of web servers to create"
  type        = number
  default     = 2
}

# main.tf
resource "aws_instance" "web" {
  count         = var.instance_count
  ami           = "ami-0abcd1234efgh5678"
  instance_type = "t3.micro"
}

# outputs.tf
output "instance_ips" {
  value = aws_instance.web[*].public_ip
}
```
`variable` blocks let the same configuration be reused across different environments (dev vs. staging vs. production) by supplying different values rather than duplicating the entire file; `output` blocks expose useful values (an IP address, a generated ID) after `apply` completes, both for human reference and so other Terraform configurations (or automation scripts) can consume them programmatically.

**Practice:**

- [ ] Add a `variable` block and parameterize at least one value, then run `apply` with a different value supplied via `-var`

---

## 6. State — Terraform's Memory of What It Created

Terraform keeps track of everything it has created in a **state file** (`terraform.tfstate`, JSON format) — this is how it knows, on the next `plan`, what already exists versus what still needs to be created, without re-querying and re-discovering everything from scratch every single time.

> [!warning] State is sensitive and must never be edited by hand or lost
> The state file can contain sensitive values (passwords, keys) in plain text, and losing it effectively makes Terraform "forget" everything it previously created — on the next `apply`, it may attempt to recreate resources that already exist, causing duplicates or conflicts. In any real team environment, state is never kept as a single local file on one person's laptop — it's stored in **remote state** (an S3 bucket, Azure Blob Storage, Terraform Cloud, or similar), which also solves the obvious next problem: if two people on a team both ran Terraform from their own local state file at the same time, they'd each have an incomplete, conflicting picture of reality. Remote state with **locking** (preventing two `apply` operations from running concurrently against the same state) is the standard, expected real-world setup, not a local `.tfstate` file committed to git.

A current S3 backend (Terraform 1.10+ and OpenTofu 1.10+ can lock state in S3 itself, replacing the separate DynamoDB lock table that older setups and tutorials use):
```hcl
terraform {
  backend "s3" {
    bucket       = "acme-tfstate"          # versioning enabled, public access blocked
    key          = "web/terraform.tfstate"
    region       = "eu-central-1"
    encrypt      = true
    use_lockfile = true                    # native S3 locking
  }
}
```

---

> [!lab] Lab `tf-local`: Terraform: init, plan, apply, and a variable
> In `/root/tf`, write a configuration with a variable `env` (default `staging`) and a `local_file` resource that writes `env=<env>` to `/srv/tf/app-<env>.conf`, plus an output `config_path`. Run `init`, `plan` and `apply`, then apply again with `-var env=prod` and watch Terraform replace the file. Afterwards, change the file by hand and see `plan` notice.
>
> ```bash
> lab setup tf-local
> lab shell
> lab check tf-local
> ```
>
> - [ ] Lab `tf-local` passed

## 7. What Terraform Does and Doesn't Do — The Boundary with cloud-init/Ansible

This is a genuinely common point of confusion for someone new to the space, worth stating plainly:

| Tool | Layer | Question it answers |
| :--- | :--- | :--- |
| **Terraform** | Infrastructure | "Does this VM/network/firewall rule/storage bucket exist at all?" |
| **[[cloud-init & Images]]** | First boot | "What should happen the very first time this specific VM boots?" |
| **[[19 - Automation & Config Management]]** (Ansible/Puppet) | Ongoing configuration | "What should this already-running server's configuration look like, continuously, over its whole life?" |

A very common, standard real pipeline chains all three together: Terraform creates the VM and attaches a cloud-init `user-data` configuration to it at creation time (Section 2 of [[cloud-init & Images]]), that cloud-init payload handles first-boot provisioning (creating a user, installing an SSH key, registering with a configuration management system), and Ansible then takes over all further, ongoing configuration from that point forward. Each tool deliberately does one job well rather than one tool trying to do everything.

---

## 8. What You Will Actually Encounter at Work

- **"`terraform plan` wants to destroy and recreate something I didn't expect."** An extremely common real occurrence — certain resource attribute changes force a full replace rather than an in-place update (changing an AWS instance's AMI, for example) — reading the plan output's `-/+` markers carefully (destroy-then-create) versus a plain `~` (in-place update) before ever running `apply` is the specific habit that catches this before it causes unplanned downtime.
- **Configuration drift**: someone manually changes a resource directly in the cloud console after Terraform created it — the next `plan` will show Terraform wanting to "fix" it back to the declared state, which can be surprising if the manual change was actually intentional and nobody updated the Terraform config to match. The expected discipline in a Terraform-managed environment is: all changes go through Terraform, full stop — manual console changes are the exception to actively avoid, not a normal parallel workflow.
- **State file conflicts/corruption on a team.** Usually traced directly back to not using remote state with locking (Section 6) — a strong, recurring signal that this setup step isn't optional "advanced" configuration but a baseline requirement the moment more than one person touches the same infrastructure.
- **Being handed an existing Terraform codebase for infrastructure that already exists**, and needing to understand it before changing anything — `terraform plan` on an unfamiliar but already-applied configuration should show *no* changes if everything is in sync; if it unexpectedly shows changes immediately, that's the first sign of undocumented drift (previous point) worth investigating before touching anything further.
- **Secrets in `.tf` files committed to git.** A startlingly common real mistake — API keys or passwords hardcoded directly into configuration files rather than injected via variables from a secrets manager — something to actively watch for both when writing new Terraform code and when reviewing an inherited codebase.

**Practice:**

- [ ] Run `plan` again immediately after a successful `apply` with no changes, and confirm it reports zero differences

---

## 9. Advanced / Troubleshooting

- **Modules**: reusable, packaged Terraform configurations (a "standard web server setup" module, for instance) that can be called repeatedly with different variable inputs — the Terraform equivalent of not repeating yourself, directly analogous to Ansible roles in [[19 - Automation & Config Management]].
- **Workspaces**: a mechanism for managing multiple distinct instances of the same configuration (dev/staging/production) using one codebase but separate state per workspace — one of several competing patterns for environment separation, alongside simply using entirely separate directories/configurations per environment.
- **`terraform import`**: brings infrastructure that was created manually (outside Terraform entirely) under Terraform's management retroactively, without destroying and recreating it — directly useful for the "inherited an environment with no IaC at all" real-world scenario.
- **Policy as code (Sentinel, OPA)**: larger organizations commonly layer automated policy enforcement on top of Terraform (blocking an `apply` that would create a publicly-exposed storage bucket, for instance) — extending the same "catch problems before they happen" philosophy `plan` already provides, but enforced automatically rather than relying on a human reviewer noticing.
- **Terraform vs. Pulumi/CloudFormation/Bicep**: Terraform's cloud-agnostic, HCL-based approach is the most widely adopted across the industry generally, but cloud-specific alternatives exist (AWS CloudFormation, Azure Bicep) along with Pulumi (same declarative IaC idea, but configuration written in a general-purpose programming language instead of HCL) — worth recognizing these names exist as alternatives serving the same fundamental purpose.
- **Terraform or OpenTofu?** In 2023 HashiCorp moved Terraform to the Business Source License. The community fork **OpenTofu** (Linux Foundation, open source, command `tofu`) stays compatible with Terraform's language and providers for the features they share, and both are in wide use. Everything in this note applies to both; `tofu init/plan/apply` are drop-in commands. HashiCorp's hosted service is now called **HCP Terraform** (formerly Terraform Cloud).
- **Config-driven import (1.5+)**: instead of `terraform import` one resource at a time, declare an `import` block and let Terraform write the code:
  ```hcl
  import {
    to = aws_instance.web
    id = "i-0123456789abcdef0"
  }
  ```
  `terraform plan -generate-config-out=generated.tf` then drafts the matching resource block for you to review.
- **`moved` blocks** rename or restructure resources without destroying them, and **`terraform test`** runs `.tftest.hcl` tests against modules: both are standard in current codebases.
- **Policy and security scanning in CI**: Checkov, Trivy (config scanning) or OPA/Conftest check the code and the plan for public buckets, open security groups and missing encryption before anyone approves an apply.
- **`terraform fmt` and `terraform validate`**: routine hygiene commands — `fmt` auto-formats configuration to the canonical style, `validate` checks syntax and internal consistency without needing any actual provider credentials — both commonly wired into CI pipelines to catch basic mistakes before a human ever runs `plan`.

**Practice:**

- [ ] Repeat the first exercise with OpenTofu (`tofu init/plan/apply`) and note what, if anything, differs
- [ ] Create a resource by hand, then bring it under management with an `import` block and `plan -generate-config-out`

---

## Self-Check Questions

> [!question]- 1. What does Infrastructure as Code fix that clicking through a console doesn't?
> Console changes leave no record, can't be reviewed, and can't be repeated exactly. IaC keeps the infrastructure in version-controlled files: changes go through review, every environment is built the same way, and the history shows who changed what.

> [!question]- 2. What do `init`, `plan`, `apply` and `destroy` each do?
> `init` downloads the providers and sets up the backend. `plan` shows what would change without changing anything. `apply` makes the changes after confirmation. `destroy` removes everything the configuration manages.

> [!question]- 3. Why is reading `terraform plan` the most important habit?
> It is the last point where you can see that a change will destroy or replace something (`-/+` or `destroy`) before it happens. Read every line, especially replacements of databases and disks.

> [!question]- 4. What is a provider?
> A plugin that translates Terraform resources into API calls for one platform: `aws`, `azurerm`, `libvirt`, `dns`, `local` and so on. `init` downloads the versions the configuration allows.

> [!question]- 5. What are variables and outputs used for?
> Variables make one configuration reusable (instance count, environment name, region) without editing the code. Outputs print values after `apply` (IPs, names) and pass them to other configurations or scripts.

> [!question]- 6. What is the state file, and why must it never be lost or hand-edited?
> `terraform.tfstate` maps each resource in the code to the real object it created. Lose it and Terraform no longer knows what it manages, so the next apply may try to create duplicates. It can also hold secrets in plain text.

> [!question]- 7. Why keep state in a remote backend such as S3, not on a laptop?
> So the whole team uses one state, it is versioned and encrypted, and it is locked while someone runs `apply`. Terraform and OpenTofu 1.10+ can lock in S3 itself with `use_lockfile = true`.

> [!question]- 8. Where does Terraform's job end, and what do cloud-init and Ansible do?
> Terraform decides which infrastructure exists (VMs, networks, firewall rules, buckets). cloud-init handles a VM's first boot. Ansible (or another config tool) keeps a running server's configuration correct over its life.

> [!question]- 9. Someone changed a security group in the console. What will the next `terraform plan` show?
> Drift: a change that puts the resource back to what the code says. Either accept the revert or bring the code in line with the change; don't leave the two disagreeing.

> [!question]- 10. Why commit `.terraform.lock.hcl` but not `terraform.tfstate` or `.terraform/`?
> The lock file pins provider versions so everyone gets the same ones. State belongs in the remote backend (it may hold secrets), and `.terraform/` is a download cache.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Set up providers and backend | `terraform init` |
| Tidy and check the code | `terraform fmt` · `terraform validate` |
| Preview | `terraform plan` · `terraform plan -out=tfplan` |
| Apply exactly what you reviewed | `terraform apply tfplan` |
| Set a variable | `-var 'env=prod'` · `terraform.tfvars` · `TF_VAR_env=prod` |
| Show outputs | `terraform output` · `terraform output -raw NAME` |
| What it manages | `terraform state list` · `terraform state show ADDRESS` |
| Remove everything | `terraform destroy` |
| Commit | `*.tf`, `.terraform.lock.hcl` · ignore `.terraform/`, `*.tfstate*` |

---

## Connections
- **Parent Node:** [[22 - Cloud & Virtualization]]
- **Related Notes:** [[cloud-init & Images]], [[19 - Automation & Config Management]], [[Kubernetes Basics]], [[CIS Baselines & OpenSCAP]]
