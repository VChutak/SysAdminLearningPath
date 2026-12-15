---
title: "D08 - Config Management at Scale"
parent: "[[DevOps Roadmap]]"
order: 108
status: core-concept
track: devops
planned: true
requires:
  - "[[19 - Automation & Config Management]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
outcome: "Run Ansible at scale with roles, inventories and tests, and know where configuration management still fits next to containers."
---

# D08 - Config Management at Scale

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D07 - Infrastructure as Code]] | **Next:** [[D09 - Kubernetes]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Ansible from the Linux track, grown up: roles, inventories for many environments, testing, and where configuration management still fits next to containers, images and IaC.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[19 - Automation & Config Management]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Ansible Basics]]
- [[cloud-init & Images]]
- [[CIS Baselines & OpenSCAP]]
- [[Patch Management]]
- [[Sudoers & PAM]]

## What this spine will cover

- Roles, collections and Ansible Galaxy
- Dynamic inventories (cloud)
- Variables, precedence and secrets with Ansible Vault
- Execution environments and `ansible-navigator`
- Idempotence and testing roles with Molecule
- Event-Driven Ansible: running playbooks in response to alerts
- Golden images with Packer vs configuring running servers

## Using AI here

Where it helps:

- Drafting roles and tasks from a runbook you already follow by hand
- Converting shell scripts into idempotent tasks
- Explaining a failing play and its variable precedence

Keep it safe:

- Run in `--check --diff` mode first, then on one host, then everywhere
- Test roles with Molecule; check that every module and argument it used exists in your Ansible version

## Certifications

- Red Hat Certified Engineer (RHCE)

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
