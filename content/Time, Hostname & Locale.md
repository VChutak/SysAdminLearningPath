---
title: "Time, Hostname & Locale"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: easy
aliases:
  - "Time - Hostname - Locale"
  - "Time, Hostname & Locale (chrony, timedatectl, hostnamectl, localectl)"
tags: [devops, linux, rhcsa, linux-plus, chrony, ntp, timedatectl, hostnamectl, localectl, timezone, locale, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Time, Hostname & Locale (`chrony`, `timedatectl`, `hostnamectl`, `localectl`)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Three small identity settings cause outsized pain when wrong: the **clock**, the **hostname**, and the **locale**. A clock off by minutes breaks TLS, Kerberos, log correlation and cron. A wrong hostname breaks certificates and cluster membership. A missing locale breaks scripts that parse command output. All three are managed by small **systemd "control" commands** backed by plain config files, which is exactly what RHCSA tests.

> [!abstract] What you will be able to do after this note
> - Check and set the time, time zone, and whether the hardware clock uses UTC or local time, with **`timedatectl`**
> - Configure and inspect **`chrony`**, the default time-sync daemon on RHEL 8/9/10 (and on Ubuntu from 25.10; earlier Ubuntu releases use `systemd-timesyncd`), including `chronyc tracking`/`sources`
> - Read `/etc/chrony.conf` and catch a syntax error before it bites
> - Set the **hostname** correctly (and explain `/etc/hostname` vs `/etc/hosts` vs transient vs pretty name)
> - Set the **system locale and keyboard layout** with `localectl`, and know why a script needs `LC_ALL=C`
> - Diagnose "my script works until 3am" and "this cert won't validate" style bugs that trace back to clock/locale

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Configure time service clients**; **configure the hostname**; general system configuration |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration. Topics: **System time**: NTP/chrony, time zones; **hostname and locale configuration** |
> | **LPIC-1 (v5.0)** | **107.3** Localisation and internationalisation; **108.1** Maintain system time. Topics: `locale`, `LANG`/`LC_*`, `iconv`, time zones; `date`, `hwclock`, `timedatectl`, chrony and NTP |
> | **LFCS** | Networking: Set and synchronize system time using time servers; Networking: Configure IPv4 and IPv6 networking and hostname resolution |

> [!warning] Exam tip
> RHCSA wants you to **enable chronyd**, point it at a given NTP server, and verify sync with `chronyc sources` / `timedatectl`. It also wants a **persistent hostname change** that survives reboot — `hostnamectl set-hostname`, never `hostname` alone. Know that `timedatectl`/`hostnamectl`/`localectl` all talk to **`systemd-timedated`/`hostnamed`/`localed`** over D-Bus; if systemd is not PID 1 (containers, some sandboxes) these commands fail even though the underlying files are fine.

---

## 0. Set Up a Practice Area

Time/hostname/locale changes are mostly safe to try on any VM — the worst case is `date` printing something wrong until you fix it back.
```bash
# 0.1 Where do things stand right now?
timedatectl                          # clock, timezone, NTP sync status (needs systemd as PID 1)
hostnamectl                          # static/transient/pretty hostname, OS info
localectl                            # LANG, keymap

# 0.2 Is chrony installed and running?
rpm -q chrony 2>/dev/null || dpkg -l chrony 2>/dev/null | tail -1
systemctl status chronyd 2>/dev/null || systemctl status chrony 2>/dev/null

# 0.3 Install if missing
sudo dnf install -y chrony            # RHEL
sudo apt install -y chrony            # Ubuntu
```

> [!note] What I tested and what I could not
> My sandbox is **not booted with systemd as PID 1** (it's a container), so `timedatectl`, `hostnamectl` and `localectl` all failed with `Failed to connect to bus: Host is down`. This is itself a real, teachable failure mode (Section 6). What I **did** test directly: running **`chronyd`** by hand against a config file and querying it live with **`chronyc tracking`/`sources`**, a `chronyd` config syntax error, `locale-gen`, the `TZ` environment variable (including a **bogus zone silently falling back to UTC**), and the real contents of `/etc/hostname`, `/etc/hosts`, `/etc/localtime` and `/etc/default/locale` on Ubuntu 24.04.

---

## 1. Time: Why It Matters More Than It Looks

> [!model] Mental model: one clock in UTC, displayed through a time zone
> The kernel counts time in UTC; the **time zone** is only how that time is displayed, so changing it never moves the clock. `chrony` (or systemd-timesyncd) keeps the clock honest by comparing it with NTP servers and correcting it gradually. The hardware clock on the motherboard only matters at boot. Hostname and locale follow the same idea: one stored value, many places that read it.

| Breaks when clock is wrong | Because |
| :--- | :--- |
| TLS/HTTPS, package manager downloads | Certificate validity windows (not-before/not-after) |
| Kerberos (AD, FreeIPA) | Default 5-minute clock-skew tolerance |
| Distributed logs, tracing | Events appear out of order across hosts |
| `make`, build systems | File mtimes look like they're "in the future" |
| Cron/systemd timers | Jobs fire at the wrong moment or twice ([[Cron Jobs]]) |
| Backups/replication | Conflict resolution by timestamp goes wrong |

**NTP** (Network Time Protocol) keeps clocks in sync with reference servers. **`chrony`** is the implementation shipped by default on **RHEL 7+** (it replaced the older `ntpd`, which RHEL 8 removed). Ubuntu used the simpler **`systemd-timesyncd`** by default up to 24.04 LTS and 25.04, and switched to chrony with NTS enabled in 25.10; on 24.04 you get chrony only if you install it, which removes timesyncd.

---

## 2. `timedatectl`: the Front Door

```bash
timedatectl status                     # (or just `timedatectl`)
```
Typical output and what each line means:
```text
               Local time: Mon 2026-12-07 11:01:47 EET
           Universal time: Mon 2026-12-07 09:01:47 UTC
                 RTC time: Mon 2026-12-07 09:01:47
                Time zone: Europe/Chisinau (EET, +0200)
System clock synchronized: yes
              NTP service: active
          RTC in local TZ: no
```
| Field | Meaning |
| :--- | :--- |
| `Local time` / `Universal time` | Same instant, two renderings |
| `RTC time` | The **hardware clock** (battery-backed), read at boot |
| `Time zone` | The active zone (symlinked, see Section 3) |
| `System clock synchronized` | **Is chrony/ntpd actually in sync right now** |
| `NTP service` | Is a sync daemon enabled, not whether it's synced |
| `RTC in local TZ` | Should almost always be **`no`** (see Section 2.3) |

### 2.1 Setting the time zone
```bash
timedatectl list-timezones | grep -i chisinau
sudo timedatectl set-timezone Europe/Chisinau
```
This rewrites the `/etc/localtime` **symlink** (Section 3) — persistent, survives reboot, no daemon restart needed.

### 2.2 Manual time (only when NTP is off)
```bash
sudo timedatectl set-ntp false            # stop chrony/ntpd from fighting you
sudo timedatectl set-time '2026-12-07 12:00:00'
sudo timedatectl set-ntp true              # turn sync back on afterward
```
> [!failure] Setting the time while chrony is running
> If an NTP client is active, `set-time` is **refused** (`Automatic time synchronization is enabled`). Disable NTP first, or just let chrony do its job — manual time-setting is mostly a troubleshooting/lab tool, not a production practice.

### 2.3 Hardware clock (RTC) and dual-boot

The motherboard's RTC can store **UTC** (Linux default and strongly preferred) or **local time** (Windows default, when it also manages the RTC). Mismatched assumptions on a dual-boot machine make the clock jump by your UTC offset every time you switch OS.
```bash
timedatectl set-local-rtc 0        # RTC stores UTC (recommended; Linux default)
timedatectl set-local-rtc 1        # RTC stores local time (only for Windows dual-boot)
```

---

> [!lab] Lab `timezone-set`: Set the time zone and check the clock
> Servers run on UTC. Set the time zone to UTC, then write in `/root/answers/time.txt` whether the clock is NTP-synchronized (`yes` or `no`).
>
> ```bash
> lab setup timezone-set
> lab shell
> lab check timezone-set
> ```
>
> - [ ] Lab `timezone-set` passed

**Practice:**

- [ ] Run `timedatectl`, `hostnamectl`, `localectl` and identify every field
- [ ] Change the time zone with `timedatectl set-timezone`; confirm `/etc/localtime` now points elsewhere

## 3. How It's Actually Stored (the Files Behind the Commands)

| What | File | Notes |
| :--- | :--- | :--- |
| Time zone | **`/etc/localtime`** | A **symlink** to `/usr/share/zoneinfo/Region/City`. Tested: `/etc/localtime -> /usr/share/zoneinfo/Etc/UTC` |
| Time zone name (Debian/Ubuntu legacy) | `/etc/timezone` | Plain text, e.g. `Etc/UTC`. RHEL does not use this file; the symlink target is authoritative everywhere |
| NTP daemon config | `/etc/chrony.conf` (chrony) | See Section 4 |
| Zone database | `/usr/share/zoneinfo/` | Ships with the `tzdata` package; updated periodically for DST law changes |

```bash
# Change the time zone WITHOUT timedatectl (what it does under the hood; fine in a container with no systemd)
sudo ln -sf /usr/share/zoneinfo/Europe/Chisinau /etc/localtime
echo 'Europe/Chisinau' | sudo tee /etc/timezone       # Ubuntu compatibility
```

### The `TZ` environment variable (tested, including a sharp edge)

`TZ` overrides the zone for **one process/shell**, without touching any file:
```bash
TZ='Europe/Chisinau' date      # Mon Dec  7 11:01:47 EET 2026
TZ='America/New_York' date     # same instant, different wall clock
```
> [!failure] An invalid `TZ` fails silently
> I ran `TZ='Bogus/Zone' date` expecting an error. Instead:
> ```text
> $ TZ='Bogus/Zone' date -u
> Mon Dec  7 09:01:54 UTC 2026          # silently used UTC
> $ TZ='Bogus/Zone' date +%Z
> Bogus                                  # but the LABEL still shows your garbage string!
> ```
> glibc falls back to UTC for the actual calculation but **echoes back whatever string you gave it** as the zone abbreviation. A typo'd `TZ` in a script or cron job (Section on cron environment in [[Cron Jobs]]) produces **correct-looking output with a wrong label**, or silently uses UTC when you meant something else. Always validate: `TZ='Zone/City' date` and eyeball the **offset**, not just the label; or check the zone exists first: `test -f "/usr/share/zoneinfo/$TZ" && echo ok`.

**Practice:**

- [ ] Reproduce the `TZ=Bogus/Zone` trap and explain what actually happened

---

## 4. `chrony`: Configuring and Verifying NTP Sync

### 4.1 Service names and files

| | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package | `chrony` | `chrony` |
| Service | **`chronyd`** | **`chrony`** (`chronyd` is an alias) |
| Config | `/etc/chrony.conf` | `/etc/chrony/chrony.conf` |
| Drift file | `/var/lib/chrony/drift` | `/var/lib/chrony/chrony.drift` |

```bash
sudo systemctl enable --now chronyd
systemctl status chronyd
```

### 4.2 `/etc/chrony.conf` essentials

```text
pool 2.rhel.pool.ntp.org iburst        # RHEL default pool (use your distro's or your own servers)
server ntp.internal.example.com iburst prefer

driftfile /var/lib/chrony/drift
rtcsync
makestep 1.0 3
logdir /var/log/chrony
```
| Directive | Meaning |
| :--- | :--- |
| `pool` | A DNS name resolving to **many** servers (round-robin), good for public pools |
| `server ... iburst` | One server; `iburst` sends a burst of requests for fast initial sync |
| `prefer` | Prefer this source when otherwise equally good |
| `driftfile` | Where chrony remembers your clock's natural drift rate between runs |
| `rtcsync` | Keep the hardware clock in sync with the system clock continuously |
| `makestep <threshold> <limit>` | If off by more than *threshold* seconds, **step** (jump) the clock instead of slewing, for the first *limit* updates (handles a VM waking from suspend with a wildly wrong clock) |
| `allow 192.0.2.0/24` | (server role) which clients may query **this** host as a time source |

I started `chronyd` by hand against a minimal file pointing at a lab-range IP (documentation range `192.0.2.50`, unreachable by design) and queried it live:
```text
$ chronyc -h 127.0.0.1 sources
MS Name/IP address         Stratum Poll Reach LastRx Last sample
===============================================================================
^? 192.0.2.50                    0   6     0     -     +0ns[   +0ns] +/-    0ns
```
`^?` means **"unreachable/unknown"** — exactly what you'd expect for a server that doesn't exist. This is the single most useful line for diagnosing "chrony won't sync": you're reading **live reachability**, not a static config dump.

### 4.3 The commands you will actually run

```bash
chronyc tracking         # IS the clock synced, and by how much
chronyc sources -v       # WHICH servers, their reachability, offset (with legend)
chronyc sourcestats      # long-term stability/drift per source
chronyc activity         # how many sources are online/offline/unreachable
chronyc makestep         # force an immediate step correction right now
```

Reading `chronyc sources` reachability symbols:

| Symbol | Meaning |
| :--- | :--- |
| `*` | The **currently selected** (best) source |
| `+` | A combined/acceptable source |
| `^?` | Source is new or unreachable — no valid samples yet |
| `-` | Source excluded from the combining algorithm |
| `x` | Source looks like a falseticker (likely wrong clock) |

### 4.4 Config syntax errors (tested)

```bash
chronyd -f /tmp/chrony.conf -d -n -t 1
```
With a bogus line (`bogus_directive yes`), chronyd refused to start:
```text
Fatal error : Invalid directive at line 2 in file bad.conf
```
Good: it **fails loudly** rather than ignoring the bad line. Always test a new config with `chronyd -f FILE -Q` (one-shot check-and-exit mode) or at minimum restart the service and immediately check `systemctl status` and `chronyc tracking`.

### 4.5 Firewall for an NTP **server** role

If this host is itself serving time to others (`allow` directive in `chrony.conf`), open UDP 123:
```bash
sudo firewall-cmd --permanent --add-service=ntp && sudo firewall-cmd --reload     # RHEL
sudo ufw allow 123/udp                                                            # Ubuntu
```
See [[Firewall]]. A pure **client** does not need an inbound rule — it initiates outbound UDP 123 and expects the replies back on the existing connection-tracked flow.

**Practice:**

- [ ] Install and enable `chronyd`; add a specific `server ... iburst` line
- [ ] Run `chronyc tracking` and `chronyc sources -v`; identify the `*`/`+`/`^?` symbols
- [ ] Deliberately break `chrony.conf` with a bad directive and see it refuse to start

---

## 5. Hostname: Three Kinds, One File

```bash
hostnamectl                        # shows all three + OS/kernel info
hostname                           # legacy, shows only the CURRENT kernel hostname
```
| Kind | What it is | Where it's set |
| :--- | :--- | :--- |
| **Static** | The persistent name, read at boot | **`/etc/hostname`** |
| **Transient** | The kernel's current name (can be set by DHCP!) | in-memory only, `sethostname()` |
| **Pretty** | Free-text, can have spaces/Unicode, for display only | `/etc/machine-info` |

```bash
sudo hostnamectl set-hostname web01.example.com                # sets the STATIC name (persists)
sudo hostnamectl set-hostname "Alice's Workstation" --pretty     # cosmetic only
```
> [!failure] `hostname newname` vs `hostnamectl set-hostname newname`
> Running the bare **`hostname`** command changes only the running kernel's name — **it does not touch `/etc/hostname`**. After a reboot (or if DHCP renews and resets it), the old name is back. Always use **`hostnamectl set-hostname`** for a change you want to keep — this is exactly the RHCSA trap.

### 5.1 `/etc/hostname` vs `/etc/hosts`

`/etc/hostname` holds just the name (I confirmed: it's a single line, e.g. `vm`). But **many tools resolve the hostname through `/etc/hosts`**, so a mismatch causes `sudo: unable to resolve host` and slow SSH logins.
```text
# /etc/hosts — real file I inspected (Ubuntu default)
127.0.0.1   localhost
127.0.0.1   runsc
127.0.0.1   vm
```
When you rename a host, **update `/etc/hosts` too**:
```text
127.0.1.1   web01.example.com   web01
```
> [!tip] Why `127.0.1.1` (Debian/Ubuntu) vs `127.0.0.1` (RHEL)
> Debian/Ubuntu traditionally map the hostname to **`127.0.1.1`**, keeping `127.0.0.1` purely for `localhost`, so removing the machine from a network later doesn't disturb `localhost` resolution. RHEL conventionally just adds the hostname onto the `127.0.0.1 localhost` line. Either works; **consistency with what your tools expect matters more than which convention**.

### 5.2 FQDN and `hostname -f`

```bash
hostname -f              # fully-qualified domain name, must resolve (via /etc/hosts or DNS)
hostname -s              # short name only
hostname -d              # domain part only
```
If `/etc/hosts` has no FQDN entry and DNS doesn't know the host either, `hostname -f` errors with `hostname: Name or service not known`. Certificates, Kerberos SPNs and some cluster software (Kubernetes kubelet, Elasticsearch) **require** a working FQDN.

**Practice:**

- [ ] Change the hostname with `hostname` only; reboot (or open a new login) and show it reverted
- [ ] Change the hostname correctly with `hostnamectl set-hostname`; update `/etc/hosts` to match

---

## 6. Locale: Why Scripts Break on a "Clean" Server

```bash
locale                       # current LANG/LC_* settings for THIS shell
locale -a                    # every locale actually GENERATED on this system
localectl                    # the system-wide default (needs systemd as PID 1)
```
Minimal fresh containers often ship with **no locale generated** except `C`/`POSIX` — I confirmed `locale -a` returned only `C`, `C.utf8`, `POSIX` before generating one.

### 6.1 Generating and setting a locale

```bash
# Ubuntu
sudo locale-gen en_US.UTF-8
sudo update-locale LANG=en_US.UTF-8          # writes /etc/default/locale

# RHEL
sudo dnf install glibc-langpack-en
sudo localectl set-locale LANG=en_US.UTF-8   # writes /etc/locale.conf
```
I ran `locale-gen en_US.UTF-8` for real:
```text
Generating locales (this might take a while)...
  en_US.UTF-8... done
Generation complete.
```
and confirmed `/etc/default/locale` is a plain `KEY=value` file (Ubuntu):
```text
#  File generated by update-locale
LANG=C.UTF-8
```
(RHEL's equivalent, `/etc/locale.conf`, has the same simple format.)

### 6.2 `LC_*` variables: more than just language

| Variable | Governs |
| :--- | :--- |
| `LANG` | The default for every `LC_*` not set individually |
| `LC_CTYPE` | Character classification/case (what counts as a letter) |
| `LC_COLLATE` | **Sort order** — `sort`, `ls` ordering change with this |
| `LC_NUMERIC` | Decimal point (`.` vs `,`) |
| `LC_TIME` | Date formats, month names |
| `LC_MESSAGES` | Language of command **error/help text** |
| `LC_ALL` | Overrides **everything above** — used to force one consistent behaviour |

### 6.3 The #1 production rule: `LC_ALL=C` in scripts

> [!failure] "My script parses `ls -l`/`df`/`date` output fine on my laptop but breaks on the server"
> A different locale changes **number formatting, month names, decimal separators, and even sort order** — all things scripts naively parse. The fix, at the top of any script whose output you parse or compare:
> ```bash
> export LC_ALL=C
> # or just for one command:
> LC_ALL=C df -h
> ```
> `LC_ALL=C` forces the plain, unambiguous **POSIX** locale: English month names, `.` as decimal point, byte-order sort. See [[Writing Scripts]] for more such "works on my machine" pitfalls (that note also covers `IFS`, quoting and `set -e`).

### 6.4 Keyboard layout (less common on servers, still in scope)

```bash
localectl list-keymaps | grep -i us
sudo localectl set-keymap us
sudo localectl set-x11-keymap us,ro pc105
```
Mostly relevant for workstations/consoles; servers are usually accessed over SSH where the **client's** terminal/locale matters more.

**Practice:**

- [ ] Generate a locale with `locale-gen`, set it as default, confirm with `locale`
- [ ] Write a one-line script that breaks under a non-`C` locale, then fix it with `LC_ALL=C`

---

## 7. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| NTP daemon | `chronyd` (default since RHEL 7) | `chronyd` (default since 16.04; `ntp`/`ntpsec` seen on older systems) |
| chrony config path | `/etc/chrony.conf` | `/etc/chrony/chrony.conf` |
| Locale config file | `/etc/locale.conf` | `/etc/default/locale` |
| Setting locale | `localectl set-locale` (writes `/etc/locale.conf`) | `update-locale` (writes `/etc/default/locale`) or `dpkg-reconfigure locales` |
| Language packs | `glibc-langpack-<code>` RPMs | `locales` package + `locale-gen` |
| `/etc/hosts` hostname convention | often `127.0.0.1 hostname` | typically **`127.0.1.1 hostname`** |
| `/etc/timezone` file | not used | used (kept for compatibility, but the `/etc/localtime` symlink is authoritative) |
| Legacy time daemon still seen | `ntpd` (older RHEL 6) | `ntpd`/`ntpsec` (older Debian/Ubuntu or specialized stratum-1 setups) |

---

## 8. What You Will Stumble Upon at Work

- **"Why is the cert invalid? It's not expired."** Check the clock first — `timedatectl` / `chronyc tracking`. A VM that's been suspended/resumed or just booted can be minutes or hours off until chrony steps it.
- **A container/VM with no systemd.** `timedatectl`/`hostnamectl`/`localectl` all fail with a D-Bus error. Fall back to the files directly: `ln -sf` for `/etc/localtime`, edit `/etc/hostname` + `/etc/hosts` by hand, `export LANG=...`/edit `/etc/default/locale` or `/etc/locale.conf`. This is exactly what happened in my sandbox, and it's common in Docker base images too.
- **Kerberos/AD auth randomly fails** for one machine in the fleet: its clock has drifted past the (usually 5-minute) skew tolerance. First thing to check.
- **A cloned VM/template keeps the old hostname** baked in, or two machines end up with the same name after a bad clone script — causes DHCP/DNS and cluster-membership confusion. Always `hostnamectl set-hostname` (and clear machine-id! see [[Boot Sequence & Kernel]]) after cloning.
- **`date` math in a script gives wrong results around month/year boundaries** because of locale-dependent parsing — prefer `date -d`/epoch math and `LC_ALL=C`, never parse localized month names.
- **A log aggregator shows events "out of order" across hosts.** Nine times out of ten it's clock drift on one host, not a bug in the aggregator. `chronyc tracking` across the fleet is the first check.
- **NTP blocked by a corporate firewall/proxy.** `chronyc sources` shows everything as `^?` forever. Point `chrony.conf` at an internal NTP server instead of the public pool, and open UDP 123 outbound.
- **The time zone database goes stale.** A country changes its DST rules; `tzdata` package updates fix it — this is a routine patch, not a bug, when a cron job suddenly fires "an hour off".

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| `ntpd` | **`chronyd`** (faster convergence, better on VMs/laptops that sleep) |
| `date -s` to set the clock by hand | `timedatectl set-time` (only with NTP off), or just trust chrony |
| `hostname newname` (non-persistent) | `hostnamectl set-hostname` |
| Hand-editing `/etc/sysconfig/clock` (old RHEL) | `timedatectl set-timezone` |
| `dpkg-reconfigure locales` interactive wizard only | `locale-gen` + `update-locale` scriptable, or `localectl set-locale` |
| Assuming the server's locale matches your laptop | `LC_ALL=C` in every script that parses command output |

> [!failure] Common mistakes (summary)
> 1. Changing the hostname with `hostname` instead of `hostnamectl set-hostname` — lost on reboot.
> 2. Forgetting to update `/etc/hosts` after a hostname change (`sudo: unable to resolve host`).
> 3. Typo'd `TZ` value silently falling back to UTC while still showing the typo as the "zone" label.
> 4. Parsing `date`/`ls`/`df` output in a script without `LC_ALL=C`.
> 5. Manually running `timedatectl set-time` while NTP is still enabled (refused, or fought over by chrony).
> 6. RTC set to local time on a Linux-only (or Linux + dual-boot-unaware) machine, causing clock jumps.
> 7. Assuming `timedatectl`/`hostnamectl`/`localectl` always work — they need systemd as PID 1 and a D-Bus session.
> 8. Cloning a VM and keeping the same hostname (and machine-id) on both copies.

---

## 9. Self-Check Questions

> [!question]- What's the difference between `hostname newname` and `hostnamectl set-hostname newname`?
> `hostname` changes only the current in-memory (transient) kernel name — lost on reboot. `hostnamectl set-hostname` writes `/etc/hostname`, making it persistent.

> [!question]- You run `TZ='Europ/Chisinau' date` (typo: missing the second "e"). What happens?
> It does not error. glibc silently falls back to UTC for the calculation but echoes the garbage string back as the zone label if you check `%Z` — so the output *looks* like it worked but the offset is wrong.

> [!question]- What does `chronyc sources` showing `^?` next to every server mean?
> Those sources are unreachable — no valid samples received yet. Check firewall/network reachability to that NTP server.

> [!question]- Why should RTC usually be set to store UTC rather than local time?
> So the system clock is unambiguous across time zone and DST changes; it's the Linux convention. Local-time RTC is really only for Windows dual-boot compatibility.

> [!question]- What's the first thing to check when Kerberos/AD authentication fails intermittently on one server?
> The clock — Kerberos tickets fail outside a small skew tolerance (often 5 minutes). Check `chronyc tracking`/`timedatectl`.

> [!question]- Why would a script that works on your laptop break when run on a server, with no code change?
> A different locale (`LC_*`) on the server changes date formats, decimal separators, and sort order, which breaks naive parsing of `date`/`df`/`ls`/`sort` output. Fix with `LC_ALL=C`.

> [!question]- Where is the time zone actually stored, and how do you change it without `timedatectl`?
> `/etc/localtime` is a symlink to a file under `/usr/share/zoneinfo/`. Repoint it: `ln -sf /usr/share/zoneinfo/Region/City /etc/localtime`.

> [!question]- Why might `timedatectl set-time` be refused?
> Because NTP synchronization is active; disable it first with `timedatectl set-ntp false`.

> [!question]- What's the difference between `/etc/hostname` and `/etc/hosts`?
> `/etc/hostname` stores the system's own static name. `/etc/hosts` maps names (including that hostname) to IP addresses for local resolution; both must agree or tools like `sudo` and `hostname -f` misbehave.

> [!question]- Why do `timedatectl`, `hostnamectl` and `localectl` sometimes fail with a D-Bus error?
> They talk to `systemd-timedated`/`hostnamed`/`localed` over D-Bus, which requires systemd running as PID 1 with an active bus — not available in some containers/sandboxes. Fall back to editing the underlying files directly.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not needed for RHCSA/Linux+, but common in real fleets.

### A1. NTS (Network Time Security)

Modern chrony (4.0+) supports **NTS**, which authenticates and encrypts NTP traffic using TLS, preventing spoofed time sources from an on-path attacker:
```text
server time.cloudflare.com iburst nts
```
`chronyc -N sources` and `chronyc authdata` show NTS status per source.

### A2. Running chrony as a Time Server for a Fleet

```text
allow 192.0.2.0/24
local stratum 10              # serve time even if upstream is briefly unreachable
```
Internal NTP servers reduce external dependency and outbound firewall exposure, and let you pin one "house time" across the fleet even during an internet outage.

### A3. PTP (Precision Time Protocol) for Sub-Microsecond Needs

For financial trading, telecom, or scientific workloads, NTP's millisecond-ish accuracy isn't enough. **PTP** (`chronyd` can also consume a PTP hardware clock via `ptp4l`/`phc2sys` from the `linuxptp` package) achieves sub-microsecond sync on supporting NICs.

### A4. `systemd-timesyncd` (the "other" lightweight client)

Ubuntu up to 25.04 (including 24.04 LTS), Debian and many minimal systemd installs ship **`systemd-timesyncd`** instead of chrony — a simple SNTP client with no server mode and no `chronyc`-level introspection. It's fine for a laptop; swap to chrony for servers that need accuracy, NTS, or server mode. Only one of them should be active at a time.

### A5. Locale Build Internals

`locale-gen` reads `/etc/locale.gen` (a list of locales to compile) and calls `localedef`, writing compiled archives into `/usr/lib/locale/`. On RHEL, this compilation is skipped — you just install the pre-built `glibc-langpack-*` RPM. `localedef --list-archive` shows what's actually compiled in.

### A6. Systemd Credentials/Containers and the Clock

Containers normally share the **host kernel's clock** — you cannot independently NTP-sync inside a container; fix drift on the host. Namespaced/"time namespace" support exists in newer kernels but is rarely relevant to typical sysadmin work.

---

## Quick Cheat Sheet

```bash
# ---- time ----
timedatectl                                   # full status (needs systemd PID 1)
timedatectl list-timezones | grep -i CITY
sudo timedatectl set-timezone Region/City
sudo timedatectl set-ntp false|true
sudo timedatectl set-time 'YYYY-MM-DD HH:MM:SS'   # only while NTP is off
ln -sf /usr/share/zoneinfo/Region/City /etc/localtime   # works without systemd

# ---- chrony ----
systemctl enable --now chronyd
chronyc tracking           chronyc sources -v        chronyc sourcestats
chronyc makestep           chronyc activity
# /etc/chrony.conf: server HOST iburst [prefer]   driftfile ...   makestep 1.0 3   rtcsync

# ---- hostname ----
hostnamectl                                   # all three names
sudo hostnamectl set-hostname NAME            # PERSISTENT (use this one)
hostname NAME                                 # transient only, lost on reboot
hostname -f                                   # FQDN (needs /etc/hosts or DNS entry)
# keep /etc/hostname and /etc/hosts in agreement

# ---- locale ----
locale                       locale -a
sudo locale-gen en_US.UTF-8                   # Ubuntu
sudo update-locale LANG=en_US.UTF-8           # Ubuntu -> /etc/default/locale
sudo localectl set-locale LANG=en_US.UTF-8    # RHEL -> /etc/locale.conf
export LC_ALL=C          # put this in scripts that parse command output
```

---

## Connections

- **Parent Node:** [[11 - Disks and Filesystems]]
- **Related:** [[Cron Jobs]] (clock/TZ affects scheduling), [[Writing Scripts]] (`LC_ALL=C`, portable parsing), [[Firewall]] (UDP 123 for NTP server role), [[Boot Sequence & Kernel]] (machine-id after cloning), [[SSH & Tunneling]], [[Network Troubleshooting]], [[NFS, autofs & Samba]] (Kerberos clock-skew tolerance)
