---
title: "ulimits"
parent: "[[16 - Containerization]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Ulimits (Resource Limits)"
tags: [devops, linux, ulimits, resource-limits, containers, cgroups, systemd]
category: Linux Roadmap
verified: 2026-12-17
---

# Ulimits (Resource Limits)

**Parent:** [[16 - Containerization]]

> [!info] Sub-Node
> **Ulimits** are the per-process ceilings the kernel enforces on a single process and everything it forks: how many files it can have open, how many processes a user can run, how much memory it can lock, whether it's allowed to dump core. They matter directly for containers — a `docker run` container is, under the hood, just a process with its own set of limits (plus cgroup limits on top), so "my app can't open more connections" or "container OOM-killed at a weirdly low number" very often traces back here, not to the application code.

---

## 1. Soft vs. Hard: the Two Numbers That Actually Matter

> [!model] Mental model: a soft limit you may raise, under a hard ceiling
> Each process has per-resource limits (open files, processes, core size, …) as two numbers: the **soft** limit that is enforced, and the **hard** ceiling up to which a normal user may raise the soft one. Limits are inherited by child processes and set at the start of a session: PAM reads `limits.conf` for logins, but services ignore that file and take theirs from the unit (`LimitNOFILE=`).

Every limit has two values:

| Limit | Who can raise it | Who can lower it |
| :--- | :--- | :--- |
| **Soft limit** | The current, enforced ceiling. Any process can lower its own soft limit at will | — |
| **Hard limit** | The absolute ceiling the soft limit can never cross | Only root can raise a hard limit |

```bash
ulimit -Sn        # current soft limit, open files
ulimit -Hn        # current hard limit, open files
ulimit -Sn 1024   # lower your own soft limit — always allowed
ulimit -Sn 100000 # raise it past the hard ceiling — fails even as root
```
Tested live in a root shell with soft and hard both at 20000: lowering the soft limit to 1024 worked immediately, but raising it to 100000 failed with `cannot modify limit: Invalid argument` — the hard limit is a real ceiling, not just a suggestion, even for root in the current shell. (Root can raise the **hard** limit itself, just not sail the soft limit past whatever hard limit is already set.)

> [!warning] This is where people get confused
> `ulimit -n 4096` in your **current shell** only ever affects that shell and whatever it forks afterward. It does nothing to a service already running, a login that already happened, or any process in a different session. Every limit is inherited at **fork time** and frozen into that process tree from then on.

**Practice:**

- [ ] Check your current soft and hard `nofile` limit with `ulimit -Sn` / `ulimit -Hn`

---

## 2. Proving the Limit Actually Bites

```bash
(
  ulimit -Sn 50                 # this subshell only
  python3 -c "
fds = []
for i in range(100):
    fds.append(open('/dev/null'))
"
)
```
Tested: with the soft limit set to 50 in a subshell, Python opened file descriptor **#47** before failing with `OSError: [Errno 24] Too many open files` — a handful below 50 because the shell, Python's own interpreter, and stdin/stdout/stderr were already consuming file descriptors out of that same budget. This is the exact failure mode behind the classic "too many open files" crash in a web server or database under load — the fix is almost never "there's a bug," it's "the process's `nofile` limit is too low for its real concurrency."

**Practice:**

- [ ] Deliberately lower a limit in a subshell and prove it bites (open files until it fails)

---

## 3. The Common Limits You'll Actually Touch

| `ulimit` flag | Meaning | Typical day-to-day relevance |
| :--- | :--- | :--- |
| `-n` (nofile) | Max open file descriptors | Web servers, databases, anything handling many connections |
| `-u` (nproc) | Max processes/threads for a user | Fork bombs, runaway thread pools, a user hitting a process ceiling |
| `-c` (core) | Max core dump file size | `0` disables core dumps (the default almost everywhere); set non-zero to actually get a crash dump for debugging |
| `-v` / `-m` | Max virtual/resident memory | Rarely tuned directly anymore — cgroups (see Section 5) are the modern way to cap memory |
| `-l` | Max memory a process can lock (mlock) | Databases and crypto software that lock pages to prevent swapping |
| `-t` | Max CPU time in seconds | Killing runaway compute jobs |

```bash
ulimit -a          # show every current limit at once
ulimit -c           # tested: 0 by default — core dumps are disabled
cat /proc/sys/kernel/core_pattern   # tested: "core" — where a dump would land if -c allowed it
```

---

## 4. Making Limits Persistent: `/etc/security/limits.conf`

A `ulimit` command only lasts for the current shell. To set a limit that applies every time a user logs in, runs `sudo`, or has a cron job fire, use `/etc/security/limits.conf` (or a drop-in file in `/etc/security/limits.d/`):

```
# /etc/security/limits.conf
# <domain>   <type>   <item>   <value>
alice        soft     nofile   4096
alice        hard     nofile   8192
@developers  soft     nproc    2048
*            soft     core     0
```

> [!failure] Tested gotcha: this file does nothing on its own
> `limits.conf` is only read by **PAM**, specifically the `pam_limits.so` module — and only during a PAM session open, which means **login, `su`, `sudo`, cron, and `at`**, not arbitrary already-running processes. Confirmed in this sandbox: `grep -rn pam_limits /etc/pam.d/` shows it wired into `sudo`, `cron`, `atd`, `runuser`, and `sudo-i`. A systemd service, by contrast, **ignores `limits.conf` entirely** — it gets its limits from the unit file instead (Section 5). This is the single most common reason "I set the limit in `limits.conf` but it's still not applying" — the process in question was never started through a PAM session that reads that file.

---

## 5. systemd Services: `LimitNOFILE=` in the Unit File

For anything started by `systemd` (which is most long-running services on a modern server), `limits.conf` is the wrong tool — set the limit directly in the unit:

```ini
# /etc/systemd/system/myapp.service
[Service]
ExecStart=/usr/bin/myapp
LimitNOFILE=65536
LimitNPROC=4096
LimitCORE=0
```
```bash
sudo systemctl daemon-reload
sudo systemctl restart myapp
systemctl show myapp -p LimitNOFILE     # confirm what's actually applied
```

> [!note] Not independently tested here
> This sandbox's PID 1 is not `systemd` (`systemctl is-system-running` reports `offline`, and `ps -p 1` shows a non-systemd process), so `LimitNOFILE=` on a live unit couldn't be exercised in this environment. The syntax above is standard and safe to rely on, but verify `systemctl show <unit> -p LimitNOFILE` on a real systemd host before trusting it blindly.

There's also a **system-wide default** for everything systemd manages, in `/etc/systemd/system.conf` (`DefaultLimitNOFILE=`, etc.) — this is the ceiling that matters when nobody set a per-unit limit, and it's a common silent cause of "why does every service on this box cap out at exactly 1024 file descriptors."

---

> [!lab] Lab `ulimit-nofile`: Raise the open-files limit for a user and a service
> Give the user `appsvc` a soft open-files limit of 4096 and a hard one of 8192 at login, in `/etc/security/limits.d/`. Then get the `ingest` service running: it needs 300 files open and its unit allows 128. Raise its limit to 4096 with a drop-in.
>
> ```bash
> lab setup ulimit-nofile
> lab shell
> lab check ulimit-nofile
> ```
>
> - [ ] Lab `ulimit-nofile` passed

**Practice:**

- [ ] Try to raise a soft limit above the hard limit and confirm it's refused
- [ ] Add a `limits.conf` entry for a test user and confirm it applies on `su - testuser` but not to an already-running process owned by that user
- [ ] Set `LimitNOFILE=` in a real systemd unit file (on a systemd host) and confirm with `systemctl show <unit> -p LimitNOFILE`

## 6. Containers: Where Ulimits Actually Bite Hardest

A container process gets limits from **two separate, stacked systems**, and conflating them is the single biggest source of confusion:

| Layer | What it controls | Set with |
| :--- | :--- | :--- |
| **ulimits** | Per-process limits: file descriptors, processes, core dump size | `docker run --ulimit nofile=65536:65536`, or the container runtime's own config |
| **cgroups** | Resource **accounting and throttling** for the whole container: CPU shares, memory ceiling (OOM-kill at the boundary), block I/O | `docker run --memory=512m --cpus=1.5`, or Kubernetes `resources.limits` |

```bash
docker run --ulimit nofile=65536:65536 --memory=512m myimage
```
A container hitting its **cgroup memory limit** gets OOM-killed by the kernel (`exit code 137`) — that's not a ulimit at all, it's the kernel enforcing the cgroup ceiling. A container's process hitting its **ulimit nofile** instead gets an ordinary `EMFILE`/"too many open files" error from the application itself, which it may or may not handle gracefully. When triaging "why did this container die," the exit code and the kernel log (`dmesg`, or `journalctl -k` on a systemd host) tell you which of the two actually fired — don't guess.

**Practice:**

- [ ] Run `docker run --ulimit nofile=200:200` against a small test image and trigger an `EMFILE` deliberately, then compare against a `--memory` limit triggering an OOM-kill (exit 137) instead

---

## 7. What You Will Stumble Upon at Work

- **A database or web server that works fine at low load and mysteriously drops connections under real traffic.** Almost always `nofile` too low for the process that actually handles the connections — check with `cat /proc/<pid>/limits`, not just `ulimit -a` in your own shell, since the running process may have inherited a different limit than your current login session.
- **"I raised the limit in `limits.conf` and it's still wrong."** The service was started by `systemd`, not by a PAM login session — fix the unit file's `Limit*=` instead (Section 5).
- **A container that dies under memory pressure with exit code 137.** That's the cgroup memory limit, not a ulimit — raise `--memory`, don't touch `--ulimit`.
- **`fork: retry: Resource temporarily unavailable` on a busy build server.** Almost always `nproc` too low for the number of parallel build/compile processes a user is allowed to spawn.
- **Core dumps "not working" for debugging a crash.** Check `ulimit -c` first (commonly `0` by default) before suspecting the application — tested here: default is 0, meaning crashes simply don't produce a dump file at all until explicitly enabled.

---

## 8. Advanced / Troubleshooting

- **Per-process inspection**: `cat /proc/<pid>/limits` shows the *actual* soft/hard limits a running process inherited — the only reliable way to check a limit on a process you didn't start yourself (your own shell's `ulimit -a` tells you nothing about another process's inherited limits).
- **`prlimit`**: can both read and, for some limits, change the limits of an already-running process without restarting it: `prlimit --pid 1234 --nofile=65536:65536`.
- **`nproc` vs. thread-heavy workloads**: `nproc` counts threads too, not just processes — a Java or Go service spawning hundreds of threads can hit a `nproc` ceiling that looks like a process-count problem but is really a threading one.
- **Why raising `nofile` very high isn't free**: each open file descriptor costs kernel memory; setting every service to `1048576` "just in case" is a common cargo-cult practice that wastes memory and can mask a real file-descriptor leak that should have been caught early.

---

## Connections
- **Parent Node:** [[16 - Containerization]]
- **Related Notes:** [[cgroups]], [[Podman]], [[Cron Jobs]], [[Monitoring]], [[07 - Process Management]], [[Backups]]
