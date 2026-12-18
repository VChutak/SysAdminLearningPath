---
title: "AD Attack Paths"
parent: "[[S03 - Active Directory & Entra ID]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "DCSync"
  - "Pass-the-hash"
  - "BloodHound"
  - "ACL abuse"
  - "NTLM relay"
  - "AD CS attacks"
tags: [security, active-directory, attack, detection, windows]
category: Security Roadmap
verified: 2026-12-18
---

# AD Attack Paths

**Parent:** [[S03 - Active Directory & Entra ID]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Attackers rarely "hack the domain controller". They log on as one ordinary user, read the directory, and follow a chain of permissions, cached credentials and weak settings until one link gives them control of the domain. This note walks through the links that appear in real incidents, and finds each one in real domain controller logs.

> [!abstract] What you will be able to do after this note
> - Explain an attack path as a graph of "who can do what to whom", and read one in BloodHound
> - Describe pass-the-hash, ACL abuse, GPO abuse, NTLM relay, AD CS certificate abuse and DCSync in plain words
> - Find DCSync, pass-the-hash and GPO edits in real Security logs with `jq`
> - Name the event IDs and fields that prove each step, and what each attack needs to work

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.4 Indicators of malicious activity (credential attacks), 4.9 Data sources |
> | **CompTIA CySA+ (CS0-003)** | 1.2 Indicators of potentially malicious activity |
> | **Microsoft SC-200** | Defender for Identity alerts and investigation |

---

## 1. Attack Paths Are Graphs

> [!model] Mental model: a map of edges, not a list of bugs
> Every object in AD (users, groups, computers, GPOs) is a node. Every permission or session is an edge: *alice is a member of Helpdesk*, *Helpdesk can reset passwords on the Sales OU*, *a Domain Admin is logged on to PC07*. An attacker who controls any node can walk every edge leaving it. A domain is compromised when a path exists from "any user" to "Domain Admins", even if every single setting looked harmless on its own.

```flow
dir: right
title: A typical path from one phished user to the domain
Phished user | bob, no admin rights
-> member of
Helpdesk group | can reset passwords
-> reset password of
svc-backup | local admin on FS01
-> admin session on
FS01 | a Domain Admin logged on here
-> dump credentials
Domain Admin | full control
```

**BloodHound Community Edition** collects these nodes and edges (with the SharpHound or AzureHound collectors, or the Python `bloodhound-ce` collector from Linux) and finds the shortest paths for you. Attackers use it to plan; defenders use the same tool to find and cut paths before an attacker does. Reading a BloodHound path is mostly reading edge names:

| Edge | Means |
| :--- | :--- |
| `MemberOf` | Group membership, including nested groups |
| `AdminTo` | Local administrator on a computer |
| `HasSession` | That user is logged on there, so their credentials are in memory |
| `GenericAll`, `GenericWrite`, `WriteDacl`, `WriteOwner` | Control over the target object |
| `ForceChangePassword` | Can reset the target's password without knowing it |
| `AddMember` | Can add anyone to the group |
| `GPLink`, `GenericWrite` on a GPO | Can run code on every computer the GPO applies to |
| `DCSync` (`GetChanges` + `GetChangesAll`) | Can download every password hash in the domain |
| `ADCSESC1` and other `ADCSESC` edges | Can request a certificate that authenticates as someone else |

**Practice:**
- [ ] Draw the path above as boxes and arrows on paper, and for each edge write the setting that creates it and the setting that would remove it
- [ ] Read the BloodHound CE documentation page on edges and pick three you did not know

---

## 2. Credential Theft and Reuse

> [!model] Mental model: the hash is the password
> Windows NTLM authentication proves you know the password's NT hash, not the password itself. Kerberos keys are derived from the password too. So whoever steals a hash or a ticket from memory can authenticate as that user without ever cracking anything.

| Technique | What happens | Needs |
| :--- | :--- | :--- |
| **Credential dumping** | Read hashes and tickets from LSASS memory (Mimikatz, `comsvcs.dll` MiniDump, many others) | Local admin or SYSTEM on a machine where the victim is logged on |
| **Pass-the-hash** | Authenticate over NTLM with a stolen NT hash | The hash, and NTLM allowed on the target |
| **Overpass-the-hash / pass-the-key** | Use the hash or AES key to get a real Kerberos TGT | The hash or key |
| **Pass-the-ticket** | Inject a stolen TGT or service ticket into a session | The ticket |

Mimikatz's `sekurlsa::pth` starts a process with the stolen hash as its network credentials. On the attacker's machine this produces a **4624 logon type 9** (`NewCredentials`, the same as `runas /netonly`) with logon process **`seclogo`**: local actions run as the attacker, network logons use the stolen identity. Type 9 is rare in normal offices, so it is a good hunt.

**Why this matters for defence:** credential theft works only where privileged accounts log on to machines an attacker can reach. That is the reason for tiering (Domain Admins only log on to DCs and admin workstations), Credential Guard, LSA protection and unique local admin passwords, all in [[Securing Active Directory]] and [[Defender, ASR & Application Control]].

**Practice:**
- [ ] Explain in two sentences why changing a user's password defeats a stolen hash, but not a stolen Kerberos ticket until it expires
- [ ] Find logon type 9 in the logon types table in [[Windows Security Event Logs]]

---

## 3. Permission Abuse: ACLs and GPOs

> [!model] Mental model: AD permissions are as dangerous as group membership
> Every AD object has an access control list. Helpdesk tools, old migrations and "temporary" fixes leave rights like *Reset password* or *Write all properties* on accounts and OUs. Nobody audits them because they do not show up in group membership lists, but an attacker with those rights can take the target over.

Common abuses:

- **ForceChangePassword** on a user: reset the password, log on as them. Noisy (the user is locked out of their old password), so attackers prefer the next two.
- **GenericWrite** on a user: add an SPN to the account and Kerberoast it (**targeted Kerberoasting**, see [[Kerberos & Kerberos Attacks]]), or add a **shadow credential** (a key in `msDS-KeyCredentialLink`) and log on with a certificate.
- **WriteDacl / WriteOwner**: give yourself any right you like, then use it.
- **AddMember** on a privileged group: add yourself.
- **Write access to a GPO**: add a scheduled task or startup script, and it runs on every computer the GPO applies to. Edit a GPO linked to the Domain Controllers OU and your code runs on every DC.

Detecting it needs **directory service change auditing** (5136, "a directory service object was modified") with an audit SACL on the objects you care about. It shows who changed which attribute on which object. **4738** (user account changed) and **4742** (computer account changed) are logged by default account management auditing but do not say which attribute changed. Two well-known GPO GUIDs are worth memorising:

| GUID | GPO |
| :--- | :--- |
| `{31B2F340-016D-11D2-945F-00C04FB984F9}` | Default Domain Policy (applies to every computer and user) |
| `{6AC1786C-016F-11D2-945F-00C04FB984F9}` | Default Domain Controllers Policy (applies to every DC) |

**Practice:**
- [ ] In your Samba lab from [[Active Directory Fundamentals]], create the kind of edge helpdesk tools leave behind: give bob the "Reset Password" right (GUID `00299570-246d-11d0-a768-00aa006e0529`) on `svc-sql`, then read it back. `dsacl get` prints the whole ACL as one SDDL line, so split it into entries:

  ```bash
  A='-H ldap://127.0.0.1 -U administrator'
  BOB=$(samba-tool user show bob $A | awk '/^objectSid/{print $2}')
  samba-tool dsacl set --objectdn="CN=svc-sql,CN=Users,DC=corp,DC=lab" \
    --sddl="(OA;;CR;00299570-246d-11d0-a768-00aa006e0529;;$BOB)" $A
  samba-tool dsacl get --objectdn="CN=svc-sql,CN=Users,DC=corp,DC=lab" $A | tr '(' '\n' | grep -i 00299570
  ```

  The last line should print `OA;;CR;00299570-...;;S-1-5-21-...-1104)`: an object-specific (`OA`) control-access right (`CR`) for bob's SID. While you have the full ACL on screen, find `(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;AO)`: **Account Operators** have full control of this ordinary user by default, which is why that group counts as privileged
- [ ] Write one sentence on why an edit to the Default Domain Controllers Policy is an incident until proven otherwise

---

## 4. Relay and Certificate Attacks

> [!model] Mental model: make a machine authenticate to you, then pass it on
> Windows machines authenticate automatically when asked: to a file share, a printer, a web proxy. An attacker who can trigger that authentication and forward it, unchanged, to another server becomes that user or machine on the second server. The defence is to require signing or channel binding everywhere, so a relayed authentication is refused.

**NTLM relay** steps:

1. **Get an authentication.** Poison LLMNR or NBT-NS name lookups on the local network (Responder), wait for a user to mistype a share name, or **coerce** a server into authenticating with tricks such as PetitPotam or the printer bug.
2. **Relay it** (impacket `ntlmrelayx`) to a server that does not require signing: SMB without signing, LDAP without signing or channel binding, or the AD CS web enrolment page.
3. **Use the session**: dump hashes, add a computer account, write `msDS-AllowedToActOnBehalfOfOtherIdentity` for resource-based constrained delegation, or request a certificate.

**AD Certificate Services (AD CS)** is the most common path to domain admin in modern assessments. Certificates can be used to log on (PKINIT), and misconfigured templates let ordinary users obtain one for any account. The research paper "Certified Pre-Owned" named the misconfigurations **ESC1** to **ESC8**, and later research added more (ESC9 to ESC16 at the time of writing):

| Name | The problem |
| :--- | :--- |
| **ESC1** | A template lets the requester choose the subject name (`ENROLLEE_SUPPLIES_SUBJECT`) and allows client authentication: request a certificate "for Administrator" |
| **ESC4** | Ordinary users can edit a template, so they turn it into ESC1 |
| **ESC8** | The web enrolment page accepts NTLM over HTTP: relay a DC's authentication to it and get a certificate for the DC |

Tools: Certipy (attack and audit from Linux), Locksmith and PSPKIAudit (audit from Windows). A stolen certificate stays valid after a password change, until it expires or is revoked.

**Practice:**
- [ ] Explain why disabling LLMNR and requiring SMB signing (both in [[Windows Hardening & Patching]]) break step 1 and step 2
- [ ] Read the ESC1 description in the Certipy wiki and list the three template settings that together create it

---

## 5. DCSync and Domain Dominance

> [!model] Mental model: pretend to be a domain controller
> DCs copy changes to each other with the directory replication protocol (MS-DRSR). An account with the two replication rights can ask a DC "send me everything", including every password hash and the `krbtgt` key. No code runs on the DC and nothing touches LSASS there; it looks like normal replication, except that it comes from something that is not a DC.

The two rights, as they appear in **4662** events ("an operation was performed on an object") on the domain object:

| GUID | Right |
| :--- | :--- |
| `1131f6aa-9c07-11d1-f79f-00c04fc2dcd2` | DS-Replication-Get-Changes |
| `1131f6ad-9c07-11d1-f79f-00c04fc2dcd2` | DS-Replication-Get-Changes-All (includes secrets) |
| `89e95b76-444d-4c62-991a-0facbeda640c` | DS-Replication-Get-Changes-In-Filtered-Set |

**The detection rule:** 4662 with one of these GUIDs where the subject is **not a domain controller computer account** (names ending in `$` that belong to DCs). Real DCs replicate constantly, so the subject is what matters. This event needs "Audit Directory Service Access" enabled on DCs.

What attackers do with the result:

| Attack | Needs | Recovery |
| :--- | :--- | :--- |
| **Golden ticket** | The `krbtgt` hash; forge a TGT for anyone | Reset `krbtgt` twice |
| **Silver ticket** | A service account's hash; forge service tickets for that service only, never touching the DC | Reset that account's password |
| **Diamond / sapphire ticket** | Modify or reuse a real TGT, harder to detect than golden | Reset `krbtgt` twice |
| **DCShadow** | Register a fake DC and push changes | Treat as full compromise |
| **Persistence** | AdminSDHolder changes, SID history, skeleton key | Rebuild or restore the forest from a known-good backup |

**A domain compromised to this level usually needs a planned recovery**, not a cleanup: reset `krbtgt` twice, reset all privileged and service account passwords, review every ACL change, and often rebuild from a trusted backup. That is why prevention and early detection of the earlier steps matter so much.

**Practice:**
- [ ] List who holds Get-Changes-All in your lab: `samba-tool dsacl get --objectdn="DC=corp,DC=lab" -H ldap://127.0.0.1 -U administrator | tr '(' '\n' | grep -i 1131f6ad`. A fresh Samba domain prints two entries, ending `;;DD)` (Domain Controllers) and `;;BA)` (Builtin Administrators). Anything else is a DCSync path
- [ ] Explain why a DCSync from a workstation's IP address is an incident even if the account is a Domain Admin

---

## 6. Detection Summary

| Step | Event ID (DC unless noted) | Field to check |
| :--- | :--- | :--- |
| Password spraying | 4771, 4768 (Kerberos), 4776 (NTLM) | Many users, one source, statuses `0x18`, `0x6` |
| Kerberoasting | 4769 | `TicketEncryptionType` `0x17` |
| Pass-the-hash (attacker machine) | 4624 | `LogonType` 9, `LogonProcessName` `seclogo` |
| Pass-the-hash (target) | 4624 | `LogonType` 3, NTLM, from an unusual source |
| ACL change | 5136 | `AttributeLDAPDisplayName` `nTSecurityDescriptor`, `servicePrincipalName`, `msDS-KeyCredentialLink` |
| GPO change | 5136 | `ObjectClass` `groupPolicyContainer`, the GPO GUID |
| Group change | 4728, 4732, 4756 | Privileged group name, who added whom |
| DCSync | 4662 | Replication GUIDs and a non-DC subject |
| Certificate issued | 4886, 4887 (CA server) | Requester vs subject name |

**Microsoft Defender for Identity**, installed on DCs, raises most of these as ready-made alerts (DCSync, pass-the-hash, Kerberoasting, suspicious certificate use). Without it, these events go to your SIEM, as in [[S05 - SIEM & Detection Engineering]].

---

## The Lab: Real DC Logs

These logs come from the public EVTX-ATTACK-SAMPLES project (recorded by Samir Bousseaden in a test domain called `insecurebank.local`). The script downloads four of them into a new folder and converts them with `evtx2jsonl.py` from [[Windows Security Event Logs]] (put that script in the current folder first):

```bash
# get-ad-samples.sh: real domain controller logs from the EVTX-ATTACK-SAMPLES project
# (Samir Bousseaden), converted with evtx2jsonl.py from S02
mkdir -p ad-evtx && cd ad-evtx
base="https://raw.githubusercontent.com/sbousseaden/EVTX-ATTACK-SAMPLES/master"
for p in "Credential%20Access/kerberos_pwd_spray_4771" "Credential%20Access/CA_DCSync_4662" \
         "Lateral%20Movement/LM_4624_mimikatz_sekurlsa_pth_source_machine" \
         "Credential%20Access/ACL_ForcePwd_SPNAdd_User_Computer_Accounts"; do
  f=$(basename "$p")
  curl -sSfL -o "$f.evtx" "$base/$p.evtx" && python3 ../evtx2jsonl.py "$f.evtx" > "$f.jsonl"
done
wc -l *.jsonl
```

Expected line counts: 55 (ACL), 3 (DCSync), 6 (pass-the-hash), 12 (spray). The spray file is investigated in [[Kerberos & Kerberos Attacks]].

**DCSync:**

```bash
jq -r '"\(.time[11:19]) \(.computer) \(.SubjectUserName) \(.Properties | gsub("[\\r\\n\\t]+";" "))"' CA_DCSync_4662.jsonl
```

**Pass-the-hash on the attacker's machine:**

```bash
jq -r 'select(.id==4624) | "\(.time[11:19]) \(.TargetUserName) logon type \(.LogonType) via \(.LogonProcessName) / \(.AuthenticationPackageName)"' \
  LM_4624_mimikatz_sekurlsa_pth_source_machine.jsonl
```

**GPO and user changes:**

```bash
F=ACL_ForcePwd_SPNAdd_User_Computer_Accounts.jsonl
jq -r '.id' $F | sort | uniq -c        # which events are there?
jq -r 'select(.id==5136 and .OperationType=="%%14674") | "\(.SubjectUserName) changed \(.ObjectDN | split(",")[0])"' $F | sort | uniq -c
jq -r 'select(.id==4738) | "\(.time[11:19]) \(.SubjectUserName) changed user \(.TargetUserName)"' $F
```

In 5136, `%%14674` means "value added" and `%%14675` means "value deleted"; a change shows as a delete followed by an add.

**Practice:**
- [ ] Run the script and the four queries, and match your output to the cards below
- [ ] Count the event types in the ACL file and name each one with the table in section 6

---

## 7. What You Will Stumble Upon at Work

- **Helpdesk groups with password reset rights on admin accounts**, granted years ago "to save time".
- **A BloodHound report with hundreds of paths**: fix the edges that appear in the most paths first (often one over-permissioned group or one server where admins log on).
- **AD CS installed by default and forgotten**, with an ESC1 template from an old project.
- **LLMNR on and SMB signing off** on older networks: the first finding of nearly every internal penetration test.
- **Defender for Identity alerts** you need to triage: most are real misconfigurations or admin tools, a few are attacks.
- **Penetration test reports** that list a path; your job is to cut the path and add detection, not only fix the final step.

---

## Read the Output

Real output from domain controller logs (EVTX-ATTACK-SAMPLES), using the queries in the lab section. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Three 4662 events on a domain controller in the same second. What happened?
> ```text
> 02:10:43 DC1.insecurebank.local Administrator %%7688 {1131f6aa-9c07-11d1-f79f-00c04fc2dcd2} {19195a5b-6da0-11d0-afd3-00c04fd930c9}
> 02:10:43 DC1.insecurebank.local Administrator %%7688 {1131f6aa-9c07-11d1-f79f-00c04fc2dcd2} {19195a5b-6da0-11d0-afd3-00c04fd930c9}
> 02:10:43 DC1.insecurebank.local Administrator %%7688 {1131f6ad-9c07-11d1-f79f-00c04fc2dcd2} {19195a5b-6da0-11d0-afd3-00c04fd930c9}
> ```
> A **DCSync**. `1131f6aa` is DS-Replication-Get-Changes and `1131f6ad` is Get-Changes-All, the right that includes password hashes; `19195a5b-...` is the domain object class and `%%7688` means "control access". The subject is the user `Administrator`, not a DC computer account like `DC2$`. Someone used a replication tool (Mimikatz `lsadump::dcsync` or impacket `secretsdump`) to download hashes, probably including `krbtgt`. Treat it as full domain compromise: find the source IP in the matching 4624 logon, and plan a `krbtgt` double reset.

> [!output] The one logon on a workstation right before `cmd.exe` started. Why is it suspicious?
> ```text
> 11:06:29 user01 logon type 9 via seclogo / Negotiate
> ```
> Logon type 9 (`NewCredentials`) through `seclogo` is what `runas /netonly` and Mimikatz `sekurlsa::pth` create: a new process that uses different credentials for network access. The same log shows `cmd.exe` starting in the same second. Ordinary users almost never do this, so on a normal office PC it points to **pass-the-hash**. Next step: find which accounts this machine then authenticated as on servers (4624 type 3 with NTLM on the targets).

> [!output] 5136 "value added" events, counted by user and object. Should you worry?
> ```text
>       7 bob changed CN={31B2F340-016D-11D2-945F-00C04FB984F9}
>       4 bob changed CN={6AC1786C-016F-11D2-945F-00C04FB984F9}
> ```
> Yes, unless bob is a domain admin making a planned change. These GUIDs are the **Default Domain Policy** (every computer and user) and the **Default Domain Controllers Policy** (every DC). Each edit raises the GPO's `versionNumber`, so these are real changes. An attacker with write access to them can add a scheduled task or script that runs as SYSTEM on every DC. Check what changed in SYSVOL (`\\corp.lab\SYSVOL\corp.lab\Policies\{GUID}`), and who gave bob that right.

> [!output] 4738 events from the same DC. What can and can't you tell?
> ```text
> 11:15:58 bob changed user alice
> 11:19:35 bob changed user alice
> 12:37:49 bob changed user alice
> 12:48:09 bob changed user alice
> 13:01:41 bob changed user alice
> ```
> bob modified alice's account five times in two hours. 4738 says *that* the account changed, but not which attribute: it could be an added SPN (targeted Kerberoasting), a shadow credential or a changed description. To know, you need 5136 auditing on user objects, which shows the attribute name. Either way, ask why bob has write rights on alice, and compare with 4724 (password reset) and 4769 (tickets for alice) around the same times.

---

## Self-Check Questions

> [!question]- 1. What is an attack path?
> A chain of edges (group membership, admin rights, logged-on sessions, object permissions) that leads from an account the attacker controls to a high-value target such as Domain Admins.

> [!question]- 2. Why do defenders run BloodHound?
> To see the same paths attackers would find and cut them, starting with the edges that appear in the most paths.

> [!question]- 3. What does pass-the-hash need, and what does it avoid?
> A stolen NT hash and NTLM allowed on the target. It avoids cracking the password.

> [!question]- 4. Which 4624 values point to pass-the-hash on the attacker's machine?
> Logon type 9 with logon process `seclogo`.

> [!question]- 5. Name two things an attacker can do with GenericWrite on a user.
> Add an SPN and Kerberoast it, or add a shadow credential (`msDS-KeyCredentialLink`) and log on with a certificate.

> [!question]- 6. Why is write access to a GPO so powerful?
> GPOs can deploy scheduled tasks and scripts, so the code runs on every computer the GPO applies to, as SYSTEM.

> [!question]- 7. Which two settings break NTLM relay?
> Requiring signing (SMB signing, LDAP signing) and channel binding (LDAPS, AD CS web enrolment with EPA), plus disabling NTLM where possible.

> [!question]- 8. What makes an AD CS template vulnerable to ESC1?
> The requester may supply the subject name, the template allows client authentication, and ordinary users may enrol without manager approval.

> [!question]- 9. How do you detect DCSync?
> 4662 on the domain object with the replication GUIDs `1131f6aa` / `1131f6ad` from a subject that is not a domain controller.

> [!question]- 10. What is the difference between a golden and a silver ticket?
> A golden ticket is a forged TGT made with the `krbtgt` key and works for any service; a silver ticket is a forged service ticket made with one service account's key and never touches the DC.

> [!question]- 11. Why does a stolen certificate survive a password reset?
> Certificate logon (PKINIT) checks the certificate, not the password; it stays valid until it expires or is revoked.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Find attack paths | BloodHound CE with SharpHound or `bloodhound-ce` collector |
| Audit AD CS | Certipy `find -vulnerable`, Locksmith |
| Read an object's ACL (Samba) | `samba-tool dsacl get --objectdn=DN` |
| DCSync GUIDs | `1131f6aa` Get-Changes, `1131f6ad` Get-Changes-All |
| Default GPO GUIDs | `31B2F340...` Default Domain Policy, `6AC1786C...` DC policy |
| 5136 operation | `%%14674` value added, `%%14675` value deleted |
| Pass-the-hash trace | 4624 type 9 `seclogo` (source), type 3 NTLM (target) |
| Group change events | 4728 global, 4732 local, 4756 universal |
| Certificate events | 4886 requested, 4887 issued |

---

## Connections

- **Parent:** [[S03 - Active Directory & Entra ID]]
- **Related:** [[Active Directory Fundamentals]], [[Kerberos & Kerberos Attacks]], [[Securing Active Directory]], [[Windows Security Event Logs]], [[Windows Hardening & Patching]], [[Attack Lifecycle & MITRE ATT&CK]]
