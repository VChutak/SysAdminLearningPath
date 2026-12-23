---
title: "How EDR Works"
parent: "[[S07 - Endpoint Detection & Threat Hunting]]"
order: 1
status: sub-node
difficulty: hard
aliases:
  - "EDR"
  - "XDR"
  - "endpoint detection and response"
  - "eBPF sensor"
  - "process tree"
tags: [security, edr, ebpf, etw, endpoint, telemetry]
category: Security Roadmap
verified: 2026-12-22
---

# How EDR Works

**Parent:** [[S07 - Endpoint Detection & Threat Hunting]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> An EDR (endpoint detection and response) product is a sensor on every machine plus a service that stores and analyses what the sensors send. Antivirus asks "is this file bad?"; EDR records what every program did, so an analyst can ask afterwards "what happened here, and where else did it happen?". Knowing how the sensor collects its data tells you what it can prove, and where an attacker can slip past it.

> [!abstract] What you will be able to do after this note
> - Name the telemetry an EDR collects and the operating-system mechanisms it uses on Windows, Linux and macOS
> - Read the lab's eBPF sensor and explain each field it records
> - Reconstruct an intrusion from a process tree
> - List the sensor's blind spots, and the evasion techniques attackers use against EDR
> - Choose the right response action, in the right order, without destroying evidence

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA CySA+ (CS0-003)** | 1.x Endpoint monitoring tools, 2.x incident response: containment |
> | **Blue Team Level 1** | Incident response and security fundamentals: EDR |
> | **GIAC GCIH** | Incident handling: detection on hosts, evasion |

---

## 1. What an Endpoint Sees

> [!model] Mental model: a flight recorder, not a guard
> Antivirus is a guard at the door checking each visitor against a list of known criminals. EDR is the flight recorder: it writes down everything that happens in the cockpit, so that after an incident (or during one) you can replay it. It still blocks known-bad things, but its real value is the recording.

The common event types, on any platform:

| Event | Fields that matter | Example question it answers |
| :--- | :--- | :--- |
| Process start | PID, parent PID, user, program path, command line, hash, signer | What started PowerShell, and with which arguments? |
| Process end, module load | Loaded libraries and DLLs | Did `rundll32.exe` load a DLL from the user's Downloads folder? |
| File | Created, modified, renamed, deleted; path and hash | What dropped this file, and did anything run it? |
| Network | Process, local and remote address, port, direction | Which program opened the connection to 203.0.113.50? |
| Registry (Windows) | Key, value, data, process | What wrote the Run key? |
| Authentication | Logons, privilege use, `sudo` | Who logged on just before this happened? |
| Script content | PowerShell script blocks, AMSI buffers | What did the obfuscated script actually run? |

Every event carries the **process** that caused it. That is the difference from the logs in S05: a Windows Security log says a service was installed; the EDR says which process installed it, who started that process, and what the service did next.

**Practice:**
- [ ] Start the lab with `./up.sh` and read one line of `/var/log/edr/events.jsonl` on web01 (`docker exec web01 tail -n 3 /var/log/edr/events.jsonl`); name each field
- [ ] For each row of the table above, name the Sysmon event ID that records it (see [[PowerShell & Sysmon Logging]])

---

## 2. How a Sensor Collects

> [!model] Mental model: taps on the kernel's pipes
> Every program start, file write and connection passes through the kernel. A sensor registers to be told when that happens, at the point where the kernel does the work. The higher up (user space) it listens, the easier it is to fool; the lower (kernel), the harder to fool but the bigger the risk if the sensor itself crashes.

| Platform | Mechanisms |
| :--- | :--- |
| Windows | Kernel callbacks for process, thread and image load (`PsSetCreateProcessNotifyRoutineEx` and friends), object handle callbacks (who opens LSASS), registry callbacks, a file-system minifilter driver, and ETW providers including Microsoft-Windows-Threat-Intelligence, which only protected anti-malware processes may read. Older products also hooked `ntdll.dll` in every process |
| Linux | eBPF programs on tracepoints, kprobes and LSM hooks (Microsoft Defender for Endpoint, CrowdStrike, SentinelOne, Elastic, Falco and Tetragon all use it today), fanotify for file access, and the audit subsystem as the older fallback (see [[Auditd]]) |
| macOS | Apple's Endpoint Security framework: kernel extensions are no longer allowed, so every product uses the same user-space API |

The lab's sensor is the Linux model in under 80 lines: `lab/edr/image/sensor.bt`, a bpftrace script, and `edr-sensor`, a Python program that turns its output into JSON.

- `tracepoint:syscalls:sys_enter_execve` fires when any program asks the kernel to start a program. The script records the thread ID, PID, parent PID, user, the old name and the new program path, then reads up to 15 arguments one by one.
- `tracepoint:syscalls:sys_exit_execve` fires when the request finishes. Only a return value of 0 means the program actually started, so the Python side keeps only those. Without this, a shell searching `$PATH` logs a failed start for each directory it tries.
- `tracepoint:sock:inet_sock_set_state` fires when a TCP socket changes state. A change to SYN_SENT is an outgoing connection attempt; the script records the destination address and port.
- Every probe checks the PID namespace, so only web01's processes are recorded, not the host's or other containers'. Real products do the opposite: they record everything and tag container IDs.

Why tracepoints and not kprobes: tracepoints are a stable interface the kernel promises to keep, while kprobes attach to internal functions that change between kernel versions. Products that use kprobes ship per-kernel adjustments, and the lab's container could not use them at all.

**Practice:**
- [ ] Read `image/sensor.bt` and `image/edr-sensor`; explain why the arguments arrive as separate `ARG` lines tagged with a thread ID instead of one line
- [ ] On web01, run `bpftrace -l 'tracepoint:syscalls:sys_enter_exec*'` and find the second program-start system call the sensor does not watch (`execveat`); what would an attacker gain by using it?

---

## 3. From Events to Alerts: the Back End

> [!model] Mental model: the sensor is a microphone, the console is the listener
> A single event is rarely enough to say "attack". The back end listens to the whole conversation: it joins events into process trees, compares them with rules and models, groups related alerts into one incident and keeps the history so that a question asked today can be answered about last week.

What the back end (cloud or on-premises) does:

- **Stores** the telemetry, typically for 30 days to a year depending on licence. Retention decides how far back you can hunt.
- **Detects**: signatures and file reputation, behaviour rules ("Office starts a script interpreter that opens a network connection"), machine-learning models, and the vendor's threat intelligence. The lab's equivalent is `detect.py` with 12 rules.
- **Correlates**: builds process trees ("storylines"), joins in identity and network data (that is what XDR, extended detection and response, adds), and groups alerts into incidents.
- **Responds**: sends commands back to the sensors (section 6).

Prevention and detection are separate settings. Many companies run an EDR in detect-only ("audit") mode for weeks before switching on blocking, to find the business software it would break.

**Practice:**
- [ ] Run `python3 detect.py --since HH:MM:SS` after `./intrusion.sh` (use the time it prints) and count how many of the 17 alerts belong to the same incident
- [ ] Read one rule in `rules/` and say whether it is a signature, a behaviour rule or something else

---

## 4. Reading a Process Tree

> [!model] Mental model: a family tree with timestamps
> Every process has exactly one parent. Walk up from a suspicious process to find out how it got there (the entry point), and down to find out what it did (the impact). Both directions matter: up answers "how did they get in", down answers "what do we have to clean".

`tree.py TEXT` prints the ancestors and descendants of every program start whose command line contains TEXT. Following the lab's intrusion:

1. `sshd` accepted alice's password and started her shell, `bash -s`: a shell reading commands from standard input, which is how a script piped over SSH arrives.
2. That shell ran reconnaissance: `id`, `uname -a`, `sudo -n -l` (can I become root without a password?), `ss -tlnp`, `ps -ef`, and a `curl` that connected to 203.0.113.50:8443.
3. It then ran `sudo -n` with a variable `PUBKEY` holding an SSH key, which started `bash /dev/stdin` as root: the second stage, from the same pipe.
4. The root shell created every persistence mechanism in about 1.2 seconds (the next note takes them one by one).

Things to look for in any tree:

- **Parent-child pairs that do not belong**: a web server starting a shell, `services.exe` starting `cmd.exe`, Word starting PowerShell.
- **The "was:" chain**: a process can run `execve` several times without a new PID. `setsid`, then `nohup`, then `bash`, then a renamed copy of `sleep` all kept PID 325. A process list shows only the last one.
- **Speed**: humans type a command every few seconds; 15 commands in 1.2 seconds is a script.
- **The user column**: `uid 1001` (alice) becoming `root` exactly at `sudo`.

**Practice:**
- [ ] Run `python3 tree.py 'sudo -n PUBKEY'` and list every command the root shell ran, in order
- [ ] Run `python3 tree.py sshd --all` and find alice's login among the others

---

## 5. Blind Spots and Evasion

> [!model] Mental model: a camera has edges
> A camera sees only where it points, only while it is on, and only at its resolution. Attackers learn where the edges are. A good analyst knows them too, and writes "not visible to the sensor" in the case instead of "did not happen".

Blind spots the lab shows you:

| Blind spot | In the lab |
| :--- | :--- |
| Before the sensor started | `tree.py` prints "(started before the sensor or outside its view)" for alice's SSH session parent and for PID 1 |
| Truncation | bpftrace strings stop at 128 bytes; the SSH key in the `sudo` command line is cut. Products cap command lines too, often at a few kilobytes |
| Short-lived activity | osquery's `process_open_sockets` (hunt 11) shows no outgoing connections: each `curl` lasted a few milliseconds. Only the event stream caught them |
| Races | osquery file monitoring missed the creation of `kworkerd`: its directory was created a moment before and was not watched yet |
| Policy, not attack | `/dev/shm` is mounted `noexec` in the container, so the attack script used `/tmp/.ICE-unix` instead. Hardening changes what you will see |

Evasion attackers use against EDR:

- **Living off the land**: using `curl`, `bash`, PowerShell and other trusted programs, so there is no malware file to flag (see [[Threat Hunting Method & Living off the Land]]).
- **Masquerading**: `exec -a '[kworker/u8:3-events]'` gave a shell the name of a kernel thread. Kernel threads are never started with `execve`, so the sensor sees the trick for what it is.
- **Fileless and deleted binaries**: run from memory, or delete the program after starting it (`/tmp/.ICE-unix/.x` in the lab).
- **Direct system calls and unhooking**: skip the hooked functions in `ntdll.dll` (the Dumpert recording in S05 does exactly this to read LSASS). Kernel callbacks and ETW-TI still see it, which is why products moved there.
- **Killing or blinding the sensor**: stopping its service as admin, or loading a vulnerable signed driver to kill it from the kernel ("bring your own vulnerable driver", BYOVD). Tamper protection and Microsoft's vulnerable driver blocklist exist for this. A sensor that goes silent is itself an alert.
- **Working where there is no sensor**: unmanaged laptops, network appliances, hypervisors, and Linux servers where the EDR was never installed. Ransomware groups often encrypt ESXi hosts precisely because they have no EDR.

Kernel sensors also carry a risk of their own: in July 2024 a faulty content update to one vendor's Windows sensor crashed millions of machines at boot. Microsoft has since been working with vendors to let security products run outside the kernel.

**Practice:**
- [ ] Run hunt 11 (`./hunt.sh 11`), then `python3 detect.py | grep 007`; explain why one finds nothing and the other finds 45 connections
- [ ] Stop the sensor on web01 (`systemctl stop edr-sensor`), run `id`, start it again and confirm the `id` is missing from `tree.py id`; write the detection that would catch a stopped sensor

---

## 6. Response Actions

> [!model] Mental model: a fire door, not a demolition
> The first response is to stop the spread without destroying the building: isolate the machine so the attacker loses control but the evidence stays. Demolition (wiping, rebuilding) comes after you know how they got in, or they will walk back in through the same door.

What an EDR lets you do from the console:

| Action | Use it when | Watch out |
| :--- | :--- | :--- |
| Network isolation | Active attacker, C2 traffic, ransomware | The console keeps its connection; tell the owner first for production servers |
| Kill process, quarantine file | One clear malicious process or file | Persistence restarts it; kill after you have mapped the persistence |
| Live response shell | Collect files, memory or more data | Every command you run changes the machine; record what you ran |
| Collect a package | Event logs, memory, triage files for forensics | Before you clean or reboot; memory is lost on reboot |
| Block a hash, domain or address everywhere | Indicator confirmed | Attackers change hashes easily; block the behaviour too |

A safe order: isolate, collect volatile evidence (memory, running processes, connections), map every persistence mechanism, then remove them all at once and rotate the credentials the attacker held. Removing one mechanism at a time warns the attacker and lets the others restore it. Whether to rebuild instead of clean is covered in [[S10 - Incident Response & Forensics]].

**Practice:**
- [ ] Write the isolation step for web01 with the tools you have (an `nft` rule that allows only your SSH address), and the evidence you would collect before applying it
- [ ] Explain why killing PID 305 alone does not end the intrusion (hint: `/etc/cron.d/apt-compat-check`)

---

## 7. What You Will Stumble Upon at Work

- **Microsoft Defender for Endpoint, CrowdStrike Falcon, SentinelOne, Elastic Defend** in most job adverts. The ideas here carry over; the console and query language (KQL in Defender's advanced hunting) are learned on the job.
- **Exclusions** added years ago for performance ("exclude the backup folder", "exclude `C:\Tools`"): attackers look for them. Review them.
- **Linux servers without EDR**, or with it in detect-only mode because it once slowed a database. osquery, auditd and Sysmon for Linux fill gaps.
- **Sensor health dashboards**: machines that stopped reporting. Chase them; they are either broken or tampered with.
- **The EDR ticket that says "blocked, no action needed"**: check what started the blocked thing. The block stopped one attempt, not the attacker.
- **Sysadmins as responders**: in small companies the SOC (often an MDR provider) isolates the machine and the sysadmin does the rest.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 tree.py 'kworker/u8:3'`
> ```text
> Ancestry (oldest first):
> 1  (started before the sensor or outside its view)
>   └─ 305  23:38:59.071  root     [kworker/u8:3-events] -c while :; do curl -s -m 3 -o /dev/null http://203.0.113.50:8443/b; sleep 20; done   <== match
>         was: /proc/self/fd/8  ->  /var/tmp/.font-unix/kworkerd
> Started by it:
>   └─ 307  23:38:59.072  root     curl -s -m 3 -o /dev/null http://203.0.113.50:8443/b
>        ↳ connect 203.0.113.50:8443  23:38:59.076
>   └─ 310  23:38:59.077  root     sleep 20
>      (44 times in all: curl -s -m 3 -o /dev/null http://203.0.113.50:8443/b)
> ```
> > [!note]- What it means
> > A process named like a kernel thread, but kernel threads have no command line and are never started with `execve`. Its parent is PID 1 (systemd), and the "was:" chain shows systemd started `/var/tmp/.font-unix/kworkerd`, a script in a hidden directory, which then renamed itself with `exec -a`. It is a beacon: every 20 seconds `curl` contacts 203.0.113.50 on port 8443. Started by systemd means a service, so a unit file must exist.

> [!output] `python3 tree.py 'sudo -n PUBKEY'` (start of the output)
> ```text
>   └─ 244  23:38:58.835  uid 1001 bash -s
>     └─ 259  23:38:58.862  uid 1001 sudo -n PUBKEY=ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOS0s7BXqTK3BAoWPKfWc61RjMD9HavER9s+8WzdsGnp ansible@deploy   <== match
> Started by it:
>   └─ 260  23:38:58.865  root     bash /dev/stdin
>     └─ 261  23:38:58.867  root     mkdir -p /var/tmp/.font-unix
>     └─ 285  23:38:58.957  root     systemctl enable --now networkd-dispatcher-helper.service
>     └─ 309  23:38:59.074  root     useradd -o -u 0 -g 0 -M -d /root -s /bin/bash -c systemd Network Helper systemd-netd
> ```
> > [!note]- What it means
> > alice's shell (user 1001) ran `sudo` without a password prompt (`-n`) and the child runs as root: alice has passwordless sudo, so her stolen password was enough for full control. The root shell reads its commands from standard input, so no script file was left on disk. The key comment is cut at "ansible@deploy": the sensor's 128-byte limit. The children are the persistence: a service enabled and started, and a second account with UID 0.

> [!output] `./hunt.sh 11` and then `python3 detect.py | head -2`
> ```text
> == 11-outbound-connections: Processes with open connections to addresses outside this machine.
> (no rows)
>
> 23:38:58.854  low      edr-lnx-007  Outgoing connection to a public address on an unusual port  (x45)
>               T1571                curl -> 203.0.113.50:8443
> ```
> > [!note]- What it means
> > osquery looks at the connections open at the moment of the query. Each `curl` lives a few milliseconds every 20 seconds, so a snapshot almost never catches one. The eBPF sensor records every connection attempt as it happens and saw 45. Point-in-time queries are good for state (files, accounts, units); activity needs an event stream.

> [!output] `python3 tree.py 'sudo -n -l'`
> ```text
> Ancestry (oldest first):
> 243  (started before the sensor or outside its view)
>   └─ 244  23:38:58.835  uid 1001 bash -s
>         was: /bin/bash
>     └─ 249  23:38:58.840  uid 1001 sudo -n -l   <== match
> Started by it:
> ```
> > [!note]- What it means
> > `sudo -n -l` lists what the user may run with sudo, without asking for a password: an attacker checking whether the account can become root. Nothing below it because `sudo -l` only prints. Parent 243 is the SSH session process, which the sensor never saw start (it forks without calling `execve`), so the tree stops there: use the SSH log to continue upwards.

---

## Self-Check Questions

> [!question]- 1. What does EDR record that antivirus does not?
> The activity of every process (starts, files, connections, registry), linked by parent and child, so that an incident can be reconstructed and searched for elsewhere.

> [!question]- 2. Name two Windows and two Linux mechanisms sensors use to collect events.
> Windows: kernel callbacks, ETW (including the Threat-Intelligence provider), minifilter drivers. Linux: eBPF, fanotify, the audit subsystem.

> [!question]- 3. Why does the lab sensor watch both the start and the end of `execve`?
> Only a successful return means a program started; failed attempts (a shell searching `$PATH`) would otherwise be logged as starts.

> [!question]- 4. How can a process name that looks like a kernel thread be spotted?
> Kernel threads have no program file and no command line and are never started with `execve`; a program start whose name begins with `[` is a disguise.

> [!question]- 5. What does a "was:" chain in a process tree show?
> One PID that ran several programs in turn with `execve`; a process list shows only the last.

> [!question]- 6. Why did osquery's connection hunt find nothing while the sensor found 45 connections?
> osquery shows the connections open at query time; the sensor records every connection as it happens, and each `curl` was too short to be caught by a snapshot.

> [!question]- 7. What is BYOVD?
> Bring your own vulnerable driver: loading a legitimate, signed but vulnerable driver to run code in the kernel, often to kill the EDR.

> [!question]- 8. What should you write in a case when the sensor could not have seen something?
> That it was not visible to the sensor (and why), not that it did not happen.

> [!question]- 9. Why isolate before killing processes or deleting files?
> Isolation stops the attacker without destroying evidence; killing first loses memory and process state, and persistence may restart the process.

> [!question]- 10. Why remove all persistence at once?
> Removing it piece by piece warns the attacker, and the remaining mechanisms can restore the removed ones.

---

## Quick Cheat Sheet

| Goal | Command or fact |
| :--- | :--- |
| Start, attack, compare | `./up.sh`, `./intrusion.sh`, `./snapshot.sh after && python3 diff.py out/baseline.json out/after.json` |
| Process tree | `python3 tree.py TEXT` (`--all` for every match) |
| Raw sensor events | `docker exec web01 tail -f /var/log/edr/events.jsonl` |
| Rules over telemetry | `python3 detect.py --since HH:MM:SS` |
| Linux collection | eBPF (tracepoints, kprobes, LSM), fanotify, audit |
| Windows collection | kernel callbacks, ETW and ETW-TI, minifilter |
| Response order | isolate, collect, map persistence, remove all, rotate credentials, decide on rebuild |

---

## Connections

- **Parent:** [[S07 - Endpoint Detection & Threat Hunting]]
- **Next:** [[Hunting Persistence on Linux & Windows]]
- **Related:** [[07 - Process Management]], [[Auditd]], [[Diagnosing System Issues]], [[PowerShell & Sysmon Logging]], [[Defender, ASR & Application Control]], [[Alert Triage & Investigation]]
