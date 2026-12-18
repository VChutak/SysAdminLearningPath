---
title: "Homelab Project"
parent: "[[Linux Roadmap]]"
status: index
tags: [project, homelab, portfolio, ansible, monitoring, backups, ci-cd]
category: Linux Roadmap
verified: 2026-12-17
---

# Homelab Project: Ops in a Box

**Parent:** [[Linux Roadmap]]

> [!info] One project that grows with the course
> You run a small web service on your own servers the way a company would: automated, hardened, monitored, backed up, containerised and deployed from Git. Every stage uses what one or more spines teach. At the end you have a public GitHub repository an employer can read in ten minutes, plus real stories for interviews: the night the disk filled up, the restore you timed, the deploy you rolled back.

The app is not the point. Running it well is. Keep the app small and spend your time on everything around it.

## Before you start

**Hardware, pick one:**

- **A used mini PC** (Lenovo ThinkCentre Tiny, Dell OptiPlex Micro, HP EliteDesk Mini) with 16 GB RAM and an SSD. Quiet, low power, about the price of a month of cloud servers. The best choice if you can.
- **Your own computer** with VMs: VirtualBox or VMware on Windows and Mac, KVM/libvirt on Linux. Fine for stages 1–5 if you have 16 GB RAM.
- **Cloud**: three small VMs. Simple, but it costs money every month, and you learn less about the layers underneath.

**On the mini PC**, install **Proxmox VE** (free) and create the VMs there. It is what many small companies run, so it is worth a line on your CV by itself.

**The machines:**

| VM | System | Runs |
| --- | --- | --- |
| `web1` | Ubuntu 24.04 | the app (later in containers) |
| `db1` | AlmaLinux 10 | PostgreSQL |
| `mon1` | Ubuntu 24.04 | Prometheus, Grafana, the backup repository |

Two distributions on purpose: interviews ask about both families, and you will meet the real differences (`ufw` vs `firewalld`, AppArmor vs SELinux, `apt` vs `dnf`).

**A GitHub repository** called something like `homelab`. Commit from day one. A history of small, real commits is itself evidence.

> [!warning] Never commit secrets
> Passwords, API keys and private SSH keys go in Ansible Vault or a password manager, never in plain text in Git. Add a `.gitignore` before the first commit. A leaked key in a public repository is found by bots within minutes.

## Choose the app

Three good options, from most to least recommended:

1. **Linkbox, the starter in this course.** A tiny link-sharing service in Python (FastAPI) with PostgreSQL. It already has what operations needs: a `/health` endpoint that checks the database, Prometheus metrics at `/metrics`, JSON logs, settings from environment variables, a non-root Dockerfile with a health check, a Compose file and tests. You can read all of it in fifteen minutes, so you understand everything you run. Download it below.
2. **An existing open-source app**: Uptime Kuma (status page), Vaultwarden (passwords), Gitea (Git hosting), Nextcloud (files). Useful and impressive to run, but you operate a black box, and some have no metrics endpoint.
3. **Write your own** from scratch. Only if you already write code; otherwise it turns the project into a programming course.

Pick 1 to start. You can add an open-source app as a second service in stage 6, which also shows you can operate software you did not write.

**Linkbox starter files** (read them before use):
[main.py](/homelab-starter/app/main.py) · [Dockerfile](/homelab-starter/Dockerfile) · [compose.yaml](/homelab-starter/compose.yaml) · [requirements.txt](/homelab-starter/requirements.txt) · [requirements-dev.txt](/homelab-starter/requirements-dev.txt) · [tests/test_app.py](/homelab-starter/tests/test_app.py)

Try it on your own computer first:

```bash
docker compose up --build      # then open http://localhost:8000
curl -s localhost:8000/health  # {"status":"ok","version":"local"}
curl -s localhost:8000/metrics | grep linkbox_
docker compose stop db         # /health now returns 503: that is what the load balancer and alerts watch
```

## Repository layout

```text
homelab/
├── README.md               what runs where, a diagram, how to rebuild it
├── app/                    Linkbox (or your app), Dockerfile, tests
├── ansible/
│   ├── inventory.ini
│   ├── site.yml            one command rebuilds everything
│   ├── group_vars/
│   └── roles/              base, hardening, postgres, app, monitoring, backup
├── monitoring/             prometheus.yml, alert rules, Grafana dashboards (JSON)
├── docs/
│   ├── runbooks/           one per alert
│   ├── postmortems/
│   └── restore-drills/
└── .github/workflows/      test and deploy
```

## Stage 1: Servers

Read first: [[01 - Navigation Basics]] to [[13 - Networking]], especially [[08 - User Management]], [[09 - Service Management (systemd)]], [[13 - Networking]] (static IPs and name resolution) and [[10 - Package Management]]. All thirteen spines count toward this stage; Networking comes right after 09 in the study order.

- [ ] Create the three VMs with static IP addresses and hostnames that resolve to each other
- [ ] Create your own admin user with `sudo`, log in with an SSH key, and stop using the console
- [ ] Install PostgreSQL on `db1` and Linkbox on `web1` by hand, as a systemd service, and reach it from your browser
- [ ] Write down every command you ran in `docs/manual-install.md`: it becomes your Ansible in stage 3

Done when the app works end to end and you could explain every service, port and file involved.

## Stage 2: Network and security

Read first: [[13 - Networking]], [[18 - Security Hardening]].

- [ ] SSH: keys only (`PasswordAuthentication no`), no root login, and only from your network
- [ ] A host firewall on each VM that allows only what it serves: `ufw` on Ubuntu, `firewalld` on AlmaLinux
- [ ] PostgreSQL accepts connections only from `web1`: check with `ss -tlnp` and from `mon1`, where it must fail
- [ ] SELinux stays enforcing on `db1`: fix any denial with the right boolean or context, never by disabling it
- [ ] TLS in front of the app (Nginx or Caddy with a certificate from your own small CA, or Let's Encrypt if it is public)
- [ ] Automatic security updates: `unattended-upgrades` on Ubuntu, `dnf-automatic` on AlmaLinux

Done when a port scan from another machine (`nmap`) shows only the ports you meant to open.

## Stage 3: Automation

Read first: [[17 - Shell Programming]], [[19 - Automation & Config Management]], [[Ansible Basics]].

- [ ] Turn `docs/manual-install.md` into Ansible roles: base, hardening, postgres, app
- [ ] Database passwords in Ansible Vault, never in plain text
- [ ] Destroy all three VMs, recreate them empty, and rebuild everything with one `ansible-playbook` command
- [ ] Run the playbook twice: the second run must report `changed=0` (idempotent)

Done when rebuilding the whole lab from nothing takes one command and under 30 minutes. This is the stage employers care about most: say it in the README.

## Stage 4: Monitoring

Read first: [[20 - Monitoring & Observability]], [[Monitoring]], [[D12 - Observability]].

- [ ] `node_exporter` on every VM, `postgres_exporter` on `db1`, and Prometheus on `mon1` scraping them and the app's `/metrics`
- [ ] A Grafana dashboard with the four golden signals of the app: traffic, errors, latency, saturation
- [ ] Alert rules with `for:` and a `runbook_url`: instance down, disk over 85%, app `/health` failing, error rate high
- [ ] Alertmanager sends to your phone (Telegram, ntfy or e-mail), and you saw a real alert arrive by stopping a service

Done when you learn about a problem from your phone before you notice it yourself.

## Stage 5: Backups

Read first: [[21 - Backup & Recovery]], [[Backups]], [[Disaster Recovery]].

- [ ] A nightly `pg_dump` (or WAL archiving) and a `restic` backup of `/etc` and the app data to `mon1`, scheduled with a systemd timer
- [ ] An alert when the newest backup is older than 26 hours
- [ ] A restore drill: build a fresh `db1`, restore, check the data, and write down how long it took and how much data was lost (`docs/restore-drills/YYYY-MM-DD.md`)
- [ ] A copy off the machine: a second restic repository on a USB disk or a cheap cloud bucket (3-2-1 rule)

Done when you have restored from backup on a clean machine, timed it, and would bet your job on it.

## Stage 6: Containers

Read first: [[16 - Containerization]], [[cgroups]], [[D05 - Containers in Depth]], [[D09 - Kubernetes]].

- [ ] Run Linkbox in a container: non-root user, health check, memory and CPU limits, image tagged with the Git commit
- [ ] Compose or Podman with a systemd unit (Quadlet) on `web1`, PostgreSQL still on `db1`
- [ ] Optional: a one-node k3s cluster with a Deployment, readiness and liveness probes, and a second app you did not write
- [ ] A vulnerability scan of the image (Trivy) and one finding you fixed or documented

Done when the app restarts by itself after you kill the container, and updating it means changing one tag.

## Stage 7: CI/CD

Read first: [[Git for Sysadmins]], [[D01 - Git and Version Control]], [[D06 - CI-CD]].

- [ ] A GitHub Actions workflow: on every push, run the tests, `ansible-lint`, `shellcheck` and `promtool check rules`
- [ ] On a push to `main`: build and push the image, then deploy it (Ansible over SSH through a self-hosted runner or a VPN; never open SSH to the internet for this)
- [ ] A rollback that takes one command: deploy the previous tag
- [ ] Branch protection: `main` only changes through pull requests that pass the checks

Done when a merged pull request is running in your lab a few minutes later, without you touching a server.

## Stage 8: Incidents

Read first: [[15 - Troubleshooting]], [[Incident Response & Runbooks]], [[D14 - Reliability and Incident Response]].

- [ ] A runbook for every alert in `docs/runbooks/`: symptoms, checks, fix, how to escalate
- [ ] Break something on purpose (fill the disk, stop PostgreSQL, deploy a bad version), let the alert find it, and fix it with your runbook
- [ ] A blameless postmortem for it in `docs/postmortems/`: timeline, contributing factors, action items with owners and dates
- [ ] Fix the action items and link the commits from the postmortem

Done when the postmortem reads like one from a real team, and the same failure now pages you earlier or cannot happen.

## Capstone task

The finished lab, as evidence in the repository:

- [ ] A README with an architecture diagram and the one command that rebuilds the lab
- [ ] Ansible with an inventory and playbooks that build all the machines
- [ ] Hardening in code: SSH keys only, no root login, a firewall and one more layer (SELinux/AppArmor, fail2ban or automatic updates)
- [ ] Prometheus scraping the hosts and the app, with alert rules that have `for:` and a runbook link
- [ ] Scheduled backups and a dated restore drill with the measured time
- [ ] A non-root container image with a health check, run by Compose or Kubernetes
- [ ] A CI/CD workflow that tests and deploys on push
- [ ] Runbooks and at least one postmortem
- [ ] The lab ran for 30 days, and an alert reached your phone at least once

### Check it

Download [verify-homelab.sh](/labs/verify-homelab.sh) and read it before running it. It reads your repository and starts nothing. It needs Python 3 with PyYAML.

```bash
bash verify-homelab.sh ~/homelab
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE hl PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the task only you can judge: tick it yourself.

## Showing it to employers

- **On your CV**, one line under Projects: *"Built and operate a three-server homelab (Ubuntu, AlmaLinux), rebuilt from Ansible in one command, monitored with Prometheus and Grafana, with tested backups (restore in N minutes) and CI/CD deployment from GitHub."* Use your real numbers.
- **Pin the repository** on your GitHub profile. Put screenshots of the dashboard and of an alert on your phone in the README.
- **In interviews**, tell the postmortem: what broke, how you found out, what you changed. It answers "tell me about a time something went wrong" better than any course certificate.
- **Keep it running.** A lab with commits from last week beats a perfect one abandoned a year ago.
