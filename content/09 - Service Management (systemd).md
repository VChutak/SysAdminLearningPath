---
title: "09 - Service Management (systemd)"
parent: "[[Linux Roadmap]]"
order: 9
status: core-concept
difficulty: medium
aliases:
  - "09 - Service Management systemd"
tags: [devops, linux, systemd, systemctl, journalctl, daemons, services]
category: Linux Roadmap
verified: 2026-12-15
outcome: "Run, enable, debug and write systemd services and timers, and read their logs when they fail to start."
---

# 09 - Service Management (systemd)

**Parent:** [[Linux Roadmap]] | **Previous:** [[08 - User Management]] | **Next:** [[10 - Package Management]]

> [!info] Core Spine Node
> **systemd** is the modern init system (`PID 1`) and service manager across virtually all enterprise Linux distributions (Ubuntu/Debian, RHEL/Rocky/Alma, SUSE, Arch). It parallelizes boot startup, supervises background daemons with automatic restart policies, enforces cgroup resource limits, and centralizes structured logs via **`journald`**.

> [!tip] RHCSA (RHEL 10) tasks in this spine
> - **Start, stop and check the status of network services**; **configure services to start automatically at boot** (`systemctl enable --now`): [[Starting - Stopping Services]], [[Checking Service Status]]
> - **Locate and interpret system log files and journals**; **preserve system journals** (persistent journal): [[Checking Service Logs]]
> - **Schedule tasks using systemd timer units** (and at/cron): [[Creating New Services]], [[Cron Jobs]]
> - **Configure systems to boot into a specific target automatically**: [[systemd Targets]]

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Creating New Services]]: Explain what a unit file is, where unit files live, and which one wins
1. [[Checking Service Logs]]: Read the logs of any service quickly (`journalctl -u`, `-f`, `-e`, `-n`)
1. [[MTA Basics]]: Name the parts of mail delivery: **MUA, MSA, MTA, MDA** and where mailboxes live
1. [[Starting / Stopping Services]]: Start, stop, restart, and reload services, and choose the right one
1. [[Checking Service Status]]: Read every line of `systemctl status` output and know what it tells you
1. [[CUPS Printing]]: Explain what **`cupsd`**, a **queue**, a **filter** and **IPP Everywhere** (driverless printing) are
1. [[Databases for Operators]]: Install and start **PostgreSQL** and **MariaDB** on RHEL and Ubuntu, and find their data, config and log files

## 1. Starting, Stopping & Checking Service Status (`systemctl`)

```bash
# Check live service status, PID, memory footprint, cgroup tree & recent log lines
systemctl status nginx

# Start, stop, restart, or gracefully reload configuration without dropping connections
sudo systemctl start nginx
sudo systemctl stop nginx
sudo systemctl restart nginx
sudo systemctl reload nginx

# Enable (start automatically on boot) vs. Disable
sudo systemctl enable nginx
sudo systemctl disable nginx

# Enable AND start immediately in one command!
sudo systemctl enable --now nginx

# Mask (symlink to /dev/null — prevents manual or dependency-triggered startup)
sudo systemctl mask postfix
```

**Practice:**

- [ ] Inspect `systemctl status sshd` (or `ssh`), `systemctl list-dependencies nginx`, and `systemctl --failed`

---

## 2. Checking Service Logs (`journalctl`)

**`journalctl`** queries binary structured logs captured by `systemd-journald`:

```bash
# Follow (-f) live logs for a specific unit (-u)
sudo journalctl -u nginx -f

# View logs since the last boot (-b) with timestamps and priority >= error (-p err)
sudo journalctl -b -p err --no-pager

# Filter logs by exact time window
sudo journalctl -u orders-api --since "2026-11-19 20:00:00" --until "2026-11-19 21:30:00"

# Check disk space consumed by systemd journal & vacuum logs older than 7 days
journalctl --disk-usage
sudo journalctl --vacuum-time=7d
```

**Practice:**

- [ ] Query service logs using `journalctl -u <service> --since "1 hour ago" -p warning`

---

## 3. Creating New Custom Services (`/etc/systemd/system/*.service`)

Never run production web apps or exporters inside `tmux`/`screen` or ad-hoc `nohup` commands—wrap them in a **systemd unit file** with automatic restarts, non-root execution, and resource limits:

### Example: `/etc/systemd/system/orders-api.service`
```ini
[Unit]
Description=Orders REST API Service
Documentation=https://wiki.internal/orders-api
After=network-online.target postgresql.service
Wants=network-online.target
# Restart rate limit: these belong in [Unit] (in [Service] systemd ignores StartLimitIntervalSec)
StartLimitIntervalSec=60s
StartLimitBurst=5

[Service]
Type=exec
User=orders
Group=orders
WorkingDirectory=/opt/orders-api
EnvironmentFile=/etc/orders-api/prod.env
ExecStart=/opt/orders-api/bin/server --port 8080

# Self-healing automatic restart policy
Restart=always
RestartSec=5s

# Resource & Security Hardening
LimitNOFILE=65536
MemoryMax=1G
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/log/orders-api

[Install]
WantedBy=multi-user.target
```

### Activating or Modifying Unit Files
Whenever you create or edit any `.service` file, you **must** reload the systemd manager daemon before restarting the service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now orders-api
sudo systemctl status orders-api
```

> [!tip] Safe Overrides with `systemctl edit`
> Never edit vendor unit files in `/usr/lib/systemd/system/` directly—package upgrades will overwrite your changes! Run **`sudo systemctl edit nginx`**, which creates an override drop-in at `/etc/systemd/system/nginx.service.d/override.conf` that survives package updates.

**Practice:**

- [ ] Write a custom `/etc/systemd/system/myapp.service` unit running as a dedicated non-root user with `Restart=always`, run `systemctl daemon-reload`, and test auto-recovery by killing its PID (`sudo kill -9 <PID>`)

---

## 4. Classic System Services: Mail and Printing

Two older services still appear on real systems and in LPIC-1 (108.3 and 108.4):
- **[[MTA Basics]]**: a local mail transfer agent (Postfix) so that `cron`, RAID and disk-health warnings sent to `root` actually reach someone; `/etc/aliases`, `newaliases`, `~/.forward`, `mailq`
- **[[CUPS Printing]]**: the print scheduler `cupsd`, queues and jobs with `lpadmin`, `lpstat`, `lp`/`lpr`, `cancel`/`lprm`, and why `cups-browsed` should be off on servers

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[08 - User Management]] | **Next:** [[10 - Package Management]]
- **Related Notes:** [[06 - Server Review]], [[08 - User Management]], [[12 - Booting Linux]], [[16 - Containerization]], [[MTA Basics]], [[CUPS Printing]]
