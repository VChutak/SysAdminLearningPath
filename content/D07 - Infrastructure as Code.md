---
title: "D07 - Infrastructure as Code"
parent: "[[DevOps Roadmap]]"
order: 107
status: core-concept
track: devops
planned: true
requires:
  - "[[22 - Cloud & Virtualization]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Describe infrastructure in Terraform or OpenTofu, review changes as plans, and manage state safely across environments."
---

# D07 - Infrastructure as Code

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D06 - CI-CD]] | **Next:** [[D08 - Config Management at Scale]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Infrastructure defined in code can be reviewed, versioned and recreated. Terraform and its open-source fork OpenTofu are the common language for it.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[22 - Cloud & Virtualization]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Terraform Intro]]
- [[cloud-init & Images]]
- [[Cloud Basics]]
- [[Virtualization: KVM & libvirt]]

## What this spine will cover

- Terraform and OpenTofu: providers, resources, variables, outputs
- State: remote backends, locking, drift detection
- Modules and reuse
- `plan` / `apply` in a pipeline with a reviewed plan
- Policy as code (OPA/Conftest, Checkov) and `terraform test`
- Importing existing infrastructure
- Alternatives: Pulumi, AWS CDK, CloudFormation

## Using AI here

Where it helps:

- Drafting modules and resources from a description
- Explaining a large `plan` in plain language before you approve it
- Importing existing resources: writing the code that matches what is already running

Keep it safe:

- Run `validate` and `plan` and read the plan yourself: models invent arguments and resource types
- An agent may run `plan`, never `apply`, and never against production without review
- Give the assistant current provider documentation (for example through an MCP server) instead of trusting its memory

## Certifications

- HashiCorp Terraform Associate

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
