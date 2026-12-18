---
title: "Incident Response & Runbooks"
parent: "[[20 - Monitoring & Observability]]"
status: sub-node
difficulty: easy
aliases:
  - "Incident Response and Runbooks"
  - "Incident_Response_and_Runbooks"
tags: [devops, linux, troubleshooting, incident-response, runbooks, process, oncall]
category: Linux Roadmap
verified: 2026-12-17
---

# Incident Response & Runbooks

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node
> Every other note under [[15 - Troubleshooting]] — [[ICMP]], [[netstat & ss|netstat]], [[ping]], [[Packet Analysis]], [[sar, sysstat & tuned|Sysstat and Tuning]] — is a *tool*. This note is the *process* that decides which tool to reach for, when, and in what order, during an actual production incident at 3am — and, just as importantly, what to do *after* the incident is over so the same failure doesn't recur. This is arguably the single most important practical skill in real sysadmin/devops work, and it's almost entirely absent from certification syllabi, which focus on individual commands rather than the judgment connecting them.

---

## 1. Why This Is a Distinct Skill From Knowing the Tools

> [!model] Mental model: stabilise first, explain later, and write it down
> During an incident, knowing the tools is not enough: you need an order of work. Stabilise (stop the damage), triage (how big, who is affected), ask **what changed** (most incidents follow a change), fix or roll back, and verify. A runbook captures that order for one known failure so the next person, at 3 a.m., does not have to rediscover it.

Knowing `tcpdump`, `sar`, and `journalctl` individually doesn't automatically make someone good at incident response — the actual hard part is **triage under uncertainty and time pressure**: deciding, within the first two minutes of an alert firing, whether this is a disk-full problem, a network partition, a bad deploy, or a dependency outage, *before* spending twenty minutes running the wrong diagnostic commands down an unrelated path. Experienced sysadmins aren't faster at typing commands — they're faster at correctly guessing which command to run *first*, based on pattern recognition built from having seen the same handful of failure shapes recur many times before.

---

## 2. A Practical Incident-Response Flow

```
Detect → Triage (scope & severity) → Stabilize → Diagnose root cause → Communicate → Resolve → Postmortem
```

| Phase | Core question | Typical real action |
| :--- | :--- | :--- |
| **Detect** | How did we learn about this? | An alert fired (see [[Monitoring]]), a user/customer reported it, or someone noticed during routine checking |
| **Triage** | How bad is it, and who/what is actually affected? | Is this one server or the whole fleet? One customer or everyone? Degraded or fully down? |
| **Stabilize** | Can we restore service *now*, even without understanding why yet? | Restart the service, fail over to a standby, roll back a recent deploy — buying time, not necessarily fixing the underlying cause |
| **Diagnose** | What actually caused this? | This is where [[ICMP]], [[Packet Analysis]], `journalctl`, [[sar, sysstat & tuned\|Sysstat and Tuning]] and the rest of this roadmap's toolset get applied directly |
| **Communicate** | Who needs to know, and what do they need to hear? | Status updates to stakeholders/users — kept honest and current, not overly technical or falsely reassuring |
| **Resolve** | Confirm the actual fix is in place and the incident is genuinely over, not just quiet for the moment | Verify metrics/logs have actually returned to normal, not just that the loudest symptom stopped |
| **Postmortem** | What do we change so this doesn't happen again? | Section 6 below — the step most commonly skipped under time pressure, and the one with the most lasting value |

> [!tip] Stabilize before you fully understand — and that's not a failure
> A very common novice mistake is insisting on fully understanding root cause *before* taking any action to restore service — in a real incident with users actively affected, restarting a hung service or rolling back a bad deploy to restore availability immediately, and investigating the actual root cause calmly afterward with service already restored, is almost always the better sequence. The two goals (restore service now / understand what happened) are legitimately separate, and conflating them under pressure is one of the most common ways an incident drags on longer than it needed to.

---

## 3. Triage: The "Is This Big or Small" Decision Tree

Before touching any diagnostic tool, the very first, cheapest question to answer is **scope**:

```bash
# Is it just this one host, or everything?
ping <another healthy host on the same network>

# Is a specific service down, or the whole machine unreachable?
ssh <the affected host>              # if this fails too, the problem is likely host/network-level, not app-level

# Is this new, or has it been slowly building?
sar -u -f /var/log/sa/sa$(date +%d --date yesterday)   # check yesterday's baseline, see Sysstat and Tuning
```
This scoping step directly determines which later tool actually makes sense to reach for — a single-host problem points toward [[sar, sysstat & tuned|Sysstat and Tuning]]/`journalctl`/process-level investigation on that one machine; an everything-is-down scenario points toward [[IP Routing]]/[[netstat & ss|netstat]]/upstream dependency investigation instead. Skipping this scoping step and immediately diving into deep packet capture on one server, when the real problem is actually a fleet-wide upstream DNS failure, is a common, avoidable waste of exactly the time an incident doesn't have to spare.

**Practice:**

- [ ] Practice the Section 3 scoping flow against a deliberately-broken test VM before reaching for any deeper diagnostic tool

---

## 4. Matching Symptoms to Tools — A Quick-Reference Map

| Symptom | Reach for | Covered in |
| :--- | :--- | :--- |
| "Can't reach the host at all" | `ping`, `traceroute`/`mtr` | [[ping]], [[Traceroute]] |
| "Connections are refused/hanging on a specific port" | `ss`/`netstat`, then `tcpdump` | [[netstat & ss\|netstat]], [[Packet Analysis]] |
| "The server/VM is slow, but reachable" | `sar`, `top`, `iostat` | [[sar, sysstat & tuned\|Sysstat and Tuning]], [[Analyzing Disk Performance]] |
| "A service crashed or won't start" | `journalctl -u <service>`, `systemctl status` | [[System Logging\|System Logging (rsyslog, journald)]] |
| "It was fine, then broke right after a change" | Check deploy/config history first, before any live diagnostics | Section 5 |
| "Intermittent, hard to reproduce" | `sar` historical data, correlate against logs by timestamp | [[sar, sysstat & tuned\|Sysstat and Tuning]], [[Centralized Logging]] |
| "Disk-related slowness specifically" | `iostat`, `iotop`, `fio` | [[Analyzing Disk Performance]] |
| "Security-relevant — who did what" | `auditd`, `ausearch` | [[Auditd\|Auditing with auditd]] |

---

## 5. "What Changed?" — The Single Highest-Value Triage Question

> [!tip] Before running any deep diagnostic tool, ask this first
> The overwhelming majority of real production incidents correlate with *some* recent change — a deploy, a config edit, a dependency version bump, an automated patch (see [[Patch Management]]), a certificate quietly expiring (see [[TLS Certificates|TLS Certificates (openssl, certbot)]]), a cloud-init or Terraform-applied infrastructure change (see [[cloud-init & Images]], [[Terraform Intro|Infrastructure as Code: Terraform Intro]]). Checking "what changed recently, and does the timing line up with when this started" is frequently a faster, higher-signal path to root cause than methodically working through every individual diagnostic tool from scratch — this is precisely *why* configuration being version-controlled (git history, Terraform state, Ansible playbook commits) pays off directly during an incident, not just during normal day-to-day development.

---

## 6. Runbooks — Capturing Institutional Knowledge Before It's Needed

A **runbook** is a written, step-by-step procedure for responding to a *specific, previously-identified* failure scenario — written calmly in advance, so that during an actual 3am incident nobody has to reconstruct the correct response from memory under pressure.

```markdown
# Runbook: Disk Usage Alert on /var

## Symptoms
- Monitoring alert: disk usage on /var exceeds 90%
- Possible secondary symptom: service failing to write logs, database writes failing

## Immediate Triage
1. `df -h /var` — confirm actual current usage
2. `du -sh /var/log/* | sort -rh | head -10` — identify what's consuming space

## Common Causes (in order of likelihood)
1. Log rotation failed or was misconfigured — check `logrotate` status (see Log Rotation)
2. A runaway process writing excessive logs — check for recent error loops in that service
3. Old kernel versions accumulated under /boot (less common, but a known RHEL/Ubuntu pattern)

## Resolution Steps
1. If logs: compress/archive or safely delete oldest rotated logs (NEVER delete an actively-open log file a process still has a handle on without first restarting that process)
2. If kernel accumulation: `package-cleanup --oldkernels` (RHEL) / `apt autoremove` (Ubuntu)
3. Confirm usage has dropped below alert threshold

## Escalation
If usage is still climbing after the above, escalate to <team/person> — possible application-level bug generating excessive logs
```
A good runbook isn't a substitute for understanding the underlying tools — it's a fast, reliable *starting point* for a known, recurring scenario, freeing up the responder's attention for whatever's actually novel about this specific occurrence, rather than re-deriving the entire standard response from scratch every single time an extremely common, already-seen-before scenario recurs.

---

## 7. The Postmortem — The Step Most Often Skipped, and the Most Valuable

> [!note] Blameless postmortems
> The standard, modern best practice is an explicitly **blameless** postmortem — focused entirely on *what* happened and *what systemic change* prevents recurrence, never on *who* to blame for an individual mistake. This isn't just a nicety — it has a direct practical payoff: a culture that punishes individuals for incidents actively discourages honest reporting of near-misses and root causes, which means the same failure mode recurs later because nobody felt safe describing exactly what actually went wrong the first time.

A real postmortem document typically covers:
- **Timeline** — exactly what happened, in order, with timestamps (this is precisely why [[Centralized Logging]] and consistent, synchronized clocks across hosts — see [[Time, Hostname & Locale]] — matter so much; reconstructing an accurate timeline after the fact is much harder without them)
- **Impact** — who/what was actually affected, and for how long
- **Root cause** — the actual underlying reason, not just the immediate trigger (a disk filling up is a trigger; a log rotation config that silently stopped working weeks earlier is often the actual root cause)
- **Action items** — concrete, assigned, trackable follow-ups (fix the specific gap, add a specific new alert, update the specific runbook) — ideally with an owner and a deadline, since an action item with neither tends to quietly never get done

---

> [!lab] Lab `incident-triage`: Handle an incident, then write it up
> The shop on `http://localhost:8095/` is failing. Find out why, restore it without losing orders, and make sure the cause cannot come back. Then write `/root/incident/postmortem.md` (Summary, Timeline with times, Root cause, Resolution, Action items as `- [ ]`) and `/root/incident/runbook.md` (Symptoms, Immediate Triage, Common Causes, Resolution Steps with the commands, Escalation).
>
> ```bash
> lab setup incident-triage
> lab shell
> lab check incident-triage
> ```
>
> - [ ] Lab `incident-triage` passed

**Practice:**

- [ ] Write a short, blameless postmortem for a real incident (even a minor, personal one) including a timeline and at least one concrete action item

## 8. What You Will Actually Encounter at Work

- **Being on an on-call rotation for the first time**, often with a stack of existing runbooks and little else — the practical skill here is reading and trusting the runbook for a known scenario, while recognizing quickly when the actual symptoms *don't* match any existing runbook and genuine fresh diagnosis (reaching for the tool-matching table in Section 4) is needed instead.
- **An incident resolved itself before anyone fully understood why** ("it just started working again"). Resisting the temptation to close the ticket and move on without at least a basic root-cause attempt — an unexplained resolution is frequently just a problem that will recur, not a problem that's actually gone.
- **A postmortem action item list that never gets actioned** because nobody owns it after the meeting ends — a very common, real organizational failure mode, and part of why assigning clear, individual ownership (not "the team" collectively) to each action item specifically matters.
- **Writing the very first runbook for a recurring incident type** after the second or third time the same failure happens — this is usually the right moment to actually write it down, rather than waiting for a "someday" cleanup effort that tends to never arrive on its own.
- **A runbook that's gone stale** — referencing a tool, path, or process that's since changed — discovered, awkwardly, in the middle of an actual incident. Runbooks need periodic review just like any other documentation, not a "write once" treatment.

**Practice:**

- [ ] Write one real runbook for a failure scenario you've personally encountered or can reasonably anticipate on your own systems
- [ ] Review Section 4's symptom-to-tool table and confirm you can actually run each referenced command from memory
- [ ] Revisit an existing runbook (yours or a template) after a month and check whether anything in it has already gone stale

---

## 9. Advanced / Troubleshooting

- **Incident severity levels (SEV1/SEV2/SEV3, or similar)**: most organizations formalize severity into named tiers with different expected response times and escalation paths — worth recognizing this convention exists, even though exact definitions vary org to org.
- **Status pages and external communication**: larger-scale incidents often require a public-facing status page update, separate from internal incident coordination — a distinct communication skill from the technical diagnosis itself, and frequently the first thing non-technical stakeholders actually judge an incident response by.
- **Chaos engineering**: deliberately injecting controlled failures into a system (killing a service, introducing artificial network latency) specifically to validate that runbooks and monitoring/alerting actually work as expected *before* a real incident proves otherwise — a proactive extension of this note's reactive focus.
- **Correlating across the whole stack during diagnosis**: a mature incident response increasingly pulls together [[Centralized Logging]], [[Monitoring]]'s metrics, and distributed tracing (briefly mentioned in Centralized Logging's Advanced section) simultaneously, rather than checking each source in isolation — the practical payoff of having invested in that centralized tooling *before* an incident, not scrambling to set it up during one.
- **Automating the first triage steps**: some organizations script the Section 3 scoping checks into a single "incident bootstrap" command/alert-bot action that runs automatically the moment an alert fires, surfacing the scope answer to the responder immediately rather than requiring it to be typed out by hand under pressure every time.

---

## Self-Check Questions

> [!question]- 1. List the phases of the incident-response flow in order.
> Detect, triage (scope and severity), stabilise, diagnose the root cause, communicate, resolve, postmortem.

> [!question]- 2. Users are down and you don't know why yet. Is it wrong to restart the service or roll back before you understand the cause?
> No. Stabilising first restores service and buys time. Save what you need for diagnosis (logs, the deploy version, a copy of the broken config) and find the root cause afterwards.

> [!question]- 3. What is the first, cheapest triage question, and why does it come first?
> Scope: one host or many, one service or the whole machine, one user or everyone. The answer decides which tools make sense next (host-level tools for one box, routing, DNS or shared dependencies for everything at once).

> [!question]- 4. You can't SSH to the affected host either. What does that tell you?
> The problem is probably at the host or network level (host down, network path, firewall, sshd itself), not inside one application.

> [!question]- 5. Which single question has the highest value before you run any deep diagnostic tool?
> "What changed?" Most incidents follow a change: a deploy, a config edit, a package update, an expired certificate, a provisioning run. Check the change history first.

> [!question]- 6. Map each symptom to a first tool: host unreachable; port refused or hanging; slow but reachable; service won't start.
> `ping` / `mtr`; `ss -tlnp` then `tcpdump`; `sar`, `top`, `iostat`; `systemctl status` and `journalctl -u SERVICE`.

> [!question]- 7. How do you investigate an intermittent problem you can't reproduce on demand?
> Use history: `sar` data from the time it happened, correlated with the logs by timestamp (centralised logging and synchronised clocks make this possible).

> [!question]- 8. What is a runbook, and which sections does a good one have?
> A step-by-step procedure for one known failure, written calmly in advance. Sections: symptoms, immediate triage commands, common causes in order of likelihood, resolution steps, escalation.

> [!question]- 9. During a /var-full incident, why must you not just delete a large log file that a process still has open?
> The space is not freed until the process closes the file. Truncate it or restart the process (and check `lsof +L1` for deleted-but-open files).

> [!question]- 10. What does "blameless" mean in a postmortem, and why does it matter?
> It looks for the systemic change that prevents a repeat, not for a person to blame. Without blame, people report mistakes and near misses honestly, so the real causes surface.

> [!question]- 11. Distinguish the trigger from the root cause in a disk-full incident.
> The trigger is the disk filling up. The root cause is what let it happen, for example log rotation that silently stopped working weeks earlier.

> [!question]- 12. Why does every postmortem action item need a single named owner and a deadline?
> Items owned by "the team" with no date quietly never get done, so the same incident comes back.

> [!question]- 13. The incident "fixed itself". Can you close the ticket?
> Not without at least a basic root-cause attempt. An unexplained recovery usually means the problem will return.

---

## Quick Cheat Sheet

| Step | What to do |
| :--- | :--- |
| Scope | `ping` another host · `ssh` the host · is it one box, one service, everyone? |
| What changed | deploy history, `rpm -qa --last` / `/var/log/apt/history.log`, config management log, cert expiry |
| Stabilise | restart, fail over or roll back; keep logs and the broken config for later |
| Service down | `systemctl status SVC` · `journalctl -u SVC -b --since "-1h"` |
| Network | `ss -tlnp` · `mtr HOST` · `tcpdump -ni any port N` |
| Slow host | `top` · `sar -u` / `sar -q` · `iostat -xz 1` · `free -h` |
| Disk full | `df -h` · `du -xsh /var/* \| sort -rh \| head` · `lsof +L1` |
| Past baseline | `sar -u -f /var/log/sa/saDD` |
| Afterwards | blameless postmortem: timeline, impact, root cause, owned action items; update or write the runbook |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[sar, sysstat & tuned|Sysstat and Tuning]], [[Analyzing Disk Performance]], [[netstat & ss|netstat]], [[Packet Analysis]], [[Centralized Logging]], [[Auditd|Auditing with auditd]], [[Patch Management]], [[TLS Certificates|TLS Certificates (openssl, certbot)]]
