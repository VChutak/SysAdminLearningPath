---
title: "Kernel Modules, sysctl & initramfs"
parent: "[[12 - Booting Linux]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "Kernel Modules and initramfs"
tags: [devops, linux, kernel, modules, sysctl, initramfs, dracut, rhcsa]
category: Linux Roadmap
verified: 2026-12-14
---

# Kernel Modules, `sysctl` & `initramfs`

**Parent:** [[12 - Booting Linux]]

> [!info] Sub-Node
> [[Boot Sequence & Kernel]] covers the high-level sequence from power-on to a running system. This note zooms into three specific, closely related pieces of that picture that a sysadmin actually manipulates day to day: **kernel modules** (loadable drivers and features), **`sysctl`** (tuning the running kernel's behavior), and **`initramfs`** (the minimal filesystem the kernel needs before it can even reach the real root filesystem). None of them is a separate RHCSA objective, but they sit under several (*modify the system bootloader*, *manage tuning profiles*, persistent storage, firewall and container hosts) and come up constantly in real troubleshooting: a missing driver, a kernel parameter that needs tuning, or a system that won't boot after a storage change.

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not separate objectives on RHEL 9 or 10. Supports *modify the system bootloader* and *manage tuning profiles*; `sysctl` persistence often appears inside other tasks |
> | **CompTIA Linux+ (XK0-006)** | **1.1** Basic Linux concepts; **1.2** Device management. Topics: System Management: kernel modules (`lsmod`, `modprobe`, `modinfo`), `sysctl`, initramfs |
> | **LPIC-1 (v5.0)** | **101.1** Determine and configure hardware settings. Topics: `lsmod`, `modprobe`, `modinfo`, `lspci`, `lsusb`, `/sys` and `/proc`, udev (`sysctl` itself is LPIC-2) |
> | **LFCS** | Operations Deployment: Configure kernel parameters, persistent and non-persistent |

---

## 1. Kernel Modules: Drivers and Features, Loaded On Demand

> [!model] Mental model: a running kernel you can extend and tune, and a suitcase for early boot
> The kernel is not fixed at boot: **modules** add drivers and features while it runs, and **sysctl** knobs under `/proc/sys` change its behaviour live. Both reset at reboot unless written to `/etc/modules-load.d/` or `/etc/sysctl.d/`. The **initramfs** is the suitcase the kernel unpacks before the real root exists; anything needed to reach the root disk (storage drivers, LVM, LUKS) must be packed in it, which is why some changes need `dracut` or `update-initramfs`.

The Linux kernel doesn't need to contain every possible driver compiled directly into it — most functionality (filesystem drivers, network card drivers, USB support, etc.) exists as separate, **loadable kernel modules** (`.ko` files) that can be added or removed from a running kernel without a reboot.

```bash
lsmod                           # list all currently loaded modules, with size and what depends on them
modinfo e1000e                  # details about a specific module: description, parameters, dependencies, license
```

```bash
sudo modprobe e1000e            # load a module (and anything it depends on)
sudo modprobe -r e1000e         # remove a module (fails if something is actively using it)
sudo insmod /path/to/module.ko  # load a module from an exact file path, WITHOUT resolving dependencies
sudo rmmod e1000e               # remove a module, also without dependency resolution
```

> [!note] Use `modprobe`, not `insmod`/`rmmod`, in almost all real situations
> `modprobe` automatically resolves and loads any other modules a given module depends on (and refuses to remove a module something else still needs) by consulting `/lib/modules/$(uname -r)/modules.dep`. `insmod`/`rmmod` operate on a single file with zero dependency awareness — genuinely useful only when testing a module you just built yourself, not for routine module management.

**Where modules actually live:**
```bash
ls /lib/modules/$(uname -r)/kernel/drivers/   # organized by subsystem: net/, scsi/, usb/, etc.
```
Modules are stored under a path specific to the **running kernel version** — `$(uname -r)` — which is exactly why a kernel upgrade needs its own matching set of modules, and why a module built for one kernel version generally can't be loaded into a different one without recompiling.

**Practice:**

- [ ] List currently loaded modules with `lsmod` and pick one to inspect in detail with `modinfo`
- [ ] Load and then cleanly unload a harmless test module with `modprobe`/`modprobe -r`

---

## 2. Loading Modules Automatically at Boot

A module loaded by hand with `modprobe` disappears again on reboot unless it's configured to load automatically:

```bash
# /etc/modules-load.d/mymodule.conf  (or a single file /etc/modules on some older Debian-family systems)
mymodule
```
Any file under `/etc/modules-load.d/` listing one module name per line gets loaded automatically at boot by `systemd-modules-load.service`.

**Preventing a module from loading at all** (useful for a driver known to cause problems, or a module you deliberately want blacklisted for security/compatibility reasons):
```bash
# /etc/modprobe.d/blacklist-mymodule.conf
blacklist mymodule
```
`blacklist` alone only stops the module from being loaded **automatically** (via dependency resolution or hardware auto-detection) — it doesn't stop someone from still running `modprobe mymodule` by hand. For a genuinely hard block, combine it with an explicit `install mymodule /bin/false` line in the same file, which replaces the module's actual load command with one that always fails (`/bin/true` also blocks it, silently; see [[Boot Sequence & Kernel]] section 6). If the module is loaded during early boot, rebuild the initramfs too.

```bash
# /etc/modprobe.d/mymodule-options.conf
options mymodule some_parameter=1
```
This is how module-specific parameters (documented via `modinfo <module>`'s "parm:" lines) get set persistently, rather than passed manually every time.

---

> [!lab] Lab `module-blacklist`: Stop a kernel module from ever loading
> Security policy: no USB storage. Make sure `usb_storage` is never loaded, neither automatically nor by a manual `modprobe`.
>
> ```bash
> lab setup module-blacklist
> lab shell
> lab check module-blacklist
> ```
>
> - [ ] Lab `module-blacklist` passed

## 3. `sysctl`: Tuning a Running Kernel

`sysctl` reads and writes **kernel runtime parameters** — values that control kernel behavior while the system is running, without needing a reboot or a module reload. Every parameter also has a direct filesystem representation under `/proc/sys/`.

```bash
sysctl -a                               # list every current kernel parameter and its value (long output)
sysctl net.ipv4.ip_forward              # read one specific parameter
sudo sysctl -w net.ipv4.ip_forward=1    # change it immediately, for the CURRENT boot session only
cat /proc/sys/net/ipv4/ip_forward        # the exact same value, read directly from the proc filesystem
```

> [!note] `sysctl -w` and writing directly to `/proc/sys/` are equivalent
> `sysctl net.ipv4.ip_forward` and `cat /proc/sys/net/ipv4/ip_forward` return the identical value because `sysctl` is really just a friendlier interface over the same `/proc/sys/` tree — the dots in a sysctl name (`net.ipv4.ip_forward`) map directly to slashes in the proc path (`net/ipv4/ip_forward`). Either reading method works; which one you reach for is mostly a matter of convenience or what a script already expects.

**Persisting a change across reboots** — exactly the same persistence pattern seen elsewhere in this vault ([[ulimits]]' `limits.conf`, [[IP Routing]]'s non-persistent `ip route add`): a runtime change made with `sysctl -w` vanishes on reboot unless it's also written into a config file.
```bash
# /etc/sysctl.d/99-custom.conf
net.ipv4.ip_forward = 1
vm.swappiness = 10
```
```bash
sudo sysctl --system             # reload ALL sysctl config files (/etc/sysctl.conf, /etc/sysctl.d/*.conf, etc.) and apply immediately
sudo sysctl -p /etc/sysctl.d/99-custom.conf   # reload just one specific file
```

**Parameters worth actually knowing by name**, since they come up constantly in real troubleshooting:

| Parameter | What it controls |
| :--- | :--- |
| `net.ipv4.ip_forward` | Whether this host forwards packets between interfaces — the router/NAT on-switch, covered in [[IP Routing]] |
| `vm.swappiness` | How aggressively the kernel swaps memory to disk versus reclaiming page cache (0–200 on kernels 5.8+, default 60; lower = less eager to swap; see [[Swap Space\|Swap]]) |
| `fs.file-max` | System-wide maximum open file descriptors — the system-level ceiling sitting above the per-process [[ulimits]] `nofile` limit |
| `kernel.panic` | Seconds to wait after a kernel panic before automatically rebooting (0 = never, hang forever instead) |
| `net.ipv4.tcp_syncookies` | A SYN-flood mitigation — covered implicitly in [[TCP/IP Stack]]'s Transport layer discussion |
| `net.ipv4.icmp_echo_ignore_all` | Already tested live in [[ICMP]] — disables all ping responses host-wide |

---

> [!lab] Lab `sysctl-persist`: Tune the kernel, permanently
> Turn on IP forwarding and set `net.core.somaxconn` to 4096, now and at every boot, in `/etc/sysctl.d/90-lab.conf`.
>
> ```bash
> lab setup sysctl-persist
> lab shell
> lab check sysctl-persist
> ```
>
> - [ ] Lab `sysctl-persist` passed

**Practice:**

- [ ] Change a `sysctl` parameter live, confirm it with both `sysctl` and the matching `/proc/sys/` path, then make it persistent in `/etc/sysctl.d/`

## 4. `initramfs`: The Kernel's Bootstrap Filesystem

Here's the chicken-and-egg problem `initramfs` solves: the kernel needs drivers to access the real root filesystem (which might be on RAID, LVM, an encrypted LUKS volume, or an exotic storage controller) — but those drivers are themselves files that normally live *on* the root filesystem. `initramfs` (initial RAM filesystem) is a small, temporary filesystem loaded into memory by the bootloader **alongside** the kernel, containing exactly enough — drivers, tools, scripts — to find, unlock (if encrypted), and mount the real root filesystem, at which point it hands off control and gets discarded.

```
Bootloader (GRUB) loads:
  1. The kernel image (vmlinuz)
  2. The initramfs image (initramfs-*.img / initrd.img)
       ↓
Kernel boots, mounts initramfs as a temporary root
       ↓
initramfs's own init script: loads needed modules (storage drivers, LUKS tools),
  finds and mounts the REAL root filesystem
       ↓
Control switches ("switch_root") to the real root filesystem; initramfs is discarded
       ↓
Normal boot continues (systemd becomes PID 1, etc. -- see [[Boot Sequence & Kernel]])
```

This directly explains a fact from [[LUKS Disk Encryption|LUKS Encryption]] Section 7: an encrypted root filesystem's passphrase prompt happens **during the initramfs stage** — the tools needed to unlock LUKS have to already be present in that temporary bootstrap environment, because the real root filesystem (where those tools would normally live) isn't reachable yet.

**Finding and inspecting the current initramfs:**
```bash
ls -la /boot/initramfs-$(uname -r).img         # RHEL naming
ls -la /boot/initrd.img-$(uname -r)             # Ubuntu naming
lsinitrd /boot/initramfs-$(uname -r).img        # RHEL: list its actual contents without fully extracting it
lsinitramfs /boot/initrd.img-$(uname -r)        # Ubuntu equivalent
```

**Rebuilding it** — necessary any time something that affects early boot changes: adding a storage driver module, changing `/etc/crypttab`, modifying certain `/etc/fstab` entries, or installing a new kernel:
```bash
sudo dracut -f                                   # RHEL: rebuild for the CURRENTLY running kernel
sudo dracut -f /boot/initramfs-6.12.0-55.el10.x86_64.img 6.12.0-55.el10.x86_64   # rebuild for a SPECIFIC kernel version
sudo update-initramfs -u                          # Ubuntu: update for the current kernel
sudo update-initramfs -u -k all                   # Ubuntu: update for every installed kernel
```

> [!failure] Forgetting to rebuild initramfs after a relevant config change is a classic boot-breaking mistake
> Exactly the scenario flagged in [[Software RAID (mdadm)|RAID mdadm]] Section 5 and [[LUKS Disk Encryption|LUKS Encryption]]: editing `/etc/crypttab`, `/etc/mdadm.conf`, or adding a storage-related kernel module option, and then rebooting **without** rebuilding initramfs first, means the new configuration is completely invisible to the boot process — the old initramfs, baked before the change, is still what actually runs. The system can fail to find or unlock its own root filesystem at the next boot, even though every configuration file on disk looks perfectly correct once you *can* boot into it to check.

---

> [!lab] Lab `initramfs-module`: Put a driver into the initramfs [VM]
> Make the `nbd` driver part of the initramfs (Ubuntu: `/etc/initramfs-tools/modules`; RHEL: a file in `/etc/dracut.conf.d/`) and rebuild the initramfs of the running kernel.
>
> Needs the full VM: containers have no bootloader or initramfs. Works on both VMs (`LAB_MACHINE=rhel` for AlmaLinux).
>
> ```bash
> VAGRANT_EXPERIMENTAL=disks vagrant up ubuntu   # once, in the lab folder
> LAB_BACKEND=vagrant lab setup initramfs-module
> LAB_BACKEND=vagrant lab shell
> LAB_BACKEND=vagrant lab check initramfs-module
> ```
>
> - [ ] Lab `initramfs-module` passed

**Practice:**

- [ ] Find your system's current initramfs file and list its contents with `lsinitrd` (RHEL) or `lsinitramfs` (Debian/Ubuntu)
- [ ] Deliberately rebuild the initramfs after a (harmless, reversible) configuration change and confirm the rebuild actually completed
- [ ] Explain, without looking it up, why an encrypted root filesystem's passphrase prompt happens before the real root filesystem is even mounted

## 5. What You Will Stumble Upon at Work

- **A new network card, USB device, or storage controller "not detected" after installing new hardware.** Check `lsmod` for the expected driver module and `dmesg | grep -i <device>` for whether the kernel even attempted to load one — frequently the fix is as simple as `modprobe <driver>`, or confirming the right driver is in the `initramfs` if it's needed that early (a boot storage controller, specifically).
- **A `sysctl -w` change that "worked" during testing, then vanished after a maintenance reboot.** Exactly Section 3's persistence warning — the fix always needs a file under `/etc/sysctl.d/`, not just remembering to re-run the command.
- **A server that won't boot after switching its root filesystem to LVM, RAID, or an encrypted volume.** The overwhelmingly common root cause is exactly Section 4's warning — the initramfs was never rebuilt to include the new drivers/tools the new boot-time storage layout requires.
- **"Why does `/proc/sys/...` show a different value than I expected" after editing a config file.** Confirm the file was actually reloaded (`sysctl --system` or a specific `-p <file>`) — simply editing a `/etc/sysctl.d/*.conf` file changes nothing on its own until it's explicitly applied or the system reboots.
- **A module stuck and refusing to unload with `modprobe -r`.** Something is still actively using it — `lsmod`'s own output shows a "Used by" count and names; check that before assuming the removal command itself is broken.

---

## 6. Advanced / Troubleshooting

- **`modprobe --showconfig`**: dumps the fully resolved configuration (all blacklists, options, aliases) `modprobe` would actually apply — useful when several `/etc/modprobe.d/*.conf` files might be interacting in a way that isn't obvious from reading any single one.
- **Early vs. late module loading in initramfs (dracut's `--add-drivers` / `--force-drivers`)**: for genuinely obscure storage controllers that dracut's own hardware detection misses, drivers can be explicitly forced into the generated initramfs — a real, if rare, troubleshooting technique for hardware dracut doesn't automatically recognize.
- **`sysctl` namespaces and containers**: many `sysctl` parameters are genuinely global to the host kernel and **cannot** be changed from inside an unprivileged container, regardless of permissions inside it — a frequent point of confusion when a containerized application's documentation suggests a `sysctl` tweak that simply has no effect (or errors) from within the container.
- **`dracut --list-modules`**: shows every dracut module available to be included in an initramfs build — useful for understanding exactly what capability (network boot, LUKS support, a specific filesystem) a particular initramfs does or doesn't include.
- **Signed/locked-down kernels and module signing**: on systems with Secure Boot and kernel lockdown enabled, only modules signed with a trusted key can be loaded at all — a real, increasingly common source of "why won't this third-party driver module load" that has nothing to do with `modprobe`/dependency resolution and everything to do with the system's signing policy.

---

## Self-Check Questions

> [!question]- 1. Why use `modprobe` instead of `insmod`?
> `modprobe` resolves dependencies from `modules.dep` and finds the module by name; `insmod` needs a file path and loads only that one file.

> [!question]- 2. How do you load a module at every boot?
> Put its name on a line in a file under `/etc/modules-load.d/` (read by `systemd-modules-load.service`).

> [!question]- 3. Does `blacklist name` stop `modprobe name`?
> No. It only stops automatic loading. Add `install name /bin/false` (or `/bin/true`) to block every load.

> [!question]- 4. How do you make `net.ipv4.ip_forward = 1` survive a reboot, and apply it now?
> Put it in a file in `/etc/sysctl.d/` (for example `99-custom.conf`), then run `sysctl --system`.

> [!question]- 5. When must you rebuild the initramfs?
> After changes the early boot depends on: new storage drivers, crypttab, RAID or LVM for the root filesystem, or module options and blacklists for early-loaded modules. New kernel packages rebuild it automatically.

> [!question]- 6. How do you see a module's parameters, and set one permanently?
> `modinfo -p NAME` (or `modinfo NAME`) lists them; current values are under `/sys/module/NAME/parameters/`. Make one permanent with `options NAME key=value` in a file in `/etc/modprobe.d/`.

> [!question]- 7. How do you really stop a module from ever loading, even on request?
> `blacklist NAME` only stops automatic loading by alias. Add `install NAME /bin/false` in `/etc/modprobe.d/` so an explicit `modprobe NAME` fails too, and rebuild the initramfs if the module is in it.

> [!question]- 8. `modprobe -r` says the module is in use. How do you find out by what?
> `lsmod | grep NAME`: the "Used by" column shows the count and the dependent modules. Remove those first, or stop the process or unmount the filesystem that holds it.

> [!question]- 9. What is the difference between `sysctl -w` and a file in `/etc/sysctl.d/`?
> `sysctl -w` changes the running kernel only, until reboot. A file in `/etc/sysctl.d/` is applied at every boot (and now with `sysctl --system`).

> [!question]- 10. Where is a sysctl key in the filesystem?
> Under `/proc/sys`, with dots turned into slashes: `net.ipv4.ip_forward` is `/proc/sys/net/ipv4/ip_forward`.

> [!question]- 11. What is the initramfs, and why can a missing driver in it stop the boot?
> A small archive the boot loader loads with the kernel. It contains the drivers and tools needed to find and mount the real root filesystem (storage controllers, LVM, LUKS, RAID). Without them the system drops to an emergency shell.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| List / inspect modules | `lsmod` · `modinfo NAME` |
| Load / unload | `modprobe NAME` · `modprobe -r NAME` |
| Load at boot | `/etc/modules-load.d/NAME.conf` |
| Options / block | `/etc/modprobe.d/*.conf`: `options NAME k=v` · `blacklist NAME` + `install NAME /bin/false` |
| Read / set sysctl | `sysctl KEY` · `sysctl -w KEY=VALUE` (this boot only) |
| Persist sysctl | `/etc/sysctl.d/99-custom.conf` → `sysctl --system` |
| Inspect initramfs | `lsinitrd` (RHEL) · `lsinitramfs` (Ubuntu) |
| Rebuild initramfs | `dracut -f` (RHEL) · `update-initramfs -u` (Ubuntu) |

---

## Connections
- **Parent Node:** [[12 - Booting Linux]]
- **Related Notes:** [[Boot Sequence & Kernel]], [[GRUB]], [[systemd Targets]], [[LUKS Disk Encryption|LUKS Encryption]], [[Software RAID (mdadm)|RAID mdadm]], [[ulimits]], [[IP Routing]]
