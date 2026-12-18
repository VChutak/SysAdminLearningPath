---
title: "S02 - Windows Endpoint & Server Security"
parent: "[[Security Roadmap]]"
order: 202
status: core-concept
track: security
requires:
  - "[[S01 - Security Foundations]]"
tags: [security, roadmap, windows]
category: Security Roadmap
verified: 2026-12-18
difficulty: medium
outcome: "Read Windows security evidence with confidence, from SIDs and logon types to PowerShell script blocks, and harden a Windows machine against the attacks that actually happen."
---

# S02 - Windows Endpoint & Server Security

**Parent:** [[Security Roadmap]] | **Previous:** [[S01 - Security Foundations]] | **Next:** [[S03 - Active Directory & Entra ID]]

> [!info] Core Spine Node (Security track)
> Run, read and harden Windows machines the way a SOC analyst and a mixed-environment sysadmin must. Most alerts you will triage come from Windows, so this spine comes before SIEM work.

> [!abstract] Spine node
> Five notes. The labs use real Windows event logs recorded while attack tools ran (the SANS DeepBlueCLI samples), converted to JSON on Linux and investigated with `jq`: password guessing and spraying, a new admin account, a remotely installed service, log clearing, an in-memory Mimikatz download and credential theft. Windows-side commands are for your own Windows evaluation VM.

## Before you start

Builds on (learn these first):

- [[S01 - Security Foundations]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Users and Groups]]
- [[Authentication Logs]]
- [[Reading & Filtering Logs]]
- [[Patch Management]]
- [[Virtualization - KVM & libvirt]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Linux-to-Windows map, SIDs and well-known SIDs, access tokens, UAC and integrity levels, privileges, LSASS, the registry and persistence locations, a free Windows lab | [[Windows for Linux Admins]] |
| The Security, System and Operational logs, the event IDs that matter, logon types and failure codes, converting `.evtx` to JSON on Linux, five investigations in real logs, audit policy, log size and forwarding | [[Windows Security Event Logs]] |
| Script block, module and transcription logging, hunting 4104 events, AMSI, Constrained Language Mode, removing PowerShell 2.0, Sysmon event IDs and configurations | [[PowerShell & Sysmon Logging]] |
| Antivirus vs EDR vs XDR, Defender status and exclusions, ASR rules in audit then block, App Control for Business and AppLocker, Credential Guard and LSA protection, BitLocker, firewall profiles | [[Defender, ASR & Application Control]] |
| Windows LAPS, SMBv1 and SMB signing, NTLM and LLMNR, RDP and remote management, Patch Tuesday and modern deployment, baselines | [[Windows Hardening & Patching]] |

## Using AI here

Where it helps:

- Explaining an unfamiliar event ID, field or PowerShell command
- Decoding and explaining an obfuscated script block (after you decode it yourself first)
- Drafting `jq` filters and Group Policy checklists for you to test

Keep it safe:

- Never paste real event logs with usernames, hostnames or IPs into an unapproved AI tool
- AI often invents event IDs and PowerShell parameters: check them in Microsoft's documentation and on your lab VM

## Certifications

- CompTIA Security+ (SY0-701): hardening, monitoring and data sources
- CompTIA CySA+ (CS0-003): Windows log analysis
- Microsoft SC-200 (Security Operations Analyst): the endpoint parts

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Windows for Linux Admins]]: Map users, groups, root, services, cron, `/etc` and `journald` to their Windows equivalents
1. [[Windows Security Event Logs]]: Name the core Security, System and PowerShell event IDs and what each proves
1. [[PowerShell & Sysmon Logging]]: Turn on script block, module and transcription logging, and know what each records
1. [[Defender, ASR & Application Control]]: Explain the difference between antivirus, EDR and XDR
1. [[Windows Hardening & Patching]]: Explain why identical local admin passwords enable lateral movement, and fix it with Windows LAPS

## Capstone task

> [!example] Scenario
> A small company's file server and two Windows laptops were set up years ago by a contractor and never reviewed. You have a Windows Server 2025 and a Windows 11 evaluation VM in your homelab playing those roles. Harden them, make sure you would see an attack, and prove it.

- [ ] Both VMs installed from evaluation media with a clean snapshot, on an isolated lab network
- [ ] An inventory of local accounts and Administrators members by SID, with every unexpected member explained or removed
- [ ] Advanced audit policy set for logons, account management, process creation with command lines, and policy changes; Security log size increased
- [ ] PowerShell script block logging on, PowerShell 2.0 absent, and Sysmon installed with a community configuration
- [ ] Defender real-time, cloud and tamper protection on, exclusions reviewed, three ASR rules in audit mode with their events checked
- [ ] SMBv1 off, SMB signing required, LLMNR and NetBIOS name resolution off, RDP limited to a group with NLA
- [ ] A unique local admin password per machine (Windows LAPS if you add the domain in S03, otherwise documented random passwords)
- [ ] A test: from a Linux VM, run a short password-guessing run against SMB with your rules of engagement, then find it in the logs with the `jq` methods from this spine
- [ ] A one-page report: what you changed, what you would now detect, and what is still missing

Done when the password-guessing test is visible in your logs within minutes, you can name the event IDs and fields that prove it, and someone else could repeat your hardening from your report.
