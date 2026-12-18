---
title: "Terraform State & Backends"
parent: "[[D07 - Infrastructure as Code]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "Terraform state"
  - "Remote state"
  - "State locking"
  - "terraform import"
  - "moved block"
  - "Drift"
tags: [devops, iac, terraform, state, backends]
category: DevOps Roadmap
verified: 2026-12-15
---

# Terraform State & Backends

**Parent:** [[D07 - Infrastructure as Code]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The state file is the most important and most dangerous part of Terraform. It decides what Terraform thinks it owns. This note moves the state of the Docker example from [[Terraform Fundamentals]] into a shared backend (PostgreSQL, running in a container), shows a second run being refused by the lock, adopts a resource created by hand, renames a resource without destroying it, and handles drift.

> [!abstract] What you will be able to do after this note
> - Explain what the state contains and why it must be shared, locked and protected
> - Configure a remote backend and migrate local state into it
> - Read a lock error and decide whether a forced unlock is safe
> - Bring existing infrastructure under Terraform with `import` blocks and generated configuration
> - Rename and move resources with `moved` blocks instead of destroying them
> - Detect and resolve drift, and use `state rm` and `-replace` on purpose

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **HashiCorp Terraform Associate (004)** | Implement and maintain state; import; refactoring with `moved`; read, generate and modify configuration |

---

## 0. Set Up a Practice Area

Start from the applied configuration of [[Terraform Fundamentals]]. Run a PostgreSQL container to act as the shared backend:

```bash
docker run -d --name tfstate -e POSTGRES_PASSWORD=lab -e POSTGRES_DB=tfstate \
  -p 127.0.0.1:5432:5432 postgres:17-alpine
export PGPASSWORD=lab
```

In real projects the backend is usually object storage (S3, Azure Blob, Google Cloud Storage) or HCP Terraform. PostgreSQL is used here because it runs locally and supports locking.

---

## 1. What Is in the State

> [!model] Mental model: state is the map from your code to real objects
> Terraform cannot look at a cloud account and know which objects are "its own". The **state** records it: resource `aws_instance.web` is instance `i-0abc…`, with these attributes. Lose it and Terraform wants to create everything again; let two people write it at once and it gets corrupted. That is why state lives in a shared, locked, versioned backend, and why renames use `moved` blocks instead of destroy and create.

`terraform.tfstate` is JSON. For every resource it stores the address, the provider, the real object's ID, **every attribute** (including generated passwords and private keys), and dependencies. Consequences:

| Fact | What to do |
| :--- | :--- |
| It contains secrets in plain text | Store it encrypted, with access limited like a password vault; never commit it to Git |
| It is the only link between code and real objects | Back it up and version it (bucket versioning) |
| Two people applying with different copies corrupt it | Use one shared backend with **locking** |
| Hand edits break it easily | Change it only with `terraform state` commands, `import` and `moved` |

---

## 2. Move State to a Shared Backend

```hcl
# backend.tf
terraform {
  backend "pg" {
    conn_str    = "postgres://postgres@127.0.0.1:5432/tfstate?sslmode=disable"
    schema_name = "web_dev"
  }
}
```

```bash
terraform init -migrate-state
```

```text
Successfully configured the backend "pg"! Terraform will automatically
use this backend unless the backend configuration changes.
Terraform has been successfully initialized!
```

The state now lives in the database:

```bash
docker exec tfstate psql -U postgres -d tfstate -c 'select id,name,length(data) from web_dev.states'
```

```text
 id |  name   | length
----+---------+--------
  1 | default |  13394
```

After migrating, the old local `terraform.tfstate` stays behind as a leftover. Delete it once you have confirmed that `terraform plan` shows no changes, so nobody uses it by mistake.

Credentials never go in the backend block: the `pg` backend reads `PGPASSWORD`, and the S3 backend uses the normal AWS credential chain (ideally OIDC from CI). A typical S3 backend:

```hcl
terraform {
  backend "s3" {
    bucket       = "acme-terraform-state"
    key          = "shop/prod/terraform.tfstate"
    region       = "eu-central-1"
    encrypt      = true
    use_lockfile = true      # S3-native locking; DynamoDB tables are the older method
  }
}
```

> [!warning] Not run in the lab
> The S3 example was not run, because the lab has no AWS account. The PostgreSQL backend above was run for real.

**Practice:**

- [ ] Start the PostgreSQL container, add the `pg` backend, and migrate the state
- [ ] Query the state row in PostgreSQL, then delete the leftover local state file

---

## 3. Locking

While a plan or apply runs, Terraform holds a lock in the backend. A second run is refused:

```text
Error: Error acquiring the state lock

Error message: Workspace is already locked: default
Lock Info:
  ID:        5d3da8a4-a6af-4438-279a-97df728d9bd7
  Operation: OperationTypePlan
  Who:       root@vm
  Version:   1.17.3
  Created:   2026-12-15 21:21:45.475142099 +0000 UTC

Terraform acquires a state lock to protect the state from being written
by multiple users at the same time.
```

In the lab, an `apply` was left waiting at its approval prompt in another terminal; it held the lock until it ended.

If a run was killed (a CI runner died, a laptop lost its connection), the lock can remain. Check **who** and **when** in the lock info, and make sure that run is really gone, then:

```bash
terraform force-unlock 5d3da8a4-a6af-4438-279a-97df728d9bd7
```

Never force-unlock while another apply might still be running: that is exactly the corruption the lock prevents. Use `-lock-timeout=5m` in CI so short overlaps wait instead of failing.

**Practice:**

- [ ] Hold the lock with a waiting `apply` and trigger the lock error from a second terminal

---

## 4. Bring Existing Resources Under Terraform: `import`

Someone created a network by hand. Instead of deleting and recreating it, adopt it:

```bash
docker network create legacy-net
```

```hcl
# import.tf
import {
  to = docker_network.legacy
  id = "<network id from docker network create>"
}
```

Terraform can write the matching configuration for you:

```bash
terraform plan -generate-config-out=generated.tf
```

```text
  # docker_network.legacy will be imported
  # (config will be generated)
Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.
```

```hcl
resource "docker_network" "legacy" {
  attachable  = false
  driver      = "bridge"
  ingress     = false
  internal    = false
  ipam_driver = "default"
  name        = "legacy-net"
  ...
}
```

```bash
terraform apply
```

```text
docker_network.legacy: Importing... [id=1bf9e3325165...]
docker_network.legacy: Import complete [id=1bf9e3325165...]
Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.
```

Clean up the generated file (remove defaults you do not care about, move it into `main.tf`) and delete the `import` block afterwards. Import blocks are reviewed in a plan like any change, which makes them safer than the older `terraform import` command.

**Practice:**

- [ ] Create a network by hand and import it with an `import` block and `-generate-config-out`

---

## 5. Rename Without Destroying: `moved`

Renaming `docker_network.app` to `docker_network.main` in the code looks harmless. Without help, Terraform sees one resource removed and another added:

```text
  # docker_container.web[0] must be replaced
  # docker_container.web[1] must be replaced
  # docker_network.main will be destroyed
  # (because docker_network.main is not in configuration)
  # docker_network.net will be created
Plan: 3 to add, 0 to change, 3 to destroy.
```

(That output came from renaming `main` to `net`; the containers are replaced because they are attached to the network.) A `moved` block tells Terraform it is the same object:

```hcl
moved {
  from = docker_network.app
  to   = docker_network.main
}
```

```text
  # docker_network.app has moved to docker_network.main
Plan: 0 to add, 0 to change, 0 to destroy.
```

Keep `moved` blocks in the code for a while (especially in shared modules) so that every copy of the state gets migrated, then remove them. They also work for moving resources into a module (`to = module.web.docker_network.this`) and for switching from `count` to `for_each`.

**Practice:**

- [ ] Rename a resource, see the destructive plan, then fix it with a `moved` block

---

## 6. Drift: When Reality Changes Behind Terraform's Back

Delete one container by hand, then plan:

```bash
docker rm -f web-dev-flea-1
terraform plan
```

```text
  # docker_container.web[1] will be created
Plan: 1 to add, 0 to change, 0 to destroy.
```

Every plan refreshes the state from reality first, notices the container is gone, and plans to put it back. When the change outside Terraform was intentional, update the code instead. Useful tools:

| Command | Use |
| :--- | :--- |
| `terraform plan -refresh-only` | Show what changed outside Terraform, without proposing fixes |
| `terraform apply -refresh-only` | Accept reality into the state (no infrastructure changes) |
| `terraform apply -replace=docker_container.web[0]` | Force one object to be re-created (it is broken, or you want a fresh one) |
| `terraform state rm <addr>` | Stop managing something **without** destroying it (it is handed to another team or configuration) |
| `terraform state mv` | The command-line version of `moved`; prefer `moved` blocks, which are reviewed in a plan |

A scheduled pipeline that runs `terraform plan -detailed-exitcode` (exit code 2 means changes) is a simple drift detector.

**Practice:**

- [ ] Delete a container by hand and compare `plan` with `plan -refresh-only`
- [ ] Remove one resource from the state with `state rm` and confirm the real object still exists

---

## 7. Split the State

One state file for everything means every plan touches everything, everyone needs access to everything, and one mistake has a huge blast radius. Split by **environment** (dev, staging, prod) and by **lifecycle** (network and DNS change rarely; applications change daily). Pass values between states with outputs and `terraform_remote_state` data sources, or better, with data sources that look the resources up directly. More in [[Terraform Modules & Environments]].

---

## 8. What You Will Stumble Upon at Work

- **A `terraform.tfstate` committed to Git** with database passwords inside. Rotate the secrets, move the state to a backend, and purge it from the history.
- **A stale lock** after a cancelled CI job. Check that nothing is running, then `force-unlock`.
- **"Resource already exists"** on apply: someone created it by hand, or another state manages it. Import it, or find the other owner.
- **A refactor that wants to destroy production** because someone moved resources into a module without `moved` blocks.
- **The same resource in two states**, managed by two teams who keep reverting each other.
- **Huge, slow plans** of one giant state. Split it.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] You renamed one resource in the code. Is this plan safe to apply?
> ```text
>   # docker_network.main will be destroyed
>   # (because docker_network.main is not in configuration)
>   # docker_network.net will be created
> Plan: 3 to add, 0 to change, 3 to destroy.
> ```
> No. Terraform does not know the rename is the same object, so it destroys the network and re-creates it, and replaces the containers attached to it. Add a `moved { from = docker_network.main  to = docker_network.net }` block; the plan then shows `has moved to` and nothing to destroy.

> [!output] CI failed with this lock error. When is `force-unlock` safe?
> ```text
> Error: Error acquiring the state lock
> Error message: Workspace is already locked: default
>   Operation: OperationTypePlan
>   Who:       root@vm
>   Created:   2026-12-15 21:21:45.475142099 +0000 UTC
> ```
> Only when you are sure the run that holds the lock (the user and time shown) has ended, for example a cancelled CI job. If it is still running, wait: unlocking would let two runs write the state at once.

---

## Self-Check Questions

> [!question]- 1. Why must state never be committed to Git?
> It contains every attribute in plain text, including passwords and keys, and Git has no locking, so two people could apply with different copies.

> [!question]- 2. What does state locking prevent?
> Two plan or apply runs using and writing the same state at the same time, which corrupts it or creates duplicate infrastructure.

> [!question]- 3. How do you adopt a resource that was created by hand?
> Add an `import` block with the resource address and the real object ID, generate or write the configuration, review the plan, and apply.

> [!question]- 4. What does a `moved` block do?
> It tells Terraform that an object in the state now has a new address, so it updates the state instead of destroying and re-creating the object.

> [!question]- 5. What is the difference between `terraform state rm` and `terraform destroy -target`?
> `state rm` makes Terraform forget the object while it keeps running. `destroy` deletes the real object.

> [!question]- 6. What does `plan -refresh-only` show?
> Only the differences between the state and the real world (drift), without planning changes to the infrastructure.

---

## Quick Cheat Sheet

| Task | Command or block |
| :--- | :--- |
| Migrate state to a new backend | `terraform init -migrate-state` |
| List / show | `terraform state list`, `terraform state show <addr>` |
| Remove a stale lock | `terraform force-unlock <id>` |
| Wait for a lock | `-lock-timeout=5m` |
| Adopt existing objects | `import { to = <addr>  id = "<id>" }` plus `plan -generate-config-out=gen.tf` |
| Rename or move | `moved { from = <old>  to = <new> }` |
| Show drift | `terraform plan -refresh-only` |
| Re-create one object | `terraform apply -replace=<addr>` |
| Stop managing (keep the object) | `terraform state rm <addr>` |
| Drift check in CI | `terraform plan -detailed-exitcode` (2 = changes) |

---

## Connections

- **Parent:** [[D07 - Infrastructure as Code]]
- **Before this:** [[Terraform Fundamentals]]
- **Next:** [[Terraform Modules & Environments]]
- **Related:** [[Securing CI-CD Pipelines]] (OIDC credentials for the backend), [[Backups]] (the state needs backups too)
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]] (drift detection as a habit), [[D13 - Secrets and Supply-Chain Security]] (secrets in state)
