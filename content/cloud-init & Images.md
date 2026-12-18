---
title: "cloud-init & Images"
parent: "[[19 - Automation & Config Management]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Cloud-init and Images"
tags: [devops, linux, cloud, cloud-init, virtualization, kvm, automation, images]
category: Linux Roadmap
verified: 2026-12-17
---

# cloud-init & Images

**Parent:** [[22 - Cloud & Virtualization]]

> [!info] Sub-Node
> [[22 - Cloud & Virtualization]] covers KVM/libvirt and cloud fundamentals broadly. This note is about one specific, extremely common piece of that puzzle: **how a brand-new VM — whether on a public cloud provider or a local KVM host — gets configured automatically the very first time it boots**, with no human ever sitting at a console typing `hostnamectl set-hostname` or pasting in an SSH key by hand. This is the glue between "a generic image file" and "a working, uniquely-configured server," and it underlies virtually every VM launched on AWS/Azure/GCP/OpenStack/local KVM today.

---

## 1. The Problem: One Image, Many Different Servers

> [!model] Mental model: one generic image, made unique at first boot
> Cloud images are deliberately generic: no hostname, no users, no keys. At first boot, cloud-init finds a **datasource** (the cloud's metadata service, or a small NoCloud disk on a local VM), reads the **user-data** you supplied, and runs its modules once: create users and SSH keys, install packages, write files, run commands. The same image then becomes a web server, a database or a lab machine depending only on that data.

```flow
title: First boot of a cloud image
generic image | no users, no keys
-> boots
cloud-init | finds a datasource
-> reads user-data
modules run once | users, keys, packages, files
->
unique server | logs in /var/log/cloud-init.log
```

A cloud provider (or a local KVM host) doesn't maintain a separate, hand-built disk image for every possible server someone might want — it maintains a small number of generic, minimal **base images** per distro/version (an "Ubuntu 24.04 cloud image," a "RHEL 9 cloud image"), and the same single image file is used to launch thousands of VMs that all need to end up *differently* configured: different hostnames, different SSH keys, different networking, often entirely different installed packages or first-boot scripts.

**cloud-init** is the standard tool that solves this — a program that runs automatically on a VM's very first boot, reads configuration data handed to it by the platform it's running on, and applies that configuration (hostname, users, SSH keys, package installs, arbitrary commands) before the system is considered "ready." It's already installed inside essentially every official cloud image you'd download or launch today — a sysadmin doesn't usually install cloud-init itself; it's already there, waiting for first boot.

---

## 2. Where the Configuration Data Actually Comes From

cloud-init doesn't invent its configuration — it fetches it from a **datasource**, which varies depending on where the VM is actually running:

| Environment | Datasource |
| :--- | :--- |
| AWS EC2 | The EC2 instance metadata service (a special HTTP endpoint only reachable from inside the instance itself) |
| Azure, GCP, OpenStack | Each cloud's own equivalent metadata service |
| Local KVM/libvirt | A small virtual CD-ROM/ISO image (**NoCloud** datasource) attached to the VM, containing the config files directly |

This datasource abstraction is precisely why the *same* cloud-init tool and the *same* configuration file format work identically whether the VM is running on a massive public cloud or a single KVM host on a laptop — cloud-init itself doesn't care which cloud it's on; it just asks "what's my datasource, and what does it say to do?"

---

## 3. User-Data — The Actual Configuration File

The most commonly hand-written cloud-init input is **user-data**, written in YAML, beginning with a mandatory special first line:

```yaml
#cloud-config
hostname: web01
fqdn: web01.example.internal

users:
  - name: alice
    groups: sudo
    shell: /bin/bash
    sudo: ALL=(ALL) NOPASSWD:ALL
    ssh_authorized_keys:
      - ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... alice@workstation

package_update: true
packages:
  - nginx
  - git

runcmd:
  - systemctl enable --now nginx
  - echo "Provisioned by cloud-init" > /var/www/html/index.html
```
- `#cloud-config` **must** be the literal first line — cloud-init uses it to recognize this file's format (it also supports plain shell scripts as user-data, recognized instead by a `#!` shebang as the first line, for simpler cases).
- `users`: creates accounts, sets group membership, and — critically — injects SSH public keys directly, which is how a brand-new cloud VM is reachable via SSH on first boot with **no password ever set or transmitted at all**, directly reinforcing [[fail2ban & Brute-Force Defence]]'s point about key-based auth eliminating password-guessing as a threat category entirely from the very first second the server exists.
- `packages` / `package_update`: installs software automatically — this is why a freshly-launched cloud instance can already have a web server running and configured within moments of boot, with zero manual `dnf install`/`apt install` ever typed by a human.
- `runcmd`: arbitrary shell commands run once, late in the boot process — the escape hatch for anything the higher-level directives don't cover directly.

---

## 4. Testing Locally with KVM/libvirt and the NoCloud Datasource

```bash
# Generate the small ISO cloud-init reads from (the "NoCloud" datasource, Section 2)
cloud-localds seed.iso user-data.yaml meta-data.yaml

# Launch a VM with the cloud image as the main disk, and the seed ISO attached as a CD-ROM
virt-install --name web01 \
  --memory 2048 --vcpus 2 \
  --disk path=ubuntu-24.04-cloudimg.img,format=qcow2 \
  --disk path=seed.iso,device=cdrom \
  --import --os-variant ubuntu24.04
```
On first boot, cloud-init detects the attached CD-ROM, reads `user-data`/`meta-data` from it, applies the configuration described in Section 3, and the VM comes up already configured — reachable by SSH key immediately, with the specified hostname and packages already in place, with no manual post-boot setup step at all. This is the standard, practical way to test a cloud-init configuration locally before trusting it on a real cloud provider.

---

> [!lab] Lab `cloudinit-userdata`: Write cloud-init user-data and meta-data
> Write `/root/cloud/user-data` for a new server: user `ops` with bash, passwordless sudo and the key in `/root/cloud/id_ed25519.pub`, the package `nginx`, a `/etc/motd` file and a first-boot command. Add `/root/cloud/meta-data` with an instance-id and the hostname `web-01`. It must pass `cloud-init schema`.
>
> ```bash
> lab setup cloudinit-userdata
> lab shell
> lab check cloudinit-userdata
> ```
>
> - [ ] Lab `cloudinit-userdata` passed

**Practice:**

- [ ] Download an official Ubuntu or RHEL cloud image and launch it locally via `virt-install`/KVM with a NoCloud seed ISO
- [ ] Write a `user-data` file that creates a user with an injected SSH key and installs one package, and confirm both took effect on first boot with no manual steps

## 5. Why This Matters for Infrastructure as Code

cloud-init is the piece that makes a VM's *initial* state fully reproducible and version-controllable — the `user-data` YAML file can be committed to a git repository exactly like any other code, reviewed, and reused to launch an identical, correctly-configured server every single time, rather than relying on a human remembering (or forgetting) a manual post-install checklist. This is precisely the same underlying philosophy as [[19 - Automation & Config Management]]'s Ansible/Puppet material — the difference is *when* each one acts: cloud-init handles the very first boot, one-time setup (before the VM is even fully reachable over the network in some cases), while Ansible/Puppet typically handle ongoing, repeated configuration management of an already-running fleet. In practice, the two are frequently combined: cloud-init does just enough first-boot work to get SSH access and a configuration-management agent installed and registered, then hands off all further, ongoing configuration to Ansible/Puppet/Chef from that point onward.

---

## 6. Golden Images vs. cloud-init — Two Competing Philosophies

| Approach | Idea | Tradeoff |
| :--- | :--- | :--- |
| **Generic base image + cloud-init** | Start from a minimal, official distro image every time; configure everything at boot | Boot takes slightly longer (packages install live); but the base image itself stays simple and is maintained by the distro/cloud vendor |
| **Golden image** (pre-baked, e.g. via **Packer**) | Build a fully pre-configured image *in advance* (all packages already installed, all config already applied), then simply launch copies of it | Boot is nearly instant (nothing left to configure); but the image itself must be rebuilt and redistributed every time anything in it needs to change |

Real organizations commonly use *both* together: a golden image built with Packer to bake in the heavy, slow-changing stuff (base packages, security hardening baselines — see [[CIS Baselines & OpenSCAP]]), with cloud-init still layered on top at boot time to handle the genuinely instance-specific details (hostname, SSH keys, which specific config varies per-deployment) that can't reasonably be baked into one shared image ahead of time.

**Practice:**

- [ ] Compare boot time and first-login readiness between a plain cloud-init-configured instance and a Packer-built golden image doing the same setup

---

## 7. What You Will Actually Encounter at Work

- **"The new VM came up but I can't SSH in."** A very common real cloud-init debugging scenario — checking `/var/log/cloud-init.log` and `/var/log/cloud-init-output.log` on the instance itself (via console access, since SSH is exactly what's failing) is the standard first step, almost always revealing a YAML syntax error or a missing `#cloud-config` first line that silently caused the entire user-data file to be ignored.
- **Re-running cloud-init accidentally wipes custom changes.** cloud-init is explicitly designed to run only *once* per instance under normal circumstances (it tracks this via a marker in `/var/lib/cloud/`) — manually forcing a re-run (`cloud-init clean` followed by a reboot) on an already-configured, already-customized production instance is a genuine, disruptive mistake if done without understanding this is effectively "reset to first-boot state," not a routine maintenance action.
- **Needing to update SSH keys or add a user to many already-running VMs at once.** This is explicitly *not* cloud-init's job once an instance has already completed its first boot — this is precisely where [[19 - Automation & Config Management]]'s ongoing tools (Ansible, especially) take over, since cloud-init's role is deliberately scoped to first-boot provisioning only.
- **A custom internal image not behaving like the official cloud vendor images.** If cloud-init isn't pre-installed and enabled in a custom-built base image, none of this automation happens at all on first boot — a real, common gotcha when building golden images (Section 6) from scratch rather than starting from an official distro cloud image that already has it configured correctly.
- **Debugging which datasource is actually being used.** `cloud-init query -a` (or inspecting `/run/cloud-init/`) reveals exactly which datasource cloud-init detected and what data it actually received — useful when a VM behaves as if it received no configuration at all, which is frequently a datasource-detection failure rather than a user-data syntax problem.

**Practice:**

- [ ] Intentionally break the YAML (or omit the `#cloud-config` header) and practice diagnosing the failure via `/var/log/cloud-init.log`

---

## 8. Advanced / Troubleshooting

- **`meta-data` vs `user-data` vs `vendor-data`**: `meta-data` typically carries platform-level identifying information (instance ID, hostname) separate from the administrator-authored `user-data`; `vendor-data` is an optional third input some cloud providers inject themselves, layered in before the user's own `user-data` is applied — worth knowing all three exist even though `user-data` is the one hand-authored in almost all real day-to-day work.
- **Multi-part/MIME user-data**: more than one config format (a `#cloud-config` block and a separate shell script, for instance) can be combined into a single multi-part MIME user-data payload, letting cloud-init apply both the declarative config directives and a custom script in one pass.
- **`cloud-init analyze`**: a built-in diagnostic subcommand that breaks down exactly how long each stage of the cloud-init boot process took — directly useful when a golden-image-vs-cloud-init boot-time tradeoff (Section 6) needs to be measured concretely rather than estimated.
- **cloud-init modules and stages**: internally, cloud-init runs in distinct stages (`init`, `config`, `final`), each handling a different category of directive in a specific, deterministic order — worth knowing this structure exists if a more advanced custom module or very precise ordering requirement ever needs troubleshooting beyond the common directives shown in Section 3.
- **Disabling cloud-init's network configuration specifically**: cloud-init can, by default, overwrite netplan/network configuration on every boot in some images — a real, sometimes-surprising gotcha when a sysadmin manually edits network config on a cloud instance and finds their change reverted on the next reboot; disabling cloud-init's network-config stage specifically (while leaving the rest of cloud-init enabled) is the documented fix.

**Practice:**

- [ ] Read `cloud-init analyze` output on a real VM and identify which stage took the longest

---

## Self-Check Questions

> [!question]- 1. What problem does cloud-init solve?
> Cloud images are generic: no hostname, users or keys. cloud-init runs at first boot, reads configuration for this particular machine, and turns the generic image into a unique, reachable server.

> [!question]- 2. What is a datasource? Give two examples.
> Where cloud-init gets its configuration. On AWS, the instance metadata service; on Azure, GCP and OpenStack, their equivalents; on a local KVM VM, the NoCloud datasource, a small ISO with the files on it.

> [!question]- 3. What must the first line of a cloud-config user-data file be, and what happens if it isn't?
> Exactly `#cloud-config`. Without it, cloud-init doesn't treat the file as cloud-config (a file starting with `#!` is run as a shell script instead), so none of the settings apply.

> [!question]- 4. Which user-data keys create a sudo user that can SSH in with a key on first boot?
> `users:` with `name`, `groups` or `sudo`, `shell` and `ssh_authorized_keys`. No password is needed.

> [!question]- 5. What do `packages`, `package_update` and `runcmd` do?
> Install the listed packages, refresh the package index (and `package_upgrade` upgrades), and run shell commands once, late in the first boot.

> [!question]- 6. How do you test user-data on a local KVM host?
> Build a NoCloud seed with `cloud-localds seed.iso user-data meta-data`, attach it as a CD-ROM next to the cloud image, and boot with `virt-install --import`.

> [!question]- 7. Your user-data didn't apply. Where do you look?
> `cloud-init status --long`, then `/var/log/cloud-init.log` and `/var/log/cloud-init-output.log` (the output of your commands). `cloud-init schema --config-file user-data` catches YAML and key mistakes before you boot.

> [!question]- 8. Why does editing user-data and rebooting change nothing on an existing VM?
> Most modules run once per instance, at first boot. To rerun on the same machine, `cloud-init clean --logs` and reboot (on a test machine), or build a new instance.

> [!question]- 9. Compare a generic image plus cloud-init with a golden image.
> Generic plus cloud-init: one official base, configured at boot; slower boot, always-fresh base, all configuration in a versioned file. Golden image (built with Packer): pre-baked, fast and identical boots, but images must be rebuilt for every change and patch. Many teams bake the slow parts and let cloud-init do the per-machine parts.

> [!question]- 10. Why must you never put secrets in user-data?
> Anything that can read the instance metadata, or the cloud API, can read user-data later. Fetch secrets at boot from a secrets manager using the machine's own identity.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Status of first boot | `cloud-init status --long` · `cloud-init status --wait` |
| Logs | `/var/log/cloud-init.log` · `/var/log/cloud-init-output.log` |
| Validate user-data | `cloud-init schema --config-file user-data` |
| What it received | `cloud-init query userdata` · `cloud-init query ds` |
| Build a NoCloud seed | `cloud-localds seed.iso user-data meta-data` |
| Boot a cloud image locally | `virt-install --import --disk path=IMG,format=qcow2 --disk path=seed.iso,device=cdrom ...` |
| Run it again (test VM) | `cloud-init clean --logs && reboot` |
| Minimal user-data | `#cloud-config` · `hostname:` · `users:` · `packages:` · `runcmd:` |

---

## Connections
- **Parent Node:** [[22 - Cloud & Virtualization]]
- **Related Notes:** [[19 - Automation & Config Management]], [[CIS Baselines & OpenSCAP]], [[fail2ban & Brute-Force Defence]], [[Sudoers & PAM]], [[Kubernetes Basics]]
