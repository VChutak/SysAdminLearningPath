---
title: "22 - Cloud & Virtualization"
parent: "[[Linux Roadmap]]"
order: 22
status: core-concept
aliases:
  - "22 - Cloud and Virtualization"
tags: [devops, linux, cloud, virtualization, kvm, libvirt, aws, azure, gcp]
category: Linux Roadmap
outcome: "Run Linux on virtual machines and in the cloud: provision instances, use cloud-init, and manage storage and networking there."
---

# 22 - Cloud & Virtualization

**Parent:** [[Linux Roadmap]] | **Previous:** [[21 - Backup & Recovery]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Everything so far in this vault assumed a physical or already-provisioned Linux box. In practice, most servers a sysadmin touches today are either a **virtual machine** (on-prem KVM/VMware, or a cloud provider's hypervisor underneath) or managed through a **cloud provider's API** rather than a keyboard at a rack. This spine covers the two things that change once "the server" is no longer a physical box you can walk up to: **virtualization** (how one physical host runs many Linux guests) and **cloud fundamentals** (how AWS/Azure/GCP expose the same Linux sysadmin concepts — storage, networking, identity — through an API and a shared-responsibility model instead of a cable and a login prompt).

> [!note] Children not yet written
> Unlike the other spine nodes in this vault, no detailed `_exp` sub-notes exist under this one yet. This page lays out the scope and the planned children (Section 4) so they can be filled in one at a time, the same way the rest of the roadmap was built.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Virtualization: KVM & libvirt]]: Several notes in this parent area — cloud-init & Images, Infrastructure as Code: Terraform Intro — already used virt-install and referenced
1. [[Cloud Basics]]: KVM & libvirt covered virtualization on a single host you directly manage
1. [[Cockpit Web Console]]: Every tool covered so far in this roadmap has been command-line based

## 1. Virtualization: One Physical Host, Many Linux Guests

| Concept | What it means |
| :--- | :--- |
| **Hypervisor** | The layer that lets one physical machine run several independent "virtual machines." **Type 1** (bare-metal: KVM, ESXi, Hyper-V) runs directly on hardware; **Type 2** (hosted: VirtualBox, VMware Workstation) runs as an application on top of a host OS |
| **KVM** | The Linux kernel's own hypervisor (Kernel-based Virtual Machine) — turns a regular Linux kernel into a Type 1 hypervisor |
| **libvirt** / **virsh** | The standard management layer and CLI in front of KVM (and other hypervisors), the way `systemctl` is a standard front end over different init mechanisms |
| **QEMU** | The device emulator KVM relies on for things the CPU can't virtualize directly (disk controllers, NICs, etc.) |

```bash
sudo dnf install -y qemu-kvm libvirt virt-install virt-manager     # RHEL
sudo apt install -y qemu-kvm libvirt-daemon-system virtinst virt-manager   # Ubuntu

virsh list --all                      # every VM libvirt knows about, running or not
virsh start myvm        virsh shutdown myvm       virsh destroy myvm   # graceful vs hard stop
virsh dominfo myvm                    # CPU/memory/state for one VM
virt-install --name myvm --memory 2048 --vcpus 2 --disk size=20 --cdrom /path/to.iso
```
A VM's **virtual disk** is usually a single file (`qcow2` format — copy-on-write, supports snapshots) sitting on the host's real filesystem, which is exactly why [[LVM]] and [[Filesystems]] skills carry straight over: the host just needs somewhere good to put those files, and the guest manages its own filesystem inside that file independently.

> [!warning] Exam/interview-relevant distinction
> A **snapshot** (`virsh snapshot-create-as`) is fast, cheap, and point-in-time — not a backup on its own, same caution as an LVM snapshot ([[LVM]], [[Backups]]). A real backup still needs the guest's data copied **out** to somewhere else.

---

## 2. Cloud Fundamentals: Same Linux, Different Front Door

The Linux **inside** an EC2 instance, an Azure VM, or a GCE instance is the same Linux covered everywhere else in this vault. What changes is how you **provision, network, and manage** it:

| On-prem/physical concept | Cloud equivalent |
| :--- | :--- |
| Racking a server, plugging in a cable | **API call** (console, CLI, or Terraform/CloudFormation) provisions a VM in seconds |
| A static IP from the network team | An **elastic/public IP**, often NAT'd, attached or released via API |
| [[Firewall]] rules on the host (`nft`/`firewalld`/`ufw`) | **Security groups** / **NSGs** — a firewall enforced **outside** the instance, at the hypervisor/network layer, in addition to (not instead of) the host's own firewall |
| Physical disk, LVM | **Block storage volumes** (EBS, Managed Disks, Persistent Disks) — network-attached, detachable, snapshot-able independent of the instance |
| SSH key copied by hand | **Cloud-init**: injects your SSH key and a first-boot script automatically at instance creation |
| One admin's root password | **IAM** — API-level identity and permissions, layered on top of (not replacing) the guest OS's own [[Users and Groups]] |

```bash
# cloud-init: the standard "configure this instance on first boot" mechanism, present on nearly every cloud image
cloud-init status                      # did it finish, and cleanly?
cat /etc/cloud/cloud.cfg               # what it's configured to do
```
Almost every official cloud Linux image ships with **cloud-init** pre-installed specifically so a provider-agnostic "inject SSH key + run this script" contract works the same way on AWS, Azure, GCP, or a local KVM image — a direct, practical link back to [[Ansible Basics]]: cloud-init handles first-boot bootstrapping, Ansible handles everything **after** that.

> [!failure] "The shared responsibility model" is not optional reading
> The cloud provider secures the **hypervisor and physical facility**. **You** still own: the guest OS's patches ([[Install / Remove / Upgrade Packages]]), its users and SSH keys ([[Users and Groups]], [[SSH & Tunneling]]), its firewall rules (**in addition to** the security group), and its application-level security ([[SELinux]]/[[AppArmor]], [[Firewall]]). A security group that's wide open is exactly as dangerous as a misconfigured host firewall — the cloud doesn't fix bad host-level security, it just adds a second layer you also have to get right.

---

## 3. What You Will Stumble Upon at Work

- **"The server's up but I can't SSH in."** Check the security group/NSG **first** (cloud-level), then the host firewall ([[Firewall]]) — both have to allow it, and forgetting either looks identical from the outside.
- **A cloud instance's disk "disappearing" on stop/start.** Depends entirely on whether the attached storage is **ephemeral** (local to that physical host, gone on stop) or a **persistent volume** (survives independently) — know which one an instance type/image gives you by default.
- **Snapshots mistaken for backups.** Same caution as LVM snapshots: fast and convenient, but tied to the same provider/region/account unless explicitly copied out ([[Backups]]).
- **Config drift between "the Terraform/CloudFormation definition" and what's actually running**, because someone made a manual console change — the same discipline [[Git for Sysadmins]] and [[Ansible Basics]] apply to on-prem configs applies here, just with the provider's infrastructure-as-code tool instead of (or alongside) Ansible.

---

## 4. Planned Children

- **KVM, libvirt & virt-install** — hands-on VM lifecycle, storage pools, virtual networking, snapshots
- **Cloud-init & First-Boot Provisioning** — writing user-data, debugging a cloud-init failure
- **AWS/Azure/GCP CLI Fundamentals** — `aws`/`az`/`gcloud` basics, instance metadata service, IAM roles vs host users
- **Infrastructure as Code (Terraform basics)** — the cloud-side counterpart to [[Ansible Basics]]

---

## 5. Hands-On Checklist

- [ ] Create a local KVM VM with `virt-install`, confirm it with `virsh list`
- [ ] Take a `virsh` snapshot, make a change, revert, and confirm the change is gone
- [ ] Spin up one free-tier cloud instance and inspect `cloud-init status` + its injected SSH key
- [ ] Deliberately misconfigure a security group/NSG and observe the exact "connection timed out" vs "connection refused" difference ([[Firewall]], [[Network Troubleshooting]])
- [ ] Attach and detach a cloud block storage volume from a running instance without rebooting it

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[21 - Backup & Recovery]]
- **Children:** [[Virtualization: KVM & libvirt]], [[Cloud Basics]], [[Cockpit Web Console]]
- **Related Notes:** [[16 - Containerization]], [[LVM]], [[Firewall]], [[SSH & Tunneling]], [[Users and Groups]], [[Ansible Basics]], [[Backups]], [[Network Troubleshooting]]
