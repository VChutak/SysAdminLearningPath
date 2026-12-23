---
title: "Purple Teaming & Detection Testing"
parent: "[[S13 - Offensive Basics for Defenders]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "purple team"
  - "adversary emulation"
  - "Atomic Red Team"
  - "detection coverage"
  - "telemetry gap"
tags: [security, purple-team, detection-engineering, mitre-attack, atomic-red-team, coverage]
category: Security Roadmap
verified: 2026-12-23
---

# Purple Teaming & Detection Testing

**Parent:** [[S13 - Offensive Basics for Defenders]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> The point of learning offensive techniques as a defender is this note: run a technique, see whether your detections notice, and fix what they miss. This is purple teaming. You will run nine harmless technique tests against web01, grade them against the S07 detection rules, write rules for the gaps worth closing, and find the most instructive kind of miss: a detection rule that exists and is correct, and still never fires.

> [!abstract] What you will be able to do after this note
> - Explain purple teaming and how it differs from red teaming and from replaying recorded data
> - Write a safe technique test: harmless action, the same traces as the real technique, cleanup
> - Run tests, grade detections per technique, and report coverage honestly
> - Classify each miss: no rule, wrong rule, telemetry gap, or an accepted gap
> - Turn purple-team results into regression tests for your detections

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA CySA+ (CS0-003)** | 1.4 threat intelligence and ATT&CK; 2.0 detection improvement |
> | **CompTIA Security+ (SY0-701)** | 4.4 security monitoring; 5.5 assessments and exercises |
> | **GIAC GCIH / Blue Team Level 1** | Detection validation (later) |

---

## 1. What Purple Teaming Is

> [!model] Mental model: sparring with the coach watching
> A red team exercise is a real fight: you find out afterwards whether you won. Purple teaming is sparring: one punch at a time, the coach stops after each and asks "did you see that coming? Why not?"

Red and blue work together, technique by technique: the red side performs a technique; the blue side checks whether telemetry recorded it, whether a rule fired, and whether an analyst would have understood the alert; gaps are fixed on the spot and the technique is run again. The output is not a list of findings about the target, but **improved detections** and an honest **coverage map** of the techniques you can and cannot see.

It complements the other ways of testing detections ([[Velociraptor & Detection Testing]]): replaying recorded attack data in CI is cheap and repeatable; single-technique tests like these check live telemetry end to end; full adversary emulation (MITRE Caldera, or a red team running a threat actor's known playbook) checks whether the pieces add up. You need all three at different frequencies.

Which techniques to test first? The ones your threat intelligence says your attackers use ([[Attack Lifecycle & MITRE ATT&CK]]), and the ones your incidents and pentests showed.

**Practice:**
- [ ] Explain in two sentences how a purple team session differs from a red team exercise
- [ ] Pick five ATT&CK techniques relevant to a small company's Linux servers and justify the choice

---

## 2. Writing Safe Tests

> [!model] Mental model: a fire drill with real smoke, no fire
> The test must leave exactly the traces the real technique leaves (so detections are honestly tested) and do no harm (so you can run it anywhere, any time).

Each test in `lab/purple/atomics/` is a small YAML file: an ID, the ATT&CK technique, the user it runs as, the command, and the cleanup. The design rules:

- **Same traces, no payload**: a cron file that runs `/bin/true`; an SSH key whose private half is deleted the moment it is created; a SUID bit on a copy of `true`; a base64 string that decodes to `echo purple-test`
- **Documentation addresses** for anything network-related (203.0.113.0/24 never answers), so nothing leaves the lab
- **Always a cleanup**, run after grading so it cannot be mistaken for the test
- **Labelled**: names and comments like `purple-test`, so anyone finding an artefact knows what it is

This is the same model as Red Canary's **Atomic Red Team**, an open library of over a thousand such tests mapped to ATT&CK, with prerequisites and cleanup for each. On real systems, use only tests you have read, on approved test machines, announced to the SOC.

**Practice:**
- [ ] Read all nine files in `atomics/` and check each one against the four rules
- [ ] Write a tenth test for T1053.003 that uses a user crontab instead of `/etc/cron.d`, with its cleanup

---

## 3. Running and Grading

> [!model] Mental model: a stopwatch for each punch
> Each test gets a time window; an alert inside the window counts for that test. Without windows you cannot tell which punch was seen.

```bash
python3 purple.py --list
python3 purple.py
```

`purple.py` runs the tests a few seconds apart, records each test's start on web01's clock, waits 20 seconds for the sensor and osquery, runs the S07 rules (and any in `rules/`) over the telemetry, credits each alert to the window it falls in, then runs the cleanups. Results go to `out/coverage.json`.

The first run: **4 of 9 detected** (cron file, SUID bit, download on an unusual port, systemd unit). Building the grader produced a lesson of its own: the first version credited the cron alert to the previous test, because osquery stamps file events to the whole second while the windows started at millisecond precision. A file written at 11.6 seconds was recorded as 11.000, before its own window opened. Grading tools need the same care as detections.

Look at what the detections mean, not only the count: the download was caught only because it went to port 8443 (`edr-lnx-007` ignores 80 and 443), so the same download over HTTPS would be missed. A "detected" verdict can depend on a detail the attacker chooses.

**Practice:**
- [ ] Run `python3 purple.py` on a fresh lab and compare your result with 4/9
- [ ] Change P08 to use port 443 and run it alone: `python3 purple.py P08`

---

## 4. Four Kinds of Miss

> [!model] Mental model: the smoke detector that stayed silent
> Was there no detector in that room, was it the wrong kind, was the battery flat, or did you decide that room did not need one?

Every miss belongs to one of four classes, and each has a different fix:

| Miss | Lab example | Fix |
| :--- | :--- | :--- |
| **No rule** | P05 local account, P07 decoded command | Write one in `rules/` (worked answers in `solutions/`) |
| **Wrong rule** | (a rule that looks at the wrong field or path) | Fix and re-test; S07's "break a rule on purpose" exercise |
| **Telemetry gap** | P04 SSH key: rule `edr-lnx-103` exists and is right | Fix the data source, not the rule |
| **Accepted gap** | P01, P02 discovery commands | Document it; cover with hunting and correlation instead |

The **telemetry gap** is the one to understand. `osq-seen.sh authorized_keys` shows that osquery's scheduled `authorized_keys` query saw the key appear and disappear every time, but the real-time `file_events` watch (which the rule reads) recorded nothing. The cause: osquery expands wildcard watch paths like `/home/%/.ssh/%%` when it loads its configuration, and alice had no `.ssh` directory then. Restarting osquery after the directory existed made the rule fire; `--config_refresh` did not help when tested. A durable fix is a rule on the scheduled query's results, which saw every change (30 seconds later). Without testing, this rule would have sat in the repository looking like coverage.

After adding the two rules, the second run detected **6 of 9**. The three misses are now understood and documented, which is worth more than a higher number nobody can explain.

**Practice:**
- [ ] Run `./osq-seen.sh authorized_keys` and explain each line
- [ ] Classify each miss in your own run into the four classes

---

## 5. From Session to Process

> [!model] Mental model: tests that run every night
> A purple session finds gaps once. Turning its tests into automated checks keeps them closed when someone changes a rule, an agent version or a configuration.

- **Regression tests**: every fixed gap becomes a test that runs on a schedule (or in CI against a test host); a detection that stops firing is a broken detection, found before an incident finds it ([[Detection-as-Code & Tuning]])
- **Coverage map**: record results per technique (`out/coverage.json`) and show them as an ATT&CK Navigator layer ([[ATT&CK Coverage & Risk-Based Alerting]]). Mark "tested and detected", "tested and missed", "not tested": an untested rule is a hope, not coverage
- **Alert quality**: a rule that fires is not enough. Is the severity right, are the fields an analyst needs present, does it fire once instead of fifty times?
- **Time to detect**: from action to alert; for ransomware, minutes matter
- **Re-test after change**: new EDR agent, new log pipeline, new OS release; the P04 gap shows how a small change in timing or configuration silences a correct rule

Purple teaming is also an excellent interview story: "I ran nine techniques, found 4 detected, closed two gaps, found a telemetry gap behind a correct rule, and documented what I accepted and why."

**Practice:**
- [ ] Turn `out/coverage.json` into a short table for a manager: technique, result, next step
- [ ] Describe how you would run `purple.py` every night and what should happen when coverage drops

---

## 6. What You Will Stumble Upon at Work

- **Vendor coverage claims** ("we cover 90% of ATT&CK"): ask which techniques were tested on your telemetry, with which procedures
- **MITRE ATT&CK Evaluations**: public tests of EDR products against emulated threat actors; useful for comparisons, not a replacement for testing your configuration
- **Breach and attack simulation (BAS)** products that run tests continuously: the same idea as `purple.py`, at scale
- **Detections nobody has seen fire**: common, and the first thing a purple session finds

---

## Read the Output

Real output from the `lab/purple/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 purple.py --list`
> ```text
> P01  T1082      alice  System information discovery
> P02  T1087.001  alice  Local account discovery
> P03  T1053.003  root   Cron job created
> P04  T1098.004  alice  SSH key added to authorized_keys
> P05  T1136.001  root   Local account created
> P06  T1548.001  root   SUID bit set on a copy of a harmless program
> P07  T1059.004  alice  Base64-decoded command piped to a shell
> P08  T1105      alice  File download with curl to a temporary directory
> P09  T1543.002  root   Systemd service created
> ```
> > [!note]- What it means
> > The test plan: nine techniques across discovery, persistence, privilege escalation, execution and command-and-control, each mapped to an ATT&CK ID and run as the user an attacker would plausibly have at that stage (alice for discovery and user persistence, root for system changes). Each one is harmless and has a cleanup; together they ask "which steps of a typical Linux intrusion would we see?"

> [!output] `python3 purple.py`: first run, S07 rules only
> ```text
> P01  T1082      MISSED    System information discovery
> P02  T1087.001  MISSED    Local account discovery
> P03  T1053.003  DETECTED  edr-lnx-101 Cron file created or changed
> P04  T1098.004  MISSED    SSH key added to authorized_keys
> P05  T1136.001  MISSED    Local account created
> P06  T1548.001  DETECTED  edr-lnx-004 SUID or SGID bit set with chmod
> P07  T1059.004  MISSED    Base64-decoded command piped to a shell
> P08  T1105      DETECTED  edr-lnx-007 Outgoing connection to a public address on an unusual port
> P09  T1543.002  DETECTED  edr-lnx-102 systemd unit created in /etc/systemd/system
>
> coverage: 4/9 techniques detected; cleanup done
> ```
> > [!note]- What it means
> > Four techniques detected, each naming the rule that fired. The misses are different in kind: P05 and P07 have no rule at all; P01 and P02 are everyday commands no sensible rule alerts on alone; P04 is the surprise, because a rule for authorized_keys exists. Also note P08 was caught only because of its port (8443), not because downloads are detected.

> [!output] `python3 purple.py`: after copying `solutions/account-created.yml` and `solutions/base64-decode.yml` into `rules/`
> ```text
> P01  T1082      MISSED    System information discovery
> P02  T1087.001  MISSED    Local account discovery
> P03  T1053.003  DETECTED  edr-lnx-101 Cron file created or changed
> P04  T1098.004  MISSED    SSH key added to authorized_keys
> P05  T1136.001  DETECTED  purple-lnx-201 Local account created
> P06  T1548.001  DETECTED  edr-lnx-004 SUID or SGID bit set with chmod
> P07  T1059.004  DETECTED  purple-lnx-202 Base64 decoding on the command line
> P08  T1105      DETECTED  edr-lnx-007 Outgoing connection to a public address on an unusual port
> P09  T1543.002  DETECTED  edr-lnx-102 systemd unit created in /etc/systemd/system
>
> coverage: 6/9 techniques detected; cleanup done
> ```
> > [!note]- What it means
> > The two new rules closed the "no rule" gaps, and the re-run proves they work on live telemetry rather than on paper. The remaining misses are explained: P01 and P02 are accepted gaps (covered by hunting), P04 is a telemetry gap. Coverage rose from 4/9 to 6/9, and every number in the table can be defended.

> [!output] `./osq-seen.sh authorized_keys`
> ```text
> 05:21:26  authorized_keys  added    /home/alice/.ssh/authorized_keys
> 05:21:57  authorized_keys  removed  /home/alice/.ssh/authorized_keys
> 05:22:28  authorized_keys  added    /home/alice/.ssh/authorized_keys
> 05:22:59  authorized_keys  removed  /home/alice/.ssh/authorized_keys
> ```
> > [!note]- What it means
> > Proof that the data exists, but in a different source. osquery's scheduled `authorized_keys` query (every 30 seconds) saw the test key added and then removed by the cleanup, in both runs. There is no `file_events` line at all: the real-time watch the rule depends on never covered alice's new `.ssh` directory. The rule is correct; its input never arrived. Fix the telemetry, or write the rule against the source that works.

---

## Self-Check Questions

> [!question]- 1. What does a purple team session produce that a red team report does not?
> Improved, re-tested detections and a coverage map, built jointly technique by technique.

> [!question]- 2. Name the four design rules for a safe technique test.
> Same traces without a payload, documentation addresses for network actions, always a cleanup, clearly labelled.

> [!question]- 3. Why does each test need its own time window?
> To attribute each alert to the technique that caused it.

> [!question]- 4. Why did the first grader credit the cron alert to the wrong test?
> osquery stamps file events to the whole second, while windows started at millisecond precision; the event fell before its window opened.

> [!question]- 5. Why is "P08 detected" weaker than it looks?
> The rule caught the unusual port, not the download; the same download over 443 would be missed.

> [!question]- 6. What are the four classes of miss?
> No rule, wrong rule, telemetry gap, accepted gap.

> [!question]- 7. What caused the P04 telemetry gap?
> osquery expanded the wildcard watch path at config load, before alice's .ssh directory existed, so file_events never watched it.

> [!question]- 8. How did you prove it was telemetry, not the rule?
> osq-seen.sh showed the scheduled authorized_keys query recorded the changes while file_events recorded nothing; after restarting osquery the rule fired.

> [!question]- 9. Why are discovery commands an accepted gap rather than a rule?
> They are routine admin commands; alerting on them alone would bury analysts; they are covered by correlation and hunting.

> [!question]- 10. What turns a purple session into lasting value?
> Regression tests on a schedule, a coverage map marking tested versus untested, and re-testing after changes.

---

## Quick Cheat Sheet

| Goal | Command or rule |
| :--- | :--- |
| List the tests | `python3 purple.py --list` |
| Run all tests, grade, clean up | `python3 purple.py` |
| Run some tests | `python3 purple.py P04 P08` |
| Results | `out/coverage.json` |
| Add a detection | YAML in `rules/` (same format as S07) |
| Rule silent: rule or data? | `./osq-seen.sh PATTERN` |
| Miss classes | No rule, wrong rule, telemetry gap, accepted gap |
| Test library | Atomic Red Team; emulation with MITRE Caldera |

---

## Connections

- **Parent:** [[S13 - Offensive Basics for Defenders]]
- **Previous:** [[Privilege Escalation Paths & How to Close Them]]
- **Related:** [[Velociraptor & Detection Testing]], [[Detection-as-Code & Tuning]], [[ATT&CK Coverage & Risk-Based Alerting]], [[Attack Lifecycle & MITRE ATT&CK]], [[How EDR Works]], [[Hunting Persistence on Linux & Windows]]
