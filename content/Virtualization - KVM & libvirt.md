---
title: "Virtualization: KVM & libvirt"
parent: "[[22 - Cloud & Virtualization]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "KVM and libvirt"
tags: [devops, linux, virtualization, kvm, libvirt, qemu, hypervisor, rhcsa]
category: Linux Roadmap
verified: 2026-12-17
---

# Virtualization: KVM & libvirt

**Parent:** [[22 - Cloud & Virtualization]]

> [!info] Sub-Node
> Several notes in this parent area — [[cloud-init & Images]], [[Terraform Intro|Infrastructure as Code: Terraform Intro]] — already used `virt-install` and referenced KVM/libvirt directly, assuming this foundation. This note fills that gap: what KVM actually is at the kernel level, how libvirt and its tools sit on top of it, and the practical day-to-day commands for creating, managing, and troubleshooting VMs on a Linux host — the foundation everything else in this parent area builds on.

---

## 1. KVM Is Not a Separate Hypervisor Program — It's Part of the Kernel

**KVM (Kernel-based Virtual Machine)** is a Linux kernel module that turns an ordinary Linux kernel itself into a **Type 1 (bare-metal) hypervisor**, by exposing the CPU's own hardware virtualization extensions (Intel VT-x / AMD-V) directly to the kernel. This is a genuinely important distinction from something like VirtualBox or VMware Workstation (Type 2 hypervisors, which run as an ordinary application *on top of* a host OS) — KVM turns the Linux kernel *itself* into the hypervisor, with VMs running essentially as specially-managed kernel-scheduled processes, gaining near-native performance because there's no separate hypervisor layer sitting between the VM and the actual hardware.

```bash
lsmod | grep kvm                      # confirm the kvm module (kvm_intel or kvm_amd) is loaded
cat /proc/cpuinfo | grep -E 'vmx|svm'  # confirm the CPU itself supports hardware virtualization (vmx=Intel, svm=AMD)
```
> [!note] KVM alone only provides the virtualization *primitive*
> KVM itself just gives the kernel the ability to run guest virtual machines efficiently — it doesn't, by itself, provide device emulation (virtual disks, virtual network cards), a management interface, or VM configuration storage. **QEMU** provides the device emulation (working together with KVM for the actual CPU virtualization — the common real-world pairing is specifically "KVM for CPU/memory virtualization, QEMU for everything else a VM needs to look like a real machine"), and **libvirt** (Section 2) provides the actual management layer a sysadmin interacts with day to day. Understanding that these are three separate, cooperating pieces — not one single "KVM" program — makes troubleshooting far more tractable, since a problem can often be isolated to specifically one of these three layers.

**Practice:**

- [ ] Confirm hardware virtualization support (`vmx`/`svm` in `/proc/cpuinfo`) and that the `kvm` module is loaded

---

## 2. libvirt — The Management Layer

> [!model] Mental model: three cooperating pieces, not one program
> **KVM** (in the kernel) lets the CPU run guest code directly. **QEMU** (one process per VM) pretends to be the rest of a computer: disks, network cards, firmware. **libvirt** manages the VMs: it stores their definitions, starts the QEMU processes, and sets up networks and storage. You talk to libvirt with `virsh`, `virt-install`, Cockpit or virt-manager, and a problem usually lives in exactly one of the three.

```layers
title: The KVM stack, from what you type to the hardware
virsh, virt-install, Cockpit, virt-manager | the tools you use
libvirt | virtqemud and friends on RHEL, libvirtd on Ubuntu: definitions, networks, storage
QEMU | one process per VM: virtual disks, NICs, firmware
KVM | kernel module: runs guest CPU and memory with VT-x or AMD-V
```

**libvirt** is a set of daemons plus a standardized API that provides a consistent way to create, start, stop, and configure VMs — regardless of which actual hypervisor is underneath (KVM/QEMU is the most common on Linux, but libvirt also supports others). Nearly every day-to-day interaction with KVM goes through libvirt's tools rather than talking to QEMU directly:

> [!note] RHEL 10 and Ubuntu 24.04
> RHEL 9 and 10 use **modular daemons**: `virtqemud` (QEMU/KVM), `virtnetworkd`, `virtstoraged` and others, each socket-activated. The single `libvirtd` is deprecated there. Ubuntu 24.04 still runs `libvirtd` by default. On RHEL: `for d in qemu network nodedev nwfilter secret storage interface; do sudo systemctl enable --now virt${d}d.socket; done`.

```bash
systemctl status virtqemud.socket  # RHEL 9/10 (Ubuntu 24.04: systemctl status libvirtd)
virsh list --all                   # list all VMs (running and stopped) libvirt knows about
virsh start web01                  # start a defined VM
virsh shutdown web01               # graceful shutdown (ACPI signal, same as pressing the power button)
virsh destroy web01                # immediate, forceful power-off (same as pulling the power cord — last resort)
```
`virsh` is libvirt's primary command-line management tool — effectively the single most-used command for ordinary VM lifecycle operations, in the same way `systemctl` is the primary tool for managing services.

**Practice:**

- [ ] Practice `virsh shutdown` vs `virsh destroy` and understand when each is the appropriate choice

---

## 3. Defining and Creating a VM

```bash
# The high-level tool for creating a NEW VM (what Cloud-init and Images already used)
virt-install --name web01 \
  --memory 2048 --vcpus 2 \
  --disk path=/var/lib/libvirt/images/web01.qcow2,size=20 \
  --cdrom /var/lib/libvirt/images/ubuntu-24.04.iso \
  --os-variant ubuntu24.04 \
  --network bridge=virbr0
```
Under the hood, libvirt stores every VM's full configuration as an XML document — CPU/memory allocation, disk paths, network interfaces, boot order — and `virt-install` is simply a convenient, higher-level front-end that generates this XML and registers the VM with libvirt, rather than requiring that XML to be hand-written from scratch for every new VM.

```bash
virsh dumpxml web01                     # view a VM's full current configuration as raw XML
virsh edit web01                        # edit a VM's configuration directly (opens the XML in $EDITOR)
```

> [!tip] The XML is the actual source of truth, not the `virt-install` command that created it
> Once a VM exists, its defining configuration lives in libvirt's stored XML, not in whatever command originally created it — `virt-install`'s arguments are a one-time creation convenience, not something libvirt remembers or re-runs. Any later change to CPU count, memory, or attached disks happens by editing that XML (directly, or via a higher-level `virsh` subcommand that edits it on your behalf) — a genuinely important mental model shift for someone expecting VM configuration to work more like a shell script re-run each time.

**Practice:**

- [ ] Create a new VM with `virt-install`, using a qcow2 disk, and inspect its full configuration with `virsh dumpxml`

---

## 4. Virtual Disks — qcow2 and the Same CoW Idea Already Seen Elsewhere

The standard disk image format for KVM/libvirt VMs is **qcow2** (QEMU Copy-On-Write version 2) — and yes, this is genuinely the same copy-on-write concept already covered in [[Snapshots & Restore Testing]], just applied to an entire virtual disk image file rather than an LVM volume or Btrfs subvolume.

```bash
qemu-img create -f qcow2 web01.qcow2 20G     # create a new, empty 20GB qcow2 disk image
qemu-img info web01.qcow2                     # inspect format, actual allocated size vs. virtual size
```
The critical practical property: a qcow2 disk is **thinly/sparsely allocated** by default — a freshly created "20GB" disk consumes almost no actual space on the host's real storage until the guest OS inside actually writes data to it, and the file grows organically as the guest fills it, rather than immediately reserving the full 20GB up front. This is why `qemu-img info` reporting a much smaller "disk size" than the nominal "virtual size" is completely normal and expected, not a sign of a problem or incomplete allocation.

qcow2 also natively supports its own internal snapshots (`qemu-img snapshot`) — directly analogous in purpose to the LVM/Btrfs snapshots already covered, just scoped to a single VM's disk image specifically rather than a whole host volume or filesystem subvolume.

**Practice:**

- [ ] Create a qcow2 disk, check `qemu-img info` before and after writing data into the guest, and observe the actual host-side file size grow

---

## 5. Networking — How a VM Actually Talks to the World

| Mode | How it works | Typical use |
| :--- | :--- | :--- |
| **NAT (default)** | VMs share the host's single IP address, translated through a virtual network (commonly `virbr0`) — the host can reach VMs, but outside machines can't directly reach a VM by its own address without explicit port forwarding | Development/testing VMs that just need outbound internet access |
| **Bridged** | A VM's virtual NIC is attached directly to the host's real physical network — the VM gets its own address on the same network the host itself is on, fully reachable by other real machines | Server VMs that need to be reachable directly on the network, same as any other physical server |
| **Host-only / isolated** | VMs can talk to each other and the host, but have no path to the outside network at all | Fully isolated test environments |

```bash
virsh net-list --all                 # list configured virtual networks
ip addr show virbr0                  # inspect the default NAT virtual bridge interface directly
```
This directly reuses [[Ethernet & ARP/RARP|Ethernet and ARP]] and [[IP Routing]] concepts already covered — a bridged VM genuinely participates in ARP and routing on the real network exactly like a physical machine would; a NAT'd VM instead sits behind the host acting as a router/NAT gateway for it, which is why troubleshooting "why can't I reach my VM from another machine" very often comes down to simply recognizing which of these two networking modes is actually in use.

---

> [!lab] Lab `kvm-libvirt`: Run VMs with KVM and libvirt: disks, snapshots, stopping
> The lab machine runs libvirt with QEMU in software mode (`--virt-type qemu`), so no KVM is needed. Create a 10 GiB thin qcow2 disk `/var/lib/libvirt/images/web01.qcow2`. Import it as VM `web01` with `virt-install` (256 MiB, 1 vCPU, `--osinfo generic`, no network, no graphics), and make it autostart. The disk has no OS, which is enough for this lab. Take a snapshot `clean`, attach a new disk `web01-data.qcow2`, then revert to `clean`. Last, get rid of `stuck01` for good, disk included: it ignores `virsh shutdown`. Tip: while a VM runs, `qemu-img info` needs `-U`.
>
> ```bash
> lab setup kvm-libvirt
> lab shell
> lab check kvm-libvirt
> ```
>
> - [ ] Lab `kvm-libvirt` passed

**Practice:**

- [ ] Compare the default NAT network (`virbr0`) against a bridged network setup, and confirm which one makes the VM directly reachable from another physical machine

## 6. What You Will Actually Encounter at Work

- **"Virtualization doesn't work / `virt-install` fails immediately."** The first, most common real check is confirming hardware virtualization extensions are actually enabled — both in the CPU itself (Section 1's `vmx`/`svm` check) and, commonly overlooked, in the **BIOS/UEFI firmware setting**, where VT-x/AMD-V can be present on the CPU but still disabled by default in firmware on many systems.
- **Nested virtualization** — running KVM *inside* a VM that is itself already running on another hypervisor (common in cloud environments, or when testing this very topic inside a cloud instance) — requires an explicit additional kernel module parameter (`kvm_intel nested=1` or the AMD equivalent) and isn't universally supported by every underlying cloud provider's own VM types.
- **A VM's disk filling up unexpectedly** despite the guest OS inside reporting plenty of free space — a classic qcow2 thin-provisioning confusion (Section 4): the *host's* view of disk usage and the *guest's* view are two entirely separate things, and a thinly-provisioned qcow2 file can genuinely run the host out of real disk space even while the guest OS believes it still has headroom.
- **Needing to resize a VM's disk after the fact.** `qemu-img resize` grows the underlying qcow2 file itself, but the guest OS's own partition table and filesystem still need to be separately grown from *inside* the guest (`growpart`, then `resize2fs`/`xfs_growfs`, depending on filesystem) — a two-step process that's easy to forget the second half of.
- **Migrating a VM to a different host.** libvirt supports live migration (moving a running VM between hosts with minimal/no downtime) under the right shared-storage and networking conditions — a genuinely common real operational need (hardware maintenance on the current host, rebalancing load) rather than a rare, exotic capability.

---

## 7. Where This Fits RHCSA / Linux+ / Real Work

> [!warning] Scope check for certification prep
> Basic KVM/libvirt VM creation and management is a recognized RHEL skill area, though exact RHCSA exam objectives shift between versions — virtualization fundamentals here are broadly useful and increasingly common in real job requirements regardless of the specific current exam blueprint. In real day-to-day work, KVM/libvirt is the foundation underneath a large share of private/on-prem cloud infrastructure — OpenStack itself is built on top of KVM/libvirt as its actual hypervisor layer in most deployments, and plenty of organizations run KVM/libvirt directly, without any larger cloud platform on top, specifically for straightforward internal server virtualization.

---

## 8. Advanced / Troubleshooting

- **`virt-manager`** (deprecated in RHEL 9, removed from RHEL 10, where Cockpit's Virtual Machines page replaces it; still packaged on Ubuntu): a GUI front-end to the exact same libvirt API `virsh` uses — useful for visual/exploratory work or when first learning, though most real production/server work happens headlessly via `virsh`/`virt-install` over SSH, without a GUI available at all.
- **CPU and memory overcommit**: libvirt allows allocating more total vCPUs/memory across all VMs than the physical host actually has — safe in moderation (not every VM uses its full allocation simultaneously) but a real source of performance problems if pushed too far; [[sar, sysstat & tuned|Sysstat and Tuning]]'s `%steal` metric is directly the tool for detecting exactly this kind of host-level contention from inside an affected guest.
- **virtio drivers**: paravirtualized device drivers (virtio-net, virtio-blk) that guest OSes use to talk to QEMU's virtual devices far more efficiently than fully-emulated generic hardware — a guest OS without proper virtio driver support (common on some older or minimal OS installs) can see dramatically worse disk/network performance than an otherwise identical guest with them properly installed.
- **SPICE/VNC consoles**: `virsh console` or a graphical console connection are how a VM's display is actually reached when it has no network connectivity yet to SSH into (mid-installation, or a networking misconfiguration inside the guest itself) — the virtualization equivalent of physical console access on real hardware.
- **cgroups integration**: KVM VMs are themselves managed via the same cgroups mechanism already covered in [[cgroups]] — libvirt automatically places each VM into its own cgroup, meaning the exact same resource-limiting concepts (memory limits, CPU shares) already learned for containers apply directly, just one layer up, to whole virtual machines.

---

## Self-Check Questions

> [!question]- 1. What are KVM, QEMU and libvirt, and how do they fit together?
> KVM is a kernel module that turns Linux into a hypervisor using the CPU's virtualisation extensions. QEMU emulates the VM's hardware and runs each guest as a process. libvirt is the management layer (daemon, API and XML definitions) that `virsh`, `virt-install`, virt-manager and Cockpit talk to.

> [!question]- 2. How do you confirm a host can run KVM guests?
> The CPU flags `vmx` (Intel) or `svm` (AMD) in `/proc/cpuinfo`, the `kvm_intel` or `kvm_amd` module in `lsmod`, and `/dev/kvm` present. `virt-host-validate` checks all of it.

> [!question]- 3. Which libvirt service runs on RHEL 9/10, and which on Ubuntu 24.04?
> RHEL uses the modular daemons, mainly `virtqemud.socket`. Ubuntu 24.04 uses the monolithic `libvirtd`.

> [!question]- 4. What is the difference between `virsh shutdown` and `virsh destroy`?
> `shutdown` sends an ACPI power-button event so the guest shuts down cleanly. `destroy` cuts the power immediately: use it only when the guest doesn't respond. Neither deletes the VM.

> [!question]- 5. How do you make a VM start when the host boots?
> `virsh autostart NAME` (`--disable` turns it off).

> [!question]- 6. Where is a VM's definition kept, and how do you change it safely?
> As libvirt XML. `virsh dumpxml NAME` shows it; `virsh edit NAME` edits and validates it. Don't edit the files under `/etc/libvirt/qemu/` by hand.

> [!question]- 7. Why is qcow2 the usual disk format, and how do you see its real size?
> It is thin-provisioned (it grows as data is written) and supports snapshots and backing files through copy-on-write. `qemu-img info disk.qcow2` shows the virtual size and the space actually used.

> [!question]- 8. What does a qcow2 backing file let you do?
> Create many VMs from one base image: `qemu-img create -f qcow2 -b base.qcow2 -F qcow2 vm1.qcow2` writes only the differences to `vm1.qcow2`. The base must never change afterwards.

> [!question]- 9. Compare NAT, bridged and isolated VM networking.
> NAT (the `default` network on `virbr0`): guests reach out through the host's address, outside machines can't reach them. Bridged: guests sit on the physical network with their own addresses. Isolated: guests talk only to each other and the host.

> [!question]- 10. A VM won't start because the network `default` is inactive. How do you fix it?
> `virsh net-start default` and `virsh net-autostart default`. Check with `virsh net-list --all`.

> [!question]- 11. How do you find the IP address a NAT guest received?
> `virsh domifaddr NAME`, or `virsh net-dhcp-leases default`.

> [!question]- 12. How do you take and revert a snapshot of a VM?
> `virsh snapshot-create-as NAME before-upgrade`, `virsh snapshot-list NAME`, `virsh snapshot-revert NAME before-upgrade`. Internal snapshots need qcow2 disks.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Host ready | `virt-host-validate` · `lsmod \| grep kvm` · `grep -cE 'vmx\|svm' /proc/cpuinfo` |
| List / start / stop | `virsh list --all` · `virsh start VM` · `virsh shutdown VM` · `virsh destroy VM` |
| Start at boot | `virsh autostart VM` |
| Console | `virsh console VM` (serial) · Cockpit or virt-manager (graphical) |
| Definition | `virsh dumpxml VM` · `virsh edit VM` |
| Create from an image | `virt-install --name VM --memory 2048 --vcpus 2 --disk path=IMG --import --os-variant OS` |
| Disk images | `qemu-img create -f qcow2 D.qcow2 20G` · `qemu-img info D.qcow2` · `qemu-img resize D.qcow2 +10G` |
| Thin clone | `qemu-img create -f qcow2 -b base.qcow2 -F qcow2 vm1.qcow2` |
| Networks | `virsh net-list --all` · `virsh net-start default` · `virsh net-autostart default` |
| Guest IP | `virsh domifaddr VM` · `virsh net-dhcp-leases default` |
| Snapshots | `virsh snapshot-create-as VM NAME` · `virsh snapshot-revert VM NAME` |
| Remove completely | `virsh undefine VM --remove-all-storage` |

---

## Connections
- **Parent Node:** [[22 - Cloud & Virtualization]]
- **Related Notes:** [[cloud-init & Images]], [[Terraform Intro|Infrastructure as Code: Terraform Intro]], [[cgroups]], [[sar, sysstat & tuned|Sysstat and Tuning]], [[Ethernet & ARP/RARP|Ethernet and ARP]], [[IP Routing]], [[Snapshots & Restore Testing]]
