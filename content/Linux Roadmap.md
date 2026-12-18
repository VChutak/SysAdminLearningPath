---
title: "Linux Roadmap"
status: index
aliases:
  - "00 - DevOps Roadmap Index"
  - "00 - Linux Roadmap Index"
  - "01 - Operating Systems"
  - "Linux Roadmap Master Index"
tags: [devops, linux, roadmap, index, operating-systems, cli]
category: Linux Roadmap
verified: 2026-12-17
---

# Linux Roadmap Master Index

**Canvas:** [[Linux-Roadmap.canvas|Visual Roadmap]]

> [!info] Roadmap Overview
> This index tracks all 22 primary yellow spine nodes from the **Linux Roadmap** (`roadmap.sh/linux`), organized in sequential flow from basic terminal navigation through processes, storage, networking and containers, up to security, automation, monitoring, backups and the cloud.

---

## Spine Progression (Sequential Learning Path)

1. [[01 - Navigation Basics]] — `pwd`, `ls`, `cd`, `mkdir`, `rm`, `cp`, `mv`, and the Linux Filesystem Hierarchy Standard (`FHS`)
2. [[02 - Editing Files]] — Terminal text editing mastery with **Vim** and **Nano**
3. [[03 - Shell and Other Basics]] — `$PATH`, environment variables, `man`/`--help`, I/O redirection (`>`, `>>`, `2>&1`), and `sudo`
4. [[04 - Working with Files]] — `chmod`/`chown`/`umask`, `tar`/`gzip`/`zstd`, copying/renaming, and soft vs. hard links (`ln`)
5. [[05 - Text Processing|05 - Text Processing]] — `stdin`/`stdout`/`stderr`, pipes (`|`), `grep`, `awk`, `sed`, `cut`, `sort`, `uniq`, `wc`, `head`/`tail`, `tee`
6. [[06 - Server Review]] — Rapid triage of `uptime`/load averages, authentication logs, active services, and RAM/disk capacity
7. [[07 - Process Management|07 - Process Management]] — Foreground/background jobs (`&`, `fg`, `bg`, `nohup`), `ps`/`pgrep`, signals (`SIGTERM`/`SIGKILL`), `nice`/`renice`, and `fork()`/`exec()`
8. [[08 - User Management]] — `useradd`/`usermod`/`userdel`, `/etc/passwd` & `/etc/shadow`, groups, `sudoers`, and ACLs
9. [[09 - Service Management (systemd)]] — Unit files, `systemctl`, `journalctl`, targets, and writing custom background services
10. [[10 - Package Management]] — Repositories, `apt` (Ubuntu/Debian), `dnf` (RHEL/Rocky/Alma), and `snap`
11. [[11 - Disks and Filesystems]] — Inodes, `ext4`/`xfs`, `mount`/`/etc/fstab`, **LVM**, partitioning disks (`lsblk`/`fdisk`), and swap space
12. [[12 - Booting Linux]] — BIOS/UEFI → GRUB2 → Kernel + `initramfs` → `systemd` (`PID 1`), and boot logs (`dmesg` / `journalctl -b`)
13. [[13 - Networking|13 - Networking]] (studied right after 09: you need it for the homelab and for interviews) — TCP/IP stack, CIDR subnetting, ARP, DHCP, `ip route`, [[DNS & Name Resolution|DNS]], [[Firewall|Netfilter]], [[SSH & Tunneling|SSH]], and `scp`/`rsync`
14. [[14 - Logs Management]] — `journald`, `rsyslog`, `/var/log`, log rotation, filtering and centralized logging
15. [[15 - Troubleshooting]] — ICMP/`ping`, `traceroute`/`mtr`, `ss`/`netstat`, and packet capture (`tcpdump` / Wireshark)
16. [[16 - Containerization]] — `ulimits`, Linux kernel **`cgroups` v2** & **Namespaces**, OCI Container Runtimes (`containerd`/`runc`), and [[Containers|Docker]]
17. [[17 - Shell Programming]] — Literals/quoting, variables, `for`/`while` loops, `if`/`case` conditionals, and `set -euo pipefail -x` debugging, plus `cron` scheduling
18. [[18 - Security Hardening]] — SELinux/AppArmor, `sudoers`/PAM, firewalls, auditd, fail2ban, TLS and CIS baselines
19. [[19 - Automation & Config Management]] — Git, Ansible, Terraform and cloud-init
20. [[20 - Monitoring & Observability]] — metrics, `sar`/sysstat, alerting and incident runbooks
21. [[21 - Backup & Recovery]] — backup strategies, snapshots, restore testing and disaster recovery
22. [[22 - Cloud & Virtualization]] — KVM/libvirt, Cockpit and cloud fundamentals

---

## Related Roadmaps
- [[Containers|Docker]]
- [[Kubernetes Basics|Kubernetes]]
