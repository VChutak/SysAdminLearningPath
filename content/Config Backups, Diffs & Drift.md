---
title: "Config Backups, Diffs & Drift"
parent: "[[N05 - Reading Network Device Configs]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "config drift"
  - "network config backup"
  - "Oxidized"
  - "RANCID"
  - "golden config"
  - "intended config"
  - "source of truth"
tags: [networking, backup, git, diff, drift, change-management]
category: Networking Roadmap
verified: 2026-12-23
---

# Config Backups, Diffs & Drift

**Parent:** [[N05 - Reading Network Device Configs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> A switch dies and the replacement arrives tomorrow: can you give it the old config? A branch lost connectivity last night: what changed? Someone "fixed" a router during an outage six months ago: is that fix still there, and does anyone know? Backups in git answer the first question, diffs answer the second, and drift checks answer the third. In the lab, two live routers run OSPF, and a script makes the kinds of by-hand changes that cause real outages. You find each one by comparing configs.

> [!abstract] What you will be able to do after this note
> - Back up device configs into git automatically, and explain what Oxidized and RANCID do
> - Read a unified diff of two configs, and normalise configs so diffs show only real changes
> - Explain the source of truth, intended config and drift
> - Find drift, and decide whether to put the device back or update the intended config
> - Tell unsaved changes from saved ones, and why both matter after a reboot
> - Fit config changes into change management: plan, backup, change, check, record

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 6.1 how automation changes network management, 6.6 configuration management tools |
> | **CompTIA Network+ (N10-009)** | 1.8 infrastructure as code: configuration drift and compliance, source control; 3.1 change management, production, backup and baseline (golden) configs |
> | **CompTIA Security+ (SY0-701)** | 1.3 change management, 4.1 secure baselines |

---

## 1. Why Network Configs Need Backups

> [!model] Mental model: the device is a copy; the backup is the original
> Treat the device as the place where the config happens to run today. Hardware fails, is stolen, or is replaced. The config in the backup is what you will need to rebuild it.

Network devices are easy to forget in a backup plan ([[21 - Backup & Recovery]]): they have no disks you back up, and they "just work" for years. When one dies, the config is the only part that cannot be bought. Reasons to back up, in the order you will need them:

1. **Replacement**: the vendor ships a new switch (RMA); you paste the config and it is back in minutes instead of a day
2. **What changed?**: after an outage, the diff between yesterday's and today's backup is often the whole answer
3. **Rollback**: put back a known good version after a failed change
4. **Audit and compliance**: show who changed what and when, and that every device follows the baseline
5. **Documentation**: the backup is the most accurate description of the network you have

Backups must be **automatic**, because nobody remembers to run them by hand before a quick change at 6 PM. And they must be **off the device**: a config saved only in the router's flash dies with the router.

**Practice:**
- [ ] For a network you know (work, home, the lab), list every device whose config you could not rebuild from memory
- [ ] Write down where each of those configs is stored today, if anywhere

---

## 2. Backups in Git

> [!model] Mental model: a camera that takes a photo only when something moved
> Every night the backup job reads every device's config. If nothing changed, it does nothing. If something changed, it commits the new version, and git keeps the whole history with dates and diffs.

The pattern is the same in every tool: log in over SSH, run `show running-config` (or the platform's equivalent), remove lines that change on their own (timestamps, uptime counters), save each device to its own file, and commit if anything differs.

The lab's `backup.sh` is that pattern in twenty lines:

```text
$ ./backup.sh
cd1f1a8 backup 2026-12-23T09:43Z
 r1.conf | 32 ++++++++++++++++++++++++++++++++
 r2.conf | 32 ++++++++++++++++++++++++++++++++
 2 files changed, 64 insertions(+)

$ ./backup.sh            # after some changes on the routers
9cffeb8 backup 2026-12-23T09:43Z
 r1.conf | 3 +--
 r2.conf | 2 ++
 2 files changed, 3 insertions(+), 2 deletions(-)
```

The second commit already tells you a lot: both routers changed, three lines on r1 and two on r2. `./backup.sh diff` shows the lines, and `./backup.sh log` the history.

Tools that do this for real networks:

| Tool | What it is |
| :--- | :--- |
| **Oxidized** | The common open-source choice: supports over 130 platforms, stores in git, has a web UI, can trigger a backup when a device logs a config change |
| **RANCID** | The older classic (Perl and CVS or git), still running in many networks |
| **Vendor managers** | Cisco Catalyst Center, Juniper Mist, MikroTik's The Dude, UniFi, Meraki: back up their own devices |
| **Ansible** | A playbook with `ios_command` or the `backup` option of `ios_config`; see [[Network Automation - Netmiko, Ansible, NETCONF & RESTCONF]] |

Things to get right:

- **A read-only account** for the backup tool, with SSH keys, and the device limiting which commands it may run (TACACS+ command authorisation, or a JunOS login class)
- **Secrets**: the backups contain password hashes and keys. Keep the repository private, limit access, and use the tool's options to remove secret lines (Oxidized can) when the backups are shared more widely
- **Alerts on failure**: a backup job that has silently failed for three months is the usual discovery after a hardware failure
- **A restore test**: once, paste a backup into a lab device or a spare to see that it works

**Practice:**
- [ ] Run `./backup.sh`, make a change on r1 by hand, run it again, and read `./backup.sh diff`
- [ ] Explain why the backup account should not be able to change the config
- [ ] Read the Oxidized documentation's list of supported models, and find the devices you have worked with

---

## 3. Reading and Normalising Diffs

> [!model] Mental model: a diff is a before-and-after photo with the changes circled
> Lines starting with `-` were in the first file and are gone; lines starting with `+` are new. Lines with a space are unchanged context, shown so you know where you are.

A unified diff (`diff -u`, `git diff`):

```text
--- intended/r1.conf
+++ r1 running-config
@@ -6,12 +6,11 @@
 interface eth-r2
  description link to r2
- ip ospf cost 10
+ ip ospf cost 200
```

- The `---` and `+++` lines name the two sides. Always check which is which: "intended versus running" and "running versus intended" give opposite signs.
- `@@ -6,12 +6,11 @@` is a hunk header: from line 6, 12 lines on the left became 11 on the right.
- A changed line appears as a `-` and a `+` pair.
- The context lines (`interface eth-r2`) tell you which section a change is in. That matters in network configs, where `ip ospf cost 200` means nothing without its interface.

Before comparing, **normalise** both sides so the diff shows only real changes:

- Remove lines that change on their own: `! Last configuration change at ...`, `ntp clock-period`, uptime and build banners
- Remove meaningless lines: `!`, empty lines
- Use the device's own output on both sides when possible. The lab's intended configs are written in the exact form FRRouting prints. A file written by hand in another order would differ everywhere, and you would miss the one line that matters.

For configs with sections, a line-based diff can mislead: if two interfaces have the same line and one loses it, the diff may show the wrong interface as context. Section-aware tools (ciscoconfparse2's diff, `show | compare` on JunOS, Batfish for whole networks) compare by section instead.

**Practice:**
- [ ] Run `diff -u` on two copies of a config where you changed one line, then swap the files and compare
- [ ] Find in `drift.sh` how the lab normalises the configs before comparing
- [ ] Explain why `! Last configuration change at` must be removed before a nightly diff

---

## 4. Drift: Intended Versus Running

> [!model] Mental model: the plan and the building
> The intended config is the architect's plan; the running config is the building as it stands. Drift is every place where someone moved a wall without updating the plan. Sooner or later someone works from the plan, and the wall is not where they expect.

In a managed network, every device has an **intended config**: the config it should have, stored in git as files, or generated from templates and data (a "source of truth" such as NetBox or a YAML file). The running config should equal it. **Drift** is any difference. It comes from:

- Changes during outages, made in a hurry and never written down
- Tests that were never undone ("let me raise the cost to see if the backup path works")
- Colleagues tidying up something they think is unused
- A vendor's engineer, a firmware upgrade that changes defaults, or a device replaced with a slightly different config

The lab's `drift.sh` compares each router's running config with `intended/`. `hand-change.sh` makes three changes of the kinds above, and the diff finds all three (see the first output card). Finding the drift is the easy part. For each difference, you then decide:

| Decision | When | How |
| :--- | :--- | :--- |
| **Put the device back** | the change was a mistake or a leftover | push the intended config (`change.py`, Ansible), or `reset.sh` in the lab |
| **Adopt the change** | the change was right, but not recorded | update `intended/` in git, with a commit message saying why |
| **Ask first** | you do not know why it is there | find who made it (logs, TACACS+ accounting, the change calendar) |

Never revert drift you do not understand. The static route on r2 looks like a leftover, but it could be holding up a link someone forgot to document. Ask, then decide.

The goal is a network where drift is rare and found in hours, not months: changes only through the automation, a drift check every night, and an alert when it finds something.

**Practice:**
- [ ] Run `./hand-change.sh 1`, `2` and `3`, then `./drift.sh`, and write one line per difference: what changed, which risk it brings, and your decision
- [ ] Run `./reach.sh` and explain why everything still works despite the drift
- [ ] Explain which of the three changes would cause an outage on a real network, and when

---

## 5. Saved, Unsaved and Restarts

> [!model] Mental model: a document with and without Ctrl+S
> The running config is the document on screen. The saved config is the file on disk. A power cut keeps only the file.

There are three configs on every device, and they can all differ:

- **intended** (in git): what it should be
- **saved** (startup config, or `/etc/frr/rN/frr.conf` in the lab): what it will be after a restart
- **running**: what it is now

Two of the lab's hand-changes were saved, and one was not. `unsaved.sh` compares running and saved, and finds the static route on r2 that was added but never saved. After `./restart.sh r2`, the route is gone and r2 matches its intended config again.

That sounds like a happy ending, and it can be the opposite. If the unsaved change was a needed fix, it disappears at the next power cut, months later, and nobody remembers it. And a saved change that was never tested may break the network at the next reboot, during an upgrade, at the worst moment. So after every change:

1. Check that it works
2. Save it (`write memory`, `commit`)
3. Update the intended config in git
4. Let the backup job record it

**Practice:**
- [ ] Run `./unsaved.sh r1` and `./unsaved.sh r2` after the hand-changes, and explain the difference
- [ ] Run `./restart.sh r2`, then `./drift.sh r2`, and explain the result
- [ ] Write the four steps above as a checklist for your own changes

---

## 6. Changes Under Change Management

The lab's tools fit into the change process most companies use (see also [[Incident Response & Runbooks]]):

| Step | Network work |
| :--- | :--- |
| Plan | the exact config lines, the devices, the expected effect, and how you will check it |
| Approve | a colleague reviews the lines (a pull request on `intended/` is ideal) |
| Before | take a backup; note the current state (`show ip ospf neighbor`, `show ip route`, a ping) |
| Change | with a safety net: `commit confirmed`, `reload in`, Safe Mode |
| Check | the same commands as before, and compare |
| Record | save, update git, close the change with the evidence |
| Roll back | the plan from step 1, if the check fails |

**Practice:**
- [ ] Write a change plan for removing the static route on r2, following the table

---

## 7. What You Will Stumble Upon at Work

- **A backup job that has failed for months**, discovered when a switch dies: monitor the job, not only the devices
- **"Nothing changed"**, said after every outage: the backup diff often shows otherwise
- **A config in git that nobody updates**, so every device has drift and the drift report is ignored: fix the process before adding more tools
- **Backups in a file share open to the whole company**, with type 7 passwords inside: treat backups as secrets

---

## Read the Output

Real output from the `lab/netcfg/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./drift.sh` after `./hand-change.sh 1`, `2` and `3`
> ```text
> --- intended/r1.conf
> +++ r1 running-config
>  interface eth-lan
>   description LAN 1 - office users
>   ip address 192.168.10.1/24
> - ip ospf passive
>  exit
>  interface eth-r2
>   description link to r2
>   ip address 10.40.12.1/30
> - ip ospf cost 10
> + ip ospf cost 200
> --- intended/r2.conf
> +++ r2 running-config
>  service integrated-vtysh-config
> +ip route 192.168.10.0/24 10.40.12.1
> ```
> > [!note]- What it means
> > Three differences from the intended configs. On r1, OSPF is no longer passive on the LAN, so r1 sends hellos to the users' network, where any device could become a neighbour and inject routes; and the cost to r2 was raised from 10 to 200, which would push traffic onto any backup path. On r2, a static route to LAN 1 was added. Each line is valid on its own; only the comparison with the plan shows them.

> [!output] `ssh -F /var/lab/ssh_config r2 'show ip route 192.168.10.0/24'`
> ```text
> Routing entry for 192.168.10.0/24
>   Known via "static", distance 1, metric 0, best
>   * 10.40.12.1, via eth-r1, weight 1
> Routing entry for 192.168.10.0/24
>   Known via "ospf", distance 110, metric 20
>     10.40.12.1, via eth-r1, weight 1
> ```
> > [!note]- What it means
> > r2 knows two routes to LAN 1 and uses the static one (`best`), because a static route's administrative distance (1) beats OSPF's (110). Today both point the same way, so nothing seems wrong. If the link fails and OSPF finds another path, r2 keeps sending LAN 1's traffic to the dead link, because a static route does not follow the network. This is why a forgotten static route causes an outage only on the day you need redundancy.

> [!output] `ip netns exec r1 vtysh -N r1 -c 'show ip ospf interface eth-lan'` after the hand-changes
> ```text
> eth-lan is up
>   Internet Address 192.168.10.1/24, Broadcast 192.168.10.255, Area 0.0.0.0
>   Router ID 10.255.0.1, Network Type BROADCAST, Cost: 10
>   Transmit Delay is 1 sec, State Waiting, Priority 1
>   Timer intervals configured, Hello 10s, Dead 40s, Wait 40s, Retransmit 5
>     Hello due in 2.786s
>   Neighbor Count is 0, Adjacent neighbor count is 0
> ```
> > [!note]- What it means
> > OSPF is now active on the users' LAN: it sends a hello every 10 seconds ("Hello due in") and is waiting to elect a designated router. A passive interface would say so and send nothing. No neighbour has appeared yet, but any device on the LAN running OSPF with area 0 could become one and announce routes. The colleague's "tidy-up" opened a hole that only the drift check showed.

> [!output] `./unsaved.sh r2` after the hand-changes
> ```text
> --- r2 saved (/etc/frr/r2/frr.conf)
> +++ r2 running
>  hostname r2
>  log syslog informational
>  service integrated-vtysh-config
> +ip route 192.168.10.0/24 10.40.12.1
>  interface eth-lan
> ```
> > [!note]- What it means
> > The static route on r2 is in the running config but not in the saved one: it was added and never saved. `./restart.sh r2` brings r2 back without it. If this route had been a needed fix, a power cut would have removed it silently. Here it is drift, so the restart happens to clean it up, but the right fix is to remove it on purpose and record that.

---

## Self-Check Questions

> [!question]- 1. Why must network config backups be automatic and off the device?
> Nobody runs them by hand before every change, and a backup on the device dies with it.

> [!question]- 2. What does Oxidized do?
> Logs in to network devices, fetches their configs and stores them in git, committing when something changes.

> [!question]- 3. What does a `-` line in a diff of intended against running mean?
> The line is in the intended config but missing from the device.

> [!question]- 4. Why normalise configs before diffing them?
> To remove lines that change on their own, so the diff shows only real changes.

> [!question]- 5. What is configuration drift?
> A difference between a device's running config and its intended config.

> [!question]- 6. Name three causes of drift.
> Changes during outages, tests never undone, and tidying up by someone who did not know why a line was there.

> [!question]- 7. What are the two ways to resolve drift?
> Put the device back to the intended config, or update the intended config to adopt the change.

> [!question]- 8. Why does a static route win over an OSPF route to the same prefix?
> Its administrative distance is lower (1 against 110).

> [!question]- 9. What happens to an unsaved change after a restart?
> It is lost; the device starts from its saved config.

> [!question]- 10. Why are config backups sensitive?
> They contain password hashes, keys and SNMP communities, some of them reversible.

---

## Quick Cheat Sheet

| Goal | Tool | Lab |
| :--- | :--- | :--- |
| Back up configs to git | Oxidized, RANCID, Ansible | `./backup.sh`, `./backup.sh log`, `./backup.sh diff` |
| Find drift | diff against intended, compliance reports | `./drift.sh` |
| Find unsaved changes | IOS `show archive config differences`, JunOS `show \| compare` | `./unsaved.sh r1` |
| Restart from the saved config | reload | `./restart.sh r2` |
| Put everything back | push the intended config | `./reset.sh` |

---

## Connections

- **Parent:** [[N05 - Reading Network Device Configs]]
- **Previous:** [[JunOS, MikroTik & pfSense Configs]]
- **Next:** [[Network Automation - Netmiko, Ansible, NETCONF & RESTCONF]]
- **Related:** [[Git for Sysadmins]], [[21 - Backup & Recovery]], [[OSPF in Practice]], [[D10 - GitOps and Deployment Strategies]]
