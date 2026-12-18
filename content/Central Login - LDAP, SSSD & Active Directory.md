---
title: "Central Login: LDAP, SSSD & Active Directory"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: hard
aliases:
  - "Central Login"
  - "Centralized Authentication"
  - "LDAP Client"
  - "SSSD"
  - "realm join"
  - "Active Directory Join"
  - "FreeIPA Client"
tags: [linux, sssd, ldap, active-directory, freeipa, kerberos, nss, pam, authentication, lfcs, linux+, sysadmin]
category: Linux Roadmap
verified: 2026-12-18
---

# Central Login: LDAP, SSSD & Active Directory

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node Scope & Certification Focus (LFCS + Linux+ 3.1 + Production Ops)
> On one server you create users with `useradd`. On fifty servers that stops working: a new colleague needs an account everywhere, someone who leaves must lose it everywhere, and passwords drift apart. So companies keep people in one **directory**: Microsoft **Active Directory** in most offices, **FreeIPA** (sold as Red Hat Identity Management) in Red Hat shops, plain **OpenLDAP** elsewhere. Each Linux server asks the directory who a user is and whether the password is right. On current RHEL and Ubuntu, the program that asks is **SSSD**. This note builds a small directory and a client that logs in against it, then shows the Active Directory and FreeIPA versions of the same idea.

> [!abstract] What you will be able to do after this note
> - Explain the two questions every login asks: **who is this?** (NSS: name, UID, groups) and **is it really them?** (PAM: password, access rules)
> - Read and search an **LDAP** directory: DNs, entries, `posixAccount`, `ldapsearch`, `ldapwhoami`
> - Configure **SSSD** as an LDAP client: `sssd.conf`, permissions, `nsswitch.conf`, home directories created at first login
> - Say why LDAP passwords must travel over **TLS**, and which SSSD options turn it on
> - Join a server to **Active Directory** with `realm` and to **FreeIPA** with `ipa-client-install`, and limit who may log in
> - Troubleshoot with `getent`, `id`, `sssctl`, `sss_cache` and the SSSD logs, including when the directory is down

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective in the current exam (it was dropped after RHEL 7). Assumed knowledge in Red Hat's Identity Management and RHCE work |
> | **CompTIA Linux+ (XK0-006)** | **3.1** Authentication, authorization, accounting. Topics: LDAP, Kerberos, SSSD, `realm`, how PAM and NSS fit together |
> | **LPIC-1 (v5.0)** | Not an objective (LDAP clients and servers are LPIC-2 topics) |
> | **LFCS** | Users and Groups: Configure the system to use LDAP user and group accounts |

> [!warning] Exam tip
> In LFCS the task is usually "this machine must use the LDAP server at ldap.example.com, base dc=example,dc=com". The marks are for: SSSD installed and running, `/etc/sssd/sssd.conf` owned by root with mode **0600** (SSSD refuses to start otherwise), `sss` in the `passwd` and `group` lines of `/etc/nsswitch.conf`, and proof with **`getent passwd USER`** and **`id USER`**. Create home directories at login with **`pam-auth-update --enable mkhomedir`** on Ubuntu (`authselect ... with-mkhomedir` on RHEL).

---

## 1. Two Questions at Every Login

> [!model] Mental model: a receptionist with a phone book and a front desk
> When alice types her name at a login prompt, Linux asks two separate questions. **"Who is alice?"** goes to NSS, the name service switch, which looks her up in `/etc/passwd` and then anywhere else `/etc/nsswitch.conf` lists, and comes back with a UID, a home and groups. **"Is this really alice, and may she log in here?"** goes to PAM, which checks the password and the access rules. SSSD answers both questions for directory users: it is the receptionist who phones the directory, and who keeps a copy of the answers in case the phone line is down.

```flow
dir: right
title: Where a directory login goes
login, ssh, su |
-> who is alice?
NSS | nsswitch.conf: files sss
-> sss
SSSD | cache in /var/lib/sss
-> LDAP or Kerberos
Directory | AD, FreeIPA, OpenLDAP
```

```
 ssh alice@web01
   │
   ├── NSS: "who is alice?"  → /etc/passwd (files) → not there → sss → SSSD
   │        answer: uid=10001 gid=10001 home=/home/alice shell=/bin/bash groups=ops
   │
   └── PAM: "password right? may she log in?" → pam_unix (local) → pam_sss → SSSD
            SSSD binds to LDAP as alice (or gets a Kerberos ticket from AD/IPA)
            answer: yes / no, plus access rules (only the ops group may log in here)
```

Local accounts keep working: `files` comes first in `nsswitch.conf`, so `root` and the service accounts in `/etc/passwd` never depend on the network. That is why you always keep at least one **local** admin account with sudo rights on a server that uses a directory.

---

## 2. The Pieces

| Piece | What it is | Where it lives |
| :--- | :--- | :--- |
| **Directory** | A database of people and groups that many machines read: OpenLDAP, Active Directory, FreeIPA / IdM, 389 Directory Server | On other servers; you talk to it over the network |
| **LDAP** | The protocol for reading and searching a directory. Port **389** (plain or StartTLS), **636** (LDAPS, TLS from the start) | `ldapsearch`, `ldapadd`, `ldapwhoami` from the `ldap-utils` / `openldap-clients` package |
| **Kerberos** | Ticket-based login used by AD and FreeIPA: the password is checked once, then a ticket proves who you are. Port **88**. Needs clocks within **5 minutes** and working DNS | `kinit`, `klist`, `/etc/krb5.conf`, `/etc/krb5.keytab` |
| **NSS** | The name service switch: where lookups of users, groups and hosts go | `/etc/nsswitch.conf` (`passwd: files sss`) |
| **PAM** | The pluggable authentication modules that check passwords and access | `/etc/pam.d/` (see [[Sudoers & PAM]]) |
| **SSSD** | The System Security Services Daemon: one service that talks to the directory, answers NSS and PAM, and caches users and passwords for offline login | `/etc/sssd/sssd.conf`, `/var/lib/sss/`, `/var/log/sssd/` |
| **realmd** | A helper that discovers an AD or IPA domain and joins it, writing the SSSD and Kerberos config for you | `realm discover`, `realm join` |

Older guides use `nslcd` / `nss-pam-ldapd` or `nscd` instead of SSSD. Both RHEL and Ubuntu now use SSSD; learn it and you can read the old setups.

---

## 3. LDAP in Five Minutes

A directory is a tree of **entries**. Each entry has a **DN** (distinguished name), its full path from the top, written right to left like a postal address:

```
dc=example,dc=lab                     the top (domain components of example.lab)
├── ou=People,dc=example,dc=lab       an organizational unit
│   └── uid=alice,ou=People,dc=example,dc=lab
└── ou=Groups,dc=example,dc=lab
    ├── cn=alice,ou=Groups,dc=example,dc=lab
    └── cn=ops,ou=Groups,dc=example,dc=lab
```

An entry is a list of **attributes**. Its **objectClasses** say which attributes it may and must have. For a Linux login, the important class is **`posixAccount`**: it carries exactly the fields of an `/etc/passwd` line.

| `/etc/passwd` field | LDAP attribute (RFC 2307 schema) |
| :--- | :--- |
| user name | `uid` |
| UID / GID | `uidNumber` / `gidNumber` |
| full name | `cn` (or `gecos`) |
| home / shell | `homeDirectory` / `loginShell` |
| group members | `memberUid` on a `posixGroup` (RFC 2307), or `member: DN` (RFC 2307bis, AD) |

**Binding** is logging in to the directory. An *anonymous* bind can usually read public attributes; a *simple* bind sends a DN and a password; that password goes over the wire as written unless the connection uses TLS.

```bash
# search: -x simple auth, -H server, -b where to start, then a filter and the attributes you want
ldapsearch -x -H ldap://ldap.example.lab -b dc=example,dc=lab '(uid=alice)' uid uidNumber homeDirectory
# who does the server think I am after binding as alice?
ldapwhoami -x -H ldap://ldap.example.lab -D uid=alice,ou=People,dc=example,dc=lab -W
```

Filters are prefix notation in brackets: `(uid=alice)`, `(objectClass=posixGroup)`, `(&(objectClass=posixAccount)(uidNumber>=10000))`, `(|(uid=alice)(uid=bob))`.

---

## 4. Lab: A Directory and a Client

Do this in a **lab VM** (or a container) running **Ubuntu 24.04**: it installs an LDAP server and points the same machine's logins at it. Tested on Ubuntu 24.04 with OpenLDAP 2.6 and SSSD 2.9. RHEL has not shipped an OpenLDAP *server* since RHEL 8 (Red Hat points you to Directory Server or IdM), so run the server part on Ubuntu; the client part on RHEL is shown after it.

**The server: slapd with a base of `dc=example,dc=lab`**
```bash
sudo apt install -y slapd ldap-utils
sudo dpkg-reconfigure slapd          # domain: example.lab, organisation: Example Lab, admin password
ldapsearch -x -H ldap://localhost -b dc=example,dc=lab -LLL dn
# dn: dc=example,dc=lab
```

**Add a person and two groups.** Save this as `people.ldif`:
```text
dn: ou=People,dc=example,dc=lab
objectClass: organizationalUnit
ou: People

dn: ou=Groups,dc=example,dc=lab
objectClass: organizationalUnit
ou: Groups

dn: uid=alice,ou=People,dc=example,dc=lab
objectClass: inetOrgPerson
objectClass: posixAccount
objectClass: shadowAccount
uid: alice
cn: Alice Admin
sn: Admin
uidNumber: 10001
gidNumber: 10001
homeDirectory: /home/alice
loginShell: /bin/bash

dn: cn=alice,ou=Groups,dc=example,dc=lab
objectClass: posixGroup
cn: alice
gidNumber: 10001

dn: cn=ops,ou=Groups,dc=example,dc=lab
objectClass: posixGroup
cn: ops
gidNumber: 10100
memberUid: alice
```
```bash
ldapadd -x -H ldap://localhost -D cn=admin,dc=example,dc=lab -W -f people.ldif
ldappasswd -x -H ldap://localhost -D cn=admin,dc=example,dc=lab -W -S uid=alice,ou=People,dc=example,dc=lab
ldapsearch -x -H ldap://localhost -b dc=example,dc=lab -LLL '(uid=alice)' uid uidNumber gidNumber homeDirectory loginShell
ldapwhoami -x -H ldap://localhost -D uid=alice,ou=People,dc=example,dc=lab -W
# dn:uid=alice,ou=People,dc=example,dc=lab
```
Pick UIDs from **10000** up so directory users never collide with local ones (local users start at 1000).

**The client: SSSD**
```bash
sudo apt install -y sssd-ldap sssd-tools libnss-sss libpam-sss
sudo tee /etc/sssd/sssd.conf >/dev/null <<'EOF'
[sssd]
services = nss, pam
domains = example.lab

[domain/example.lab]
id_provider = ldap
auth_provider = ldap
ldap_uri = ldap://localhost
ldap_search_base = dc=example,dc=lab
ldap_schema = rfc2307
cache_credentials = true
# lab only: lets SSSD send passwords without TLS. Section 5 shows the real setup.
ldap_auth_disable_tls_never_use_in_production = true
EOF
sudo chmod 600 /etc/sssd/sssd.conf     # root:root 0600, or SSSD will not start
sudo systemctl restart sssd
grep -E '^(passwd|group|shadow):' /etc/nsswitch.conf
# passwd:         files sss       (libnss-sss added "sss" when it was installed)
```

**Prove it**
```bash
getent passwd alice
# alice:*:10001:10001:Alice Admin:/home/alice:/bin/bash
id alice
# uid=10001(alice) gid=10001(alice) groups=10001(alice),10100(ops)
getent group ops
# ops:*:10100:alice
```
The `*` in the password field is normal: the hash stays in the directory, never on the client.

**Home directories at first login.** The directory knows alice's home path, but nothing has created it on this machine:
```bash
sudo su - alice
# su: warning: cannot change directory to /home/alice: No such file or directory
sudo pam-auth-update --enable mkhomedir          # adds pam_mkhomedir.so to common-session
sudo su - alice -c pwd
# /home/alice     (created on the spot, owned by alice, copied from /etc/skel)
```

**The same client on RHEL 9/10**
```bash
sudo dnf install -y sssd sssd-ldap oddjob-mkhomedir
# write the same /etc/sssd/sssd.conf, chmod 600
sudo authselect select sssd with-mkhomedir --force   # sets nsswitch.conf and the PAM stack
sudo systemctl enable --now sssd oddjobd
```
On RHEL, never edit `/etc/nsswitch.conf` or `/etc/pam.d/system-auth` by hand: **authselect** owns them and overwrites hand edits. Pick a profile (`sssd`, or `local` for local accounts only) and features (`with-mkhomedir`, `with-faillock`, `with-sudo`).

---

## 5. TLS: Passwords Never Cross the Network in the Clear

With `auth_provider = ldap`, SSSD checks a password by binding to the directory *as the user*. Without TLS that password is readable by anyone on the path. SSSD therefore refuses password logins over an unencrypted connection unless you add the lab-only option above (and `sssctl config-check` warns about that option, which is a reminder in itself).

The real setup, either of these:
```ini
# LDAPS: TLS from the first byte, port 636
ldap_uri = ldaps://ldap.example.com
ldap_tls_cacert = /etc/pki/tls/certs/example-ca.pem      # Ubuntu: /etc/ssl/certs/example-ca.pem
ldap_tls_reqcert = demand                                # the default: verify the server certificate

# or StartTLS: start on 389, upgrade to TLS before any password is sent
ldap_uri = ldap://ldap.example.com
ldap_id_use_start_tls = true
ldap_tls_cacert = /etc/pki/tls/certs/example-ca.pem
```
Test the TLS side on its own before you blame SSSD:
```bash
openssl s_client -connect ldap.example.com:636 -CAfile /etc/pki/tls/certs/example-ca.pem </dev/null | grep -E 'subject=|Verify return'
ldapsearch -x -ZZ -H ldap://ldap.example.com -b dc=example,dc=com '(uid=alice)'   # -ZZ: StartTLS or fail
```
`Verify return code: 0 (ok)` means the certificate chain checks out; anything else is a CA or hostname problem, covered in [[TLS Certificates]].

---

## 6. Joining Active Directory with realmd

Most companies already have Active Directory, so most Linux servers you meet join it rather than an OpenLDAP server. AD is LDAP for the directory plus **Kerberos** for passwords, and `realmd` sets up both. You need: DNS on the server pointing at the domain controllers, time in sync (chrony, see [[Time, Hostname & Locale]]), and an AD account allowed to join computers. These commands need a real AD domain, so they are not part of the lab; they are the standard procedure on both distros.

```bash
# RHEL: sudo dnf install -y realmd sssd adcli oddjob-mkhomedir samba-common-tools krb5-workstation
# Ubuntu: sudo apt install -y realmd sssd-ad sssd-tools adcli packagekit krb5-user libnss-sss libpam-sss
realm discover corp.example.com          # finds the domain controllers through DNS SRV records
sudo realm join -U admin-alice corp.example.com
realm list                               # configured: kerberos-member, login-policy, ...
id alice@corp.example.com                # users and AD groups, from the domain
sudo realm deny --all                    # nobody from AD may log in...
sudo realm permit -g linux-admins@corp.example.com   # ...except this group
```

What `realm join` did: created a computer account in AD, wrote the machine's Kerberos key to **`/etc/krb5.keytab`**, wrote `/etc/sssd/sssd.conf` with `id_provider = ad`, and switched NSS and PAM to SSSD. Two `sssd.conf` settings you often change afterwards:

| Setting | Default after join | Why change it |
| :--- | :--- | :--- |
| `use_fully_qualified_names` | `True`: users are `alice@corp.example.com` | Set `False` for plain `alice`, if no local name clashes |
| `fallback_homedir` | `/home/%u@%d` | `/home/%u` for short home paths |

Kerberos in two commands: `kinit alice@CORP.EXAMPLE.COM` gets a ticket with alice's password, `klist` shows it. If `kinit` says **"Clock skew too great"**, fix time sync first: Kerberos refuses clocks more than 5 minutes apart.

---

## 7. FreeIPA / Red Hat Identity Management

FreeIPA bundles a directory (389 Directory Server), Kerberos, DNS, a certificate authority, and central **sudo rules** and **host-based access control** in one product with a web UI. Red Hat supports it as **IdM**. A client joins with one command:

```bash
sudo dnf install -y ipa-client
sudo ipa-client-install --domain=ipa.example.com --mkhomedir
```
It writes the same pieces as `realm join`: SSSD with `id_provider = ipa`, Kerberos, the keytab, and `authselect` with mkhomedir. With IPA, who may log in where and who may `sudo` what are rules in the directory, not files on each server.

---

## 8. Who May Log In, and Who Gets sudo

Being in the directory should not mean you can log in to every server. Limit it on the client:

```ini
# /etc/sssd/sssd.conf, in the domain section: only these groups may log in here
access_provider = simple
simple_allow_groups = ops, dba
```
(`realm permit -g` writes the same thing for AD domains.) Then give directory groups sudo rights like any local group, in a file under `/etc/sudoers.d/`:
```bash
echo '%ops ALL=(ALL) ALL' | sudo tee /etc/sudoers.d/ops
sudo visudo -cf /etc/sudoers.d/ops       # always check the syntax
```
For an AD group with spaces, escape them: `%domain\ admins@corp.example.com ALL=(ALL) ALL`. The rules of [[Sudoers & PAM]] apply unchanged.

---

## 9. The Cache, and Troubleshooting

SSSD keeps users, groups and (with `cache_credentials = true`) password hashes in `/var/lib/sss/db/`. If the directory goes down, people who have logged in before can still log in. In the lab, with slapd stopped and the cache marked expired, this still worked:

```bash
sudo systemctl stop slapd
sudo sss_cache -E                         # mark every cached entry as out of date
id alice                                  # still answers, from the cache: SSSD is offline
echo "alice's password" | pamtester login alice authenticate   # still works: cached credentials
```

The same cache is behind the most common surprise: you change a group in the directory and `id alice` still shows the old one. Entries are cached for 90 minutes by default (`entry_cache_timeout = 5400`). Clear them with **`sudo sss_cache -E`** (all) or `sss_cache -u alice` (one user).

**Order of checks when a directory user cannot log in**

1. `systemctl status sssd`: is it running? If not, `journalctl -u sssd` (permissions on `sssd.conf` are the usual reason).
2. `sudo sssctl config-check`: typos in option names.
3. `getent passwd alice` and `id alice`: does NSS see the user? If not, it is identity: the search base, the URI, `sss` missing from `nsswitch.conf`, or the server unreachable (`ldapsearch` it by hand).
4. If the user is visible but the password fails: authentication. TLS (section 5), Kerberos time and DNS (section 6), or the account locked in the directory.
5. If the password works but login is refused: access rules (`simple_allow_groups`, `realm permit`, AD GPOs) or `/etc/security/access.conf`.
6. Logs: set `debug_level = 6` in the `[domain/...]` section, restart SSSD, and read `/var/log/sssd/sssd_DOMAIN.log`. Turn it back down afterwards.

`getent passwd` with **no name** lists only local users, because SSSD does not list a whole directory by default (`enumerate = false`, wise for an AD with 50,000 users). Always test with a name.

---

## 10. Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What does this line say about where alice's account comes from?
> ```text
> $ getent passwd alice
> alice:*:10001:10001:Alice Admin:/home/alice:/bin/bash
> ```
> A UID of 10001 (above the local range) and `*` instead of `x` in the password field: the entry came from SSSD, not `/etc/passwd`, and the password hash stays in the directory. `grep alice /etc/passwd` would find nothing.

> [!output] SSSD will not start. What is wrong, and what is the fix?
> ```text
> [sssd] [sss_ini_read_sssd_conf] (0x0020): Permission check on config file failed.
> File ownership and permissions check failed. Expected root:root and 0600.
> ```
> `/etc/sssd/sssd.conf` is readable by others (it can hold a bind password). `sudo chown root:root /etc/sssd/sssd.conf && sudo chmod 600 /etc/sssd/sssd.conf`, then restart SSSD.

> [!output] What did the config check find, and does it stop SSSD?
> ```text
> Issues identified by validators: 1
> [rule/allowed_domain_options]: Attribute 'ldap_serch_base' is not allowed in section 'domain/example.lab'. Check for typos.
> ```
> A typo: `ldap_serch_base` instead of `ldap_search_base`. SSSD still starts but ignores the line, so it searches from the wrong place and finds no users. `sssctl config-check` is the quickest way to catch this.

> [!output] alice logs in fine on web01 but the directory admin says she is not in `ops` any more. Why does the server disagree?
> ```text
> $ id alice
> uid=10001(alice) gid=10001(alice) groups=10001(alice),10100(ops)
> ```
> SSSD answered from its cache, which keeps entries for 90 minutes by default. `sudo sss_cache -u alice` (or `-E` for everything) makes the next lookup ask the directory again.

---

## 11. Common Beginner Mistakes

| Mistake | What happens | Fix |
| :--- | :--- | :--- |
| `sssd.conf` with mode 0644 | SSSD refuses to start | `chmod 600`, owner root |
| Editing `nsswitch.conf` or `/etc/pam.d/system-auth` by hand on RHEL | authselect overwrites it later | `authselect select sssd with-mkhomedir --force` |
| Testing with `getent passwd` and no name | Directory users "missing" | `getent passwd alice` |
| No local admin account | Directory down = nobody can fix the server | Keep a local sudo user and root console access |
| `ldap://` with passwords and no StartTLS | Passwords in the clear, or SSSD refuses logins | `ldaps://` or `ldap_id_use_start_tls = true` with `ldap_tls_cacert` |
| Clock 10 minutes off on an AD member | Kerberos fails: "Clock skew too great" | chrony syncing to the domain controllers |
| Server DNS not pointing at AD | `realm discover` finds nothing | Use the AD DNS servers (or forwarders that know the domain) |
| UIDs overlapping local ones | Two users share file ownership | Directory UIDs from 10000 up (AD: SSSD maps SIDs to high UIDs) |
| Changing groups and expecting it now | Old groups for up to 90 minutes | `sss_cache -E`, and the user logs in again |

---

## 12. Hands-On Checklist

- [ ] Explain, for one SSH login, which part NSS answers and which part PAM answers, and where SSSD sits
- [ ] Install slapd, add the `People` and `Groups` units, a `posixAccount` user and a `posixGroup` from an LDIF file
- [ ] Find the user with `ldapsearch` and a filter, and bind as them with `ldapwhoami`
- [ ] Configure SSSD as an LDAP client and prove it with `getent passwd USER`, `id USER` and `getent group GROUP`
- [ ] Break `sssd.conf` permissions on purpose, read the error, and fix it
- [ ] Turn on home directory creation at first login and log in as the directory user with `su -`
- [ ] Stop the LDAP server, expire the cache with `sss_cache -E`, and show that `id` and a password check still work
- [ ] Allow only one directory group to log in with `access_provider = simple`, and give that group sudo rights in `/etc/sudoers.d/`
- [ ] Write the `sssd.conf` lines for LDAPS with a CA certificate, and the `realm` commands to join and restrict an AD domain

---

## 13. Self-Check Questions

> [!question]- 1. Which two questions does every login ask, and which subsystem answers each?
> "Who is this user?" (name, UID, groups, home): NSS, configured in `/etc/nsswitch.conf`. "Is it really them, and may they log in?": PAM, configured in `/etc/pam.d/`. SSSD answers both for directory users.

> [!question]- 2. What does SSSD add over talking to LDAP directly?
> One service for identity and authentication against LDAP, AD or IPA, with a cache: lookups are fast and people who logged in before can still log in when the directory is unreachable.

> [!question]- 3. SSSD refuses to start after you wrote `/etc/sssd/sssd.conf`. What is the first thing to check?
> Ownership and mode: it must be `root:root` and `0600`. The log says "File ownership and permissions check failed".

> [!question]- 4. What does `passwd: files sss` in `/etc/nsswitch.conf` mean?
> Look users up in `/etc/passwd` first, then ask SSSD. Local accounts win and keep working when the directory is down.

> [!question]- 5. Which LDAP object class makes an entry usable as a Linux login, and which attributes does it carry?
> `posixAccount`: `uid`, `uidNumber`, `gidNumber`, `homeDirectory`, `loginShell` (and `cn`/`gecos`), the fields of an `/etc/passwd` line.

> [!question]- 6. Why must LDAP authentication use LDAPS or StartTLS?
> A simple bind sends the user's password to the server as written; without TLS anyone on the network path can read it. SSSD refuses password logins over unencrypted LDAP unless you override it.

> [!question]- 7. Which two things must be right before `realm join` to Active Directory can work?
> DNS must resolve the domain's SRV records (point the server at the AD DNS), and the clock must be within 5 minutes of the domain controllers for Kerberos.

> [!question]- 8. A user's group changed in the directory, but `id` on the server still shows the old one. Why, and what do you run?
> SSSD serves the cached entry until it expires (90 minutes by default). `sudo sss_cache -E` (or `-u USER`) forces a fresh lookup.

> [!question]- 9. How do you let only the `ops` directory group log in to a server?
> In the SSSD domain section: `access_provider = simple` and `simple_allow_groups = ops`; for an AD domain, `realm deny --all` then `realm permit -g ops@DOMAIN`.

> [!question]- 10. Why does `getent passwd` without arguments not show directory users?
> SSSD does not enumerate the whole directory by default (`enumerate = false`). Ask for a specific name: `getent passwd alice`.

> [!question]- 11. On RHEL, how do you switch logins to SSSD with home directories created at first login?
> `authselect select sssd with-mkhomedir --force`, then enable `sssd` and `oddjobd`. Do not edit the generated files by hand.

---

## Quick Cheat Sheet

| Goal | Command / file |
| :--- | :--- |
| Search the directory | `ldapsearch -x -H ldap://HOST -b BASE '(uid=alice)'` |
| Bind as a user | `ldapwhoami -x -H ldap://HOST -D DN -W` |
| Add entries / set a password | `ldapadd -x -D ADMIN_DN -W -f file.ldif` · `ldappasswd -x -D ADMIN_DN -W -S USER_DN` |
| SSSD config | `/etc/sssd/sssd.conf` (root:root 0600) · `sssctl config-check` |
| Where lookups go | `/etc/nsswitch.conf`: `passwd: files sss` |
| Switch to SSSD (RHEL) | `authselect select sssd with-mkhomedir --force` |
| Home dirs (Ubuntu) | `pam-auth-update --enable mkhomedir` |
| Test identity | `getent passwd alice` · `id alice` · `getent group ops` |
| Domain state | `sssctl domain-status DOMAIN` · `sssctl user-show alice` |
| Clear the cache | `sss_cache -E` · `sss_cache -u alice` |
| Logs | `/var/log/sssd/` · `debug_level = 6` · `journalctl -u sssd` |
| Join AD | `realm discover DOMAIN` · `realm join -U ADMIN DOMAIN` · `realm list` |
| Limit AD logins | `realm deny --all` · `realm permit -g GROUP@DOMAIN` |
| Join FreeIPA | `ipa-client-install --domain=DOMAIN --mkhomedir` |
| Kerberos | `kinit user@REALM` · `klist` · `/etc/krb5.keytab` |
| Limit logins (LDAP) | `access_provider = simple` · `simple_allow_groups = ops` |

---

## Connections
- **Parent:** [[18 - Security Hardening]]
- **Sibling Sub-Nodes:** [[Sudoers & PAM]], [[TLS Certificates]]
- **Related Notes:** [[Users and Groups]], [[Create / Delete / Update Users]], [[DNS & Name Resolution]], [[Time, Hostname & Locale]], [[SSH Hardening]]
