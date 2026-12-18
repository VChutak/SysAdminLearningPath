---
title: "sar, sysstat & tuned"
parent: "[[20 - Monitoring & Observability]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Sysstat and Tuning"
  - "sar"
  - "sysstat"
  - "tuned"
tags: [devops, linux, performance, sysstat, sar, tuned, monitoring, rhcsa]
category: Linux Roadmap
verified: 2026-12-14
---

# sar, sysstat & tuned

**Parent:** [[20 - Monitoring & Observability]]

> [!info] Sub-Node
> [[Analyzing Disk Performance]] already covers `iostat`/`iotop`/`pidstat`/`fio` for disk-specific performance work. This note covers two related but distinct things: **`sysstat`**, the package providing `sar` and its siblings — tools for collecting and reviewing *historical* system performance data, not just a live snapshot — and **`tuned`**, RHEL's profile-based system for actually *changing* system behavior to optimize for a specific workload. The first answers "what was happening on this system an hour ago, a day ago, last week?"; the second answers "how do I make this system behave differently going forward?"

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Manage tuning profiles** (`tuned-adm`), under "Operate running systems". `sar` itself is not named |
> | **CompTIA Linux+ (XK0-006)** | **5.1** Monitoring; **5.5** Performance issues. Topics: Troubleshooting: historical performance data (`sar`, `iostat`, `vmstat`) |
> | **LPIC-1 (v5.0)** | Not tested: `sar` and resource measurement are LPIC-2 (200.1) |
> | **LFCS** | Essential Commands: Monitor and troubleshoot system performance and services |

---

## 1. The Problem `sar` Solves That `top`/`iostat` Don't

> [!model] Mental model: a flight recorder for performance, and a set of preset tunings
> `top` and `iostat` show now; `sar` shows **last Tuesday at 03:00**. sysstat's collector samples CPU, memory, disk and network on a timer and keeps daily files, so you can look back at a problem that already ended. `tuned` works the other way round: it applies a **profile** of kernel and power settings (throughput, latency, virtual guest) to change how the system behaves, not just observe it.

`top`, `iostat`, `vmstat` — all the live-monitoring tools covered elsewhere in this roadmap — share one fundamental limitation: they only show **what's happening right now**. If a server had a CPU spike or memory exhaustion event at 3am and a ticket arrives the next morning, none of those tools can answer "what was happening at 3am," because that moment has already passed and nothing was watching.

**`sar` (System Activity Reporter)**, part of the **`sysstat`** package, solves exactly this by running continuously in the background, recording system activity at regular intervals (every 10 minutes, by default), and retaining that history — so a question about *any point in the recent past* can actually be answered after the fact, not just observed live.

```bash
systemctl status sysstat          # the background collection service
sar -u 1 5                         # CPU usage, live: 5 samples, 1 second apart (same live-mode usefulness as top)
sar -u -f /var/log/sa/sa15         # CPU usage from a SPECIFIC PAST DAY'S recorded history (the 15th of the month)
```

> [!tip] `sar`'s real value is entirely in that second command
> Anyone can watch live CPU usage with `top`. The actual, distinctive value `sar` brings to day-to-day troubleshooting is answering "what was CPU/memory/disk/network doing three hours ago, on a specific day, without me having had `top` open and watching it at that exact moment" — this after-the-fact historical query capability is the entire reason this tool exists and is worth learning separately from the live-monitoring tools already covered elsewhere.

**Practice:**

- [ ] Run `sar -u`, `sar -r`, and `sar -d` live and interpret each subsystem's key columns
- [ ] Pull a full day's historical CPU report with `sar -u -f /var/log/sa/saDD` for a past day and identify the busiest hour

---

## 2. How the Data Actually Gets Collected

On RHEL 8, 9 and 10 and current Ubuntu, two **systemd timers** shipped with `sysstat` do the work (older systems used `/etc/cron.d/sysstat` with the same schedule):

```bash
systemctl list-timers 'sysstat*'
systemctl cat sysstat-collect.timer      # OnCalendar=*:00/10  -> sa1 every 10 minutes
systemctl cat sysstat-summary.timer      # OnCalendar=00:07:00 -> sa2 daily summary
sudo systemctl enable --now sysstat      # RHEL: enables collection and both timers
```
- **Ubuntu:** collection is **off** after install (`ENABLED="false"` in `/etc/default/sysstat`); set it to `true` (or `dpkg-reconfigure sysstat`), then enable `sysstat`. Data goes to `/var/log/sysstat/` instead of `/var/log/sa/`.
- **`sa1`** runs every 10 minutes and appends a snapshot of current activity to that day's binary data file, stored under `/var/log/sa/saDD` (where `DD` is the day of the month).
- **`sa2`** runs once daily, generating a human-readable summary report from that day's accumulated binary data.

This is directly the same background-scheduled-task pattern already seen repeatedly across this roadmap — [[Patch Management]]'s `dnf-automatic` timers, [[TLS Certificates|TLS Certificates (openssl, certbot)]]'s Certbot renewal timer — a quiet, unattended, periodic job doing its job with nobody watching, until the data it's been quietly collecting becomes exactly what's needed during an actual investigation.

> [!warning] Retention is limited by default
> `/etc/sysstat/sysstat` (or `/etc/sysconfig/sysstat` on some RHEL versions) controls `HISTORY`, the number of days of data kept before old files are rotated out — the out-of-the-box default is commonly just a week or so. For any system where "what happened last month" might genuinely need answering later, increasing this retention window is a real, common first configuration change worth making proactively, not after the data needed has already been rotated away.

**Practice:**

- [ ] Confirm `sysstat` is installed and its collection cron job/timer is active, then inspect `/var/log/sa/` for today's accumulated data file

---

## 3. Reading Real `sar` Output

```bash
sar -u 1 3
```
```
Linux 6.8.0-1-amd64    12/07/2026     _x86_64_    (4 CPU)

02:15:01 PM     CPU     %user     %nice   %system   %iowait    %steal     %idle
02:15:02 PM     all      12.50      0.00      3.25      0.75      0.00     83.50
02:15:03 PM     all      10.00      0.00      2.75      1.00      0.00     86.25
02:15:04 PM     all      11.25      0.00      3.00      0.50      0.00     85.25
Average:        all      11.25      0.00      3.00      0.75      0.00     84.75
```
| Column | Meaning |
| :--- | :--- |
| `%user` | CPU time spent running normal user-space processes |
| `%system` | CPU time spent in the kernel itself (handling system calls, interrupts) |
| `%iowait` | CPU sitting idle specifically because it's waiting on disk I/O to complete — a high value here points at a storage bottleneck, not a CPU one, directly relevant to the diagnostic approach in [[Analyzing Disk Performance]] |
| `%steal` | Only meaningful on a **virtual machine** — CPU time this VM wanted but was denied because the physical host's CPU was given to a different VM instead; a high value here is evidence of noisy-neighbor contention on a shared hypervisor, not a problem inside this VM at all |
| `%idle` | Genuinely idle, nothing to do |

Beyond `-u` (CPU), `sar` covers nearly every subsystem with its own flag: `-r` (memory), `-d` (disk, per-device), `-n DEV` (network, per-interface), `-q` (load average and run queue length), `-W` (swapping activity) — one consistent tool and output format across all of them, rather than a different separate utility for every subsystem.

---

## 4. `tuned` — Changing System Behavior, Not Just Observing It

Where `sar` is purely observational, **`tuned`** is RHEL's mechanism for actually *applying* a coordinated set of performance-related settings (CPU governor behavior, disk I/O scheduler, power-saving aggressiveness, kernel parameters) as a single named **profile**, rather than tuning dozens of individual `sysctl`/kernel/power settings by hand one at a time.

```bash
systemctl status tuned
tuned-adm list                 # show all available profiles
tuned-adm active                # show which profile is currently applied
tuned-adm profile throughput-performance   # switch to a specific profile
```

| Profile | Optimized for |
| :--- | :--- |
| `balanced` | Middle ground between performance and power; the usual default on desktops and laptops |
| `throughput-performance` | Maximum throughput for I/O and network-heavy server workloads, at the cost of some power efficiency |
| `latency-performance` | Minimizing latency specifically — common for systems where consistent, predictable response time matters more than raw throughput |
| `virtual-guest` | Tuned specifically for a system running *as* a VM |
| `virtual-host` | Tuned specifically for a system running *as* a KVM hypervisor host (see [[22 - Cloud & Virtualization]]) |
| `powersave` | Prioritizes power efficiency over raw performance — relevant on laptops, less so on most servers |

There is no single default profile: at install, `tuned` applies what `tuned-adm recommend` returns (typically `virtual-guest` on a VM, `throughput-performance` on bare-metal servers, `balanced` on laptops and desktops). Shipped profiles live in `/usr/lib/tuned/` (newer tuned releases use `/usr/lib/tuned/profiles/`); `virtual-guest`, for example, is just `include=throughput-performance` plus `vm.dirty_ratio = 30` and `vm.swappiness = 30` (read from the installed package).

> [!example] RHCSA (RHEL 10): "Manage tuning profiles"
> ```bash
> dnf install -y tuned                 # normally already installed
> systemctl enable --now tuned
> tuned-adm recommend                  # the profile tuned suggests for this machine
> tuned-adm profile virtual-guest      # apply it (persists across reboots)
> tuned-adm active                     # Current active profile: virtual-guest
> tuned-adm verify                     # are the profile's settings really in place?
> tuned-adm off                        # stop tuning (only if asked)
> ```
> The task usually says "set the recommended profile": run `recommend` and apply exactly that name. Workstation installs of RHEL 10 add `tuned-ppd`, which lets the desktop power-profile switch drive tuned.

> [!note] One command replaces a long list of manual tweaks
> Before `tuned` existed, achieving the same effect meant manually editing multiple separate files — CPU frequency governor settings, I/O scheduler selection per block device, several individual `sysctl` values — and keeping all of them consistent and correctly applied after every reboot. `tuned-adm profile <name>` applies a whole coordinated, tested bundle of these settings in one command, and keeps them applied automatically going forward via its own running service, rather than relying on a startup script to reapply loose, manually-tracked settings every boot.

**Practice:**

- [ ] List available `tuned` profiles, check which is currently active, and switch to a different one

---

## 5. Custom and Layered Profiles

A built-in profile doesn't have to be used exactly as shipped — `tuned` supports creating a **custom profile** that inherits from an existing one and overrides just a few specific values, the same "start from a sane default, override only what's genuinely different for this specific system" philosophy seen elsewhere in this roadmap (such as [[CIS Baselines & OpenSCAP]]'s tailored profiles for compliance scanning).

```ini
# /etc/tuned/my-custom-profile/tuned.conf
[main]
include=throughput-performance

[sysctl]
vm.swappiness=10
```
```bash
tuned-adm profile my-custom-profile
```
This is the standard, expected real-world pattern for production tuning — start from whichever built-in profile is conceptually closest to the actual workload, then layer only the specific, deliberate overrides a particular application genuinely needs, rather than either accepting a generic default wholesale or hand-building an entire tuning profile completely from scratch.

---

> [!lab] Lab `sar-read`: Read a day of sar history, and turn collection on
> From yesterday's `sar -u` in `/root/sar-cpu.txt`, write in `/root/answers/sar.txt` the busiest hour (`%user` + `%system`), the hour with the most `%iowait`, and the day's average `%idle`. Then turn sysstat collection on so today's data file appears. Last, write a tuned profile `/etc/tuned/web-tuned/tuned.conf` that includes `throughput-performance` and sets `net.core.somaxconn=4096`. Don't activate it here: a container shares the host's kernel. Activate it on a VM.
>
> ```bash
> lab setup sar-read
> lab shell
> lab check sar-read
> ```
>
> - [ ] Lab `sar-read` passed

**Practice:**

- [ ] Create a simple custom profile that inherits from an existing one and overrides exactly one `sysctl` value, then activate it

## 6. Where This Fits RHCSA / Linux+ / Real Work

> [!warning] Scope check for certification prep
> **`tuned` is an explicit RHCSA objective** ("Manage tuning profiles", RHEL 9 and 10): know `recommend`, `profile`, `active` and `verify`. `sar`/`sysstat` is not named in the RHCSA objectives; it is Linux+ (XK0-006) troubleshooting material and everyday operations knowledge. Ubuntu and Debian ship `tuned` too, but there it is optional rather than the expected tool.

In real day-to-day work:
- **Capacity planning** — reviewing weeks of `sar` history to answer "is this server's resource usage trending upward over time, and when will it actually run out of headroom" is a genuinely common, practical use entirely distinct from any single incident.
- **Post-incident investigation** — "what was actually happening on this server right before it became unresponsive last night" is answerable *only* because `sar` was already quietly collecting data beforehand; this is precisely why proactively having `sysstat` running on every server, before it's ever needed, matters far more than remembering to install it reactively after a first incident reveals the gap.
- **New database/application server provisioning** — applying `throughput-performance` (or a tailored custom profile) as a standard first step on a new server intended for a specific heavy workload, rather than leaving the generic `balanced` default in place indefinitely.
- **Diagnosing "performance randomly got worse on this VM"** — checking `%steal` specifically (Section 3) is the concrete first move when the VM itself shows nothing obviously wrong locally, since it directly points at hypervisor-level contention outside the guest's own visibility or control.

---

## 7. Advanced / Troubleshooting

- **`sadf`**: converts `sar`'s binary historical data into other formats (CSV, JSON, or input suitable for graphing tools) — useful when historical performance data needs to be fed into an external dashboard or [[Monitoring]] pipeline rather than read as raw `sar` text output.
- **`tuned-adm recommend`**: suggests a profile automatically based on detected hardware/environment characteristics (physical server vs. VM, for instance) — a reasonable starting point when it's genuinely unclear which built-in profile best fits an unfamiliar system.
- **Combining `sar` history with [[Centralized Logging]]/[[Monitoring]]**: in a larger fleet, raw per-host `sar` data is frequently exported and aggregated centrally rather than reviewed one host at a time by hand — the same "doesn't scale past a handful of hosts manually" argument [[Centralized Logging]] already makes for logs applies equally to performance history.
- **`tuned`'s dynamic tuning and plug-ins**: beyond applying static values, tuned can adjust some settings continuously as load changes (`dynamic_tuning = 1` in `/etc/tuned/tuned-main.conf`; off by default on RHEL). The old `ktune` service from RHEL 6 is gone — worth knowing this more advanced capability exists beyond the simpler "apply this fixed profile" usage this note otherwise focuses on.
- **`%steal` as a cloud cost/placement signal, not just a technical metric**: sustained high `%steal` on a cloud VM can be a legitimate business signal (this instance is undersized/oversubscribed relative to its host, or the chosen instance tier itself is prone to this) worth escalating to a capacity or cost-optimization conversation, not purely a kernel-level curiosity.

---

## Self-Check

> [!question]- How do you apply the tuning profile that tuned recommends, and confirm it?
> `tuned-adm recommend`, then `tuned-adm profile NAME`, then `tuned-adm active` (and `tuned-adm verify`). The choice persists across reboots while `tuned` is enabled.

> [!question]- How do you build a profile that is `throughput-performance` plus one sysctl change?
> Create `/etc/tuned/NAME/tuned.conf` with `[main] include=throughput-performance` and a `[sysctl]` section, then `tuned-adm profile NAME`.

> [!question]- How do you see CPU usage from the 15th of this month on RHEL?
> `sar -u -f /var/log/sa/sa15` (on Ubuntu `/var/log/sysstat/sa15`).

> [!question]- You installed sysstat on Ubuntu but `/var/log/sysstat` stays empty. Why?
> Collection is disabled by default: set `ENABLED="true"` in `/etc/default/sysstat` and enable the `sysstat` service.

> [!question]- What is the main advantage of `sar` over `top`?
> History. `sar` reads what sysstat collected every 10 minutes, so you can see what the CPU, memory and disks were doing at 03:00 last night, after the problem has gone.

> [!question]- In `sar -u`, what do high `%iowait` and high `%steal` each tell you?
> `%iowait`: the CPU was idle while processes waited for disk I/O, so look at the storage. `%steal`: the hypervisor gave this VM's CPU time to other guests, so the host is overcommitted.

> [!question]- Which `sar` reports show the run queue and the network?
> `sar -q` (run-queue length and load averages) and `sar -n DEV` (packets and bytes per interface; `sar -n EDEV` for errors).

> [!question]- How do you look at only the hour around an incident in yesterday's data?
> `sar -u -s 09:00:00 -e 10:00:00 -f /var/log/sa/saDD` (on Ubuntu, `/var/log/sysstat/saDD`).

> [!question]- What does tuned do, and what does `tuned-adm verify` check?
> tuned applies a profile of kernel and device settings (CPU governor, sysctls, disk options) suited to a workload. `verify` checks that the live settings still match the active profile.

> [!question]- Which tuned profile fits a KVM host, and which fits a VM?
> `virtual-host` for the hypervisor, `virtual-guest` inside VMs. `tuned-adm recommend` usually picks the guest profile automatically on a VM.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Suggested profile | `tuned-adm recommend` |
| Apply / show / check | `tuned-adm profile NAME` / `tuned-adm active` / `tuned-adm verify` |
| List profiles | `tuned-adm list` |
| Live CPU, memory, disk | `sar -u 1 5`, `sar -r 1 5`, `sar -d 1 5` |
| A past day | `sar -u -f /var/log/sa/saDD` |
| Collection timers | `systemctl list-timers 'sysstat*'` |
| Export to CSV/JSON | `sadf -d /var/log/sa/saDD -- -u` / `sadf -j ...` |

---

## Connections
- **Parent Node:** [[15 - Troubleshooting]]
- **Related Notes:** [[Analyzing Disk Performance]], [[netstat & ss|netstat]], [[Centralized Logging]], [[22 - Cloud & Virtualization]], [[CIS Baselines & OpenSCAP]]
