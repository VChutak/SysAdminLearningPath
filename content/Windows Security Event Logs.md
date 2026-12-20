---
title: "Windows Security Event Logs"
parent: "[[S02 - Windows Endpoint & Server Security]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Windows event IDs"
  - "Event ID 4624"
  - "Event ID 4625"
  - "Logon types"
  - "EVTX"
  - "Audit policy"
tags: [security, windows, logs, detection]
category: Security Roadmap
verified: 2026-12-18
---

# Windows Security Event Logs

**Parent:** [[S02 - Windows Endpoint & Server Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Windows writes its security evidence to event logs: who logged on and how, which accounts were created, which services were installed, which processes started, and whether someone cleared the logs. A SOC analyst reads these every day, usually through a SIEM. Here you read real ones, recorded while attack tools ran on lab machines, with the Linux tools you already know.

> [!abstract] What you will be able to do after this note
> - Name the core Security, System and PowerShell event IDs and what each proves
> - Read logon types and failure codes in events 4624 and 4625
> - Convert `.evtx` files to JSON lines on Linux and query them with `jq`
> - Recognise password guessing, password spraying, a new admin account, a remotely installed service and log tampering in real logs
> - Check and set the audit policy, and know why default log sizes are too small

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.4 Monitoring (log data); 4.9 Data sources for investigations |
> | **CompTIA CySA+ (CS0-003)** | Log analysis, indicators of compromise on Windows |
> | **Blue Team Level 1** | SIEM and Windows event log analysis |

---

## 1. Where the Logs Are

> [!model] Mental model: event ID first, then the fields
> Every Windows event has a log (channel), an ID and a set of named fields. The ID tells you what happened (4625 is a failed logon); the fields tell you who, from where and how (account, source IP, logon type, failure code). Learn about twenty IDs and you can read most of what a SOC sees.

The main logs, in `C:\Windows\System32\winevt\Logs\*.evtx`:

- **Security**: logons, accounts, groups, privileges, process creation, audit changes. Only written if the audit policy says so.
- **System**: services, drivers, the Event Log service itself.
- **Application**: programs.
- **Microsoft-Windows-PowerShell/Operational**, **Sysmon/Operational**, **Windows Defender/Operational**, **TaskScheduler/Operational** and hundreds more.

---

## 2. The Event IDs That Matter

| ID | Log | Means | Watch for |
| :--- | :--- | :--- | :--- |
| **4624** | Security | Successful logon | Unusual logon type, source or time; admin logons to workstations |
| **4625** | Security | Failed logon | Many from one source (guessing) or across many accounts (spraying) |
| **4648** | Security | Logon with explicit credentials (`runas`, connecting with another account) | One account trying many others |
| **4672** | Security | Special privileges assigned to a new logon | Admin-equivalent logons |
| **4688** | Security | A process was created | Odd parents, encoded commands, tools from user folders |
| **4697** / **7045** | Security / System | A service was installed | Random names, executables in odd paths, `cmd.exe` as a service |
| **4698** | Security | A scheduled task was created | Persistence |
| **4720** | Security | A user account was created | Outside a change ticket |
| **4728** / **4732** / **4756** | Security | Member added to a global / local / universal group | Additions to Administrators or Domain Admins |
| **4740** | Security | An account was locked out | Guessing, or a stale password on a phone |
| **4719** | Security | The audit policy was changed | Blinding the logs |
| **1102** | Security | The Security log was cleared | Almost never legitimate |
| **104** | System | Another log was cleared | Same |
| **7040** | System | A service's start type changed | The Event Log service being disabled |
| **4104** | PowerShell/Operational | A PowerShell script block ran | Third note |

**Logon types** in 4624 and 4625:

| Type | Meaning |
| :--- | :--- |
| 2 | Interactive: at the keyboard |
| 3 | Network: file shares, many remote tools, SMB |
| 4 | Batch: scheduled tasks |
| 5 | Service: a service starting |
| 7 | Unlock |
| 8 | Network with cleartext password (old IIS basic auth) |
| 9 | New credentials (`runas /netonly`) |
| 10 | RemoteInteractive: **RDP** |
| 11 | Cached interactive: a laptop logging on with cached domain credentials |

**Failure codes** in 4625 (the `SubStatus` field): `0xC000006A` wrong password for a real account, `0xC0000064` no such user, `0xC0000072` account disabled, `0xC0000234` account locked out, `0xC0000071` password expired. "Wrong password for a real account" thousands of times is guessing that knows the username.

Try it: pick a sample or paste an event from your own Event Viewer (Details tab, XML View) and see what each field means and what an analyst would flag.

```explore winevent
```

---

## 3. Lab: Real Windows Logs on Linux

The [DeepBlueCLI](https://github.com/sans-blue-team/DeepBlueCLI) project from the SANS blue team publishes `.evtx` files recorded while attack tools ran on lab machines. A small Python converter turns them into one JSON object per event. It needs the `evtx` parser in a virtual environment:

```bash
python3 -m venv ~/venvs/evtx && . ~/venvs/evtx/bin/activate
pip install evtx
mkdir -p ~/winlogs && cd ~/winlogs
```

Save the converter as `evtx2jsonl.py`:

```python
"""evtx2jsonl.py FILE.evtx...: print one JSON object per Windows event, flattened for jq.
Needs: pip install evtx"""
import json, sys
from evtx import PyEvtxParser

for path in sys.argv[1:]:
    for rec in PyEvtxParser(path).records_json():
        ev = json.loads(rec["data"])["Event"]
        sysd = ev.get("System", {})
        eid = sysd.get("EventID")
        if isinstance(eid, dict):                       # <EventID Qualifiers="..">7045</EventID>
            eid = eid.get("#text")
        out = {
            "time": sysd.get("TimeCreated", {}).get("#attributes", {}).get("SystemTime"),
            "id": int(eid),
            "channel": sysd.get("Channel"),
            "computer": sysd.get("Computer"),
        }
        data = ev.get("EventData") or {}
        if not data and isinstance(ev.get("UserData"), dict):   # e.g. 1102/104 log cleared
            data = next(iter(ev["UserData"].values()), {})
        if isinstance(data, dict):
            out.update({k: v for k, v in data.items() if k != "#attributes"})
        print(json.dumps(out, default=str))
```

And the download script as `get-samples.sh`, then run it:

```bash
# get-samples.sh: download real Windows event logs from the DeepBlueCLI project (SANS)
# and convert them to JSON lines. Recorded on lab machines during real attack tools' runs.
mkdir -p evtx && cd evtx
base=https://raw.githubusercontent.com/sans-blue-team/DeepBlueCLI/master/evtx
for f in new-user-security password-spray smb-password-guessing-security many-events-security \
         metasploit-psexec-native-target-security metasploit-psexec-native-target-system \
         disablestop-eventlog mimikatz-privesc-hashdump psattack-security \
         Powershell-Invoke-Obfuscation-many; do
  curl -sSfLO "$base/$f.evtx" && python3 ../evtx2jsonl.py "$f.evtx" > "$f.jsonl"
done
wc -l *.jsonl
```

```bash
bash get-samples.sh && cd evtx
```

Five investigations follow. Each is the kind of question a SOC asks.

**Password guessing over SMB.** Who failed, from where, how, and why?

```bash
jq -r 'select(.id==4625) | "\(.IpAddress) \(.TargetUserName) logon type \(.LogonType) \(.SubStatus)"' \
  smb-password-guessing-security.jsonl | sort | uniq -c | sort -rn
jq -r 'select(.id==4625) | .time[0:16]' smb-password-guessing-security.jsonl | uniq -c
```

**Password spraying.** One account trying many others:

```bash
jq -r 'select(.id==4648) | "\(.SubjectUserName) -> \(.TargetUserName) @ \(.TargetServerName)"' \
  password-spray.jsonl | sort | uniq -c | sort -rn | head -5
jq -r 'select(.id==4648) | .TargetUserName' password-spray.jsonl | sort -u | wc -l
jq -r 'select(.id==4648) | .time' password-spray.jsonl | sed -n '1p;$p'
```

**A new account.** What was created, and which groups did it join?

```bash
jq -r '"\(.time[11:19]) \(.id) \(.TargetUserName) \(.TargetSid) member=\(.MemberSid // "-")"' new-user-security.jsonl
```

**A remotely installed service** (the way PsExec-style tools run commands):

```bash
jq -r 'select(.id==7045) | "\(.time[11:19]) \(.ServiceName) | \(.ImagePath) | \(.AccountName)"' \
  metasploit-psexec-native-target-system.jsonl
```

**Log tampering** across all files:

```bash
jq -r 'select(.id==1102 or .id==104) | "\(.time) \(.computer) \(.id) cleared \(.channel) log, by \(.SubjectUserName)"' *.jsonl
jq -r 'select(.id==7040) | "\(.time[11:19]) \(.param1): \(.param2) -> \(.param3)"' disablestop-eventlog.jsonl
```

**Practice:**

- [ ] Run all five investigations and write a two-line verdict for each: what happened, and what you would do
- [ ] Count logon types in `many-events-security.jsonl` and explain why type 5 dominates
- [ ] Write a `jq` filter that prints every 4732 event where the group is Administrators; this is the core of a detection rule

---

## 4. Audit Policy and Log Size

The Security log only records what the **audit policy** asks for, and the defaults miss important things. Use the **Advanced Audit Policy** (set by Group Policy or Intune in companies):

```powershell
auditpol /get /category:*                                     # what is audited now
auditpol /set /subcategory:"Process Creation" /success:enable # event 4688
```

Also enable **"Include command line in process creation events"** (Group Policy: Administrative Templates, System, Audit Process Creation); without it, 4688 shows the program but not its arguments. Microsoft's security baselines and the CIS Benchmarks list recommended settings.

The default Security log size is small (20 MB on many versions) and overwrites itself within hours on a busy server. Increase it, and **forward events off the machine** with Windows Event Forwarding or an agent (Wazuh, Elastic Agent, Splunk, Microsoft Sentinel's Azure Monitor Agent), so an attacker who clears the local log does not erase your evidence.

On a Windows machine, the native way to query:

```powershell
Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625; StartTime=(Get-Date).AddHours(-1)} |
  Select-Object TimeCreated, Message -First 5
```

---

## 5. What You Will Stumble Upon at Work

- **Type 3 failures from a service account** every few minutes: usually an application or a mapped drive with an old password, not an attack. Check the source host before escalating.
- **Lockouts (4740) from a phone**: a changed password still saved in a mail app.
- **1102 during maintenance**: almost never a good reason; ask for the change ticket.
- **Missing 4688 command lines**: the audit setting is off. Report it as a logging gap.
- **Time zones**: event times are stored in UTC; the Event Viewer shows local time. Use UTC in incident notes.

---

## Read the Output

Real output from the lab above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Failed logons on one server. What is happening?
> ```text
>    3558 192.168.198.149 Administrator logon type 3 0xc000006a
>       2 192.168.198.149 Administrator logon type 3 0xc0000072
>       1 192.168.198.149 JcDfcZTc logon type 3 0xc0000064
> ```
> One address tried the Administrator account about 3,560 times over the network (type 3, SMB) in under three minutes, and every attempt had a wrong password for an account that exists (`0xc000006a`). This is password guessing. Block the source, check for any 4624 from it, and make sure the built-in Administrator has a unique random password (LAPS, fifth note).

> [!output] One user, many accounts. What kind of attack?
> ```text
>      14 jwrig -> smisenar @ DESKTOP-JR78RLP
>       7 jwrig -> zmathis @ DESKTOP-JR78RLP
>       7 jwrig -> wstrzelec @ DESKTOP-JR78RLP
>       7 jwrig -> thessman @ DESKTOP-JR78RLP
>       7 jwrig -> tbennett @ DESKTOP-JR78RLP
> 41
> ```
> Password spraying: from one session, the user `jwrig` tried explicit credentials for 41 different accounts in about five minutes. Spraying tries a few common passwords against many accounts to stay under lockout limits, so count distinct target accounts per source, not failures per account.

> [!output] Two new services, both running as LocalSystem. Why are they suspicious?
> ```text
> 03:41:02 KgXItsbKgTJzdzwl | %SYSTEMROOT%\duKhLYUX.exe | LocalSystem
> 03:41:13 hgabms | cmd.exe /c echo hgabms > \\.\pipe\hgabms | LocalSystem
> ```
> Random service names, a random executable dropped straight into the Windows folder, and a "service" that is just a `cmd.exe` command writing to a named pipe. This is how remote execution tools in the PsExec family run code as SYSTEM. Event 7045 with random names or `cmd.exe`/`powershell.exe` in the image path should always alert.

> [!output] Two lines from the System log, 19 seconds apart. What was the attacker doing?
> ```text
> 21:04:32 Windows Event Log: auto start -> disabled
> 21:04:51 Windows Event Log: disabled -> auto start
> ```
> Someone disabled the Event Log service so the actions in between would not be recorded, then turned it back on. This is defence impairment. The gap itself is evidence: alert on 7040 for the Event Log service and on 1102/104, and rely on logs already forwarded to the SIEM.

---

## Self-Check Questions

> [!question]- 1. What do events 4624, 4625 and 4672 record?
> A successful logon, a failed logon, and special (admin-level) privileges assigned to a new logon.

> [!question]- 2. What are logon types 2, 3, 5 and 10?
> Interactive at the keyboard, network (SMB, shares), service, and RemoteInteractive (RDP).

> [!question]- 3. What does SubStatus `0xC000006A` mean, and why does it matter?
> Wrong password for an account that exists. The attacker knows a valid username.

> [!question]- 4. How do password guessing and password spraying look different in logs?
> Guessing: many failures against one account from one source. Spraying: a few attempts each against many accounts.

> [!question]- 5. Which events show an account added to the local Administrators group?
> 4732 (member added to a security-enabled local group) with the group SID `S-1-5-32-544`.

> [!question]- 6. Which events show a new service, and what makes one suspicious?
> 7045 in System and 4697 in Security. Random names, executables in unusual paths, or `cmd.exe` and `powershell.exe` commands as the image path.

> [!question]- 7. Which events show logs being cleared or the logging service being disabled?
> 1102 (Security log cleared), 104 (another log cleared), 7040 (the Event Log service start type changed), 4719 (audit policy changed).

> [!question]- 8. Why is event 4688 often less useful than it should be?
> The command line is only recorded if "Include command line in process creation events" is enabled.

> [!question]- 9. Why forward Windows logs to a central system?
> Local logs are small, overwrite quickly and can be cleared by an attacker. Forwarded copies survive.

> [!question]- 10. Event times in an investigation: which time zone?
> UTC, as Windows stores them; the Event Viewer converts to local time.

---

## Quick Cheat Sheet

| Goal | How |
| :--- | :--- |
| Convert `.evtx` on Linux | `python3 evtx2jsonl.py FILE.evtx > FILE.jsonl` |
| Count event IDs | `jq -r .id FILE.jsonl \| sort \| uniq -c \| sort -rn` |
| Failed logons by source | `jq -r 'select(.id==4625) \| "\(.IpAddress) \(.TargetUserName)"' FILE.jsonl \| sort \| uniq -c` |
| Query on Windows | `Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625}` |
| Audit policy | `auditpol /get /category:*` |
| Logon types | 2 console, 3 network, 4 batch, 5 service, 10 RDP, 11 cached |
| Failure codes | `6A` bad password, `64` no such user, `72` disabled, `234` locked |
| Tampering | 1102, 104, 7040 (Event Log service), 4719 |

---

## Connections

- **Parent:** [[S02 - Windows Endpoint & Server Security]]
- **Related:** [[Authentication Logs]], [[Reading & Filtering Logs]], [[Windows for Linux Admins]], [[Attack Lifecycle & MITRE ATT&CK]], [[S05 - SIEM & Detection Engineering]]
