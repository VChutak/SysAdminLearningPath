---
title: "LUKS Disk Encryption"
parent: "[[11 - Disks and Filesystems]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "LUKS Encryption"
tags: [devops, linux, security, luks, cryptsetup, disk-encryption, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
---

# LUKS Disk Encryption

**Parent:** [[11 - Disks and Filesystems]]

> [!info] Sub-Node
> **LUKS** (Linux Unified Key Setup) is the standard way Linux encrypts block devices at rest — a partition, a whole disk, an LVM logical volume. It's the practical answer to "what happens to this data if someone steals the physical drive" — a question that matters for laptops, decommissioned servers, and cloud volumes alike.

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Not an objective** on RHEL 9 or RHEL 10 (encrypted volumes were part of older RHEL 7-era exams). Still standard knowledge for RHEL admins, and covered in RH134 |
> | **CompTIA Linux+ (XK0-006)** | **1.3** Storage; **3.5** Cryptography. Topics: Security: disk encryption, LUKS, `cryptsetup` |
> | **LPIC-1 (v5.0)** | Not tested: 110.3 covers SSH and GPG only; dm-crypt/LUKS is LPIC-2 and LPIC-3 Security |
> | **LFCS** | Storage: Create, manage, and troubleshoot filesystems |

> [!note] What was tested
> With cryptsetup 2.7 on a loop device: `luksFormat` (LUKS2, `aes-xts-plain64`, `argon2id` by default), `luksDump`, `isLuks`, `luksAddKey`, `luksKillSlot`, `open --test-passphrase` and `luksHeaderBackup` (the LUKS2 header backup file is **16 MiB**). The sandbox has no device-mapper, so opening and mounting the volume wasn't tested there.

---

## 1. Why LUKS, Specifically (Not Just "Encryption")

> [!model] Mental model: passphrases unlock a key, and the key unlocks the disk
> The data is encrypted with one random **volume key**. That key is stored in the LUKS header, encrypted separately in each **key slot** by a different passphrase or key file. That is why you can add or change passphrases without re-encrypting the disk, and why losing the header destroys everything: back it up. Once opened, the disk appears as a plain device under `/dev/mapper/`.

```flow
title: Opening a LUKS volume
passphrase or key file | one per key slot
-> unlocks
volume key | stored encrypted in the LUKS header
-> cryptsetup open /dev/sdb1 secret
/dev/mapper/secret | decrypted view: mkfs, mount, use normally
```

LUKS is a **specification and on-disk format** for encrypted block devices, implemented in Linux via the `cryptsetup` tool and the kernel's `dm-crypt` device-mapper target. It isn't a filesystem itself — it's a layer that sits *underneath* a filesystem:

```
[ Filesystem (ext4, xfs, ...) ]
         ↑ sits on top of
[ Decrypted "mapped" device: /dev/mapper/myvolume ]
         ↑ dm-crypt unlocks this from
[ LUKS-encrypted block device: /dev/sdb1 ]
```

This layering is the single most important concept to internalize: you format and mount the **decrypted mapped device**, never the raw encrypted partition directly. Everything else in this note follows from that one fact.

What LUKS specifically adds on top of "just encrypt the bytes":
- **Multiple key slots** (up to 8 in LUKS1, up to 32 in LUKS2) — several different passphrases (or keyfiles) can independently unlock the *same* underlying encryption key, so you can add a recovery passphrase without re-encrypting anything or sharing your daily passphrase.
- **A header** containing the encryption parameters (cipher, key size, salt) stored alongside the encrypted data — this is why a LUKS volume is self-describing and portable between systems, unlike a bare `dm-crypt` mapping with manually-remembered parameters.
- **Passphrase changes without re-encrypting all your data** — because the actual data-encrypting key is itself encrypted by each passphrase in its own slot; changing a passphrase just re-wraps that key, it's near-instant regardless of volume size.

**Practice:**

- [ ] Create a small LUKS2 volume on a spare loopback file or test partition, format it, mount it, and write a file to it

---

## 2. LUKS1 vs. LUKS2

LUKS2 is the current default on all modern distributions (RHEL 8+, Ubuntu 20.04+) and is the version to use unless you have a specific compatibility reason not to:

| | LUKS1 | LUKS2 |
| :--- | :--- | :--- |
| Key slots | Up to 8 | Up to 32 |
| Header format | Fixed binary | JSON metadata (more flexible, extensible) |
| Key derivation function | PBKDF2 | **Argon2id** by default (far more resistant to brute-force/GPU cracking) |
| Header backup/restore | Supported | Supported, with better tooling |
| Autodetection | Requires format to be specified in some tools | Self-describing, broader tool support |

> [!note] Use LUKS2 unless told otherwise
> `cryptsetup luksFormat` creates LUKS2 by default on current distributions. You'd only deliberately choose LUKS1 for compatibility with very old tooling or specific embedded/appliance use cases — for the RHCSA and for real production work, LUKS2 is the right default.

---

## 3. The Core Workflow: Format, Open, Use, Close

```bash
# 1. Format a partition or LV as a new LUKS volume (DESTROYS existing data on it)
sudo cryptsetup luksFormat /dev/sdb1
# Prompts: type YES in capitals to confirm, then set the initial passphrase

# 2. Open it -- this creates /dev/mapper/<name>, the decrypted view
sudo cryptsetup open /dev/sdb1 myvolume        # modern form; luksOpen is the older alias
# Prompts for the passphrase; on success, /dev/mapper/myvolume now exists

# 3. Treat /dev/mapper/myvolume exactly like any other block device
sudo mkfs.ext4 /dev/mapper/myvolume
sudo mkdir -p /mnt/secure
sudo mount /dev/mapper/myvolume /mnt/secure

# ... use it normally ...

# 4. When done, unmount and close the mapping
sudo umount /mnt/secure
sudo cryptsetup close myvolume                 # (older alias: luksClose)
```

Once closed, `/dev/sdb1` is just an opaque blob of encrypted bytes again — nothing about it is readable, mountable, or even identifiable as containing any particular filesystem, without the passphrase to open it first.

```bash
sudo cryptsetup luksDump /dev/sdb1     # inspect the LUKS header: cipher, key slots, UUID -- works without unlocking
sudo cryptsetup status myvolume        # show details of a currently-open mapping
sudo cryptsetup isLuks /dev/sdb1       # exit code 0 if this device genuinely has a LUKS header; scriptable check
sudo cryptsetup open --test-passphrase /dev/sdb1   # check a passphrase without creating a mapping
```

**Practice:**

- [ ] Close and reopen the volume, confirming the passphrase is required each time and the data persists correctly

---

## 4. Key Slot Management: Multiple Passphrases, One Volume

```bash
sudo cryptsetup luksAddKey /dev/sdb1          # add a new passphrase to another free slot (prompts for an existing one first, then the new one)
sudo cryptsetup luksRemoveKey /dev/sdb1        # remove a specific passphrase (prompts for it, then removes that slot)
sudo cryptsetup luksKillSlot /dev/sdb1 2       # forcibly remove slot number 2 (no need to know its passphrase -- requires another valid one)
sudo cryptsetup luksChangeKey /dev/sdb1        # change a passphrase in place (old → new, same slot)
```

> [!warning] Always keep at least one working passphrase, and ideally a second as backup
> If every key slot is removed or forgotten, the data is **cryptographically unrecoverable** — there is no backdoor, no reset mechanism, no vendor support ticket that gets it back. Before removing a passphrase, confirm at least one other slot definitely still works by testing it (`cryptsetup open --test-passphrase`), not just assuming. The standard practice: one passphrase for daily use, one separate recovery passphrase stored securely elsewhere (a password manager, a sealed physical copy) — exactly the multi-key-slot capability LUKS was designed to support.

**Practice:**

- [ ] Add a second passphrase to a different key slot and confirm both independently unlock the same volume

---

## 5. Header Backup: Protecting Against the Single Point of Failure

The LUKS header (containing the key slots and encryption parameters) is typically stored at the start of the encrypted device itself. If that header gets corrupted — a bad sector, an accidental partial overwrite — **all the data becomes unrecoverable, even with a correct passphrase**, because the wrapped encryption key lived in that now-damaged header.

```bash
sudo cryptsetup luksHeaderBackup /dev/sdb1 --header-backup-file luks-header-backup.img
sudo cryptsetup luksHeaderRestore /dev/sdb1 --header-backup-file luks-header-backup.img
```

> [!failure] This is not optional for anything that matters
> A header backup should be taken **immediately after** `luksFormat`, before any real data is written, and stored somewhere physically separate from the encrypted device itself (a different disk, off-site, in your actual backup system — see [[Backups]]). Treat it with the same sensitivity as the passphrase itself: anyone with both the header backup and a valid passphrase can decrypt the data, so a header backup is not something to casually email around.

**Practice:**

- [ ] Take a LUKS header backup immediately after formatting, then practice restoring it (on the test volume only)

---

## 6. Persistent Mounting: `/etc/crypttab` and `/etc/fstab`

Manually running `luksOpen` after every reboot doesn't scale. `/etc/crypttab` is `/etc/fstab`'s counterpart specifically for encrypted devices — it tells the boot process which encrypted devices to unlock and how:

```
# /etc/crypttab
# <mapped-name>  <device>              <key-file>  <options>
myvolume          UUID=xxxxxxxx-xxxx... none        luks
```
Then `/etc/fstab` references the **mapped** device, not the raw partition — continuing the layering principle from Section 1:
```
# /etc/fstab
/dev/mapper/myvolume   /mnt/secure   ext4   defaults   0   2
```

The `<key-file>` field in `crypttab` deserves attention — it's the difference between two very different boot experiences:

| `<key-file>` value | Behavior at boot |
| :--- | :--- |
| `none` | Boot **prompts interactively** for the passphrase at the console — correct for a laptop or workstation |
| A path to an actual keyfile | Boot unlocks **automatically**, no human needed — common for a data volume on a server that must come up unattended |

> [!warning] An automatic keyfile only moves the problem, it doesn't remove it
> If `crypttab` points to a keyfile that unlocks the volume with no prompt, that keyfile itself becomes the new thing an attacker needs — and if it sits unencrypted on the system's own root filesystem, the encryption of the *data* volume provides real protection only against someone who steals **just that drive**, not someone with access to the whole running system or the boot drive alongside it. This is a legitimate, common real-world tradeoff (unattended servers genuinely need to boot without a human typing a passphrase) — just go into it knowing exactly what threat model it does and doesn't cover, rather than assuming "encrypted" alone means "safe from everything."

```bash
sudo systemctl daemon-reload                    # after editing crypttab/fstab
sudo cryptdisks_start myvolume                  # Ubuntu: manually trigger a crypttab-defined unlock
sudo systemctl start systemd-cryptsetup@myvolume.service   # the systemd unit crypttab actually generates
```

---

> [!lab] Lab `luks-volume`: Encrypt a disk with LUKS [VM]
> Encrypt the second spare disk with LUKS, open it as `secret`, put ext4 on it and mount it on `/secret`. Set up `/etc/crypttab` (by UUID) and `/etc/fstab` so it opens and mounts at boot, asking for the passphrase.
>
> Needs the full VM: this lab partitions real disks, so it does not run in the container.
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup luks-volume
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check luks-volume
> ```
>
> - [ ] Lab `luks-volume` passed

**Practice:**

- [ ] Configure `/etc/crypttab` and `/etc/fstab` so the volume mounts automatically with an interactive passphrase prompt at boot

## 7. Full-Disk Encryption During Installation

Most RHEL and Ubuntu installers offer an "Encrypt my disk" option during OS installation — this is LUKS under the hood, applied to the root filesystem (and usually `/boot` stays unencrypted, or on some setups a separate small `/boot` partition is required, since the bootloader needs to read kernel/initrd files before any passphrase has been entered).

```bash
lsblk -f                      # a LUKS-encrypted root shows FSTYPE "crypto_LUKS" on the raw partition, with the real filesystem one layer down on the mapped device
```
This is exactly the layering from Section 1, just set up by the installer instead of by hand — `/dev/sda2` shows as `crypto_LUKS`, and `/dev/mapper/luks-xxxx` (or similarly named) shows the actual `ext4`/`xfs` filesystem underneath it, unlocked automatically via an interactive boot-time prompt unless the installer was told to use a TPM-backed or keyfile-based unlock instead.

**Practice:**

- [ ] Run `lsblk -f` on a LUKS-encrypted system and identify the raw `crypto_LUKS` device versus its decrypted `/dev/mapper/` counterpart

---

## 8. What You Will Stumble Upon at Work

- **"I can't mount this partition" on an encrypted drive someone handed you.** `lsblk -f` showing `crypto_LUKS` instead of a normal filesystem type is the tell — it needs `cryptsetup luksOpen` first; mounting the raw device directly will simply fail with "wrong fs type" because there genuinely isn't a readable filesystem there without unlocking it.
- **A decommissioned or returned server's drive needing secure wiping.** If the drive was LUKS-encrypted from the start, destroying the header (or just the key slots) with `cryptsetup luksErase` or even just overwriting the header region is **cryptographically equivalent to a full secure wipe** of the entire underlying data, instantly — a well-known, legitimate technique precisely because of how LUKS's key-wrapping works, far faster than overwriting the entire disk.
- **A server that won't boot unattended because it's waiting at a LUKS passphrase prompt on the physical console.** Exactly Section 6's `crypttab` keyfile tradeoff — either someone needs physical/console access to type the passphrase, or the design needs to move to a keyfile-based (or network-based, like Clevis+Tang) unlock mechanism deliberately.
- **Migrating an encrypted volume to new hardware and "losing" the data despite having the right passphrase.** Forgetting to also migrate (or having never backed up) the LUKS header — if the header itself was lost or corrupted in the move, no passphrase will help; this is exactly why Section 5's header backup habit matters in practice, not just in theory.
- **Performance concerns about encryption overhead.** Modern CPUs with AES-NI hardware acceleration make LUKS's overhead negligible for the vast majority of real workloads — a legitimate historical concern that's rarely the actual bottleneck on current hardware, worth knowing so you don't reflexively blame encryption for an unrelated performance issue.

---

## 9. Advanced / Troubleshooting

- **Clevis + Tang (network-bound disk encryption, NBDE)**: lets a server automatically unlock its own LUKS volumes at boot **only while it can reach a specific network server** (a Tang server) — solving Section 6's keyfile-on-disk problem by requiring network proximity instead of a locally-stored secret; common in RHEL environments specifically for unattended-but-still-protected server boots.
- **TPM-backed unlocking**: binding the LUKS unlock key to the system's TPM chip (via `systemd-cryptenroll --tpm2-device=auto /dev/sdb1` plus `tpm2-device=auto` in crypttab on RHEL 9/10 and current Ubuntu, or `clevis` with a TPM pin). `systemd-cryptenroll` can also enroll FIDO2 security keys and recovery keys so the volume unlocks automatically only on that specific physical machine, tying the encryption to hardware presence rather than a human-known passphrase or a plaintext keyfile.
- **`cryptsetup benchmark`**: measures the actual throughput of different cipher/mode combinations on the current hardware — useful when choosing a cipher deliberately for a performance-sensitive use case rather than accepting the (perfectly reasonable) default.
- **LUKS on top of LVM, or LVM on top of LUKS**: both orderings exist in real deployments. LUKS-under-LVM (encrypt first, then carve up logical volumes from the decrypted space) means every LV shares one passphrase prompt at boot; LVM-under-LUKS (encrypt each individual LV separately) allows different passphrases per volume at the cost of unlocking each one separately — see [[LVM]] for the volume-management side of this choice.
- **Re-encryption in place**: `cryptsetup reencrypt` (LUKS2) can replace the volume key or change the cipher online, and with `--encrypt --reduce-device-size` it can even encrypt an existing unencrypted device in place. `cryptsetup convert --type luks2` upgrades a LUKS1 header. All of this avoids a full backup/restore cycle — a genuinely risky, long-running operation that absolutely requires a verified-working backup beforehand regardless of the tool's own safety mechanisms.

---

## Self-Check Questions

> [!question]- 1. Which device do you format and mount: `/dev/sdb1` or `/dev/mapper/myvolume`?
> The mapped, decrypted device `/dev/mapper/myvolume`. The raw partition only holds the LUKS header and ciphertext.

> [!question]- 2. What do `/etc/crypttab` and `/etc/fstab` each contain for an encrypted data volume?
> crypttab: mapped name, LUKS device (by UUID), key file or `none`, options. fstab: the `/dev/mapper/NAME` device and its mount point.

> [!question]- 3. How do you add a recovery passphrase without re-encrypting the data?
> `cryptsetup luksAddKey DEVICE`. Each key slot wraps the same volume key.

> [!question]- 4. Why back up the LUKS header?
> If the header is damaged, the wrapped volume key is lost and no passphrase can unlock the data.

> [!question]- 5. What are the options for unlocking a server's volume at boot without a person typing a passphrase?
> A key file in crypttab (weakest), Clevis + Tang (network-bound), or TPM2 via `systemd-cryptenroll` or Clevis.

> [!question]- 6. What does `lsblk -f` show for an encrypted partition?
> FSTYPE `crypto_LUKS` on the raw partition, with the real filesystem on the `/dev/mapper/...` device below it once opened.

> [!question]- 7. What does LUKS protect against, and what does it not?
> Data at rest: a stolen disk, a returned or discarded drive, a lost laptop. It does nothing while the volume is unlocked and mounted, so a running, compromised system exposes the data.

> [!question]- 8. What is a key slot, and why can you change a passphrase without re-encrypting the disk?
> The data is encrypted with one master (volume) key. Each key slot stores that master key encrypted with a different passphrase or key file, so adding or changing a passphrase only rewrites a slot.

> [!question]- 9. How do you check which key slots are in use, and test a passphrase without unlocking?
> `cryptsetup luksDump DEV` lists the slots (keyslots in LUKS2); `cryptsetup open --test-passphrase DEV` checks a passphrase.

> [!question]- 10. What is the difference between `luksRemoveKey` and `luksKillSlot`?
> `luksRemoveKey` removes the slot that matches the passphrase you type. `luksKillSlot DEV N` removes slot N by number, for example a forgotten or leaked passphrase, after you prove you know another one.

> [!question]- 11. How does Clevis or `systemd-cryptenroll --tpm2-device=auto` unlock a volume at boot?
> It seals a key in the machine's TPM (or with Clevis, a Tang network server) that is released only on that machine in a trusted boot state, so no one has to type a passphrase. Keep a passphrase slot as a fallback.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Format (destroys data) | `cryptsetup luksFormat DEV` |
| Open / close | `cryptsetup open DEV NAME` · `cryptsetup close NAME` |
| Inspect | `cryptsetup luksDump DEV` · `cryptsetup status NAME` · `lsblk -f` |
| Test a passphrase | `cryptsetup open --test-passphrase DEV` |
| Key slots | `luksAddKey DEV` · `luksRemoveKey DEV` · `luksKillSlot DEV N` · `luksChangeKey DEV` |
| Header backup | `cryptsetup luksHeaderBackup DEV --header-backup-file FILE` |
| Boot unlock | `/etc/crypttab`: `NAME UUID=… none luks` · fstab: `/dev/mapper/NAME …` |
| TPM2 / FIDO2 | `systemd-cryptenroll --tpm2-device=auto DEV` · `--fido2-device=auto` |

---

## Connections
- **Parent Node:** [[11 - Disks and Filesystems]]
- **Related Notes:** [[LVM]], [[Filesystems]], [[Adding Disks]], [[Backups]], [[Firewall]]
