---
title: "Securing Active Directory"
parent: "[[S03 - Active Directory & Entra ID]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "AD hardening"
  - "Tiering"
  - "Enterprise access model"
  - "Protected Users"
  - "gMSA"
  - "krbtgt reset"
tags: [security, active-directory, hardening, identity, windows]
category: Security Roadmap
verified: 2026-12-23
---

# Securing Active Directory

**Parent:** [[S03 - Active Directory & Entra ID]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> The previous note showed how attackers walk from one user to the whole domain. This one cuts those paths: keep admin credentials off machines attackers can reach, remove standing privilege, replace weak service passwords, close relay and legacy protocols, audit the changes that matter, and be able to recover. Each control here maps to a step in [[AD Attack Paths]].

> [!abstract] What you will be able to do after this note
> - Explain tiered administration (the enterprise access model) and privileged access workstations
> - Set a sane domain password and lockout policy, and add admins to Protected Users
> - Replace service account passwords with gMSAs and local admin passwords with Windows LAPS
> - List the audit settings and events a DC needs, and see a privileged group change in a real audit log
> - Plan a `krbtgt` reset and an AD backup and recovery, and run an assessment with PingCastle or BloodHound

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.1 Security techniques for computing resources, 4.6 Identity and access management (privileged access management) |
> | **Microsoft SC-300** | Privileged access, hybrid identity security |
> | **Microsoft SC-200** | Defender for Identity |

---

## 1. Tiering: Keep Admin Credentials Where Attackers Are Not

> [!model] Mental model: credentials only flow downhill
> An admin's credentials end up in the memory of every machine they log on to. If a Domain Admin logs on to a helpdesk PC, the domain is only as safe as that PC. Tiering means an account may manage its own tier and below, but never logs on to a lower tier, so a compromised workstation never holds a credential that controls servers or DCs.

| Tier (classic name) | Enterprise access model name | Contains | Admin accounts log on only to |
| :--- | :--- | :--- | :--- |
| **Tier 0** | Control plane | DCs, AD CS, Entra Connect, ADFS, backup of DCs, the PAWs that manage them | Tier 0 systems and Tier 0 PAWs |
| **Tier 1** | Management and data plane | Servers and applications | Tier 1 servers and admin workstations |
| **Tier 2** | User access | Workstations and users | Workstations |

Practical rules that follow:

- **Separate admin accounts** (`alice` for email, `alice-t0` for domain administration), never a daily account in Domain Admins.
- **Privileged access workstations (PAWs)**: dedicated, hardened machines for Tier 0 work, with no email or web browsing. A jump server is not a PAW if admins reach it from their normal laptop.
- **Block lower-tier logons** with Group Policy "Deny log on" rights (locally, through Remote Desktop, as a batch job) for Tier 0 groups on Tier 1 and 2 machines. **Authentication policies and silos** enforce the same idea at the KDC.
- **Few Tier 0 accounts**: Domain Admins should be nearly empty; most daily tasks need delegated rights, not full control.
- **Anything that can control Tier 0 is Tier 0**: the backup server that backs up DCs, the hypervisor that runs them, the Entra Connect server, the monitoring agent with SYSTEM rights on DCs.

**Practice:**
- [ ] List every system in your homelab and put it in a tier, including the hypervisor and backup server
- [ ] Write the deny-logon rules you would set for Tier 0 accounts on Tier 2 machines

---

## 2. Accounts and Passwords

> [!model] Mental model: remove the easy wins
> Spraying needs weak passwords and no lockout, Kerberoasting needs weak service passwords, lateral movement needs shared local admin passwords, and pass-the-hash needs NTLM and cached admin credentials. Each control below removes one of those needs.

**Domain password policy.** Samba and Windows both ship a policy that is outdated by current guidance (NIST SP 800-63B: long passwords, a banned-password list, no forced periodic change, lockout or throttling against guessing). A better baseline: minimum length 14 or more, no expiry unless compromise is suspected, a lockout threshold around 10 with a short duration, and **Entra Password Protection** (works for on-premises AD too) to block common and company-specific words. **Fine-grained password policies** (PSOs) set stricter rules for admins and service accounts.

**Protected Users** group: for admins and other sensitive human accounts. Members cannot use NTLM, RC4 or DES, cannot be delegated, have no cached credentials, and get a four-hour TGT that cannot be renewed past that time. Do not add service accounts or computer accounts, and test first: anything that needs NTLM for those users breaks.

**Sensitive accounts**: set "Account is sensitive and cannot be delegated" on every admin account, so no server with delegation rights can impersonate it.

**Service accounts**: replace user accounts with passwords by **group managed service accounts (gMSA)**, where the DC generates a 240-character password and rotates it automatically, and only listed computers can retrieve it. Windows Server 2025 adds **delegated MSAs (dMSA)** to migrate existing service accounts. Where a gMSA is impossible: a 30+ character random password, AES only, no admin rights, and logon limited to the servers that need it.

**Local admin passwords**: **Windows LAPS** gives each machine a unique, rotated local Administrator password stored in AD (or Entra ID), readable only by the groups you allow. See [[Windows Hardening & Patching]].

**Stale and risky objects**: disable accounts unused for 90 days, remove `DONT_REQ_PREAUTH` and `PASSWD_NOTREQD` flags, remove old SPNs, empty the operator groups (Account Operators, Print Operators, Server Operators, Backup Operators) and set `ms-DS-MachineAccountQuota` to 0 so ordinary users cannot add computers.

In the Samba lab from [[Active Directory Fundamentals]]:

```bash
A='-H ldap://127.0.0.1 -U administrator'
samba-tool domain passwordsettings show $A
samba-tool domain passwordsettings set --min-pwd-length=14 --max-pwd-age=0 \
  --account-lockout-threshold=10 --account-lockout-duration=15 --reset-account-lockout-after=15 $A
samba-tool user setpassword svc-sql --newpassword='short1A' $A     # should now be refused
samba-tool group addmembers "Protected Users" alice $A
```

Then compare alice (Protected Users) with bob (not a member):

```bash
kinit alice@CORP.LAB && klist         # TGT lifetime and renewal
smbclient -L //127.0.0.1 -U 'CORP\alice' --option='client use kerberos=off'   # forces NTLM
smbclient -L //127.0.0.1 -U 'CORP\bob'   --option='client use kerberos=off'
```

**Practice:**
- [ ] Run the commands above and match the results to the Read the Output cards
- [ ] Find every account in your lab with `adminCount=1` and decide which of them should be in Protected Users

---

## 3. Close Relay and Legacy Protocols

> [!model] Mental model: make relayed and downgraded authentication fail
> Relay and pass-the-hash work because the server accepts authentication without proving that it came over the same connection, or accepts a weak protocol. Requiring signing, channel binding and Kerberos removes those options.

| Control | Breaks |
| :--- | :--- |
| **SMB signing required** on all machines (default for new installs since Windows 11 24H2 and Server 2025) | SMB relay |
| **LDAP signing required** and **LDAP channel binding** on DCs (enforced by default on new Server 2025 DCs) | LDAP relay, and the relay-to-RBCD and shadow credential chains |
| **Extended Protection for Authentication** and HTTPS only on AD CS web enrolment, or remove web enrolment | ESC8 |
| **LLMNR and NBT-NS off**, **WPAD** controlled | Responder-style poisoning |
| **NTLM audited, then restricted** (NTLMv1 off everywhere; Windows 11 24H2 and Server 2025 no longer support it, and NTLM as a whole is deprecated) | Pass-the-hash and relay |
| **RC4 removed** for Kerberos where possible | Fast Kerberoasting, see [[Kerberos & Kerberos Attacks]] |
| **Print Spooler off on DCs** and servers that do not print | The printer bug coercion |
| **AD CS templates reviewed** (no ESC1/ESC4; manager approval for sensitive templates) | Certificate abuse |

Samba DCs require strong authentication for LDAP binds by default (`ldap server require strong auth = yes`), which is why the plain bind in [[Active Directory Fundamentals]] was refused until you used TLS or Kerberos.

**Practice:**
- [ ] Turn on NTLM auditing in your Windows lab ("Network security: Restrict NTLM: Audit NTLM authentication in this domain") and find the events in Applications and Services Logs > Microsoft > Windows > NTLM > Operational
- [ ] Check `testparm -sv 2>/dev/null | grep -i -e "require strong auth" -e "server signing"` on your Samba DC

---

## 4. Audit What Matters

> [!model] Mental model: log the few changes that hand over the domain
> Most AD attacks end with a change you can log: a new member of a privileged group, a modified ACL or GPO, a replication request, a certificate issued for someone else. Turn on the audit subcategories that record those, add SACLs where needed, and send the events off the DC.

Advanced audit policy on DCs (in the Default Domain Controllers Policy, or a dedicated GPO linked to the Domain Controllers OU):

| Subcategory | Setting | Events |
| :--- | :--- | :--- |
| Credential Validation | Success, Failure | 4776 |
| Kerberos Authentication Service | Success, Failure | 4768, 4771 |
| Kerberos Service Ticket Operations | Success, Failure | 4769 |
| Security Group Management | Success | 4728, 4732, 4756 and removals |
| User Account Management | Success, Failure | 4720, 4722, 4724, 4738, 4740 |
| Computer Account Management | Success | 4741, 4742 |
| Directory Service Changes | Success | 5136, 5137, 5141 (needs SACLs) |
| Directory Service Access | Success, Failure | 4662 (needs SACLs) |
| Audit Policy Change | Success | 4719 |
| Logon / Special Logon | Success, Failure | 4624, 4625, 4672 |

Also: increase the Security log size on DCs (several GB), forward events to a SIEM, and audit AD CS (4886, 4887). **Microsoft Defender for Identity** sensors on DCs, AD CS and Entra Connect servers analyse this traffic and raise alerts for most of the attacks in [[AD Attack Paths]], and its posture assessments list weak settings.

Samba writes the same events as JSON when you raise the audit log levels in `smb.conf`:

```ini
[global]
    log level = 1 auth_json_audit:3 dsdb_json_audit:5 dsdb_group_json_audit:5
```

After a restart, add bob to Domain Admins and find the change. On a systemd install the JSON lines go to `/var/log/samba/log.samba`:

```bash
samba-tool group addmembers "Domain Admins" bob -H ldap://127.0.0.1 -U administrator
sudo grep -o '{"timestamp".*' /var/log/samba/log.samba | \
  jq -c 'select(.type=="groupChange" and .groupChange.action=="Added") | {t:.timestamp[11:19]} + (.groupChange | {action, user, group, eventId, remoteAddress})'
```

Remove bob again afterwards with `samba-tool group removemembers`. If you added alice to Protected Users in section 2, `samba-tool ... -U alice` now fails with "Invalid username or password": with a username and password, `samba-tool` signs in over NTLM, which Protected Users blocks. That is the control working, and the reason to test it before adding real admins.

**Practice:**
- [ ] Enable the audit levels, make the group change, and find it in the log
- [ ] Find the matching `dsdbChange` record and the SID of the account that made the change

---

## 5. Assess, Back Up and Recover

> [!model] Mental model: assume you will have to rebuild trust
> Hardening reduces risk; it does not remove it. Regular assessments find what drifted, and a tested recovery plan decides whether an AD compromise costs a week or the company.

**Assessments** (run them on your lab first, then with permission at work):

| Tool | What it gives |
| :--- | :--- |
| **PingCastle** | A scored health report of AD risks (stale objects, privileged accounts, trusts, anomalies) with fixes |
| **Purple Knight** | Similar indicators of exposure, AD and Entra ID |
| **BloodHound CE** | Attack paths to Tier 0; fix the edges that open the most paths |
| **Locksmith / Certipy** | AD CS misconfigurations |
| **Defender for Identity** | Continuous posture recommendations and alerts |

**The `krbtgt` reset.** After a suspected compromise, and as routine hygiene about twice a year, reset the `krbtgt` password **twice**, waiting at least the maximum ticket lifetime (10 hours by default) plus replication time between the two resets. The DC keeps the current and previous key, so a single reset leaves forged tickets valid. Microsoft publishes a script (`New-KrbtgtKeys.ps1`) that checks replication and does it safely. Expect some sessions to need a new logon.

**Backups and recovery.**

- Back up at least two DCs per domain with **system state** backups, kept **offline or immutable** and protected as Tier 0.
- Know the age of your backups against the **tombstone lifetime** (180 days by default): an older backup cannot be restored.
- Turn on the **AD Recycle Bin** to restore deleted objects without a backup.
- Write and test a **forest recovery** plan: restore one DC per domain in an isolated network, reset `krbtgt` twice and all privileged passwords, then rebuild the rest. Ransomware groups target DCs and backups first.
- Keep **break-glass** Tier 0 credentials in a sealed, audited place, so you can recover if every admin account is compromised.

**Practice:**
- [ ] Write the steps you would follow for a `krbtgt` double reset, with the waiting time between them
- [ ] In your lab, run `samba-tool domain backup offline --targetdir=/root/ad-backup` and list what the archive contains

---

## 6. What You Will Stumble Upon at Work

- **Domain Admins with 30 members**, including service accounts and former employees.
- **Admins doing daily work as Domain Admin**, and logging on to user PCs to fix printers.
- **A backup server, hypervisor or monitoring tool with full control of DCs**, managed by people outside the AD team: Tier 0 by accident.
- **"We can't turn off NTLM"**: start with auditing, list who uses it, and fix the top sources.
- **Password policy "complexity on, 90-day expiry"** producing `Spring2026!`-style passwords.
- **A PingCastle score from a consultant** that nobody owns; turning it into a backlog is a good first project.
- **No tested AD restore**, or DC backups on the same domain they would need to restore.

---

## Read the Output

Real output from the Samba AD lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A fresh Samba domain's password policy. What would you change first?
> ```text
> Password complexity: on
> Store plaintext passwords: off
> Password history length: 24
> Minimum password length: 7
> Minimum password age (days): 1
> Maximum password age (days): 42
> Account lockout duration (mins): 30
> Account lockout threshold (attempts): 0
> Reset account lockout after (mins): 30
> ```
> **Lockout threshold 0** means accounts never lock: unlimited online guessing and spraying. Next, the **7-character minimum** is far too short. The **42-day expiry** pushes users toward predictable patterns. A better baseline: minimum length 14 or more, a lockout threshold around 10 with a short duration, no forced expiry, and a banned-password list.

> [!output] After raising the minimum length to 14, an admin tries to set a password:
> ```text
> ERROR: Failed to set password for user 'svc-sql': (19, 'LDAP error 19 LDAP_CONSTRAINT_VIOLATION -  <0000052D: Constraint violation - check_password_restrictions: the password is too short. It should be equal or longer than 14 characters!> <>')
> ```
> The new policy works: the DC refuses a 7-character password even from an administrator. `0000052D` is the Windows error code for "password does not meet policy". Existing passwords are not rechecked; they stay until the next change, so the policy alone does not fix `Summer2024` on `svc-sql`.

> [!output] alice was just added to Protected Users; bob was not. Compare:
> ```text
> alice:  12/18/26 17:07:24  12/18/26 21:07:24  krbtgt/CORP.LAB@CORP.LAB
>         renew until 12/18/26 21:07:24
> bob:    12/18/26 17:07:24  12/19/26 03:07:24  krbtgt/CORP.LAB@CORP.LAB
>         renew until 12/19/26 17:07:24
>
> smbclient with NTLM as alice:  session setup failed: NT_STATUS_ACCOUNT_RESTRICTION
> smbclient with NTLM as bob:    (share list shown)
> ```
> alice's TGT lasts **4 hours and cannot be renewed** past that, bob's the default 10 hours with renewal for a day. A stolen ticket of alice's is useful for far less time. And **NTLM is refused for alice**, so her hash cannot be passed or relayed. bob, an ordinary user, still uses NTLM, which is why Protected Users is for admins and the long-term goal is restricting NTLM for everyone.

> [!output] The Samba group audit log after a change. What happened, and what next?
> ```text
> {"t":"17:00:55","action":"Added","user":"CN=Bob Helpdesk,CN=Users,DC=corp,DC=lab","group":"CN=Domain Admins,CN=Users,DC=corp,DC=lab","eventId":4728,"remoteAddress":"ipv4:127.0.0.1:47302"}
> ```
> bob (a helpdesk user) was added to **Domain Admins**, recorded with Windows event ID 4728 (member added to a security-enabled global group). The group record shows what and where from, but not who made the change: the matching `dsdbChange` record holds the actor's SID (alice, before she joined Protected Users). Any addition to a Tier 0 group should alert in real time; confirm it with a change ticket, or remove the member and investigate.

---

## Self-Check Questions

> [!question]- 1. What is the core rule of tiered administration?
> An account controls its own tier and below, but never logs on to a lower-tier machine, so its credentials are never exposed there.

> [!question]- 2. What belongs in Tier 0?
> DCs and anything that can control them: AD CS, Entra Connect, ADFS, DC backups, the hypervisors that run DCs, and the PAWs used to manage them.

> [!question]- 3. What does membership in Protected Users change?
> No NTLM, RC4 or DES, no delegation, no cached credentials, and a non-renewable four-hour TGT.

> [!question]- 4. Why not put service accounts in Protected Users?
> Services often need NTLM, delegation or long-lived tickets, so they break; use gMSAs for them instead.

> [!question]- 5. What problem does a gMSA solve?
> Weak, never-changed service account passwords: the DC creates and rotates a long random password that only allowed computers can retrieve.

> [!question]- 6. Name three settings that break NTLM relay.
> SMB signing required, LDAP signing and channel binding on DCs, Extended Protection on AD CS web enrolment (or no web enrolment).

> [!question]- 7. Which audit subcategories show ACL and GPO changes, and what else do they need?
> Directory Service Changes (5136), plus SACLs on the objects to audit.

> [!question]- 8. Why reset `krbtgt` twice, and why wait between resets?
> The DC accepts the current and previous key, so one reset leaves forged tickets valid. Waiting for replication and the maximum ticket lifetime avoids breaking legitimate sessions.

> [!question]- 9. Why does the tombstone lifetime matter for backups?
> A DC backup older than the tombstone lifetime (180 days by default) cannot be restored safely.

> [!question]- 10. What does `ms-DS-MachineAccountQuota` control, and what should it be?
> How many computer accounts an ordinary user can add (default 10). Set it to 0, because attacker-created computer accounts enable several attack chains.

> [!question]- 11. Why is a backup server that backs up DCs Tier 0?
> Whoever controls it can read the AD database from the backups or restore a modified DC, so it controls the domain.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Show password policy (Samba) | `samba-tool domain passwordsettings show` |
| Set length and lockout | `samba-tool domain passwordsettings set --min-pwd-length=14 --account-lockout-threshold=10` |
| Add to Protected Users | `samba-tool group addmembers "Protected Users" alice` |
| Group audit to JSON (Samba) | `log level = 1 auth_json_audit:3 dsdb_json_audit:5 dsdb_group_json_audit:5` |
| Offline backup (Samba) | `samba-tool domain backup offline --targetdir=DIR` |
| Group change events | 4728/4729 global, 4732/4733 local, 4756/4757 universal |
| Policy change | 4719 |
| `krbtgt` | Reset twice, wait ticket lifetime plus replication between |
| Tombstone lifetime | 180 days by default |
| Assessments | PingCastle, Purple Knight, BloodHound CE, Locksmith |

---

## Connections

- **Parent:** [[S03 - Active Directory & Entra ID]]
- **Related:** [[AD Attack Paths]], [[Kerberos & Kerberos Attacks]], [[Active Directory Fundamentals]], [[Windows Hardening & Patching]], [[Defender, ASR & Application Control]], [[Zero Trust & Phishing-Resistant MFA]]
