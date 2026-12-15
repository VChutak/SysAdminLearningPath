---
title: "21 - Backup & Recovery"
parent: "[[Linux Roadmap]]"
order: 21
status: core-concept
aliases:
  - "21 - Backup and Recovery"
tags: [devops, linux, backups, disaster-recovery, restic, borg, rsync, tar]
category: Linux Roadmap
outcome: "Back up data and configuration with tools you trust, and prove you can restore them under pressure."
---

# 21 - Backup & Recovery

**Parent:** [[Linux Roadmap]] | **Previous:** [[20 - Monitoring & Observability]] | **Next:** [[22 - Cloud & Virtualization]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Every other skill in this vault — LVM, filesystems, permissions, Ansible, monitoring — is worthless the moment a disk dies, a developer runs `rm -rf` in the wrong place, or ransomware hits, **if there's no way back**. Backups are not a tool, they're a **discipline**: the **3-2-1 rule**, a retention policy you actually enforce, and — above everything else — a **tested restore**. This spine covers the classic Unix tools RHCSA/Linux+ expect (`tar`, `rsync`) and the modern deduplicating, encrypted tools (`restic`, `borg`) real teams run today.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Backups]]: Explain the **3-2-1 backup rule** and why "a copy on the same server" is not a backup
1. [[Snapshots & Restore Testing]]: RAID (mdadm) already made the point that RAID protects against disk failure, not against deleting the wrong file or a bad application update
1. [[Disaster Recovery]]: Snapshots & Restore Testing introduced RTO/RPO briefly and focused on the mechanics of one restore

## 1. The Discipline Before the Tools

| Rule | Meaning |
| :--- | :--- |
| **3** copies | The original + at least two backups |
| **2** different media/systems | Not two folders on the same disk — one failure takes both |
| **1** copy offsite | Protects against fire, theft, ransomware, a whole-datacenter incident |

> [!failure] An untested backup is a hope, not a backup
> Backups can run "successfully" (green checkmarks) for months and still fail the one time a restore is actually needed — wrong tool version, a corrupt archive, an expired key, lost permissions, or backing up the wrong directory the entire time. **Schedule periodic test restores** and verify the result (checksum or `diff`), every time.

---

## 2. The Tools, in One Pass

```bash
# tar: full + incremental, portable, exam-standard
tar -czf full.tar.gz  -g snap.snar -C /srv/data .
tar -czf incr.tar.gz  -g snap.snar -C /srv/data .      # same -g file = only what changed

# rsync: efficient mirroring and space-saving snapshots
rsync -a -n --delete src/ dst/                          # DRY RUN first, always
rsync -a --link-dest=/backups/PREV src/ /backups/NEW/   # unchanged files are hard-linked, not copied

# restic: deduplicated, encrypted, every snapshot independently restorable
restic init
restic backup /srv/data
restic restore latest --target /restore/path
restic check
restic forget --keep-daily 7 --keep-weekly 4 --dry-run
```
> [!warning] Exam tip
> Know `-c`/`-x`/`-t` (create/extract/table) and that `-f` must come last before the filename. Know that a **trailing slash on an rsync source** changes what gets copied (`src/` = contents, `src` = the directory itself). For strategy questions, the right answer is almost always "test the restore," not "add more backups."

---

## 3. What Actually Fails in Practice

- **Databases need application-consistent backups**, not a raw file copy of a live data directory — use the database's own dump/hot-backup tool, or an **LVM snapshot** taken at one consistent instant ([[LVM]]).
- **Ransomware targets backups specifically** — a backup reachable and writable by the same compromised host is not a real safety net. Immutable/offsite/air-gapped copies defend against this; a normal writable network share does not.
- **Permissions and ACLs are silently lost** across `cp`/`tar` without the right flags (`cp -a`, `rsync -A -X`, `tar --acls --xattrs`) — see [[ACLs, umask & Special Permissions]].
- **The encryption key stored next to the encrypted repo** defeats the whole point — a `restic`/`borg` password needs its own secure, separate storage, same rigor as a root credential.

---

## 4. Hands-On Checklist

- [ ] Do a full + incremental `tar` cycle, restore both in order, and `diff` against the original
- [ ] Mirror a tree with `rsync -a --delete`, dry-run first
- [ ] Build two `--link-dest` snapshots and confirm with `ls -i` that unchanged files share an inode
- [ ] Run a complete `restic init` → `backup` → `restore` → `check` cycle
- [ ] Simulate corruption (flip one byte) and catch it with `sha256sum` or `restic check --read-data`
- [ ] Write down, and actually perform, one full test restore to a scratch location

---

## Capstone task

> [!example] Scenario
> Back up `/etc` and a home directory every night, keep 7 daily copies, and prove that you can restore one file and the whole set.

Use a test VM and a second disk or directory as the backup target.

- [ ] Write down what you back up, where it goes, how many copies you keep, and how you would restore it
- [ ] Create a restic repository on the target and run a first backup of `/etc` and `/home/<user>`
- [ ] Schedule a nightly backup with a systemd timer, followed by `restic forget --keep-daily 7 --prune`
- [ ] Delete one file, restore just that file from the latest snapshot, and compare it with `sha256sum`
- [ ] Restore the whole snapshot to `/tmp/restore-test` and compare it with the original using `diff -r`
- [ ] Run `restic check --read-data` and record how long it took

Done when both restores match the original. A backup counts only after a restore from it has been tested.

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[20 - Monitoring & Observability]] | **Next:** [[22 - Cloud & Virtualization]]
- **Children:** [[Backups]], [[Snapshots & Restore Testing]], [[Disaster Recovery]]
- **Related Notes:** [[LVM]], [[Archiving and Compressing]], [[ACLs, umask & Special Permissions]], [[Cron Jobs]], [[NFS, autofs & Samba]], [[19 - Automation & Config Management]]
