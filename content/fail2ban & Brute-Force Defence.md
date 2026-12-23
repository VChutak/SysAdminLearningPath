---
title: "fail2ban & Brute-Force Defence"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Fail2ban"
  - "Fail2ban and Brute Force Defence"
  - "fail2ban"
tags: [devops, linux, security, fail2ban, brute-force, ssh, firewall, hardening]
category: Linux Roadmap
verified: 2026-12-14
---

# fail2ban & Brute-Force Defence

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node
> [[Sudoers & PAM]] covered `pam_faillock` — locking an *account* out after repeated failed local login attempts. fail2ban addresses a related but distinct problem: a remote attacker hammering a *network-facing service* (most commonly SSH) with repeated login attempts from the outside. Rather than locking the account, fail2ban blocks the **source IP** at the firewall level, which is both more effective against this specific threat and avoids a nasty side effect PAM-based lockouts have in this scenario (Section 5).

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective (fail2ban is not in RHEL's own repositories) |
> | **CompTIA Linux+ (XK0-006)** | **3.4** Account hardening. Topics: brute-force mitigation, fail2ban jails, log-driven blocking |
> | **LPIC-1 (v5.0)** | Not tested: LPIC-2 territory (212 System Security) |
> | **LFCS** | Not listed |

---

## 1. The Threat: Automated Brute-Force and Credential Stuffing

> [!model] Mental model: read the logs, count failures, ban the source
> fail2ban watches log files (or the journal), matches failed logins with a regular expression, and counts them per IP. When one address fails too often within a time window, it runs an action, usually a firewall rule that bans that IP for a while. It reduces noise and slows guessing; it does not replace key-only SSH or strong passwords.

```flow
dir: right
title: One fail2ban jail
log lines | Failed password from 203.0.113.9
-> filter regex
count per IP | within findtime
-> maxretry reached
action | firewall ban for bantime
```

Any server with SSH exposed to the internet will, within minutes of going online, start receiving automated login attempts — not from a targeted human attacker, but from botnets continuously scanning the entire internet for any reachable SSH port and trying common usernames (`root`, `admin`, `ubuntu`) and password lists. This isn't a hypothetical; it's one of the most universally observed phenomena in real-world sysadmin work — checking `/var/log/auth.log` or `/var/log/secure` on literally any internet-facing server reveals this traffic almost immediately.

```bash
grep "Failed password" /var/log/auth.log | tail -20     # Ubuntu with rsyslog
grep "Failed password" /var/log/secure | tail -20       # RHEL family
journalctl -u ssh -u sshd --since today | grep "Failed password"   # any systemd system
```
Debian 12 and some minimal Ubuntu installs have no `/var/log/auth.log` at all because rsyslog isn't installed; the journal is the only source there.
A single weak or reused password, left exposed long enough, will eventually be guessed by sheer automated volume. fail2ban's purpose is narrow and specific: **notice this pattern happening and automatically block the source before it succeeds** — not to replace strong passwords/key-based auth, but to add a second, automated layer behind them.

---

## 2. How fail2ban Actually Works, Conceptually

```
Log file (auth.log/secure)  →  Filter (regex pattern)  →  Match counted  →  Threshold exceeded  →  Action (ban)
```
fail2ban is fundamentally a **log-watching daemon**. It doesn't intercept connections directly or sit in the network path itself — it continuously tails specific log files, applies a regex pattern (a "filter") to recognize a failed-attempt line, counts matches per source IP within a configurable time window, and once a threshold is crossed, executes an "action" — almost always inserting a firewall rule that drops all further traffic from that IP.

This log-watching design has one important practical consequence worth understanding early: **fail2ban reacts after the fact.** A handful of attempts always get through before a ban takes effect — it reduces the volume of a sustained attack dramatically, rather than preventing the very first attempt. This is why it's described as a *layer*, not a replacement for actually strong authentication.

---

## 3. Core Concepts: Jails, Filters, and Actions

| Concept | What it is | Where it lives |
| :--- | :--- | :--- |
| **Jail** | A complete monitoring rule for one specific service — which log to watch, which filter to apply, the threshold, the ban duration | `/etc/fail2ban/jail.conf` (never edit directly) and `/etc/fail2ban/jail.local` (your overrides) |
| **Filter** | The regex pattern defining what counts as a "failed attempt" in that service's log format | `/etc/fail2ban/filter.d/*.conf` |
| **Action** | What actually happens on a ban — almost always a firewall rule insertion | `/etc/fail2ban/action.d/*.conf` |

> [!warning] Never edit `jail.conf` directly
> Exactly the same principle as never hand-editing `/etc/sudoers` directly ([[Sudoers & PAM]]) — `jail.conf` is the package-maintained default file, overwritten on every fail2ban update. All real customization belongs in `jail.local`, which fail2ban reads *after* `jail.conf` and which package upgrades never touch. This is a recurring, important pattern across Linux configuration generally: a `.conf` default plus a `.local`/`.d` override convention protects customizations from being silently wiped by the next update.

---

## 4. A Real, Minimal `jail.local`

```ini
# /etc/fail2ban/jail.local
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 5

[sshd]
enabled = true
port    = ssh
logpath = %(sshd_log)s
backend = %(sshd_backend)s
```

> [!note] Install and backend by distribution
> - **RHEL 9/10**: fail2ban is in EPEL (on RHEL: enable the CodeReady Builder repo, then `dnf install https://dl.fedoraproject.org/pub/epel/epel-release-latest-10.noarch.rpm`; on Rocky/Alma: `dnf install epel-release`), then `dnf install fail2ban fail2ban-firewalld`. The `fail2ban-firewalld` package drops `/etc/fail2ban/jail.d/00-firewalld.conf`, which sets firewalld as the ban action.
> - **Ubuntu:** `apt install fail2ban`. Where there is no `auth.log`, set `backend = systemd` in the `[sshd]` jail so fail2ban reads the journal instead of a file that doesn't exist (a missing log file stops the jail from starting).
- `maxretry = 5`, `findtime = 10m`: if 5 failed attempts are seen from the same IP within a 10-minute window, it's banned.
- `bantime = 1h`: the ban lasts one hour, after which the IP is automatically unbanned and can try again — deliberately not permanent by default, since banning indefinitely can lock out a legitimate user who simply mistyped a password a few times, or punish an entire shared NAT'd network (an office, a university) for one bad actor behind the same public IP.
- `[sshd]` enables the pre-built jail specifically for SSH — fail2ban ships with ready-made filters for SSH and many other common services (nginx auth, Postfix, WordPress login pages) out of the box; enabling a jail is usually this short, since the actual regex pattern already exists in `filter.d/sshd.conf`.

```bash
systemctl status fail2ban
fail2ban-client status                 # list active jails
fail2ban-client status sshd            # show currently banned IPs for the sshd jail specifically
fail2ban-client set sshd unbanip 203.0.113.50   # manually unban a specific IP
```

---

> [!lab] Lab `f2b-sshd`: Ban SSH brute-forcers with fail2ban
> Enable the `sshd` jail without touching `jail.conf`: ban after 3 failures within 10 minutes, for 1 hour. This machine has no iptables, so use the nftables ban action. The check attacks your sshd from `10.60.0.2` and expects that address to be banned and blocked.
>
> ```bash
> lab setup f2b-sshd
> lab shell
> lab check f2b-sshd
> ```
>
> - [ ] Lab `f2b-sshd` passed

**Practice:**

- [ ] Install fail2ban and confirm the `sshd` jail is enabled by default (`fail2ban-client status`)
- [ ] Deliberately fail an SSH login several times from a test machine and confirm the IP actually appears banned, then manually unban it

## 5. Why Blocking the IP (Not the Account) Is the Right Layer Here

A tempting-sounding alternative is "just lock the account after N failures," which is exactly what `pam_faillock` already does for *local* logins (see [[Sudoers & PAM]]). Applied naively to a public-facing SSH service, this backfires badly:

> [!danger] Account-lockout-based defense against a remote attacker is a self-inflicted denial of service
> If failed SSH attempts locked the *account* rather than blocking the *source IP*, an attacker could deliberately and repeatedly fail logins as a **legitimate username** (your actual admin's username, which is often guessable or already known) purely to lock that real account out — denying the legitimate admin access, with zero need to ever guess the actual password. Blocking the IP instead means the attacker only ever hurts their own ability to connect, never the legitimate account's ability to log in from anywhere else.

This is the core reason fail2ban (IP-based, firewall-level) and `pam_faillock` (account-based, local) are complementary tools solving genuinely different problems, not interchangeable options for the same one.

---

## 6. fail2ban Is a Layer, Not a Substitute for Real Hardening

> [!tip] The actual highest-impact SSH hardening step
> The single most effective real-world defense against SSH brute-forcing isn't fail2ban at all — it's **disabling password authentication entirely** (`PasswordAuthentication no` in `/etc/ssh/sshd_config`) and requiring key-based authentication only. A correctly-configured SSH key simply cannot be brute-forced in any practical timeframe, which makes the entire attack category irrelevant rather than merely slowed down. fail2ban remains valuable as defense-in-depth (it still reduces log noise and resource consumption from constant failed attempts, and covers any service where key-only auth isn't an option), but it should never be the *only* layer relied on for SSH specifically.

Other complementary layers commonly seen together in a real hardened configuration:
- **sshd's own penalties** (OpenSSH 9.8 and later, on by default through `PerSourcePenalties`): sshd itself refuses an address for a while after failed logins or unauthenticated connections, and logs `drop connection ... penalty: failed authentication`. It only protects sshd and does not touch the firewall, so fail2ban still matters for other services and for longer bans. RHEL 10 and Ubuntu 25.04+ have it; Ubuntu 24.04 (OpenSSH 9.6) does not. Check with `sudo sshd -T | grep -i penalt`
- Moving SSH off port 22 (reduces automated scanner noise significantly, though it's "security through obscurity" — not a real barrier against a targeted attacker who simply port-scans). On RHEL also run `semanage port -a -t ssh_port_t -p tcp 2222` and open the port in firewalld, or sshd fails to bind (see [[SELinux]])
- A firewall allowlist restricting SSH to known source IP ranges where feasible (an office VPN range, for instance)
- `PermitRootLogin no` (RHEL 9/10 and current OpenSSH default to `prohibit-password`, which still allows root with a key) — forcing even legitimate admins to authenticate as a named user and `sudo` from there, directly tying back into [[Sudoers & PAM]]'s accountability argument for sudo in the first place

**Practice:**

- [ ] Compare `PasswordAuthentication no` (key-only SSH) against fail2ban alone, and articulate why the former eliminates the threat category rather than merely slowing it down

---

## 7. What You Will Actually Encounter at Work

- **"I can't SSH in anymore from this network" — and it's your own fail2ban ban.** An extremely common real self-inflicted incident: typing a password wrong a few times in a row (a genuinely different keyboard layout after connecting from a new location, for instance) and getting auto-banned by your own server's fail2ban. Recovery means reaching it another way (console access, a different network, or an already-open session) to run `fail2ban-client set sshd unbanip <your IP>`.
- **Reviewing `fail2ban-client status sshd` after an incident** to see which IPs were banned and how often — a quick, concrete way to gauge how much automated attack traffic a given server actually receives, often surprising to someone new to running an internet-facing service.
- **A shared office/NAT IP getting banned, affecting multiple legitimate users at once.** A real tradeoff of IP-based banning — worth whitelisting known-trusted IP ranges (`ignoreip` in `jail.local`) for exactly this reason.
- **Extending fail2ban to a custom application's own login log**, not just SSH — writing a new filter regex matching that application's specific "login failed" log line format, and a matching jail definition, is a common real task when a custom web app's login page itself becomes a brute-force target.
- **Confirming fail2ban's bans are actually reaching the firewall.** fail2ban typically manages this via `iptables`/`nftables` rules (or `firewalld` rich rules / ipsets on RHEL-family systems with `fail2ban-firewalld`; check with `firewall-cmd --list-rich-rules` or `firewall-cmd --get-ipsets`) — if bans in `fail2ban-client status` don't seem to actually block traffic, checking the underlying firewall rule table directly (`iptables -L` or `nft list ruleset`) is the next troubleshooting step, since fail2ban itself has no independent enforcement power beyond inserting those rules.

**Practice:**

- [ ] Check which firewall backend fail2ban is using on your system (`iptables -L` or `nft list ruleset`) and locate the rule it inserted

---

## 8. Advanced / Troubleshooting

- **Escalating ban times**: `bantime.increment = true` in `jail.local` makes each subsequent ban for the same IP progressively longer — turns a persistent attacker's bans from "1 hour, 1 hour, 1 hour..." into exponentially growing durations, without permanently banning a possibly-legitimate user on a single mistake.
- **`findtime` vs `bantime` vs `maxretry` interaction**: these three settings together define the actual detection sensitivity — a very short `findtime` with a high `maxretry` can effectively disable the jail (the attacker's attempts fall outside the window before reaching the threshold), while overly aggressive settings on a very short `findtime`/low `maxretry` increase false positives against legitimate users who occasionally mistype.
- **fail2ban vs. `sshguard` and `sshd` built-in options**: `sshguard` is a lighter-weight alternative with a similar goal; `sshd_config`'s own `MaxAuthTries` and `LoginGraceTime` directives provide some native, simpler mitigation without a separate daemon at all — worth knowing these alternatives exist, even if fail2ban remains the most common and flexible real-world choice due to its multi-service filter library.
- **Cloud/cluster environments and ephemeral IPs**: in environments behind a load balancer or reverse proxy (see [[Web Servers & Reverse Proxy]]), the IP fail2ban sees in the log may be the proxy's own IP, not the real client's, unless the application/proxy is correctly configured to log the real originating IP (`X-Forwarded-For`) — a real, commonly-missed gotcha that silently makes fail2ban useless (it ends up "banning" the trusted proxy itself) until the logging chain is fixed.
- **IPv6 considerations**: a ban on an IPv4 address doesn't automatically cover an attacker's IPv6 range, and vice versa — modern fail2ban versions support both, but jail configuration and the underlying firewall backend need to be confirmed to actually be handling both address families, tying back to [[IPv6 Basics]]'s broader point that IPv6 is easy to overlook when hardening was originally designed IPv4-only.
- **Centralizing fail2ban alerts**: fail2ban can be configured to send a ban notification (email, or forwarded to a central logging/alerting pipeline — see [[Centralized Logging]]) rather than only recording it locally, which matters at fleet scale where nobody is routinely checking `fail2ban-client status` on every individual host by hand.

**Practice:**

- [ ] Create a `jail.local` overriding `bantime`/`findtime`/`maxretry`, and confirm `jail.conf` itself remains untouched

---

## Self-Check

> [!question]- Why put settings in `jail.local` or `jail.d/*.conf` rather than `jail.conf`?
> `jail.conf` belongs to the package and is replaced on upgrade. Local files override it and survive updates.

> [!question]- With `maxretry = 5`, `findtime = 10m`, `bantime = 1h`, when is an IP banned and for how long?
> After 5 failures from that IP within any 10-minute window; the ban lasts one hour.

> [!question]- Why does fail2ban block the source IP instead of locking the account?
> Account lockout lets an attacker lock out a real admin on purpose. IP bans stop the attacker without denying the legitimate user.

> [!question]- The sshd jail won't start on a Debian 12 server. What is the likely cause?
> No `/var/log/auth.log` (rsyslog not installed). Set `backend = systemd` for the jail.

> [!question]- How do you unban an address?
> `fail2ban-client set sshd unbanip 203.0.113.50`

> [!question]- What are a jail, a filter and an action in fail2ban?
> A jail ties it together for one service: which log to watch, the limits, and what to do. A filter is the set of regexes that recognise a failure in that log. An action is what happens on a ban, usually a firewalld or nftables rule.

> [!question]- How do you check that a filter actually matches your log lines?
> `fail2ban-regex /var/log/secure /etc/fail2ban/filter.d/sshd.conf` (or `fail2ban-regex systemd-journal sshd`); it reports how many lines matched.

> [!question]- Why must your own admin network be in `ignoreip`?
> So a few mistyped passwords from your office, VPN or monitoring host can't ban you from your own servers.

> [!question]- What does `bantime.increment = true` add?
> Repeat offenders get longer bans each time, so a persistent attacker is kept out much longer than a one-off mistake.

> [!question]- On a host where sshd allows only keys, what does fail2ban still add?
> Less log noise and less load from scanners, and protection for other services (web logins, mail authentication) that still accept passwords. Key-only SSH remains the main defence.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Jail status | `fail2ban-client status` / `fail2ban-client status sshd` |
| Unban | `fail2ban-client set sshd unbanip IP` |
| Test a filter against a log | `fail2ban-regex /var/log/secure /etc/fail2ban/filter.d/sshd.conf` |
| Test against the journal | `fail2ban-regex systemd-journal sshd` |
| Never ban these | `ignoreip = 127.0.0.1/8 10.0.0.0/8` in `[DEFAULT]` |
| Growing bans | `bantime.increment = true` |
| Reload after edits | `fail2ban-client reload` |

---

## Connections
- **Parent Node:** [[18 - Security Hardening]]
- **Related Notes:** [[Sudoers & PAM]], [[TLS Certificates|TLS Certificates (openssl, certbot)]], [[Web Servers & Reverse Proxy]], [[Centralized Logging]], [[IPv6 Basics]]
