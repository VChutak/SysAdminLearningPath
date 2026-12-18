---
title: "S02 - Windows Endpoint & Server Security"
parent: "[[Security Roadmap]]"
order: 202
status: core-concept
track: security
planned: true
requires:
  - "[[S01 - Security Foundations]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S02 - Windows Endpoint & Server Security

**Parent:** [[Security Roadmap]] | **Previous:** [[S01 - Security Foundations]] | **Next:** [[S03 - Active Directory & Entra ID]]

> [!info] Planned spine
> Run, read and harden Windows machines the way a SOC analyst and a mixed-environment sysadmin must.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[S01 - Security Foundations]]

Already in your notes:

- [[Users and Groups]]
- [[Authentication Logs]]

## What this spine will cover

- Windows internals for defenders: processes and services, the registry, scheduled tasks, WMI, users, groups, UAC, NTFS permissions
- PowerShell for admins and analysts: Get-WinEvent, Get-Process, Get-Service, remoting, and PowerShell 7
- Logging that matters: the Security, System and PowerShell logs, script block and module logging, the key event IDs (4624, 4625, 4688, 4697, 4698, 7045, 1102)
- Sysmon with a maintained configuration, and Windows Event Forwarding
- Microsoft Defender, attack surface reduction (ASR) rules, Smart App Control and application control (WDAC / App Control for Business)
- Hardening: security baselines, LAPS for local admin passwords, Credential Guard, BitLocker, removing SMBv1 and NTLMv1
- Patching Windows: update rings, WSUS and Intune basics

## Certifications

- Microsoft SC-200 (Security Operations Analyst), endpoint parts
- CompTIA Security+ hardening objectives

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
