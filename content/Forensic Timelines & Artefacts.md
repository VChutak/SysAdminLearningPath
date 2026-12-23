---
title: "Forensic Timelines & Artefacts"
parent: "[[S10 - Incident Response & Forensics]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "forensic timeline"
  - "super timeline"
  - "MACB timestamps"
  - "timestomping"
  - "central logging"
tags: [security, incident-response, forensics, timeline, timestamps, logs]
category: Security Roadmap
verified: 2026-12-23
---

# Forensic Timelines & Artefacts

**Parent:** [[S10 - Incident Response & Forensics]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Separate findings (a login here, an odd cron entry there) become an incident when you put them in order. A timeline is the backbone of every investigation: it turns scattered artefacts into a story with a beginning, and it answers the questions management will ask, when did they get in, what did they touch, and is it still happening. This note builds one timeline for the files01 incident from two sources that survive a tampered host: the central logs and the filesystem's own timestamps.

> [!abstract] What you will be able to do after this note
> - Explain file timestamps (MACB: modify, access, change, birth) and which ones an attacker can forge
> - Spot timestomping by comparing mtime with ctime
> - Build a combined timeline from logs and filesystem metadata, and read the story in it
> - Understand why forwarding logs off the host is what makes an investigation possible
> - Use the proxy log to find data leaving

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.2 forensics (timelines, artefacts), 4.4 log data in investigations |
> | **CompTIA CySA+ (CS0-003)** | 1.3 analysing logs and host artefacts, 3.2 incident timelines |
> | **GIAC GCFA** | Filesystem timeline analysis (later) |

---

## 1. Timestamps: MACB

> [!model] Mental model: four clocks on every file
> Every file carries four little clocks, each reset by a different kind of event. Read together they say when a file was born, last read, last written and last meddled with. An attacker can wind some of them back, but not all.

On a Linux filesystem (ext4, xfs) every file has four timestamps, often called MACB:

- **M, modify (mtime)**: last time the file's *contents* changed.
- **A, access (atime)**: last time it was *read* (often disabled for performance, so unreliable).
- **C, change (ctime)**: last time the file's *metadata* changed (permissions, owner, name, link count) — and this also updates whenever the contents change.
- **B, birth (crtime)**: when the file was *created* (newer filesystems only).

The key fact for forensics: **mtime and atime can be set to anything** with `touch` (or the `utimensat` system call), but **ctime cannot be set directly** — the kernel updates it to "now" whenever metadata changes, including when you forge the other times. So when mtime says one thing and ctime says another, ctime is almost always the truth.

**Practice:**
- [ ] On a test file, run `touch -d '2020-01-01' file`, then `stat file`, and see which timestamps changed and which did not
- [ ] Explain why ctime is harder to forge than mtime

---

## 2. Detecting Timestomping

> [!model] Mental model: a backdated letter with today's postmark
> Someone types "1st January" at the top of a letter, but the post office stamps the day it was actually sent. The body date is forged; the postmark is not. mtime is the body date; ctime is the postmark.

**Timestomping** (MITRE ATT&CK T1070.006) is when an attacker sets a planted file's mtime to look old, so it blends in and hides from "recently changed" searches. The lab's `sysupdate` binary is timestomped: its mtime is set to match `/usr/bin/ls`, a normal system binary, so a `find -mtime` sweep walks right past it.

You catch it by comparing timestamps. The UAC bodyfile records all four, and `timeline.py` reads them. A file whose **ctime is recent but whose mtime is old** was almost certainly timestomped: the contents were written recently (which the attacker hid by resetting mtime) but changing the file updated ctime, which they could not reset. This is why the recently-written-files search in the previous note carried a warning, and why the timeline, built on ctime, catches what that search missed.

**Practice:**
- [ ] Run `python3 timeline.py --grep sysupdate` and compare `sysupdate`'s mtime and ctime
- [ ] Explain why an attacker who timestomps mtime cannot also hide the change in ctime

---

## 3. Building a Super-Timeline

> [!model] Mental model: merging two witnesses' diaries
> One witness kept a diary of who came and went (the logs); another noted when each room was disturbed (the filesystem). Lay both on one line, in time order, and the story writes itself.

A **super-timeline** merges every time-stamped source into one ordered list. The classic tool is Plaso (`log2timeline`), which ingests dozens of artefact types; `timeline.py` is a small version that merges the two richest sources here:

- **The central logs** (auth, sudo, cron): who did what, to the second, from where.
- **The filesystem metadata** (the UAC bodyfile): when each file was created and changed.

Merged and sorted, the lab's story reads top to bottom: a failed login, then a successful one from the VPN address, then — within the same window — the appearance of the cron entry, the root SSH key, and the ransom notes. Each source alone is a fragment; together they are a narrative with a cause (the login) and effects (the artefacts).

Real timelines are huge, so you narrow by window (`--from`/`--to`) and by text (`--grep`), anchoring on something you already know (the login time) and expanding outward. The lab compresses one night into seconds, so events share a second; on a real host the gaps between stages are part of the evidence (how long were they in before they acted?).

Real incidents mix sources that write time differently: a web log with an offset, syslog with no year and no zone, a firewall in UTC, a cloud audit log in JSON. The builder below puts the sample's lines into one UTC order. Tick "sort by the clock as written" to see the story fall apart when time zones are ignored, and look at the gap after the sudo line.

```explore timeline
```

**Practice:**
- [ ] Run `python3 timeline.py --from 03:58 --to 04:02` and narrate the incident from it in your own words
- [ ] Re-run with `--logs-only` and list what you lose without the filesystem half

---

## 4. Why the Logs Were There to Read

> [!model] Mental model: the shop's safe, off-site
> A thief can empty the till and smash the shop's camera, but not the recording already uploaded to head office. Logs sent off the host are that off-site recording.

An attacker with root can edit or delete local logs, blank the shell history, and rotate the journal away. The single most important defensive decision for any future investigation is made long before the incident: **forward logs to a separate host** (and, in the cloud, to a service the workload account cannot modify). Then the evidence survives on the log host even if the local copies are gone.

In the lab, files01 forwards every line to `loghost` over TCP with a disk queue, so the auth, sudo and cron evidence this whole investigation rests on sits on a machine the attacker never touched. The same logs on files01 could have been wiped and the case would still stand. This is the forensic payoff of [[Centralized Logging]] and [[System Logging]]; the detection payoff is [[S05 - SIEM & Detection Engineering]].

**Practice:**
- [ ] List the sources in this lab that live off files01 (log host, proxy, backup server) and what each proves
- [ ] For a host you run, say where its logs go and whether an attacker with root could erase them

---

## 5. The Network Story: the Proxy Log

> [!model] Mental model: the mailroom's outgoing register
> Every parcel that leaves the building is logged at the mailroom: when, to whom, how big. A parcel to an address nobody recognises is worth a second look.

Hosts rarely reach the internet directly in a managed network; they go through a proxy, which logs every outbound request. For an investigation that log answers "did anything leave, and to where?". You look for requests to unfamiliar destinations, unusual volumes, or odd timing. In the lab, the proxy log has one request from files01 to `sync.example.net`, a host that is part of no normal workflow — the thread to pull for possible data exfiltration. (In this lab it is a single benign request standing in for that signal; on a real case you would correlate its size and timing with what was taken.)

The proxy log is also off-host evidence: it sits on the proxy, not on files01, so it survives too. Combined with the filesystem timeline (which files were read or packaged) and the logs (who was logged in), it completes the picture of what the attacker did.

**Practice:**
- [ ] Read `logs/proxy/access.log` and identify the request that does not belong, with the field that gives it away
- [ ] List three things a proxy log shows that a host's own logs may not

---

## 6. What You Will Stumble Upon at Work

- **No birth time.** Older filesystems and some tools do not expose crtime; you work with M, A and C. Different filesystems and operating systems record timestamps differently, so know your target.
- **Timezones.** Logs in local time, filesystem in UTC, a laptop that travelled: normalise everything to UTC before you merge, or the timeline lies.
- **atime is usually useless.** Most systems mount with `relatime` or `noatime`, so "last read" is not recorded. Do not build a case on atime.
- **Plaso output is enormous.** A real super-timeline has millions of rows; you live by filtering and by anchoring on known events, exactly as the lab's `--from`/`--grep` teach.
- **Anti-forensics beyond timestomps.** Log wiping, history clearing, and secure deletion all happen; off-host logs and ctime are your insurance against them.

---

## Read the Output

Real output from the `lab/ir/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 timeline.py --from 03:58 --to 04:02` (the incident, trimmed)
> ```text
> 2026-12-23 03:58:36  [log ] sshd: sshd[183]: Failed password for dave from 10.79.0.200 port 43912 ssh2
> 2026-12-23 03:58:38  [fs c] /etc/cron.d/sysupdate
> 2026-12-23 03:58:38  [fs c] /root/.ssh/authorized_keys
> 2026-12-23 03:58:38  [fs c] /usr/local/bin/sysupdate
> 2026-12-23 03:58:38  [log ] sshd: sshd[185]: Accepted password for dave from 10.79.0.200 port 54562 ssh2
> 2026-12-23 03:58:38  [log ] sudo: sudo:     dave : PWD=/home/dave ; USER=root ; COMMAND=/usr/bin/env 'PUBKEY=ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKYAmsG1R
> ```
> > [!note]- What it means
> > Two sources on one line tell the whole story. `[log ]` rows come from the central logs, `[fs c]` rows are ctime changes from the collected filesystem metadata. The failed then successful login from 10.79.0.200, the sudo to root, and the creation of the cron entry, the root key and the planted binary all sit together. The filesystem rows show at whole seconds (the bodyfile's resolution) while the logs carry sub-second times; the lab also compresses one night into seconds, so everything lands in 03:58:38. On a real host the stages would be spread out, and that spread is itself evidence.

> [!output] `python3 timeline.py --grep sysupdate` — the timestomp
> ```text
> /usr/local/bin/sysupdate
>   mtime 2026-08-25 15:09   ctime 2026-12-23 03:58
> /usr/bin/ls
>   mtime 2026-08-25 15:09   ctime 2026-12-17 12:21
> ```
> > [!note]- What it means
> > The planted `sysupdate` has an mtime of 2026-08-25, copied from `/usr/bin/ls` to look like an old system file, which is why the mtime-based "recently changed" search missed it. But its ctime is 2026-12-23 03:58 — the intrusion window — because changing the file updated the change-time, which the attacker cannot set. mtime old, ctime recent: the signature of timestomping. The ctime, not the forged mtime, places the file firmly in the incident.

> [!output] The evidence that lives off the host: the log host's files
> ```text
> $ ls logs/loghost/files01/
> (cron).log CRON.log cron.log dbus-daemon.log kernel.log restic-backup.log rsyslogd.log sshd.log sudo.log systemd-sysctl.log systemd.log 
> $ wc -l logs/loghost/files01/sshd.log
>      9 logs/loghost/files01/sshd.log
> ```
> > [!note]- What it means
> > These files are on the log host, one per program, holding files01's logs. Everything the investigation relied on — the logins in `sshd.log`, the privilege escalation in `sudo.log`, the persistence in `cron.log` — is here, on a machine the attacker never had. Had they wiped `/var/log` on files01, this copy would still stand. The whole case depends on a decision made before the incident: forward the logs. The nine lines in `sshd.log` are small because the lab is small; the principle scales to millions.

> [!output] `logs/proxy/access.log` — the outbound request
> ```text
> 2026-12-23T03:58:38 10.79.0.10 GET http://sync.example.net/ 200 131 224 "Wget/1.21"
> ```
> > [!note]- What it means
> > The proxy logged files01 (10.79.0.10) making a request to `sync.example.net`, a host in no normal workflow, with a scripted user agent (`Wget/1.21`), during the intrusion window. On a real case this is the lead for data exfiltration: you would correlate the bytes and timing with the files that went missing, and check whether other hosts talked to the same destination. It is also off-host evidence — it sits on the proxy, so it survives anything done to files01 — and the kind of signal a proxy shows that the host's own logs never would.

---

## Self-Check Questions

> [!question]- 1. What do MACB stand for?
> Modify (contents), Access (read), Change (metadata), Birth (creation).

> [!question]- 2. Which timestamps can an attacker forge, and which not?
> mtime and atime can be set with `touch`; ctime cannot be set directly (the kernel updates it).

> [!question]- 3. How do you detect timestomping?
> A file with a recent ctime but an old mtime: the contents changed recently but the mtime was reset.

> [!question]- 4. Why did the lab's `sysupdate` evade an mtime search but not the timeline?
> Its mtime was faked old; the timeline uses ctime, which still showed the intrusion window.

> [!question]- 5. What is a super-timeline?
> A single time-ordered merge of every time-stamped source (logs, filesystem, and more).

> [!question]- 6. Why merge logs with filesystem metadata?
> The logs give who and from where; the filesystem gives what changed and when; together they tell the story.

> [!question]- 7. What makes an investigation possible even after an attacker wipes local logs?
> Logs forwarded to a separate host (or an immutable cloud log store) survive.

> [!question]- 8. What does the proxy log answer that host logs may not?
> Whether data left and to where: outbound requests, destinations, sizes and timing.

> [!question]- 9. Why normalise times to UTC before building a timeline?
> Sources use different zones; mixing them puts events in the wrong order.

> [!question]- 10. Why is atime usually unreliable?
> Most systems mount with relatime/noatime, so last-read time is not recorded.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| All four timestamps of a file | `stat FILE` |
| Build the timeline | `python3 timeline.py --from HH:MM --to HH:MM` |
| Find a file across sources | `python3 timeline.py --grep NAME` |
| Logs only | `python3 timeline.py --logs-only` |
| Spot a timestomp | compare mtime and ctime; recent ctime + old mtime = suspicious |
| Full super-timeline (real tool) | `log2timeline.py out.plaso IMAGE` then `psort.py` |
| Outbound requests | read the proxy access log |

---

## Connections

- **Parent:** [[S10 - Incident Response & Forensics]]
- **Previous:** [[Live Response & Evidence Collection]]
- **Next:** [[Containment, Eradication & Recovery]]
- **Related:** [[Centralized Logging]], [[System Logging]], [[S05 - SIEM & Detection Engineering]], [[Web Attacks in Logs & the OWASP Top 10]]
