---
title: "Terraform Fundamentals"
parent: "[[D07 - Infrastructure as Code]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Terraform"
  - "OpenTofu"
  - "HCL"
  - "terraform plan"
  - "Infrastructure as Code"
tags: [devops, iac, terraform, opentofu, hcl]
category: DevOps Roadmap
verified: 2026-12-15
---

# Terraform Fundamentals

**Parent:** [[D07 - Infrastructure as Code]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Infrastructure as Code means describing servers, networks and services in files, and letting a tool make reality match the files. Terraform (and its open-source fork OpenTofu) is the most widely used tool for this. Its real targets are clouds, but you can learn the whole workflow on one machine: this note manages Docker networks and containers with Terraform, so every plan and apply below creates something you can `curl`.

> [!abstract] What you will be able to do after this note
> - Explain declarative infrastructure and the write, plan, apply loop
> - Read and write HCL: providers, resources, data sources, variables, locals and outputs
> - Pin Terraform and provider versions, and know what the lock file is for
> - Read a plan: create, update in place, replace, destroy, and *forces replacement*
> - Use `count`, references between resources, and variable validation
> - Know where OpenTofu differs and where it does not

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **HashiCorp Terraform Associate (004)** | IaC concepts; Terraform fundamentals; core workflow; configuration |
> | **CompTIA Linux+ (XK0-006)** | **4.x** Automation: infrastructure as code concepts |

---

## 0. Set Up a Practice Area

The lab used Terraform 1.17 and the `kreuzwerker/docker` provider 4.7 against a local Docker Engine. Install Terraform from [developer.hashicorp.com/terraform/install](https://developer.hashicorp.com/terraform/install) (a single binary), or OpenTofu from [opentofu.org](https://opentofu.org/docs/intro/install/) and type `tofu` wherever this note says `terraform`.

```bash
mkdir -p ~/iac/web && cd ~/iac/web
terraform version
```

You need Docker running and your user able to use it.

---

## 1. Declarative: Describe the Result, Not the Steps

> [!model] Mental model: a shopping list compared with the cupboard
> Your `.tf` files are a shopping list of what should exist. The **state** is your notebook of what you already bought and where you put it. `plan` compares list, notebook and the actual cupboard (the cloud API) and prints only the difference; `apply` buys exactly that. Losing or editing the notebook by hand is how Terraform ends up creating duplicates or deleting things it thinks are extra.

A shell script says *how*: "create a network, then start two containers". Run it twice and you get errors or duplicates. Terraform says *what*: "there should be one network and two containers like this". It compares that with what exists and does only the difference.

```flow
title: The Terraform loop
.tf files | what should exist
-> terraform plan
diff | config vs state vs real world
-> you review
terraform apply | does only the difference
->
state updated | which real object is which resource
```

The **state** (section 6 and [[Terraform State & Backends]]) is Terraform's record of which real objects belong to which resource in your code.

---

## 2. The Building Blocks of HCL

Terraform reads every `.tf` file in the directory as one configuration. A common layout:

`versions.tf`, which pins versions:

```hcl
terraform {
  required_version = ">= 1.9"
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 4.7"          # 4.7 or newer, below 5.0
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}

provider "docker" {}              # how to talk to Docker: the local socket by default
```

`variables.tf`, the inputs:

```hcl
variable "env" {
  description = "Environment name, used in resource names"
  type        = string
  default     = "dev"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.env)
    error_message = "env must be dev, staging or prod."
  }
}

variable "replicas" {
  description = "How many web containers to run"
  type        = number
  default     = 2
}

variable "base_port" {
  description = "First host port; replica N listens on base_port + N"
  type        = number
  default     = 8080
}
```

`main.tf`, the resources:

```hcl
resource "random_pet" "suffix" {
  length = 1
}

locals {
  name = "web-${var.env}-${random_pet.suffix.id}"     # a computed value used several times
}

resource "docker_network" "app" {
  name = local.name
}

data "docker_registry_image" "nginx" {               # read-only lookup: the image's current digest
  name = "nginx:1.27-alpine"
}

resource "docker_image" "nginx" {
  name          = data.docker_registry_image.nginx.name
  pull_triggers = [data.docker_registry_image.nginx.sha256_digest]
  keep_locally  = true
}

resource "docker_container" "web" {
  count = var.replicas                                # several copies: web[0], web[1]

  name  = "${local.name}-${count.index}"
  image = docker_image.nginx.image_id                 # a reference creates a dependency

  networks_advanced {
    name = docker_network.app.id
  }

  ports {
    internal = 80
    external = var.base_port + count.index
    ip       = "127.0.0.1"
  }
}
```

`outputs.tf`, the results:

```hcl
output "urls" {
  description = "One URL per replica"
  value       = [for c in docker_container.web : "http://127.0.0.1:${c.ports[0].external}"]
}
```

| Block | Meaning |
| :--- | :--- |
| `terraform { required_providers }` | Which plugins, from where, which versions |
| `provider` | Configuration of a plugin: region, endpoint, credentials |
| `resource "type" "name"` | Something Terraform creates and owns. Address: `type.name` |
| `data "type" "name"` | Something Terraform only reads (an image digest, an existing VPC) |
| `variable` | An input, set by `-var`, a `.tfvars` file or `TF_VAR_name` |
| `locals` | A named expression, to avoid repetition |
| `output` | A value printed after apply and readable by other tools (`terraform output -json`) |

References (`docker_network.app.id`) tell Terraform the order: it builds a dependency graph and creates independent resources in parallel. You almost never need `depends_on`.

**Practice:**

- [ ] Run `terraform state list` and `terraform output -json urls`

---

## 3. Init, Format, Validate

```bash
terraform init          # download providers, set up the backend, write .terraform.lock.hcl
terraform fmt           # canonical formatting (use -check in CI)
terraform validate      # syntax and types, without touching anything
```

```text
- Installing kreuzwerker/docker v4.7.0...
- Installing hashicorp/random v3.9.1...
Terraform has been successfully initialized!
Success! The configuration is valid.
```

**`.terraform.lock.hcl`** records the exact provider versions and checksums chosen. Commit it, so CI and your colleagues use the same providers; upgrade deliberately with `terraform init -upgrade`. Do **not** commit the `.terraform/` folder (downloaded plugins) or state files.

**Practice:**

- [ ] Write the four files above and run `init`, `fmt`, `validate`

---

## 4. Plan and Apply

```bash
terraform plan -out=tfplan      # what would change; save the plan
terraform apply tfplan          # apply exactly that plan
```

```text
  # docker_container.web[0] will be created
  # docker_container.web[1] will be created
  # docker_image.nginx will be created
  # docker_network.app will be created
  # random_pet.suffix will be created
Plan: 5 to add, 0 to change, 0 to destroy.

Outputs:

network = "web-dev-flea"
urls = [
  "http://127.0.0.1:8080",
  "http://127.0.0.1:8081",
]
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080     # 200
docker ps --format '{{.Names}} {{.Ports}}'
```

```text
web-dev-flea-0 127.0.0.1:8080->80/tcp
web-dev-flea-1 127.0.0.1:8081->80/tcp
```

Saving the plan matters in CI: the apply step then does exactly what the reviewed plan said, even if something changed in between.

### Reading a plan

| Symbol | Meaning |
| :--- | :--- |
| `+` | Create |
| `~` | Update in place |
| `-/+` | Destroy and re-create (**replace**): the object gets a new identity |
| `-` | Destroy |
| `<=` | Read a data source |

Scaling up is a pure addition:

```bash
terraform plan -var replicas=3
```

```text
  # docker_container.web[2] will be created
Plan: 1 to add, 0 to change, 0 to destroy.
```

Changing an attribute that cannot be modified on a running object forces a replacement:

```bash
terraform plan -var base_port=9090
```

```text
  # docker_container.web[0] must be replaced
          ~ external = 8080 -> 9090 # forces replacement
  # docker_container.web[1] must be replaced
          ~ external = 8081 -> 9091 # forces replacement
Plan: 2 to add, 0 to change, 2 to destroy.
```

> [!warning] Always read the destroy count
> For a container, a replacement is a short outage. For a database or a disk it is **data loss**. Before every apply, check the `to destroy` number and search the plan for `must be replaced`. For critical resources add `lifecycle { prevent_destroy = true }`, which makes any plan that would destroy them fail.

**Practice:**

- [ ] Plan with `-out`, apply the saved plan, and `curl` both containers
- [ ] Plan a port change and find the `forces replacement` line
- [ ] Add `lifecycle { prevent_destroy = true }` to the network and try `terraform destroy`
- [ ] Destroy everything and confirm with `docker ps`

---

## 5. Variables and Validation

Ways to set a variable, lowest to highest priority: the `default`, `terraform.tfvars` and `*.auto.tfvars` files, `TF_VAR_env=prod` in the environment, `-var-file=prod.tfvars`, `-var env=prod`.

Validation stops bad input before anything happens:

```bash
terraform plan -var env=test
```

```text
Error: Invalid value for variable

  on variables.tf line 1:
   1: variable "env" {
    ├────────────────
    │ var.env is "test"

env must be dev, staging or prod.
```

Mark secrets with `sensitive = true` so they are hidden in plan output. They are still stored in the state in plain text (see [[Terraform State & Backends]]); in recent versions, `ephemeral` variables and resources avoid storing them at all.

**Practice:**

- [ ] Scale to three replicas with `-var`, then back to two
- [ ] Trigger the validation error with `-var env=test`

---

## 6. State, in One Paragraph

After apply, `terraform.tfstate` maps each address (`docker_container.web[0]`) to a real object ID, with all its attributes:

```bash
terraform state list
```

```text
data.docker_registry_image.nginx
docker_container.web[0]
docker_container.web[1]
docker_image.nginx
docker_network.app
random_pet.suffix
```

Without the state, Terraform would not know that container `91ecd459...` is `web[0]`, and would try to create everything again. Losing it, editing it by hand, or two people applying with different copies are the classic Terraform disasters. The next note is all about it.

Clean up with `terraform destroy`, which shows a plan of everything it will delete and asks for `yes`.

---

## 7. Terraform and OpenTofu

In 2023 HashiCorp moved Terraform to the Business Source License. The community forked the last open-source version as **OpenTofu**, now a Linux Foundation project.

- The language, workflow and almost all providers are the same: `tofu init`, `tofu plan`, `tofu apply`
- OpenTofu added features of its own, such as client-side state encryption; Terraform added others, such as Terraform Stacks in HCP Terraform
- Configuration written for one usually works on the other, but state written by a newer version of one may not be readable by the other. Pick one per project and pin it

Everything in this spine applies to both. The certification is Terraform's.

---

## 8. What You Will Stumble Upon at Work

- **Click-ops drift**: someone changed a security group in the console. The next plan wants to revert it. Decide whether the code or the console is right, and update the code if needed.
- **"Error: Inconsistent dependency lock file"**: a provider was added without running `terraform init`. Run it and commit the updated lock file.
- **A plan that wants to replace the production database** because someone changed an attribute that forces replacement. Stop and read the plan line by line.
- **Hard-coded values everywhere**: IDs, regions, CIDRs. Move them into variables, locals or data sources.
- **Provider upgrades** that rename attributes. Read the provider's changelog and upgrade in a branch with a plan.
- **Unpinned versions** (`version = ">= 3"`) that suddenly pull a new major version. Use `~>`.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] You only changed `base_port`. Why does Terraform want to destroy two containers?
> ```text
>   # docker_container.web[0] must be replaced
>           ~ external = 8080 -> 9090 # forces replacement
> Plan: 2 to add, 0 to change, 2 to destroy.
> ```
> A container's published ports cannot be changed while it exists, so the provider marks the attribute as forcing replacement: Terraform deletes each container and creates a new one. For stateless containers that is a brief outage; for a database it would be data loss. Always read `to destroy` before applying.

> [!output] What did `terraform plan -var replicas=3` decide, and why is it safe?
> ```text
>   # docker_container.web[2] will be created
> Plan: 1 to add, 0 to change, 0 to destroy.
> ```
> Only a third container (`count.index` 2) is added. The existing two are untouched because nothing in their configuration changed. Zero changes and zero destroys means the existing replicas keep running.

---

## Self-Check Questions

> [!question]- 1. What is the difference between a `resource` and a `data` block?
> A resource is something Terraform creates, owns and can destroy. A data source only reads information about something that already exists.

> [!question]- 2. What does `version = "~> 4.7"` allow?
> 4.7 and any newer 4.x release, but not 5.0.

> [!question]- 3. Should `.terraform.lock.hcl` be committed? And `.terraform/`?
> Commit the lock file so everyone uses the same provider versions and checksums. Do not commit `.terraform/`, which holds downloaded plugins.

> [!question]- 4. What does `-/+` mean in a plan?
> The object is destroyed and re-created (replaced), usually because an attribute that cannot be updated in place changed.

> [!question]- 5. Why apply a saved plan file in CI?
> So the apply does exactly what was reviewed, not whatever a fresh plan would compute a few minutes later.

> [!question]- 6. How does Terraform decide the order in which to create resources?
> From references between them: it builds a dependency graph, creates independent resources in parallel, and dependents after what they reference.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Download providers | `terraform init` (`-upgrade` to move to newer allowed versions) |
| Format / check | `terraform fmt -recursive`, `terraform fmt -check` |
| Validate | `terraform validate` |
| Plan and save | `terraform plan -out=tfplan` |
| Apply a saved plan | `terraform apply tfplan` |
| Set a variable | `-var k=v`, `-var-file=prod.tfvars`, `TF_VAR_k=v` |
| Outputs | `terraform output`, `terraform output -json urls` |
| What is managed | `terraform state list`, `terraform state show <addr>` |
| Remove everything | `terraform destroy` |
| OpenTofu | the same commands with `tofu` |

---

## Connections

- **Parent:** [[D07 - Infrastructure as Code]]
- **Before this:** [[Writing Scripts]], [[Containers]], [[Git for Sysadmins]]
- **Next:** [[Terraform State & Backends]]
- **Related:** [[Ansible Basics]] (configuring what Terraform created), [[CI-CD Pipeline Fundamentals]]
- **Where this leads:** [[D08 - Config Management at Scale]], [[D11 - A Cloud Provider (AWS)]]
