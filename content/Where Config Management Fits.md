---
title: "Where Config Management Fits"
parent: "[[D08 - Config Management at Scale]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Configuration drift"
  - "Ansible vs Terraform"
  - "Puppet, Chef, Salt"
  - "ansible-pull"
tags: [devops, ansible, config-management, architecture, drift]
category: DevOps Roadmap
verified: 2026-12-15
---

# Where Config Management Fits

**Parent:** [[D08 - Config Management at Scale]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Terraform builds servers, Packer bakes images, Kubernetes runs containers. So what is left for Ansible? Quite a lot, but not everything. This note draws the lines between the tools, catches a hand-made change on a production server with check mode, compares push and pull models, and places Ansible next to Puppet, Chef and Salt.

> [!abstract] What you will be able to do after this note
> - Decide which tool owns which layer: provisioning, image, configuration, application
> - Detect and correct configuration drift, and explain why it happens
> - Compare push (Ansible) and pull (`ansible-pull`, Puppet, Chef, Salt) models
> - Use Ansible inside image builds and alongside Terraform without fighting over ownership
> - Recognise jobs where configuration management is the wrong tool

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCE (EX294)** | Background; the exam is about doing, this is about choosing |

---

## 0. Set Up a Practice Area

The production hosts from [[Rolling Updates & Running Ansible at Scale]], all converged.

---

## 1. Who Owns What

> [!model] Mental model: layers with exactly one owner each
> A running service is built in layers, from the infrastructure up to the application, and each layer has a natural tool. Trouble starts when two tools manage the same setting: they undo each other, and nobody knows which one is right. Decide the owner of every layer first, then pick tools.

```layers
title: Layers of a running service, each with one owner
Application | which version runs where: Kubernetes, CI/CD, GitOps
Configuration | what must stay true while it runs: Ansible
First boot | what makes this machine unique: cloud-init
Image | what is on disk at boot: Packer, Dockerfile
Provisioning | which machines and networks exist: Terraform, OpenTofu
```

| Layer | Question | Typical tool |
| :--- | :--- | :--- |
| Provisioning | Which machines, networks and databases exist? | Terraform / OpenTofu ([[D07 - Infrastructure as Code]]) |
| Image | What is on a machine when it boots? | Packer, Dockerfiles ([[Image Building with Packer]]) |
| First boot | What makes this machine unique? | cloud-init ([[cloud-init & Images]]) |
| Configuration | What must stay true while it runs? | Ansible, Puppet, Chef, Salt |
| Application | Which version runs where? | Kubernetes, CI/CD, GitOps ([[D09 - Kubernetes]], [[D10 - GitOps and Deployment Strategies]]) |

One rule avoids most fights: **each setting has exactly one owner**. If Terraform creates a security group, Ansible must not edit it; if Ansible manages `nginx.conf`, the image must not also contain a different one that someone expects to stay.

Where configuration management still clearly wins:

- Servers that live for years: databases, VMs in data centres, legacy applications
- Network devices (switches, routers, firewalls)
- Operating system baselines and compliance (CIS hardening, [[CIS Baselines & OpenSCAP]])
- Orchestrated operations: patching in batches, certificate rotation, rolling restarts
- The steps inside an image build
- Kubernetes nodes themselves, outside the cluster

Where it is the wrong tool:

- Starting and scaling containers: that is the orchestrator's job
- Creating cloud resources with state and dependencies: Terraform tracks them, Ansible does not
- Secrets storage: use a secrets manager

**Practice:**

- [ ] Draw your environment's layers and write the owning tool next to each

---

## 2. Drift

Drift is the difference between what the code says and what a server actually has. It comes from hand-made fixes, package upgrades that change config files, and other tools. In the lab, someone "hot-fixed" `web-prd-3` by hand:

```bash
docker exec web-prd-3 sh -c "sed -i 's/server_tokens off;/server_tokens on;/' /etc/nginx/nginx.conf; echo 'hotfix by hand' > /var/www/html/index.html"
```

A check-mode run shows exactly what drifted:

```bash
ansible-playbook -i inventories/production playbooks/site.yml --check --diff
```

```text
--- before: /etc/nginx/nginx.conf
+++ after: /root/.ansible/tmp/ansible-local-14059kz0ci5s4/tmppf8dexlx/nginx.conf.j2
@@ -9,7 +9,7 @@
 }
 
 http {
-    server_tokens on;
+    server_tokens off;
     include /etc/nginx/mime.types;

changed: [web-prd-3]

--- before: /var/www/html/index.html
+++ after: /var/www/html/index.html
@@ -1 +1 @@
-hotfix by hand
+Hello from web-prd-3

web-prd-1                  : ok=10   changed=0    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0
web-prd-2                  : ok=10   changed=0    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0
web-prd-3                  : ok=11   changed=3    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0
```

Two clean hosts and one drifted host. Now there is a decision: if the hand-made change was right, put it into the code and roll it out properly; if it was wrong, a normal run reverts it. Either way the code stays the truth.

Run check mode on a schedule (nightly, from CI or AWX) and alert when a host reports `changed`. That turns silent drift into a ticket.

**Practice:**

- [ ] Change a managed file by hand and find it with `--check --diff`
- [ ] Decide for one real drift whether to keep it (put it in code) or revert it
- [ ] Schedule a nightly check-mode run and decide who gets the alert

---

## 3. Push and Pull

| | Push (Ansible default) | Pull (`ansible-pull`, Puppet, Chef, Salt minions) |
| :--- | :--- | :--- |
| Who starts a run | A control node, CI or AWX | Each server, on a timer |
| Needs | SSH from the control node to every host | Each host can reach Git or a server |
| Good for | Ordered operations, rolling updates | Huge fleets, hosts behind NAT, constant drift correction |
| Agent | None | `ansible-pull` needs Ansible on every host; Puppet, Chef, Salt run an agent |

`ansible-pull` on a systemd timer:

```bash
ansible-pull -U https://git.example.com/infra/site.git -C main -i localhost, playbooks/local.yml
```

```ini
# /etc/systemd/system/ansible-pull.timer
[Timer]
OnBootSec=5min
OnUnitActiveSec=30min
RandomizedDelaySec=5min      # not all hosts at once
```

> [!warning] Not run in the lab
> `ansible-pull` was not run (the lab hosts had no Ansible installed and no Git server).

---

## 4. Ansible and Its Neighbours

| Tool | Language | Model | Notes |
| :--- | :--- | :--- | :--- |
| Ansible | YAML | Push over SSH, agentless | Easiest start; network devices; orchestration |
| Puppet | Puppet DSL | Pull, agent, central server | Strong drift correction and reporting; long-lived fleets |
| Chef | Ruby | Pull, agent, server | Very flexible, steeper learning curve |
| Salt | YAML + Jinja | Push or pull, agent (or SSH) | Fast event bus, remote execution at scale |

You will mostly meet Ansible in new work and Puppet or Chef in older large companies. The concepts carry over: desired state, idempotence, roles or modules, facts, and inventories or node classification.

---

## 5. Combining Tools Without Fights

**Ansible inside Packer.** The same `baseline` role hardens the image at build time (Packer's `ansible` provisioner) and checks it on running servers. One role, two uses.

**Terraform, then Ansible.** Terraform creates the machines and writes outputs; Ansible configures them, using a dynamic inventory that finds the new machines by tag. Avoid running Ansible from Terraform provisioners: failures get mixed into Terraform state and are hard to retry.

**Ansible and Kubernetes.** Ansible can install clusters and manage the nodes; inside the cluster, desired state belongs to manifests and GitOps tools. Using Ansible to `kubectl apply` everything gives you two sources of truth.

---

## 6. What You Will Stumble Upon at Work

- **"Just this once" fixes on production** that live for years and get reverted by the next run, at night. Fix in code, or at least record the drift.
- **Two tools managing the same file**, flipping it back and forth. Find the owner and remove the other.
- **Playbooks nobody dares to run** because the servers drifted so far that a run would change hundreds of things. Run check mode, fix the code or the servers in small steps, and then run regularly.
- **Ansible used as a deployment tool for containers** with long `docker run` tasks. Fine for a few hosts; move to an orchestrator as it grows.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A check-mode run on production. What happened on `web-prd-3`, and has anything been changed yet?
> ```text
> -    server_tokens on;
> +    server_tokens off;
> changed: [web-prd-3]
> -hotfix by hand
> +Hello from web-prd-3
> web-prd-1                  : ok=10   changed=0
> web-prd-3                  : ok=11   changed=3
> ```
> Someone edited `web-prd-3` by hand: they turned version headers back on and replaced the page. Nothing has changed yet: it is check mode. The three changes are the two files and the handler reload. Decide whether the hand-made change belongs in the code before running for real, because a real run reverts it.

---

## Self-Check Questions

> [!question]- 1. Terraform created a VM, Packer baked its image, Ansible configures nginx. Who should own the VM's firewall rules in the cloud?
> Terraform. They are cloud resources with state and dependencies. Ansible may manage a host firewall inside the VM, but not the same rules.

> [!question]- 2. What are the main sources of drift?
> Hand-made changes, package upgrades that rewrite config files, other tools touching the same settings, and servers that were not included in recent runs.

> [!question]- 3. When does a pull model beat Ansible's push model?
> Very large fleets, hosts the control node cannot reach (behind NAT, at the edge), and when you want constant drift correction without a central scheduler.

> [!question]- 4. Why not deploy everything in Kubernetes with Ansible's `kubectl apply` tasks?
> Desired state then lives in two places, and the cluster cannot reconcile on its own. Use manifests with a GitOps controller inside the cluster; keep Ansible for the nodes and the platform around it.

---

## Quick Cheat Sheet

| Task | Command or idea |
| :--- | :--- |
| Detect drift | `ansible-playbook site.yml --check --diff` |
| Fix drift | `ansible-playbook site.yml` (after deciding the code is right) |
| Pull mode | `ansible-pull -U <repo> -C main playbooks/local.yml` on a timer |
| One owner rule | Every setting is managed by exactly one tool |
| Layers | Terraform, then Packer, then cloud-init, then Ansible, then the orchestrator |

---

## Connections

- **Parent:** [[D08 - Config Management at Scale]]
- **Before this:** [[Rolling Updates & Running Ansible at Scale]]
- **Related:** [[Image Building with Packer]], [[cloud-init & Images]], [[CIS Baselines & OpenSCAP]], [[Patch Management]]
- **Where this leads:** [[D09 - Kubernetes]], [[D10 - GitOps and Deployment Strategies]]
