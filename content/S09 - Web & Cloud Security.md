---
title: "S09 - Web & Cloud Security"
parent: "[[Security Roadmap]]"
order: 209
status: core-concept
track: security
requires:
  - "[[S08 - Vulnerability Management]]"
  - "[[22 - Cloud & Virtualization]]"
tags: [security, roadmap, web, owasp, waf, modsecurity, cloud, aws, iam, cloudtrail]
category: Security Roadmap
verified: 2026-12-23
difficulty: hard
outcome: "Read web and WAF logs to tell scanners from attacks that worked, run the OWASP Core Rule Set in front of an application and tune it with narrow exclusions, add security headers and cookie flags at the proxy, find cloud misconfigurations in Terraform before deployment, and hunt stolen instance credentials in CloudTrail and respond in the right order."
---

# S09 - Web & Cloud Security

**Parent:** [[Security Roadmap]] | **Previous:** [[S08 - Vulnerability Management]] | **Next:** [[S10 - Incident Response & Forensics]]

> [!info] Core Spine Node (Security track)
> Web applications and cloud accounts are the most attacked surfaces today: they are on the internet by design, and in the cloud every API is too. This spine follows one attack from end to end: a reverse proxy that forwards whatever it is asked, a cloud instance that hands its credentials to anyone who asks from inside, a role that can read every bucket, and a laptop that copies the data. You defend each step, and you find it in the logs.

> [!abstract] Spine node
> Four notes around one lab. `lab/webcloud/` runs a small shop (an app written to be plain: no headers, a bare cookie, no ownership check on orders) behind nginx with ModSecurity and the OWASP Core Rule Set 4.32. A replay sends an hour of traffic in seconds: customers, a scanner, a probe for the cloud metadata service, credential stuffing that succeeds once and a stolen session reading other customers' orders. You find each in the logs, run the WAF at four paranoia levels and tune away the false positives, then add security headers and cookie flags at the proxy. The cloud half needs no AWS account: Trivy scans the shop's Terraform before and after review (13 findings to 0), and a real CloudTrail recording from OTRF Security Datasets shows an EC2 role's credentials, stolen through a misconfigured nginx proxy, used from a Mac to copy a bucket. Nothing is exploited; attack traffic is textbook probes against a lab app. You need Docker, `jq`, Python and the Trivy binary from the S08 lab.

## Before you start

Builds on (learn these first):

- [[S08 - Vulnerability Management]]
- [[22 - Cloud & Virtualization]]

Already in your notes:

- [[HTTP in Depth for Operators]]: methods, status codes, headers proxies add
- [[Web Servers & Reverse Proxy]] and [[nginx Configuration in Depth]]: the proxy the WAF runs in
- [[TLS Termination & Security Headers]]: the headers themselves and the `add_header` trap
- [[AWS Accounts, IAM & Organizations]]: policies and roles, from the DevOps side
- [[Cloud Basics]] and [[TLS Certificates]]

From earlier in this track: [[S05 - SIEM & Detection Engineering]] for turning hunts into rules, and [[AI-Accelerated Reconnaissance & Exploitation]] for why scanning and exploitation got faster.

## What this spine covers

| Topic | Where |
| :--- | :--- |
| The OWASP Top 10 from the defender's side, reading access logs per client, the real client address, scanners, credential stuffing, enumeration and broken access control, injection strings | [[Web Attacks in Logs & the OWASP Top 10]] |
| ModSecurity and the Core Rule Set, anomaly scoring and paranoia levels, rolling out in detection mode, false positives and narrow exclusions, headers and cookie flags at the proxy, the OWASP API Security Top 10 | [[WAF Tuning, Headers & API Security]] |
| Identity as the perimeter, least privilege for people and workloads, the instance metadata service and IMDSv2, public storage, leaked keys, IaC scanning and CSPM (Prowler) | [[Cloud Identity & Posture]] |
| CloudTrail management and data events, reading an event, hunting stolen instance credentials, GuardDuty, Azure and Google Cloud equivalents, responding to stolen credentials | [[Cloud Audit Logs & Detecting Cloud Attacks]] |

## Using AI here

Where it helps:

- Explaining a CRS rule, a CloudTrail event or an IAM policy in plain words
- Drafting a WAF exclusion or a least-privilege policy from the evidence you give it, which you then test
- Turning a hunt into a query for your SIEM's language

Keep it safe:

- Logs contain client addresses, user names and sometimes tokens; policies and Terraform describe your weaknesses. Use only approved tools and remove identifiers
- AI happily suggests "disable rule 942100" or `"Action": "s3:*"` because it makes the error go away. Every exclusion and every policy needs to be as narrow as the evidence, and you test it
- Attackers use AI to scan for exposed metadata endpoints, leaked keys and weak APIs faster than before ([[S11 - AI-Enabled Attacks]]). Time to fix shrinks; see [[S12 - AI in the Blue Team]] for the defender's side

## Certifications

- CompTIA Security+ (SY0-701)
- CompTIA CySA+ (CS0-003)
- AWS Certified Security - Specialty or Microsoft AZ-500 (later, once you work with one cloud)

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom.

1. [[Web Attacks in Logs & the OWASP Top 10]]: Tell the noise from the few requests that worked
1. [[WAF Tuning, Headers & API Security]]: Block attacks without blocking customers, and harden the edge
1. [[Cloud Identity & Posture]]: Least privilege, IMDSv2, private storage, and scanning before and after deployment
1. [[Cloud Audit Logs & Detecting Cloud Attacks]]: Find stolen credentials in CloudTrail and respond in the right order

## Capstone task

> [!example] Scenario
> A small online shop asks you to look at its security after a customer complained about an order they did not place. The shop runs behind nginx on AWS. You get its web logs, the Terraform for its AWS account and a CloudTrail export. Use `lab/webcloud/` from a fresh `./up.sh`, the replay, `iac/before` and the CloudTrail recording.

- [ ] A short account of the web logs: which clients were scanners, which was credential stuffing, which account was taken over, and which customers' orders were read, with the log lines that prove each
- [ ] The application fix for the orders API (the ownership check) written down for the developers, and the login controls you recommend, with the reason a per-address rate limit alone is not enough
- [ ] The WAF running at paranoia level 2 in blocking mode with no customer blocked, each exclusion narrow and explained, and the before and after `weblog.py waf --all` output
- [ ] `headers.py` reporting 0 problems, with a note on how you would roll out the Content Security Policy on a real site
- [ ] `posture.sh iac/before` findings ordered by how much each contributed to the breach, and `iac/after` at 0 failed checks with every accepted finding explained
- [ ] An incident ticket for the CloudTrail recording: timeline, what was taken, the four hunt findings, and the response steps in order with the reason for that order
- [ ] One detection rule (SIEM query or Sigma) for instance credentials used outside their instance, with its known false positives

Done when the shop's owner could read your report, understand what happened and what to fix first, and a colleague could re-run every check from your notes.
