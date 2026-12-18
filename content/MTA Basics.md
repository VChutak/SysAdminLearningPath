---
title: "MTA Basics"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "MTA Basics (Postfix, Aliases, .forward & the Mail Queue)"
  - "Mail Transfer Agent"
  - "Postfix"
  - "mailq"
tags: [devops, linux, lpic-1, mail, mta, postfix, exim, sendmail, aliases, smtp, sysadmin]
category: Linux Roadmap
verified: 2026-12-18
---

# MTA Basics (Postfix, `/etc/aliases`, `~/.forward` & the Mail Queue)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Certification Focus (LPIC-1 108.3 + Production Ops)
> A **Mail Transfer Agent (MTA)** is the server program that accepts email and passes it on, either to another mail server over **SMTP** or into a local mailbox. Most sysadmins never run a company mail server (that is usually Microsoft 365, Google Workspace or a dedicated team). But almost every Linux server still needs a **small local MTA**, because system tools send their reports by mail: `cron` job output, `smartd` disk warnings, `mdadm` RAID failures, unattended upgrades. Without an MTA those messages are silently lost. This note covers the parts you need for that job and for the exam: what an MTA does, the **sendmail-compatible commands** every MTA provides, **aliases**, **`.forward`**, and the **queue**.

> [!abstract] What you will be able to do after this note
> - Name the parts of mail delivery: **MUA, MSA, MTA, MDA** and where mailboxes live
> - Know which MTA each distro uses: **Postfix** (RHEL 10, Ubuntu), **Exim** (Debian default), **Sendmail** (legacy, removed in RHEL 10)
> - Use the commands every MTA provides: **`sendmail`**, **`mailq`**, **`newaliases`**, and send a test with **`mail`**
> - Redirect mail with **`/etc/aliases`** and **`~/.forward`**
> - Inspect, flush and clear the **mail queue**
> - Set up a **send-only** server that relays through a smarthost

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration. Topics: mail as one of the network services a server may run (SMTP ports 25/587, local delivery, queue tools) |
> | **LPIC-1 (v5.0)** | **108.3** Mail Transfer Agent (MTA) basics. Topics: `~/.forward`, the sendmail emulation commands, `newaliases`, `mail`, `mailq`, awareness of Postfix, Sendmail and Exim |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> LPIC-1 asks about **concepts and commands**, not about writing a full mail server configuration. Know: `newaliases` must be run after editing **`/etc/aliases`**; **`~/.forward`** redirects one user's mail and needs no command; **`mailq`** (same as `sendmail -bp`) shows the queue; every MTA ships a **`sendmail` command** for compatibility; and the three MTA names **Postfix, Sendmail, Exim**.

---

## 1. How Email Moves

> [!model] Mental model: mail moves like a parcel between post offices
> A mail program (MUA) hands the message to a submission server; MTAs pass it from server to server over SMTP, each looking up the next hop in DNS (MX records); the last one hands it to a delivery agent (MDA) that drops it into a mailbox. On most servers you only need the first hop to work: a **send-only** MTA that relays everything through your organisation's smarthost.

```flow
dir: right
title: The path of one email
MUA | mail, a mail client
-> submit
MTA | Postfix: queues, retries
-> SMTP to the MX
receiving MTA |
->
MDA | writes the mailbox
```

```
 You (MUA: mail, mutt, Thunderbird)
   │  SMTP submission, port 587 (or 465 with TLS)
   ▼
 MSA/MTA of your organisation (Postfix, Exim, ...)
   │  SMTP, port 25, server to server (DNS MX record says where)
   ▼
 Recipient's MTA
   │  hands the message to
   ▼
 MDA (local delivery: Postfix "local", Dovecot LDA, procmail)
   │  writes to
   ▼
 Mailbox: /var/spool/mail/USER (mbox)  or  ~/Maildir/ (one file per message)
   │  read with IMAP (143/993) or POP3 (110/995) from a server like Dovecot,
   ▼  or locally with the "mail" command
 Recipient's MUA
```

| Term | Meaning | Examples |
| :--- | :--- | :--- |
| **MUA** (Mail User Agent) | The program a person uses to read and write mail | `mail`/`mailx`, `mutt`, Thunderbird |
| **MSA** (Mail Submission Agent) | Accepts mail from users, usually with login, on port 587 | Postfix `submission` service |
| **MTA** (Mail Transfer Agent) | Moves mail between servers with SMTP | **Postfix**, **Exim**, **Sendmail** |
| **MDA** (Mail Delivery Agent) | Writes the message into the user's mailbox | Postfix `local`, Dovecot LDA, procmail |
| **Mailbox format** | **mbox**: one file per user (`/var/spool/mail/alice`; `/var/mail` is a symlink to it). **Maildir**: a directory, one file per message | |

---

## 2. Which MTA Your Distro Uses

| Distro | MTA | Notes |
| :--- | :--- | :--- |
| **RHEL 9 / 10** | **Postfix** | Not in a minimal install: `dnf install postfix s-nail`. **Sendmail is no longer included in RHEL 10**; Red Hat recommends Postfix. On RHEL 10, Postfix uses **LMDB** maps (`lmdb:`) instead of Berkeley DB (`hash:`) |
| **Ubuntu** | **Postfix** (the default MTA package) | Not installed on Ubuntu Server by default. `apt install postfix` asks for a setup type: *Internet Site*, *Satellite system* (send through a smarthost), *Local only*, ... (`dpkg-reconfigure postfix` to change) |
| **Debian** | **Exim** (`exim4`) | Pulled in by default when a package needs an MTA; Postfix is one command away |
| **Legacy Unix / old RHEL** | **Sendmail** | Its configuration (`sendmail.mc` → `sendmail.cf` via `m4`) is famously hard; still seen on old systems |

The `mail` command comes from a separate package: **`s-nail`** on RHEL 9/10 (provides `mail` and `mailx`), **`bsd-mailx`** or **`mailutils`** on Ubuntu.

Logs: RHEL writes mail logs to **`/var/log/maillog`** (through rsyslog); Ubuntu to **`/var/log/mail.log`**. Both are in the journal too: `journalctl -u postfix`.

---

## 3. The Sendmail Compatibility Layer

Sendmail was the first widely used Unix MTA, and thousands of scripts call its commands. So **every** MTA installs a `/usr/sbin/sendmail` program with the same options, plus two short names:

| Command | Same as | What it does |
| :--- | :--- | :--- |
| `sendmail user@example.com < msg.txt` | | Hand a message to the local MTA (what `cron`, PHP and monitoring tools call) |
| **`mailq`** | `sendmail -bp` | List the messages waiting in the queue |
| **`newaliases`** | `sendmail -bi` | Rebuild the alias database from `/etc/aliases` |

On a Postfix system these call Postfix; on Exim they call Exim. That's why the LPIC objective calls them the "sendmail emulation layer".

Native Postfix tools you will also meet:

| Command | Purpose |
| :--- | :--- |
| `postqueue -p` | Show the queue (what `mailq` runs) |
| `postqueue -f` | **Flush**: try to deliver all queued mail now |
| `postsuper -d QUEUE_ID` / `postsuper -d ALL` | Delete one / all queued messages |
| `postcat -q QUEUE_ID` | Show a queued message |
| `postconf -n` | Show only the settings that differ from the defaults |
| `postconf -e 'key = value'` | Change a setting in `/etc/postfix/main.cf` |
| `postfix check` | Check the configuration and file permissions |
| `postfix reload` / `systemctl reload postfix` | Re-read the configuration |

---

## 4. Lab: A Local-Only Mail System

Do this in a **lab VM**. It installs Postfix listening only on localhost, so it cannot send mail to the internet.

```bash
# RHEL 9/10
sudo dnf install -y postfix s-nail
sudo systemctl enable --now postfix
postconf inet_interfaces          # RHEL default: localhost

# Ubuntu (choose "Local only" when asked)
sudo apt install -y postfix bsd-mailx
postconf inet_interfaces          # loopback-only

# Two test users
sudo useradd -m alice; sudo useradd -m bob
```

**Send and read local mail**
```bash
echo "test body" | mail -s "hello" alice
sudo ls -l /var/mail/                 # alice's mbox file appears, owned by alice, mode 0600
sudo su - alice -c 'mail'             # read it (type the message number, q to quit)
```

**Aliases: one name, several mailboxes**
```bash
echo "support: alice, bob" | sudo tee -a /etc/aliases
sudo newaliases                        # REQUIRED: rebuilds /etc/aliases.db (lmdb on RHEL 10)
echo "printer on fire" | mail -s "ticket" support
# both /var/mail/alice and /var/mail/bob now contain "ticket"
```

**Send root's mail to a real person.** This is the most useful line on any server:
```bash
echo "root: alice" | sudo tee -a /etc/aliases      # in production: root: ops-team@example.com
sudo newaliases
echo "from cron" | mail -s "to root" root          # arrives in alice's mailbox
```
Check `/etc/aliases` first: most distros already have entries such as `postmaster: root`, and some already have a commented `# root:` line to edit instead.

**`~/.forward`: a user redirects their own mail (no root, no command needed)**
```bash
sudo su - bob -c 'echo "alice@localhost" > ~/.forward && chmod 644 ~/.forward'
echo "hi bob" | mail -s "for bob" bob
# the message lands in alice's mailbox, not bob's
```
`.forward` must be owned by the user. Keep it writable only by them: some MTAs (Sendmail, Exim) ignore a group- or world-writable `.forward`, and anyone who can edit it can read the user's mail.

**The queue**
```bash
# Make delivery fail on purpose: relay through an address that doesn't exist
sudo postconf -e 'relayhost = [192.0.2.10]:587'    # 192.0.2.0/24 is reserved for documentation
sudo postfix reload
echo q | mail -s queued someone@example.org
mailq
# -Queue ID-  --Size-- ----Arrival Time---- -Sender/Recipient-------
# 619A3B64CD      372 Mon Dec 14 23:54:31  root@...
#               (connect to 192.0.2.10[192.0.2.10]:587: No route to host)
#                                          someone@example.org
sudo postqueue -f          # retry now (will fail again)
sudo postsuper -d ALL      # postsuper: Deleted: 1 message
sudo postconf -e 'relayhost ='; sudo postfix reload
```
Postfix keeps retrying deferred mail for **5 days** by default (`maximal_queue_lifetime`), then bounces it to the sender.

---

## 5. Send-Only Server Through a Smarthost (Real-World Setup)

Most servers should **send** alerts but never **receive** mail from outside. The usual pattern is a "null client" or "satellite": Postfix listens only on localhost and relays everything through your organisation's mail service or a provider (Amazon SES, SendGrid, Microsoft 365, ...):

```bash
sudo postconf -e \
  'inet_interfaces = loopback-only' \
  'relayhost = [smtp.example.com]:587' \
  'smtp_tls_security_level = encrypt' \
  'smtp_sasl_auth_enable = yes' \
  'smtp_sasl_security_options = noanonymous' \
  'smtp_sasl_password_maps = lmdb:/etc/postfix/sasl_passwd'   # Ubuntu: hash:/etc/postfix/sasl_passwd

echo '[smtp.example.com]:587 USERNAME:PASSWORD' | sudo tee /etc/postfix/sasl_passwd
sudo chmod 600 /etc/postfix/sasl_passwd
sudo postmap /etc/postfix/sasl_passwd       # build the lookup table
sudo systemctl restart postfix
```
On RHEL, login with a password also needs the **`cyrus-sasl-plain`** package. Many providers also require that the sender address (`myorigin`, or the `From:` of your scripts) belongs to a verified domain.

> [!warning] Never run an open relay
> An MTA that accepts mail from anyone on the internet and passes it on to anyone (an **open relay**) is found by spammers within hours, and your IP lands on blocklists. Postfix's defaults (`mynetworks` = localhost only, `smtpd_relay_restrictions` with `reject_unauth_destination`/`defer_unauth_destination`) prevent this. Don't add whole subnets to `mynetworks` and don't open port 25 in the firewall unless this machine really is a mail server.

---

## 6. Where You Will Meet Mail on Servers

| Source | How it sends | Where to set the recipient |
| :--- | :--- | :--- |
| `cron` | Output of every job is mailed to the job owner | `MAILTO=ops@example.com` at the top of the crontab; or alias the user |
| `smartd` (disk health) | `-m root` in `/etc/smartd.conf` | Alias `root` |
| `mdadm` (software RAID) | `MAILADDR` in `/etc/mdadm.conf` (`/etc/mdadm/mdadm.conf` on Ubuntu) | |
| `unattended-upgrades` (Ubuntu) | `Unattended-Upgrade::Mail` | |
| `dnf-automatic` (RHEL) | `emit_via = email` in `/etc/dnf/automatic.conf` | `email_to` |
| Scripts | `mail -s "subject" addr < file` or `sendmail` | |

> [!example] The classic symptom
> "The disk failed weeks ago and nobody got an email." The RAID tool did send it, to `root@localhost`, into `/var/mail/root`, which no one reads. Fix it once: `root: your-team@example.com` in `/etc/aliases`, `newaliases`, and a working relay (section 5).

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> - Editing `/etc/aliases` and **forgetting `newaliases`**
> - Writing `.forward` with the wrong owner or loose permissions, so it's ignored or open to tampering
> - Opening port 25 on a server that only needs to send
> - Using `hash:` maps from an old guide on RHEL 10 (error: `unsupported dictionary type: hash`); use `lmdb:`
> - Letting `root`'s mail pile up unread in `/var/mail/root`
> - Testing with a real external address from a lab VM: residential and cloud IPs are usually blocked or treated as spam; test with local users first

---

## 8. Hands-On Certification Checklist

- [ ] Explain the path of one email from MUA to mailbox, naming MUA, MTA and MDA and the ports involved
- [ ] Install Postfix in local-only mode and send yourself a message with `mail`
- [ ] Find the mailbox file under `/var/mail` and read it with `mail` and with `less`
- [ ] Create an alias for two users, run `newaliases`, and show both receive the message
- [ ] Alias `root` to your user and send a test message to `root`
- [ ] Redirect one user's mail with `~/.forward`
- [ ] Create a stuck message with an unreachable `relayhost`, view it with `mailq` and `sendmail -bp`, then delete it with `postsuper`
- [ ] Show the non-default settings with `postconf -n` and read the mail log on your distro
- [ ] Set `MAILTO` in a test crontab and receive the output of a cron job by mail

---

## 9. Read the Output

Real output from Postfix 3.8 on Ubuntu 24.04 (the log goes to a file via `maillog_file`; on a normal host it is in `/var/log/mail.log`, `/var/log/maillog` or `journalctl -u postfix`). Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Was this message delivered, and to whom?
> ```text
> postfix/local[2485]: B75C645E99C: to=<alice@mail01.example.internal>, orig_to=<alice>, relay=local, delay=0.02, delays=0.01/0.01/0/0, dsn=2.0.0, status=sent (delivered to mailbox)
> ```
> Yes. `status=sent` with a `2.x.x` DSN is success. It was addressed to plain `alice` (`orig_to`), Postfix added the local domain, and the `local` delivery agent put it in `/var/mail/alice`. `B75C645E99C` is the queue ID: grep the log for it to see the message's whole path.

> [!output] Why did this fail, and will Postfix try again?
> ```text
> postfix/local[2485]: BAA5945E99C: to=<ghostuser@mail01.example.internal>, orig_to=<ghostuser>, relay=local, delay=0.01, delays=0/0/0/0, dsn=5.1.1, status=bounced (unknown user: "ghostuser")
> postfix/bounce[2488]: BAA5945E99C: sender non-delivery notification: BC25045E9A1
> ```
> There is no local user or alias `ghostuser`. A `5.x.x` DSN is a permanent failure, so there is no retry: Postfix sends a bounce (non-delivery notification, queue ID `BC25045E9A1`) to the sender. Create the account or add an alias in `/etc/aliases` and run `newaliases`.

> [!output] The message is not lost. What is wrong, and what happens next?
> ```text
> postfix/smtp[2511]: connect to 127.0.0.1[127.0.0.1]:2525: Connection refused
> postfix/smtp[2511]: 9E8A945E9A4: to=<someone@example.org>, relay=none, delay=0.04, delays=0.02/0.02/0/0, dsn=4.4.1, status=deferred (connect to 127.0.0.1[127.0.0.1]:2525: Connection refused)
> ```
> Postfix tried to hand the message to the configured `relayhost` and nothing listens on that address and port. A `4.x.x` DSN with `status=deferred` is temporary: the message stays in the queue and is retried with increasing delays (by default for up to 5 days). Fix the relay host, port or firewall, then `postqueue -f` to retry now.

> [!output] What does this queue listing tell you?
> ```text
> -Queue ID-  --Size-- ----Arrival Time---- -Sender/Recipient-------
> 9E8A945E9A4     322 Fri Dec 18 14:14:21  root@mail01
>                     (connect to 127.0.0.1[127.0.0.1]:2525: Connection refused)
>                                          someone@example.org
>
> -- 0 Kbytes in 1 Request.
> ```
> One message from root to `someone@example.org` is waiting, with the reason for the last failed attempt in brackets. `postcat -q 9E8A945E9A4` shows its content, `postqueue -f` retries it, `postsuper -d 9E8A945E9A4` deletes it. A queue that keeps growing means outbound mail is broken.

---

## 10. Self-Check Questions

> [!question]- 1. What is the difference between an MTA, an MDA and an MUA?
> The MTA moves mail between servers with SMTP; the MDA delivers it into a mailbox; the MUA is the program a person uses to read and write mail.

> [!question]- 2. Name three MTAs and which distro uses each by default.
> Postfix (RHEL, Ubuntu), Exim (Debian), Sendmail (legacy; no longer included in RHEL 10).

> [!question]- 3. You added a line to `/etc/aliases`, but mail to the alias bounces. What did you forget?
> `newaliases` (same as `sendmail -bi`), which rebuilds the alias database the MTA actually reads.

> [!question]- 4. How can a user forward their own mail without root access?
> Put the target address in `~/.forward`, owned by them and writable only by them.

> [!question]- 5. What do `mailq` and `sendmail -bp` show?
> The same thing: messages waiting in the queue, with the reason they're deferred.

> [!question]- 6. Why does a Postfix system have a `sendmail` command?
> Every MTA provides the sendmail compatibility commands (`sendmail`, `mailq`, `newaliases`) so that scripts and tools work regardless of which MTA is installed.

> [!question]- 7. Where is a user's mbox mailbox?
> `/var/spool/mail/USER` (with `/var/mail` as a symlink); Maildir systems use `~/Maildir/`.

> [!question]- 8. Which ports do SMTP, submission, IMAP and POP3 use?
> SMTP 25, submission 587 (465 for implicit TLS), IMAP 143/993, POP3 110/995.

> [!question]- 9. Why should most servers relay through a smarthost instead of sending directly?
> Direct mail from servers is often blocked or marked as spam; a smarthost handles authentication, reputation and retries. The server then needs no open port 25.

> [!question]- 10. Why is "nobody got the RAID failure email" a mail configuration problem?
> System tools mail `root` by default; without an alias for `root` and a working relay, the warnings sit unread in `/var/mail/root`.

---

## Quick Cheat Sheet

| Goal | Command / file |
| :--- | :--- |
| Send a test | `echo body \| mail -s subject user` |
| Hand a file to the MTA | `sendmail user@example.com < msg.txt` |
| Show the queue | `mailq` · `sendmail -bp` · `postqueue -p` |
| Retry the queue now | `postqueue -f` |
| Delete queued mail | `postsuper -d QUEUE_ID` · `postsuper -d ALL` |
| Aliases | `/etc/aliases`, then `newaliases` (`sendmail -bi`) |
| Per-user forwarding | `~/.forward` |
| Postfix settings | `/etc/postfix/main.cf` · `postconf -n` · `postconf -e 'k = v'` |
| Check and reload | `postfix check` · `systemctl reload postfix` |
| Send through a smarthost | `relayhost = [smtp.example.com]:587` + SASL map + `postmap` |
| Local mailboxes | `/var/spool/mail/USER` (`/var/mail`) |
| Logs | RHEL `/var/log/maillog` · Ubuntu `/var/log/mail.log` · `journalctl -u postfix` |
| Cron recipient | `MAILTO=addr` in the crontab |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Starting / Stopping Services]], [[Checking Service Status]], [[Checking Service Logs]], [[Creating New Services]], [[CUPS Printing]]
- **Related Notes:** [[Cron Jobs]], [[System Logging]], [[Logs Location]], [[DNS & Name Resolution]], [[Firewall]], [[Software RAID (mdadm)]]
