---
title: "Windows for Linux Admins"
parent: "[[S02 - Windows Endpoint & Server Security]]"
order: 1
status: sub-node
difficulty: easy
aliases:
  - "Windows SIDs"
  - "Windows security model"
  - "LSASS"
  - "UAC"
  - "Windows registry"
tags: [security, windows, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# Windows for Linux Admins

**Parent:** [[S02 - Windows Endpoint & Server Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Most alerts in a SOC come from Windows laptops and servers, so you need to read Windows evidence even if you never administer it. The good news: almost every Windows security idea has a Linux twin you already know. This note maps them, then teaches the pieces with no Linux twin that attackers care about most: SIDs, access tokens, UAC, LSASS and the registry.

> [!abstract] What you will be able to do after this note
> - Map users, groups, root, services, cron, `/etc` and `journald` to their Windows equivalents
> - Read a SID and recognise SYSTEM, the Administrators group and a normal user
> - Explain access tokens and why UAC gives an admin two of them
> - Explain why LSASS is the process attackers go after
> - Name the registry locations attackers use to persist
> - Build a Windows lab VM legally and for free

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.1 Hardening endpoints; 4.6 Identity and access management |
> | **CompTIA CySA+ (CS0-003)** | Windows system concepts used in analysis |

---

## 1. The Map from Linux to Windows

> [!model] Mental model: same jobs, different names
> Both systems have accounts with numeric IDs, groups that grant rights, an all-powerful account, background services, scheduled jobs, a central configuration store and a log system. Learn the Windows name for each, and Windows evidence stops looking foreign.

| Linux | Windows | Notes |
| :--- | :--- | :--- |
| UID / GID | **SID** (security identifier) | `S-1-5-21-...-1001` |
| `root` (UID 0) | **SYSTEM** (`S-1-5-18`), and members of **Administrators** | SYSTEM is more powerful than any admin user |
| `sudo` | **UAC** elevation, "Run as administrator" | |
| `/etc/passwd`, `/etc/shadow` | **SAM** database (local), **Active Directory** (domain) | Hashes live in SAM or AD, never in a readable file |
| PAM, `sshd` login | **Winlogon**, **LSASS** | LSASS checks every logon and keeps credentials in memory |
| systemd units | **Services** (`services.exe`, `sc.exe`, `Get-Service`) | Many run inside shared `svchost.exe` processes |
| cron, systemd timers | **Task Scheduler** (`schtasks`, `Get-ScheduledTask`) | |
| `/etc` config files | **Registry** (`HKLM`, `HKCU`) | |
| journald, `/var/log` | **Event Logs** (Security, System, Application, and many Operational logs) | Next note |
| SSH | **RDP**, WinRM / PowerShell remoting, also OpenSSH (built in) | |
| bash | **PowerShell** | Attackers love it; logging it is in the third note |
| file permissions, ACLs | **NTFS ACLs** | Inheritance is the default |

---

## 2. SIDs: Who Is This?

Every account and group has a SID. The structure tells you a lot:

```text
S-1-5-21-3463664321-2923530833-3546627382-1000
│ │ │  └──────────── machine or domain ──────────┘ └ RID (relative ID)
│ │ └ 21 = an account issued by a machine or domain
│ └ 5 = NT Authority
└ revision 1
```

Well-known SIDs you will see constantly:

| SID | Meaning |
| :--- | :--- |
| `S-1-5-18` | **SYSTEM** (Local System) |
| `S-1-5-19` / `S-1-5-20` | Local Service / Network Service |
| `S-1-5-32-544` | the local **Administrators** group |
| `S-1-5-32-545` | the local **Users** group |
| `S-1-5-32-555` | Remote Desktop Users |
| `...-500` | the built-in **Administrator** account (RID 500) |
| `...-501` | Guest |
| `...-512` / `...-513` | Domain Admins / Domain Users (on a non-domain machine, 513 is the group called *None*) |
| `...-1000` and up | normal accounts, in the order they were created |

Account names can be renamed; SIDs cannot. A renamed Administrator still ends in 500, so analysts check SIDs, not names. Names ending in `$` (`WIN-QALA5Q3KJ43$`) are **computer accounts**: the machine acting as itself, usually as SYSTEM.

---

## 3. Tokens, UAC and Integrity Levels

When you log on, LSASS builds an **access token**: your SID, your groups' SIDs and your privileges. Every process you start carries a copy, and Windows checks it against each object's ACL.

**UAC** gives an administrator **two tokens**: a filtered one without admin rights for everyday work, and a full one used only after an elevation prompt. That is why "I'm an admin" does not mean every program runs as admin. **Integrity levels** (Low, Medium, High, System) add a second check: a Medium process cannot write to a High one.

Privileges are rights that bypass normal checks, such as `SeDebugPrivilege` (open any process, including LSASS), `SeBackupPrivilege` (read any file) and `SeTcbPrivilege` (act as part of the operating system). Event 4672 logs a logon that received such privileges.

---

## 4. LSASS: Why Attackers Want It

`lsass.exe` (Local Security Authority Subsystem Service) verifies logons and keeps credential material in memory so you can reach file shares and other servers without typing your password again: NTLM hashes, Kerberos tickets, sometimes more. An attacker with admin rights who can read LSASS memory gets those credentials, including those of any admin who logged on to the machine, and moves on to other systems with them. Tools such as Mimikatz do exactly this.

The defences, covered in the fourth and fifth notes, are **Credential Guard**, **LSA protection**, the Defender rule that blocks credential stealing from LSASS, and not logging on to ordinary machines with highly privileged accounts.

---

## 5. The Registry and Persistence

The registry is a hierarchical database of settings. The hives that matter most:

| Hive | Holds |
| :--- | :--- |
| `HKLM\SYSTEM` | Services, drivers, boot configuration |
| `HKLM\SOFTWARE` | Machine-wide program settings |
| `HKLM\SAM`, `HKLM\SECURITY` | Local accounts and secrets (readable only by SYSTEM) |
| `HKCU` (`HKEY_USERS\<SID>`) | The current user's settings |

Places attackers use to start their code automatically (persistence), and that defenders watch:

- `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` and the same under `HKLM` (run at logon)
- New **services** (`HKLM\SYSTEM\CurrentControlSet\Services`)
- New **scheduled tasks**
- The user's **Startup** folder
- WMI event subscriptions

Microsoft's free **Autoruns** tool (Sysinternals) lists all of them on one screen.

---

## 6. A Windows Lab, Legally

Microsoft offers free evaluation versions: **Windows Server 2025** (180 days) and **Windows 11 Enterprise** (90 days), from the Microsoft Evaluation Center. Run them as VMs in your homelab with KVM ([[Virtualization - KVM & libvirt]]) or VirtualBox, on an isolated network. Take a snapshot after installation so you can reset after each experiment. S03 adds a domain controller.

**Practice:**

- [ ] Install a Windows Server 2025 evaluation VM, take a clean snapshot, and run `whoami /all` in a normal and an elevated prompt: compare the groups and privileges
- [ ] Run `Get-LocalUser | Select-Object Name, SID, Enabled` and find the RID 500 account
- [ ] Open Autoruns (Sysinternals) and list what starts at logon on a fresh install

---

## 7. What You Will Stumble Upon at Work

- **Alerts naming `NT AUTHORITY\SYSTEM`**: code running as the machine itself; normal for services, suspicious for things started from a user's Downloads folder.
- **Accounts ending in `$`**: computer accounts. A logon by `WS042$` is the machine, not a person.
- **"Disabled the Administrator account, so we're safe"**: check for other members of Administrators by SID `S-1-5-32-544`.
- **Admins who log on to every machine with a Domain Admin account**: every machine they touch then holds their credentials in LSASS.
- **Remote management through PowerShell remoting and RDP**: both appear in logs as logons, covered next.

---

## Read the Output

Real Windows Security log events from the DeepBlueCLI samples (the lab setup is in [[Windows Security Event Logs]]), printed with `jq`. Work out what they mean, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Something created an account. Who got which rights?
> ```text
> 16:22:39 4728 None S-1-5-21-3463664321-2923530833-3546627382-513 member=S-1-5-21-3463664321-2923530833-3546627382-1000
> 16:22:39 4720 IEUser S-1-5-21-3463664321-2923530833-3546627382-1000 member=-
> 16:22:39 4732 Users S-1-5-32-545 member=S-1-5-21-3463664321-2923530833-3546627382-1000
> 16:22:40 4732 Administrators S-1-5-32-544 member=S-1-5-21-3463664321-2923530833-3546627382-1000
> ```
> A user `IEUser` was created (4720) with RID 1000, the first normal account on the machine. Within one second it was added to *None* (RID 513, the default group on a non-domain machine), to Users (`-545`) and to **Administrators** (`-544`). Here it is a VM being set up, but a new account added straight to Administrators is a classic persistence step and should always alert.

---

## Self-Check Questions

> [!question]- 1. What is the Windows equivalent of a Linux UID?
> The SID (security identifier).

> [!question]- 2. Which SID is SYSTEM, and which is the local Administrators group?
> `S-1-5-18` is SYSTEM; `S-1-5-32-544` is the local Administrators group.

> [!question]- 3. Why do analysts check the RID rather than the account name for the built-in Administrator?
> The account can be renamed, but its SID always ends in 500.

> [!question]- 4. What does an account name ending in `$` mean?
> It is a computer account: the machine acting as itself.

> [!question]- 5. Why does an administrator have two tokens under UAC?
> A filtered token without admin rights for normal work, and a full token used only after elevation, so programs do not run as admin by default.

> [!question]- 6. Why is LSASS the main target after an attacker gets admin rights?
> It holds credential material (hashes, Kerberos tickets) for users who logged on, which lets the attacker reach other systems.

> [!question]- 7. Name three places Windows malware uses to start automatically.
> Run keys in the registry, new services, scheduled tasks, the Startup folder, WMI event subscriptions.

> [!question]- 8. What do `SeDebugPrivilege` and `SeBackupPrivilege` allow?
> Opening any process, including LSASS; and reading any file regardless of permissions.

> [!question]- 9. What is the Windows equivalent of cron, and of systemd units?
> Task Scheduler; services.

> [!question]- 10. How do you get a legal Windows lab for free?
> Microsoft's evaluation versions of Windows Server (180 days) and Windows 11 Enterprise (90 days), run as VMs with snapshots.

---

## Quick Cheat Sheet

| Goal | Command (on Windows) |
| :--- | :--- |
| Who am I, with groups and privileges | `whoami /all` |
| Local users with SIDs | `Get-LocalUser \| Select-Object Name, SID, Enabled` |
| Members of Administrators | `Get-LocalGroupMember -Group Administrators` |
| Services | `Get-Service`, `sc.exe query` |
| Scheduled tasks | `Get-ScheduledTask` |
| Run keys | `Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Run` |
| Everything that autostarts | Sysinternals Autoruns |

| SID | Meaning |
| :--- | :--- |
| `S-1-5-18` | SYSTEM |
| `S-1-5-32-544` / `-545` | Administrators / Users |
| RID 500 / 501 | built-in Administrator / Guest |
| RID 512 / 513 | Domain Admins / Domain Users |

---

## Connections

- **Parent:** [[S02 - Windows Endpoint & Server Security]]
- **Related:** [[Users and Groups]], [[Super User]], [[Sudoers & PAM]], [[Virtualization - KVM & libvirt]], [[Cron Jobs]]
