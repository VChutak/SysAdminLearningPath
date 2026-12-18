---
title: "CIS Baselines & OpenSCAP"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "CIS Baselines and OpenSCAP"
  - "Hardening Baselines"
tags: [devops, linux, security, compliance, cis, openscap, stig, hardening, rhcsa]
category: Linux Roadmap
verified: 2026-12-14
---

# CIS Baselines & OpenSCAP

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node
> Every note under this parent so far — [[Sudoers & PAM]], [[fail2ban & Brute-Force Defence]], [[TLS Certificates|TLS Certificates (openssl, certbot)]], [[Auditd|Auditing with auditd]] — covered one individual hardening mechanism in isolation. This note is about the layer above all of them: **how an organization defines "hardened" as a concrete, checkable standard**, applies it consistently across many systems, and *proves* compliance rather than just assuming it. This is where individual techniques stop being separate tips and start being one measurable, auditable posture.

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective. OpenSCAP scanning and remediation is tested in EX415 (Security) |
> | **CompTIA Linux+ (XK0-006)** | **3.3** OS hardening; **3.6** Compliance and audit. Topics: hardening baselines, CIS/STIG concepts, compliance scanning |
> | **LPIC-1 (v5.0)** | Not tested: hardening baselines are not in the 101/102 objectives |
> | **LFCS** | Not listed |

> [!note] Profile IDs
> CIS profiles in `scap-security-guide` are `cis_server_l1`, `cis` (Level 2 Server), `cis_workstation_l1` and `cis_workstation_l2`, each prefixed with `xccdf_org.ssgproject.content_profile_`. Confirm the exact list with `oscap info` on your release before scanning.

---

## 1. The Problem: "Harden the Server" Is Not a Checklist

> [!model] Mental model: a checklist a machine can run
> "Harden the server" becomes testable once it is a checklist: the CIS Benchmarks (or STIGs) list hundreds of specific settings. SCAP content is that checklist in machine-readable form, and `oscap` evaluates a system against a chosen **profile**, producing a report of passes and failures and, if you want, remediation scripts. Run it before and after changes, and treat the report as evidence, not as the goal.

```flow
dir: right
title: Scanning a system against a baseline
profile | e.g. CIS Level 1 Server
-> oscap xccdf eval
system checked | hundreds of rules
->
report | pass and fail per rule
-> optional
remediation | Ansible or Bash fixes
```

A new sysadmin told to "harden this server" with no further specifics faces an impossible task — hardening touches dozens of unrelated areas (SSH config, firewall rules, PAM policy, file permissions, unused services, audit rules, and more), and without a defined standard, two different admins will reasonably disagree about what's "enough." **Security benchmarks** solve this by publishing a specific, numbered, testable list: exact settings, exact file permissions, exact configuration values — removing ambiguity about what "hardened" actually means for a given environment.

---

## 2. CIS Benchmarks — The Industry-Standard Checklist

The **Center for Internet Security (CIS)** publishes freely available, community-developed benchmarks for most major operating systems, including detailed, numbered benchmarks for RHEL and Ubuntu specifically. Each individual recommendation in a CIS benchmark follows a consistent structure:

- **A specific, numbered control** (e.g. "1.1.1.1 Ensure mounting of cramfs filesystems is disabled")
- **Rationale** — why this specific setting matters, in plain language
- **Audit procedure** — the exact command(s) to run to check current compliance
- **Remediation procedure** — the exact command(s)/config change to fix it if non-compliant
- **A profile/level** — most CIS benchmarks define **Level 1** (foundational, broadly applicable, minimal operational impact) vs. **Level 2** (stricter, intended for higher-security environments, with a real chance of breaking some normal functionality if applied carelessly)

```bash
# A typical CIS-style audit check, done manually (exactly the kind of check OpenSCAP automates at scale)
stat -c "%a" /etc/shadow        # CIS expects 000 or 600 here, not world-readable
mount | grep cramfs             # CIS Level 1 expects this filesystem module to be disabled entirely
```

> [!note] CIS benchmarks are a *standard*, not a tool
> CIS benchmarks themselves are just a (very long) PDF/document — hundreds of individual numbered checks. Manually auditing a single server against even just the Level 1 profile by hand, one check at a time, is realistically a multi-hour task, and doing it consistently across dozens or hundreds of servers by hand simply doesn't scale. This is precisely the gap OpenSCAP fills.

---

## 3. OpenSCAP — Automating the Checklist

**OpenSCAP** is a toolset (built around **SCAP** — Security Content Automation Protocol, a standardized format for expressing these checks machine-readably) that automatically scans a system against a benchmark and produces a pass/fail report for every individual control, without an administrator manually running hundreds of commands by hand.

```bash
# List the security profiles available for this specific system
# (RHEL 10 file shown; RHEL 9 uses ssg-rhel9-ds.xml, Ubuntu content is ssg-ubuntu2404-ds.xml when packaged)
oscap info /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml

# Run a scan against a specific profile (CIS Level 1 Server) and generate an HTML report
oscap xccdf eval --profile xccdf_org.ssgproject.content_profile_cis_server_l1 \
  --results results.xml --report report.html \
  /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml
```
The resulting HTML report lists every single check from the chosen profile, marked **pass**, **fail**, or **not applicable**, with the same rationale/remediation detail the underlying benchmark defines — turning what would be a multi-hour manual audit into a single command and a readable report.

> [!tip] `scap-security-guide` is the actual content, `openscap-scanner` is the engine
> On RHEL-family systems, the `scap-security-guide` package provides the actual pre-built SCAP content (CIS, STIG, and other profiles already translated into machine-checkable form) — `openscap-scanner` (or the `oscap` command) is just the engine that evaluates that content against the running system. Understanding this split matters because keeping the content package itself up to date (new CVEs, revised guidance) matters just as much as having the scanning tool installed.

**Practice:**

- [ ] Install `openscap-scanner` and `scap-security-guide`, and list the profiles available for your specific OS/version with `oscap info`
- [ ] Run a report-only scan (no `--remediate`) against a CIS profile and open the resulting HTML report
- [ ] Compare the same system's results against a STIG profile instead of CIS, and note which checks differ in strictness between the two

---

## 4. Remediation — Not Just Reporting, Fixing

Beyond reporting, OpenSCAP can generate an actual remediation script (or Ansible playbook, or Puppet manifest — tying directly into [[19 - Automation & Config Management]]) that applies the fixes for every failing check automatically:

```bash
oscap xccdf eval --profile xccdf_org.ssgproject.content_profile_cis_server_l1 \
  --remediate --results results.xml \
  /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml
```

> [!danger] Never run automated remediation blind on a production system
> Some CIS/STIG-level fixes have real operational consequences — disabling a kernel module a legitimate application depends on, or a password policy that breaks an existing automation account's login, for instance. The standard, expected real-world practice is: scan first (report only), review what would actually change, test remediation on a non-production system or during a maintenance window, and only then apply broadly — never pipe `--remediate` directly into a fleet of live production servers as a first step.

---

> [!lab] Lab `cis-fix`: Fix the findings of a hardening scan
> `/root/scan-report.txt` lists six failed rules, the way an OpenSCAP report would. Fix each one by hand, persistently: the check re-runs them like a scanner.
>
> ```bash
> lab setup cis-fix
> lab shell
> lab check cis-fix
> ```
>
> - [ ] Lab `cis-fix` passed

**Practice:**

- [ ] Pick 3 failing checks from that report and manually research and apply the fix for one of them by hand, then re-scan to confirm it now passes
- [ ] Generate (but don't apply) a remediation script/Ansible playbook from the scan results, and read through what it would actually change

## 5. STIG — The Government/Defense Counterpart to CIS

**STIGs (Security Technical Implementation Guides)**, published by the U.S. Defense Information Systems Agency (DISA), serve a very similar purpose to CIS benchmarks but are mandatory within U.S. government and defense environments specifically, and tend to be stricter and more prescriptive than CIS's own default profiles. OpenSCAP supports STIG profiles the same way it supports CIS — as just another named `--profile` option against the same scanning engine, since both ultimately speak the same underlying SCAP content format.

| | CIS | STIG |
| :--- | :--- | :--- |
| Published by | Center for Internet Security (independent nonprofit) | DISA (U.S. Department of Defense) |
| Applicability | Widely adopted across industry generally, voluntary | Mandatory within U.S. government/defense contracts |
| Typical strictness | Level 1 (practical baseline) / Level 2 (stricter) | Generally stricter by default than CIS Level 1 |
| Tooling | OpenSCAP (`oscap`) | Same tool, different profile |

---

## 6. Where This Fits RHCSA / Linux+ / Real Work

> [!warning] Scope check for certification prep
> OpenSCAP is **not** an RHCSA objective on RHEL 9 or 10; it belongs to Red Hat's security exam (EX415, Red Hat Certified Specialist in Security). Linux+ (XK0-006) covers hardening baselines and compliance scanning at the concept level. CIS/STIG benchmarks themselves aren't something to memorize line-by-line for either exam — what matters is understanding *what* a security baseline is, why automated scanning against one matters at scale, and being comfortable running `oscap xccdf eval` against a real profile.

In real day-to-day work, this entire area shows up constantly in regulated or security-conscious environments:
- **New server provisioning**: running a CIS/STIG scan as one of the very last steps before a new server goes into production, as standard practice rather than an afterthought
- **Periodic compliance audits**: many organizations run scheduled OpenSCAP scans (via cron/systemd timers — the same unattended-scheduled-task pattern already seen repeatedly across [[Patch Management]] and [[TLS Certificates|TLS Certificates (openssl, certbot)]]'s Certbot renewal) and feed results into a central dashboard, rather than scanning manually and reactively
- **Audit/certification season**: being asked to produce evidence of compliance for an external auditor — an OpenSCAP HTML report is frequently exactly the kind of artifact handed over as that proof

---

## 7. What You Will Actually Encounter at Work

- **"Why did this server fail the CIS scan on a check that used to pass?"** — a configuration drift problem: someone (or some automation) changed a setting after the baseline was originally applied, without re-running or re-checking compliance — this is precisely why periodic re-scanning, not a one-time setup step, is the real expected practice.
- **A failing check that's a deliberate, justified exception.** Not every single CIS/STIG recommendation applies cleanly to every environment — a specific control might conflict with a legitimate business requirement (an older application that genuinely needs a setting the benchmark considers insecure). The expected practice is documenting the exception explicitly (why it's accepted, who approved it), not silently ignoring the failing check or disabling the scan for that item without a paper trail.
- **Being handed a long list of OpenSCAP failures after a new hardening policy rolls out**, and needing to triage which to fix first. Prioritizing by actual risk and operational impact (an unused filesystem module being loaded vs. a password policy affecting every login) rather than tackling the list in the order it happens to print is the practical skill here, not treating every line as equally urgent.
- **Reconciling OpenSCAP findings with [[Auditd|Auditing with auditd]] and [[fail2ban & Brute-Force Defence]] configurations already in place** — a good baseline scan often surfaces that a control everyone assumed was already handled (an audit rule, a fail2ban jail) actually isn't configured quite the way the specific benchmark expects, a genuinely common real discovery during a first-time audit.

---

## 8. Advanced / Troubleshooting

- **Tailoring profiles**: rather than accepting a stock CIS/STIG profile wholesale, OpenSCAP supports creating a **tailored** profile — explicitly including/excluding specific checks to match an organization's actual documented exceptions (Section 7) — producing a scan report that reflects agreed-upon reality rather than flagging known, accepted deviations as failures forever.
- **Ansible/Puppet integration**: rather than running `oscap --remediate` directly, many organizations instead generate an Ansible playbook from the SCAP content and fold it into their existing configuration-management pipeline (see [[19 - Automation & Config Management]]) — applying and *re-applying* hardening as part of normal infrastructure-as-code practice, rather than a separate, special, one-off remediation step.
- **Container/image-level scanning**: the same CIS-benchmark concept extends beyond traditional servers — CIS publishes Docker/Kubernetes benchmarks too, and tools exist to scan container images and [[Kubernetes Basics|Kubernetes]] cluster configurations against them, applying the identical checklist philosophy one layer up the stack.
- **SCAP Workbench**: a GUI front-end to the same underlying `oscap` engine, useful for interactively exploring available profiles/checks and building a tailored profile visually, rather than hand-editing SCAP's underlying XML content directly.
- **Continuous compliance vs. point-in-time scanning**: increasingly, organizations run OpenSCAP-style checks continuously (as part of a CI/CD pipeline, or integrated into [[Monitoring]]'s alerting) rather than treating compliance as a once-a-quarter audit event — catching configuration drift (Section 7) within hours rather than discovering it at the next scheduled audit, months later.

---

## Self-Check Questions

> [!question]- 1. Why is "harden the server" not a usable instruction on its own?
> Hardening touches dozens of areas (SSH, firewall, PAM, permissions, kernel modules, logging). Without a defined baseline, nobody can say when the work is finished or prove it was done. A benchmark turns it into a checklist that can be tested.

> [!question]- 2. What does each CIS control contain?
> A number and title, the rationale, an audit procedure (how to check it), a remediation procedure (how to fix it), and the profile level it belongs to.

> [!question]- 3. What is the difference between CIS Level 1 and Level 2?
> Level 1 is the broadly applicable foundation with little operational impact. Level 2 is stricter, for higher-security environments, and more likely to break something.

> [!question]- 4. What do the `openscap-scanner` and `scap-security-guide` packages each provide?
> `openscap-scanner` provides the engine, the `oscap` command. `scap-security-guide` provides the content: the CIS, STIG and other profiles in SCAP data-stream files under `/usr/share/xml/scap/ssg/content/`.

> [!question]- 5. How do you see which profiles a data stream offers?
> `oscap info /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml` (RHEL 9 uses `ssg-rhel9-ds.xml`).

> [!question]- 6. Write the scan command that produces a results file and an HTML report for CIS Level 1 Server.
> `oscap xccdf eval --profile xccdf_org.ssgproject.content_profile_cis_server_l1 --results results.xml --report report.html /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml`.

> [!question]- 7. What are the three main results a rule can have in the report?
> pass, fail, and notapplicable (plus others such as notchecked or error when a rule could not be evaluated).

> [!question]- 8. Why should you not run `--remediate` blindly on a production server?
> Some fixes change behaviour that applications or automation depend on: a disabled kernel module, a stricter password policy, closed services. Generate the fix, review it, test it on a copy, then roll it out.

> [!question]- 9. How do you get a reviewable fix instead of changing the system directly?
> `oscap xccdf generate fix --fix-type ansible` (or `bash`) with the profile and the data stream, or from a results file; then review and apply it like any other playbook.

> [!question]- 10. A rule must not apply to your environment. What is the clean way to handle it?
> Tailor the profile (a tailoring file made with SCAP Workbench or `autotailor`, passed with `--tailoring-file`) and document the reason as an exception, rather than ignoring the failure in every report.

> [!question]- 11. How does a STIG differ from a CIS Benchmark?
> STIGs come from DISA and are mandatory for US Department of Defense systems. CIS Benchmarks come from an independent nonprofit and are widely used as the default baseline elsewhere. Both are shipped as OpenSCAP profiles.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Install | `dnf install openscap-scanner scap-security-guide` |
| Content files | `ls /usr/share/xml/scap/ssg/content/` |
| List profiles | `oscap info /usr/share/xml/scap/ssg/content/ssg-rhel10-ds.xml` |
| Scan with a report | `oscap xccdf eval --profile PROFILE --results results.xml --report report.html DS.xml` |
| Generate an Ansible fix | `oscap xccdf generate fix --fix-type ansible --profile PROFILE DS.xml > fix.yml` |
| Generate a Bash fix | `oscap xccdf generate fix --fix-type bash --profile PROFILE DS.xml > fix.sh` |
| Remediate during the scan (test hosts) | `oscap xccdf eval --remediate --profile PROFILE DS.xml` |
| Use a tailored profile | `oscap xccdf eval --tailoring-file tailoring.xml --profile TAILORED_ID ... DS.xml` |
| Manual spot checks | `stat -c %a /etc/shadow` · `modprobe -n -v cramfs` · `sshd -T \| grep -i permitroot` |

---

## Connections
- **Parent Node:** [[18 - Security Hardening]]
- **Related Notes:** [[Auditd|Auditing with auditd]], [[fail2ban & Brute-Force Defence]], [[Sudoers & PAM]], [[TLS Certificates|TLS Certificates (openssl, certbot)]], [[19 - Automation & Config Management]], [[Patch Management]], [[Kubernetes Basics]]
