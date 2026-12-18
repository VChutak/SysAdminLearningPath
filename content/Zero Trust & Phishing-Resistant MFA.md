---
title: "Zero Trust & Phishing-Resistant MFA"
parent: "[[S01 - Security Foundations]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "Zero trust"
  - "Passkeys"
  - "FIDO2"
  - "WebAuthn"
  - "MFA fatigue"
  - "Conditional access"
tags: [security, identity, mfa, zero-trust, fundamentals]
category: Security Roadmap
verified: 2026-12-18
---

# Zero Trust & Phishing-Resistant MFA

**Parent:** [[S01 - Security Foundations]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> The old model was a castle: a firewall around the office, and everything inside trusted. Cloud services, remote work and stolen passwords broke it; most breaches now start with someone signing in with valid credentials. Zero trust moves the checks to every request: who is this, on what device, asking for what, and does it make sense right now. Its foundation is strong identity, and that means MFA that phishing cannot get past.

> [!abstract] What you will be able to do after this note
> - State the zero trust principles and what they change compared with a trusted internal network
> - Rank MFA methods from weakest to strongest and explain why
> - Show, with a small script, why a phishing proxy can relay a one-time code but not a passkey
> - Describe MFA fatigue, SIM swapping and session theft, and the control for each
> - Explain conditional access, device posture and ZTNA in plain words
> - Use a FIDO2 security key for SSH

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 1.2 Zero trust (control and data planes); 4.6 Identity and access management, MFA, passwordless |
> | **ISC2 Certified in Cybersecurity (CC)** | Domain 3: Access control concepts |

---

## 1. Zero Trust in Three Principles

> [!model] Mental model: no request is trusted because of where it comes from
> Being "on the office network" or "on the VPN" proves nothing: attackers get there too. Every request is judged on identity, device and context, gets only the access it needs, and is logged as if the network were already compromised.

The three principles (as Microsoft and NIST SP 800-207 phrase them):

1. **Verify explicitly**: decide every access from all available signals: user identity, MFA, device health, location, time, the resource asked for.
2. **Least privilege**: just enough access, just in time. Admin rights are requested for a task and expire, not held permanently.
3. **Assume breach**: segment networks so one compromised machine does not reach everything, encrypt internal traffic, and log and watch everything.

What changes in practice:

| Old model | Zero trust |
| :--- | :--- |
| VPN puts you "inside", then everything is reachable | **ZTNA** (zero trust network access): a proxy gives access to one application at a time after checking user and device |
| Flat internal network | **Segmentation**: servers, users, admin systems and IoT in separate zones with rules between them |
| Passwords, sometimes SMS codes | **Phishing-resistant MFA** and passwordless sign-in |
| Permanent admin accounts | **Just-in-time** elevation with approval and expiry |
| Any device can sign in | **Device posture**: managed, encrypted, patched, with EDR running |
| A rule set once | **Conditional access**: policies evaluated at every sign-in, such as "admins must use a security key from a compliant device" |

Zero trust is a direction, not a product. A small company gets most of the value from three things: phishing-resistant MFA for everyone (admins first), no permanently exposed admin interfaces, and a segmented network.

---

## 2. MFA Methods, Weakest to Strongest

Factors are something you **know** (password, PIN), **have** (phone, security key) and **are** (fingerprint, face). MFA combines at least two kinds. But methods differ hugely in what attacks they stop:

| Method | Stops password reuse | Stops phishing | Main weakness |
| :--- | :---: | :---: | :--- |
| SMS or voice code | ✓ | ✗ | SIM swapping, interception, relay by phishing proxies |
| Email code | ✓ | ✗ | The mailbox is often the account being attacked |
| Authenticator app code (TOTP) | ✓ | ✗ | Relayed by phishing proxies in real time |
| Push approval | ✓ | ✗ | MFA fatigue: approval spam until the user taps yes |
| Push with number matching | ✓ | partly | Still relayable by a proxy that shows the number |
| **FIDO2 security key or passkey** | ✓ | ✓ | Account recovery and enrolment must be just as strong |
| **Smart card or certificate** (PIV) | ✓ | ✓ | Complex to run; common in government |

Only the last two are **phishing-resistant**: the cryptography is bound to the real site, so there is nothing a fake site can collect and replay. CISA and the EU's ENISA both recommend them, especially for admins and remote access.

**Passkeys** are FIDO2 credentials. **Device-bound** passkeys live on one security key or device and never leave it (the strongest choice for admins). **Synced** passkeys are copied between your devices by your password manager or platform account, which is convenient and still phishing-resistant, but only as safe as that sync account.

---

## 3. Lab: Relaying a Code vs a Passkey

This script runs everything locally. It models the bank and a phishing proxy as names, implements a real TOTP code (RFC 6238), and a simplified passkey check where an HMAC key stands in for the authenticator's private key.

```python
"""mfa.py: why a phishing proxy can relay a one-time code but not a passkey.
Everything runs locally; the "sites" are just names."""
import hmac, hashlib, struct, time, os

REAL = "https://bank.example"
PHISH = "https://bank-example.login-check.example"

# --- one-time code (TOTP, RFC 6238) ----------------------------------------
secret = os.urandom(20)                      # shared by the bank and your phone app

def totp(key, t=None):
    counter = int((t or time.time()) // 30)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    off = mac[-1] & 0x0F
    return f"{(struct.unpack('>I', mac[off:off+4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"

code = totp(secret)                          # you read it from your app...
print(f"you type code {code} into {PHISH}")  # ...and type it into the fake page
relayed = code                               # the proxy forwards it at once
print("bank checks the relayed code:", "ACCEPTED" if hmac.compare_digest(relayed, totp(secret)) else "rejected")
print("  the code says nothing about which site you typed it into\n")

# --- passkey / FIDO2 (simplified) ------------------------------------------
# A real authenticator signs with a private key; an HMAC key stands in for it here.
device_key = os.urandom(32)

def authenticator_sign(challenge, origin):
    # The BROWSER supplies the origin of the page you are on; the page cannot fake it.
    return origin, hmac.new(device_key, challenge + origin.encode(), hashlib.sha256).digest()

def bank_verify(challenge, origin, sig):
    if origin != REAL:
        return f"REJECTED: signed for {origin}, expected {REAL}"
    ok = hmac.compare_digest(sig, hmac.new(device_key, challenge + REAL.encode(), hashlib.sha256).digest())
    return "ACCEPTED" if ok else "rejected: bad signature"

challenge = os.urandom(16)                   # bank sends a fresh challenge
origin, sig = authenticator_sign(challenge, PHISH)  # you are on the phishing page
print(f"passkey login started on {PHISH}, proxy relays the result")
print("bank checks the relayed signature:", bank_verify(challenge, origin, sig))
origin, sig = authenticator_sign(challenge, REAL)
print(f"passkey login on {REAL}:", bank_verify(challenge, origin, sig))
```

```bash
python3 mfa.py
```

The key line is the origin: in real WebAuthn, the **browser** writes the address of the page you are actually on into the data the key signs. A phishing page cannot change that, so whatever it relays is signed for the wrong site and the real site rejects it. A six-digit code carries no such information.

**Practice:**

- [ ] Run the script; then change `PHISH` to a lookalike with a single letter different and run it again. The code is still accepted; the passkey is still refused
- [ ] Turn on a passkey or security key for your main email account, and check what the account's recovery options are (a weak recovery path undoes strong MFA)

---

## 4. Attacks on MFA and Their Fixes

| Attack | How it works | Fix |
| :--- | :--- | :--- |
| **Real-time phishing (AiTM)** | A proxy relays your password and code and keeps the session cookie | Phishing-resistant MFA; device compliance in conditional access |
| **MFA fatigue / push bombing** | Dozens of approval prompts at night until one gets accepted | Number matching, limits on prompts, alert on repeated denials, move to FIDO2 |
| **SIM swapping** | The attacker convinces your mobile operator to move your number | No SMS for important accounts; a port-out PIN at the operator |
| **Helpdesk reset** | A caller talks the helpdesk into resetting MFA | Strong identity checks for resets (see S11 deepfakes note) |
| **Session token theft** | Malware on the device steals browser cookies after login | EDR, short sessions, token binding where supported, revoke sessions on incident |
| **Legacy protocols** | Old mail protocols (IMAP, POP, SMTP AUTH) accept a password with no MFA | Disable basic authentication |

Remember: MFA protects the **sign-in**. Once a session exists, the token is the prize. When an account is compromised, **revoke all sessions**, not only the password.

---

## 5. FIDO2 Keys for SSH

OpenSSH 8.2 and later supports FIDO2 security keys directly. The private key needs the physical key and a touch for each use, so stealing the key file is not enough:

```bash
# needs a FIDO2 security key plugged in
ssh-keygen -t ed25519-sk -O resident -O verify-required -C "alice laptop key"
ssh-copy-id -i ~/.ssh/id_ed25519_sk.pub alice@server
```

`-O verify-required` also asks for the key's PIN, giving two factors (have and know). On the server, `PubkeyAuthentication yes` and `PasswordAuthentication no` in `sshd_config` finish the job. For many servers, SSH certificates from a central CA (short-lived, issued after an SSO login with MFA) are the zero trust version of this.

---

## 6. What You Will Stumble Upon at Work

- **"We have MFA"** usually means SMS or push. Ask which method, and whether admins and remote access use phishing-resistant MFA.
- **Exceptions that become the attack path**: a service account, a legacy protocol or a "temporary" excluded group in conditional access. Review exclusions regularly.
- **Break-glass accounts**: two emergency admin accounts excluded from normal policies, with long random passwords or FIDO2 keys in a safe, and an alert whenever they sign in.
- **Recovery as the weak spot**: a passkey account that can be reset by SMS is only as strong as SMS.
- **"Zero trust" in sales pitches**: ask which principle a product implements and how it would have stopped a recent incident.

---

## Read the Output

Real output from the lab above (the six-digit code is different on every run). Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Why was the code accepted?
> ```text
> you type code 924000 into https://bank-example.login-check.example
> bank checks the relayed code: ACCEPTED
>   the code says nothing about which site you typed it into
> ```
> A one-time code is valid for about 30 seconds wherever it is typed. The phishing proxy forwards it to the real bank at once, so the bank sees a correct code and signs the attacker in. TOTP stops password reuse, not phishing.

> [!output] Same victim, passkey instead of a code. Why the difference?
> ```text
> bank checks the relayed signature: REJECTED: signed for https://bank-example.login-check.example, expected https://bank.example
> passkey login on https://bank.example: ACCEPTED
> ```
> The browser put the phishing page's real address into what the key signed. The bank expects its own origin and refuses. The same key works on the real site. This origin binding is what "phishing-resistant" means.

---

## Self-Check Questions

> [!question]- 1. What are the three principles of zero trust?
> Verify explicitly, use least privilege (just enough, just in time), and assume breach.

> [!question]- 2. Why is "inside the VPN" not a reason to trust a request?
> Attackers get onto internal networks and VPNs with stolen credentials or one compromised machine. Location proves nothing about identity or intent.

> [!question]- 3. Which MFA methods are phishing-resistant, and why?
> FIDO2 security keys and passkeys, and smart cards. Their cryptography is bound to the real site, so a fake site has nothing it can replay.

> [!question]- 4. Why does a phishing proxy defeat TOTP codes?
> The code is valid for about 30 seconds anywhere. The proxy forwards it to the real site immediately.

> [!question]- 5. What is MFA fatigue, and what reduces it?
> Sending many push prompts until the user approves one. Number matching, prompt limits, alerting on repeated denials, and moving to FIDO2.

> [!question]- 6. After an account takeover, why is a password reset not enough?
> The attacker may hold a valid session token. Revoke all sessions and check for new MFA methods and mail rules.

> [!question]- 7. What is the difference between device-bound and synced passkeys?
> Device-bound passkeys never leave one key or device. Synced passkeys are copied between your devices through a provider account, so they depend on that account's security.

> [!question]- 8. What is conditional access?
> Policies evaluated at each sign-in using signals like user, group, device compliance, location and risk, such as "admins need a security key from a managed device".

> [!question]- 9. What does ZTNA replace, and how is it different?
> The traditional VPN. It grants access to one application at a time after checking user and device, instead of putting the user on the network.

> [!question]- 10. What does `ssh-keygen -t ed25519-sk -O verify-required` create?
> An SSH key that needs a FIDO2 security key present, a touch, and the key's PIN for every use.

> [!question]- 11. What is a break-glass account?
> An emergency admin account excluded from normal policies, stored securely, used only when normal access fails, and alerted on every use.

---

## Quick Cheat Sheet

| Topic | Remember |
| :--- | :--- |
| Zero trust | verify explicitly, least privilege, assume breach |
| MFA strength | SMS < email < TOTP < push < number matching < FIDO2 / passkeys / smart cards |
| Phishing-resistant | bound to the site's origin; nothing to relay |
| MFA fatigue | number matching, limits, alerts, FIDO2 |
| SIM swap | no SMS for important accounts |
| After compromise | revoke sessions, check MFA methods and mail rules, then reset password |
| Legacy protocols | disable basic authentication |
| SSH with a key | `ssh-keygen -t ed25519-sk -O resident -O verify-required` |
| Emergency access | two break-glass accounts, alert on use |

---

## Connections

- **Parent:** [[S01 - Security Foundations]]
- **Related:** [[SSH & Tunneling]], [[Sudoers & PAM]], [[Container Networking, Service Meshes & Zero Trust]], [[AI-Powered Phishing & Account Takeover]], [[Deepfakes & Voice-Cloning Fraud]]
