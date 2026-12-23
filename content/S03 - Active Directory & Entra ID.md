---
title: "S03 - Active Directory & Entra ID"
parent: "[[Security Roadmap]]"
order: 203
status: core-concept
track: security
requires:
  - "[[S02 - Windows Endpoint & Server Security]]"
tags: [security, roadmap, active-directory, identity]
category: Security Roadmap
verified: 2026-12-23
difficulty: hard
outcome: "Explain how a company's identity system works on-premises and in the cloud, follow an attacker's path through it in real logs, and set the controls that cut those paths."
---

# S03 - Active Directory & Entra ID

**Parent:** [[Security Roadmap]] | **Previous:** [[S02 - Windows Endpoint & Server Security]] | **Next:** [[S04 - Network Security Monitoring]]

> [!info] Core Spine Node (Security track)
> Identity is where most serious intrusions are won or lost: ransomware crews aim for Domain Admin, and cloud attackers aim for tokens and admin roles. This spine teaches how Active Directory and Microsoft Entra ID work, how attackers move through them, and what a defender sees and changes.

> [!abstract] Spine node
> Five notes. The labs run a real Active Directory domain controller on Linux with Samba: you build the domain, Kerberoast a weak service account and crack its password, fix it, and watch your own changes in Samba's audit log. Real domain controller logs from the EVTX-ATTACK-SAMPLES project show password spraying, DCSync, pass-the-hash and GPO tampering. Entra ID has no free permanent lab, so its note uses a locally built practice token and optional trial tenants.

## Before you start

Builds on (learn these first):

- [[S02 - Windows Endpoint & Server Security]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Central Login - LDAP, SSSD & Active Directory]]
- [[Sudoers & PAM]]
- [[Time, Hostname & Locale]]
- [[DNS & Name Resolution]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Domains, DCs, forests, OUs, Group Policy, privileged groups, a Samba AD lab, LDAP reconnaissance as an ordinary user | [[Active Directory Fundamentals]] |
| The Kerberos flow, NTLM, Kerberoasting and cracking in the lab, AS-REP roasting, delegation, golden and silver tickets, event IDs and status codes, Kerberos password spraying in real logs | [[Kerberos & Kerberos Attacks]] |
| Attack paths and BloodHound, credential theft and pass-the-hash, ACL and GPO abuse, NTLM relay and AD CS (ESC1, ESC8), DCSync, detection in real DC logs | [[AD Attack Paths]] |
| Tiering and PAWs, password policy, Protected Users, gMSA and LAPS, relay and legacy protocol controls, DC audit policy, assessments, `krbtgt` reset, backup and forest recovery | [[Securing Active Directory]] |
| Tenants, apps and roles, hybrid sync (PHS, PTA, federation), Conditional Access, passkeys, PIM, break-glass, token theft, AiTM, device code and consent phishing, sign-in and audit logs | [[Entra ID & Hybrid Identity]] |

## Using AI here

Where it helps:

- Explaining an SDDL string, an LDAP filter, a Kerberos error or an Entra error code
- Drafting KQL or `jq` queries for a detection idea, which you then test against real logs
- Turning a PingCastle or BloodHound finding into a remediation plan to review

Keep it safe:

- Never paste real tokens, password hashes, ticket files, usernames or sign-in logs into an unapproved AI tool: a token is a live credential
- AI often invents event IDs, Graph permissions and PowerShell cmdlets: check them in Microsoft's documentation and in your lab
- Attackers use AI too, for convincing device code and consent phishing; see [[S11 - AI-Enabled Attacks]]

## Certifications

- Microsoft SC-300 (Identity and Access Administrator)
- Microsoft SC-200 (Security Operations Analyst): identity and Defender for Identity parts
- CompTIA Security+ (SY0-701): identity and access management

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Active Directory Fundamentals]]: Explain domains, domain controllers, forests, OUs, Group Policy, and the role of DNS, LDAP and Kerberos
1. [[Kerberos & Kerberos Attacks]]: Explain the Kerberos flow: TGT, service tickets, the KDC and the `krbtgt` account
1. [[AD Attack Paths]]: Explain an attack path as a graph of "who can do what to whom", and read one in BloodHound
1. [[Securing Active Directory]]: Explain tiered administration (the enterprise access model) and privileged access workstations
1. [[Entra ID & Hybrid Identity]]: Explain tenants, users, groups, app registrations, service principals and Entra roles

## Capstone task

> [!example] Scenario
> A small company runs one domain, `corp.lab`, set up years ago. A penetration tester's summary says: "Domain Admin in 40 minutes: password spray, Kerberoasted service account, GPO write access." Management asks you to reproduce the findings in a lab, fix them, and show that the same attack would now be blocked or seen.

- [ ] A Samba AD DC (or a Windows Server evaluation DC) with users, groups, a service account with an SPN and a helpdesk group, as in [[Active Directory Fundamentals]]
- [ ] The weaknesses reproduced: no lockout, a weak RC4 service account password you crack offline, and a helpdesk user with a reset-password or write right on an admin-relevant object. A Windows DC with the 2026 updates issues AES-only tickets by default, so there the RC4 weakness exists only if RC4 is allowed on that account (`msDS-SupportedEncryptionTypes`): set it on purpose and note it as the finding
- [ ] Audit logging on (Samba JSON audit or Windows advanced audit policy), and each attack step found in the logs with a `jq` or KQL query you saved
- [ ] Fixes applied: password and lockout policy, AES-only and a long password (or gMSA on Windows) for the service account, the unneeded ACL removed, admins in Protected Users and tested
- [ ] The attack repeated after the fixes, with what now fails and what now alerts written down
- [ ] A tier model of the lab (Tier 0, 1, 2) and a one-page `krbtgt` reset and DC restore plan, including where backups are kept
- [ ] An Entra ID section: a Conditional Access baseline as a table (with break-glass exclusions and device code blocked), and a response checklist for a stolen token
- [ ] A short report for a non-technical manager: three findings, what you changed, the remaining risk

Done when each original finding is either blocked or visible in your logs within minutes, someone else could repeat your fixes from your report, and you can explain the path from spraying to Domain Admin out loud in five minutes.
