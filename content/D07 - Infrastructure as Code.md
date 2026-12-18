---
title: "D07 - Infrastructure as Code"
parent: "[[DevOps Roadmap]]"
order: 107
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[22 - Cloud & Virtualization]]"
  - "[[D06 - CI-CD]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Describe infrastructure in Terraform or OpenTofu, review changes as plans, and manage state safely across environments."
---

# D07 - Infrastructure as Code

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D06 - CI-CD]] | **Next:** [[D08 - Config Management at Scale]]

> [!info] Core Spine Node (DevOps track)
> Infrastructure defined in code can be reviewed, versioned and recreated. Terraform and its open-source fork OpenTofu are the common language for it.

> [!abstract] Spine node
> Five notes, each tested with Terraform 1.17, the Docker provider 4.7, a PostgreSQL state backend, `tflint` 0.66, Checkov 3.4 and Packer 1.16. Everything runs on one machine with Docker: no cloud account needed. Learn the plan and apply loop, keep state shared and locked, build modules for several environments, test and scan the code in CI, and bake images that servers start from.

## Before you start

Builds on (learn these first):

- [[22 - Cloud & Virtualization]]
- [[D06 - CI-CD]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Terraform Intro]]
- [[cloud-init & Images]]
- [[Cloud Basics]]
- [[Virtualization: KVM & libvirt]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| HCL, providers, resources, variables and outputs, plan symbols, forced replacement, validation, Terraform vs. OpenTofu | [[Terraform Fundamentals]] |
| Remote backends and locking, migrating state, `import` and `moved` blocks, drift, splitting state | [[Terraform State & Backends]] |
| Modules, `for_each` over environments, module sources and versions, directory-per-environment layouts | [[Terraform Modules & Environments]] |
| `fmt`, `validate`, `tflint`, `terraform test`, Checkov, policy as code, plan on pull requests | [[Testing & Scanning Infrastructure Code]] |
| Baking versus configuring, Packer templates, tests inside the build, images handed to Terraform | [[Image Building with Packer]] |

Alternatives (Pulumi, AWS CDK, CloudFormation, Bicep) use the same ideas: desired state, a diff before changes, and stored state. Once Terraform makes sense, they are a syntax change.

## Using AI here

Where it helps:

- Drafting modules and resources from a description
- Explaining a large `plan` in plain language before you approve it
- Importing existing resources: writing the code that matches what is already running

Keep it safe:

- Run `validate` and `plan` and read the plan yourself: models invent arguments and resource types
- An agent may run `plan`, never `apply`, and never against production without review
- Give the assistant current provider documentation (for example through an MCP server) instead of trusting its memory
- State files contain secrets: never paste one into a chat

## Certifications

- HashiCorp Terraform Associate (004)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Terraform Fundamentals]]: Explain declarative infrastructure and the write, plan, apply loop
1. [[Terraform State & Backends]]: Explain what the state contains and why it must be shared, locked and protected
1. [[Terraform Modules & Environments]]: Write a module with inputs, validation, resources and outputs, and call it
1. [[Testing & Scanning Infrastructure Code]]: Order the checks from cheapest to most expensive: `fmt`, `validate`, `tflint`, `terraform test`, security scan, plan
1. [[Image Building with Packer]]: Explain baking versus configuring at boot, and why immutable images make rollbacks simple

## Capstone task

> [!example] Scenario
> Your team runs a small web service in two environments, and every change so far was made by hand. Put it in code: one module, two environments, state that two people can share safely, and checks that run before anyone applies.

- [ ] `terraform fmt -check` and `terraform validate` pass
- [ ] Terraform and every provider have version constraints, and `.terraform.lock.hcl` is committed
- [ ] State lives in a remote backend (not a local file), and no state files are committed
- [ ] A module under `modules/` with typed, described variables, at least one `validation` rule, and outputs; the root calls it for two environments with `for_each`
- [ ] `tflint` reports no issues
- [ ] `terraform test` passes, with at least one plan test and one `expect_failures` test
- [ ] No hard-coded passwords or keys in `.tf` files, and sensitive values are marked `sensitive`
- [ ] You ran a CI workflow (or wrote it) that plans on pull requests and applies only after approval, and you imported or `moved` at least one resource without destroying it

Done when a second person can clone the repository, run `terraform init` and `terraform plan`, and see "No changes."

### Check it

Download [verify-d07.sh](/labs/verify-d07.sh) and read it before running it. It runs `terraform fmt`, `init -backend=false`, `validate` and `test`, and `tflint` if installed; it never runs `plan` or `apply` against your real backend. Run it in your project:

```bash
bash verify-d07.sh ~/infra
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d07 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
