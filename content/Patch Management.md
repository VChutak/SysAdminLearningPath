---
title: "Patch Management"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: medium
tags: [devops, linux, patch-management, dnf-automatic, unattended-upgrades, live-patching, security]
category: Linux Roadmap
verified: 2026-12-14
---

# Patching: `dnf-automatic`, `unattended-upgrades`, Live Patching

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node
> [[Install / Remove / Upgrade Packages]] covers running `apt upgrade`/`dnf upgrade` by hand. Patch management is the discipline of deciding **how that happens without a human typing the command** — what gets applied automatically, on what schedule, with what safety rails, and how to patch the kernel itself without rebooting a server that can't afford downtime. This is one of the highest-stakes topics in real sysadmin work: too little automation and security patches sit unapplied for months; too much automation and an untested update takes down production at 3 AM with nobody watching.

---

## 1. The Core Tension: Security vs. Stability

> [!model] Mental model: every update is a trade between two risks
> Not patching leaves known holes open; patching risks breaking something that works. Good patch management makes both risks smaller: security updates applied automatically and quickly, everything else in planned batches, staging before production, and a tested way back (snapshots, previous kernel). Live patching narrows the gap further by fixing the kernel without a reboot, but it does not replace the reboot forever.

Every patch management decision balances the same two risks:

| Risk of patching too slowly | Risk of patching too automatically |
| :--- | :--- |
| A known, publicly disclosed vulnerability (CVE) sits unpatched and exploitable | An update introduces a regression, breaks a dependency, or restarts a service mid-transaction |
| Compliance failures (PCI-DSS, SOC 2, and similar frameworks often mandate patch timelines) | A kernel update requires a reboot that happens at the worst possible time |
| Attackers specifically scan for unpatched, known-CVE systems — this is often the actual initial access vector in real breaches, not a sophisticated zero-day | Nobody is awake to respond if something does break overnight |

Every tool in this note is really just a different answer to "where on this spectrum do we sit, and for which packages."

---

## 2. Ubuntu/Debian: `unattended-upgrades`

The standard tool for automatic patching on Debian-family systems. Installed via `apt install unattended-upgrades`, it's driven by two config files:

```bash
/etc/apt/apt.conf.d/20auto-upgrades        # the on/off switch and schedule
/etc/apt/apt.conf.d/50unattended-upgrades  # what gets upgraded, and the safety rails
```

**`20auto-upgrades`** is short and simple:
```
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
```
Both directives need to be `"1"` for automatic patching to actually happen — the first refreshes package metadata (like `apt update`), the second triggers the actual upgrade.

**`50unattended-upgrades`** is where the real policy lives:
```
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}";
    "${distro_id}:${distro_codename}-security";
    "${distro_id}ESMApps:${distro_codename}-apps-security";
    "${distro_id}ESM:${distro_codename}-infra-security";
};
```
By default, Ubuntu ships this configured to automatically apply **security updates only** — not the full set of regular package updates. This is a deliberate, conservative default: security patches are considered safe and urgent enough to apply unattended, while general feature/bugfix updates are left for a human (or a separate, deliberate process) to apply and review.

```
Unattended-Upgrade::Package-Blacklist {
    // "linux-image*";
};
```
The blacklist (commented out by default) is where you'd exclude specific packages from automatic patching — the kernel itself is the single most common thing admins add here, specifically because a kernel update both requires a reboot and carries real regression risk, so many shops prefer to apply it manually during a planned window rather than let it happen unattended.

Other important directives in this file:
```
Unattended-Upgrade::Remove-Unused-Dependencies "false";
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Automatic-Reboot-Time "02:00";
Unattended-Upgrade::Mail "root";
```

> [!warning] `Automatic-Reboot "false"` by default — and that's usually the right call
> If a patched package (most commonly the kernel, `libc`, or `systemd`) needs a reboot to fully take effect, the system will flag this (via `/var/run/reboot-required`) but **will not reboot itself** unless you explicitly set `Automatic-Reboot "true"`. Flipping this on for a server fleet without careful thought about *when* (`Automatic-Reboot-Time`) is one of the most common patch-management incidents: a reboot firing during business hours, or many hosts in a cluster rebooting simultaneously because they all patch on the same schedule.

```bash
cat /var/run/reboot-required                 # exists (as a file) only if a reboot is pending
cat /var/run/reboot-required.pkgs             # which specific packages triggered the requirement
```
Checking these two files is the standard, lightweight way to know "does this box need a reboot" without needing to reason about kernel versions by hand — monitoring systems commonly alert on the mere existence of `/var/run/reboot-required`.

```bash
unattended-upgrade --dry-run --debug          # see exactly what WOULD be upgraded, without changing anything
systemctl status unattended-upgrades.timer    # confirm the systemd timer driving the schedule is active
cat /var/log/unattended-upgrades/unattended-upgrades.log   # history of what was actually applied and when
```

**Practice:**

- [ ] Run a dry-run (`unattended-upgrade --dry-run --debug` or `dnf-automatic --timer`) and understand exactly what it would and wouldn't apply
- [ ] Deliberately exclude a package (like the kernel) from automatic patching and confirm it's genuinely skipped on the next cycle

---

## 3. RHEL/Fedora Family: `dnf-automatic`

The direct RHEL-family equivalent, installed via `dnf install dnf-automatic`. Instead of a single daemon, it ships **`dnf-automatic.timer`** (does whatever `/etc/dnf/automatic.conf` says) plus **three preset timer units** that ignore the config's `download_updates`/`apply_updates` choice and force one mode each — a deliberately more explicit design than `unattended-upgrades`' single toggle:

| Unit | Behavior |
| :--- | :--- |
| `dnf-automatic-notifyonly.timer` | Checks for updates and **only notifies** (email/log) — never installs anything |
| `dnf-automatic-download.timer` | Downloads available updates and caches them, but does **not install** — useful for pre-staging so the actual install later is fast |
| `dnf-automatic-install.timer` | Downloads **and installs** updates automatically — the direct equivalent of `unattended-upgrades`' default behavior |

Only one of these should normally be enabled at a time:
```bash
sudo systemctl enable --now dnf-automatic-install.timer
systemctl list-timers dnf-automatic*          # confirm which one is active and when it next fires
```

Configuration lives in `/etc/dnf/automatic.conf`, with the same core policy questions as its Ubuntu counterpart:
```ini
[commands]
upgrade_type = security        # "default" (everything) or "security" (security-classified updates only)
download_updates = yes
apply_updates = yes

[emitters]
emit_via = email, stdio

[email]
email_from = root@localhost
email_to = root

[base]
debuglevel = 1
```
`upgrade_type = security` is the direct RHEL-family equivalent of Ubuntu's `Allowed-Origins` restriction to `*-security` — same underlying philosophy (patch known vulnerabilities automatically, leave general updates for a deliberate process), different configuration syntax.

```bash
sudo dnf-automatic              # run one cycle now with the settings in automatic.conf (--timer only adds the timer's random delay)
sudo dnf needs-restarting -r     # RHEL's equivalent check (exit 1 = reboot needed): does anything running need a restart/reboot to pick up patches?
```
`needs-restarting -r` (part of the `dnf-utils`/`yum-utils` package) is functionally equivalent to Ubuntu's `/var/run/reboot-required` check, but goes further — it can also identify individual **running processes** still using now-replaced shared libraries, even when a full reboot isn't strictly required, which ties directly into the live-patching discussion in Section 4.

**Practice:**

- [ ] Install `unattended-upgrades` (Ubuntu) or `dnf-automatic` (RHEL-family) and read through its default configuration file line by line
- [ ] Check for a pending reboot using the correct method for your distribution (`/var/run/reboot-required` vs. `needs-restarting -r`)

---

## 4. Live Patching: Patching the Kernel Without Rebooting

The single biggest practical obstacle to "just patch everything automatically" is the kernel: a patched kernel doesn't take effect until the system reboots into it, and for a server where downtime is expensive (a database, a high-availability service), that reboot is often the hardest part to schedule — not the patch itself.

**Live patching** solves this by applying a *subset* of kernel fixes — almost always security fixes — directly into the running kernel's memory, without a reboot, by hot-patching specific functions in place.

| Technology | Vendor/Ecosystem | Mechanism |
| :--- | :--- | :--- |
| **Canonical Livepatch** | Ubuntu (via Canonical's service, free tier available for personal/small use) | `canonical-livepatch` client, pulls patches from Canonical's servers |
| **kpatch** | Red Hat / Fedora / CentOS Stream | `kpatch` tool and kernel module mechanism; RHEL also offers this as a supported subscription service |
| **Ksplice** | Oracle Linux | Oracle's own live patching technology, one of the earliest implementations of this concept |

```bash
# Ubuntu / Canonical Livepatch
sudo snap install canonical-livepatch
sudo canonical-livepatch enable <token>      # requires a free Ubuntu One account token
canonical-livepatch status --verbose          # shows which CVEs are currently live-patched

# RHEL / kpatch
sudo dnf install kpatch kpatch-dnf
sudo kpatch list                              # show loaded live-patch kernel modules
```

> [!failure] Live patching is a narrow tool, not a reboot-avoidance strategy
> Live patching can only apply a **limited category of fixes** — typically security patches to specific, well-isolated kernel functions. It explicitly **cannot** apply a full kernel version upgrade, structural changes to kernel data layouts, or most non-security bugfixes. The practical pattern in real environments: live patching buys time between **planned** reboot windows by closing the security gap immediately, while the actual full kernel upgrade still happens during a scheduled maintenance window — it is a bridge, not a replacement, for eventually rebooting.

**Practice:**

- [ ] Research your distribution's live-patching option (Canonical Livepatch or `kpatch`) and identify specifically what categories of fix it can and cannot apply without a reboot

---

## 5. What You Will Stumble Upon at Work

- **"The patch job ran, but the service is still vulnerable."** Almost always means the running process hasn't picked up a patched shared library yet — check `needs-restarting -r` (RHEL) or look for the package in `/var/run/reboot-required.pkgs` (Ubuntu), then restart the specific service (or the whole box) rather than assuming the patch itself failed.
- **A fleet of servers all rebooting at the exact same scheduled time.** A classic rookie mistake with `Automatic-Reboot-Time`/equivalent scheduling set identically across an entire cluster — stagger reboot windows (by host group, by availability zone) so a patching cycle never takes down every replica of a service simultaneously.
- **Being asked "are we patched against CVE-XXXX-YYYY" with no good answer.** This is exactly why the logs (`/var/log/unattended-upgrades/`, `dnf history`) and a documented patch cadence matter — a patch management strategy without an audit trail can't actually answer a compliance or incident-response question when it's asked.
- **An automatic update breaking a production service overnight.** The actual lesson usually isn't "disable automatic patching" — it's "automatic security-only patching with a staged rollout" (test environment first, then a canary host or two, then the rest) rather than all-or-nothing automation across every environment simultaneously.
- **A long-unpatched legacy server that can't risk any update, automatic or otherwise.** A real, common scenario — the correct response is almost never "just enable automatic upgrades and hope," it's isolating that specific host more aggressively at the network level ([[Firewall]]) while a migration or decommission plan is built, since an unpatched system that can't be patched needs compensating controls instead.

---

## 6. Advanced / Troubleshooting

- **Staged/canary patching at scale**: configuration management tools (Ansible, in particular `community.general` modules, or distribution-specific tooling) are commonly used to apply `dnf-automatic`/`unattended-upgrades` configuration consistently across a fleet, while still controlling *rollout order* — patch a small canary group first, verify, then proceed to the rest, rather than relying on each host's independent timer to fire whenever it happens to.
- **`apt-listchanges` / `dnf changelog`**: tools that surface the actual changelog of what a pending update contains, before it's applied — useful for a human review step inserted between "download" and "install" phases (directly supported by `dnf-automatic-download.timer`'s download-only mode, Section 3).
- **Patch management as part of a broader compliance framework**: many regulatory frameworks don't just require patching, they require **documented evidence** of a patch cadence (how fast critical vulnerabilities get remediated) — the logs this note's tools already produce are frequently the actual audit artifact requested during a compliance review, which is worth knowing even as a novice, since "where's the proof we patched this" is a question that comes up far more often in real work than "is this patched."
- **Container image patching is a related but distinct problem**: patching a running container's base OS packages in place is generally considered an anti-pattern — the standard practice instead is rebuilding the container image from an updated base image and redeploying, which shifts "patch management" for containerized workloads toward CI/CD pipeline discipline rather than anything in this note's tools directly.

**Practice:**

- [ ] Design, on paper, a staged rollout plan for applying patches to a 20-host fleet without risking a simultaneous outage

---

## Self-Check Questions

> [!question]- 1. What are the two risks every patching decision balances?
> Patching too slowly leaves known, public vulnerabilities (CVEs) open to attack and fails compliance timelines; patching too automatically risks regressions, broken dependencies and reboots at the worst moment.

> [!question]- 2. Which two lines in `/etc/apt/apt.conf.d/20auto-upgrades` turn automatic patching on, and what does each do?
> `APT::Periodic::Update-Package-Lists "1";` refreshes the package lists (like `apt update`); `APT::Periodic::Unattended-Upgrade "1";` installs the upgrades. Both must be `"1"`.

> [!question]- 3. What does Ubuntu's `unattended-upgrades` install by default, and where is that set?
> Security updates only, through the `Unattended-Upgrade::Allowed-Origins` list in `/etc/apt/apt.conf.d/50unattended-upgrades`.

> [!question]- 4. How do you keep the kernel out of automatic updates on Ubuntu, and why do admins often do it?
> Add `"linux-image*";` to `Unattended-Upgrade::Package-Blacklist`. A kernel update needs a reboot and carries more regression risk, so many teams apply it by hand in a planned window.

> [!question]- 5. How do you know an Ubuntu server needs a reboot after patching, and because of which packages?
> The file `/var/run/reboot-required` exists; `/var/run/reboot-required.pkgs` lists the packages that caused it.

> [!question]- 6. What is the RHEL way to ask "does this box need a reboot?"
> `dnf needs-restarting -r`: exit code 1 means a reboot is needed. Without `-r` it lists running processes that still use replaced libraries.

> [!question]- 7. Name the three preset `dnf-automatic` timers and what each does.
> `dnf-automatic-notifyonly.timer` only reports; `dnf-automatic-download.timer` downloads but does not install; `dnf-automatic-install.timer` downloads and installs. Enable only one.

> [!question]- 8. Which setting makes `dnf-automatic` apply only security updates?
> `upgrade_type = security` in the `[commands]` section of `/etc/dnf/automatic.conf`.

> [!question]- 9. What can live patching (Livepatch, kpatch) fix, and what can it not?
> It hot-patches selected kernel functions, mostly security fixes, in the running kernel. It cannot install a new kernel version or structural changes, so planned reboots are still needed.

> [!question]- 10. The patch job ran, but a scanner still reports the service as vulnerable. What is the usual cause?
> The running process still uses the old library from memory. Restart the service (or reboot), checked with `needs-restarting` or `/var/run/reboot-required.pkgs`.

> [!question]- 11. Why should a fleet not all reboot at the same automatic reboot time?
> Every replica of a service would go down at once. Stagger reboot windows by host group or zone, and roll patches out to a canary group first.

> [!question]- 12. How do you patch a containerised application's OS packages?
> Rebuild the image from an updated base image and redeploy it; patching packages inside a running container is lost on the next restart and is considered an anti-pattern.

---

## Quick Cheat Sheet

| Goal | Ubuntu / Debian | RHEL family |
| :--- | :--- | :--- |
| Install the tool | `apt install unattended-upgrades` | `dnf install dnf-automatic` |
| Turn it on | `20auto-upgrades`: both `Periodic` lines `"1"` | `systemctl enable --now dnf-automatic-install.timer` |
| Security updates only | `Allowed-Origins` with `-security` (the default) | `upgrade_type = security` in `/etc/dnf/automatic.conf` |
| Exclude a package | `Unattended-Upgrade::Package-Blacklist` | `exclude=kernel*` in `/etc/dnf/dnf.conf` (or `automatic.conf`) |
| Preview | `unattended-upgrade --dry-run --debug` | `dnf-automatic-notifyonly.timer` · `dnf check-update --security` |
| Timer status | `systemctl status unattended-upgrades.timer` · `systemctl list-timers apt*` | `systemctl list-timers dnf-automatic*` |
| Reboot needed? | `/var/run/reboot-required` (+ `.pkgs`) | `dnf needs-restarting -r` (exit 1 = yes) |
| What was applied | `/var/log/unattended-upgrades/` · `/var/log/apt/history.log` | `dnf history` · `journalctl -u dnf-automatic*` |
| Reboot automatically | `Automatic-Reboot "true"` + `Automatic-Reboot-Time` | `reboot = when-needed` in `automatic.conf` (dnf 4.x) |
| Live kernel patches | `canonical-livepatch status --verbose` | `kpatch list` |

---

## Connections
- **Parent Node:** [[10 - Package Management]]
- **Related Notes:** [[Install / Remove / Upgrade Packages]], [[Listing Installed Packages & Auditing Package Contents|Listing Installed Packages]], [[Package Repositories]], [[Firewall]], [[Monitoring]]
