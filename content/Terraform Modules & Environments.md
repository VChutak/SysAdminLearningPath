---
title: "Terraform Modules & Environments"
parent: "[[D07 - Infrastructure as Code]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "Terraform modules"
  - "for_each"
  - "Terraform workspaces"
  - "Environments in Terraform"
tags: [devops, iac, terraform, modules, environments]
category: DevOps Roadmap
verified: 2026-12-15
---

# Terraform Modules & Environments

**Parent:** [[D07 - Infrastructure as Code]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Once a configuration works, you want the same thing for dev, staging and production, and for other teams. Copying folders leads to three slightly different copies that drift apart. Modules are Terraform's functions: inputs, resources, outputs. This note turns the Docker web stack into a module, creates one copy per environment with `for_each`, and compares the ways of separating environments.

> [!abstract] What you will be able to do after this note
> - Write a module with inputs, validation, resources and outputs, and call it
> - Choose between `count` and `for_each`, and know why `for_each` is safer for collections
> - Pin module versions from a registry or Git
> - Separate environments with directories and per-environment backends, and know when workspaces are enough
> - Recognise good and bad module design

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **HashiCorp Terraform Associate (004)** | Interact with Terraform modules; module sources and versions; meta-arguments `count` and `for_each`; workspaces |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/iac/stack/modules/web && cd ~/iac/stack
```

Same tools as [[Terraform Fundamentals]]: Terraform 1.17 and the `kreuzwerker/docker` provider.

---

## 1. A Module Is Just a Folder

> [!model] Mental model: a module is a function: inputs in, resources made, outputs out
> A module is a folder of Terraform code with **variables** (its inputs, with types and validation), the resources it creates, and **outputs** it hands back. Calling it once per environment with different inputs gives you identical structure with different sizes and names. Keep modules small and focused, like good functions, and pin their versions so a change upstream does not surprise every environment at once.

```flow
dir: right
title: Calling a module
inputs | name = "web", size = "small"
-> module "web"
resources | network, VM, DNS record
->
outputs | ip_address, url
```

Any folder of `.tf` files is a module. The folder you run Terraform in is the **root module**; folders it calls are **child modules**. A clean module has three files:

`modules/web/variables.tf`:

```hcl
variable "name" {
  description = "Prefix for every resource"
  type        = string
}

variable "replicas" {
  description = "Number of web containers"
  type        = number
  default     = 1

  validation {
    condition     = var.replicas >= 1 && var.replicas <= 5
    error_message = "replicas must be between 1 and 5."
  }
}

variable "base_port" {
  description = "Host port of the first replica"
  type        = number
}

variable "image" {
  description = "Container image"
  type        = string
  default     = "nginx:1.27-alpine"
}
```

`modules/web/main.tf`:

```hcl
terraform {
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 4.7"
    }
  }
}

resource "docker_network" "this" {
  name = var.name
}

resource "docker_image" "this" {
  name         = var.image
  keep_locally = true
}

resource "docker_container" "web" {
  count = var.replicas

  name  = "${var.name}-${count.index}"
  image = docker_image.this.image_id

  networks_advanced {
    name = docker_network.this.id
  }

  ports {
    internal = 80
    external = var.base_port + count.index
    ip       = "127.0.0.1"
  }
}
```

`modules/web/outputs.tf`:

```hcl
output "urls" {
  description = "One URL per replica"
  value       = [for c in docker_container.web : "http://127.0.0.1:${c.ports[0].external}"]
}
```

A module declares which providers it needs, but **not** a `provider` block: the root module configures providers and passes them down. That lets the same module run in any account or region.

**Practice:**

- [ ] Write the `web` module with inputs, validation and outputs

---

## 2. Call It Once per Environment with `for_each`

Root `main.tf`:

```hcl
terraform {
  required_version = ">= 1.9"
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 4.7"
    }
  }
}

provider "docker" {}

variable "environments" {
  description = "One web stack per environment"
  type = map(object({
    replicas  = number
    base_port = number
  }))
  default = {
    dev     = { replicas = 1, base_port = 8100 }
    staging = { replicas = 2, base_port = 8200 }
  }
}

module "web" {
  source   = "./modules/web"
  for_each = var.environments

  name      = "shop-${each.key}"
  replicas  = each.value.replicas
  base_port = each.value.base_port
}

output "urls" {
  value = { for env, m in module.web : env => m.urls }
}
```

```bash
terraform init && terraform apply
terraform state list
```

```text
Apply complete! Resources: 7 added, 0 changed, 0 destroyed.

module.web["dev"].docker_container.web[0]
module.web["dev"].docker_image.this
module.web["dev"].docker_network.this
module.web["staging"].docker_container.web[0]
module.web["staging"].docker_container.web[1]
module.web["staging"].docker_image.this
module.web["staging"].docker_network.this
```

Every address includes the map key: `module.web["staging"]`. Adding `prod` to the map adds a third copy without touching the others.

### `count` vs. `for_each`

| | `count = 3` | `for_each = { a = ..., b = ... }` |
| :--- | :--- | :--- |
| Addresses | `x[0]`, `x[1]`, `x[2]` | `x["a"]`, `x["b"]` |
| Removing the middle item | Every later item shifts index and is **replaced** | Only that item is destroyed |
| Good for | N identical copies (replicas) | Named things: environments, users, buckets, DNS records |

Using `count` over a list of names is a classic trap: remove the first name and Terraform re-creates every other one. Use `for_each` with a map or `toset(list)`.

**Practice:**

- [ ] Call it with `for_each` for `dev` and `staging`, apply, and `curl` every URL
- [ ] Add `prod` to the map and confirm only new resources appear in the plan
- [ ] Remove `dev` and confirm only `dev` resources are destroyed
- [ ] Try the same with a `count`-based list of names and remove the first one: compare the plans

---

## 3. Module Sources and Versions

```hcl
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"     # public registry
  version = "~> 6.0"
}

module "web" {
  source = "git::https://github.com/acme/tf-modules.git//web?ref=v1.4.0"   # Git, pinned to a tag
}
```

Pin every remote module, exactly like providers and CI actions. After changing a source or version, run `terraform init` again. Read public modules before using them: they run with your credentials, and many expose dozens of options you do not need.

---

## 4. Separating Environments

| Approach | How | Good | Watch out |
| :--- | :--- | :--- | :--- |
| **Directory per environment** | `envs/dev/`, `envs/prod/`, each with its own backend and `tfvars`, all calling the same modules | Clear separation, different credentials and state per environment, plans are small | Some repetition (use small root modules) |
| **Workspaces** | `terraform workspace new staging`; one configuration, several states | Quick for identical temporary copies (feature environments) | Same code and same credentials for every environment; easy to apply to the wrong one |
| **`for_each` in one root** (as above) | One state containing all environments | Great for a lab or many small identical things | One state, one blast radius, one set of credentials: not for dev and prod |
| **Wrapper tools** | Terragrunt, HCP Terraform workspaces, Terraform Stacks | Remove repetition at scale | Another tool to learn |

The common production layout:

```text
modules/
  web/            reusable building blocks, versioned
  network/
envs/
  dev/            main.tf calls modules; backend key .../dev; dev.tfvars
  staging/
  prod/           own state, own credentials, own approval in CI
```

> [!warning] Workspaces were not exercised in the lab
> The `for_each` and module examples were run. The directory and workspace layouts are described here, not tested.

**Practice:**

- [ ] Sketch a `modules/` plus `envs/` layout for a real project of yours

---

## 5. Good Module Design

- **Small and focused**: a module that creates a VPC, a cluster, a database and DNS is hard to reuse and impossible to change safely
- **Sensible defaults** and **validated inputs**; mark secret inputs `sensitive`
- **Outputs** for everything a caller might need (IDs, names, URLs)
- **No provider blocks** inside reusable modules
- **A README** with an example call; tools like `terraform-docs` generate the inputs and outputs table
- **Tests** (see [[Testing & Scanning Infrastructure Code]])
- Avoid thin wrappers around a single resource: they add a layer without adding value

---

## 6. What You Will Stumble Upon at Work

- **Copy-pasted environment folders** that slowly diverged: prod has a fix that staging never got. Move the shared part into a module.
- **A `count`-based list** where deleting one user re-creates ten. Migrate to `for_each` with `moved` blocks.
- **Modules pinned to `main`** in Git, so a colleague's push changes production on the next plan.
- **Applying to the wrong workspace**. Show the workspace in your prompt, or avoid workspaces for long-lived environments.
- **"Module not installed"** after changing a source: run `terraform init`.
- **A god module** with 120 variables that nobody dares to change.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What do the addresses tell you about how this configuration is built?
> ```text
> module.web["dev"].docker_container.web[0]
> module.web["staging"].docker_container.web[0]
> module.web["staging"].docker_container.web[1]
> ```
> The `web` module is called with `for_each`, keyed by environment name (`["dev"]`, `["staging"]`). Inside it, containers use `count`: dev has one replica, staging has two.

> [!output] This module test passed although the plan inside it failed. What was tested?
> ```text
>   run "too_many_replicas_is_rejected"... pass
> tests/validation.tftest.hcl... pass
> ```
> The test passes `replicas = 9` and declares `expect_failures = [var.replicas]`. The validation rule (1 to 5) rejects the value, which is what the test expects, so it passes.

---

## Self-Check Questions

> [!question]- 1. Why should a reusable module not contain a `provider` block?
> So the caller decides the account, region and credentials, and can pass different providers to different copies of the module.

> [!question]- 2. You remove the first entry from a list used with `count`. What happens?
> Every later item moves to a lower index, so Terraform plans to replace them. With `for_each` keyed by name, only the removed item is destroyed.

> [!question]- 3. How do you refer to an output of one copy of a module called with `for_each`?
> `module.web["staging"].urls`.

> [!question]- 4. Why use separate directories and backends for dev and prod rather than workspaces?
> Separate state, credentials and approval per environment, smaller plans, and no risk of applying to the wrong workspace.

> [!question]- 5. What must you run after changing a module's `source` or `version`?
> `terraform init`, which downloads the module.

> [!question]- 6. When is `count` the right choice?
> For N identical copies where the index has no meaning, such as replicas, or `count = var.enabled ? 1 : 0` to switch a resource on or off.

---

## Quick Cheat Sheet

| Task | How |
| :--- | :--- |
| Call a local module | `module "web" { source = "./modules/web" ... }` |
| Pin a registry module | `source = "ns/name/provider"`, `version = "~> 6.0"` |
| Pin a Git module | `source = "git::https://...//path?ref=v1.4.0"` |
| One copy per key | `for_each = var.environments`, `each.key`, `each.value` |
| Output of one copy | `module.web["staging"].urls` |
| Optional resource | `count = var.enabled ? 1 : 0` |
| Workspaces | `terraform workspace list/new/select` |
| Docs from code | `terraform-docs markdown table ./modules/web` |

---

## Connections

- **Parent:** [[D07 - Infrastructure as Code]]
- **Before this:** [[Terraform State & Backends]]
- **Next:** [[Testing & Scanning Infrastructure Code]]
- **Related:** [[GitHub Actions Workflows]] (reusable workflows, the same idea for pipelines), [[Ansible Basics]] (roles)
- **Where this leads:** [[D09 - Kubernetes]] (Helm charts follow the same module pattern), [[D11 - A Cloud Provider (AWS)]]
