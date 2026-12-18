---
title: "Snapshots & Restore Testing"
parent: "[[21 - Backup & Recovery]]"
status: sub-node
difficulty: medium
aliases:
  - "Snapshots & Restore Testing (LVM, Btrfs)"
  - "Snapshots and Restore Testing"
tags: [devops, linux, backup, lvm, btrfs, snapshots, disaster-recovery, rhcsa]
category: Linux Roadmap
verified: 2026-12-17
---

# Snapshots & Restore Testing (LVM, Btrfs)

**Parent:** [[21 - Backup & Recovery]]

> [!info] Sub-Node
> [[Software RAID (mdadm)|RAID (mdadm)]] already made the point that RAID protects against *disk failure*, not against deleting the wrong file or a bad application update corrupting data — redundancy isn't backup. This note covers the tool that actually does address that gap at the filesystem/volume level: **snapshots** — a point-in-time, space-efficient copy of a volume's state — using both LVM (the traditional, works-everywhere mechanism) and Btrfs (a modern filesystem with snapshots built in natively). It also covers the single most skipped, most important discipline in all of backup/recovery: **actually testing a restore**, not just trusting that backups exist.

---

## 1. What a Snapshot Actually Is — And Isn't

> [!model] Mental model: a frozen view that shares storage with the original
> A snapshot freezes how a volume looked at one moment, almost instantly, by **copy-on-write**: unchanged blocks are shared with the live volume, and only blocks that change afterwards are copied. That makes snapshots perfect for "undo" before an upgrade, and useless as a backup: they live on the same storage, so losing the disk or pool loses both.

A snapshot captures the exact state of a volume or filesystem at one specific moment, allowing that moment to be read from (or reverted to) later, even while the live volume keeps changing normally afterward. The mechanism that makes this efficient — rather than requiring a full, instant duplicate copy of every byte — is **copy-on-write (CoW)**: when a block on the *live* volume is about to be modified, the *original, unmodified* version of that block is preserved (and referenced by the snapshot) before the change is written. Only blocks that actually change after the snapshot was taken consume any extra space at all — an untouched volume's snapshot costs almost nothing until data starts diverging from it.

> [!danger] A snapshot on the same physical disk is NOT a backup
> This is the most important, most commonly misunderstood point in this entire note. A snapshot protects against *logical* mistakes (an accidental `rm -rf`, a bad application upgrade corrupting data, wanting to revert a risky change) — it does **not** protect against the disk itself failing, the whole server being destroyed, or an entire storage array being lost, because the snapshot's underlying blocks still physically live in the exact same place as the original data. A real backup strategy needs data copied to genuinely separate physical storage (ideally offsite) — snapshots are a fast, convenient *complement* to that, never a replacement for it.

---

## 2. LVM Snapshots — The Traditional, Universal Mechanism

Because LVM sits as a layer between physical storage and the filesystem (already covered conceptually elsewhere in this roadmap's disks/filesystems material), it can snapshot *any* filesystem on top of it, regardless of which filesystem type is actually in use — ext4, XFS, or anything else.

```bash
# Create a snapshot of an existing logical volume
lvcreate --size 5G --snapshot --name data_snap /dev/vg_data/data_lv

# List existing snapshots and their current usage
lvs -o lv_name,snap_percent,origin

# Mount the snapshot separately to inspect/recover individual files, WITHOUT touching the live volume at all
mount /dev/vg_data/data_snap /mnt/snapshot

# Revert the ENTIRE live volume back to the snapshot's state
lvconvert --merge /dev/vg_data/data_snap
```
The `--size 5G` in the first command is the **CoW reserve space** — not a size limit on the data itself, but the amount of space set aside to hold the *original* copies of blocks as they get overwritten on the live volume after the snapshot is taken.

> [!warning] An LVM snapshot that fills its reserved CoW space is automatically invalidated
> If the live volume changes so much that more original-block data needs preserving than the snapshot's reserved size allows, LVM automatically drops the snapshot entirely rather than silently corrupting it — `lvs` will show it as `Invalid`, and it becomes unusable for restore. Monitoring `snap_percent` (how full the reserved CoW space currently is) on a long-lived snapshot is a real, necessary operational habit — a snapshot nobody is watching can silently become useless exactly when it's needed most.

**Practice:**

- [ ] Create an LVM snapshot of a test volume, modify the live volume afterward, and confirm the snapshot still shows the original, pre-change data when mounted separately
- [ ] Deliberately fill a small snapshot's CoW reserve space and observe it become `Invalid` in `lvs`

---

## 3. A Very Common Real Use: Safe Testing Before a Risky Change

```bash
lvcreate --size 10G --snapshot --name pre_upgrade_snap /dev/vg_data/data_lv
# ... perform the risky operation: a major application upgrade, a schema migration, a config overhaul ...
# If it goes well:
lvremove /dev/vg_data/pre_upgrade_snap
# If it goes badly:
lvconvert --merge /dev/vg_data/pre_upgrade_snap    # reverts the live volume back to its exact pre-upgrade state
```
This "snapshot immediately before a risky change, merge back if it fails" pattern is one of the single most practical, frequently-used real applications of this entire topic — turning a genuinely risky, hard-to-reverse operation into one with a fast, reliable undo button, directly complementing the "what changed recently" root-cause question from [[Incident Response & Runbooks]] by making "revert the change" an actual fast, viable option rather than a theoretical one.

---

> [!lab] Lab `lvm-snapshot`: Take an LVM snapshot before a risky change, then roll back [VM]
> `/srv/db` is the logical volume `vgsnap/lvdb`. Before you run `risky-upgrade`, take a 256 MiB snapshot named `lvdb_pre`. The upgrade breaks the data. Mount the snapshot read-only on `/mnt/pre` to confirm it still holds the old data, then merge it back so `/srv/db` returns to its state before the upgrade, mounted again.
>
> Needs the full VM: this lab uses real disks and LVM, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup lvm-snapshot
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check lvm-snapshot
> ```
>
> - [ ] Lab `lvm-snapshot` passed

## 4. Btrfs Snapshots — Native, Built Into the Filesystem Itself

Where LVM snapshots a *volume* from below the filesystem, **Btrfs** (and similarly, ZFS, though Btrfs is more commonly encountered across RHEL/Ubuntu) has snapshotting built directly into the filesystem itself, organized around **subvolumes** — independently snapshotable sections of one Btrfs filesystem.

```bash
# Create a subvolume (a snapshotable unit within the Btrfs filesystem)
btrfs subvolume create /mnt/data/myvolume

# Take a snapshot of that subvolume
btrfs subvolume snapshot /mnt/data/myvolume /mnt/data/myvolume_snap_2026-12-07

# List all subvolumes/snapshots on this filesystem
btrfs subvolume list /mnt/data

# Revert: simply delete the live subvolume and rename the snapshot into its place
mv /mnt/data/myvolume /mnt/data/myvolume_broken
mv /mnt/data/myvolume_snap_2026-12-07 /mnt/data/myvolume
```
> [!note] Why Btrfs feels different from LVM in practice
> A Btrfs snapshot isn't a separate block device that needs mounting elsewhere to inspect — it simply appears as another directory, browsable with ordinary `ls`/`cd` immediately, and reverting is as simple as directory renaming rather than a dedicated `lvconvert --merge` operation. This makes Btrfs snapshots feel noticeably lighter-weight and faster to work with day-to-day — at the cost of requiring Btrfs specifically as the filesystem (whereas LVM snapshots work underneath *any* filesystem choice).

**Practice:**

- [ ] Create a Btrfs subvolume and snapshot, make changes to the live subvolume, and revert using the snapshot

---

## 5. Why This Pairs Naturally With Package Upgrades

Several modern distributions (notably openSUSE's long-standing `snapper` integration, and increasingly some Fedora/RHEL configurations on Btrfs) automatically snapshot the root filesystem *before every package transaction* — meaning a bad `dnf`/`apt` upgrade (see [[Patch Management]]) can be rolled back by simply booting into the pre-upgrade snapshot from the bootloader menu, without any separate backup restore process at all. This is the same underlying idea as Section 3's manual pre-upgrade snapshot pattern, just automated and wired directly into the package manager itself rather than requiring a sysadmin to remember to take the snapshot manually every time.

---

## 6. The Discipline That Matters More Than the Tool: Testing Restores

> [!danger] An untested backup is a hypothesis, not a backup
> This is, without exaggeration, the single most important idea in this entire note, and arguably in all of [[21 - Backup & Recovery]]. A backup job that reports "success" every night for two years, that nobody has ever actually tried to restore from, is not a verified safety net — it's an untested assumption. Real, well-documented incidents exist of organizations discovering, during an actual emergency, that their backups were corrupted, incomplete, encrypted with a since-lost key, or simply never actually running correctly despite years of green checkmarks in a dashboard — discovered at the single worst possible moment to learn it.

A disciplined, real restore-testing practice looks like:
- **Scheduled, routine restore drills** — not "if we ever have time," but a recurring calendar event, the same unattended-but-reliably-recurring philosophy already seen throughout this roadmap ([[Patch Management]]'s timers, [[TLS Certificates|TLS Certificates (openssl, certbot)]]'s Certbot renewal) — except this specific task benefits from being *actively performed and verified by a human*, not left fully unattended, since the entire point is confirming the restore actually works end-to-end.
- **Restoring to a genuinely separate, isolated environment** — never testing a restore by overwriting the only working copy of production data, which would turn a drill into a real incident the moment anything goes wrong.
- **Verifying actual data integrity after restore**, not just that the restore process completed without an error — checking that a database is actually queryable and internally consistent, that a restored application genuinely starts and functions, not merely that files exist on disk.
- **Documenting exactly how long a real restore takes** — this directly produces two numbers every real disaster-recovery plan needs: **RTO** (Recovery Time Objective — how long can the business tolerate being down) and **RPO** (Recovery Point Objective — how much data loss, measured in time since the last good backup, is tolerable) — neither can be honestly estimated without having actually performed and timed a real restore at least once.

**Practice:**

- [ ] Perform one full, timed restore drill of a real backup into a completely separate, isolated environment, and record how long it actually took
- [ ] Write down your own rough RTO/RPO numbers for one system you're responsible for, based on that timed drill, rather than guessing

---

## 7. What You Will Actually Encounter at Work

- **Being handed a vague "set up backups" task with no further specifics.** Clarifying actual RTO/RPO requirements with whoever owns the business risk *before* choosing a technical approach is the correct first step — the right answer genuinely differs depending on whether an hour of data loss is acceptable or completely unacceptable, and nobody can choose the right tool/frequency combination without that number first.
- **An LVM snapshot silently going invalid** because nobody was monitoring `snap_percent` (Section 2) on a long-running snapshot that was supposed to protect a lengthy maintenance window — a very real, avoidable failure mode.
- **Confusing a snapshot with an actual backup** in conversation with a less experienced colleague or a manager — being clear and direct that "we have snapshots" and "we have backups" are different claims with different guarantees is a genuinely valuable, frequently necessary clarification to make proactively, not just when directly asked.
- **The first restore drill revealing the backup was broken all along.** This is, somewhat paradoxically, a *success* for the restore-testing discipline (Section 6) — better discovered during a calm, scheduled drill than during a real emergency — not a failure of the backup system that should be treated as an embarrassment to hide.
- **A Btrfs `snapper`-style automatic pre-upgrade snapshot saving a bad `dnf update`** — an increasingly common, genuinely convenient real-world win that didn't require the sysadmin to remember anything manually at all.

---

## 8. Advanced / Troubleshooting

- **Thin provisioning and snapshots together**: LVM thin pools support far more space-efficient snapshots than traditional LVM snapshots, and support snapshotting a snapshot (chains of snapshots) — relevant for environments taking very frequent snapshots rather than occasional manual ones.
- **Send/receive (Btrfs/ZFS)**: `btrfs send`/`btrfs receive` can transmit a snapshot (or just the incremental difference between two snapshots) to a *different* machine entirely — this is what actually turns a local, same-disk snapshot into a genuine remote backup mechanism, directly addressing Section 1's "snapshot is not a backup" warning when combined with transmission to truly separate storage.
- **Application-consistent snapshots**: a snapshot taken while a database is mid-write can capture an inconsistent, unusable state unless the application is first told to flush and quiesce its writes (a brief pause/flush operation many databases support specifically for this purpose) — taking a snapshot of a live, busy database without this coordination step is a common, subtle way to end up with a snapshot that looks successful but is actually unrestorable.
- **3-2-1 backup rule**: a widely-cited general backup philosophy — at least 3 copies of data, on at least 2 different types of media/storage, with at least 1 copy offsite — worth knowing as the conventional baseline framing for "is our backup strategy actually sufficient," beyond just the snapshot mechanics this note focuses on.
- **Immutable/WORM backup storage**: increasingly common as a defense specifically against ransomware — storage that, once written, cannot be modified or deleted even by an attacker who has gained full administrative access to the systems being backed up, addressing a scenario where an attacker (or a very bad mistake) deliberately targets the backups themselves, not just the primary data.

---

## Self-Check Questions

> [!question]- 1. How can a snapshot of a 500 GB volume be taken almost instantly?
> Copy-on-write: the snapshot starts by sharing every block with the live volume, and only a block that changes afterwards has its original copied to the snapshot's space.

> [!question]- 2. Why is a snapshot on the same disk not a backup?
> It shares storage with the original. It protects against logical mistakes (a bad upgrade, `rm -rf`), but not against the disk failing, the server being lost, or ransomware encrypting the volume.

> [!question]- 3. In `lvcreate --size 5G --snapshot --name data_snap /dev/vg_data/data_lv`, what is the 5G?
> The copy-on-write reserve: room to keep the original blocks that change on the live volume after the snapshot. It is not a limit on the data size.

> [!question]- 4. What happens when an LVM snapshot's reserve fills up, and how do you see it coming?
> LVM marks the snapshot `Invalid` and it can no longer be used. Watch the `Snap%` / `snap_percent` column of `lvs` and size the reserve for the expected change.

> [!question]- 5. How do you get one deleted file back from an LVM snapshot without touching the live volume?
> Mount the snapshot somewhere else (read-only is safest, e.g. `mount -o ro /dev/vg_data/data_snap /mnt/snapshot`) and copy the file out.

> [!question]- 6. Which command rolls a whole logical volume back to its snapshot?
> `lvconvert --merge /dev/VG/SNAPSHOT`. If the origin is in use, the merge happens the next time it is activated (for example after unmounting or a reboot).

> [!question]- 7. Describe the snapshot pattern around a risky change.
> Snapshot right before the change; if it goes well, `lvremove` the snapshot; if it goes badly, `lvconvert --merge` it to undo the change.

> [!question]- 8. How do Btrfs snapshots differ from LVM snapshots in daily use?
> They are built into the filesystem: a snapshot of a subvolume appears as an ordinary directory you can browse, and you revert by swapping subvolumes, with no separate block device or merge.

> [!question]- 9. How does a Btrfs snapshot become a real off-machine backup?
> `btrfs send` the snapshot (or the difference between two snapshots) and `btrfs receive` it on another machine.

> [!question]- 10. Why can a snapshot of a busy database be unusable?
> It may capture the files in the middle of a write. Quiesce or flush the database first, or use the database's own backup tools.

> [!question]- 11. When does a backup count as a backup?
> When it has been restored, into a separate environment, and checked: the data is complete and the application works against it. Until then it is a hypothesis.

> [!question]- 12. What are RTO and RPO, and where do the real numbers come from?
> RTO: how long the service may be down. RPO: how much data (in time since the last good backup) may be lost. A timed restore drill gives the real RTO; the backup schedule sets the RPO.

> [!question]- 13. State the 3-2-1 rule.
> At least 3 copies of the data, on 2 different kinds of storage, with 1 copy off site.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| LVM snapshot | `lvcreate --size 5G --snapshot --name snap /dev/VG/LV` |
| Snapshot usage | `lvs -o lv_name,origin,snap_percent` |
| Look inside a snapshot | `mount -o ro /dev/VG/snap /mnt/snap` |
| Roll back the volume | `lvconvert --merge /dev/VG/snap` |
| Keep the change, drop the snapshot | `lvremove /dev/VG/snap` |
| Btrfs subvolume / snapshot | `btrfs subvolume create DIR` · `btrfs subvolume snapshot SRC DST` (`-r` for read-only) |
| List Btrfs snapshots | `btrfs subvolume list /mnt` |
| Ship a Btrfs snapshot | `btrfs send SNAP \| ssh host btrfs receive /backup` |
| Restore drill | restore into an isolated host, check the data and the app, time it (RTO) |

---

## Connections
- **Parent Node:** [[21 - Backup & Recovery]]
- **Related Notes:** [[Software RAID (mdadm)|RAID (mdadm)]], [[LUKS Disk Encryption|LUKS Encryption]], [[Incident Response & Runbooks]], [[Patch Management]], [[22 - Cloud & Virtualization]]
