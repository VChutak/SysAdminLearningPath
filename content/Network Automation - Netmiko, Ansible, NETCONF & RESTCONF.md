---
title: "Network Automation - Netmiko, Ansible, NETCONF & RESTCONF"
parent: "[[N05 - Reading Network Device Configs]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "Netmiko"
  - "Ansible network modules"
  - "network_cli"
  - "ios_config"
  - "NETCONF"
  - "RESTCONF"
  - "YANG"
  - "network automation"
tags: [networking, automation, netmiko, ansible, netconf, restconf, yang, python]
category: Networking Roadmap
verified: 2026-12-23
---

# Network Automation - Netmiko, Ansible, NETCONF & RESTCONF

**Parent:** [[N05 - Reading Network Device Configs]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Changing one VLAN on one switch by hand takes two minutes. Changing it on eighty switches takes a day, and somewhere around switch fifty you make a typo. Network automation is the same idea as [[19 - Automation & Config Management]] for servers, with one difference: most network devices have no Python and no agent, only a CLI over SSH and, on newer ones, an API. This note goes up the ladder: Python scripts over SSH with Netmiko, Ansible playbooks with check mode, and the model-driven APIs NETCONF and RESTCONF. In the lab, all of it runs against the two live routers from [[Config Backups, Diffs & Drift]].

> [!abstract] What you will be able to do after this note
> - Explain why network automation works over SSH and APIs instead of agents
> - Run show commands on many devices and push a change with Netmiko, with a diff before saving
> - Write an Ansible playbook for network devices, preview it with `--check`, and explain idempotency
> - Explain what YANG, NETCONF and RESTCONF are, and read a request and its answer
> - Automate safely: dry runs, one device first, credentials, rollback

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 6.1 automation and network management, 6.2 and 6.3 controller-based networking, 6.5 REST APIs, 6.6 Ansible and Terraform, 6.7 JSON |
> | **CompTIA Network+ (N10-009)** | 1.8 infrastructure as code, playbooks and templates, source control |
> | **CompTIA Security+ (SY0-701)** | 4.7 automation and scripting: use cases and risks |
> | **Cisco CCNA Automation (formerly DevNet Associate)** | the next step, if this becomes your speciality |

---

## 1. The Automation Ladder

> [!model] Mental model: from typing for a person to talking to a program
> A CLI is made for a person: prompts, pages, colours, text tables. Screen-scraping tools pretend to be that person. An API is made for programs: structured requests and answers. Each step up the ladder means less guessing about what the device meant.

| Step | How it talks to the device | Good for | Weak at |
| :--- | :--- | :--- | :--- |
| Copy and paste | you, in a terminal | one device, one time | anything repeated |
| **Netmiko** (Python) | SSH, the same CLI commands you type | quick scripts, any device with a CLI | parsing text output, knowing what changed |
| **Ansible** network modules | SSH (`network_cli`), or NETCONF and REST | many devices, repeatable changes, check mode | very large networks, real-time work |
| **NETCONF, RESTCONF, gNMI** | structured APIs with YANG data models | exact changes, validation, transactions, streaming telemetry | older devices that lack them |
| **Controllers** | Catalyst Center, Meraki, Mist, ACI: the controller owns the config | campus and data centre networks of one vendor | mixing vendors |

You will see all of them in one company. The right step is the lowest one that does the job safely: a one-off report on fifty switches is a Netmiko script; a VLAN that must exist on every switch forever is an Ansible playbook in git.

Why no agents: a switch's operating system is closed, and vendors do not let you install Python or a configuration agent on it (some newer ones can, but few companies use that). Every tool here therefore runs on an **automation server** (a Linux VM, your laptop, a CI runner) and logs in to the devices. In the lab, the container is the automation server and r1 and r2 are reached over SSH on the management network.

**Practice:**
- [ ] For three tasks from your work or the lab (a report, a one-off change, a permanent standard), choose the step of the ladder and say why

---

## 2. Netmiko: Python Over SSH

> [!model] Mental model: a very fast, very literal colleague at the keyboard
> Netmiko logs in, waits for the prompt, types your commands, waits for the prompt again, and hands you the text it saw. It knows the quirks of each platform (paging, config mode, how to save), but it does not understand the output.

Netmiko (built on Paramiko) handles what makes scripting a CLI painful: detecting the prompt, turning off paging (`terminal length 0`), entering and leaving config mode, and saving. Its `device_type` tells it which platform's habits to expect (`cisco_ios`, `juniper_junos`, `mikrotik_routeros`, `arista_eos`, over 100 others).

The lab's `automation/show.py` runs one command on every router:

```python
from netmiko import ConnectHandler

def connect(host):
    return ConnectHandler(device_type="cisco_ios", host=host, username="netops",
                          use_keys=True, key_file="/var/lab/keys/netops", allow_agent=False)

with connect("10.40.99.11") as c:
    print(c.find_prompt())                          # r1#
    print(c.send_command("show ip ospf neighbor"))  # the text, as you would see it
```

`automation/change.py` applies a change file and shows what it did:

1. Read the running config
2. `send_config_set(lines)`: enter config mode, send the lines, leave config mode
3. Read the running config again and print the diff
4. Save only if something changed (`save_config()`)

Step 3 is what makes a script safe to run twice: the second run finds nothing to change and says so. Without it, a script pushes the same lines again and again, and you cannot tell what it did.

Turning text output into data is the hard part of CLI scripting. Netmiko can call parsers for you: `send_command(cmd, use_textfsm=True)` uses the community's ntc-templates to return a list of dictionaries for hundreds of common show commands. Where there is no template, you are writing regular expressions, which is the signal to move up the ladder.

**Practice:**
- [ ] Run `./show.py show ip route ospf` from `automation/`, and explain the routes each router learned
- [ ] Write a change file that sets the cost to 15 on r2's link, apply it with `./change.py`, then run it again
- [ ] Put the cost back with Ansible or `../reset.sh`, then check with `../drift.sh`

---

## 3. Ansible for Network Devices

> [!model] Mental model: a checklist the devices must match
> A playbook does not say "type these lines". It says "this line must be there". Ansible looks at the device, sends only what is missing, and reports `ok` (already right) or `changed`. Run it a hundred times and only the first run changes anything.

For servers, Ansible copies Python code to the host and runs it there ([[Ansible Basics]]). Network devices cannot run it, so network modules run on the automation server and talk to the device:

```ini
[routers:vars]
ansible_connection=ansible.netcommon.network_cli   # SSH to the CLI
ansible_network_os=cisco.ios.ios                   # which platform's modules and prompts
ansible_user=netops
ansible_ssh_private_key_file=/var/lab/keys/netops
```

Other connections: `ansible.netcommon.netconf` for NETCONF, `ansible.netcommon.httpapi` for REST APIs (Arista eAPI, Palo Alto, FortiGate), and `local` for modules that call a controller's API.

The lab's `automation/ospf.yml` enforces two settings on both routers:

```yaml
- name: Cost on the link between the routers
  cisco.ios.ios_config:
    parents: "interface {{ ospf_links[inventory_hostname].interface }}"
    lines: "ip ospf cost {{ ospf_links[inventory_hostname].cost }}"
  register: cost
  notify: save
```

`ios_config` reads the running config, looks for the lines under `parents`, and sends only what is missing. A handler saves the config once at the end, only on devices that changed.

How to run it safely:

```text
ansible-playbook ospf.yml --check        # what would change; changes nothing
ansible-playbook ospf.yml --limit r1     # one device first
ansible-playbook ospf.yml                # all of them
ansible-playbook ospf.yml                # again: every task should say ok
```

The second run is the test of a good playbook: `changed=0` everywhere. A task that always reports `changed` is either written in a different form than the device prints (Ansible warns about this, see the output cards) or is not idempotent, and it hides real changes in the noise.

Two families of network modules:

- **Config modules** (`ios_config`, `junos_config`, `routeros_command`): lines of CLI config, close to what you would type. Flexible, but the module has to compare text.
- **Resource modules** (`ios_interfaces`, `ios_vlans`, `ios_ospfv2`, `junos_l3_interfaces`): structured data with a `state` such as `merged`, `replaced`, `overridden` or `deleted`, and `gathered` to read the current state as data. `overridden` removes everything not in your data, which is how you remove drift, and how you remove a lot more than you meant to if the data is incomplete.

In the lab, FRRouting's CLI is close enough to IOS for the `cisco.ios` modules to work. For FRR in production, people template `frr.conf` and apply it with `frr-reload.py`, which computes the difference itself.

**Practice:**
- [ ] Run `./hand-change.sh 1` and `3` from the lab folder, then `ansible-playbook ospf.yml --check` from `automation/`, and read which lines it would send
- [ ] Apply it, run it again, and compare the PLAY RECAP lines of the two runs
- [ ] Run `ansible-playbook backup.yml` and compare its files with the lab's git backups

---

## 4. YANG, NETCONF and RESTCONF

> [!model] Mental model: a form instead of a conversation
> Screen scraping is a conversation: you type, the device answers in sentences, and you guess what they mean. NETCONF and RESTCONF are forms: every field has a name and a type defined in advance (the YANG model), you fill in the fields, and the device answers in the same form.

**YANG** is a language for describing a device's config and state as a tree of typed fields: an interface has a name (string), an enabled flag (boolean), a list of addresses. Vendors publish YANG models for their platforms (Cisco-IOS-XE-native), and the industry has shared models (IETF interfaces, OpenConfig) that work across vendors.

**NETCONF** (RFC 6241) sends XML requests over SSH, port 830. Its strengths are those of JunOS: a candidate config, validation before commit, commit with rollback, locks so two tools do not change a device at once. With Python's `ncclient`:

```python
from ncclient import manager

with manager.connect(host="10.30.99.1", port=830, username="netops",
                     key_filename="netops", hostkey_verify=True) as m:
    print(m.get_config(source="running", filter=("subtree",
          "<configuration><interfaces/></configuration>")))
```

**RESTCONF** (RFC 8040) offers the same YANG data over HTTPS, with JSON or XML, and HTTP methods for the actions: `GET` to read, `PATCH` to merge, `PUT` to replace, `POST` to create, `DELETE` to remove ([[REST APIs & CLI Tools in Python]]). Reading one interface from an IOS XE device:

```text
curl -s -u netops https://rtr.example.net/restconf/data/ietf-interfaces:interfaces/interface=GigabitEthernet1 \
     -H 'Accept: application/yang-data+json'
```

and a typical answer:

```json
{
  "ietf-interfaces:interface": {
    "name": "GigabitEthernet1",
    "description": "WAN - ISP circuit 8812-4471",
    "type": "iana-if-type:ethernetCsmacd",
    "enabled": true,
    "ietf-ip:ipv4": {
      "address": [ { "ip": "198.51.100.10", "netmask": "255.255.255.248" } ]
    }
  }
}
```

No parsing, no regular expressions: `enabled` is a boolean, and the address is a list. That is the whole argument for model-driven APIs.

Where you will meet them: IOS XE, IOS XR, NX-OS and JunOS all support NETCONF; RESTCONF is common on IOS XE; **gNMI** (gRPC, with streaming telemetry) is used by large networks and monitoring stacks. They must be enabled (`netconf-yang`, `restconf` on IOS XE; `set system services netconf ssh` on JunOS) and protected like SSH: management network only, named accounts, TLS with a valid certificate. The lab's SRX fixture allows NETCONF only on its management unit.

**Practice:**
- [ ] Compare the JSON answer above with the router's `interface` block in `configs/branch-rtr01.ios`: which fields match which lines?
- [ ] Write the RESTCONF method you would use to change only the description, and the one that would replace the whole interface
- [ ] Find which line in `configs/branch-fw01.junos` enables NETCONF, and where it is reachable from

---

## 5. Automating Without Breaking Everything at Once

> [!model] Mental model: a power tool
> A script makes the same mistake on eighty switches as fast as it makes the right change. Every safety habit from manual work still applies, plus a few more because of the speed.

- **Dry run first**: `--check`, a diff, or a script that prints the lines it would send. Read it.
- **One device, then a few, then all**: `--limit r1`; Ansible's `serial: 5` processes five at a time, and `max_fail_percentage` stops the run when a batch fails.
- **Check after the change** with the same commands as before: neighbours up, routes there, a ping across. In a playbook, `ios_command` with `wait_for` fails the run if a condition is not met.
- **Keep a way back**: a backup taken by the playbook itself (`backup: true` on `ios_config`), `commit confirmed` on JunOS (`confirm` in `junos_config`), or a rollback playbook written before the change.
- **Never hard-code credentials** in scripts or playbooks. Use SSH keys, Ansible Vault or a secrets manager, and accounts with only the rights the task needs.
- **The automation server is now the key to the network**: whoever controls it can change every device. Patch it, limit who logs in, keep its logs ([[Management Plane, Logging & Flow Monitoring]]).
- **Everything in git, reviewed**: playbooks, change files, inventory and intended configs, with a pull request for each change.

An AI assistant is useful for writing a first playbook, a TextFSM template or a regular expression. Run what it writes with `--check` on one lab device before anything else: generated network config is often valid syntax with the wrong meaning, and a confident wrong `overridden` can remove a device's whole config.

**Practice:**
- [ ] Add `serial: 1` to `ospf.yml`, run it, and explain the difference in the output
- [ ] Write a task that fails the playbook if r1 has no OSPF neighbour in state Full
- [ ] List what an attacker could do with the lab's `/var/lab/keys/netops` key, and how you would limit it on a real network

---

## 6. What You Will Stumble Upon at Work

- **A folder of scripts on one engineer's laptop** that the whole network depends on: move them into git, with a README, before that person goes on holiday
- **Playbooks that report `changed` on every run**: nobody notices the one real change among them
- **Paging and prompts breaking a script** after a firmware upgrade changed the banner: a reason to move to an API
- **"Ansible broke the switch"**: almost always `overridden` or `replaced` with incomplete data, or a run without `--check` first
- **NETCONF enabled everywhere by default** on new devices, reachable from user VLANs: limit it like SSH

---

## Read the Output

Real output from the `lab/netcfg/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./show.py show ip ospf neighbor` (from `automation/`)
> ```text
> ===== r1 (r1#) show ip ospf neighbor
> Neighbor ID     Pri State           Up Time         Dead Time Address         Interface                        RXmtL RqstL DBsmL
> 10.255.0.2        1 Full/-          17.815s           33.337s 10.40.12.2      eth-r2:10.40.12.1                    0     0     0
> ===== r2 (r2#) show ip ospf neighbor
> Neighbor ID     Pri State           Up Time         Dead Time Address         Interface                        RXmtL RqstL DBsmL
> 10.255.0.1        1 Full/-          18.253s           31.745s 10.40.12.1      eth-r1:10.40.12.2                    0     0     0
> ```
> > [!note]- What it means
> > One script, both routers, the same command. Each router sees the other as a Full neighbour, which is what you want on a link between two routers. "Full/-" means there is no designated router role, because the link is point-to-point. The prompts (`r1#`, `r2#`) show that Netmiko found each device's prompt before sending anything. This is a check you run before and after every change.

> [!output] `./change.py r2 changes/r2-remove-static.txt`, run twice
> ```text
> --- r2 before
> +++ r2 after
>  service integrated-vtysh-config
> -ip route 192.168.10.0/24 10.40.12.1
>  interface eth-lan
> r2: saved
> r2: no change (already configured)
> ```
> > [!note]- What it means
> > The first run removed the leftover static route, showed exactly which line went, and saved the config. The second run found nothing to do and saved nothing. A script that compares before and after can be run again safely, and its output is the evidence for the change ticket.

> [!output] `ansible-playbook ospf.yml --check` after `./hand-change.sh 1` and `3`
> ```text
> [WARNING]: To ensure idempotency and correct diff the input configuration lines should be similar to how they appear if present in the running configuration on device
> changed: [r1]
> ok: [r2]
> ok: [r1] => {
>     "msg": [
>         "interface eth-r2",
>         "ip ospf cost 10",
>         "interface eth-lan",
>         "ip ospf passive"
>     ]
> }
> [WARNING]: Only show commands are supported when using check mode, not executing write memory
> ```
> > [!note]- What it means
> > A dry run: Ansible compared the playbook with the running configs and found r1 different, r2 fine. The message lists the exact lines it would send to r1, which are the two hand-changes being undone. Nothing was sent, and the save handler was skipped. The first warning is a reminder that `ios_config` compares text: lines written differently from how the device prints them look different even when they mean the same thing.

> [!output] `ansible-playbook ospf.yml`, the run after it was applied
> ```text
> TASK [Cost on the link between the routers] ************************************
> ok: [r1]
> ok: [r2]
> TASK [No OSPF hellos towards the LAN] ******************************************
> ok: [r1]
> ok: [r2]
> r1                         : ok=2    changed=0    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0   
> r2                         : ok=2    changed=0    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0   
> ```
> > [!note]- What it means
> > The playbook is idempotent: on the second run every task says `ok` and `changed=0`, because both routers already match. The skipped task is the one that prints the lines sent, which has nothing to show. Run this every night and any `changed` is drift, found and fixed automatically, or reported if you run it in check mode instead.

---

## Self-Check Questions

> [!question]- 1. Why does network automation usually run on a separate server instead of on the devices?
> Most network operating systems do not let you install agents or Python; tools log in over SSH or an API.

> [!question]- 2. What does Netmiko's `device_type` tell it?
> The platform's habits: prompts, paging, config mode and how to save.

> [!question]- 3. Why compare the config before and after a Netmiko change?
> To show exactly what changed, and to make running the script twice safe.

> [!question]- 4. What does `ansible_connection=ansible.netcommon.network_cli` mean?
> Ansible talks to the device's CLI over SSH, running the modules on the automation server.

> [!question]- 5. What does `--check` do?
> Shows what would change without changing anything.

> [!question]- 6. What is idempotency, and how do you test it?
> Running the same playbook again changes nothing; the second run must show `changed=0`.

> [!question]- 7. What is the risk of `state: overridden` in a resource module?
> It removes everything not in your data, so incomplete data removes real config.

> [!question]- 8. What is YANG?
> A language that describes a device's config and state as a tree of named, typed fields.

> [!question]- 9. How do NETCONF and RESTCONF differ?
> NETCONF uses XML over SSH (port 830) with candidate configs and locks; RESTCONF uses HTTP methods over HTTPS with JSON or XML.

> [!question]- 10. Name three habits for safe network automation.
> Dry run first, one device before all, and a tested way back (backup, commit confirmed, rollback).

---

## Quick Cheat Sheet

| Goal | Tool | Lab |
| :--- | :--- | :--- |
| One command on all devices | Netmiko `send_command` | `./show.py COMMAND` |
| A change with a diff | Netmiko `send_config_set`, `save_config` | `./change.py r1 changes/r1-cost.txt` |
| Preview a playbook | `ansible-playbook PLAY --check` | `ansible-playbook ospf.yml --check` |
| One device first | `--limit HOST`, `serial:` | `ansible-playbook ospf.yml --limit r1` |
| Back up with Ansible | `ios_command` plus `copy`, or `backup: true` | `ansible-playbook backup.yml` |
| Read config as data | RESTCONF `GET`, NETCONF `get-config`, resource module `gathered` | |

---

## Connections

- **Parent:** [[N05 - Reading Network Device Configs]]
- **Previous:** [[Config Backups, Diffs & Drift]]
- **Related:** [[Ansible Basics]], [[19 - Automation & Config Management]], [[REST APIs & CLI Tools in Python]], [[Python for Sysadmins]], [[D08 - Config Management at Scale]]
