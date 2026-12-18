---
title: "06 - Server Review"
parent: "[[Linux Roadmap]]"
order: 6
status: core-concept
difficulty: medium
tags: [devops, linux, server-review, troubleshooting, logs, monitoring, sysadmin]
category: Linux Roadmap
outcome: "Size up an unfamiliar or misbehaving server in about a minute: load, memory, disk, processes, network and recent errors."
verified: 2026-12-17
---

# 06 - Server Review

**Parent:** [[Linux Roadmap]] | **Previous:** [[05 - Text Processing|05 - Text Processing]] | **Next:** [[07 - Process Management|07 - Process Management]]

> [!info] Core Spine Node
> **Server Review** is your first 60-second triage checklist whenever you [[SSH & Tunneling|SSH]] into an unfamiliar, slow, or misbehaving Linux server. Before changing configurations or restarting services, inspect **uptime/load averages**, **authentication logs**, **active services**, and **available memory/disk capacity** to build an accurate situational picture.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Uptime and Load]]: Read `uptime`, `w`, `/proc/uptime`, and `/proc/loadavg` correctly
1. [[Authentication Logs]]: Find authentication events on RHEL and Ubuntu, with or without rsyslog
1. [[Services Running]]: Produce a service inventory: failed, running, enabled, disabled, masked, timers, sockets
1. [[Available Memory / Disk]]: Read `free -h` and `/proc/meminfo` correctly: used, free, buff/cache, shared, **available**, swap

## 1. Uptime and Load Averages (`uptime`, `w`, `who`)

```bash
uptime
# Output: 21:45:12 up 47 days, 6:14, 2 users, load average: 1.42, 0.98, 0.65
```

- **Interpreting Load Averages (`1 min`, `5 min`, `15 min`):**
  - Load average measures the average number of processes either **running on CPU** or **waiting in uninterruptible I/O sleep (`D` state — disk/network I/O)**.
  - Always compare load average against your CPU core count (`nproc`):
    - On a **4-vCPU** host (`nproc` = `4`), a load of `2.00` = ~50% utilization (healthy); a load of `12.00` = severe CPU or disk I/O saturation.
  - Check trend direction: `1.42, 0.98, 0.65` means load is **rising**; `0.40, 1.20, 3.80` means an earlier spike is **recovering**.
- **`w` & `last -n 10`:** Shows who is currently logged in, from what IP, what command they are running, and recent reboot/login history (`last reboot`).

---

## 2. Authentication Logs (Detecting Brute-Force & Sudo Activity)

Audit SSH logins, failed password attempts, and `sudo` privilege escalations across distributions:

| Distribution Family | Auth Log Location / `journalctl` Command |
| :--- | :--- |
| **Ubuntu** | `/var/log/auth.log` or `sudo journalctl -u ssh -n 50` |
| **RHEL** | `/var/log/secure` or `sudo journalctl -u sshd -n 50` |

```bash
# Inspect recent failed SSH login attempts (Debian/Ubuntu)
sudo grep "Failed password" /var/log/auth.log | tail -n 20

# Count top offending IP addresses hammering SSH
sudo grep "Failed password" /var/log/auth.log | awk '{print $(NF-3)}' | sort | uniq -c | sort -nr | head -n 10

# Audit all sudo commands executed recently
sudo journalctl _COMM=sudo -n 30 --no-pager
```

**Practice:**

- [ ] Inspect `/var/log/auth.log` (or `/var/log/secure`) to verify recent SSH logins and `sudo` invocations

---

## 3. Services Running & Listening Sockets (`systemctl`, `ss`)

```bash
# List all active running systemd services
systemctl list-units --type=service --state=running

# Immediately spot any crashed / failed services!
systemctl --failed

# Check every process actively listening on TCP/UDP ports
sudo ss -tulpn
```

**Practice:**

- [ ] Run the full 60-second triage sequence (`uptime`, `nproc`, `free -h`, `df -hT`, `df -i`, `systemctl --failed`, `sudo ss -tulpn`) on a Linux VM

---

## 4. Available Memory & Disk Capacity (`free`, `df`, `du`)

### Memory & Swap (`free -h`)
```bash
free -h
#               total        used        free      shared  buff/cache   available
# Mem:          15Gi         4.2Gi       1.1Gi     120Mi       9.8Gi        10.7Gi
# Swap:         2.0Gi        0B          2.0Gi
```
- **Look at `available`, NOT `free`!** Linux aggressively uses idle RAM for disk `buff/cache` to accelerate filesystem reads and immediately reclaims it when applications need memory.
- Check kernel OOM kills if a process vanished mysteriously: `sudo dmesg -T | grep -i -E "oom|killed process"`.

### Disk Space & Inode Exhaustion (`df -h`, `df -i`, `du`)
```bash
# Check mounted filesystem space usage (-h human-readable, -T filesystem type)
df -hT

# Check INODE usage! (A disk with 50% free GBs but 100% used inodes causes "No space left on device"!)
df -i

# Find the top 10 largest directories under /var
sudo du -h --max-depth=1 /var 2>/dev/null | sort -hr | head -n 10
```

> [!warning] The "Deleted File Still Held Open" Disk Trap
> If `df -h` shows `/` is 100% full, yet `du -sh /*` only accounts for 40% of the disk, a running process (like Nginx or Java) still holds an open file descriptor to a deleted log file. Locate it with `sudo lsof +L1` and reload/restart that service to release the blocks.

**Practice:**

- [ ] Practice finding large files with `du -h --max-depth=2` and checking `dmesg -T` for kernel errors

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[05 - Text Processing|05 - Text Processing]] | **Next:** [[07 - Process Management|07 - Process Management]]
- **Related Notes:** [[09 - Service Management (systemd)]], [[11 - Disks and Filesystems]], [[15 - Troubleshooting]], [[SSH & Tunneling|SSH]]
