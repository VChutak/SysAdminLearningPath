---
title: "Software RAID (mdadm)"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "RAID"
  - "RAID mdadm"
  - "mdadm"
tags: [devops, linux, raid, mdadm, storage, redundancy, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
---

# Software RAID (`mdadm`)

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node
> **RAID** (Redundant Array of Independent Disks) combines multiple physical disks into one logical unit for redundancy, performance, or both. `mdadm` ("multiple disk admin") is the standard Linux tool for **software RAID** — no special hardware controller required, everything managed by the kernel's own `md` (multiple devices) driver. You meet it on bare-metal servers (mirrored boot disks, data arrays) and in some cloud setups that stripe several volumes together. Cloud VMs usually get redundancy from the provider's block storage instead, so many never use RAID at all.

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Not an objective** on RHEL 9 or RHEL 10. Useful background for storage work, but you won't be asked to build an array |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage. Topics: System Management: RAID levels, `mdadm`, `/proc/mdstat` |
> | **LPIC-1 (v5.0)** | Not tested: software RAID is LPIC-2 (204.1 Configuring RAID) |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems |

> [!note] Tested?
> The sandbox used for these notes has no `md` kernel driver (`/proc/mdstat` doesn't exist), so the commands here are from the `mdadm` man page and Red Hat's storage docs, not a live run. Practice them on a VM.

---

## 1. The Core Tradeoff Every RAID Level Makes

> [!model] Mental model: every RAID level trades capacity for safety or speed
> RAID combines disks into one block device. Striping (RAID 0) adds speed and capacity but no safety; mirroring (RAID 1) and parity (RAID 5, 6) spend capacity so that the array survives one or two failed disks; RAID 10 combines both. It protects against a disk dying, not against deleting a file, corruption or ransomware: RAID is not a backup.

Every RAID level is a different answer to the same three competing goals, and no level maximizes all three at once:

| Goal | What it means |
| :--- | :--- |
| **Redundancy** | Can the array survive a disk failing without losing data? |
| **Performance** | Is reading/writing faster than a single disk? |
| **Capacity efficiency** | How much of the raw disk space is actually usable, versus "spent" on redundancy? |

Understanding RAID is really just understanding which two of these three each level prioritizes, and at what cost to the third.

---

## 2. The RAID Levels That Actually Matter

| Level | Min Disks | Redundancy | Usable Capacity | Read/Write Performance | The one-line summary |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RAID 0** | 2 | **None** | 100% (all disks combined) | Fastest (data striped across all disks) | Pure speed, zero safety — one disk fails, everything is gone |
| **RAID 1** | 2 | Survives 1 disk failure (per mirror pair) | 50% (exact mirror) | Fast reads, normal writes | Simple mirroring — the "boring and reliable" choice |
| **RAID 5** | 3 | Survives 1 disk failure | (N-1)/N (one disk's worth "spent" on parity, spread across all disks) | Good reads, write penalty (parity calculation) | The classic "good enough" compromise — until a second disk fails during rebuild |
| **RAID 6** | 4 | Survives **2** simultaneous disk failures | (N-2)/N | Similar to RAID 5, slightly more write overhead | RAID 5's answer to its own biggest weakness (see Section 5) |
| **RAID 10** | 4 | Survives 1 disk per mirrored pair (sometimes more) | 50% | Best overall performance of the redundant levels | Stripe of mirrors — fast **and** redundant, at the cost of capacity |

> [!failure] RAID 0 has zero redundancy — the name is misleading to beginners
> RAID 0 stripes data across disks for speed with **no** redundancy whatsoever — losing any single disk in the array means losing the entire array's data, no exceptions. It should never be used for anything you can't immediately and completely afford to lose, and it is never, by itself, a backup strategy or a substitute for one (see [[Backups]]).

> [!warning] RAID is not a backup
> This bears repeating because it's the single most common RAID misunderstanding: RAID protects against a **disk hardware failure**. It does nothing whatsoever to protect against accidental deletion, a bad `rm -rf`, ransomware, a bug that corrupts data, or an administrator's own mistake — all of those get faithfully and instantly replicated (or parity-recalculated) across every disk in the array right along with the data itself. RAID and backups solve two completely different problems.

**Practice:**

- [ ] Write one sentence explaining to a hypothetical junior admin why their RAID 1 array is not a backup

---

## 3. Creating an Array

```bash
sudo mdadm --create /dev/md0 --level=1 --raid-devices=2 /dev/sdb1 /dev/sdc1
```
This single command does the real work: `--level` picks the RAID level, `--raid-devices` states how many disks participate, and the device list at the end names them. `mdadm` immediately begins **syncing** the array (for RAID 1, copying data to make both disks identical; for RAID 5/6, calculating and writing initial parity) — a process that can take a meaningful amount of time on large disks and should be allowed to complete before stress-testing a new array.

```bash
cat /proc/mdstat              # see all md arrays, their state, and sync progress in real time
sudo mdadm --detail /dev/md0   # full detail: level, state, disks and their roles, UUID
```

`/proc/mdstat` is the single most useful file for RAID at a glance — it's the first thing to check for "is anything wrong with my array right now":
```
Personalities : [raid1]
md0 : active raid1 sdc1[1] sdb1[0]
      1048576 blocks super 1.2 [2/2] [UU]
```
The `[2/2] [UU]` at the end is worth being able to read instantly: the first number is how many disks *should* be in the array, the second is how many are currently active; `[UU]` means both disks are **U**p — a degraded array with one failed disk would show `[2/1] [U_]` instead, an unmistakable visual signal.

---

## 4. Treating the Array Like Any Other Block Device

Once created, `/dev/md0` behaves exactly like any other block device for every purpose covered elsewhere in this vault:

```bash
sudo mkfs.ext4 /dev/md0
sudo mkdir -p /mnt/raid
sudo mount /dev/md0 /mnt/raid
```

And it layers with the other storage topics in this vault exactly as you'd expect — LVM can sit on top of an `md` array (combine redundancy from RAID with the flexible resizing of [[LVM]]), and [[LUKS Disk Encryption|LUKS Encryption]] can sit on top of either, for a stack like `mdadm` → LVM → LUKS → filesystem, each layer solving a different problem independently.

---

## 5. Persistent Configuration and Assembly

RAID metadata is normally stored directly on each member disk, so the kernel can usually **auto-assemble** an array at boot just by scanning disks — but an explicit configuration file is still the reliable, standard practice:

```bash
sudo mdadm --detail --scan >> /etc/mdadm/mdadm.conf     # Ubuntu path
sudo mdadm --detail --scan >> /etc/mdadm.conf            # RHEL path
sudo update-initramfs -u                                  # Ubuntu: the initramfs needs to know about the array too
sudo dracut -f                                             # RHEL equivalent
```
This writes the array's UUID and member disks into the config file, which the boot process consults to reliably reassemble the exact same array by UUID rather than hoping disk device names (`/dev/sdb`, `/dev/sdc`) land in the same order every boot — device naming order is **not guaranteed** to be stable across reboots, which is exactly why UUID-based assembly matters here just as much as it does for [[Mounts]]' `/etc/fstab` entries.

```bash
# /etc/fstab entry -- same UUID-based principle as any other filesystem
UUID=<array-uuid>   /mnt/raid   ext4   defaults   0   2
```

---

> [!lab] Lab `raid-mirror`: Mirror two disks with RAID 1 [VM]
> Build `/dev/md0` as a RAID 1 mirror of the two spare disks, put ext4 on it, mount it on `/mnt/raid` by UUID at boot, and save the array in `mdadm.conf` so it assembles at boot.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup raid-mirror
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check raid-mirror
> ```
>
> - [ ] Lab `raid-mirror` passed

**Practice:**

- [ ] Configure `/etc/mdadm.conf` (or the distribution equivalent) and rebuild the initramfs, then confirm the array reassembles correctly after a reboot

## 6. Simulating and Recovering From a Disk Failure

This is the scenario the entire point of RAID exists for, and practicing it safely (on a test array, never production) is the single most valuable hands-on exercise for this topic:

```bash
sudo mdadm --manage /dev/md0 --fail /dev/sdc1      # deliberately mark a disk as failed, for testing
cat /proc/mdstat                                     # confirm: [2/1] [U_] -- the array is now DEGRADED but still working
sudo mdadm --manage /dev/md0 --remove /dev/sdc1     # remove the failed disk from the array
sudo mdadm --manage /dev/md0 --add /dev/sdd1        # add a replacement disk
cat /proc/mdstat                                     # watch the rebuild/resync progress in real time
```

> [!note] A degraded array still works — that's the entire point
> With a disk marked failed and removed, a RAID 1/5/6 array continues serving reads and writes normally (just without the lost redundancy until a replacement is added and resynced) — this is the actual value RAID delivers: a single disk failure becomes a maintenance task to schedule, not an emergency outage to respond to at 3 AM.

> [!failure] The real danger: a second failure during rebuild
> Rebuilding an array after replacing a failed disk means reading **every single block** off every remaining disk to reconstruct the lost data — this is exactly the moment additional, already-stressed disks (often from the same batch, same age, same usage pattern) are statistically most likely to fail too. For RAID 5 specifically, a second disk failure during rebuild means **total data loss** — this well-known weakness is the entire reason RAID 6 (tolerating two simultaneous failures) exists, and why RAID 5 is increasingly considered a poor choice for large modern disks, where rebuild times have grown long enough to make this scenario meaningfully likely.

**Practice:**

- [ ] Create a small test RAID 1 array from two loopback files or spare partitions and confirm it syncs successfully via `/proc/mdstat`
- [ ] Format and mount the array, write data to it, and confirm it persists
- [ ] Deliberately fail and remove a disk, confirm the array is degraded but still serving data, then add a replacement and watch it rebuild
- [ ] Explain, without looking it up, why RAID 5 is considered riskier than RAID 6 on modern large-capacity disks

---

## 7. Monitoring: Don't Wait to Notice a Failure by Accident

A degraded array that nobody notices defeats the entire purpose — the whole value of RAID depends on someone (or something) actually responding to the first disk failure before a second one happens.

```bash
# /etc/mdadm.conf (RHEL) or /etc/mdadm/mdadm.conf (Ubuntu): where alerts go
MAILADDR root@localhost

sudo systemctl enable --now mdmonitor      # the packaged monitor service (runs mdadm --monitor --scan)
sudo mdadm --monitor --scan --oneshot --test   # send a test alert for every array
```
`mdadm`'s monitor mode watches for state changes and alerts on events (disk failure, degraded state, rebuild completion). Distributions also ship a periodic **scrub** (a full read of every member, which finds bad sectors before a rebuild does): Ubuntu's `mdcheck_start.timer`, and RHEL's `raid-check` (cron, configured in `/etc/sysconfig/raid-check`). The monitor only helps if mail actually reaches someone — but the actual, reliable approach in any real production environment is folding array health into your general monitoring stack (see [[Monitoring]]), alerting specifically on `/proc/mdstat` showing anything other than a fully healthy `[UU...]` pattern, rather than depending on email delivery working correctly during an actual incident.

---

## 8. What You Will Stumble Upon at Work

- **"The server feels fine but I was told a disk failed."** Exactly Section 6's point — a degraded array often shows zero symptoms to a user or even a casual admin glance; `cat /proc/mdstat` or a proper monitoring alert is the only reliable way to know, not "did anything break."
- **Choosing RAID 5 for a large array of big modern disks and regretting it.** The rebuild-time/second-failure risk from Section 6 gets worse as individual disk capacity grows — many shops have moved to RAID 6 or RAID 10 specifically for larger disks, where RAID 5's math simply doesn't age well anymore.
- **Confusing RAID with backup, discovering the difference during an actual incident.** Already covered in Section 2's warning — worth internalizing before it's tested for real, since this misunderstanding is extremely common and extremely costly when it surfaces.
- **An array that won't auto-assemble after moving disks to new hardware or a new VM.** Check that `/etc/mdadm.conf`/`mdadm.conf` actually has the right UUID entries and that the initramfs was rebuilt after any configuration change (Section 5) — a classic "it worked on the old box" surprise.
- **Hardware RAID controllers vs. software RAID confusion.** A server with a genuine hardware RAID controller presents the whole array to Linux as a single disk already — `mdadm` has nothing to do in that case, and trying to layer software RAID on top of an already-RAID'd hardware volume is a sign of a misunderstanding, not a valid configuration.

---

## 9. Advanced / Troubleshooting

- **RAID 10 "far" vs. "near" vs. "offset" layouts**: Linux's software RAID 10 implementation (unlike some hardware controllers' simpler "mirror of stripes") supports several distinct data layouts with different read-performance characteristics — worth knowing this exists as a tunable (`--layout`) rather than assuming all RAID 10 implementations behave identically.
- **Write-intent bitmaps** (`--bitmap=internal`): dramatically speeds up resync after an **unclean** shutdown (a crash, not a disk failure) by tracking which regions were being written at the time, so only those regions need re-checking instead of the entire array — a meaningful difference on large arrays where a full resync could otherwise take many hours.
- **`mdadm --grow`**: can add disks to an existing array or change RAID levels on a live array (e.g., RAID 1 to RAID 5) without data loss — a genuinely powerful but equally risky operation that absolutely warrants a verified backup beforehand, same caution as any live storage reconfiguration.
- **Partition type `fd` / GPT `raid` flag**: on older setups, marking member partitions with the correct RAID partition type signals intent clearly to other tools and recovery utilities, even though modern `mdadm` superblocks (format 1.2, the current default) store enough metadata directly that this matters less than it once did.
- **Spare disks**: `mdadm --add` can add a disk as a **spare** (not yet active) that the array automatically promotes into service the moment another disk fails, fully automating the "replace the failed disk" half of Section 6's recovery sequence rather than requiring a human to react first.

---

## Self-Check Questions

> [!question]- 1. Which RAID levels survive one disk failure, and which survives two?
> RAID 1, 5 and 10 survive one (RAID 10: one per mirror pair). RAID 6 survives two. RAID 0 survives none.

> [!question]- 2. How do you read `[2/1] [U_]` in `/proc/mdstat`?
> The array should have 2 members, only 1 is active, and the second slot is missing or failed: the array is degraded.

> [!question]- 3. What are the three commands to replace a failed member?
> `mdadm --manage /dev/md0 --fail DEV`, `--remove DEV`, then `--add NEWDEV`, and watch the rebuild in `/proc/mdstat`.

> [!question]- 4. Why write the array to `mdadm.conf` and rebuild the initramfs?
> So the array is assembled under the same name by UUID at boot (otherwise it may appear as `/dev/md127`), including from the initramfs.

> [!question]- 5. Why is RAID not a backup?
> It only protects against disk hardware failure. Deletions, corruption and ransomware are written to every member immediately.

> [!question]- 6. Why is RAID 5 risky on large disks?
> A rebuild reads every block of every remaining disk for a long time, and a second failure or unreadable sector during that window loses the array.

> [!question]- 7. What do RAID 0, 1, 5, 6 and 10 trade off?
> RAID 0 stripes for speed with no redundancy. RAID 1 mirrors (half the capacity). RAID 5 stripes with one disk of parity, RAID 6 with two. RAID 10 stripes across mirrors: fast and resilient, at half the capacity.

> [!question]- 8. How do you watch a rebuild and estimate when it finishes?
> `cat /proc/mdstat` (or `watch -n 5 cat /proc/mdstat`) shows the recovery percentage, speed and an estimated finish time; `mdadm --detail /dev/md0` shows the state and the rebuild status.

> [!question]- 9. What does a hot spare do?
> It is an extra disk added to a healthy array. When a member fails, mdadm starts rebuilding onto the spare at once, without waiting for someone to replace the disk.

> [!question]- 10. How do you get told when a disk fails?
> Set `MAILADDR` (or a `PROGRAM`) in `mdadm.conf` and run the monitor: `systemctl enable --now mdmonitor`. Also alert on the array state in your monitoring system.

> [!question]- 11. Before reusing a disk that was in an array, what must you do, and why?
> `mdadm --zero-superblock DEV` after stopping the array. Otherwise the old RAID metadata can make the disk assemble into a stray array at boot.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Create RAID 1 | `mdadm --create /dev/md0 --level=1 --raid-devices=2 DEV1 DEV2` |
| Status | `cat /proc/mdstat` · `mdadm --detail /dev/md0` |
| Persist | `mdadm --detail --scan >> /etc/mdadm.conf` (Ubuntu: `/etc/mdadm/mdadm.conf`) → `dracut -f` / `update-initramfs -u` |
| Replace a disk | `mdadm --manage /dev/md0 --fail DEV --remove DEV` → `--add NEWDEV` |
| Add a spare | `mdadm --manage /dev/md0 --add DEV` (on a healthy array) |
| Alerts | `MAILADDR` in mdadm.conf · `systemctl enable --now mdmonitor` |
| Stop an array | `umount` → `mdadm --stop /dev/md0` → `mdadm --zero-superblock DEV…` |

---

## Connections
- **Parent Node:** [[11 - Disks and Filesystems]]
- **Related Notes:** [[LVM]], [[LUKS Disk Encryption|LUKS Encryption]], [[Adding Disks]], [[Mounts]], [[Backups]], [[Monitoring]]
