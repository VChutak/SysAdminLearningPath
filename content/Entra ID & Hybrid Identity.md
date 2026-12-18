---
title: "Entra ID & Hybrid Identity"
parent: "[[S03 - Active Directory & Entra ID]]"
order: 5
status: sub-node
difficulty: hard
aliases:
  - "Entra ID"
  - "Azure AD"
  - "Conditional Access"
  - "Entra Connect"
  - "Token theft"
  - "Device code phishing"
  - "Consent phishing"
tags: [security, entra-id, identity, cloud, microsoft-365]
category: Security Roadmap
verified: 2026-12-18
---

# Entra ID & Hybrid Identity

**Parent:** [[S03 - Active Directory & Entra ID]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Microsoft Entra ID (formerly Azure AD) is the cloud identity service behind Microsoft 365, Azure and thousands of SaaS apps. Most companies with on-premises AD also have Entra ID, synchronised from it: a hybrid setup. Attacks on it rarely touch a server. They steal tokens, trick users into approving sign-ins or apps, and abuse the link between on-premises AD and the cloud. This note covers how it works, the controls that matter, and what to look for in its logs.

> [!abstract] What you will be able to do after this note
> - Explain tenants, users, groups, app registrations, service principals and Entra roles
> - Compare password hash sync, pass-through authentication and federation, and say why the sync server is Tier 0
> - Design a basic Conditional Access baseline with phishing-resistant MFA, legacy authentication blocked and break-glass accounts
> - Explain token theft, AiTM phishing, device code phishing and consent phishing, and the control that stops each
> - Read an access token's claims and the key fields and error codes of the sign-in log

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Microsoft SC-300** | Most of the exam: users, hybrid identity, authentication, Conditional Access, PIM, app access |
> | **Microsoft SC-200** | Investigating Entra ID sign-in and audit logs, Identity Protection |
> | **CompTIA Security+ (SY0-701)** | 4.6 Identity and access management (federation, SSO, conditional access) |

---

## 1. The Parts

> [!model] Mental model: an identity provider that hands out tokens
> On-premises AD answers "is this password right?" with Kerberos tickets on a private network. Entra ID answers the same question on the internet, with OAuth 2.0 and OpenID Connect tokens. Whoever holds a valid token is that user to the app, from anywhere, until the token expires or is revoked. That single fact explains most cloud identity attacks.

| Part | What it is | AD comparison |
| :--- | :--- | :--- |
| **Tenant** | Your organisation's instance, with a tenant ID (GUID) and domains like `corp.example` | Forest |
| **Users and groups** | Cloud-only, or synchronised from AD | Users and groups |
| **App registration** | The definition of an application (its permissions, secrets, redirect URLs) | No real equivalent |
| **Service principal / enterprise application** | The app's identity inside your tenant, which receives permissions | Service account |
| **Managed identity** | A service principal for an Azure resource, with no secret to manage | gMSA |
| **Entra roles** | Admin roles: Global Administrator, Privileged Role Administrator, Application Administrator, Security Administrator and others | Domain Admins and delegated rights |
| **Devices** | Entra joined, hybrid joined or registered; can be marked compliant by Intune | Computer accounts |
| **Licences** | Free, P1 (Conditional Access), P2 (Identity Protection risk policies, PIM) | None |

**Tokens** you will meet:

| Token | Lifetime (defaults) | Holds |
| :--- | :--- | :--- |
| **ID token** | About 1 hour | Who the user is, for the app's sign-in |
| **Access token** | Between 60 and 90 minutes | What the app may do (`scp` scopes or `roles`) at one API (`aud`) |
| **Refresh token** | Up to 90 days, extended with use | A way to get new access tokens without signing in again |
| **Primary refresh token (PRT)** | 14 days, renewed | Single sign-on on Entra joined or registered Windows, macOS and mobile devices |
| **Session cookies** | Varies | The browser's signed-in state at `login.microsoftonline.com` |

Admin roles in Entra are as dangerous as Domain Admins: **Global Administrator** can do anything, **Privileged Role Administrator** can assign any role, and **Application Administrator** can add credentials to apps that hold high permissions. Treat these like Tier 0.

**Practice:**
- [ ] Explain the difference between an app registration and a service principal in two sentences
- [ ] List the Entra roles you would treat as Tier 0, and why

---

## 2. Hybrid Identity

> [!model] Mental model: a bridge between two kingdoms
> A sync server copies users, groups and (usually) password hashes from AD to Entra ID. Whoever controls one side can often reach the other: an AD Domain Admin can take over the sync server, and a cloud admin can push changes back through writeback features. The bridge itself is Tier 0.

| Option | How sign-in works | Notes |
| :--- | :--- | :--- |
| **Password hash sync (PHS)** | A hash of the AD password hash is synced; Entra checks passwords itself | Microsoft's recommendation; sign-ins work even if AD is down; enables leaked credential detection |
| **Pass-through authentication (PTA)** | Entra forwards the password to agents on-premises, which check it against AD | Depends on agents and AD being reachable; agent servers are Tier 0 |
| **Federation (AD FS)** | Entra redirects to your AD FS, which issues a signed token | Most complex; a stolen token-signing certificate forges any sign-in ("Golden SAML"); many companies are migrating off it |

Sync tools: **Microsoft Entra Connect Sync** (the classic server install) and **Microsoft Entra Cloud Sync** (lightweight agents, managed from the cloud). Microsoft is steering new deployments toward Cloud Sync.

Hybrid risks to know:

- **The Connect Sync server** holds an account (`MSOL_...` or the configured connector account) with replication rights in AD to read password hashes: compromise of that server is a DCSync. It is Tier 0.
- **Seamless SSO** uses a computer account in AD (`AZUREADSSOACC`) whose Kerberos key should be rolled regularly; if stolen, it lets an attacker forge sign-ins for synced users.
- **Cloud admins should be cloud-only accounts**, not synchronised from AD, so an AD compromise does not hand over the tenant. Microsoft's guidance is the same in reverse: never sync cloud admin rights back.
- **Writeback** (password, group, device) moves data from cloud to AD; know which features are on.

**Practice:**
- [ ] Draw your homelab's identity flow if you added Entra ID with PHS: where hashes go, which servers are Tier 0
- [ ] Explain why PHS still helps a federated company (leaked credential detection and a fallback when AD FS is down)

---

## 3. Conditional Access and Strong Authentication

> [!model] Mental model: an if-then policy engine at sign-in
> Every sign-in is checked against Conditional Access policies: *if* this user, app, location, device state and risk, *then* block, or allow with requirements (MFA strength, compliant device, terms of use). Policies stack, and the strictest requirements apply. No policy means no requirement beyond the password.

**Security defaults** turn on basic MFA for tenants without P1. With P1 or P2, build Conditional Access policies instead. Microsoft also creates **Microsoft-managed policies** in many tenants; review them rather than ignoring them. A practical baseline:

| Policy | Why |
| :--- | :--- |
| **Require MFA for all users**, all apps | Stops password spraying and most credential stuffing |
| **Require phishing-resistant MFA (authentication strength) for admin roles** | Passkeys, FIDO2 keys, Windows Hello for Business or certificates cannot be relayed by AiTM kits |
| **Block legacy authentication** | Protocols like IMAP, POP and SMTP AUTH with Basic auth cannot do MFA |
| **Block device code flow** except for named exceptions | Stops device code phishing (section 4) |
| **Require a compliant or hybrid joined device** for sensitive apps or all access | A stolen password or session from another device fails |
| **Sign-in risk and user risk policies** (P2) | Require MFA or a password change when Identity Protection flags risk |
| **Block countries you never operate in** (optional) | Reduces noise; not a strong control because attackers use local proxies |
| **Exclude two break-glass accounts** from every policy | So a misconfigured policy cannot lock out the tenant |

**Report-only mode** lets you see what a policy would do before enforcing it; use it for every new policy, and check the "What If" tool.

**Phishing-resistant MFA.** Push approvals and one-time codes can be phished, relayed or fatigued ("MFA bombing"). Number matching reduced push fatigue but does not stop real-time relay. **Passkeys** (device-bound in Microsoft Authenticator or on FIDO2 security keys, and synced passkeys where your policy allows them) and **Windows Hello for Business** bind the sign-in to the real Microsoft domain, so a fake login page cannot use them. See [[Zero Trust & Phishing-Resistant MFA]].

**Session controls**: **Continuous access evaluation (CAE)** lets supporting services revoke access within minutes after a password change, account disable or location change. **Token protection** binds sign-in tokens to the device they were issued to, for supported clients, so a copied token fails elsewhere.

**Privileged Identity Management (PIM)** (P2) makes admin roles **eligible** instead of permanent: an admin activates the role for a few hours, with MFA, a reason and optionally approval. No one should hold Global Administrator permanently except break-glass accounts.

**Break-glass accounts**: two cloud-only accounts with Global Administrator, long random credentials and FIDO2 keys kept in separate safes, excluded from Conditional Access policies that could lock you out, and with an alert on **any** sign-in.

**Practice:**
- [ ] Write your baseline policy set as a table: name, users, apps, conditions, grant, state (report-only or on)
- [ ] Explain why number matching does not stop an AiTM phishing kit, but a passkey does

---

## 4. Cloud Identity Attacks

> [!model] Mental model: steal the result of the sign-in, not the password
> With MFA everywhere, attackers stopped trying to guess passwords and started taking what MFA produces: tokens and session cookies. Or they skip the user's credentials entirely and get the user to approve something on their behalf.

| Attack | What happens | Main defences |
| :--- | :--- | :--- |
| **Password spraying** | One common password against many accounts, slowly, from many IPs | MFA for all, Smart Lockout, banned passwords, block legacy auth |
| **MFA fatigue** | Repeated push prompts until the user approves | Number matching, phishing-resistant MFA, report suspicious activity |
| **Adversary-in-the-middle (AiTM) phishing** | A proxy phishing site (kits such as Evilginx, Tycoon 2FA) passes the real login through and keeps the session cookie | Phishing-resistant MFA, compliant device requirement, token protection |
| **Token theft from devices** | Infostealer malware copies browser cookies and tokens | EDR, compliant devices, token protection, CAE, short sessions for admins |
| **Device code phishing** | The attacker starts a device code sign-in and sends the user the code with a pretext ("enter this code to join the meeting"); the user signs in on the real Microsoft page and the attacker receives the tokens | Block the device code flow with Conditional Access, user awareness |
| **Consent phishing (illicit consent grant)** | A malicious multi-tenant app asks for permissions such as `Mail.Read` and `offline_access`; the user clicks Accept, and the app reads mail without any password | Restrict user consent to verified publishers and low-risk permissions, or require admin consent; review app permissions |
| **App and service principal abuse** | An attacker with Application Administrator, or owner rights on an app, adds a secret to a high-privilege app and signs in as it | Limit app owners and Application Administrators, alert on new credentials, review high permissions |
| **Hybrid pivot** | AD compromise leads to the sync server or a synced admin, then to the cloud (or the reverse) | Cloud-only admins, sync server as Tier 0 |

A stolen refresh token keeps working after the access token expires, often for weeks. **Changing the password alone is not enough**: also **revoke sessions** (Revoke sessions in the user's page, or `Revoke-MgUserSignInSession`), remove attacker-added MFA methods, devices and inbox rules, and review app consents.

**Business email compromise** usually follows: the attacker reads mail, adds an inbox rule to hide replies, and sends payment change requests from the real mailbox. The audit trail for that is in the Microsoft 365 unified audit log (`New-InboxRule`, `Set-InboxRule`) and in the Entra audit log.

**Practice:**
- [ ] For each attack in the table, write which log would show it first (sign-in log, audit log, mailbox audit)
- [ ] Explain why consent phishing bypasses MFA completely

---

## 5. Logs and Investigation

> [!model] Mental model: sign-in log for "who got in", audit log for "what they changed"
> Entra keeps a sign-in log (every authentication: interactive, non-interactive, service principal, managed identity) and an audit log (every change: users, groups, roles, apps, policies). Free tenants keep them for 7 days, P1 and P2 for 30; send them to Log Analytics, Microsoft Sentinel or another SIEM to keep them longer and query them.

Sign-in log fields that matter:

| Field | Tells you |
| :--- | :--- |
| `UserPrincipalName`, `IPAddress`, `Location` | Who and from where |
| `AppDisplayName`, `ResourceDisplayName` | Which client, which API |
| `ResultType` (error code) | Success or why it failed |
| `AuthenticationRequirement`, `AuthenticationDetails` | Single-factor or MFA, and which method |
| `ConditionalAccessStatus`, `AppliedConditionalAccessPolicies` | Which policies applied and their result |
| `DeviceDetail` (compliant, joined) | Whether the device is known |
| `RiskLevelDuringSignIn`, `RiskEventTypes` (P2) | Identity Protection's view |
| `AuthenticationProtocol` | `deviceCode` stands out |

Common `ResultType` codes:

| Code | Meaning |
| :--- | :--- |
| `0` | Success |
| `50126` | Invalid username or password |
| `50053` | Account locked (Smart Lockout) or sign-in from a blocked IP |
| `50057` | Account disabled |
| `50074`, `50076` | Strong authentication (MFA) required |
| `500121` | MFA failed or was denied |
| `53003` | Blocked by Conditional Access |
| `50140` | "Keep me signed in" prompt interruption (normal) |

Audit log operations worth alerting on: *Add member to role*, *Add eligible member to role*, *Consent to application*, *Add service principal credentials*, *Update application – Certificates and secrets management*, *Update conditional access policy*, *User registered security info*, *Add domain to company* or *Set domain authentication* (federation backdoor).

Starting queries in KQL for Log Analytics or Sentinel (check column names against your workspace; they are not tested here):

```text
// password spraying: one IP, many users, wrong password
SigninLogs
| where TimeGenerated > ago(1d) and ResultType == "50126"
| summarize users = dcount(UserPrincipalName), attempts = count() by IPAddress
| where users > 10
| order by users desc

// device code sign-ins
SigninLogs
| where AuthenticationProtocol == "deviceCode"
| project TimeGenerated, UserPrincipalName, IPAddress, AppDisplayName, ResultType

// consent grants
AuditLogs
| where OperationName == "Consent to application"
| project TimeGenerated, InitiatedBy, TargetResources
```

**Reading a token.** A JWT access token is three base64url parts separated by dots: header, claims, signature. The claims say what the token allows, which is the first question in a token theft case. This script prints the claims of any JWT without checking its signature (only decode tokens from your own lab; a real token is a live credential):

```bash
#!/usr/bin/env bash
# decode-jwt.sh FILE: print the claims (middle part) of a JWT without verifying it
p=$(cut -d. -f2 "$1" | tr '_-' '/+')
while [ $(( ${#p} % 4 )) -ne 0 ]; do p="$p="; done
echo "$p" | base64 -d
```

To practise safely, build an unsigned token with the claims an Entra access token carries:

```python
# make-token.py: builds an unsigned practice token with the claims an Entra ID access token carries
import base64, json
def b64(d): return base64.urlsafe_b64encode(json.dumps(d, separators=(",", ":")).encode()).rstrip(b"=").decode()
header = {"typ": "JWT", "alg": "none"}
claims = {
  "aud": "https://graph.microsoft.com", "iss": "https://sts.windows.net/11111111-2222-3333-4444-555555555555/",
  "iat": 1797584400, "nbf": 1797584400, "exp": 1797589512,
  "amr": ["pwd"], "app_displayname": "Microsoft Office",
  "appid": "d3590ed6-52b3-4102-aeff-aad2292ab01c", "idtyp": "user",
  "ipaddr": "203.0.113.45", "name": "Alice Admin", "upn": "alice@corp.example",
  "scp": "Mail.Read Files.ReadWrite.All User.Read offline_access",
  "tid": "11111111-2222-3333-4444-555555555555"
}
print(b64(header) + "." + b64(claims) + ".")
```

```bash
python3 make-token.py > token.txt
./decode-jwt.sh token.txt | jq '{aud, app_displayname, appid, amr, scp, ipaddr, upn, issued: (.iat|todate), expires: (.exp|todate)}'
```

**A lab tenant**: an Azure free account includes an Entra ID Free tenant; Microsoft offers time-limited trials of Entra ID P2 and Microsoft 365 E5 for Conditional Access, PIM and Identity Protection. Offers change, so check the current terms, use a separate account, and delete the trial when you are done. With Microsoft Graph PowerShell you can read the logs (`Connect-MgGraph -Scopes AuditLog.Read.All`, then `Get-MgAuditLogSignIn -Top 20`).

**Practice:**
- [ ] Build and decode the practice token, and answer the questions in the card below
- [ ] Change `amr` to `["pwd","mfa"]` and `scp` to `User.Read`, decode it again, and explain how the risk changes
- [ ] If you start a trial tenant: create a report-only policy that blocks device code flow, sign in with `az login --use-device-code`, and find the sign-in and the policy result in the sign-in log

---

## 6. What You Will Stumble Upon at Work

- **"Impossible travel" alerts** that are VPNs or mobile networks; check the device, the user agent and whether MFA was satisfied.
- **A user who "approved a prompt by accident"**: treat it as a compromise, revoke sessions and check for new MFA methods and inbox rules.
- **Legacy authentication still allowed** for a scanner or an old app sending SMTP mail.
- **Hundreds of enterprise apps** with permissions nobody remembers granting; review the ones with `Mail.*`, `Files.*`, `Directory.*` or `*.ReadWrite.All` permissions first.
- **Global Administrators who are synced from AD** or used for daily work.
- **Conditional Access gaps**: excluded groups that grew over time, "all apps" policies that exclude the one app attackers use.
- **Sign-in logs gone after 7 or 30 days** because nobody exported them before the incident.

---

## Read the Output

Output from decoding the practice token built in section 5 (its claims match what a real Entra ID access token carries). Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A token copied from an infected laptop, decoded. What can its holder do, and for how long?
> ```text
> {
>   "aud": "https://graph.microsoft.com",
>   "app_displayname": "Microsoft Office",
>   "appid": "d3590ed6-52b3-4102-aeff-aad2292ab01c",
>   "amr": [
>     "pwd"
>   ],
>   "scp": "Mail.Read Files.ReadWrite.All User.Read offline_access",
>   "ipaddr": "203.0.113.45",
>   "upn": "alice@corp.example",
>   "issued": "2026-12-18T09:00:00Z",
>   "expires": "2026-12-18T10:25:12Z"
> }
> ```
> It is an access token for **Microsoft Graph** (`aud`), issued to the Microsoft Office client for alice. Its holder can **read her mail** and **read and change every file she can access** (`Files.ReadWrite.All`) until 10:25, about 85 minutes after issue. `amr` shows only `pwd`: this sign-in was satisfied by a password alone, so either no MFA policy applied or MFA was satisfied earlier. `offline_access` means a **refresh token** was issued too, which can mint new access tokens for weeks. Response: revoke alice's sessions (not just reset the password), look up sign-ins from other IPs after 09:00, check new inbox rules and file downloads, and find out why a password-only sign-in was allowed.

---

## Self-Check Questions

> [!question]- 1. What is the difference between an app registration and a service principal?
> The app registration defines the application once; the service principal (enterprise application) is its identity inside a tenant, which receives permissions and signs in.

> [!question]- 2. Why does Microsoft recommend password hash sync?
> Sign-ins do not depend on on-premises servers, and Entra can detect leaked credentials by comparing hashes with breach data.

> [!question]- 3. Why is the Entra Connect Sync server Tier 0?
> Its AD account can replicate password hashes, and it controls what reaches the cloud, so owning it means owning both AD and the synced identities.

> [!question]- 4. Which licence does Conditional Access need, and which adds PIM and risk-based policies?
> P1 for Conditional Access; P2 for PIM and Identity Protection risk policies.

> [!question]- 5. Why does an AiTM kit defeat push MFA but not a passkey?
> The kit relays the real login and keeps the session cookie; a passkey is bound to the real domain, so it will not sign in to the attacker's proxy.

> [!question]- 6. How does device code phishing work, and how do you block it?
> The attacker starts a device code sign-in and convinces the user to enter the code on Microsoft's real page; the tokens go to the attacker. Block the device code flow with Conditional Access except where needed.

> [!question]- 7. Why does consent phishing bypass MFA?
> The user grants permissions to an app; the app then uses its own tokens to access the data, without the user's password or MFA.

> [!question]- 8. Why is a password reset not enough after token theft?
> Existing refresh tokens and sessions can keep working; you must also revoke sessions and remove attacker-added methods, devices and rules.

> [!question]- 9. What are break-glass accounts, and how do you protect them?
> Two cloud-only emergency Global Administrators excluded from policies that could lock you out, with strong credentials (FIDO2 keys) stored safely and an alert on any sign-in.

> [!question]- 10. What do `ResultType` 50126 and 53003 mean?
> Invalid username or password; blocked by Conditional Access.

> [!question]- 11. What does `amr` in a token tell you?
> How the user authenticated for that session, such as `pwd` (password) or `mfa`.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Decode a JWT's claims | `cut -d. -f2 token \| tr '_-' '/+'`, pad with `=`, `base64 -d \| jq` |
| Key claims | `aud` API, `scp` permissions, `amr` auth method, `exp` expiry, `appid` client |
| Revoke a user's sessions | `Revoke-MgUserSignInSession -UserId UPN` or Revoke sessions in the portal |
| Read sign-ins (Graph PowerShell) | `Connect-MgGraph -Scopes AuditLog.Read.All`, `Get-MgAuditLogSignIn -Top 20` |
| Sign-in codes | `50126` bad password, `50053` locked, `500121` MFA failed, `53003` CA block |
| Licences | P1 Conditional Access, P2 PIM and Identity Protection |
| Log retention | Free 7 days, P1/P2 30 days; export to keep longer |
| Baseline | MFA all, phishing-resistant for admins, block legacy auth and device code, break-glass excluded |

---

## Connections

- **Parent:** [[S03 - Active Directory & Entra ID]]
- **Related:** [[Securing Active Directory]], [[AD Attack Paths]], [[Zero Trust & Phishing-Resistant MFA]], [[Central Login - LDAP, SSSD & Active Directory]], [[S11 - AI-Enabled Attacks]]
