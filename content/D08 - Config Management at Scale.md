---
title: "D08 - Config Management at Scale"
parent: "[[DevOps Roadmap]]"
order: 108
status: core-concept
difficulty: medium
track: devops
requires:
  - "[[19 - Automation & Config Management]]"
  - "[[D07 - Infrastructure as Code]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Run Ansible at scale with roles, inventories and tests, and know where configuration management still fits next to containers."
---

# D08 - Config Management at Scale

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D07 - Infrastructure as Code]] | **Next:** [[D09 - Kubernetes]]

> [!info] Core Spine Node (DevOps track)
> Ansible from the Linux track, grown up: roles, inventories for many environments, testing, and where configuration management still fits next to containers, images and IaC.

> [!abstract] Spine node
> Five notes, each tested with ansible-core 2.22, ansible-lint 26.11, Molecule with the Docker driver, and Ubuntu 24.04 containers running systemd (plus a Rocky Linux 9 node for facts). Build a project with roles and one inventory per environment, keep variables and secrets in the right place, test roles with lint and Molecule, roll out to production in batches that stop on failure, and decide which tool owns which layer.

## Before you start

Builds on (learn these first):

- [[19 - Automation & Config Management]]
- [[D07 - Infrastructure as Code]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Ansible Basics]]
- [[cloud-init & Images]]
- [[CIS Baselines & OpenSCAP]]
- [[Patch Management]]
- [[Sudoers & PAM]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Project layout, roles (defaults, vars, templates, handlers), `validate`, several OS families, collections | [[Ansible Roles & Project Layout]] |
| One inventory per environment, dynamic inventory from labels and tags, variable precedence, Vault IDs | [[Inventories, Variables & Vault at Scale]] |
| Syntax check, `ansible-lint` profiles, check mode with diffs, idempotence, Molecule, CI | [[Testing Ansible with Lint & Molecule]] |
| `serial` and `max_fail_percentage`, load balancer draining, safe targeting, speed, AWX, execution environments, Event-Driven Ansible | [[Rolling Updates & Running Ansible at Scale]] |
| Which tool owns which layer, drift, push vs. pull, Puppet, Chef and Salt, combining tools | [[Where Config Management Fits]] |

## Using AI here

Where it helps:

- Drafting roles and tasks from a runbook you already follow by hand
- Converting shell scripts into idempotent tasks
- Explaining a failing play and its variable precedence

Keep it safe:

- Run in `--check --diff` mode first, then on one host, then everywhere
- Test roles with Molecule; check that every module and argument it used exists in your Ansible version (`ansible-doc`)
- Never paste vault passwords or decrypted vault files into a chat

## Certifications

- Red Hat Certified Engineer (RHCE, EX294)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Ansible Roles & Project Layout]]: Lay out an Ansible project that a team can share: `ansible.cfg`, inventories, roles, playbooks
1. [[Inventories, Variables & Vault at Scale]]: Keep one inventory per environment, with `group_vars` and `host_vars` next to it
1. [[Testing Ansible with Lint & Molecule]]: Run `--syntax-check`, `ansible-lint` and `--check --diff`, and know what each one cannot see
1. [[Rolling Updates & Running Ansible at Scale]]: Roll out changes in batches with `serial` and stop on failure with `max_fail_percentage`
1. [[Where Config Management Fits]]: Decide which tool owns which layer: provisioning, image, configuration, application

## Capstone task

> [!example] Scenario
> Your team manages a fleet of web servers in staging and production with a folder of shell scripts and one long playbook. Turn it into a project a new colleague can run safely on their first day.

- [ ] An `ansible.cfg` at the root, and separate `staging` and `production` inventories with their own `group_vars`
- [ ] At least two roles, each with `defaults/`, `tasks/`, `meta/main.yml`, and handlers or templates; module names fully qualified
- [ ] Secrets are encrypted with Ansible Vault, mapped from `vault_` variables, and no vault password file is in the repository
- [ ] `ansible-lint` passes, and every playbook passes `--syntax-check`
- [ ] At least one role has a Molecule scenario with converge, idempotence and verify steps
- [ ] The play that restarts services rolls out in batches (`serial`) and stops on failure (`max_fail_percentage` or `any_errors_fatal`), with a health check
- [ ] You ran the playbook twice on staging with `changed=0` the second time, caught a hand-made change with `--check --diff`, and wrote down which tool owns each layer of your setup

Done when a colleague can clone the repository, run Molecule and a check-mode run on staging without asking you anything, and a broken host stops a production rollout.

### Check it

Download [verify-d08.sh](/labs/verify-d08.sh) and read it before running it. It reads your project's files and runs `ansible-lint`, `--syntax-check` and `molecule test` (install them first); it never runs a playbook against your hosts. Run it in your project:

```bash
bash verify-d08.sh ~/site
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d08 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
