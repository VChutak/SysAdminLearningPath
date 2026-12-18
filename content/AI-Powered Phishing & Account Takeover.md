---
title: "AI-Powered Phishing & Account Takeover"
parent: "[[S11 - AI-Enabled Attacks]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "AI phishing"
  - "Adversary-in-the-middle phishing"
  - "AiTM"
  - "Email authentication SPF DKIM DMARC"
tags: [security, phishing, email, mfa, ai]
category: Security Roadmap
verified: 2026-12-18
---

# AI-Powered Phishing & Account Takeover

**Parent:** [[S11 - AI-Enabled Attacks]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Language models removed the cheapest way to spot phishing: bad spelling and clumsy wording. Attackers now write fluent, personalised emails in any language, at scale, and pair them with kits that steal a session even when the victim uses MFA. Defence moves from "spot the typo" to checks a model cannot fake: where the mail really came from, where the link really goes, and MFA that cannot be relayed.

> [!abstract] What you will be able to do after this note
> - Explain what AI changes in phishing, and what it does not change
> - Read SPF, DKIM and DMARC results and the From, Reply-To and Return-Path headers of a suspicious message
> - Find the real registered domain behind a link
> - Explain adversary-in-the-middle (AiTM) phishing and why it defeats codes and push MFA
> - Name the controls that still work: DMARC enforcement, phishing-resistant MFA, conditional access, reporting culture
> - Triage a reported phishing email as an L1 analyst

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.2 Threat vectors (phishing, smishing, vishing, business email compromise); 4.5 Email security (SPF, DKIM, DMARC) |
> | **Blue Team Level 1** | Phishing analysis domain |

---

## 1. What AI Changes, and What It Does Not

> [!model] Mental model: the words got better, the plumbing did not
> A model can make the text perfect and personal. It cannot make a message come from a server the real domain authorises, sign it with that domain's DKIM key, or make a link point at the real domain. Train yourself, and your users, to check the plumbing, not the prose.

| Before | With AI |
| :--- | :--- |
| Spelling mistakes, odd grammar, generic "Dear customer" | Fluent text in the victim's language, using their name, role, colleagues and current projects scraped from LinkedIn and company sites |
| One template sent to thousands | Thousands of unique variants, so no two messages share wording that a filter could match |
| Translation was a barrier in Polish, Czech, Romanian | Good local-language phishing is now cheap |
| Conversations were hard to keep up | A model can answer the victim's replies convincingly, for hours |

What did not change: the attacker still needs the victim to **click a link, open a file, enter credentials, approve a prompt or move money**. Every control in this note sits on one of those steps.

---

## 2. Reading the Headers

The receiving server records what it checked in the `Authentication-Results` header. Three checks matter:

| Check | Question it answers | Passes when |
| :--- | :--- | :--- |
| **SPF** | Was the sending server allowed to send for the envelope sender (Return-Path) domain? | The sending IP is in that domain's SPF DNS record |
| **DKIM** | Was the message signed by a domain, and unchanged since? | The signature verifies with the key in that domain's DNS |
| **DMARC** | Does the domain in the visible **From** line line up with a passing SPF or DKIM domain, and what does the owner want done if not? | SPF or DKIM passes **and** its domain aligns with the From domain |

DMARC is the one that protects the visible From address. A domain owner publishes `p=none` (monitor only), `p=quarantine` (spam folder) or `p=reject` (refuse). Since 2024 Google and Yahoo require bulk senders to publish DMARC, which pushed many organisations to enforce it.

Three addresses to compare:

- **From**: what the user sees. Easy to fake unless DMARC is enforced.
- **Reply-To**: where answers go. A different domain here is a classic business email compromise sign.
- **Return-Path**: the envelope sender, where bounces go, the domain SPF checks.

A small script to pull these out of a saved message (`.eml`):

```python
# headers.py: print the parts of a message that matter for triage
import email, sys, re
from email import policy
m = email.message_from_file(open(sys.argv[1]), policy=policy.default)
ar = " ".join(str(m.get("Authentication-Results", "")).split())
print("From:       ", m["From"])
print("Reply-To:   ", m.get("Reply-To", "-"))
print("Return-Path:", m.get("Return-Path", "-"))
for k in ("spf", "dkim", "dmarc"):
    r = re.search(rf"{k}=(\w+)", ar)
    print(f"{k.upper():5} {r.group(1) if r else 'missing'}")
body = m.get_body(preferencelist=("plain", "html")).get_content()
for u in re.findall(r"https?://[^\s\"'>]+", body):
    host = u.split("/")[2]
    print("link host:", host, "-> registered domain:", ".".join(host.split(".")[-2:]))
```

```bash
python3 -I headers.py suspicious.eml
```

> [!warning] "Last two labels" is a shortcut
> Taking the last two parts of a host name gives the registered domain for `.com` or `.org`, but not for `.co.uk` or `.com.pl`. Real tools use the Public Suffix List. The lesson stands: read a host name **from the right**. `example-bank.com.account-verify.example.org` belongs to `example.org`.

**Practice:**

- [ ] Save a real spam message from your own mailbox as `.eml` (most mail clients have "Download" or "Show original"), run `headers.py` on it, and write down what each of SPF, DKIM and DMARC says
- [ ] Look up the DMARC policy of three organisations you use with `dig +short TXT _dmarc.DOMAIN` and note which ones enforce `p=reject`

---

## 3. Adversary-in-the-Middle: Phishing That Beats MFA

A modern phishing kit does not just collect a password. It runs a **reverse proxy** between the victim and the real sign-in page:

```flow
title: Adversary-in-the-middle phishing
victim | clicks the link
-> sees the real page, proxied
phishing proxy | relays everything
-> forwards to
real sign-in page | password + MFA succeed
-> session cookie
attacker | copies the cookie, signs in as the victim
```

The victim types the password and the MFA code (or approves the push) on what looks like, and partly is, the real page. The proxy passes it on and keeps the **session cookie** the real site returns. With that cookie the attacker is signed in, no password or MFA needed. Kits that do this are sold as a service.

What stops it:

- **Phishing-resistant MFA**: FIDO2 security keys and passkeys. The browser binds the login to the real site's domain, so a proxy on another domain gets nothing usable. One-time codes, SMS and push approvals can all be relayed.
- **Conditional access**: require a managed, compliant device, so a stolen session from an unknown machine is refused.
- **Token protection and short sessions**: bind tokens to the device where supported, and keep sessions short for admins.
- **Detection**: sign-ins from a new country or hosting provider minutes after a normal sign-in, new inbox rules that forward or delete mail, and new MFA methods added right after a sign-in.

Push fatigue is the cheap variant: send approval prompts until the user taps "Approve". Number matching reduces it, phishing-resistant MFA removes it.

**Practice:**

- [ ] Register a passkey or a hardware security key on one of your own accounts that supports it, and note how sign-in differs from a code
- [ ] Write the three sign-in log signs of a stolen session that you would alert on, in your own words

---

## 4. Triage of a Reported Phishing Email (L1)

1. **Do not click.** Work from the saved `.eml` or the mail gateway's view.
2. **Headers**: SPF, DKIM, DMARC; From vs Reply-To vs Return-Path; the first `Received` line from outside.
3. **Links**: read the host from the right; check the domain's age and reputation (your threat-intel tools, VirusTotal); open only in a sandbox if needed.
4. **Attachments**: hash them (`sha256sum`) and look the hash up; detonate only in a sandbox.
5. **Scope**: search the mail gateway for the same sender, subject pattern or link domain. AI-varied text means searching by **infrastructure** (sending IP, link domain, Return-Path) finds more than searching by wording.
6. **Impact**: did anyone click or enter credentials? Check the proxy or DNS logs for the link domain and the identity provider's sign-in logs.
7. **Act**: remove the messages from mailboxes, block the domain and sender, reset sessions and passwords for anyone who entered credentials, and **revoke their sessions**, not just the password.
8. **Thank the reporter.** People report more when reporting is rewarded, and fast reports are your best sensor.

---

## 5. What You Will Stumble Upon at Work

- **"The email passed SPF, so it's safe."** SPF can pass for the attacker's own domain. What matters is whether the From domain aligns (DMARC), and whether the domain is the one you expect.
- **Lookalike domains**: `examp1e-bank.com`, `example-bank-support.com`, or the real name in a subdomain of something else. Domain-monitoring services and your own registrations of obvious lookalikes help.
- **Compromised real accounts**: a supplier's real mailbox, hacked, sends an invoice "update". Every check passes. Only process controls catch it: confirming bank detail changes by phone using a number you already have.
- **QR-code phishing**: the link is in an image, so mail filters see no URL and users scan it on an unmanaged phone.
- **Phishing simulations** in your company: useful when they teach and reward reporting, harmful when they shame people.

---

## Read the Output

Real output from the script above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Is this from the bank? Name three signs.
> ```text
> From:        Example Bank Security <security@example-bank.com>
> Reply-To:    account-review@examp1e-bank-support.com
> Return-Path: <bounce@mailer-7731.example.net>
> SPF   fail
> DKIM  none
> DMARC fail
> link host: example-bank.com.account-verify.example.org -> registered domain: example.org
> ```
> No. DMARC fails, so the From address is not backed by the bank's domain; there is no DKIM signature; replies go to a lookalike domain (`examp1e` with the digit 1); and the link belongs to `example.org`, with the bank's name only as a subdomain. The text itself may be perfect: that is why you check these instead.

> [!output] Every check passes. Is it safe to pay the new bank account?
> ```text
> From:        Accounts <accounts@supplier.example>
> Reply-To:    -
> Return-Path: <accounts@supplier.example>
> SPF   pass
> DKIM  pass
> DMARC pass
> ```
> Not on this evidence. It proves the message came from the supplier's real mail system, which may be compromised. A change of payment details is confirmed by calling the supplier on a number you already had, never one in the email.

---

## Self-Check Questions

> [!question]- 1. What does AI change about phishing, and what does it leave the same?
> It makes the text fluent, personal, in any language and different in every copy. The attacker still needs a click, an attachment, credentials, an approval or a payment, and still sends from infrastructure that SPF, DKIM, DMARC and link checks can expose.

> [!question]- 2. What do SPF, DKIM and DMARC each check?
> SPF: the sending server is allowed for the envelope-sender domain. DKIM: the message is signed by a domain and unchanged. DMARC: the visible From domain aligns with a passing SPF or DKIM domain, plus the owner's policy for failures.

> [!question]- 3. Why is DMARC the check that protects the From address users see?
> SPF and DKIM can pass for any domain the attacker controls. Only DMARC requires that domain to match the From domain.

> [!question]- 4. What is the difference between From, Reply-To and Return-Path?
> From is what the user sees, Reply-To is where answers go, Return-Path is the envelope sender used for bounces and SPF. A Reply-To on a different domain is a classic fraud sign.

> [!question]- 5. Which domain does `example-bank.com.account-verify.example.org` belong to?
> `example.org`. Read host names from the right; everything before the registered domain is a subdomain the attacker chose.

> [!question]- 6. How does adversary-in-the-middle phishing get past MFA?
> A reverse proxy relays the real sign-in page, so the victim completes the password and MFA for real, and the proxy keeps the session cookie the site returns. The attacker reuses that cookie.

> [!question]- 7. Why do FIDO2 keys and passkeys stop it when codes and push do not?
> The browser ties the signature to the real site's domain. On the proxy's domain the key either refuses or produces something the real site rejects. Codes and push approvals have no such binding and can be relayed.

> [!question]- 8. After a user entered credentials on a phishing page, why is a password reset not enough?
> The attacker may already hold a valid session token. Revoke all sessions and refresh tokens, check for new MFA methods and inbox rules, then reset the password.

> [!question]- 9. Why search for a phishing campaign by sending infrastructure rather than wording?
> AI makes every copy's text different, but the sending IPs, Return-Path domains and link domains are shared.

> [!question]- 10. Every check passes on an invoice email asking to change bank details. What do you do?
> Confirm the change by phone on a number you already had. A real but compromised mailbox passes every technical check.

---

## Quick Cheat Sheet

| Goal | How |
| :--- | :--- |
| Authentication results | `Authentication-Results` header: `spf=`, `dkim=`, `dmarc=` |
| A domain's DMARC policy | `dig +short TXT _dmarc.DOMAIN` (look for `p=reject`) |
| A domain's SPF record | `dig +short TXT DOMAIN \| grep spf1` |
| Compare addresses | From vs Reply-To vs Return-Path |
| Real link owner | read the host from the right; Public Suffix List |
| Attachment lookup | `sha256sum FILE`, then your threat-intel tool |
| Stolen-session signs | new country or hosting IP right after a normal sign-in; new inbox rules; new MFA method |
| Stops AiTM | FIDO2 keys or passkeys, compliant-device conditional access, session revocation |
| Payment change request | call back on a known number |

---

## Connections

- **Parent:** [[S11 - AI-Enabled Attacks]]
- **Related:** [[MTA Basics]], [[DNS & Name Resolution]], [[Authentication Logs]], [[TLS Certificates]]
