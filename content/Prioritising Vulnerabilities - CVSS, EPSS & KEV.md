---
title: "Prioritising Vulnerabilities - CVSS, EPSS & KEV"
parent: "[[S08 - Vulnerability Management]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "CVSS"
  - "EPSS"
  - "KEV"
  - "SSVC"
  - "vulnerability prioritisation"
tags: [security, vulnerability-management, cvss, epss, kev, ssvc, risk]
category: Security Roadmap
verified: 2026-12-23
---

# Prioritising Vulnerabilities - CVSS, EPSS & KEV

**Parent:** [[S08 - Vulnerability Management]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> The lab's scan found 1,530 findings on five servers, 108 of them critical. No team can fix that list top to bottom, and sorting by severity puts the wrong things first. This note turns the list into a short, ordered set of fixes using three questions: how bad could it be (CVSS), is anyone exploiting it (KEV, EPSS), and does it matter here (exposure, criticality, reachability).

> [!abstract] What you will be able to do after this note
> - Read a CVE record and a CVSS 4.0 vector, and explain why the base score is not a priority
> - Use the CISA KEV catalogue and EPSS scores, and say what each one means and does not mean
> - Add your own context: exposure, asset criticality and whether the vulnerable code is reachable
> - Write a tiered remediation policy with deadlines, and apply it with `prioritise.py`
> - Explain why the time between disclosure and exploitation keeps shrinking, and what that means for your deadlines

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.3 vulnerability analysis: CVSS, CVE, prioritisation, exposure factor |
> | **CompTIA CySA+ (CS0-003)** | 2.3 prioritising vulnerabilities, 2.5 vulnerability response and risk |

---

## 1. CVE and CVSS: Naming and Measuring

> [!model] Mental model: the label on a chemical
> A CVE number is the name on a bottle; the CVSS score is the hazard symbol. The symbol tells you how dangerous the substance is in general. It does not tell you whether the bottle is open, whether anyone is near it, or whether it is in a school or a locked store room.

- **CVE** (Common Vulnerabilities and Exposures): a unique ID for one publicly known vulnerability, such as CVE-2021-41773. IDs are assigned by CVE Numbering Authorities (vendors, distributions, CERTs, MITRE). The programme is run by MITRE and funded by the US government; its contract nearly lapsed in April 2025, which is one reason ENISA launched the **EU Vulnerability Database (EUVD)** the following month.
- **NVD** (the US National Vulnerability Database) adds scores and affected product lists, but has had a large enrichment backlog since 2024. Scanners now combine many sources: vendor and distribution advisories, GitHub's advisory database, OSV.
- **CVSS** (Common Vulnerability Scoring System, from FIRST) scores severity from 0 to 10. Version 4.0 (November 2023) has four metric groups:

| Group | Who sets it | What it covers |
| :--- | :--- | :--- |
| Base | The vendor or NVD | Attack vector, complexity, privileges and user interaction needed, impact on the vulnerable and on subsequent systems |
| Threat | You, from intelligence | Exploit maturity: attacked, proof of concept, or unreported |
| Environmental | You | Your security requirements and controls that change the impact |
| Supplemental | Informational | Automatable, recovery, safety and other notes that do not change the score |

Almost every scanner shows only the **base** score, written as CVSS-B. A base score of 9.8 means "very bad if exploited, on a typical system". Everyone else using the same software has the same 9.8, which is why 108 criticals cannot all come first.

**Practice:**
- [ ] Pick one critical finding from `out/db.json` (`jq '.Results[].Vulnerabilities[] | select(.Severity=="CRITICAL") | {VulnerabilityID, PkgName, Title, CVSS}' out/db.json | head -40`) and explain its vector in plain words
- [ ] Look up the same CVE in the EUVD (euvd.enisa.europa.eu) and compare what it shows with the scanner

---

## 2. Is Anyone Exploiting It? KEV and EPSS

> [!model] Mental model: the weather report and the police report
> EPSS is the weather forecast: a probability that it will rain (be exploited) in the next 30 days. KEV is the police report: it already happened, somewhere, and it was confirmed. A forecast of 90% still sometimes stays dry; a police report does not need a forecast.

**CISA KEV** (Known Exploited Vulnerabilities) is a list of CVEs with reliable evidence of exploitation in the wild, plus a required action and, for US federal agencies under Binding Operational Directive 22-01, a deadline (often two to three weeks). It had 1,863 entries when the lab ran: a tiny fraction of the hundreds of thousands of CVEs. It also flags known use in ransomware campaigns. A CVE on the list is never theoretical.

**EPSS** (Exploit Prediction Scoring System, from FIRST) publishes, every day, the probability that each CVE will see exploitation activity in the next 30 days, and its percentile among all CVEs. The model learns from exploitation observed by sensors and from features such as public exploit code, references and vendor. Most CVEs score below 1%; a few hundred score above 90%.

What they are not:

- KEV is incomplete. It lists confirmed exploitation that CISA knows about; absence is not evidence of safety, and it lists vulnerabilities in widely used products far more than niche ones.
- EPSS is about the vulnerability in general, not your system. A 0.99 for a library that your service never calls is still a 0.99 in the file.
- Neither knows your exposure or what the asset is worth. That part is yours.

In the lab, of 1,530 findings exactly **one** is on KEV (HTTP/2 Rapid Reset in `libnghttp2` on www). Two more KEV entries apply to the same host, the Apache path traversal bugs, but only the network scan saw Apache: a prioritisation built only on agent data would have missed the most urgent fix.

**Practice:**
- [ ] Run `./get-intel.sh`, then `jq '.vulnerabilities | map(select(.knownRansomwareCampaignUse=="Known")) | length' intel/kev.json`
- [ ] Find the five highest EPSS scores among your findings and check which of them are on KEV

---

## 3. Your Context: Exposure, Value, Reachability

> [!model] Mental model: a broken lock
> A broken lock on the front door of a jeweller is urgent. The same broken lock on a cupboard inside a locked office is a ticket for next month. Same lock, same flaw, different risk.

Three questions only you can answer:

1. **Exposure**: can an attacker reach it? Internet-facing beats internal, which beats isolated. Many vulnerabilities also need a specific feature turned on or a user to open a file.
2. **Asset value**: what is lost if it falls? The customer database, the domain controller and the CI system that signs releases matter more than a build cache.
3. **Reachability**: is the vulnerable code even used? A library on disk that no running program loads, an Apache module that is not enabled, a Go standard library function a small tool never calls.

Reachability is where most of the false urgency is, and it takes evidence: `ldd`, the service configuration, `lsof` on the running process, or a reachability analysis tool (several commercial scanners and some open-source ones for application code). The next note records such decisions as exceptions with a reason.

**SSVC** (Stakeholder-Specific Vulnerability Categorization), used by CISA, makes these questions into a decision tree instead of a score: exploitation (none, proof of concept, active), technical impact (partial, total), automatable (yes, no) and mission and well-being impact lead to one of four decisions: **Track**, **Track\***, **Attend** or **Act**. It is worth reading because it shows the reasoning a good analyst does in their head.

**Practice:**
- [ ] For www, list which of its findings you could rule out as unreachable and what evidence each would need
- [ ] Walk one KEV finding and one EPSS-only finding through the SSVC tree (search "CISA SSVC guide")

---

## 4. A Policy With Deadlines

> [!model] Mental model: triage in an emergency room
> The emergency room does not treat patients in arrival order or by how loudly they shout. A nurse sorts them into a few categories with a target time each. Vulnerability tiers are the same: few categories, a clear rule for each, and a deadline everyone agreed in advance.

The lab's `prioritise.py` uses four tiers:

| Tier | Rule | Deadline |
| :--- | :--- | :--- |
| P1 | On KEV and the host is internet-facing | 7 days |
| P2 | On KEV, or EPSS at least 0.10 and internet-facing | 30 days |
| P3 | Critical or high CVSS with a fix available, on a high or critical asset | 90 days |
| P4 | Everything else | Next routine patch cycle |

It also **groups findings by host and package**, because one upgrade closes every CVE in a package: 1,011 host and CVE pairs become 301 fixes. Teams work on fixes, not CVEs.

Policies differ by company, but a good one has the same parts: a short list of tiers, rules a script can apply, deadlines that the asset owners agreed to before the incident, and an exception process (next note). Regulators expect it in writing: NIS2 requires vulnerability handling as part of risk management, and DORA does the same for financial entities.

Try the policy on five sample findings. Change one thing at a time (tick KEV, move the host from internal to internet-facing, raise EPSS) and watch the tier move while the CVSS score stays the same.

```explore cvss
```

**Practice:**
- [ ] Run `python3 prioritise.py` and read the tier counts; then `python3 prioritise.py --tier P3 --top 10`
- [ ] Change the P2 threshold to 0.50 and see how the counts move; argue which value you would choose and why

---

## 5. Time to Exploit Is Shrinking

> [!model] Mental model: a race that starts earlier every year
> When a patch is published, attackers and defenders start the same race: one to build an exploit, the other to deploy the fix. Every year the attackers' start is earlier and their pace faster.

Mandiant measured the average time from disclosure to exploitation for the vulnerabilities exploited in each year: 63 days in 2018-19, 32 days in 2021-22, five days in 2023, with a growing share exploited before a patch existed. Patch diffs are now turned into working exploits within hours, increasingly with AI assistance (see [[AI-Accelerated Reconnaissance & Exploitation]]), and internet-wide scanning finds every exposed instance within a day.

What this means in practice:

- A 30-day deadline is too slow for internet-facing systems with known exploitation. P1 is days.
- Edge devices (VPN gateways, firewalls, file transfer appliances, remote access) have been the most exploited class for years: patch them first, and if you cannot patch quickly, take them off the internet.
- Prepare to act before a patch exists: mitigations (disable the feature, block the path at a proxy or WAF, restrict access), and detection rules for exploitation attempts.
- Assume exploitation may already have happened for a P1 found late: patching is not the end, checking logs for signs of compromise is part of the fix.

**Practice:**
- [ ] In `intel/kev.json`, find the ten most recent entries (`jq -r '.vulnerabilities | sort_by(.dateAdded) | .[-10:][] | "\(.dateAdded) \(.vendorProject) \(.product)"' intel/kev.json`) and count how many are edge devices
- [ ] Write the mitigation you would apply to www if Apache could not be upgraded for two weeks

---

## 6. What You Will Stumble Upon at Work

- **"The scanner says critical" arguments.** The owner says it is not exploitable here; security says the scanner says critical. The tier policy and the exception process are what end these arguments politely.
- **Risk scores from vendors** (Tenable VPR, Qualys TruRisk, Rapid7 Active Risk) that combine CVSS, threat intelligence and asset value into one number. Useful, but know what goes into them, so you can defend a decision to an auditor.
- **Emergency CVEs with a name and a logo** on the news. Check KEV and the vendor advisory, check your inventory, decide in hours, communicate early. Many named bugs turn out to need an unusual configuration.
- **Monthly Patch Tuesday** for Microsoft, and quarterly Oracle patch updates: predictable waves of work for the Windows and database teams.
- **EU reporting duties**: from 11 September 2026, the Cyber Resilience Act requires manufacturers to report actively exploited vulnerabilities in their products to ENISA and their national CSIRT within 24 hours. KEV-style intelligence is now a legal input, not only a nice signal.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 prioritise.py --top 8` (before remediation)
> ```text
> 1011 host/CVE pairs in 301 host/package groups; KEV entries 1863; EPSS scores 432111
> exceptions: 1 applied, 0 expired (expired ones count again)
> groups per tier: P1=2  P2=13  P3=87  P4=199
>
> tier host     package          installed              fixable / newest fix         KEV  EPSS  worst  (source)
> P1   www      libnghttp2-14    1.36.0-2+deb10u1       3/3 1.36.0-2+deb10u3           1 1.000  CVE-2023-44487 (agent)
> P1   www      Apache httpd     2.4.49                 2/2 2.4.51                     2 1.000  CVE-2021-41773 (network)
> P2   www      libsystemd0      241-7~deb10u8          2/9 241-7~deb10u9              0 1.000  CVE-2023-50387 (agent)
> P2   www      libudev1         241-7~deb10u8          2/9 241-7~deb10u9              0 1.000  CVE-2023-50387 (agent)
> P2   www      libssl1.1        1.1.1d-0+deb10u7       15/19 1.1.1n-0+deb10u6         0 0.964  CVE-2022-2068 (agent)
> P2   www      libc-bin         2.28-10                19/22 2.28-10+deb10u4          0 0.883  CVE-2024-2961 (agent)
> P2   www      libc6            2.28-10                19/22 2.28-10+deb10u4          0 0.883  CVE-2024-2961 (agent)
> P2   www      libldap-2.4-2    2.4.47+dfsg-3+deb10u6  1/2 2.4.47+dfsg-3+deb10u7      0 0.645  CVE-2022-29155 (agent)
> ```
> > [!note]- What it means
> > Over a thousand findings become two fixes due within a week, both on the internet-facing web server: upgrade Apache to at least 2.4.51 (from the network scan) and the HTTP/2 library (from the agent scan). Thirteen more are due within 30 days, all on www, because they have high EPSS scores and the host is exposed. "2/9" means only two of nine CVEs in that package have a fix in Debian 10: the rest never will, because Debian 10 is out of support. The exception (the Redis false positive) is already left out.

> [!output] KEV lookup: `jq -r '.vulnerabilities[] | select(...) | [.cveID,.dateAdded,.dueDate,.knownRansomwareCampaignUse,.vulnerabilityName]|@tsv' intel/kev.json`
> ```text
> CVE-2023-44487	2023-10-10	2023-10-31	Unknown	HTTP/2 Rapid Reset Attack Vulnerability
> CVE-2021-41773	2021-11-03	2021-11-17	Known	Apache HTTP Server Path Traversal Vulnerability
> ```
> > [!note]- What it means
> > Both P1 reasons are confirmed exploitation, not predictions. The Apache bug was added in November 2021 with a two-week deadline and is known to be used by ransomware groups; this server has been exposed for years past that deadline. Rapid Reset was used in record-breaking denial-of-service attacks in 2023. "Unknown" ransomware use means no confirmed link, not "safe".

> [!output] `for c in ...; do grep "^$c," intel/epss.csv; done`
> ```text
> CVE-2021-41773,0.99992,0.99985
> CVE-2023-44487,0.99999,0.99998
> CVE-2011-3389,0.73327,0.99482
> CVE-2023-50387,0.9999,0.99984
> ```
> > [!note]- What it means
> > Columns: CVE, EPSS probability, percentile. The two KEV bugs score almost 1: exploitation activity is near certain in the next 30 days, somewhere on the internet. CVE-2023-50387 (KeyTrap, a DNSSEC denial of service in systemd's resolver library) also scores 0.9999 without being on KEV. CVE-2011-3389 (BEAST, a 2011 TLS attack) scores 0.73, above 99.4% of all CVEs. None of these numbers says whether your server runs the vulnerable code: that is the reachability check.

> [!output] `python3 prioritise.py --top 4` (after upgrading www to httpd:2.4)
> ```text
> 1064 host/CVE pairs in 290 host/package groups; KEV entries 1863; EPSS scores 432111
> exceptions: 1 applied, 0 expired (expired ones count again)
> groups per tier: P1=0  P2=1  P3=71  P4=218
>
> tier host     package          installed              fixable / newest fix         KEV  EPSS  worst  (source)
> P2   www      libgnutls30t64   3.8.9-3+deb13u4        0/9 -                          0 0.733  CVE-2011-3389 (agent)
> P3   app      libsystemd0      241-7~deb10u4          3/10 241-7~deb10u9             0 1.000  CVE-2023-50387 (agent)
> P3   app      libudev1         241-7~deb10u4          3/10 241-7~deb10u9             0 1.000  CVE-2023-50387 (agent)
> P3   db       libsystemd0      241-7~deb10u3          4/11 241-7~deb10u9             0 1.000  CVE-2023-50387 (agent)
> ```
> > [!note]- What it means
> > No P1s left and the P2 list went from 13 to 1. The total number of findings went up (1,011 to 1,064), because the new Debian 13 image ships more packages with open, unfixed CVEs: a finding count is not a risk measure. The remaining P2 is BEAST in gnutls, with no fix available: a candidate for a reachability check and an exception, not a panic. The P3 work is now on the internal app and db servers, still on unsupported Debian 10.

---

## Self-Check Questions

> [!question]- 1. Why is a CVSS base score not a priority?
> It measures generic severity, the same for everyone; it knows nothing about exploitation, your exposure or the asset's value.

> [!question]- 2. What are the four CVSS 4.0 metric groups?
> Base, Threat, Environmental and Supplemental.

> [!question]- 3. What does it mean when a CVE is on the CISA KEV list?
> There is reliable evidence it has been exploited in the wild.

> [!question]- 4. What does an EPSS score of 0.9 mean?
> A 90% estimated probability of exploitation activity against that CVE somewhere in the next 30 days.

> [!question]- 5. Why does a CVE missing from KEV not mean it is safe?
> KEV lists only confirmed exploitation CISA knows about; much exploitation is never reported or confirmed.

> [!question]- 6. Name three context factors that change a vulnerability's priority.
> Exposure (internet-facing or not), asset criticality, and whether the vulnerable code is reachable.

> [!question]- 7. What are the four SSVC decisions?
> Track, Track\*, Attend and Act.

> [!question]- 8. Why group findings by host and package?
> One package upgrade fixes every CVE in that package; teams plan work by fixes, not by CVE.

> [!question]- 9. Why did the lab's total finding count rise after the fix?
> The new image had more packages with open, unfixed CVEs; count measures noise as much as risk.

> [!question]- 10. What do you do for a P1 that has been exposed for a long time?
> Patch, and also check for signs of compromise, because exploitation may already have happened.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Refresh KEV and EPSS | `./get-intel.sh` |
| Is a CVE on KEV? | `jq '.vulnerabilities[] \| select(.cveID=="CVE-…")' intel/kev.json` |
| EPSS for a CVE | `grep '^CVE-…,' intel/epss.csv` |
| Ordered fixes | `python3 prioritise.py [--tier P2] [--top N]` |
| Tiers | P1 KEV + exposed (7 d), P2 KEV or EPSS 0.10 + exposed (30 d), P3 crit/high + fix + important (90 d), P4 rest |
| CVSS 4.0 names | CVSS-B (base only), CVSS-BT, CVSS-BE, CVSS-BTE |

---

## Connections

- **Parent:** [[S08 - Vulnerability Management]]
- **Previous:** [[Asset Discovery & Vulnerability Scanning]]
- **Next:** [[Remediation, Exceptions & Reporting]]
- **Related:** [[AI-Accelerated Reconnaissance & Exploitation]], [[CIA, Risk & Threat Modelling]], [[Security Frameworks & EU Regulations]], [[Vulnerability Triage & Scan Gates]]
