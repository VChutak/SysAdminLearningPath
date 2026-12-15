---
title: "14 - Logs Management"
parent: "[[Linux Roadmap]]"
order: 14
status: core-concept
aliases:
  - "Logs Management"
tags: [linux, logging, journald, rsyslog, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
---

# 14 - Logs Management

**Master Index:** [[Linux Roadmap]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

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
