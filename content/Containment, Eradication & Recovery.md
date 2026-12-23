---
title: "Containment, Eradication & Recovery"
parent: "[[S10 - Incident Response & Forensics]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "containment"
  - "eradication"
  - "ransomware response"
  - "immutable backups"
  - "NIS2 reporting"
tags: [security, incident-response, ransomware, backups, recovery, nis2]
category: Security Roadmap
verified: 2026-12-23
---

# Containment, Eradication & Recovery

**Parent:** [[S10 - Incident Response & Forensics]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Once you understand the incident, you end it: stop the spread, remove the attacker's hold, and get clean service back. This is where preparation pays off or does not — and nowhere more than backups. This note works the back half of the files01 incident: contain the host, eradicate the footholds you found, and recover the wiped share from backups the attacker tried and failed to destroy, because they were append-only.

> [!abstract] What you will be able to do after this note
> - Contain a compromised host without tipping off the attacker or losing evidence
> - Eradicate footholds completely, in the right order, and know when to rebuild instead
> - Explain the 3-2-1 backup rule and why immutable / append-only backups beat ransomware
> - Recover from backups safely, and verify the recovery
> - Run the first moves of a ransomware response and meet the reporting clocks

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.8 incident response (containment, eradication, recovery), 3.4 resilience and backups |
> | **CompTIA CySA+ (CS0-003)** | 3.2 containment and eradication, 3.3 recovery |
> | **GIAC GCIH** | Containment and recovery (later) |

---

## 1. Containment

> [!model] Mental model: shut the fire door
> You do not fight the fire in every room at once; you close the fire door to stop it spreading, then deal with the room that is burning. Containment buys time and limits damage without yet fixing the cause.

Containment stops the incident spreading while you prepare to eradicate. Choices:

- **Isolate the host**: pull it off the network (or a cloud security group that denies all). Stops exfiltration and lateral movement, keeps the host and its memory alive for evidence. The default.
- **Disable the compromised accounts and credentials**: reset passwords, revoke sessions and tokens, remove the attacker's keys. Do this account-wide, not just on one host — stolen credentials work everywhere.
- **Block the attacker's infrastructure**: their addresses and domains at the firewall and proxy.
- **Segment**: if many hosts are involved, cut network zones off from each other.

Two cautions. **Preserve evidence first** where you can (the previous notes): containment that reboots or wipes destroys it. And **do not tip them off** before you are ready — an attacker who sees you cutting them out may trigger destruction or dig in deeper. Sometimes you watch briefly to scope the whole intrusion before you act, but never at the cost of ongoing damage.

**Practice:**
- [ ] For the files01 incident, list the containment actions: the host, dave's account, the attacker's key and address
- [ ] Explain why resetting only dave's password on files01 is not enough

---

## 2. Eradication

> [!model] Mental model: pulling every root of a weed
> Cut the stem and it grows back; you have to get every root. One missed persistence foothold and the attacker is back in by morning.

Eradication removes the attacker's presence completely. From the files01 investigation, the list is concrete:

- The **extra SSH key** in `/root/.ssh/authorized_keys` (the backdoor).
- The **cron entry** `/etc/cron.d/sysupdate` and the **planted binary** it runs.
- Any **accounts** added or elevated.
- The root cause: **dave's leaked password** (reset it, and turn on multi-factor authentication so a leaked password alone is not enough).

Do it in the right order and completely: if you remove the key but leave the cron job that recreates it, you have achieved nothing. This is why the investigation matters — you cannot eradicate what you did not find, which is the argument for thorough triage and timeline before you start deleting.

**When to rebuild instead.** For anything beyond a well-understood, shallow compromise, the safe answer is to rebuild from a known-good image rather than clean in place — you can never be fully certain you found every foothold, especially with kernel-level malware. Rebuild files01 from its image, restore the data from backup (next section), rotate all its secrets, and apply the fix (patched, MFA on) before it goes back on the network.

**Practice:**
- [ ] Write the eradication checklist for files01 from your investigation, in order
- [ ] Argue for rebuild vs clean-in-place for: a single malicious cron job caught in minutes; a root compromise of unknown duration

---

## 3. Backups That Survive an Attacker

> [!model] Mental model: a letterbox, not a filing cabinet
> A letterbox takes letters in but does not let anyone pull them back out through the slot. An append-only backup is a letterbox: hosts post backups in, but no one — not even root with the password — can reach in and delete them. Ransomware that deletes your backups is reaching through the slot, and the slot does not open.

Ransomware's business model depends on your backups failing, so attackers delete or encrypt them first. The defences:

- **3-2-1**: at least **3** copies, on **2** different media, with **1** off-site. The classic baseline.
- **Immutability / append-only**: backups that cannot be deleted or changed for a retention period, even by an administrator. Restic's REST server has an **append-only** mode; cloud object storage has Object Lock / immutability; tape is immutable by nature. This is the single most important control against ransomware.
- **Offline or isolated copies**: a copy the production network cannot reach at all.
- **Separate credentials**: the backup system's admin access is not the same as production's, so one compromise does not reach both.
- **Tested restores**: a backup you have never restored is a hope, not a backup ([[Snapshots & Restore Testing]]).

In the lab, files01 backs up to a restic server in append-only mode. The attacker had root on files01 *and* the repository password, and still could not delete the snapshots: every delete request came back refused. That is the difference between an inconvenience and a company-ending event.

**Practice:**
- [ ] State the 3-2-1 rule and map the lab's setup onto it (what is missing for full 3-2-1?)
- [ ] Explain why append-only beats "backups that root can manage" against ransomware

---

## 4. Recovering Safely

> [!model] Mental model: do not move back into a house still full of smoke
> You restore the furniture only after the fire is out and the building is safe. Restoring data onto a host the attacker still controls just gives them your data again.

Order matters: **eradicate (or rebuild) first, then restore**, or you restore onto a compromised host. Then:

1. **Verify the backup's integrity** before trusting it (restic `check`), and pick a snapshot from **before** the compromise if the recent ones might be tainted.
2. **Restore to a staging area** and check it (right files, right content, no ransom notes) before overwriting anything.
3. **Put it back**, restore ownership and permissions, and bring the service up watched closely.
4. **Keep watching**: attackers often return. Heightened monitoring for a while is part of recovery.

In the lab, `restore.sh` shows the refused deletion attempts, confirms both snapshots survived, checks integrity, and restores the wiped share to a staging directory for inspection before you put it back. Recovery is not just "copy the files back"; it is doing so without re-infecting and proving the result is good.

**Practice:**
- [ ] Run `./restore.sh` and confirm the share is recoverable; decide which snapshot you would trust and why
- [ ] Explain why you restore to a staging area instead of straight over `/srv/share`

---

## 5. Ransomware and the Clock

> [!model] Mental model: the alarm and the lawyer in the room from minute one
> A ransomware case is a business and legal event, not only a technical one. The clock starts when you know, and the people who decide are not only the responders.

Ransomware brings the whole lifecycle together under time pressure:

- **First moves**: isolate the affected hosts (stop the encryption spreading), preserve evidence (including a sample of the ransom note and encrypted files), and identify the strain.
- **Do not rush to pay or to wipe.** Management and legal decide on ransom (paying is often ineffective, sometimes illegal, and funds the next attack). Wiping destroys evidence and sometimes the chance of a free decryptor.
- **Recover from immutable backups** — the whole point of section 3.
- **The reporting clock** (from the previous notes): under GDPR, 72 hours to notify the supervisory authority of a personal-data breach; under NIS2, a 24-hour early warning and 72-hour notification for essential and important entities. The clock starts when you become aware, so the incident manager starts the legal thread immediately, in parallel with the technical work.
- **Learn**: ransomware almost always enters through a known door — a phished or reused credential (as in the lab), an unpatched service, an exposed RDP. The post-incident review closes that door.

**Practice:**
- [ ] Write the first hour of a ransomware response as a checklist, technical and non-technical tracks in parallel
- [ ] For the lab incident, name the root cause and the one control that would most likely have prevented it

---

## 6. What You Will Stumble Upon at Work

- **Backups that were never tested** and fail on the one day they are needed, or that the ransomware encrypted along with everything else because they were just another writable share.
- **"We'll just pay."** Often it does not fully work (partial decryptors, corrupted data), it funds more attacks, and it may breach sanctions law. It is a management and legal decision, never a quick technical fix.
- **Re-infection during recovery** because a foothold was missed or the root cause was not fixed — restoring onto the same hole.
- **The pressure to skip the report.** The legal clock does not care that you are busy recovering; missing it adds fines to the incident.
- **Recovery takes longer than anyone expects.** Restoring terabytes, rebuilding dozens of hosts and rotating every secret is days, not hours. This is why the Recover and Prepare stages, and realistic drills, matter.

---

## Read the Output

Real output from the `lab/ir/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The impact on the share
> ```text
> /srv/share/projects/README-RESTORE.txt
> /srv/share/hr/README-RESTORE.txt
> /srv/share/finance/README-RESTORE.txt
> /srv/share/README-RESTORE.txt
> files left in share: 4
> ```
> > [!note]- What it means
> > The finance and HR files are gone and ransom notes are scattered where they were; only four files remain, all of them notes. This is the "impact" stage of the attack and the reason the business is now in an incident, not just an investigation. It also sets the recovery goal concretely: restore the finance and HR data, from a source the attacker could not reach. Note that the content is a lab fixture — the originals are safe in the append-only backups.

> [!output] `./restore.sh` — the attacker's deletion attempts, as the backup server saw them
> ```text
> == the attacker's deletion attempts, as the backup server saw them ==
>      11 "DELETE /files01/snapshots/f692692bed7253a834de0cdfedb566a88d6662e5d21cd3fc16a668c071dfef1d 403
> == snapshots still on the server ==
> ID        Time                 Host     Tags
> -----------------------------------------------
> f692692b  2026-12-23 03:58:30  files01  nightly
> 9811abf6  2026-12-23 03:58:31  files01  nightly
> -----------------------------------------------
> 2 snapshots
> ```
> > [!note]- What it means
> > The attacker, with root on files01 and the repository password, tried to delete the snapshots — and the backup server refused every attempt with HTTP 403, because it runs in append-only mode. Both snapshots are still there. This one control turns a potential company-ending event into a recoverable one. Had the backup server let root manage the repository, the same password that backs up the data would have deleted it, which is exactly what ransomware counts on.

> [!output] `./restore.sh` — recovering the share
> ```text
> == restore snapshot 'latest' to a staging area and compare ==
> restoring <Snapshot 9811abf6 of [/srv/share] at 2026-12-23 03:58:31.775232067 +0000 UTC by root@files01> to /tmp/restore
> Summary: Restored 43 files/dirs (5.686 KiB) in 0:00
> files recovered: 37
> ```
> > [!note]- What it means
> > The wiped share is restored from the surviving backup — to a staging area (`/tmp/restore`), not straight over the live path, so you can check the files before trusting them. 37 files recovered, the finance and HR data among them. Only after the host is eradicated or rebuilt do you copy this back and fix ownership. This is the payoff of the whole chain: logs forwarded, backups made immutable, evidence preserved — so the ending is a restore, not a ransom payment.

> [!output] The backups were running before the incident (from the log host)
> ```text
> 2026-12-23T03:58:31.654389+00:00 files01 restic-backup: backup finished with status 0
> ```
> > [!note]- What it means
> > The forwarded log shows a nightly backup completing successfully before the attack, so there is a known-good snapshot to recover from. This is the Prepare stage proving its worth: backups configured, running, logged, and the log shipped off-host so you can confirm after the fact that they ran. A backup you cannot prove ran, from a system you cannot prove was healthy, is not something to stake a recovery on; this one you can.

---

## Self-Check Questions

> [!question]- 1. What is the goal of containment, and the default way to do it?
> Stop the incident spreading while keeping evidence; the default is isolating the host (network off / deny-all security group).

> [!question]- 2. Why reset credentials account-wide, not just on the affected host?
> Stolen credentials work everywhere, so one host's reset leaves the rest open.

> [!question]- 3. Why must eradication be complete and ordered?
> A single missed foothold (or removing a key but leaving the cron that recreates it) lets the attacker back in.

> [!question]- 4. When should you rebuild rather than clean in place?
> For any compromise beyond a shallow, well-understood one — you can never be sure you found every foothold.

> [!question]- 5. What is the 3-2-1 rule?
> Three copies, on two media, with one off-site.

> [!question]- 6. What is the most important backup control against ransomware?
> Immutable / append-only backups that even an administrator cannot delete.

> [!question]- 7. In the lab, why could the attacker not delete the backups despite having root and the password?
> The backup server runs append-only, so it refuses all delete requests (403).

> [!question]- 8. Why eradicate before restoring?
> Restoring onto a still-compromised host just hands the attacker the data again.

> [!question]- 9. Why restore to a staging area first?
> To verify the files are correct and clean before overwriting the live data.

> [!question]- 10. What are the GDPR and NIS2 reporting clocks for a ransomware incident?
> GDPR: 72 hours for a personal-data breach. NIS2: 24-hour early warning plus 72-hour notification.

---

## Quick Cheat Sheet

| Goal | Action |
| :--- | :--- |
| Contain a host | Isolate (network off / deny-all), preserve evidence first |
| Kill stolen credentials | Reset passwords account-wide, revoke sessions, remove attacker keys |
| Eradicate footholds | Remove keys, cron, services, accounts; fix root cause; prefer rebuild |
| Check a backup | `restic check` (and `--read-data`) |
| See the refused deletions | `./restore.sh` (append-only → 403) |
| Restore to staging | `restic restore SNAP --target /tmp/restore` |
| Backup rule | 3-2-1, plus immutable / append-only |
| Clocks | GDPR 72h; NIS2 24h warning + 72h |

---

## Connections

- **Parent:** [[S10 - Incident Response & Forensics]]
- **Previous:** [[Forensic Timelines & Artefacts]]
- **Related:** [[Backups]], [[Snapshots & Restore Testing]], [[Disaster Recovery]], [[Incident Response & Runbooks]], [[S09 - Web & Cloud Security]]
