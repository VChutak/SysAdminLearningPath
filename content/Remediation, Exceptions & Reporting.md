---
title: "Remediation, Exceptions & Reporting"
parent: "[[S08 - Vulnerability Management]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "vulnerability remediation"
  - "risk acceptance"
  - "compensating controls"
  - "vulnerability metrics"
tags: [security, vulnerability-management, patching, exceptions, metrics, reporting]
category: Security Roadmap
verified: 2026-12-23
---

# Remediation, Exceptions & Reporting

**Parent:** [[S08 - Vulnerability Management]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> A prioritised list fixes nothing by itself. This note is about the part that does: choosing how to fix each item, proving the fix worked, writing down the cases you decided not to fix (and why), and reporting progress in a way that management can act on. It is also where the sysadmin and the security analyst meet: most fixes are carried out by the people who run the systems.

> [!abstract] What you will be able to do after this note
> - Choose between patching, rebuilding, upgrading, mitigating, removing and accepting, for a given finding
> - Verify a fix properly: new version installed, running processes restarted, rescan clean
> - Write an exception with a reason, an approver, compensating controls and an expiry date
> - Handle end-of-life systems
> - Report coverage, deadlines met and remaining risk instead of raw finding counts

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.3 remediation, compensating controls, exceptions, validation; 5.2 risk management |
> | **CompTIA CySA+ (CS0-003)** | 2.5 vulnerability response and handling, 4.1 reporting and metrics |

---

## 1. Ways to Fix

> [!model] Mental model: a leaking pipe
> You can replace the pipe (patch), replace the whole bathroom (rebuild or upgrade), turn off the water to that room (mitigate), remove the room (decommission), or put a bucket under it and check it weekly (accept with a control). Replacing the pipe is usually best, but not always possible today.

| Option | When | Lab example |
| :--- | :--- | :--- |
| Patch in place | A fixed package exists, the host is long-lived | `apt-get upgrade libnghttp2-14` on a Debian 10 VM, if a fix existed |
| Rebuild from a new image | Containers and immutable servers: never patch a running container | `WWW_IMAGE=httpd:2.4 docker compose up -d www` |
| Upgrade the OS or major version | End of life, or fixes only in a newer major version | Debian 10 to 12 or 13 on app, cache and db |
| Mitigate | No fix yet, or the fix needs a window: turn off the feature, restrict access, block at a proxy | Remove `mod_http2`, firewall the bastion to the VPN range |
| Remove | Nobody needs it | oldtest, after finding an owner who agrees |
| Accept | Not reachable, or the risk is lower than the cost, with approval | gnutls on www (below) |

Patching at scale is the [[Patch Management]] and [[Rolling Updates & Running Ansible at Scale]] material: rings (test, then a small group, then everyone), maintenance windows agreed with owners, automatic security updates where the service can take them, and live kernel patching where reboots are hard.

**Practice:**
- [ ] For each of the two P1s on www, write which option you would use and why
- [ ] For the app server (Debian 10, 277 findings), write the steps of an OS upgrade plan, including how you would test it

---

## 2. Verify the Fix

> [!model] Mental model: the mechanic's test drive
> A mechanic who replaces the brakes and hands back the keys without a test drive has not finished. "I ran the update" is the part in the workshop; the test drive is proving the old part is gone and the new one is working.

Three checks:

1. **The new version is installed**: the package manager or the image tag says so.
2. **The running process uses it**: a library upgrade does nothing until every program that loaded the old library restarts. `needs-restarting -s` (RHEL family), `needrestart` (Debian, Ubuntu), or `lsof | grep DEL` list processes still holding deleted (replaced) files; a kernel fix needs a reboot or a live patch (`needs-restarting -r`, `/var/run/reboot-required`).
3. **The scan agrees**: rescan the host, and check the network view too. In the lab, `./scan.sh www` and `./discover.sh` after the rebuild show the new OS and Apache 2.4.72.

Close the ticket only when the rescan confirms it. Rescans also catch the opposite problem: the fix that introduced something new.

**Practice:**
- [ ] Upgrade www, then run `./scan.sh www` and `docker compose exec scanner nmap -sV -p80 10.77.0.10`; record before and after
- [ ] On a Linux VM, upgrade `openssl` and use `needrestart` or `needs-restarting -s` to list the services that still need a restart

---

## 3. Exceptions and Compensating Controls

> [!model] Mental model: a signed permission slip with a date
> "We decided not to fix this" is fine. "Someone decided, nobody remembers why, and it never comes back for review" is how breaches happen. An exception is a permission slip: who signed it, why, what protects you meanwhile, and when it runs out.

The lab's `exceptions.csv` has one field per question:

```text
host,cve,status,reason,approved_by,expires
cache,CVE-2022-0543,not_affected,Redis built from source in the official image; the bug is in Debian's Lua packaging only,orders-team lead,2027-06-30
```

Two kinds of exception:

- **Not affected** (a false positive): the vulnerable code is not present or not reachable. The evidence goes in the reason. In formal terms this is a **VEX** statement (Vulnerability Exploitability eXchange: `not_affected` with a justification such as `vulnerable_code_not_present`), which vendors now publish alongside SBOMs; see [[SBOMs & Fast Impact Checks]].
- **Risk accepted**: the vulnerability is real, but fixing it now costs more than the risk, or is impossible. This needs an owner with the authority to accept risk (not the analyst), and usually **compensating controls**: network isolation, extra monitoring, a WAF rule, disabling the feature.

Every exception has an expiry date. `prioritise.py` leaves an exception out only until it expires, then the finding counts again, so every decision comes back for review. Exceptions without dates become permanent by accident.

**Practice:**
- [ ] Write the exception for the gnutls P2 on www (status, evidence, approver, expiry), using the output card below as evidence
- [ ] Set the Redis exception's expiry to yesterday, run `prioritise.py`, and see it come back

---

## 4. End-of-Life Systems

> [!model] Mental model: a car the manufacturer stopped making parts for
> You can keep driving it, but every new fault is one you cannot fix with an official part. At some point the question is no longer "how do we repair it" but "when do we replace it".

Four of the lab's five servers run Debian 10, whose long-term support ended in June 2024. Trivy marks them "end of life", and most of their open findings will never get a fix: 73 of www's 260 findings before the upgrade had status `affected`, `will_not_fix` or `fix_deferred`.

Options, in order of preference:

1. **Upgrade** to a supported release. Plan it like a project: test, migrate, cut over.
2. **Paid extended support** (Freexian ELTS for Debian, Ubuntu Pro for Ubuntu, Red Hat ELS) buys time with security fixes for a fee.
3. **Isolate**: restrict network access to the minimum, monitor closely, and record it as an accepted risk with a deadline for the upgrade.

Know the end-of-life dates of everything you run (endoflife.date is a good free reference). Include them in the inventory, and start upgrade projects a year before the date, not after.

**Practice:**
- [ ] Look up the end-of-life dates of the OS versions you run at home and at work, and of Python, PostgreSQL and Redis
- [ ] Write the risk acceptance you would need if db had to stay on Debian 10 for six more months, including compensating controls

---

## 5. Metrics and Reporting

> [!model] Mental model: a hospital's statistics
> A hospital is not judged by how many sick people walked in (that depends on the season), but by how quickly it treats them and how many it saves. Vulnerability counts depend on the season too: new CVEs arrive every day. Report what you control.

Useful numbers:

| Metric | Question it answers |
| :--- | :--- |
| **Coverage**: assets in the inventory, and assets scanned in the last 7 days | Are we looking everywhere? |
| **SLA compliance**: percentage of fixes done within their tier deadline | Do we keep our promises? |
| **Mean time to remediate** per tier | How fast are we, and is it improving? |
| **Open by tier and age**, especially P1 and P2 past deadline | What is overdue right now? |
| **End-of-life assets** | What can no longer be fixed? |
| **Exceptions**: count, and those expiring soon | How much risk have we accepted, and is it reviewed? |

Raw finding counts make a bad metric: they rise when you add scan coverage (good) or upgrade an image (as the lab showed), and fall when a scanner stops working (bad). `report.py` prints the numbers above from the lab's files.

For management, translate: "two internet-facing servers have vulnerabilities that criminals are actively using; fix in progress, done by Friday" is a report. "1,530 vulnerabilities, 108 critical" is noise.

**Practice:**
- [ ] Run `python3 report.py` before and after the www upgrade, and write the three-sentence summary you would send to a manager
- [ ] Decide which two metrics you would put on a dashboard for the IT director, and why

---

## 6. What You Will Stumble Upon at Work

- **The patch that broke production** and made an owner refuse all patching. Rings, tests and a rollback plan rebuild trust; forcing patches does not.
- **"It's behind the firewall"** as a reason not to fix. Internal exposure is real once an attacker has one foothold; it is a reason for a later deadline, not for no deadline.
- **Tickets bounced between teams**: the finding is in a base image owned by platform, the service owned by the application team. Map ownership in the inventory before the argument starts.
- **Exceptions spreadsheets** with hundreds of rows and no expiry dates, discovered during an audit.
- **Change management**: most fixes need a change ticket. P1 fixes usually go through an emergency change process; know how it works before you need it.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./scan.sh www` (after `WWW_IMAGE=httpd:2.4 docker compose up -d www`)
> ```text
> www      debian 13.8                      366 findings   C=1 H=73 M=134 L=138 U=20
> ```
> > [!note]- What it means
> > The rebuild worked: Debian 13.8 instead of end-of-life Debian 10.10, and one critical instead of 23. But there are more findings than before (366 versus 260). Newer releases ship newer packages with their own recently reported CVEs, many of which the distribution has rated low or not yet fixed. Judging the fix by the count would call it a failure; judging it by tiers (both P1s gone) shows it was the right fix.

> [!output] `jq` over the www scan before and after the upgrade
> ```text
> 260 findings: 187 with a fixed version, status: affected=40 fix_deferred=6 fixed=187 will_not_fix=27
> 366 findings: 0 with a fixed version, status: affected=357 fix_deferred=9
> ```
> > [!note]- What it means
> > Before: 187 findings had a fixed package available and were simply not installed: a patching problem. 73 more would never be fixed in Debian 10. After: none of the 366 has a fix available; they are open in Debian itself, and the only action is to wait for updates and install them promptly. "Fixable now" is a much better measure of the team's work than the total.

> [!output] Which Apache files load gnutls, and is that module enabled?
> ```text
> /usr/local/apache2/modules/mod_md.so
> 0
> ```
> > [!note]- What it means
> > The command ran `ldd` on the httpd binary and every module, printing those linked to gnutls, then counted `LoadModule md_module` lines in the config. Only `mod_md` (automatic certificates with ACME) uses gnutls, through libcurl, and it is not loaded (0). The web server never uses gnutls, so the BEAST finding is not reachable through the website. That is the evidence for a "not affected" exception, with an expiry date in case someone enables `mod_md` later.

> [!output] `python3 report.py` (before the www upgrade)
> ```text
> Coverage
>   hosts on the network        6
>   in the inventory            5 of 6  (83%)
>   scanned with an agent       5 of 6  (83%)
>   end-of-life OS              4: app (debian 10.5), cache (debian 10.4), db (debian 10.3), www (debian 10.10)
>
> Open fixes (host/package groups)
>   P1     2   deadline 7 days
>   P2    13   deadline 30 days
>   P3    87   deadline 90 days
>   P4   199   next patch cycle
>
> Exceptions expiring within 60 days
>   none
> ```
> > [!note]- What it means
> > The management view: one host in six is unknown and unscanned, four of five known servers run an OS that gets no more security fixes, and two fixes are due this week. The message to send is about the unknown host, the two P1s and an OS upgrade project, not about 1,530 findings. After the www upgrade the end-of-life count drops to three, P1 to zero and P2 to one.

---

## Self-Check Questions

> [!question]- 1. Name four ways to deal with a vulnerability besides patching in place.
> Rebuild from a new image, upgrade the OS or major version, mitigate (disable, restrict, block), remove the system, or accept the risk.

> [!question]- 2. Why should you not patch a running container?
> Containers are rebuilt from images; changes inside a running container are lost on restart and the image stays vulnerable.

> [!question]- 3. Why can a library upgrade leave a system vulnerable?
> Running processes keep the old library in memory until they restart.

> [!question]- 4. What does `needs-restarting -r` tell you?
> Whether the system needs a reboot to use updated core packages such as the kernel.

> [!question]- 5. What is the difference between "not affected" and "risk accepted"?
> Not affected: the vulnerability does not apply (false positive). Risk accepted: it applies, but a decision was made not to fix it yet.

> [!question]- 6. What must every exception have?
> A reason with evidence, an approver with authority, compensating controls if the risk is real, and an expiry date.

> [!question]- 7. What is a compensating control?
> A measure that reduces the risk when the fix cannot be applied, such as isolation, monitoring or disabling a feature.

> [!question]- 8. What are the options for an end-of-life OS?
> Upgrade, buy extended support, or isolate and accept the risk until an upgrade date.

> [!question]- 9. Why is the total number of findings a poor metric?
> It changes with scan coverage, image changes and new CVEs, not with how well the team fixes things.

> [!question]- 10. What is SLA compliance in vulnerability management?
> The percentage of fixes completed within the deadline of their tier.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Rebuild www on a new image | `WWW_IMAGE=httpd:2.4 docker compose up -d www` |
| Rescan and check the banner | `./scan.sh www && ./discover.sh` |
| Processes using deleted libraries | `needrestart` (Debian), `needs-restarting -s` (RHEL), `lsof \| grep DEL` |
| Reboot needed? | `needs-restarting -r`, `ls /var/run/reboot-required` |
| What links a library | `ldd FILE \| grep LIB` |
| Monthly numbers | `python3 report.py` |

---

## Connections

- **Parent:** [[S08 - Vulnerability Management]]
- **Previous:** [[Prioritising Vulnerabilities - CVSS, EPSS & KEV]]
- **Next:** [[SBOMs & Fast Impact Checks]]
- **Related:** [[Patch Management]], [[Rolling Updates & Running Ansible at Scale]], [[Windows Hardening & Patching]], [[Vulnerability Triage & Scan Gates]]
