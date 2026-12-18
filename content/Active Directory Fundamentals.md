---
title: "Active Directory Fundamentals"
parent: "[[S03 - Active Directory & Entra ID]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Active Directory"
  - "AD DS"
  - "Domain controller"
  - "Group Policy"
  - "Samba AD"
  - "LDAP queries"
tags: [security, active-directory, identity, windows, ldap]
category: Security Roadmap
verified: 2026-12-18
---

# Active Directory Fundamentals

**Parent:** [[S03 - Active Directory & Entra ID]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Active Directory is the identity system of almost every company that runs Windows: who exists, which groups they are in, which computers belong, and which settings every machine gets. That makes it the attacker's main target: own the directory and you own every machine joined to it. This note explains the parts, and builds a real AD domain on Linux with Samba so you can query and attack it in your own lab.

> [!abstract] What you will be able to do after this note
> - Explain domains, domain controllers, forests, OUs, Group Policy, and the role of DNS, LDAP and Kerberos
> - Name the privileged groups that matter and why "Domain Admin" is not the only one
> - Build a Samba AD domain controller on Ubuntu and create users, groups and SPNs
> - Query the directory with `ldapsearch` as an ordinary user, the way attackers map it
> - Explain why any authenticated user can read almost all of AD

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.6 Identity and access management (directory services, SSO, LDAP, Kerberos) |
> | **Microsoft SC-300** | Identity foundations (hybrid parts) |

---

## 1. The Parts

> [!model] Mental model: one database that every machine trusts
> A domain controller (DC) holds a database of accounts, groups, computers and policies. Every domain-joined machine trusts the DC's answer to "is this password right?" and "what settings should I apply?". Whoever controls that database controls the answers, which is why compromising a DC, or an account that can change the database, ends the game.

| Part | What it is |
| :--- | :--- |
| **Domain** | A boundary of accounts and policies, named like DNS (`corp.lab`); NetBIOS name `CORP` |
| **Domain controller (DC)** | A server running AD DS that stores the directory and answers authentication; usually two or more, replicating to each other |
| **Forest** | One or more domains with a shared schema and trust; the forest is the real security boundary |
| **OU** (organizational unit) | A folder for objects, used to delegate admin rights and link Group Policy |
| **Group Policy (GPO)** | Settings pushed to computers and users: password rules, firewall, software, scripts. Editing a GPO can run code on every machine it applies to |
| **DNS** | AD depends on it; clients find DCs through DNS records |
| **LDAP** | The protocol to read and write the directory (ports 389, 636 for LDAPS) |
| **Kerberos** | The main authentication protocol (port 88); NTLM is the legacy fallback (next note) |
| **SYSVOL** | A share on every DC with GPO files and scripts, readable by all users |

**Privileged groups** that effectively control the domain: **Domain Admins**, **Enterprise Admins**, **Administrators** (on the DC), **Schema Admins**, and the "operator" groups (**Account Operators**, **Backup Operators**, **Server Operators**, **Print Operators**) whose members can usually find a path to full control. Members of these groups get `adminCount=1`. Accounts with rights to **replicate the directory** or to **edit GPOs linked to DCs** are just as powerful, even outside these groups.

---

## 2. Lab: a Samba AD Domain on Ubuntu

Samba 4 is a full AD domain controller that Windows machines can join. It is a realistic, free way to learn AD with Linux skills. Use a dedicated Ubuntu 24.04 VM (it will run its own DNS, Kerberos and LDAP), on an isolated lab network.

```bash
sudo apt install -y samba krb5-user winbind ldb-tools smbclient ldap-utils
sudo systemctl disable --now smbd nmbd winbind
sudo mv /etc/samba/smb.conf /etc/samba/smb.conf.orig
sudo samba-tool domain provision --realm=CORP.LAB --domain=CORP --server-role=dc \
  --dns-backend=SAMBA_INTERNAL --adminpass='Lab-Admin-2026!' \
  --option="log level = 1 auth_json_audit:3 dsdb_json_audit:5 dsdb_group_json_audit:5"
sudo cp /var/lib/samba/private/krb5.conf /etc/krb5.conf
sudo systemctl unmask samba-ad-dc && sudo systemctl enable --now samba-ad-dc
```

The `log level` option turns on **JSON audit logs** for authentications, directory changes and group membership changes; S05 sends them to a SIEM. Point the VM's DNS at itself (or at the DC's IP) so Kerberos can find the KDC.

Now create users, groups and **two deliberate mistakes** that the next note attacks (passwords here are lab-only):

```bash
# ad-setup.sh: users, groups and two deliberate mistakes in the lab domain
samba-tool user create alice 'Alice-Lab-2026!' --given-name=Alice --surname=Admin
samba-tool user create bob   'Bob-Lab-2026!'   --given-name=Bob   --surname=Helpdesk
samba-tool user create svc-sql 'Summer2024' --description="SQL service account"   # weak password
samba-tool user create carol 'Winter2025!' --given-name=Carol
samba-tool group addmembers "Domain Admins" alice
samba-tool group add Helpdesk
samba-tool group addmembers Helpdesk bob
samba-tool spn add MSSQLSvc/sql01.corp.lab:1433 svc-sql        # mistake 1: service account with an SPN and a weak password
samba-tool user setexpiry svc-sql --noexpiry
# mistake 2: carol does not need Kerberos pre-authentication (userAccountControl flag 0x400000)
cat > /tmp/carol.ldif <<'LDIF'
dn: CN=carol,CN=Users,DC=corp,DC=lab
changetype: modify
replace: userAccountControl
userAccountControl: 4194816
LDIF
ldbmodify -H /var/lib/samba/private/sam.ldb /tmp/carol.ldif
```

---

## 3. Reading the Directory Like an Attacker

Any authenticated user, however unprivileged, can read almost every object and attribute in AD. That is by design (machines and apps need to look things up) and it is why the first thing an attacker does with any stolen account is map the domain. Try it as `bob`:

```bash
L="ldapsearch -LLL -H ldap://dc1.corp.lab -D bob@corp.lab -w Bob-Lab-2026! -b DC=corp,DC=lab"
$L '(&(objectCategory=person)(servicePrincipalName=*))' sAMAccountName servicePrincipalName
```

Samba refuses (see Read the Output). Use LDAPS with the CA certificate Samba created:

```bash
export LDAPTLS_CACERT=/var/lib/samba/private/tls/ca.pem   # copy it to the client in a real setup
L="ldapsearch -LLL -H ldaps://dc1.corp.lab -D bob@corp.lab -w Bob-Lab-2026! -b DC=corp,DC=lab"
$L '(&(objectCategory=person)(servicePrincipalName=*))' sAMAccountName servicePrincipalName  # kerberoastable
$L '(userAccountControl:1.2.840.113556.1.4.803:=4194304)' sAMAccountName                   # no pre-auth
$L '(cn=Domain Admins)' member                                                              # who is admin
```

The long number in the second filter is LDAP's "bitwise AND" rule; `4194304` is the `DONT_REQ_PREAUTH` flag in `userAccountControl`. Tools like **BloodHound** automate this: they collect users, groups, sessions and permissions and draw the shortest path from any account to Domain Admin (third note).

**Practice:**

- [ ] Build the Samba DC, run the setup script, and list users with `samba-tool user list`
- [ ] Run the three LDAP queries as `bob` and write down what an attacker learns from each
- [ ] Add a Windows 11 evaluation VM to the domain (S02 lab) and log on as `bob`

---

## 4. What You Will Stumble Upon at Work

- **Old service accounts** with SPNs, passwords that never expire and Domain Admin rights "because the install needed it".
- **Too many Domain Admins**: dozens of accounts, many unused. A healthy domain has a handful, used only on DCs.
- **Nested groups**: a group inside a group inside Domain Admins; check effective membership, not only direct members.
- **GPO sprawl**: hundreds of GPOs nobody understands; anyone who can edit a GPO linked to many machines controls them.
- **Stale objects**: disabled users still in admin groups, computers not seen for a year. Clean them up.

---

## Read the Output

Real output from the Samba lab above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] bob tries a plain LDAP query. What does the error mean, and is it good news?
> ```text
> ldap_bind: Strong(er) authentication required (8)
> 	additional info: BindSimple: Transport encryption required.
> ```
> The DC refuses a simple bind (username and password) over unencrypted LDAP, so the password cannot be sniffed on the network. Samba does this by default; on Windows DCs the equivalent hardening is **LDAP signing and channel binding**, which Microsoft now enables by default on new Windows Server 2025 DCs. Good news: switch the client to LDAPS rather than weakening the server.

> [!output] Two LDAP results from an ordinary user. Why would an attacker care about each?
> ```text
> dn: CN=svc-sql,CN=Users,DC=corp,DC=lab
> sAMAccountName: svc-sql
> servicePrincipalName: MSSQLSvc/sql01.corp.lab:1433
>
> dn: CN=Carol,CN=Users,DC=corp,DC=lab
> sAMAccountName: carol
> userAccountControl: 4194816
> ```
> `svc-sql` is a user account with a service principal name: any domain user can request a ticket encrypted with its password and crack it offline (Kerberoasting). `carol`'s `userAccountControl` includes `4194304` (does not require Kerberos pre-authentication) plus `512` (normal account): anyone can request data encrypted with her password without logging on at all (AS-REP roasting). Both are next note's attacks; both were found without any special rights.

---

## Self-Check Questions

> [!question]- 1. What does a domain controller do?
> It stores the AD database (accounts, groups, computers, policies), answers authentication with Kerberos and NTLM, and replicates with other DCs.

> [!question]- 2. What is the real security boundary in AD, the domain or the forest?
> The forest. Domains in the same forest trust each other, and Enterprise Admins control all of them.

> [!question]- 3. Why is the right to edit a GPO so powerful?
> A GPO can deploy scripts, scheduled tasks and settings to every computer it applies to, so editing it can run code on all of them.

> [!question]- 4. Name privileged groups other than Domain Admins.
> Enterprise Admins, Administrators, Schema Admins, Account Operators, Backup Operators, Server Operators, Print Operators.

> [!question]- 5. Why can any authenticated user map the whole domain?
> AD lets authenticated users read most objects and attributes by design, because machines and applications need to look them up.

> [!question]- 6. What does the LDAP filter `(servicePrincipalName=*)` on user objects find, and why does it matter?
> User accounts with service principal names: candidates for Kerberoasting.

> [!question]- 7. What does `userAccountControl` flag 4194304 mean?
> `DONT_REQ_PREAUTH`: the account does not require Kerberos pre-authentication, which allows AS-REP roasting.

> [!question]- 8. Why did the DC refuse bob's plain LDAP bind?
> It requires transport encryption for simple binds, so passwords are not sent in clear text; the Windows equivalent is LDAP signing and channel binding.

> [!question]- 9. What is SYSVOL, and who can read it?
> A share on every DC holding GPO files and logon scripts; every authenticated user can read it, so it must never contain passwords.

> [!question]- 10. What does BloodHound do?
> Collects AD users, groups, sessions and permissions and finds attack paths, such as the shortest route from any user to Domain Admin.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Create a domain (Samba) | `samba-tool domain provision --realm=... --domain=... --server-role=dc` |
| Users and groups | `samba-tool user create`, `samba-tool group addmembers` |
| Add an SPN | `samba-tool spn add SERVICE/host account` |
| Kerberoastable users | `ldapsearch ... '(&(objectCategory=person)(servicePrincipalName=*))'` |
| No pre-auth users | `ldapsearch ... '(userAccountControl:1.2.840.113556.1.4.803:=4194304)'` |
| Group members | `ldapsearch ... '(cn=Domain Admins)' member` |
| On Windows | `Get-ADUser -Filter * -Properties servicePrincipalName`, `Get-ADGroupMember "Domain Admins" -Recursive` |
| Ports | 53 DNS, 88 Kerberos, 389/636 LDAP/LDAPS, 445 SMB, 3268 Global Catalog |

---

## Connections

- **Parent:** [[S03 - Active Directory & Entra ID]]
- **Related:** [[Windows for Linux Admins]], [[Central Login - LDAP, SSSD & Active Directory]], [[DNS & Name Resolution]], [[TLS Certificates]]
