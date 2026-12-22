---
title: "Detection-as-Code & Tuning"
parent: "[[S05 - SIEM & Detection Engineering]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "detection as code"
  - "detection engineering"
  - "rule tuning"
  - "false positives"
  - "allow-list"
  - "detection testing"
tags: [security, siem, sigma, detection, ci, testing]
category: Security Roadmap
verified: 2026-12-22
---

# Detection-as-Code & Tuning

**Parent:** [[S05 - SIEM & Detection Engineering]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Detection-as-code treats rules like software: they live in Git, every change is reviewed, tests prove each rule fires on the attack it targets and stays quiet on known benign events, and a pipeline deploys them. Tuning is the work that follows: measuring how often a rule is wrong and narrowing it without making it blind. Together they separate a SIEM full of ignored alerts from one analysts trust.

> [!abstract] What you will be able to do after this note
> - Keep rules in Git with a test folder per rule and run the tests without a SIEM
> - Build test cases from real attack events and real false positives
> - Prove that the tests catch broken rules: missing filters, misspelled fields
> - Measure a rule's precision, and tune it with filters that have an owner and an expiry date
> - Describe a CI pipeline that validates, tests and converts rules on every pull request

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | SIEM domain: rule tuning, false positives |
> | **Microsoft SC-200** | Manage analytics rules, tune and automate in Sentinel |
> | **CompTIA CySA+ (CS0-003)** | 2.x Detection tuning, 4.x Reporting metrics |

---

## 1. Rules Are Code

> [!model] Mental model: a pull request for every alert
> Nobody changes a production server's firewall by clicking in a console without a record, and rules deserve the same: a rule decides what the SOC looks at at 3 a.m. In Git every change has an author, a reason, a reviewer and a way back.

A detection repository looks like the lab:

```text
lab/siem/
  rules/                          one Sigma rule per file, named by log source and behaviour
    proc_access_lsass_suspicious.yml
    win_security_dcsync.yml
    ...
  correlations/                   correlation rules that reference rules by id
  tests/
    proc_access_lsass_suspicious/
      match/1.json 2.json 3.json  real events the rule must fire on
      nomatch/fp-csrss.json ...   real false positives and benign look-alikes
  test_rules.py                   the test runner
  ci/detections.yml               the CI pipeline
```

| Practice | Why |
| :--- | :--- |
| One rule per file, stable `id` | Diffs are readable; the id survives renames and links alerts to rules |
| Pull request per change, with the reason | "Fired 40 times a day on the backup agent" is the documentation for the filter |
| Tests next to rules | A change that breaks a rule fails before it reaches production |
| `status` field | `experimental` rules go to a test queue, `stable` rules page someone |
| Conversion in CI | The SIEM receives generated queries; nobody edits them by hand |

Many SIEMs support this directly: Splunk apps and the Splunk REST API, Sentinel repositories (GitHub and Azure DevOps), Elastic's detection rules repository format and its `detection-rules` CLI, Google SecOps rules through its API, and Terraform providers for most of them.

**Practice:**
- [ ] Put `lab/siem` into its own Git repository and commit the rules
- [ ] Write the pull request description you would attach to the lsass rule's two filters

---

## 2. Testing Rules Without a SIEM

> [!model] Mental model: a unit test with known answers
> For each rule, keep a handful of events where you know the right answer: these must fire, these must not. Converting the rule to SQL and running it on those events in SQLite takes a fraction of a second, so the tests can run on every change, anywhere.

`test_rules.py` converts each rule with pySigma's SQLite backend and the same Sysmon and Windows pipelines the SIEM uses, loads each test event into an in-memory table and runs the query:

```python
backend = sqliteBackend(sysmon_pipeline() + windows_logsource_pipeline())
for rule in sorted((here / "rules").glob("*.yml")):
    sql = backend.convert(SigmaCollection.from_yaml(rule.read_text()))[0]
    for case in sorted((here / "tests" / rule.stem).glob("*/*.json")):
        want = case.parent.name == "match"
        got = runs(sql, json.loads(case.read_text()))   # True if the query returns the event
```

The test events came from the lab data. **Match** cases are the attack events each rule found in [[Sigma Detection Rules]]. **No-match** cases are the important half:

| Kind | Example | Source |
| :--- | :--- | :--- |
| Real false positive found while tuning | `csrss.exe` opening lsass with `0x1fffff` | Lab data |
| Benign look-alike | `rundll32.exe shell32.dll,Control_RunDLL desk.cpl` | Hand-written, marked `_why` |
| Design decision | PowerShell with `-enc` but a visible window, from `CcmExec.exe` | Hand-written |
| Normal behaviour of the same event | A domain controller account (`MORDORDC2$`) replicating | Hand-written |

A hand-written event says so in a `_why` field, which the runner ignores:

```json
{"_why": "hand-written: encoded but with a visible window, the way some management agents run. The rule needs both, by design",
 "EventID": 1, "Channel": "Microsoft-Windows-Sysmon/Operational",
 "Image": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
 "ParentImage": "C:\\Windows\\CCM\\CcmExec.exe",
 "CommandLine": "powershell.exe -NoLogo -enc RwBlAHQALQBTAGUAcgB2AGkAYwBlAA=="}
```

```bash
python3 test_rules.py
```

```text
ok   proc_access_lsass_suspicious (6 events)
ok   proc_creation_bitsadmin_download (4 events)
ok   proc_creation_comsvcs_minidump (2 events)
ok   proc_creation_net_admins_discovery (5 events)
ok   proc_creation_powershell_encoded (5 events)
ok   proc_creation_schtasks_powershell (4 events)
ok   proc_creation_wmiprvse_child_powershell (4 events)
ok   win_security_dcsync (6 events)
ok   win_security_tgt_rc4_user (3 events)
ok   win_system_service_install_shell (2 events)

41 passed, 0 failed
```

SQLite's `LIKE` ignores case for ASCII letters, like Sigma, but `=` does not; that is one reason unit tests do not replace running rules on the real SIEM (`./detect.sh`). Use both: unit tests on every change, a run against real data before a rule goes `stable`.

**Practice:**
- [ ] Add tests for the wscript rule you wrote in [[Sigma Detection Rules]]: the real event as `match`, a logon script started by `wscript.exe` as `nomatch`
- [ ] Find a rule whose only `match` case would also pass if the rule matched every Sysmon event 1. Add a `nomatch` that proves it does not

---

## 3. Do the Tests Catch Mistakes?

> [!model] Mental model: test the smoke detector with smoke
> A test suite that always passes proves nothing. Break a rule on purpose and check that a test goes red.

Two realistic mistakes. First, someone "simplifies" the lsass rule and drops the filters (`condition: selection`):

```text
FAIL proc_access_lsass_suspicious/nomatch/fp-collectguestlogs.json: expected no match, got a match
FAIL proc_access_lsass_suspicious/nomatch/fp-csrss.json: expected no match, got a match
FAIL proc_access_lsass_suspicious/nomatch/fp-wininit.json: expected no match, got a match
FAIL proc_access_lsass_suspicious (6 events)
38 passed, 3 failed
```

Second, a typo in a field name, `TargetImg` instead of `TargetImage`:

```text
FAIL proc_access_lsass_suspicious/match/1.json: expected a match, got none
FAIL proc_access_lsass_suspicious/match/2.json: expected a match, got none
FAIL proc_access_lsass_suspicious/match/3.json: expected a match, got none
FAIL proc_access_lsass_suspicious (6 events)
38 passed, 3 failed
```

The typo is the dangerous one: `sigma check` accepts it (Sigma does not know your field names), the SIEM accepts the query, and the rule silently never fires again. Only a test with a real attack event notices. The same thing happens when a log source changes underneath a rule: a new collector version renames a field, and every rule using it goes blind. Re-running the `match` cases against fresh production data catches that; [[ATT&CK Coverage & Risk-Based Alerting]] calls it validation.

**Practice:**
- [ ] Break each rule in a different way and confirm a test fails every time
- [ ] Find a mistake the tests do not catch (hint: change a list value in a way none of the test events uses) and add a test for it

---

## 4. Measuring and Tuning False Positives

> [!model] Mental model: a fishing net
> A net with big holes misses fish (false negatives); a net with tiny holes fills with weed (false positives). Tuning makes holes only where the weed is, and writes down why each hole exists, so nobody later wonders whether it is a tear.

Before the filters, the lsass rule fired 10 times on the lab data:

```text
10   high     Suspicious Access to LSASS Memory
             5  empire_wmi_local_event_subscriptions_elevated_user
             2  cmd_lsass_memory_dumpert_syscalls
             2  psh_lsass_memory_dump_comsvcs
             1  empire_mimikatz_logonpasswords
```

Grouping the hits by `SourceImage` showed what fired:

```text
2  c:\users\wardog\desktop\outflank-dumpert.exe
2  c:\windows\system32\rundll32.exe
1  c:\windows\system32\csrss.exe
1  c:\windows\system32\windowspowershell\v1.0\powershell.exe
1  c:\windows\system32\wininit.exe
1  c:\windowsazure\guestagent_..._183104\collectguestlogs.exe
1  c:\windowsazure\guestagent_..._183611\collectguestlogs.exe
1  c:\windowsazure\guestagent_..._183615\collectguestlogs.exe
```

Five true positives (Dumpert, rundll32 twice, PowerShell) and five false (csrss, wininit, three versions of the Azure agent). That is a **precision** of 5 / 10 = 50%: half the alerts waste an analyst's time. After the two filters, 5 of 5.

| Measure | Formula | Question it answers |
| :--- | :--- | :--- |
| Precision (true positive rate of alerts) | TP / (TP + FP) | When it fires, how often is it real? |
| Recall (detection rate) | TP / (TP + FN) | Of the real attacks, how many did it catch? |
| Alert volume | Alerts per day | Can the team actually look at them? |
| Time to triage | Minutes per alert | What does each false positive cost? |

You only learn recall by testing with attacks you know happened: emulation (Atomic Red Team, Caldera, the lab's recordings) or purple-team exercises. In production, analysts' closing codes give precision: every closed alert is tagged true positive, benign true positive (real but authorised, such as an admin's scan) or false positive. A rule's closing codes over a month are its report card.

How to tune, from best to worst:

1. **Fix the logic.** The rule is too broad; describe the behaviour more exactly (rights requested, not just "touched lsass").
2. **Filter by something hard to fake.** Full path in a protected folder, a signed binary's signer, a parent process, a specific service account. Not a file name alone.
3. **Allow-list with an owner, a reason and an expiry.** The Azure agent filter in the lab:

```yaml
  filter_azure_agent:         # owner: cloud-team  reason: Azure VM agent log collection  expires: 2027-06-30
    SourceImage|startswith: 'C:\WindowsAzure\GuestAgent_'
    SourceImage|endswith: '\CollectGuestLogs.exe'
```

`test_rules.py` fails when an `expires:` date has passed, so the exception is reviewed instead of living forever:

```text
FAIL proc_access_lsass_suspicious: exception expired on 2026-06-30: filter_azure_agent:   # owner: cloud-team
  reason: Azure VM agent log collection  expires: 2026-06-30
41 passed, 1 failed
```

4. **Lower the level and feed risk instead of alerting.** A noisy but useful signal (listing the Administrators group) becomes a risk score contribution; see [[ATT&CK Coverage & Risk-Based Alerting]].
5. **Last resort: suppress or throttle.** One alert per host per day. It keeps the queue quiet and also hides the second compromise.

> [!warning] Every filter is a door
> Attackers read public rules too. A filter for `C:\WindowsAzure\GuestAgent_*\CollectGuestLogs.exe` means a program placed at that path can read lsass without an alert. Keep filters as narrow as the data allows, prefer protected paths and signatures, and test that the filter does not exclude the attack you care about.

**Practice:**
- [ ] Remove the filters from the lsass rule and compute precision on the lab data yourself
- [ ] Write a filter for the Azure agent that a normal user could not abuse, using a field the data has (hint: who can write to `C:\WindowsAzure\`?)

---

## 5. The CI Pipeline

> [!model] Mental model: the same gate for everyone
> The pipeline is the reviewer who never gets tired: every rule change passes the same checks before it reaches the SIEM.

`lab/siem/ci/detections.yml` is a GitHub Actions workflow for a detection repository:

```yaml
on:
  pull_request:
  push:
    branches: [main]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.13"
      - run: pip install sigma-cli pysigma-backend-sqlite pysigma-backend-splunk pysigma-pipeline-sysmon pysigma-pipeline-windows
      - run: sigma check --fail-on-error --fail-on-issues rules/
      - run: python test_rules.py
      - name: Convert for the SIEM (the deploy job would push these)
        run: |
          mkdir -p out
          for r in rules/*.yml; do
            sigma convert -t splunk -p splunk_windows -p sysmon "$r" > "out/$(basename "$r" .yml).spl"
          done
```

| Stage | Catches |
| :--- | :--- |
| `sigma check` | Broken YAML, bad conditions, duplicate ids, dead ATT&CK tags |
| `test_rules.py` | Rules that miss their attack, fire on known false positives, have no tests, or carry expired exceptions |
| Convert | Rules the target SIEM cannot express |
| Deploy (after merge) | Pushes converted rules through the SIEM's API, usually to a test space first |
| Scheduled validation | Re-runs attack emulation weekly and checks the alerts arrived |

The same pattern fits GitLab CI or Azure DevOps (see [[CI-CD Pipeline Fundamentals]]). Keep SIEM credentials in the CI system's secret store and give the deploy job rights to manage rules only.

**Practice:**
- [ ] Copy the workflow into your detection repository on GitHub and open a pull request that breaks a rule: watch it fail
- [ ] Add a second conversion target (`esql` with `ecs_windows`) to the workflow

---

## 6. What You Will Stumble Upon at Work

- **"Just disable it."** A noisy rule under pressure gets switched off and never comes back. A tuning ticket with the closing-code numbers is the counter-argument.
- **Alert fatigue numbers.** SOC surveys regularly report that most alerts are never fully investigated. Precision is the fix, not more analysts.
- **Exceptions in the SIEM's UI** that nobody can find: Sentinel automation rules, Splunk suppressions, Elastic exception lists. Keep them in Git too, or at least export them weekly.
- **Detection engineering as a job title.** Advertised more often since 2023; expects Sigma or a vendor language, Git, Python, ATT&CK and testing. The lab is a portfolio piece.
- **Purple teaming.** Red and blue in the same room: the red team runs a technique, the blue team checks whether it was seen and writes the missing rule on the spot.
- **AI assistants in the SIEM** (Security Copilot, Splunk AI Assistant, Elastic AI Assistant) that draft rules and explain alerts. Treat their rules like a new colleague's pull request: tests first. See [[S12 - AI in the Blue Team]].

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The untuned lsass rule, hits per recording:
> ```text
> 10   high     Suspicious Access to LSASS Memory
>              5  empire_wmi_local_event_subscriptions_elevated_user
>              2  cmd_lsass_memory_dumpert_syscalls
>              2  psh_lsass_memory_dump_comsvcs
>              1  empire_mimikatz_logonpasswords
> ```
> The three lsass-dumping recordings account for 5 hits. The other **5 come from a recording where nobody touched lsass**: the WMI persistence technique does not dump credentials. That is the false-positive signal: a rule firing where its attack did not happen. Grouping those 5 by `SourceImage` showed csrss, wininit and the Azure VM agent. Precision 50%, and in production the agent alone would fire on every Azure VM every day.

> [!output] `test_rules.py` after removing the filters:
> ```text
> FAIL proc_access_lsass_suspicious/nomatch/fp-collectguestlogs.json: expected no match, got a match
> FAIL proc_access_lsass_suspicious/nomatch/fp-csrss.json: expected no match, got a match
> FAIL proc_access_lsass_suspicious/nomatch/fp-wininit.json: expected no match, got a match
> 38 passed, 3 failed
> ```
> The three false positives found during tuning were saved as `nomatch` tests, so the next person who "simplifies" the rule learns why the filters exist before the SOC does. Each tuning decision should leave a test behind; otherwise the same false positive comes back with the next edit.

> [!output] `test_rules.py` after a typo in a field name:
> ```text
> FAIL proc_access_lsass_suspicious/match/1.json: expected a match, got none
> FAIL proc_access_lsass_suspicious/match/2.json: expected a match, got none
> FAIL proc_access_lsass_suspicious/match/3.json: expected a match, got none
> ```
> The rule says `TargetImg`; no event has that field, so the query matches nothing. `sigma check` passed and the SIEM would have accepted the query; this rule would have been **silently blind**, with no error anywhere. Only the `match` cases, real attack events, notice. A rule without a positive test is a rule you hope works.

> [!output] `test_rules.py` on a later date:
> ```text
> FAIL proc_access_lsass_suspicious: exception expired on 2026-06-30: filter_azure_agent:   # owner: cloud-team
>   reason: Azure VM agent log collection  expires: 2026-06-30
> 41 passed, 1 failed
> ```
> All detection tests pass, but the build fails because an **exception reached its review date**. The cloud team, named as owner, confirms the agent still runs and still needs the exception (new date), or the filter is removed. Without expiry dates, exception lists only grow, and each entry is a place an attacker can hide.

---

## Self-Check Questions

> [!question]- 1. What does detection-as-code mean?
> Rules live in version control, changes go through review, automated tests check them, and a pipeline deploys them to the SIEM, like application code.

> [!question]- 2. Why are `nomatch` tests as important as `match` tests?
> They protect against false positives coming back: every tuning decision becomes a test, so a later edit cannot undo it without someone noticing.

> [!question]- 3. Why can a rule with a misspelled field pass validation and still be useless?
> Sigma does not know your data's field names, and SIEMs accept queries on fields that do not exist. The query just never matches. Only a test with a real attack event shows it.

> [!question]- 4. Define precision and recall for a detection rule.
> Precision: of the alerts it raised, the share that were real (TP / (TP + FP)). Recall: of the real attacks, the share it caught (TP / (TP + FN)).

> [!question]- 5. How do you measure recall in practice?
> By running known attacks (emulation, purple-team exercises, recorded datasets) and checking which ones raised alerts.

> [!question]- 6. Rank these tuning methods: suppression, fixing the logic, a narrow filter, an allow-list entry with expiry.
> Fixing the logic, then a narrow filter on something hard to fake, then an allow-list entry with owner and expiry, and suppression last.

> [!question]- 7. Why put an owner and an expiry date on an exception?
> So someone is responsible for confirming it is still needed, and it is reviewed instead of quietly lasting forever as a blind spot.

> [!question]- 8. What is a "benign true positive"?
> The rule saw exactly the behaviour it looks for, but it was authorised: an administrator's scan, a penetration test, a backup tool reading lsass.

> [!question]- 9. Why test with SQLite when the SIEM is OpenSearch?
> Tests then run in a second on any machine or CI runner, without a SIEM. A run against the real SIEM is still needed before deploying, because case handling and field mapping can differ.

> [!question]- 10. What does a CI pipeline for detections check?
> Rule syntax and metadata (`sigma check`), unit tests (fires on attacks, quiet on known benign events, no expired exceptions), conversion to the target SIEM, then deployment after merge.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Run unit tests | `python3 test_rules.py` |
| Test layout | `tests/RULE/match/*.json`, `tests/RULE/nomatch/*.json`, `_why` for notes |
| Run on real data | `./detect.sh rules/RULE.yml` |
| Strict validation | `sigma check --fail-on-error --fail-on-issues rules/` |
| Precision | TP / (TP + FP) |
| Recall | TP / (TP + FN), needs known attacks |
| Exception comment | `# owner: TEAM  reason: WHY  expires: YYYY-MM-DD` |
| Tuning order | logic, narrow filter, allow-list with expiry, risk instead of alert, suppression |
| CI example | `lab/siem/ci/detections.yml` |

---

## Connections

- **Parent:** [[S05 - SIEM & Detection Engineering]]
- **Previous:** [[Sigma Detection Rules]] | **Next:** [[ATT&CK Coverage & Risk-Based Alerting]]
- **Related:** [[CI-CD Pipeline Fundamentals]], [[S12 - AI in the Blue Team]], [[Git for Sysadmins]]
