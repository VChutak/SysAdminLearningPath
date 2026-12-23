---
title: "Phishing Analysis"
parent: "[[S06 - SOC Operations]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "phishing analysis"
  - "email header analysis"
  - "DMARC"
  - "DKIM"
  - "SPF"
  - "HTML smuggling"
tags: [security, soc, phishing, email]
category: Security Roadmap
verified: 2026-12-22
---

# Phishing Analysis

**Parent:** [[S06 - SOC Operations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Most attacks still start with an email. Users report suspicious messages with a button in their mail client, and an analyst decides: harmless, spam, or phishing, and if phishing, who else received it, who clicked, and what to block. It is the most common L1 task after alert triage, and Blue Team Level 1 spends a whole domain on it.

> [!abstract] What you will be able to do after this note
> - Read the identities in an email: From, Return-Path, Reply-To and the connecting server
> - Evaluate SPF, DKIM and DMARC, and explain why alignment matters more than "pass"
> - Spot lookalike domains and links whose text shows a different address
> - Assess attachments safely: hashes, content checks, HTML smuggling, sandboxes
> - Respond to a campaign: find all recipients, purge, block and check for clicks

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Blue Team Level 1** | Phishing analysis domain |
> | **CompTIA CySA+ (CS0-003)** | 1.x Email-based indicators, 2.x analysis |
> | **Microsoft SC-200** | Defender for Office 365: investigate and remediate emails |

---

## 1. Who Really Sent It

> [!model] Mental model: an envelope and the letter inside
> The postman reads the envelope (the SMTP envelope: Return-Path and the connecting server). You read the letter's letterhead (the From header). Anyone can print any letterhead; the envelope and the postmark are harder to fake.

An email carries several sender identities:

| Field | Who sets it | Shown to the user | Used by |
| :--- | :--- | :--- | :--- |
| `From:` | the sender, freely | yes | DMARC |
| `Return-Path:` (envelope sender, `MAIL FROM`) | the sending server; bounces go here | no | SPF |
| `Reply-To:` | the sender, freely | when replying | nobody |
| Top `Received:` header's IP | **your own mail server**, about the server that connected to it | no | SPF, reputation |
| `d=` in `DKIM-Signature:` | the signing domain | no | DKIM, DMARC |

`Received:` headers are added top-down by each server: the top one is written by your server and is trustworthy; anything below it was written by servers you do not control. Get the raw message (`.eml`, "Show original" or "View message source"), never a forward, which replaces the headers.

`lab/soc/mailcheck.py` reads them for you. The phishing sample:

```text
== Who sent it
From:          Northwind IT Service Desk <it-support@n0rthwind.example>
Return-Path:   <bounce-7731@mailer.example>   (envelope sender, used by SPF)
Reply-To:      helpdesk.northwind@freemail.example
Connecting IP: 203.0.113.23   (top Received header, added by our mail server)
```

Three domains for one message: a lookalike (`n0rthwind` with a zero) in From, a bulk-mail service in the envelope, and a free-mail address for replies.

**Practice:**
- [ ] Generate the samples (`python3 mail/mkmail.py`) and open `mail/phish.eml` in a text editor: find each field above by hand
- [ ] Open the raw source of a real newsletter in your own inbox and identify the envelope sender and the signing domain

---

## 2. SPF, DKIM and DMARC

> [!model] Mental model: a guest list, a wax seal, and a rule for the doorman
> SPF is the guest list: which servers may send for a domain. DKIM is a wax seal: the domain signed the message and nobody changed it. DMARC tells the doorman which name must be on the list or the seal, the name on the letterhead, and what to do with letters that fail.

- **SPF** (TXT record on the envelope domain): `v=spf1 ip4:192.0.2.25 include:_spf.mailer.example -all`. The receiving server checks whether the connecting IP is allowed. `-all` means fail everything else; `~all` soft fail.
- **DKIM**: the sending server signs chosen headers and the body; the public key is a TXT record at `selector._domainkey.domain`. A pass proves the signing domain sent it and it was not modified.
- **DMARC** (TXT record at `_dmarc.domain`): `v=DMARC1; p=reject; rua=...`. Passes if SPF **or** DKIM passes **and is aligned** with the From domain (the same organisational domain). The policy `none`, `quarantine` or `reject` says what receivers should do with failures; `rua` collects reports.

The three samples, checked against the lab's DNS zone (`context/dns.json`):

```text
legit   SPF pass   DKIM pass d=northwind.example   DMARC pass  p=reject (both aligned)
phish   SPF pass   DKIM pass d=mailer.example      DMARC none  n0rthwind.example publishes no DMARC record
spoof   SPF fail   DKIM none                       DMARC fail  p=reject (nothing aligned)
```

The phish **passes SPF and DKIM**, for `mailer.example`, the bulk service the attacker used. Neither says anything about `n0rthwind.example`, the domain the user sees. "SPF pass, DKIM pass" in a header is not a sign of a genuine email; the question is always *for which domain*. The spoof, which forges the real `northwind.example`, is what DMARC is built to stop: with `p=reject` it would never reach the inbox. That is why attackers use lookalike domains.

Real mail servers record their verdicts in an `Authentication-Results:` header; read it first. For the lab domains, which do not exist, `mailcheck.py` checks against the zone file. For real domains, look records up yourself:

```bash
dig +short txt example.com                    # SPF
dig +short txt _dmarc.example.com             # DMARC
dig +short txt selector1._domainkey.example.com
```

Since 2024, Google and Yahoo require SPF, DKIM and DMARC from bulk senders, so most large companies now publish DMARC; `p=reject` is still far from universal.

Try it on headers. The samples follow the lab's pattern: a genuine message, a lookalike domain sent through a bulk mailer, and a forged internal sender whose domain has `p=none`. You can also paste the headers of a message from your own mailbox ("Show original" in Gmail, "View message source" in Outlook); nothing leaves the page.

```explore mailhdr
```

**Practice:**
- [ ] Run `mailcheck.py` on all three samples and explain each DMARC result in one sentence
- [ ] Change one word of the subject in `legit.eml`, run it again, and explain why DKIM fails but DMARC still passes

---

## 3. Lookalikes and Lying Links

> [!model] Mental model: a shop sign and the address on the door
> A link's text is the shop sign; the `href` is the address you actually go to. Attackers paint a famous name on the sign of a shop in a back alley.

What to check in the body:

- **Lookalike domains**: digit-for-letter (`n0rthwind`), extra words (`northwind-support`), other top-level domains, and Unicode homoglyphs (Cyrillic `а` for Latin `a`, shown as `xn--` in punycode).
- **Link text against target**: the phish's link shows `https://portal.northwind.example/keep` and goes to `http://198.51.100.23/n/keep.php?u=alice@northwind.example`, a raw IP over plain HTTP, with the victim's address pre-filled so the fake login page looks personal.
- **Pressure and authority**: "password expires in 2 hours", "IT Service Desk", unusual payment requests. AI now writes these without spelling mistakes ([[AI-Powered Phishing & Account Takeover]]), so judge by the technical signs, not the grammar.
- **QR codes** ("quishing") that move the click to a phone outside the company's protection, and links through legitimate services (shared documents, URL shorteners, cloud storage) that pass reputation checks.

```text
== Links
'https://portal.northwind.example/keep' -> hxxp://198.51.100.23/n/keep.php?u=alice@northwind.example  <-- text shows a different host  <-- raw IP address
```

Never click to check. Expand and examine links in a sandbox or a URL analysis service (URLscan.io, your mail gateway's detonation), keeping in mind that public scans are visible.

**Practice:**
- [ ] Write three lookalikes of a domain you know and check whether any is registered (`whois`)
- [ ] Convert `nоrthwind.example` with a Cyrillic `о` to punycode (`python3 -c "print('nоrthwind.example'.encode('idna'))"`) and explain why browsers show `xn--`

---

## 4. Attachments

> [!model] Mental model: a parcel you X-ray, never open at your desk
> You can weigh it, read its label and X-ray it (hash, file type, content checks). Opening it is for the bomb squad's room (a sandbox), never your own computer.

The phish carries `Invoice_4471.html`:

```text
== Attachments
Invoice_4471.html  text/html  439 bytes  sha256 a2f935f0c009a9de6a2fcd73599bacec30c40b274cfca1a0a9e8efc4e2c79fe0
  contains: script, atob() decoding, Blob download (HTML smuggling), disk image name
```

**HTML smuggling**: the attachment is a web page whose JavaScript decodes Base64 and builds a file in the browser, here named `Invoice_4471.iso`. The mail gateway saw only an HTML file; the dangerous file never crossed it. Disk images (`.iso`, `.img`, `.vhd`) were popular because files inside them used to lose the "downloaded from the internet" mark (Mark of the Web) that triggers Office and SmartScreen protections; Microsoft has since closed much of that gap, and attackers moved on to other containers. (The lab sample's "payload" is harmless text.)

Common malicious attachments today: HTML and SVG files (smuggling, fake login pages), password-protected ZIP and 7z archives (the password in the email body so scanners cannot look inside), shortcut files (`.lnk`), OneNote and PDF files with embedded links, and, much less than before, Office macros, which Microsoft blocks by default in files from the internet since 2022.

Safe handling:

1. Hash it and search the hash (VirusTotal, your EDR) before anything else.
2. Inspect statically with tools that do not run it: `file`, `strings`, `olevba` and `oleid` (oletools) for Office files, `pdfid` and `pdf-parser` for PDFs.
3. Detonate only in a sandbox: your company's (Defender for Office 365, Proofpoint TAP), a local one (CAPE), or an approved service, never your own workstation.

**Practice:**
- [ ] Extract the attachment (`python3 -c "import email,sys;m=email.message_from_file(open('mail/phish.eml'));[open(p.get_filename(),'wb').write(p.get_payload(decode=True)) for p in m.walk() if p.get_filename()]"`), run `file` and `sha256sum` on it, and read the script without opening it in a browser
- [ ] Install oletools (`pip install oletools`) and run `oleid` on any Office document you have; read what each line checks

---

## 5. Responding to a Campaign

> [!model] Mental model: one rotten apple means checking the whole crate
> One user reported it. Twenty others received it, and one of them may have entered a password ten minutes ago.

Once an email is confirmed malicious:

1. **Scope**: search the mail logs for everyone who received it (same sender, subject, sending IP, URL or attachment hash). Microsoft 365: Threat Explorer or `Get-MessageTrace`; Google Workspace: the email log search; Postfix: the mail log ([[MTA Basics]]).
2. **Purge** the message from every mailbox (Defender's "soft delete", Google's investigation tool).
3. **Block** the sender domain, URL and IP at the mail gateway, proxy and DNS filter; submit the domain for takedown if it imitates yours.
4. **Find clicks**: proxy and DNS logs for the URL or domain; sign-in logs for the targeted accounts from new IPs or countries soon after.
5. **Contain accounts** that entered credentials: reset the password, **revoke sessions and tokens** (a reset alone does not end an attacker's existing session), check MFA methods and mailbox rules (attackers add forwarding rules), and review OAuth app consents.
6. **Tell the reporter** what happened and thank them: reporting is the behaviour you want more of.

Phishing-resistant MFA (FIDO2 keys, passkeys) stops credential phishing even when the user is fooled; adversary-in-the-middle kits (Evilginx and its successors) defeat SMS and app codes by proxying the real login page. See [[Zero Trust & Phishing-Resistant MFA]].

**Practice:**
- [ ] Write the response checklist for the phish sample as a runbook with one owner per step
- [ ] Describe what you would search in proxy logs to find who clicked the link

---

## 6. What You Will Stumble Upon at Work

- **A "Report phishing" button** feeding a mailbox or queue; most reports are spam or legitimate marketing. Close them kindly and fast.
- **Business email compromise (BEC)**: no link, no attachment, just a request to change bank details, often from a real compromised supplier account. Headers pass everything; verify by phone with a known number.
- **Internal phishing simulations** (KnowBe4, Microsoft Attack Simulator): learn their sender IPs so you do not triage your own training campaign.
- **Mail gateway quarantine releases**: users ask to release a blocked email; check it as if it were reported.
- **DMARC reports**: XML files showing who sends as your domain; tools like parsedmarc turn them into dashboards and reveal both shadow IT and spoofing.

---

## Read the Output

Real output from `mailcheck.py` on the lab samples. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Authentication results for the phishing sample:
> ```text
> SPF   pass      envelope domain mailer.example: sender SPF authorized
> DKIM  pass      signed by d=mailer.example
> DMARC none      n0rthwind.example publishes no DMARC record
> Alignment: From domain n0rthwind.example | SPF domain mailer.example | DKIM domains mailer.example
> ```
> > [!note]- What it means
> > SPF and DKIM pass, but only for `mailer.example`, the bulk-mail service that carried the message. The user sees `n0rthwind.example`, which nothing authenticates and which has no DMARC record. Passes for an unrelated domain prove nothing about the From address. The lookalike domain is how attackers avoid the real company's DMARC policy.

> [!output] Authentication results for the spoofed sample:
> ```text
> SPF   fail      envelope domain northwind.example: SPF fail - not authorized
> DKIM  none      no signature
> DMARC fail      policy p=reject; SPF aligned: False, DKIM aligned: False
> ```
> > [!note]- What it means
> > Someone sent mail claiming to be the real `northwind.example` from a server not in its SPF record, without a signature. DMARC fails and the domain's policy is `reject`, so a receiving server that honours DMARC refuses the message. This is the attack DMARC exists to stop, and why a company should move its policy from `none` to `reject`.

> [!output] The legitimate email after one word of the subject was changed:
> ```text
> SPF   pass      envelope domain northwind.example: sender SPF authorized
> DKIM  fail      signed by d=northwind.example
> DMARC pass      policy p=reject; SPF aligned: True, DKIM aligned: False
> ```
> > [!note]- What it means
> > The subject is one of the signed headers, so the DKIM signature no longer matches: the message was modified after signing. DMARC still passes because SPF passed and is aligned with the From domain; one aligned pass is enough. When mail is forwarded, the opposite happens: SPF breaks, and DKIM has to carry DMARC.

> [!output] Links and attachments in the phishing sample:
> ```text
> 'https://portal.northwind.example/keep' -> hxxp://198.51.100.23/n/keep.php?u=alice@northwind.example  <-- text shows a different host  <-- raw IP address
> Invoice_4471.html  text/html  439 bytes  sha256 a2f935f0c009a9de6a2fcd73599bacec30c40b274cfca1a0a9e8efc4e2c79fe0
>   contains: script, atob() decoding, Blob download (HTML smuggling), disk image name
> ```
> > [!note]- What it means
> > The link shows the company's portal but leads to a raw IP over HTTP with the victim's address already filled in: a credential-harvesting page. The HTML attachment decodes Base64 in the browser and offers it as a disk image download, HTML smuggling to get a file past the mail gateway. Search the hash, block the IP, and find everyone who received or clicked.

---

## Self-Check Questions

> [!question]- 1. Which sender field does SPF check, and which does DMARC protect?
> SPF checks the envelope sender (Return-Path) against the connecting IP; DMARC protects the From domain the user sees.

> [!question]- 2. Which Received header can you trust?
> The top one, added by your own mail server; lower ones were written by servers you do not control.

> [!question]- 3. What does DKIM prove?
> That the signing domain signed the message and the signed headers and body were not changed since.

> [!question]- 4. When does DMARC pass?
> When SPF or DKIM passes and the passing domain is aligned with the From domain.

> [!question]- 5. Why can a phishing email pass SPF and DKIM?
> The attacker sends through a service or domain they control, so the checks pass for that domain, not for the one shown to the user.

> [!question]- 6. Why do attackers use lookalike domains instead of spoofing the real one?
> The real domain's DMARC policy makes spoofed mail fail; a lookalike has no such policy.

> [!question]- 7. What is HTML smuggling?
> An HTML attachment whose script assembles a file in the browser, so the dangerous file never passes the mail gateway.

> [!question]- 8. Why search an attachment's hash before uploading the file?
> Uploading shares the file with others and may leak company data or alert the attacker; the hash may already have a verdict.

> [!question]- 9. A user entered their password on a phishing page. What must happen besides a password reset?
> Revoke sessions and tokens, check MFA methods, mailbox forwarding rules and OAuth consents, and review recent sign-ins.

> [!question]- 10. Why does mail forwarding break SPF but not DKIM?
> The forwarding server's IP is not in the original domain's SPF record, while the DKIM signature travels with the unchanged message.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| First look | `python3 mailcheck.py message.eml` |
| Look up records | `dig +short txt _dmarc.domain`, `dig +short txt sel._domainkey.domain` |
| SPF qualifiers | `-all` fail, `~all` soft fail, `?all` neutral, `+all` never |
| DMARC policies | `p=none` monitor, `quarantine` spam folder, `reject` refuse |
| Alignment | same organisational domain (relaxed) or exact domain (strict) |
| Hash | `sha256sum file` |
| Office files | `olevba`, `oleid` (oletools); PDFs: `pdfid`, `pdf-parser` |
| Response | scope, purge, block, find clicks, contain accounts, thank the reporter |

---

## Connections

- **Parent:** [[S06 - SOC Operations]]
- **Previous:** [[Enrichment & Threat Intelligence]] | **Next:** [[SOAR, Cases & Shift Work]]
- **Related:** [[MTA Basics]], [[AI-Powered Phishing & Account Takeover]], [[Zero Trust & Phishing-Resistant MFA]], [[DNS & Name Resolution]]
