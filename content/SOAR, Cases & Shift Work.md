---
title: "SOAR, Cases & Shift Work"
parent: "[[S06 - SOC Operations]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "SOAR"
  - "SOC playbook"
  - "case management"
  - "MTTD"
  - "MTTR"
  - "shift handover"
tags: [security, soc, soar, metrics]
category: Security Roadmap
verified: 2026-12-22
---

# SOAR, Cases & Shift Work

**Parent:** [[S06 - SOC Operations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> A SOC is a team working in shifts through a queue that never empties. Three things keep it working: automation for the steps that are the same every time (SOAR), cases written so the next person can act without asking, and metrics that show where the time goes. Get them wrong and analysts burn out closing the same false positive every night.

> [!abstract] What you will be able to do after this note
> - Explain what SOAR automates, and which actions must stay with a person
> - Read and change a playbook that enriches, scores and decides
> - Write a case and an escalation that another analyst can act on
> - Hand over a shift without losing open work
> - Calculate and interpret MTTD, MTTA, MTTC and MTTR, and spot what averages hide

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | Incident response domain: documentation and playbooks |
> | **CompTIA CySA+ (CS0-003)** | 2.x Incident response, 4.x Reporting and communication, metrics |
> | **Microsoft SC-200** | Sentinel automation rules and playbooks (Logic Apps) |

---

## 1. What SOAR Automates

> [!model] Mental model: a junior colleague who never tires and never decides
> The playbook gathers facts, fills in the case and calls people, every time, in seconds. It does not decide to take a production server offline; it puts the button in front of someone who can.

SOAR (security orchestration, automation and response) platforms run **playbooks**: workflows triggered by an alert. Products: Splunk SOAR, Microsoft Sentinel playbooks (Logic Apps) and automation rules, Google SecOps SOAR, Palo Alto Cortex XSOAR, Tines, Torq, and open-source Shuffle and TheHive with Cortex.

Good candidates for automation:

- **Enrichment**: asset, user, intel, sightings (everything in [[Enrichment & Threat Intelligence]])
- **Deduplication and grouping**: twenty alerts on one host become one case
- **Routine closure**: known benign patterns with a documented exception
- **Notifications and tickets**: paging on-call, opening a ticket for IT
- **Low-risk containment** with clear rules: blocking a known-bad hash, purging a confirmed phishing email

Keep with a person: isolating hosts, disabling accounts, blocking IPs that might be shared, anything that can stop the business, and every verdict on a new kind of alert. An automated response an attacker can trigger is also a weapon: fake alerts could make your SOAR disable the CEO's account.

`lab/soc/playbook.py` takes the four risk alerts from S05 and does the automatable part:

```text
CASE-0003  WORKSTATION6
    enrich: asset Finance workstation, criticality medium
    enrich: 1 remote logons, 2 outbound connections to 2 addresses, 1 intel matches
    score: risk 100 + criticality medium + 1 intel matches -> high
    decide: 3 automatic actions, 3 need a person
```

```text
Queue, most severe first:
  critical  CASE-0004  MORDORDC      2 decisions waiting
  high      CASE-0001  WORKSTATION5  5 decisions waiting
  high      CASE-0002  WORKSTATION5  0 decisions waiting
  high      CASE-0003  WORKSTATION6  3 decisions waiting
```

The WORKSTATION6 alert scored only 100 in S05, the lowest of the four; the intel match lifts it to high. The DCSync on the domain controller becomes critical from the asset's criticality alone.

**Practice:**
- [ ] Run `python3 ../siem/risk.py --json > alerts.json && python3 playbook.py alerts.json` and read all four cases in `cases/`
- [ ] Change the scoring so any intel match on a high-confidence indicator makes the case critical, and rerun

---

## 2. When the Playbook Is Wrong

> [!model] Mental model: a checklist only covers what its author thought of
> A playbook is code written from past cases. A case it was not written for passes through silently, looking finished.

Look at CASE-0002 in the queue: **0 decisions waiting**. It is the credential-dumping alert on WORKSTATION5 (comsvcs MiniDump and four suspicious reads of LSASS memory, score 250). The playbook proposes containment only for intel matches and remote logons, and this alert had neither, so it asks nobody to do anything. An LSASS dump means every credential on that machine must be treated as stolen: the most urgent case in the queue looks like the quietest.

Playbooks need the same care as detection rules ([[Detection-as-Code & Tuning]]): kept in version control, reviewed, tested against past cases, and changed after every case they handled badly. Analysts must still read cases with no proposed actions instead of trusting an empty list.

**Practice:**
- [ ] Add a rule to `playbook.py`: alerts with the `credential-access` tactic propose resetting the credentials of every account that logged on to the host, and escalation to L2
- [ ] Write a test: a saved `alerts.json` and the decisions you expect for each case

---

## 3. Writing Cases

> [!model] Mental model: a hospital handover chart
> The next doctor must be able to treat the patient from the chart alone: what was found, what was given, what is pending. "Patient seen, looks OK" is malpractice.

The playbook writes the skeleton; the analyst completes it. CASE-0003 as generated:

```text
## Timeline (UTC)
2020-09-20 16:16:56  ALERT RULE  PowerShell With Encoded Command and Hidden Window (+50)
2020-09-20 16:16:58  LOGON       type 3 pgustavo from 172.18.39.5 (WORKSTATION5)
2020-09-20 16:16:58  ALERT RULE  Service Installed That Runs a Shell (+50)
2020-09-20 16:17:01  CONNECTION  powershell.exe -> 10.10.10.5:80  [INTEL: Empire C2 server seen in an earlier incident]

## Needs an analyst decision
- [ ] isolate WORKSTATION6 with the EDR (C2 contact with a known server)
- [ ] block 10.10.10.5 at the proxy and firewall
- [ ] check with the owner of account pgustavo whether the logon from 172.18.39.5 (WORKSTATION5) was them; reset the password if not
```

A complete case has:

1. **Summary in two sentences**: what happened and the verdict. Written last, placed first.
2. **Scope**: affected hosts, accounts, data, and how you know.
3. **Timeline** in UTC with the evidence for each line.
4. **Indicators**, defanged, with where each was seen.
5. **Actions taken**, by whom, when; **actions pending**, with an owner.
6. **What you could not check** and why (no logs, no access).
7. **Verdict and reasoning**; for false positives, the tuning request.

Write facts and their source ("4624 at 16:16:58 shows..."), mark assumptions as assumptions, and keep personal opinions about users out: cases can end up in HR processes and court.

**Escalation** to L2 or incident response follows the same order in a few lines, plus the decision you need from them and by when. In a real incident, the case becomes the start of the incident record ([[Incident Response & Runbooks]], [[Incident Command & On-Call]]).

**Practice:**
- [ ] Complete CASE-0003 with a summary, scope (including WORKSTATION5), indicators and verdict
- [ ] Rewrite this weak note into a useful one: "PowerShell alert on WS6, looked into it, seems bad, sent to L2"

---

## 4. Shifts and Handover

> [!model] Mental model: a relay race
> Races are lost at the baton change. The work of a whole shift is wasted if the next shift does not know which cases are half done.

SOCs that cover 24/7 run shifts (8-hour, 12-hour, or follow-the-sun across countries). A **handover** at every change, written and ideally spoken:

- Open cases: state, next step, owner, deadline
- Ongoing incidents and who is leading them
- Containment in place that needs follow-up (an isolated host waiting for IT, a temporary block that expires)
- Noisy rules or broken log sources noticed during the shift
- Anything the next shift should watch for (a campaign in progress, a planned change that will cause alerts)

Write it in the case system or a shared handover document, never only in chat.

**Practice:**
- [ ] Write the handover for the four lab cases as if your shift ended now
- [ ] List three things that commonly get lost at a handover and how the template above prevents each

---

## 5. Metrics and What They Hide

> [!model] Mental model: a speedometer and a map
> Response times tell you how fast you go. They do not tell you whether you are going the right way, and a driver judged only on speed will cut corners.

Time metrics, each measured from a timestamp in the case:

| Metric | From | To | Tells you |
| :--- | :--- | :--- | :--- |
| MTTD (detect) | first malicious event | alert | how good detection is |
| MTTA (acknowledge) | alert | analyst starts | queue load and staffing |
| MTTC (contain) | alert | containment | how fast damage stops |
| MTTR (respond or resolve) | alert | case closed | total effort (definitions vary: always say which) |

`lab/soc/metrics.py` on a made-up month of 18 cases (`context/cases-month.csv`):

```text
MTTD  first event -> alert (TP)    median   24 min   p90    7.5 h   n=4
MTTA  alert -> acknowledged        median   13 min   p90   55 min   n=18
MTTA  between 00:00 and 06:00      median   54 min   p90   55 min   n=8
MTTA  between 06:00 and 24:00      median    8 min   p90   15 min   n=10
MTTC  alert -> contained (TP)      median   36 min   p90   55 min   n=4
MTTR  alert -> closed              median   67 min   p90   19.5 h   n=18
```

Read past the headline: overall MTTA of 13 minutes hides a night shift that takes 54 minutes. And the night queue is mostly one thing:

```text
False positives by rule (tune these first):
    7 of 7   Suspicious Access to LSASS Memory
```

Seven nights, the same rule, the same false positive around 03:00, all handled by the same analyst. One tuning change (a filter with an owner and expiry, as in S05) removes 39% of the month's cases and most of the night work. Use **medians and percentiles** rather than averages (one 19-hour case distorts a mean), always state **n** (four true positives is too few for confident trends), and remember that metrics change behaviour: a team judged on MTTR alone learns to close cases fast, not well. Pair time metrics with quality reviews and false-negative findings from tests and hunts.

**Practice:**
- [ ] Remove the seven LSASS false positives from the CSV (as if tuned) and rerun `metrics.py`: what happens to night MTTA and total workload?
- [ ] Explain why MTTD's p90 of 7.5 hours comes from a single case, and what you would check about it

---

## 6. ITIL, Service Desks and Burnout

> [!model] Mental model: two kinds of emergency service
> IT incidents are about restoring service; security incidents are about stopping an adversary. Sometimes they are the same event, and the two teams must know each other's process.

Many SOCs sit inside IT organisations run on **ITIL**: incidents, problems, changes and service requests in a ticketing system (ServiceNow, Jira Service Management, TOPdesk). For a SOC analyst that means:

- An ITIL **incident** (something broken) is not automatically a security incident, and a security incident is handled confidentially, often outside the general queue, because the attacker may read the ticket system.
- Containment actions on production systems usually go through **change management**, with an emergency-change path agreed in advance so the SOC is not waiting for a weekly board.
- Recurring false positives are a **problem** record: fix the cause (tune the rule, fix the log source), not the symptom every night.
- Service desk staff are often the first to hear about phishing and odd account behaviour; give them a simple way to escalate to the SOC.

**Burnout** is the occupational illness of SOCs: monotonous queues, night shifts, and the fear of missing the one real attack. What helps: tuning noise away instead of accepting it, automating the repetitive steps, rotating tasks (triage, hunting, detection work), fair shift patterns, and blameless reviews of misses ([[Blameless Postmortems]]). When you interview for a SOC job, ask about alert volume per analyst, the false-positive rate and how often rules are tuned.

**Practice:**
- [ ] Write the emergency-change request you would need to isolate WORKSTATION6 in an ITIL organisation
- [ ] Prepare three questions about workload and tooling to ask at a SOC job interview

---

## 7. What You Will Stumble Upon at Work

- **Case systems**: the SIEM's own (Sentinel incidents, Splunk ES notables), TheHive, or ServiceNow Security Incident Response.
- **Playbooks you inherit** that nobody understands: read them before trusting them, and keep notes on what each step really does.
- **SLA targets in MSSP contracts**: for example "critical alerts acknowledged in 15 minutes". Know them; they decide what you do first.
- **Monthly SOC reports** to management with the metrics above: be ready to explain a number, not just show it.
- **Automation rules that closed real alerts**: in every postmortem of a missed attack, check whether a suppression or auto-close rule was involved.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The playbook's queue:
> ```text
>   critical  CASE-0004  MORDORDC      2 decisions waiting
>   high      CASE-0001  WORKSTATION5  5 decisions waiting
>   high      CASE-0002  WORKSTATION5  0 decisions waiting
>   high      CASE-0003  WORKSTATION6  3 decisions waiting
> ```
> > [!note]- What it means
> > The domain controller case is first because the asset is critical. CASE-0002 is the LSASS credential dump, yet it asks for no decisions: the playbook has no rule for credential theft. An empty list of actions is not "nothing to do"; it is a gap in the playbook, and the case needs a person to read it.

> [!output] The playbook's steps for WORKSTATION6:
> ```text
>     enrich: 1 remote logons, 2 outbound connections to 2 addresses, 1 intel matches
>     score: risk 100 + criticality medium + 1 intel matches -> high
>     decide: 3 automatic actions, 3 need a person
> ```
> > [!note]- What it means
> > Enrichment found one remote logon into the host and one outbound destination on the intel list. That match raised a medium-criticality, low-score alert to high severity. The playbook did the safe actions itself (open the case, attach evidence, notify) and left the three that can disrupt the business, isolation, blocking and password reset, to a person.

> [!output] Acknowledgement times by time of day:
> ```text
> MTTA  alert -> acknowledged        median   13 min   p90   55 min   n=18
> MTTA  between 00:00 and 06:00      median   54 min   p90   55 min   n=8
> MTTA  between 06:00 and 24:00      median    8 min   p90   15 min   n=10
> ```
> > [!note]- What it means
> > The overall median looks healthy, but night alerts wait almost an hour against eight minutes by day. Nearly half the cases arrive at night, when fewer people work. Splitting a metric by shift, severity or rule shows what the headline number averages away.

> [!output] False positives in the month:
> ```text
> Verdicts:
>     8  false positive
>     6  benign true positive
>     4  true positive
> False positives by rule (tune these first):
>     7 of 7   Suspicious Access to LSASS Memory
> ```
> > [!note]- What it means
> > Only 4 of 18 cases were attacks. One rule produced every one of its seven cases as a false positive, almost all of the month's FPs and most of the night work. Tuning that rule is the single most valuable change for this SOC; the benign true positives are candidates for documented exceptions.

---

## Self-Check Questions

> [!question]- 1. What does SOAR stand for, and what is it good at?
> Security orchestration, automation and response; it runs playbooks that enrich, group, notify and take safe routine actions in seconds.

> [!question]- 2. Which actions should stay with a person?
> Isolating hosts, disabling accounts, blocking possibly shared addresses, anything that can stop the business, and verdicts on new kinds of alerts.

> [!question]- 3. Why can automated response be dangerous beyond mistakes?
> An attacker who can trigger alerts could make the SOAR take disruptive actions for them.

> [!question]- 4. Why did CASE-0002 get no proposed actions?
> The playbook had rules only for intel matches and remote logons; it had none for credential theft.

> [!question]- 5. What belongs at the top of a case?
> A two-sentence summary: what happened and the verdict.

> [!question]- 6. What must a shift handover cover?
> Open cases with next steps and owners, ongoing incidents, containment needing follow-up, broken or noisy sources, and things to watch.

> [!question]- 7. What is the difference between MTTD and MTTA?
> MTTD runs from the first malicious event to the alert (detection); MTTA from the alert to an analyst starting work (response).

> [!question]- 8. Why use medians and percentiles instead of averages?
> A few very long cases distort the mean; medians show the typical case and percentiles the bad ones.

> [!question]- 9. Why handle security incidents outside the general ticket queue?
> They are confidential, and an attacker inside the network may be able to read the ticket system.

> [!question]- 10. What reduces SOC burnout most directly?
> Tuning away noisy rules and automating repetitive steps, along with fair shifts and varied work.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Alerts as data | `python3 ../siem/risk.py --json > alerts.json` |
| Run the playbook | `python3 playbook.py alerts.json` (cases in `cases/`) |
| Metrics | `python3 metrics.py context/cases-month.csv` |
| Automate | enrichment, grouping, notification, documented closures |
| Never automate blindly | isolation, account disable, shared-IP blocks |
| Case order | summary, scope, timeline, indicators, actions, gaps, verdict |
| Metrics | MTTD, MTTA, MTTC, MTTR: medians, p90, n, split by shift and rule |

---

## Connections

- **Parent:** [[S06 - SOC Operations]]
- **Previous:** [[Phishing Analysis]]
- **Related:** [[Incident Response & Runbooks]], [[Incident Command & On-Call]], [[Blameless Postmortems]], [[Detection-as-Code & Tuning]]
