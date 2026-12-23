---
title: "SBOMs & Fast Impact Checks"
parent: "[[S08 - Vulnerability Management]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "SBOM search"
  - "are we affected"
  - "VEX"
  - "Dependency-Track"
tags: [security, vulnerability-management, sbom, cyclonedx, vex, trivy]
category: Security Roadmap
verified: 2026-12-23
---

# SBOMs & Fast Impact Checks

**Parent:** [[S08 - Vulnerability Management]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Big vulnerabilities arrive on a Friday afternoon with a name and a logo, and the first question from management is always "are we affected?". Scanning everything again takes hours and misses hosts that are down. If you already keep a software bill of materials (SBOM) for every system, the answer is a search that takes seconds. This note builds that habit, and shows why the version strings in the answer need careful reading.

> [!abstract] What you will be able to do after this note
> - Explain what an SBOM contains and generate one in CycloneDX format
> - Answer "where do we run package X, and which version?" across all systems in seconds
> - Read distribution version strings correctly: epochs, backports and odd cases like `+really`
> - Rescan stored SBOMs against today's vulnerability data without touching the hosts
> - Use VEX statements to record and share "not affected" decisions

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.3 supply-chain vulnerabilities, 4.3 software composition analysis |
> | **CompTIA CySA+ (CS0-003)** | 2.1 software composition and dependency analysis |

---

## 1. What an SBOM Is

> [!model] Mental model: the ingredients label
> A food label lists every ingredient, so a person with a nut allergy can check in seconds without a lab test. An SBOM is the ingredients label of a system or an application: every component, its version and where it came from. When a new allergy (vulnerability) is announced, you read labels instead of testing food.

An SBOM is a machine-readable list of components. Two standard formats:

- **CycloneDX** (OWASP): built for security use, with components, dependencies, vulnerabilities and VEX in one family of formats.
- **SPDX** (Linux Foundation, ISO/IEC 5962): started with licence compliance, now covers security too.

Each component has a name, a version and usually a **purl** (package URL), a standard identifier such as `pkg:deb/debian/liblzma5@5.2.4-1?arch=amd64&distro=debian-10.5`, which says the ecosystem, distribution and exact version in one string. Tools: Trivy and Syft generate SBOMs from hosts, images and source code; build tools can generate them during the build, which is more accurate for applications. [[SBOMs, Scanning & Signing Images]] covers SBOMs in the container pipeline; here they are for running servers.

SBOMs are becoming a legal requirement: the EU Cyber Resilience Act requires manufacturers of products with digital elements to keep an SBOM, and US federal suppliers have had to provide them since the 2021 executive order on cybersecurity.

**Practice:**
- [ ] Run `./sbom.sh` and open `out/www.cdx.json`; find one component and read its purl
- [ ] Compare the component count of www with db and explain the difference

---

## 2. "Are We Affected?" in Seconds

> [!model] Mental model: a library catalogue
> To find every copy of a book in a city's libraries, you search the catalogue, you do not walk every shelf. The SBOMs are the catalogue; `whohas.sh` is the search box.

The workflow when a big vulnerability is announced:

1. **Read the advisory**: which product, which versions, which configuration. Check KEV and the vendor's page.
2. **Search the SBOMs**: `./whohas.sh '^liblzma'` lists every host with the component and its exact version.
3. **Check versions properly** (next section): upstream version ranges do not map directly onto distribution packages.
4. **Cover the gaps**: hosts without an SBOM (unknown hosts, appliances, SaaS) need another answer; ask vendors, check the network scan.
5. **Report early**: "Checked 5 of 6 servers, none affected; one unmanaged host being checked" in two hours beats a perfect answer in two days.

Example from 2024: the **xz backdoor** (CVE-2024-3094). Malicious code was hidden in xz versions 5.6.0 and 5.6.1, in the release tarballs, and could have allowed remote login through OpenSSH on some distributions. It was found by chance before it reached most stable releases. Companies with SBOMs answered "which hosts have xz 5.6.0 or 5.6.1?" in minutes.

**Practice:**
- [ ] Run `./whohas.sh '^liblzma'` and decide, for each host, whether it was affected by CVE-2024-3094
- [ ] Run `./whohas.sh 'ssl'` and list the different OpenSSL versions in the estate; how many separate patches does that mean?

---

## 3. Reading Version Strings

> [!model] Mental model: a renovated old house
> A house built in 1960 with a new roof, new wiring and new windows is still "built in 1960" on paper. Distributions do the same: they keep the original version number and fix the security bugs inside it. The number tells you when it was built, not what has been fixed.

Things that trip people up:

- **Backports**: Debian, Ubuntu and RHEL keep the upstream version and fix bugs in the package revision: `openssl 1.1.1n-0+deb10u6` contains security fixes from long after upstream 1.1.1n. Never compare upstream version ranges to distribution packages; use the distribution's own advisory (Debian security tracker, Ubuntu USN, Red Hat RHSA), which is what Trivy does.
- **Epochs**: `1:9.6p1-3ubuntu13.20` starts with an epoch (`1:`) that overrides normal ordering, used when a package's numbering scheme changed.
- **Sorting**: `deb10u10` is newer than `deb10u9`, but sorts before it as text. Compare with `dpkg --compare-versions A lt B` or `rpm` tools, never as plain strings.
- **`+really`**: `5.6.1+really5.4.5` means "this package is really 5.4.5, numbered higher than 5.6.1 so that it replaces it". Ubuntu used it to roll back xz after the backdoor. A search for "5.6.1" flags it; reading the full string clears it.

**Practice:**
- [ ] Run `dpkg --compare-versions 2.28-10+deb10u9 lt 2.28-10+deb10u10 && echo older` (on a Debian or Ubuntu system or container) and compare with `sort`
- [ ] Find a backported fix: look up CVE-2022-2068 in the Debian security tracker and find which `libssl1.1` revision fixed it in Debian 10

---

## 4. Rescanning SBOMs as New CVEs Appear

> [!model] Mental model: rechecking the labels against a new allergy list
> The ingredients do not change, but the list of dangerous ingredients grows every day. You do not need to re-read the food, only to check the old labels against today's list.

`trivy sbom out/db.cdx.json` checks a stored SBOM against today's vulnerability database without touching the host. Run it daily and new CVEs in software you already run appear without a new scan. For a whole company, **OWASP Dependency-Track** does this continuously: it stores SBOMs for every system and application, rechecks them against several vulnerability sources, and alerts when a new CVE matches.

Limits: an SBOM is a snapshot. A host that was patched or changed since the SBOM was made gives old answers, so regenerate SBOMs on every build and every patch cycle, and date them. An SBOM also lists only what the tool could identify: the Apache compiled into `/usr/local/apache2` does not appear in www's SBOM, for the same reason the agent scan missed it.

**Practice:**
- [ ] Run `tools/trivy sbom out/db.cdx.json --cache-dir tools/cache --skip-db-update --quiet` and compare the finding count with `out/db.json`
- [ ] Search www's SBOM for Apache (`jq '.components[].name' out/www.cdx.json | grep -i -e apache -e httpd`) and explain the result

---

## 5. VEX: Recording "Not Affected"

> [!model] Mental model: a doctor's note
> A blood test flags a value; the doctor writes "expected, because of medication X, no action". The note travels with the result so the next doctor does not repeat the investigation. VEX is that note for a vulnerability finding.

**VEX** (Vulnerability Exploitability eXchange) states, for a product and a CVE, one of four statuses: `not_affected` (with a justification such as `vulnerable_code_not_present` or `vulnerable_code_not_in_execute_path`), `affected`, `fixed` or `under_investigation`. Formats: CycloneDX VEX, OpenVEX and CSAF VEX. Vendors increasingly publish VEX so customers' scanners can suppress findings that do not apply, and scanners including Trivy can read VEX files.

The lab's `gosu` is the classic case: a small Go tool that the Redis and PostgreSQL images run once at start to drop root privileges, then replace themselves with the database. It was built with Go 1.13.10, so scanners report 154 Go standard library CVEs in it, most in network and parsing code the tool never runs. Its maintainers say so publicly. A VEX statement (or an exception with an expiry, as in [[Remediation, Exceptions & Reporting]]) records the decision once instead of re-arguing it every scan. A smaller, newer base image removes the noise entirely.

**Practice:**
- [ ] Write an OpenVEX statement for one gosu CVE (search "OpenVEX specification" for the format), with status and justification
- [ ] Explain why "not_affected" for gosu would need re-checking if an image started running gosu as a long-lived process

---

## 6. What You Will Stumble Upon at Work

- **The Friday-afternoon named vulnerability** and a manager asking for an answer by Monday. The team with SBOMs and an inventory answers on Friday.
- **Customers and auditors asking for your SBOM**, especially in regulated sectors and for products sold in the EU.
- **SBOMs nobody reads**: generated by the pipeline, stored somewhere, never searched. An SBOM is only useful if it is indexed and current.
- **Vendor appliances with no SBOM**: firewalls, storage, building management. Ask the vendor; the Cyber Resilience Act gives you more leverage over time.
- **Scanner disagreements**: Trivy, Grype and a commercial scanner give different counts for the same image because they use different data sources and matching rules. Pick one as the source of truth for policy, and use others to cross-check.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./sbom.sh`
> ```text
> www: 113 components
> bastion: 110 components
> app: 97 components
> cache: 89 components
> db: 144 components
> ```
> > [!note]- What it means
> > One CycloneDX file per host, listing every component Trivy could identify: operating system packages plus language packages and Go binaries. These counts are small because container images are minimal; a full server install has 500 to 2,000 packages. Software compiled from source (Apache, Redis, Python here) is not in the count, so these SBOMs have the same blind spot as the agent scan.

> [!output] `./whohas.sh '^liblzma'`
> ```text
> host     component              version                        purl
> app      liblzma5               5.2.4-1                        pkg:deb/debian/liblzma5@5.2.4-1?arch=amd64&distro=debian-10.5
> bastion  liblzma5               5.6.1+really5.4.5-1ubuntu0.4   pkg:deb/ubuntu/liblzma5@5.6.1%2Breally5.4.5-1ubuntu0.4?arch=amd64&distro=ubuntu-24.04
> cache    liblzma5               5.2.4-1                        pkg:deb/debian/liblzma5@5.2.4-1?arch=amd64&distro=debian-10.4
> db       liblzma5               5.2.4-1                        pkg:deb/debian/liblzma5@5.2.4-1?arch=amd64&distro=debian-10.3
> www      liblzma5               5.8.1-1+deb13u2                pkg:deb/debian/liblzma5@5.8.1-1%2Bdeb13u2?arch=amd64&distro=debian-13.8
> 5 match(es)
> ```
> > [!note]- What it means
> > The xz library on every scanned host, in one second. None is affected by the 2024 backdoor (versions 5.6.0 and 5.6.1). The bastion is the trap: its version starts with "5.6.1", but `+really5.4.5` means Ubuntu replaced the backdoored release with 5.4.5 and numbered it higher so it would win upgrades. A text search for "5.6.1" would have raised a false alarm. oldtest is not in the list because it has no SBOM: the answer for it is still "unknown".

> [!output] `trivy sbom out/db.cdx.json --format json`, summarised per target
> ```text
> out/db.cdx.json (debian 10.3)  debian  426 findings, 32 critical
> usr/local/bin/gosu  gobinary  154 findings, 5 critical
> ```
> > [!note]- What it means
> > Scanning the stored SBOM gives the same 580 findings as the live scan of db (426 + 154), without touching the server. Run this daily against all SBOMs and new CVEs in software you already run show up on their own. More than a quarter of db's findings come from one small Go binary.

> [!output] gosu findings and version
> ```text
> stdlib v1.13.10 CVE-2022-23806 CRITICAL fixed 1.16.14, 1.17.7
> stdlib v1.13.10 CVE-2023-24538 CRITICAL fixed 1.19.8, 1.20.3
> stdlib v1.13.10 CVE-2023-24540 CRITICAL fixed 1.19.9, 1.20.4
> stdlib v1.13.10 CVE-2024-24790 CRITICAL fixed 1.21.11, 1.22.4
> stdlib v1.13.10 CVE-2025-68121 CRITICAL fixed 1.24.13, 1.25.7, 1.26.0-rc.3
> stdlib v1.13.10 CVE-2020-16845 HIGH fixed 1.13.15, 1.14.7
> -rwxr-xr-x 1 root root 2404352 Apr 16  2020 /usr/local/bin/gosu
> 1.12 (go1.13.10 on linux/amd64; gc)
> ```
> > [!note]- What it means
> > gosu 1.12, built in April 2020 with Go 1.13.10. The scanner reads the Go version embedded in the binary and reports every standard library CVE fixed since. The "fixed" column lists Go versions, not gosu versions: the fix is a gosu rebuilt with a newer Go, which arrives only in a newer database image. gosu runs for a fraction of a second at container start and uses almost none of the affected code, so these are classic "not affected" candidates, but only with that reasoning written down.

---

## Self-Check Questions

> [!question]- 1. What is an SBOM?
> A machine-readable list of every component in a system or application, with versions and origins.

> [!question]- 2. Name the two main SBOM formats.
> CycloneDX (OWASP) and SPDX (Linux Foundation, ISO/IEC 5962).

> [!question]- 3. What is a purl?
> A package URL: a standard identifier giving ecosystem, name, version and qualifiers such as distribution.

> [!question]- 4. Why can't you compare upstream version ranges with distribution package versions?
> Distributions backport fixes and keep the old upstream version number.

> [!question]- 5. What does `5.6.1+really5.4.5` mean?
> The package is really version 5.4.5, numbered above 5.6.1 so it replaces it on upgrade.

> [!question]- 6. How do you compare two Debian package versions correctly?
> With `dpkg --compare-versions`, not as text.

> [!question]- 7. What does rescanning an SBOM give you?
> New CVEs in software you already run, without touching the hosts.

> [!question]- 8. What is OWASP Dependency-Track?
> A platform that stores SBOMs and continuously checks them against vulnerability data, alerting on new matches.

> [!question]- 9. What is VEX?
> A statement of whether a product is affected by a CVE (not affected, affected, fixed, under investigation), with a justification.

> [!question]- 10. What is the main limit of an SBOM?
> It is a snapshot of what the tool could identify; it goes stale and misses software installed outside package managers.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| SBOM for every host | `./sbom.sh` |
| Who runs package X? | `./whohas.sh '^NAME'` |
| SBOM of an image | `trivy image --format cyclonedx IMAGE > img.cdx.json` |
| Rescan a stored SBOM | `trivy sbom FILE.cdx.json` |
| Compare Debian versions | `dpkg --compare-versions A lt B && echo older` |
| Components in an SBOM | `jq -r '.components[] \| "\(.name) \(.version)"' FILE.cdx.json` |

---

## Connections

- **Parent:** [[S08 - Vulnerability Management]]
- **Previous:** [[Remediation, Exceptions & Reporting]]
- **Related:** [[SBOMs, Scanning & Signing Images]], [[Vulnerability Triage & Scan Gates]], [[Provenance, Attestations & AI Supply-Chain Risks]], [[Listing Installed Packages & Auditing Package Contents]], [[S09 - Web & Cloud Security]]
