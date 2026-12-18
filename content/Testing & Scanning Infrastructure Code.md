---
title: "Testing & Scanning Infrastructure Code"
parent: "[[D07 - Infrastructure as Code]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "terraform test"
  - "tflint"
  - "checkov"
  - "Policy as code"
  - "Terraform in CI"
tags: [devops, iac, terraform, testing, security, ci-cd]
category: DevOps Roadmap
verified: 2026-12-15
---

# Testing & Scanning Infrastructure Code

**Parent:** [[D07 - Infrastructure as Code]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A typo in application code breaks a page; a typo in infrastructure code can open a database to the internet or delete it. Infrastructure code deserves the same layers of checks as any other code, run on every pull request. This note runs each layer on the module from [[Terraform Modules & Environments]]: formatting, validation, linting, Terraform's own test framework, a security scanner, and a plan that a reviewer reads before anyone applies.

> [!abstract] What you will be able to do after this note
> - Order the checks from cheapest to most expensive: `fmt`, `validate`, `tflint`, `terraform test`, security scan, plan
> - Write `terraform test` files with plan-only assertions, expected validation failures, and real applies
> - Lint with `tflint` and its rule sets
> - Scan for insecure settings with Checkov, and suppress a finding properly
> - Run plan on pull requests and apply only after review, with OIDC credentials

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **HashiCorp Terraform Associate (004)** | Core workflow (`fmt`, `validate`); configuration testing; HCP Terraform runs and policies (concepts) |
> | **CKS** | Supply chain and misconfiguration scanning (the IaC side) |

---

## 0. Set Up a Practice Area

Use the `stack` project from [[Terraform Modules & Environments]]. Install the extra tools:

```bash
go install github.com/terraform-linters/tflint@latest     # the lab used 0.66
pip install checkov                                          # the lab used 3.4
```

---

## 1. The Layers

> [!model] Mental model: run the cheapest checks first
> Each check catches a different kind of mistake at a different cost, so order them from cheapest to most expensive and stop at the first failure. Formatting and validation take a second; linting catches provider-specific mistakes; tests prove modules behave; scanners catch insecure settings; the plan shows the real effect, and a human reviews it before anything is applied.

```flow
title: The checks in order of cost
terraform fmt -check, validate | seconds: syntax and types
->
tflint | provider rules: wrong instance types, unused variables
->
terraform test | module behaviour
->
checkov | insecure settings
->
plan on the pull request | the real effect, reviewed by a person
-> merge
apply | only after review
```

| Layer | Catches | Speed | Needs credentials? |
| :--- | :--- | :--- | :--- |
| `terraform fmt -check` | Formatting | Instant | No |
| `terraform validate` | Syntax, types, unknown references | Seconds | No (after `init -backend=false`) |
| `tflint` | Deprecated syntax, missing types, provider-specific mistakes (invalid instance types) | Seconds | No |
| Security scan (Checkov, Trivy) | Open security groups, unencrypted storage, public buckets | Seconds | No |
| `terraform test` (plan) | Your own rules: names, counts, computed values | Seconds | Usually |
| `terraform test` (apply) | Real behaviour: it actually works | Minutes, costs money | Yes |
| `terraform plan` reviewed by a person | Unexpected replacements and destroys | Minutes | Yes |

---

## 2. Format and Validate

```bash
terraform fmt -check -recursive
```

```text
bad_fmt.tf
```

Exit code 3 and the list of badly formatted files. In CI, fail on it; locally, run `terraform fmt -recursive` to fix.

```bash
terraform init -backend=false && terraform validate
```

```text
Error: Reference to undeclared resource

  on bad_ref.tf line 2, in output "y":
   2:   value = docker_network.nope.id

A managed resource "docker_network" "nope" has not been declared in the root
module.
```

`-backend=false` lets CI validate without access to the state.

**Practice:**

- [ ] Break formatting and a reference on purpose; see `fmt -check` and `validate` fail

---

## 3. Lint with `tflint`

`.tflint.hcl`:

```hcl
plugin "terraform" {
  enabled = true
  preset  = "recommended"
}
```

Cloud rule sets (`tflint-ruleset-aws`, `-azurerm`, `-google`) add checks such as "this instance type does not exist", which `validate` cannot know.

```bash
tflint --init        # download rule set plugins
tflint --recursive
```

```text
1 issue(s) found:

Warning: terraform "required_version" attribute is required (terraform_required_version)

  on modules/web/main.tf line 1:
   1: terraform {
```

With an untyped variable added on purpose, it also reported:

```text
Warning: `unused` variable has no type (terraform_typed_variables)
```

**Practice:**

- [ ] Add `.tflint.hcl`, run `tflint --recursive`, and fix the findings

---

## 4. `terraform test`

Test files end in `.tftest.hcl` and live in `tests/`. Each `run` block plans or applies the configuration and checks assertions. Applied resources are destroyed when the file finishes.

The module's own tests, `modules/web/tests/validation.tftest.hcl`:

```hcl
variables {
  name      = "unit"
  base_port = 8400
}

run "default_is_one_replica" {
  command = plan

  assert {
    condition     = length(docker_container.web) == 1
    error_message = "expected one container by default"
  }
}

run "too_many_replicas_is_rejected" {
  command = plan

  variables {
    replicas = 9
  }

  expect_failures = [var.replicas]      # the validation rule must reject 9
}
```

The root configuration's tests, `tests/web.tftest.hcl`, including one real apply:

```hcl
variables {
  environments = {
    test = { replicas = 2, base_port = 8300 }
  }
}

run "plan_names_and_ports" {
  command = plan

  assert {
    condition     = module.web["test"].urls == ["http://127.0.0.1:8300", "http://127.0.0.1:8301"]
    error_message = "unexpected URLs: ${jsonencode(module.web["test"].urls)}"
  }
}

run "apply_and_serve" {
  command = apply

  assert {
    condition     = length(module.web["test"].urls) == 2
    error_message = "expected two replicas"
  }
}
```

```bash
terraform test
```

```text
  run "plan_names_and_ports"... pass
  run "apply_and_serve"... pass
tests/web.tftest.hcl... tearing down
tests/web.tftest.hcl... pass

Success! 2 passed, 0 failed.
```

> [!warning] `expect_failures` only reaches the module under test
> The first version of the lab put the "too many replicas" test in the root and pointed it at the child module's variable. Terraform refused:
> ```text
> Error: Invalid `expect_failures` reference
> You cannot expect failures from module.web["test"].var. You can only expect
> failures from checkable objects such as input variables, output values, check
> blocks, managed resources and data sources.
> ```
> Test each module's input validation in that module's own `tests/` folder.

Plan-only tests are fast and free; keep apply tests for the few behaviours that matter, and run them in a sandbox account. `mock_provider` blocks let plan tests run without any cloud credentials. Terratest (Go) is the older alternative for complex end-to-end tests.

**Practice:**

- [ ] Write a plan-only test, an `expect_failures` test and one apply test, and run `terraform test`
- [ ] Write the plan and apply pipeline for one of your environments and lint it with `actionlint`

---

## 5. Security Scanning with Checkov

Scanners compare your code with hundreds of known-bad patterns. Checkov has few rules for the Docker provider, so the lab scanned a small AWS file (static analysis only, nothing was created):

```hcl
resource "aws_s3_bucket" "logs" {
  bucket = "shop-logs-example"
}

resource "aws_security_group" "ssh" {
  name = "ssh"
  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

```bash
checkov -d . --compact --quiet --skip-download
```

```text
Passed checks: 8, Failed checks: 10, Skipped checks: 0
Check: CKV_AWS_24: "Ensure no security groups allow ingress from 0.0.0.0:0 to port 22"
	FAILED for resource: aws_security_group.ssh
Check: CKV_AWS_23: "Ensure every security group and rule has a description"
	FAILED for resource: aws_security_group.ssh
Check: CKV2_AWS_6: "Ensure that S3 bucket has a Public Access block"
	FAILED for resource: aws_s3_bucket.logs
Check: CKV_AWS_18: "Ensure the S3 bucket has access logging enabled"
	FAILED for resource: aws_s3_bucket.logs
Check: CKV_AWS_144: "Ensure that S3 bucket has cross-region replication enabled"
	FAILED for resource: aws_s3_bucket.logs
...
```

Not every finding matters equally. SSH open to the world (`CKV_AWS_24`) and a missing public access block are real risks; cross-region replication for a log bucket may be a deliberate "no". Suppress with a reason next to the resource, so reviewers see it:

```hcl
resource "aws_s3_bucket" "logs" {
  # checkov:skip=CKV_AWS_144: logs are not business critical; single region is accepted
  bucket = "shop-logs-example"
}
```

`--skip-download` stops Checkov from contacting its vendor's API for guideline links; the checks themselves run offline. `trivy config .` is a popular alternative with similar rules. Organisations add **policy as code** on top: Open Policy Agent (Rego, through Conftest) or HCP Terraform's Sentinel, evaluated against the plan, for rules like "only these regions" or "every resource has a cost-centre tag".

**Practice:**

- [ ] Scan a small AWS file with Checkov and suppress one finding with a written reason

---

## 6. Plan on Pull Requests, Apply After Review

The workflow a team relies on:

```text
pull request ─> fmt, validate, tflint, checkov, test ─> plan (posted to the PR) ─> review ─> merge ─> apply the reviewed plan
```

A GitHub Actions sketch (pin the actions by SHA as in [[Securing CI-CD Pipelines]]):

```yaml
name: terraform
on:
  pull_request:
    paths: ["envs/prod/**", "modules/**"]
  push:
    branches: [main]
    paths: ["envs/prod/**", "modules/**"]
permissions: {}
jobs:
  plan:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write                  # OIDC to the cloud and the state backend
      pull-requests: write             # post the plan as a comment
    defaults:
      run:
        working-directory: envs/prod
    steps:
      - uses: actions/checkout@<sha>   # v4
        with:
          persist-credentials: false
      - uses: hashicorp/setup-terraform@<sha>   # v3
      - run: terraform fmt -check -recursive
      - run: terraform init -input=false
      - run: terraform validate
      - run: terraform plan -input=false -lock-timeout=5m -out=tfplan
      # post `terraform show -no-color tfplan` to the pull request, upload tfplan as an artifact
  apply:
    if: github.event_name == 'push'
    needs: plan
    runs-on: ubuntu-latest
    environment: production            # a person approves
    permissions:
      contents: read
      id-token: write
    steps:
      - run: echo "download the plan artifact from this run, then terraform apply tfplan"
```

> [!warning] Not run in the lab
> The pipeline is a sketch. The individual commands in it were run locally above.

Rules that matter more than the YAML: apply only from the main branch, never from a laptop; use OIDC instead of stored cloud keys; give the plan job read-only cloud permissions where possible and the apply job write permissions behind an environment approval. Atlantis, HCP Terraform, Spacelift and env0 are products built around exactly this flow.

---

## 7. What You Will Stumble Upon at Work

- **Hundreds of scanner findings** on day one. Fix the critical ones, suppress the accepted ones with reasons, then fail the build on new findings.
- **Plans nobody reads** because they are 3,000 lines long. Split states, and make reviewers search for `destroy` and `replaced` first.
- **Tests that create real cloud resources and never clean up** after a crash. Run them in a sandbox account with a scheduled clean-up.
- **"Works on my machine"** because a laptop has a different Terraform version. Pin it with `required_version` and in CI.
- **Applies from laptops** with personal admin credentials. Move apply into the pipeline.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Checkov reports ten failures. Which two would you fix before anything else?
> ```text
> Check: CKV_AWS_24: "Ensure no security groups allow ingress from 0.0.0.0:0 to port 22"
> Check: CKV2_AWS_6: "Ensure that S3 bucket has a Public Access block"
> Check: CKV_AWS_144: "Ensure that S3 bucket has cross-region replication enabled"
> Check: CKV2_AWS_62: "Ensure S3 buckets should have event notifications enabled"
> ```
> SSH open to the whole internet (`CKV_AWS_24`) and a bucket that could be made public (`CKV2_AWS_6`) are direct exposure risks. Replication and event notifications are good practice in some cases and a deliberate, documented skip in others.

> [!output] Why did this test file fail before running anything?
> ```text
> Error: Invalid `expect_failures` reference
> You cannot expect failures from module.web["test"].var.
> ```
> The test was written in the root module but expected a failure from a child module's input variable. `expect_failures` can only name checkable objects of the configuration under test. Move the test into the module's own `tests/` folder and use `expect_failures = [var.replicas]`.

---

## Self-Check Questions

> [!question]- 1. Why run `fmt` and `validate` before `plan` in CI?
> They are instant, need no credentials, and catch obvious mistakes before spending time and cloud API calls on a plan.

> [!question]- 2. What can `tflint` catch that `terraform validate` cannot?
> Provider-specific mistakes (an instance type that does not exist), deprecated syntax, and style rules such as untyped variables or missing version constraints.

> [!question]- 3. What does `expect_failures = [var.replicas]` assert?
> That the run fails, and fails because of that variable's validation rule. If the value were accepted, the test would fail.

> [!question]- 4. How do you accept a scanner finding without hiding it?
> A skip comment on the resource with the check ID and a written reason, reviewed like any change.

> [!question]- 5. Why apply a saved plan from the pipeline instead of running `terraform apply` on a laptop?
> The applied change is exactly the reviewed plan, made with the pipeline's controlled credentials, and recorded in the pipeline's history.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Formatting check | `terraform fmt -check -recursive` |
| Validate without the backend | `terraform init -backend=false && terraform validate` |
| Lint | `tflint --init && tflint --recursive` |
| Tests | `terraform test` (`-filter=tests/web.tftest.hcl` for one file) |
| Security scan | `checkov -d . --compact`, `trivy config .` |
| Skip a check | `# checkov:skip=CKV_AWS_144: reason` |
| Plan for review | `terraform plan -out=tfplan && terraform show -no-color tfplan` |
| Changes? | `terraform plan -detailed-exitcode` (0 none, 2 changes) |

---

## Connections

- **Parent:** [[D07 - Infrastructure as Code]]
- **Before this:** [[Terraform Modules & Environments]], [[GitHub Actions Workflows]]
- **Next:** [[Image Building with Packer]]
- **Related:** [[Securing CI-CD Pipelines]], [[SBOMs, Scanning & Signing Images]] (scanning images, the same habit)
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]], [[D13 - Secrets and Supply-Chain Security]]
