---
title: "19 - Automation & Config Management"
parent: "[[Linux Roadmap]]"
order: 19
status: core-concept
difficulty: medium
aliases:
  - "19 - Automation and Config Management"
tags: [devops, linux, automation, ansible, git, gitops, monitoring, config-management]
category: Linux Roadmap
outcome: "Automate configuration across machines with Ansible, so changes are repeatable, reviewable and no longer done by hand."
verified: 2026-12-17
---

# 19 - Automation & Config Management

**Parent:** [[Linux Roadmap]] | **Previous:** [[18 - Security Hardening]] | **Next:** [[20 - Monitoring & Observability]]

> [!info] Core Spine Node
> Everything earlier in this vault — users, packages, firewalls, cron, SELinux/AppArmor — was done **by hand, on one machine**, one command at a time. That stops scaling the moment there's more than one server or more than one admin. This spine covers the three practices that turn "a pile of servers configured by memory" into **managed infrastructure**: **version control** for anything that defines how a system should look, **configuration management** to enforce that definition idempotently across a fleet, and **observability** to know, continuously, whether the fleet is actually in the state it's supposed to be.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Git for Sysadmins]]: Explain **why** `/etc` (or any config directory) belongs in version control
1. [[Ansible Basics]]: Explain **why** configuration management exists and what "idempotent" really means (with proof, not just a definition)
1. [[AI-Assisted Administration]]: Say which admin tasks AI tools help with and where they typically fail
1. [[cloud-init & Images]]: 22 - Cloud & Virtualization covers KVM/libvirt and cloud fundamentals broadly
1. [[Terraform Intro]]: cloud-init & Images covered configuring a VM once it exists

## 1. Git: Version Control for Infrastructure

Configs, playbooks, and scripts belong in Git for the same reason application code does: **history, blame, safe rollback, and review**. `/etc` has no built-in answer to "who changed this, and why?" — Git does.

```bash
git init && git add . && git commit -m "Initial config snapshot"
git diff                      # ALWAYS read this before committing
git log -p -- FILE            # full history of one file — a security review's best friend
git blame FILE                # who last touched each line, and when
git revert --no-edit HEAD     # SAFE undo: new commit, history intact
```
> [!warning] Exam tip
> `git revert` is safe for anything already shared/pushed. `git reset --hard` **rewrites** history and is only safe on your own, not-yet-shared commits. Mixing these up is the single most common way a team loses a colleague's work.

**Practice:**

- [ ] Put one real config file under Git, make a change, and read `git diff` before committing

---

## 2. Ansible: Idempotent Configuration Management

Ansible describes **desired state** in YAML and applies it over SSH, agentlessly. The entire philosophy is **idempotency**: running the same playbook twice changes nothing the second time.

```bash
ansible web -i inventory.ini -m ping
ansible-playbook -i inventory.ini site.yml --check --diff   # DRY RUN, always, before a real change
ansible-playbook -i inventory.ini site.yml
ansible-vault encrypt secrets.yml --vault-password-file vpass.txt
```
A task reporting `changed: true` the first run and `changed: false` on an identical second run **is** idempotency, proven. Reach for a dedicated module (`file`, `package`, `service`, `template`) over raw `shell`/`command` whenever one exists — only a dedicated module knows how to check current state before acting.

**Practice:**

- [ ] Write a two-task Ansible playbook, run it with `--check --diff`, then for real, then again to confirm `changed: false`
- [ ] Encrypt one secret with `ansible-vault` and reference it from a playbook

---

## 3. Monitoring: Knowing the Fleet's Actual State

Logging answers "what happened." Monitoring answers "what is the numeric state, right now and over time." **Prometheus** is the current open-source standard: **exporters** expose metrics, Prometheus **scrapes** them on a schedule, **PromQL** queries them, and **alerting rules** notify a human when something crosses a threshold for long enough to matter.

```bash
curl http://localhost:9100/metrics | grep node_load1       # raw metric, straight from node_exporter
promtool check config prometheus.yml                        # validate BEFORE (re)loading
# PromQL: a counter needs rate(); a gauge can be queried directly
# 100 - (avg(rate(node_cpu_seconds_total{mode="idle"}[1m])) * 100)
```
> [!failure] The most common PromQL mistake
> Querying a **counter** (`..._total`) directly returns a meaningless ever-growing number. Counters need `rate()`; gauges (current memory, current disk free) can be queried as-is.

**Practice:**

- [ ] Run `node_exporter` + Prometheus locally, confirm the target is `up`, and run one `rate()` query

---

## 4. How the Three Fit Together

```text
Git (source of truth, reviewed changes)
   │
   ▼
Ansible (enforces that state across every host, idempotently)
   │
   ▼
Prometheus (confirms the fleet is ACTUALLY in that state, alerts when it drifts)
```
A playbook change goes through the same diff/review/commit discipline as application code ([[Git for Sysadmins]]), gets applied by [[Ansible Basics|Ansible]], and [[Monitoring|Prometheus]] is what tells you — automatically, at 3 AM — if the result didn't hold.

**Practice:**

- [ ] Write one alerting rule and make it actually fire (real load, or stop the exporter)

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[18 - Security Hardening]] | **Next:** [[20 - Monitoring & Observability]]
- **Children:** [[Git for Sysadmins]], [[Ansible Basics]], [[AI-Assisted Administration]], [[cloud-init & Images]], [[Terraform Intro]]
- **Related Notes:** [[17 - Shell Programming]], [[Cron Jobs]], [[Backups]], [[Firewall]], [[SELinux]], [[AppArmor]]
