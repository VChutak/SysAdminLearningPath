---
title: "Incident Response Lifecycle & First Response"
parent: "[[S10 - Incident Response & Forensics]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "IR lifecycle"
  - "NIST 800-61"
  - "order of volatility"
  - "chain of custody"
  - "first response"
tags: [security, incident-response, forensics, nist, evidence, chain-of-custody]
category: Security Roadmap
verified: 2026-12-23
---

# Incident Response Lifecycle & First Response

**Parent:** [[S10 - Incident Response & Forensics]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> An incident is not the time to decide how you respond. The decisions that matter most are made in the first hour, under pressure, and they are easy to get wrong: pulling the plug destroys memory evidence, logging in as root overwrites timestamps, rebuilding the box erases the answer to "how did they get in?". This note is the frame for the whole spine: the lifecycle everyone works to, and the first-response habits that keep evidence intact while you still contain the damage.

> [!abstract] What you will be able to do after this note
> - Name the stages of the incident response lifecycle and what each one is for
> - Make the first decisions on a suspected compromise without destroying evidence
> - Collect volatile evidence in the right order (order of volatility)
> - Keep a chain of custody: hash evidence, record who touched it and when
> - Know when to isolate versus pull the plug, and who to call

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.8 incident response (lifecycle, training, testing), 4.2 forensics and evidence |
> | **CompTIA CySA+ (CS0-003)** | 3.2 incident response procedures, 3.3 post-incident |
> | **GIAC GCIH** | Incident handling process (later) |

---

## 1. The Lifecycle

> [!model] Mental model: the fire service
> Prevention and drills before the fire, a clear command structure during it, and an investigation after to stop the next one. Nobody improvises the chain of command while the building burns. Incident response is the same loop, practised before it is needed.

The reference is NIST SP 800-61 Revision 3 (2025), which recasts the older six-step model around the five functions of the Cybersecurity Framework 2.0 (Govern, Identify, Protect, Detect, Respond, Recover). In day-to-day language the stages are:

1. **Prepare.** Before anything happens: a plan, a contact list, access to tools, logging turned on and sent somewhere safe, backups tested, and practice (tabletop exercises). Most of the value is here. An incident you prepared for is a procedure; one you did not is a crisis.
2. **Detect and analyse.** Notice something is wrong (an alert, a user report, a ransom note), confirm it is real, and work out its scope: which hosts, which accounts, what data.
3. **Contain.** Stop it spreading, buy time. Short term (isolate a host) and longer term (reset credentials, block an address).
4. **Eradicate.** Remove the attacker's foothold: malware, persistence, changed accounts.
5. **Recover.** Restore service from clean sources, watch closely for their return.
6. **Learn (post-incident).** What happened, what worked, what to change. The output feeds back into Prepare.

The stages are a loop, not a line: you often contain, learn more, and contain again. Detection and the SOC side are in [[S06 - SOC Operations]] and [[Alert Triage & Investigation]]; this spine is mostly Respond and Recover, with the forensics that supports them.

**Practice:**
- [ ] Write which stage each of these belongs to: "reset dave's password", "take a memory image", "tabletop exercise", "block 10.79.0.200 at the firewall", "write the report"
- [ ] For a system you know, list what exists today for the Prepare stage and what is missing

---

## 2. The First Hour Without Destroying Evidence

> [!model] Mental model: a crime scene
> The first responder's job is to stop the harm and preserve the scene, not to solve the case. Walking through the room in muddy boots destroys the evidence that would have named the burglar.

The tension in the first hour: you want to fix it, but many instinctive fixes erase the evidence. The rules:

- **Do not reboot or shut down.** Memory (running processes, open connections, decryption keys, malware that lives only in RAM) is gone on power-off. If you need memory, capture it before anything else.
- **Do not log in as the compromised user, and avoid writing to the disk.** Every login and command updates timestamps and shell history, overwriting the attacker's traces. Work read-only, from a separate account, and prefer the evidence that is already off the box (the central logs, the proxy log).
- **Do not "clean up" before you understand.** Deleting the malware you found is tempting and destroys the chance to learn how it got there and whether it is elsewhere.
- **Write down what you do, with times.** Your own actions will appear in the evidence; a record tells the investigator which changes were yours.
- **Decide isolate vs power off.** Isolating (pull the network cable, or a cloud security group that denies all) stops spread and exfiltration while keeping memory alive. Power off only if the harm is ongoing and you cannot isolate, or ransomware is actively encrypting and you must stop it.

In the lab, you respond from your workstation with `./triage.sh`, which runs read-only commands against files01 and changes nothing. Notice what it does **not** do: it does not log in interactively or edit files.

**Practice:**
- [ ] For each first-response rule, name what evidence it protects
- [ ] Decide isolate or power off for: ransomware mid-encryption; a web shell quietly exfiltrating; a laptop with a suspicious process and no network

---

## 3. Order of Volatility

> [!model] Mental model: collect the melting ice first
> On a tray of melting ice and a stack of paper, you photograph the ice before it is a puddle; the paper waits. Evidence has a shelf life, and you collect the shortest-lived first.

Volatile evidence disappears fastest, so collect it in that order (RFC 3227, the classic reference):

1. **CPU, memory, running processes, network connections** (gone on power-off, change second to second).
2. **Running system state**: logged-in users, open files, routing and ARP tables, kernel modules.
3. **Disk**: file contents and, crucially, **timestamps** (change as soon as anything reads or writes).
4. **Remote logs and monitoring data** (durable, on another machine).
5. **Physical configuration, backups, archives** (most durable).

`triage.sh` works down this list: current sessions and sockets first, then the process tree, then recent files, and it leans on the already-durable remote logs for the history. The most volatile evidence, a full memory image, needs a dedicated tool (AVML on Linux, WinPmem on Windows) and is the subject of [[Live Response & Evidence Collection]].

**Practice:**
- [ ] Order these by volatility: a cron file on disk, the list of ESTABLISHED connections, last week's logs on the log host, the process tree
- [ ] Explain why file timestamps are near the volatile end even though the file is "on disk"

---

## 4. Chain of Custody

> [!model] Mental model: the evidence bag
> Each piece of evidence goes in a sealed, labelled bag: what it is, where it came from, when, who held it since. If the seal is intact and the log is complete, it stands up; if anyone could have altered it unnoticed, it is worthless.

Evidence is only useful if you can show it was not changed after collection, and account for everyone who handled it. In practice:

- **Hash it at collection** (SHA-256) and record the hash. Re-hashing later proves it is unchanged. `collect.sh` writes a `.sha256` next to every evidence archive.
- **Record who, what, when, where**: who collected it, from which host, at what time (in UTC), with which tool and version.
- **Work on copies.** Preserve the original; analyse a copy. If you can hash the original and verify the copy matches, better still.
- **Store it safely**, with limited access, for as long as policy and the law require.

This matters even if you never go to court: it is how you trust your own evidence weeks later, and how a colleague or an external responder can pick up where you left off. For disk imaging specifically, a hardware write blocker and a tool like `dd` or `ewfacquire` produce a verified image; in the cloud, you snapshot the volume and work from the snapshot.

**Practice:**
- [ ] Run `./collect.sh`, then verify the archive with `sha256sum -c` against its `.sha256`, and explain what a mismatch would mean
- [ ] Write the chain-of-custody note you would attach to the lab's collection: host, time, tool, hash, who

---

## 5. Who to Call, and the Clock

> [!model] Mental model: the hospital, not the lone doctor
> A serious case is not one person's to carry. Specialists, management and sometimes outside help each have a role, and the law sets a clock running from the moment you know.

A real incident is not only technical. Early:

- **Incident manager**: one person runs the response and keeps the record, so responders can work. (See [[Incident Command & On-Call]] for the command structure, which is the same whether the incident is an outage or an attack.)
- **Management**: they decide on business trade-offs (take the shop offline?) and own the risk.
- **Legal and data protection**: if personal data may be involved, the clock is legal. Under GDPR, a personal-data breach must be reported to the supervisory authority within **72 hours** of becoming aware. Under NIS2 (for essential and important entities in the EU), an **early warning within 24 hours** and a fuller notification within 72 hours.
- **External help**: a DFIR firm on retainer, your cyber-insurer (who often requires you use their responders), and for serious crime the police or national CERT.

Know these before the incident; the Prepare stage is where the contact list is written. Never pay a ransom or contact attackers without management and legal in the room.

**Practice:**
- [ ] Write the contact list for an imaginary small company: who plays each role above
- [ ] From the moment a ransom note is found, write the reporting deadlines and who owns each

---

## 6. What You Will Stumble Upon at Work

- **No plan, or a plan nobody has read.** The first real incident often reveals the runbook is out of date and the contact list has people who left. Fixing that is the cheapest security work you will ever do.
- **"Just reboot it."** The most common evidence-destroying instinct, often from someone senior who wants service back. Isolating keeps the box up and the evidence alive; have the argument ready.
- **The helpful admin** who already logged in, ran things as root and deleted the malware before you arrived. Their footprints are now in the evidence; capture what they did.
- **Alert fatigue meeting a real one.** The incident that matters often starts as another ignored alert. The SOC side of this is [[S06 - SOC Operations]].
- **Cloud changes the moves.** No power cable to pull: you isolate with a security group, and you snapshot a volume instead of imaging a disk. Same lifecycle, different buttons.

---

## Read the Output

Real output from the `lab/ir/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./triage.sh` — volatile state first (listening and outbound sockets)
> ```text
> == listening sockets and owning process ==
> tcp   LISTEN 0      4096      127.0.0.11:43667      0.0.0.0:*          
> tcp   LISTEN 0      4096         0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=84,fd=3),("systemd",pid=1,fd=45))
>
> == outbound connections ==
> ESTAB 0      0         10.79.0.10:55152    10.79.0.5:514  users:(("rsyslogd",pid=90,fd=9))
> ```
> > [!note]- What it means
> > The most volatile evidence, captured first and read-only. SSH is listening (expected on a file server). The one established outbound connection is rsyslogd to 10.79.0.5 on port 514: files01 shipping its logs to the log host, which is exactly the design that will save this investigation. Nothing here is the attacker, and that is useful too: whatever they ran is no longer connected. A power-off would have erased this picture entirely, which is why it comes before touching the disk.

> [!output] `./triage.sh` — the login trail from the log host
> ```text
> 2026-12-23T03:58:33.794973+00:00 files01 sshd[183]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=10.79.0.200  user=dave
> 2026-12-23T03:58:36.024181+00:00 files01 sshd[183]: Failed password for dave from 10.79.0.200 port 43912 ssh2
> 2026-12-23T03:58:38.472416+00:00 files01 sshd[185]: Accepted password for dave from 10.79.0.200 port 54562 ssh2
> ```
> > [!note]- What it means
> > One failed password then a success for dave, from 10.79.0.200, an address in the VPN pool, not dave's usual workstation. A single failure before success is consistent with a reused, leaked password rather than a careful admin. This is the entry point. Because the logs are forwarded to the log host, this evidence exists even though it describes activity on files01; the first response never had to log in to files01 to get it.

> [!output] The privilege escalation, in the forwarded sudo log
> ```text
> 2026-12-23T03:58:38.496071+00:00 files01 sudo:     dave : PWD=/home/dave ; USER=root ; COMMAND=/usr/bin/env 'PUBKEY=ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKYAmsG1Rx6+VT8ojDoTsnDlT86PQadPEROWTtjnjKdR backup@nas02' bash -s
> ```
> > [!note]- What it means
> > Seconds after logging in, dave used sudo to run a script as root, and the command line leaks the attacker's intent: an SSH public key labelled `backup@nas02` being handed to a root shell. dave is a real admin with sudo, so the escalation itself is not anomalous; what it did is. Keep this line: it names the key the attacker planted, which you will match against `/root/.ssh/authorized_keys` to confirm the backdoor.

> [!output] Chain of custody: verifying a collected evidence archive
> ```text
> 21862a385fc9481ed6bf8bec531e2b105755240f17360f8b9320ca5bd3d3c462  collection-20261223T040402Z.tar.gz
> collection-20261223T040402Z.tar.gz: OK
> ```
> > [!note]- What it means
> > The first line is the SHA-256 recorded when the evidence was collected; the second is `sha256sum -c` confirming the archive still matches it. "OK" means the evidence has not changed since collection, which is what lets you (or a court, or a colleague next week) trust it. If it ever printed "FAILED", the archive was altered or corrupted and can no longer be relied on. This is the whole idea of chain of custody in two lines.

---

## Self-Check Questions

> [!question]- 1. What are the stages of the incident response lifecycle?
> Prepare; detect and analyse; contain; eradicate; recover; learn (post-incident), as a loop.

> [!question]- 2. Which stage delivers the most value, and why?
> Prepare: an incident you planned, logged and practised for is a procedure, not a crisis.

> [!question]- 3. Why not reboot a suspected compromised host?
> Power-off destroys memory evidence: processes, connections, keys and RAM-only malware.

> [!question]- 4. What is the order of volatility?
> Memory and connections first, then running state, then disk and timestamps, then remote logs, then backups.

> [!question]- 5. Why work read-only and not log in as the compromised user?
> Logins and commands overwrite timestamps and shell history, destroying the attacker's traces.

> [!question]- 6. What is a chain of custody?
> A record proving evidence is unchanged since collection and accounting for everyone who handled it.

> [!question]- 7. How do you show an evidence file is unchanged?
> Hash it (SHA-256) at collection and re-verify the hash later.

> [!question]- 8. When do you power off instead of isolating?
> When harm is ongoing (e.g. active ransomware) and you cannot isolate; otherwise isolate to keep memory alive.

> [!question]- 9. What are the GDPR and NIS2 reporting clocks?
> GDPR: 72 hours to the supervisory authority. NIS2: 24-hour early warning, 72-hour notification.

> [!question]- 10. Who runs the response, and what is their job?
> The incident manager: they coordinate and keep the record so responders can focus on the work.

---

## Quick Cheat Sheet

| Goal | Action |
| :--- | :--- |
| First move on a suspected host | Isolate (not power off); do not log in as the user |
| Preserve memory | Image RAM before anything else (AVML / WinPmem) |
| Collect order | Memory → state → disk/timestamps → remote logs → backups |
| Live triage (read-only) | `./triage.sh` |
| Hash evidence | `sha256sum FILE > FILE.sha256` |
| Verify later | `sha256sum -c FILE.sha256` |
| Reporting clocks | GDPR 72h; NIS2 24h warning + 72h |

---

## Connections

- **Parent:** [[S10 - Incident Response & Forensics]]
- **Next:** [[Live Response & Evidence Collection]]
- **Related:** [[Incident Response & Runbooks]], [[Incident Command & On-Call]], [[S06 - SOC Operations]], [[Alert Triage & Investigation]]
