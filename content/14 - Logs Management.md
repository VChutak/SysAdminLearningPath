---
title: "14 - Logs Management"
parent: "[[Linux Roadmap]]"
order: 14
status: core-concept
difficulty: medium
aliases:
  - "Logs Management"
tags: [linux, logging, journald, rsyslog, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-23
outcome: "Find, filter and keep logs with journald and rsyslog, rotate them, and use them to explain what happened and when."
---

# 14 - Logs Management


> [!abstract] Spine node
> Where a Linux host writes what it is doing, how to read it fast, how long it is kept, and how to ship it elsewhere. The sub-nodes are listed below; this page gives the map and the RHCSA tasks.

## Where each topic lives

| Question | Note |
| :--- | :--- |
| Which file or journal holds this event? | [[Logs Location]] |
| How do journald and rsyslog fit together, and how do I route messages? | [[System Logging]] |
| How do I find the one line that matters? | [[Reading & Filtering Logs]], [[Checking Service Logs]] |
| Why is `/var` full, and how long are logs kept? | [[Log Rotation]] |
| How do I collect logs from many hosts? | [[Centralized Logging]] |

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Logs Location]]: Name the right log file for any common subsystem on **RHEL and Ubuntu**
1. [[System Logging]]: Explain **who collects what**: kernel, services and applications → `journald` → `rsyslog` → files / remote servers
1. [[Reading & Filtering Logs]]: Follow logs **live** and navigate huge files without loading them (`tail -F`, `less`)
1. [[Log Rotation]]: Explain **what rotation is** (rename → new file → signal → compress → delete old) and why open file descriptors make it tricky
1. [[Centralized Logging]]: In auto-scaling cloud fleets, Kubernetes clusters, and ephemeral VMs, individual servers are cattle, not pets—if a compromised host is wiped by an

## Two systems, side by side

- **systemd-journald** collects everything (kernel, services, `logger`) in a binary, indexed journal read with `journalctl`. On RHEL 8, 9 and 10 it is **volatile by default**: it lives in `/run/log/journal` and is lost at reboot until `/var/log/journal` exists.
- **rsyslog** reads the journal and writes text files: `/var/log/messages`, `/var/log/secure`, `/var/log/cron`, `/var/log/maillog` on RHEL; `/var/log/syslog` and `/var/log/auth.log` on Ubuntu.
- **logrotate** rotates the text files; journald limits itself (`SystemMaxUse=`).

> [!example] RHCSA (RHEL 10) logging tasks, in exam form
> ```bash
> # Preserve the journal across reboots
> mkdir -p /var/log/journal
> systemd-tmpfiles --create --prefix /var/log/journal
> systemctl restart systemd-journald && journalctl --flush
> journalctl --list-boots                      # more than one entry after the next reboot
> # Or as a setting (RHEL 10 has no /etc/systemd/journald.conf to edit; use a drop-in)
> mkdir -p /etc/systemd/journald.conf.d
> printf '[Journal]\nStorage=persistent\n' > /etc/systemd/journald.conf.d/persistent.conf
> # Locate and interpret
> journalctl -u sshd -p err --since today      # one unit, err and worse, today
> journalctl -b -1 -p warning                  # previous boot (needs persistence)
> journalctl _PID=1234 ; journalctl -k         # by field; kernel only
> grep -i fail /var/log/secure | tail          # authentication events
> ausearch -m AVC -ts recent                   # SELinux denials (/var/log/audit/audit.log)
> # Write a test message and find it in both systems
> logger -p local3.warning "exam test"
> journalctl -t "$USER" -n 5; tail -n 3 /var/log/messages
> ```

## Capstone task

> [!example] Scenario
> An auditor asks you to keep system logs across reboots, rotate an application log weekly, and show every error from one service since yesterday.

Use a test VM.

- [ ] Make the journal persistent (`Storage=persistent`, or create `/var/log/journal`), restart `systemd-journald`, reboot, and check that `journalctl --list-boots` shows more than one boot
- [ ] Show only errors and worse from `sshd` (RHEL) or `ssh` (Ubuntu) since yesterday: `journalctl -u <unit> -p err --since yesterday`
- [ ] Send a test message with `logger -p local0.warning "capstone test"` and find it in the journal and in the rsyslog file (Debian 12+ and Fedora have no rsyslog by default: install it first with `apt install rsyslog` or `dnf install rsyslog`, then `systemctl enable --now rsyslog`)
- [ ] Add an rsyslog rule that writes `local0.*` to `/var/log/capstone.log`, check it with `rsyslogd -N1`, and restart rsyslog
- [ ] Write a logrotate rule for `/var/log/capstone.log`: weekly, 4 rotations, compressed; test it with `logrotate -d`, then force one rotation with `logrotate -f`
- [ ] Cap the journal at 200 MB with `SystemMaxUse=` and check the usage with `journalctl --disk-usage`

Done when all four checks still pass after a reboot: persistent journal, rsyslog file, rotated copies, journal size limit.
