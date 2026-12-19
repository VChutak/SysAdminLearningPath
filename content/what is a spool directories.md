---
title: "what is a spool directories"
parent: "[[Basic Commands]]"
status: sub-node
tags: [linux]
author: me
created: 2026-12-19
---

# what is a spool directories

**Parent:** [[Basic Commands]]

# Linux Spool Directories (`/var/spool`)

A **spool** (Simultaneous Peripheral Operations On-Line) is a persistent holding queue under `/var/spool/` where data waits on disk until a background daemon, hardware device, or user processes it. Unlike `/tmp`, files in `/var/spool/` survive reboots so queued jobs are never lost during crashes or power outages.

---

## Common Spool Directories

| Path | Service / Subsystem | What It Queues |
| :--- | :--- | :--- |
| **`/var/spool/mail/`** | Local Mail (`mbox`) | Delivered incoming mail waiting to be read by local users (`/var/mail` symlink). |
| **`/var/spool/postfix/`** | Postfix MTA | In-transit email queues (`incoming`, `active`, `deferred`, `hold`). |
| **`/var/spool/cron/`** | `cron` (`crond`) | Per-user scheduled `crontab` files (stored at `/var/spool/cron/crontabs/` on Debian/Ubuntu). |
| **`/var/spool/at/`** | `atd` | One-time scheduled jobs created with the `at` and `batch` commands. |
| **`/var/spool/cups/`** | CUPS Printing | Print jobs (`c*` control metadata and `d*` document files) waiting for a physical or network printer. |
| **`/var/spool/anacron/`** | `anacron` | Timestamp files tracking the last run date of periodic daily/weekly/monthly tasks. |
| **`/var/spool/plymouth/`** | Plymouth | Early-boot splash screen state and log messages captured before root filesystem switch. |
| **`/var/spool/rsyslog/`** | `rsyslog` | Disk-assisted queue buffers holding logs when a remote SIEM/syslog server goes unreachable. |

---

## Key Operational Traits

- **Crash-Safe Persistence:** Backed by disk rather than RAM (`tmpfs`), allowing daemons to resume queued work after a reboot.
- **Strict Ownership & Permissions:** Usually owned by `root` or the specific service user (e.g., `postfix`, `lp`) with restrictive permissions (`0700` or `0750`) to prevent queue tampering.
- **Disk Exhaustion Risk:** If a consumer stalls (e.g., a broken printer, unreachable SMTP relay, or dead remote log server), spool directories can grow silently and fill `/var`.
