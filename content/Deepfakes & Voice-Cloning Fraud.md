---
title: "Deepfakes & Voice-Cloning Fraud"
parent: "[[S11 - AI-Enabled Attacks]]"
order: 2
status: sub-node
difficulty: easy
aliases:
  - "Deepfake fraud"
  - "Voice cloning"
  - "Helpdesk social engineering"
  - "CEO fraud"
tags: [security, social-engineering, deepfake, helpdesk, ai]
category: Security Roadmap
verified: 2026-12-18
---

# Deepfakes & Voice-Cloning Fraud

**Parent:** [[S11 - AI-Enabled Attacks]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> A few seconds of someone's voice from a video or voicemail is enough to clone it. Real-time face swaps run on a gaming laptop. Attackers use both to call the IT helpdesk as an employee who "lost their phone", or to join a video call as the finance director asking for an urgent payment. You cannot reliably hear or see a good fake. The defence is a **process that does not trust the voice or face at all**.

> [!abstract] What you will be able to do after this note
> - Describe the two main deepfake attacks on companies: helpdesk impersonation and executive payment fraud
> - Explain why "I'd recognise their voice" and "look for glitches" are not controls
> - Write a helpdesk identity-proofing procedure for password and MFA resets
> - Apply callback verification and dual approval to payment and access requests
> - Spot the pressure patterns that every social-engineering call shares

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.2 Human vectors and social engineering (impersonation, pretexting, vishing); 5.6 Security awareness |
> | **CompTIA CySA+** | Social engineering in incident analysis |

---

## 1. The Two Attacks That Cost Companies Money

> [!model] Mental model: the target is a process, not a person
> The attacker does not need to fool everyone, only the one step where a person can reset a credential or release money on someone's word. Find those steps in your company and make each one require something a voice or a face cannot supply.

**Helpdesk impersonation.** A caller claims to be an employee with a new phone and asks for a password reset and a new MFA enrolment. With that, they sign in as the employee, often an admin. Several of the biggest breaches of recent years started exactly this way, with a phone call and public information from LinkedIn. AI voices make the caller sound like the right person, with the right accent, at any hour.

**Executive payment fraud.** Finance gets a call, a voice note, or a video meeting with what looks and sounds like the CEO or CFO: a confidential acquisition, an urgent transfer, do not discuss it. A widely reported 2024 case in Hong Kong cost one company about 25 million US dollars after an employee joined a video call where every other participant was a deepfake.

---

## 2. Why Detection by Ear or Eye Fails

- Good clones have no audible artefacts over a phone line, which already compresses audio.
- Video glitches (odd blinking, hands, lighting) disappear with each new model generation.
- Detection tools exist, but they lag behind the generators and give probabilities, not proof.
- People trust a familiar voice more under pressure, not less.

So the rule is simple: **a voice or a face is never proof of identity for anything that matters.** Treat them like the From line of an email: a claim to verify.

---

## 3. Controls That Work

**Callback on a known number.** Hang up and call the person back on the number in the company directory or HR system, never on a number the caller gives. For payments, call the supplier on the number from the original contract.

**Dual approval.** Payments above a threshold, new suppliers and bank detail changes need a second approver who verifies independently. Urgency is never a reason to skip it, and leaders must say so publicly so staff feel safe refusing.

**Helpdesk identity proofing.** For password resets and MFA changes:

1. No reset based on knowledge anyone can find (date of birth, employee ID, manager's name).
2. Verify through a channel already tied to the person: a push to a registered device, a video call **plus** a check against a manager who confirms through their own account, or an in-person visit with ID.
3. For admins and executives, require the stronger path every time.
4. After any MFA reset, notify the user on all their registered channels, and flag the account for extra monitoring for a few days.
5. Log the verification steps in the ticket, so they can be audited.

**Code words** for small teams and families: a pre-agreed word asked for on any unusual request. Cheap and effective.

**Phishing-resistant MFA** limits the damage: a stolen password plus a reset code is worth much less when sign-in needs a passkey bound to a device.

**Practice:**

- [ ] Write a one-page helpdesk procedure for "I lost my phone, please reset my MFA" that never relies on the caller's voice or on public information
- [ ] List every process in a company you know (or an imagined one) where a phone call alone can move money or reset access, and add one control to each

---

## 4. The Pressure Patterns

Every social-engineering call, fake or not, uses some of these. Teach people to treat them as a reason to slow down:

| Pattern | Sounds like |
| :--- | :--- |
| Urgency | "It has to go out in the next 20 minutes" |
| Authority | "This is the CFO, I'm authorising it" |
| Secrecy | "Don't mention this to anyone, it's confidential" |
| Channel switch | "Let's move to WhatsApp, my work phone is dead" |
| Process bypass | "Skip the ticket this once, I'm about to board a plane" |

---

## 5. What You Will Stumble Upon at Work

- **Helpdesk staff measured on speed**: fast reset targets work against careful verification. Security teams have to agree an exception for identity checks.
- **Executives who resent being called back**: the policy must cover them first, and they must be seen following it.
- **Voicemails and messages "from the boss" on personal apps**: always confirm through a company channel.
- **Fake job candidates**: interviews with deepfaked faces, aimed at getting hired into remote IT roles and gaining access. Verify identity documents and do at least one step in person or with strong ID checks.

---

## Self-Check Questions

> [!question]- 1. Why is recognising someone's voice not a valid identity check?
> A few seconds of audio is enough to clone a voice convincingly, and phone audio hides the small artefacts that remain.

> [!question]- 2. What is callback verification, and what number do you use?
> Ending the call and calling the person back on a number from a trusted source you already hold (directory, HR system, original contract), never one the caller supplies.

> [!question]- 3. Why is the IT helpdesk such a valuable target?
> It can reset passwords and MFA. One successful call gives the attacker a working account, sometimes an admin one.

> [!question]- 4. Name three things a helpdesk should never accept as proof of identity.
> Date of birth, employee ID, manager's name, or anything else findable on LinkedIn or in leaked data, and the caller's voice.

> [!question]- 5. What should happen after an MFA reset, even a genuine one?
> Notify the user on all registered channels and monitor the account more closely for a few days.

> [!question]- 6. What does dual approval protect against?
> One deceived or compromised person releasing money or access alone. A second approver verifies independently.

> [!question]- 7. Name four pressure patterns in social-engineering calls.
> Urgency, authority, secrecy, a switch to another channel, and a request to bypass the normal process.

> [!question]- 8. Why must executives follow the callback rule visibly?
> Staff will only refuse an urgent request from "the CEO" if they know the real CEO expects and supports the check.

---

## Quick Cheat Sheet

| Situation | Response |
| :--- | :--- |
| Caller asks for password or MFA reset | verify via a registered device or a manager confirming through their own account; never by voice or public facts |
| "Urgent payment" from an executive | callback on a directory number, plus dual approval |
| Supplier changes bank details | call the supplier on the contract number |
| Request moves to a personal app | confirm through a company channel |
| Any MFA reset | notify all channels, monitor the account |
| Small team | agree a code word |

---

## Connections

- **Parent:** [[S11 - AI-Enabled Attacks]]
- **Related:** [[AI-Powered Phishing & Account Takeover]], [[Incident Response & Runbooks]]
