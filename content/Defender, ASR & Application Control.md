---
title: "Defender, ASR & Application Control"
parent: "[[S02 - Windows Endpoint & Server Security]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Microsoft Defender"
  - "Attack surface reduction rules"
  - "App Control for Business"
  - "WDAC"
  - "AppLocker"
  - "Credential Guard"
  - "LSA protection"
  - "BitLocker"
tags: [security, windows, edr, hardening]
category: Security Roadmap
verified: 2026-12-18
---

# Defender, ASR & Application Control

**Parent:** [[S02 - Windows Endpoint & Server Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Modern Windows ships with strong protections that are often switched off, left in their weakest mode, or never checked. This note covers the built-in stack a security-minded admin should know: Microsoft Defender Antivirus and its EDR, attack surface reduction rules, application control, the protections around credentials, and disk encryption. Knowing what each blocks tells you what an alert means and what was missing when an attack succeeded.

> [!abstract] What you will be able to do after this note
> - Explain the difference between antivirus, EDR and XDR
> - Check Defender's status, including real-time, cloud and tamper protection
> - Roll out attack surface reduction rules in audit mode first, then block
> - Choose between App Control for Business and AppLocker
> - Explain how Credential Guard and LSA protection stop credential theft from LSASS
> - Check BitLocker and the firewall profiles

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.1 Hardening endpoints; 4.5 EDR/XDR, application allow-listing; 3.3 Data protection (encryption) |
> | **Microsoft SC-200** | Defender for Endpoint |

---

## 1. Antivirus, EDR, XDR

> [!model] Mental model: AV blocks known bad, EDR records everything and lets you respond
> Antivirus decides whether a file or behaviour is malicious and blocks it. EDR (endpoint detection and response) also records what happens on the machine (processes, network, files, registry) and sends it to a console, where analysts investigate, hunt and respond: isolate the machine, kill a process, collect files. XDR joins that with email, identity and cloud signals.

- **Microsoft Defender Antivirus**: built into Windows, with real-time protection, **cloud-delivered protection** (new threats judged in seconds by Microsoft's cloud) and **tamper protection** (stops malware, and admins outside the console, from turning it off).
- **Microsoft Defender for Endpoint** (Plan 1, Plan 2, and Defender for Business for small companies): the EDR, with device isolation, live response and advanced hunting in KQL. Other common EDRs are CrowdStrike Falcon, SentinelOne and Sophos; the ideas are the same.
- **Microsoft Defender XDR**: the combined console for endpoint, email (Defender for Office 365), identity (Defender for Identity) and cloud apps.

Checking a machine:

```powershell
Get-MpComputerStatus | Select-Object AMServiceEnabled, RealTimeProtectionEnabled, IsTamperProtected, AntivirusSignatureLastUpdated
Get-MpPreference | Select-Object MAPSReporting, ExclusionPath, ExclusionProcess
Get-MpThreatDetection | Select-Object -First 5
```

**Exclusions** are a favourite attacker target and a common misconfiguration: a whole `C:\` drive or `C:\Users` excluded "for performance" makes the antivirus useless there. Review them.

---

## 2. Attack Surface Reduction (ASR) Rules

ASR rules block specific behaviours that malware uses and normal users rarely do. Some of the most valuable:

- Block **credential stealing from LSASS** (`9e6c4e1f-7d60-472f-ba1a-a39ef669e4b2`)
- Block **Office applications from creating child processes**
- Block **executable content from email and webmail**
- Block **JavaScript or VBScript from launching downloaded executable content**
- Block **process creations from PSExec and WMI commands**
- Block **abuse of exploited vulnerable signed drivers**
- Use **advanced protection against ransomware**

Roll them out safely: **audit mode** first (events are logged, nothing is blocked), review what would have been blocked, add exclusions for real business needs, then switch to **block**. In companies this is done with Intune or Group Policy; on one machine:

```powershell
Add-MpPreference -AttackSurfaceReductionRules_Ids 9e6c4e1f-7d60-472f-ba1a-a39ef669e4b2 -AttackSurfaceReductionRules_Actions AuditMode
Get-MpPreference | Select-Object AttackSurfaceReductionRules_Ids, AttackSurfaceReductionRules_Actions
```

ASR events go to `Microsoft-Windows-Windows Defender/Operational` (1121 blocked, 1122 audited).

---

## 3. Application Control

Antivirus asks "is this known bad?". Application control asks "is this **allowed**?", and blocks everything else, which stops unknown and AI-generated malware that no signature has seen yet.

| Option | Notes |
| :--- | :--- |
| **App Control for Business** (formerly Windows Defender Application Control, WDAC) | Microsoft's recommended option; rules by signer, path, hash or reputation; can also enforce Constrained Language Mode for PowerShell |
| **AppLocker** | Older and simpler, per-user rules; still supported, easier to bypass |
| **Smart App Control** | Consumer feature on clean Windows 11 installs |

Start with servers that run a fixed set of software (they are easiest), in audit mode, and allow by **publisher signature** rather than by path, since attackers can write to many paths.

---

## 4. Protecting Credentials

From [[Windows for Linux Admins]]: LSASS holds credentials, and attackers with admin rights try to read it. Layers that stop them:

- **Credential Guard**: uses virtualisation-based security (VBS) to keep secrets in an isolated environment LSASS can ask but not read. It is on by default on many Windows 11 Enterprise and Education machines that meet the hardware requirements; check with `msinfo32` (Virtualization-based security section).
- **LSA protection** (RunAsPPL): runs LSASS as a protected process, so only signed, trusted code can open it.
- **The ASR rule** blocking credential stealing from LSASS.
- **Administrative hygiene**: privileged accounts log on only to the systems they administer, so their credentials are never in an ordinary laptop's memory (tiering, S03).

---

## 5. Disk Encryption and Firewall

**BitLocker** protects data on lost or stolen laptops. Store recovery keys in Entra ID or Active Directory, never only on the machine:

```powershell
Get-BitLockerVolume | Select-Object MountPoint, VolumeStatus, ProtectionStatus, EncryptionMethod
```

**Windows Firewall** has three profiles (Domain, Private, Public). All should be on, with inbound blocked by default; a laptop on hotel Wi-Fi uses Public.

```powershell
Get-NetFirewallProfile | Select-Object Name, Enabled, DefaultInboundAction
```

**Practice:**

- [ ] On your Windows VM, run the Defender, BitLocker and firewall checks above and note anything off or excluded
- [ ] Add the LSASS ASR rule in audit mode, then check `msinfo32` for Credential Guard and VBS
- [ ] Read Microsoft's list of ASR rules and pick five for a small office, with a reason each

---

## 6. What You Will Stumble Upon at Work

- **Defender in passive mode** because another antivirus is installed: fine with an EDR from another vendor; dangerous if that product was removed and nobody turned Defender back on.
- **Exclusions that grow over time**: each added for a slow application, none ever removed.
- **ASR rules stuck in audit mode** for years.
- **Alerts for blocked behaviour**: a block is good news, but find out how the attacker got far enough to trigger it.
- **"Tamper protection prevented a change"**: someone, or something, tried to turn protection off.

---

## Read the Output

Real Security log events from a Mimikatz run (DeepBlueCLI samples, converted as in [[Windows Security Event Logs]]):

```bash
jq -r 'select(.id==4673) | "\(.time[11:19]) \(.SubjectUserName) \(.ProcessName) \(.PrivilegeList)"' \
  mimikatz-privesc-hashdump.jsonl | uniq -c
```

Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What does this tell you, and what would have stopped it?
> ```text
>       4 18:08:29 Sec504 C:\Tools\mimikatz\mimikatz.exe SeTcbPrivilege
>       1 18:09:39 Sec504 C:\Windows\System32\svchost.exe SeTcbPrivilege
> ```
> Event 4673 means a privileged service was called. Mimikatz used `SeTcbPrivilege` ("act as part of the operating system") four times within the same second: it was running with admin-level rights and going after credentials. The tool name is obvious here, but attackers rename it, so the detection should be the behaviour. Credential Guard, LSA protection and the LSASS ASR rule would each have stopped it from reading credentials; Defender would normally block the known binary outright.

---

## Self-Check Questions

> [!question]- 1. What does an EDR add to antivirus?
> Continuous recording of endpoint activity, a console to investigate and hunt, and response actions such as isolating a machine or killing a process.

> [!question]- 2. What does tamper protection prevent?
> Malware, or anyone outside the management console, turning Defender's protections off.

> [!question]- 3. Why are broad antivirus exclusions dangerous?
> Anything in an excluded path or process is not scanned; attackers look for and abuse them.

> [!question]- 4. How do you roll out ASR rules safely?
> Audit mode first, review the events, add needed exclusions, then switch to block.

> [!question]- 5. Name two high-value ASR rules.
> Block credential stealing from LSASS; block Office applications from creating child processes (also: block executable content from email, block process creation from PSExec and WMI).

> [!question]- 6. How is application control different from antivirus?
> It allows only approved software and blocks everything else, rather than blocking known-bad files.

> [!question]- 7. Which application control option does Microsoft recommend today?
> App Control for Business (formerly WDAC).

> [!question]- 8. How does Credential Guard protect credentials?
> It keeps secrets in a virtualisation-isolated environment that LSASS can use but cannot expose to code that reads its memory.

> [!question]- 9. Where should BitLocker recovery keys be stored?
> In Entra ID or Active Directory (or another central escrow), not only on the device.

> [!question]- 10. Which firewall profile applies on a hotel network, and what should its inbound default be?
> Public; block inbound by default.

---

## Quick Cheat Sheet

| Goal | Command (on Windows) |
| :--- | :--- |
| Defender status | `Get-MpComputerStatus` |
| Exclusions and settings | `Get-MpPreference` |
| Recent detections | `Get-MpThreatDetection` |
| ASR rule in audit mode | `Add-MpPreference -AttackSurfaceReductionRules_Ids <GUID> -AttackSurfaceReductionRules_Actions AuditMode` |
| ASR events | Defender/Operational 1121 (blocked), 1122 (audit) |
| Credential Guard / VBS | `msinfo32` |
| BitLocker | `Get-BitLockerVolume` |
| Firewall | `Get-NetFirewallProfile` |

---

## Connections

- **Parent:** [[S02 - Windows Endpoint & Server Security]]
- **Related:** [[Windows for Linux Admins]], [[PowerShell & Sysmon Logging]], [[LUKS Disk Encryption]], [[S07 - Endpoint Detection & Threat Hunting]]
