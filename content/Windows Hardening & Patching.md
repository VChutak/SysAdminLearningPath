---
title: "Windows Hardening & Patching"
parent: "[[S02 - Windows Endpoint & Server Security]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Windows LAPS"
  - "SMB signing"
  - "NTLM"
  - "RDP security"
  - "LLMNR"
  - "Patch Tuesday"
  - "Windows security baseline"
tags: [security, windows, hardening, patching]
category: Security Roadmap
verified: 2026-12-18
---

# Windows Hardening & Patching

**Parent:** [[S02 - Windows Endpoint & Server Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Most Windows breaches do not need clever exploits. They use the same local admin password on every machine, old protocols that leak credentials, RDP open to the internet and patches that never arrived. This note is the hardening list that removes those paths, and how Windows patching works in a company today.

> [!abstract] What you will be able to do after this note
> - Explain why identical local admin passwords enable lateral movement, and fix it with Windows LAPS
> - Harden SMB: no SMBv1, signing required
> - Explain the problem with NTLM and LLMNR, and the plan to retire them
> - Secure RDP: never exposed to the internet, NLA, limited users
> - Describe Patch Tuesday, out-of-band updates and how companies deploy them
> - Apply a security baseline and check it

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.5 Mitigation techniques (patching, hardening, least privilege); 4.1 Secure baselines; 4.3 Vulnerability remediation |
> | **CompTIA CySA+ (CS0-003)** | Vulnerability remediation and configuration management |

---

## 1. Local Admin Passwords: Windows LAPS

> [!model] Mental model: one shared password is one key for every door
> If every laptop's built-in Administrator has the same password (set once in the image years ago), an attacker who extracts its hash from one machine can log on to all of them over the network. Unique, random, rotated passwords turn one compromised laptop back into one compromised laptop.

**Windows LAPS** (built into Windows since the April 2023 updates; the older "legacy LAPS" add-on is deprecated) gives each machine's local admin account a random password, rotates it, and stores it, optionally encrypted, in Active Directory or Entra ID. Admins read it when needed and every read is logged:

```powershell
Get-LapsADPassword -Identity WS042 -AsPlainText     # domain-joined, password in AD
Reset-LapsPassword                                   # on the machine: rotate now
```

Combine it with: daily users are not local admins, and the built-in Administrator is renamed or disabled if another managed admin account exists.

---

## 2. Old Protocols That Leak Credentials

**SMBv1** (used by WannaCry and NotPetya in 2017) is disabled by default on current Windows and should be removed everywhere:

```powershell
Get-SmbServerConfiguration | Select-Object EnableSMB1Protocol, RequireSecuritySignature, EncryptData
Set-SmbServerConfiguration -EnableSMB1Protocol $false -RequireSecuritySignature $true
```

**SMB signing** stops relay attacks, where an attacker passes a captured authentication on to another server. Windows 11 24H2 and Windows Server 2025 require it by default; older systems need it set by policy.

**NTLM** is the old challenge-response authentication. Its hashes can be cracked or relayed ("pass the hash"). Kerberos (S03) replaces it in domains. Microsoft has deprecated NTLM and removed NTLMv1 from Windows 11 24H2 and Server 2025. The practical plan: audit NTLM use (event logs under *NTLM/Operational*), fix the applications that need it, then restrict it.

**LLMNR and NetBIOS name resolution** answer "who is fileserv?" by broadcasting to the local network. Any machine can answer "me", and the victim sends it their NTLM authentication. Tools like Responder do this automatically on every network they are plugged into. Disable LLMNR (Group Policy: *Turn off multicast name resolution*) and NetBIOS over TCP/IP, and rely on DNS.

---

## 3. Remote Access: RDP and Remote Management

RDP exposed to the internet is one of the most common ways ransomware groups get in, through guessed or stolen passwords.

- **Never expose RDP (3389) to the internet.** Use a VPN with MFA, a ZTNA proxy or an RD Gateway with MFA.
- **Network Level Authentication (NLA)** on: the user authenticates before a session is created.
- **Limit who can log on** through RDP: only the *Remote Desktop Users* group, not all users.
- **Restricted Admin mode** or **Remote Credential Guard** for admins, so their credentials are not left on the server.
- **PowerShell remoting** (WinRM) is the better tool for administration: use HTTPS, and **JEA** (Just Enough Administration) to give helpdesk staff only specific commands.

Find exposure from the outside with `nmap -p 3389,445,5985,5986` against your own public addresses (with your written scope from S01).

---

## 4. Patching Windows

- **Patch Tuesday**: Microsoft releases security updates on the second Tuesday of every month. Monthly updates are **cumulative**: installing the latest one brings everything before it.
- **Out-of-band** updates arrive outside that schedule for actively exploited vulnerabilities. Check CISA KEV and Microsoft's Security Update Guide for "Exploited: Yes".
- **How companies deploy**: Windows Update for Business through Intune, or **Windows Autopatch** (Microsoft-managed rings); Configuration Manager for complex estates. **WSUS** is deprecated (no new features since 2024) and companies are moving off it. Windows Server 2025 also offers **hotpatching**, which installs most updates without a reboot.
- **Rings**: a small pilot group first, then broad deployment a few days later, with a deadline that forces the reboot.
- **End of support**: Windows 10 support ended on 14 October 2025; machines that remain need Extended Security Updates or replacement. Unsupported systems get no patches at all.

```powershell
Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 5
```

---

## 5. Baselines

A **baseline** is a tested set of security settings. Two common ones:

- **Microsoft security baselines** (Security Compliance Toolkit, and built into Intune), maintained for each Windows release.
- **CIS Benchmarks** for Windows 11 and Windows Server, with Level 1 (safe for most) and Level 2 (stricter).

Apply them through Group Policy or Intune, test on a pilot group, record exceptions with a reason, and check them regularly (the same idea as OpenSCAP on Linux in [[CIS Baselines & OpenSCAP]]).

**Practice:**

- [ ] On your Windows VM, check SMB settings, Defender and firewall, and write a short hardening report with fixes
- [ ] Disable LLMNR on the VM through local Group Policy (`gpedit.msc`), and NetBIOS over TCP/IP in the adapter settings
- [ ] Write a patch policy for a 50-person office: rings, deadlines, what happens with a KEV-listed vulnerability

---

## 6. What You Will Stumble Upon at Work

- **The golden image password**: the same local admin password on every machine since the image was built. LAPS is the first fix on many assessments.
- **"The printer/scanner/old NAS needs SMBv1"**: isolate it or replace it; don't keep SMBv1 on everything for one device.
- **Applications that break when NTLM is restricted**: find them in audit mode first.
- **RDP opened "temporarily" for a vendor**: still open a year later. Check from the outside.
- **Servers nobody reboots**: patches are installed but not active until the restart.

---

## Read the Output

Real Security log events (DeepBlueCLI samples, converted as in [[Windows Security Event Logs]]):

```bash
jq -r 'select(.id==4624) | "\(.LogonType) \(.TargetUserName) \(.IpAddress) \(.AuthenticationPackageName)"' \
  many-events-security.jsonl | awk '$1==3' | sort | uniq -c
```

Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Every network logon on this machine. What do they have in common, and why care?
> ```text
>      31 3 ANONYMOUS LOGON - NTLM
> ```
> All 31 network logons (type 3) were **anonymous** and used **NTLM**: null sessions, where something connects without credentials, usually to list shares or users. On old systems this is often harmless background traffic, but anonymous access and NTLM are both on the hardening list: restrict anonymous enumeration of accounts and shares, and audit what still needs NTLM before restricting it.

---

## Self-Check Questions

> [!question]- 1. Why does an identical local admin password on all machines help attackers?
> A hash extracted from one machine logs on to all the others over the network.

> [!question]- 2. What does Windows LAPS do?
> Sets a unique random local admin password per machine, rotates it, and stores it in AD or Entra ID with access logging.

> [!question]- 3. What attack does SMB signing stop?
> Relay attacks, where captured authentication is passed on to another server.

> [!question]- 4. Why is NTLM being retired?
> Its hashes can be cracked or reused (pass the hash) and relayed. Kerberos is stronger.

> [!question]- 5. How does LLMNR poisoning work?
> A victim broadcasts a name lookup, an attacker answers, and the victim sends its NTLM authentication to the attacker.

> [!question]- 6. What is the rule for RDP and the internet?
> Never expose it directly; use a VPN or ZTNA with MFA, or an RD Gateway with MFA.

> [!question]- 7. What is Patch Tuesday, and what is an out-of-band update?
> Microsoft's monthly security release on the second Tuesday; out-of-band updates are released outside that schedule, usually for exploited vulnerabilities.

> [!question]- 8. What does "cumulative update" mean?
> The latest monthly update contains all earlier fixes.

> [!question]- 9. Why patch in rings?
> A pilot group catches broken updates before they reach everyone.

> [!question]- 10. What happened to Windows 10 on 14 October 2025?
> Support ended; machines need Extended Security Updates or replacement.

> [!question]- 11. What is JEA?
> Just Enough Administration: PowerShell remoting endpoints that let users run only specific commands.

---

## Quick Cheat Sheet

| Goal | How (on Windows) |
| :--- | :--- |
| Read a LAPS password | `Get-LapsADPassword -Identity HOST -AsPlainText` |
| SMB settings | `Get-SmbServerConfiguration` |
| Disable SMBv1, require signing | `Set-SmbServerConfiguration -EnableSMB1Protocol $false -RequireSecuritySignature $true` |
| Turn off LLMNR | Group Policy: Turn off multicast name resolution |
| Installed updates | `Get-HotFix` |
| RDP | no internet exposure, NLA, Remote Desktop Users only |
| Baselines | Microsoft security baselines, CIS Benchmarks |
| Patch rhythm | Patch Tuesday monthly; out-of-band for exploited bugs; rings with deadlines |

---

## Connections

- **Parent:** [[S02 - Windows Endpoint & Server Security]]
- **Related:** [[Patch Management]], [[CIS Baselines & OpenSCAP]], [[S03 - Active Directory & Entra ID]], [[S08 - Vulnerability Management]]
