---
title: "S03 - Active Directory & Entra ID"
parent: "[[Security Roadmap]]"
order: 203
status: core-concept
track: security
planned: true
requires:
  - "[[S02 - Windows Endpoint & Server Security]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S03 - Active Directory & Entra ID

**Parent:** [[Security Roadmap]] | **Previous:** [[S02 - Windows Endpoint & Server Security]] | **Next:** [[S04 - Network Security Monitoring]]

> [!info] Planned spine
> Understand how most companies manage identity, how it is attacked, and how to see and stop it.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[S02 - Windows Endpoint & Server Security]]

Already in your notes:

- [[Central Login - LDAP, SSSD & Active Directory]]
- [[Sudoers & PAM]]

## What this spine will cover

- AD structure: domains, OUs, groups, Group Policy, sites and replication
- Kerberos and NTLM in practice: tickets, delegation, why NTLM relay still works
- Common attacks and their traces: password spraying, Kerberoasting, AS-REP roasting, pass-the-hash, DCSync, ADCS certificate abuse
- Tiered administration and privileged access workstations; protected users; gMSA for services
- Auditing AD: BloodHound Community Edition and PingCastle from the defender's side
- Microsoft Entra ID: sign-in and audit logs, conditional access, Identity Protection, hybrid sync
- Phishing-resistant MFA and passkeys in Entra; token theft and device-code phishing

## Certifications

- Microsoft SC-300 (Identity and Access Administrator)
- SC-200 identity parts

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
