---
title: "Live Response & Evidence Collection"
parent: "[[S10 - Incident Response & Forensics]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "live response"
  - "triage collection"
  - "UAC"
  - "persistence hunting"
  - "memory forensics"
tags: [security, incident-response, forensics, uac, triage, persistence, memory]
category: Security Roadmap
verified: 2026-12-23
---

# Live Response & Evidence Collection

**Parent:** [[S10 - Incident Response & Forensics]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> On a live, possibly-compromised host you have two jobs that pull against each other: understand what is happening right now, and preserve the evidence before it changes. This note does both on files01: a read-only live-response sweep to find the attacker's footholds, then a single automated collection that captures everything at once and hashes it, so the deep analysis can happen later on a copy.

> [!abstract] What you will be able to do after this note
> - Run a focused live-response sweep and read what it tells you
> - Find the common Linux persistence footholds: cron, SSH keys, services, accounts
> - Use a triage collector (UAC) to preserve evidence in one pass, and know what it gathers
> - Understand what memory forensics adds and when it is worth it
> - Know the difference between live response and dead-box forensics

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.2 digital forensics (acquisition, preservation), 4.8 incident response |
> | **CompTIA CySA+ (CS0-003)** | 3.2 evidence acquisition, 1.3 host analysis |
> | **GIAC GCFA / GCIH** | Live response and triage (later) |

---

## 1. Live Response vs Dead-Box Forensics

> [!model] Mental model: the paramedic and the pathologist
> The paramedic works on the living patient, fast, changing as little as possible. The pathologist works later, thoroughly, on the table. Live response is the paramedic: triage while the system runs. Dead-box forensics is the pathologist: a full disk image analysed offline.

- **Live response**: commands and a triage collector run on the running system. You get the volatile evidence (memory, processes, connections) that a dead box has lost, fast, across many hosts. The cost: you are touching the system, so you change it a little, and a clever rootkit can lie to your tools.
- **Dead-box forensics**: power down (or snapshot), image the disk, analyse the image offline with a write blocker so you cannot alter it. Thorough and tamper-proof, but slow, one host at a time, and the memory is already gone.

Modern incident response is live-response first (triage many hosts quickly, find the compromised ones) and dead-box second (full imaging of the few that matter). This note and the lab are the live-response half.

**Practice:**
- [ ] List one thing live response sees that dead-box analysis cannot, and one thing dead-box does better
- [ ] Explain why you would triage 200 hosts live before imaging any of them

---

## 2. The Live-Response Sweep

> [!model] Mental model: a doctor's quick exam
> Pulse, breathing, temperature, pupils: a fast, fixed set of checks that catch most of what is wrong, done the same way every time so nothing is forgotten.

`triage.sh` is that fixed set, read-only, in order of volatility: who is logged in, listening and outbound sockets with their processes, the process tree, recent logins, cron jobs, root's SSH keys, and recently written files. Run the same checks every time so you can compare against normal and against other hosts. The questions behind them:

- **Is anything connected out right now?** A beacon or an exfiltration shows as an odd ESTABLISHED connection.
- **What is running, and from where?** A process whose binary is in `/tmp`, `/dev/shm` or a user's home, or one pretending to be a kernel thread, is a classic sign. (Hunting these in depth with eBPF and osquery is [[S07 - Endpoint Detection & Threat Hunting]].)
- **Who logged in, and from where?** Covered by the forwarded logs from the previous note.
- **What was left behind?** Persistence (next section).

On a real estate this same sweep is a tool you push to every host (Velociraptor, osquery, an EDR's live query), not a shell script on one box; the questions are identical.

**Practice:**
- [ ] Run `./triage.sh` and, for each section, say whether it shows something normal or something to chase
- [ ] Name three places a malicious process might run its binary from that a normal service would not

---

## 3. Finding Persistence

> [!model] Mental model: the spare key
> A burglar who plans to come back does not rely on the window they climbed through; they cut a spare key. Persistence is the attacker's spare key, and most of the keys fit a short list of locks.

The common Linux footholds, most of which `triage.sh` surfaces:

- **cron**: a job in `/etc/cron.d`, `/etc/crontab`, or a user's crontab. In the lab, an unexpected `sysupdate` entry appears next to the legitimate `restic-backup`.
- **SSH keys**: a line added to `~/.ssh/authorized_keys`, especially root's. One appears in the lab, labelled `backup@nas02` to look like infrastructure.
- **systemd units and timers**: a new `.service` or `.timer` that runs the attacker's command. (The full osquery hunt for these is in [[S07 - Endpoint Detection & Threat Hunting]].)
- **accounts**: a new user, or an existing one given UID 0 or sudo.
- **shell startup files**: `~/.bashrc`, `/etc/profile.d/`.
- **library preloading**: `/etc/ld.so.preload`.

The skill is not memorising the list but comparing against known-good: what should be in `/etc/cron.d` on this host? The `sysupdate` entry is suspicious because nobody put it there, its name imitates a system job, and it was written during the intrusion window. That last point, when it was written, is where timestamps and the timeline (next note) come in.

**Practice:**
- [ ] From the lab's `triage.sh` output, list every persistence foothold you can find and why each is suspicious
- [ ] Check the same locations on your own machine and confirm you can explain every entry

---

## 4. Collecting Everything at Once with UAC

> [!model] Mental model: the evidence kit, not loose photos
> Rather than bag each item separately and risk missing one, you run a standard kit that sweeps the whole scene into one sealed container, with a log of what it took. Then you analyse at leisure without returning to the scene.

Running commands by hand is fine for a first look, but for evidence you want one repeatable pass that captures a known set of artefacts, so nothing is forgotten and the collection is the same every time. **UAC (Unix-like Artifacts Collector)** is the standard open-source tool: a single shell script, no dependencies, that runs against a live Unix host and produces one archive. It gathers logs, the list of files and their timestamps (a bodyfile), process and network state, persistence locations, user artefacts and configured hashes, guided by a profile (the lab uses `ir_triage`).

`collect.sh` runs UAC against files01, copies the archive into `evidence/`, and records its SHA-256 for chain of custody. The archive is what you analyse: the timeline in the next note is built from the bodyfile inside it. On Windows the equivalents are KAPE and Velociraptor's offline collector; the idea is identical.

Note what UAC does and does not do: it reads the live system (so it is live response, and it touches the host a little), and it does **not** capture RAM. Memory is a separate step.

**Practice:**
- [ ] Run `./collect.sh` and read the acquisition summary: how many artefacts, how long, where the archive and its hash are
- [ ] Open the archive (`tar tzf`) and find the `bodyfile`, the logs and the persistence artefacts

---

## 5. What Memory Adds

> [!model] Mental model: catching it in the act
> The disk is what the attacker left behind; memory is what is happening now. Some things live only in memory and vanish on power-off: a process with no file on disk, an injected payload, a decryption key, the real command line of something that lied to `ps`.

A memory image is the most volatile evidence, captured before anything else when it matters. On Linux, **AVML** (Microsoft's tool) or LiME produce a raw image; on Windows, **WinPmem**. You then analyse it with **Volatility 3**: list processes as the kernel really sees them (catching ones hidden from `ps`), recover network connections, extract command lines, find injected code, and pull out files and keys that were never on disk.

When is it worth it? When the disk evidence does not explain what you saw (a connection with no matching process, suspected fileless malware, a running encryptor whose key you want), and in any serious case where you can capture it before power-off. For many commodity intrusions, like the lab's, the disk and log evidence tell the whole story and a memory image is not needed; know the tool exists and when to reach for it. The lab's attacker left everything on disk, so memory would add nothing here, which is itself a finding.

**Practice:**
- [ ] Write the order of the first three collection steps if memory mattered: memory image, UAC triage, disk image
- [ ] Name two things Volatility can recover from a memory image that are not on disk

---

## 6. What You Will Stumble Upon at Work

- **The collector that needs root and changes the box.** Live response always touches the host; record that you ran it and when, so your footprints are explained.
- **Rootkits that lie.** `ps`, `ss` and `ls` call the kernel; a kernel rootkit can hide from all of them. This is why memory (and cross-checking tools) matters in deep cases, and why EDR with kernel visibility ([[S07 - Endpoint Detection & Threat Hunting]]) is worth having before the incident.
- **Collections that are gigabytes.** A full triage of a busy server is large; plan where it goes and how it gets off the host (not over the attacker's network path).
- **"Can you just check if it's clean?"** There is no quick "all clear"; absence of evidence in a fast triage is not proof. Say what you checked.
- **Cloud and containers.** A container has no `cron` or `systemd` of its own; persistence hides in the image, the orchestrator, or the node. Snapshot the volume and collect from the node.

---

## Read the Output

Real output from the `lab/ir/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./triage.sh` — cron jobs
> ```text
> == cron jobs in /etc/cron.d ==
> total 12
> -rw-r--r-- 1 root root 201 Apr  8  2024 e2scrub_all
> -rw-r--r-- 1 root root 113 Dec 23 03:36 restic-backup
> -rw-r--r-- 1 root root  42 Dec 23 03:58 sysupdate
> ```
> > [!note]- What it means
> > Three cron files. `e2scrub_all` ships with the OS. `restic-backup` is the company's nightly backup, written when the server was built (03:36). `sysupdate` is the odd one: nobody deployed it, its name imitates a system job, and its timestamp (03:58) falls inside the intrusion window you found in the logs. That combination, unexpected, masquerading, and written at the wrong time, is what makes it a lead. Reading the file would show it runs the attacker's binary every five minutes.

> [!output] `./triage.sh` — root's authorized_keys
> ```text
> == root authorized_keys ==
> ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKYAmsG1Rx6+VT8ojDoTsnDlT86PQadPEROWTtjnjKdR backup@nas02
> ```
> > [!note]- What it means
> > An SSH key that lets its holder log in as root with no password. The comment `backup@nas02` is chosen to look like a backup system, but this is the same key the sudo log showed being planted during the intrusion. This is the attacker's spare key: even if you reset every password, they get back in as root until this line is removed. It is a top-priority eradication item, and a reason to check every account's `authorized_keys`, not just root's.

> [!output] `./triage.sh` — files written during the last day
> ```text
> /root/.ssh/authorized_keys
> /etc/cron.d/sysupdate
> /srv/share/projects/README-RESTORE.txt
> /srv/share/hr/README-RESTORE.txt
> /srv/share/finance/README-RESTORE.txt
> /srv/share/README-RESTORE.txt
>   (a timestomped file keeps an old mtime and hides from this: compare mtime with ctime, see timeline.py)
> ```
> > [!note]- What it means
> > A recently-written-files sweep ties the leads together: the backdoor key, the cron persistence, and ransom notes scattered through the share where the finance and HR files used to be. But read the warning line: this search is by modification time (mtime), which an attacker can set to any value. The planted `sysupdate` binary is not in this list because its mtime was faked to look old. That is exactly why the next note builds the timeline from change-time (ctime), which is much harder to forge.

> [!output] `./collect.sh` — a UAC collection, hashed
> ```text
> Artifacts collection completed in 100 seconds
> Output file created: '/tmp/uac-out/uac-files01-linux-20261223040403.tar.gz'
> 21862a385fc9481ed6bf8bec531e2b105755240f17360f8b9320ca5bd3d3c462  collection-20261223T040402Z.tar.gz
> collected to evidence/collection-20261223T040402Z.tar.gz
> ```
> > [!note]- What it means
> > One pass captured the whole triage set (logs, filesystem metadata, process and network state, persistence locations) into a single archive in about a minute and a half, and recorded its SHA-256. From here you analyse the archive, not the live host, so the scene is preserved and you never have to go back to files01. The hash is the chain-of-custody anchor from the previous note. The bodyfile inside this archive is what the timeline tool reads next.

---

## Self-Check Questions

> [!question]- 1. What is the difference between live response and dead-box forensics?
> Live response runs on the running system (fast, gets volatile data, touches the host); dead-box images the powered-off disk and analyses it offline (thorough, tamper-proof, slower).

> [!question]- 2. Why triage live before imaging disks?
> To quickly find which of many hosts are actually compromised, and to capture volatile evidence that power-off would destroy.

> [!question]- 3. Name four common Linux persistence locations.
> cron, `~/.ssh/authorized_keys`, systemd units/timers, new or elevated accounts (also shell startup files, `ld.so.preload`).

> [!question]- 4. What makes the lab's `sysupdate` cron entry suspicious?
> Nobody deployed it, its name imitates a system job, and it was written during the intrusion window.

> [!question]- 5. What is UAC?
> A dependency-free shell script that collects a standard set of triage artefacts from a live Unix host into one archive.

> [!question]- 6. Does UAC capture memory?
> No; memory needs a separate tool (AVML, LiME, WinPmem).

> [!question]- 7. What can a memory image and Volatility recover that the disk cannot?
> Hidden processes, network connections, injected code, command lines, and keys or files that exist only in RAM.

> [!question]- 8. Why can a recently-modified-files search miss a planted file?
> mtime can be forged (timestomping); search by ctime instead.

> [!question]- 9. Why hash the collection?
> To prove, later, that the evidence has not changed since it was collected.

> [!question]- 10. What does it mean if a quick triage finds nothing?
> Not "all clear": absence of evidence in a fast sweep is not proof the host is clean.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Live-response sweep (read-only) | `./triage.sh` |
| Collect evidence + hash | `./collect.sh` |
| List the collection's contents | `tar tzf evidence/collection-*.tar.gz` |
| Check a user's SSH keys | `cat ~USER/.ssh/authorized_keys` |
| Cron persistence | `ls -l /etc/cron.d /etc/cron.*; crontab -l -u USER` |
| New/elevated accounts | `awk -F: '$3==0' /etc/passwd; getent group sudo` |
| Memory image (Linux) | `avml memory.lime` then analyse with Volatility 3 |

---

## Connections

- **Parent:** [[S10 - Incident Response & Forensics]]
- **Previous:** [[Incident Response Lifecycle & First Response]]
- **Next:** [[Forensic Timelines & Artefacts]]
- **Related:** [[S07 - Endpoint Detection & Threat Hunting]], [[Available Memory - Disk]], [[12 - Booting Linux]]
