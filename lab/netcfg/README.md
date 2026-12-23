# Config lab

Two ways to work with network device configs, in one Docker container:

- **Reading configs you did not write.** `configs/` holds made-up configs of a
  branch office network on five platforms: a Cisco IOS XE router and switch,
  a Juniper SRX, a MikroTik router and a pfSense firewall. The Python tools
  turn them into tables you can check.
- **Managing live routers.** Two FRRouting routers (`r1`, `r2`) run OSPF
  between two LANs. You reach them over SSH from the container, which plays
  the automation server. With them you can back up configs into git, detect
  drift against `intended/`, and change them with Netmiko and Ansible.

Used by the notes of N05 - Reading Network Device Configs.

```text
  h1 192.168.10.10 -- r1 ===== 10.40.12.0/30, OSPF area 0 ===== r2 -- h2 192.168.20.10
                       |                                          |
                  10.40.99.11 ------ management 10.40.99.0/24 ---- 10.40.99.12
                                            |
                                automation server 10.40.99.1 (the container)
```

## Use

```bash
./up.sh              # build and start
./n.sh               # a shell on the automation server, in /lab
./down.sh            # remove it all
```

In the shell:

| Command | What it does |
| :--- | :--- |
| `python3 ios-query.py configs/branch-rtr01.ios interfaces` | interfaces as a table (also `acls`, `check`, `section REGEX`) |
| `python3 junos2set.py configs/branch-fw01.junos` | a JunOS config as set commands |
| `python3 pfsense-rules.py configs/branch-fw03.xml` | pfSense rules in evaluation order |
| `python3 rsc-firewall.py configs/branch-gw02.rsc` | MikroTik firewall rules per chain |
| `ssh -F /var/lab/ssh_config r1` | r1's CLI (`ssh ... r1 'show ip route'` for one command) |
| `./reach.sh` | can the LANs reach each other, and which way |
| `./drift.sh` | running configs compared with `intended/` |
| `./backup.sh`, `./backup.sh log`, `./backup.sh diff` | config backups in git (`/var/lab/backups`) |
| `./unsaved.sh r1` | running config compared with the saved one |
| `./hand-change.sh 1/2/3` | someone changes a router by hand |
| `./restart.sh r1` | restart a router from its saved config |
| `./reset.sh` | rebuild both routers from `intended/` |
| `cd automation; ./show.py show ip ospf neighbor` | a show command on every router (Netmiko) |
| `./change.py r1 changes/r1-cost.txt` | apply a change file, show the diff, save |
| `ansible-playbook ospf.yml --check` then without `--check` | enforce OSPF settings with Ansible |
| `ansible-playbook backup.yml` | back up running configs with Ansible |

FRRouting's CLI is close to Cisco IOS, so Netmiko and Ansible use their Cisco
IOS drivers (`cisco_ios`, `cisco.ios`). The commands and playbooks are the ones
you would write for real IOS devices. For FRR itself in production, people
usually template `frr.conf` and apply it with `frr-reload.py`.

## Security

The fixtures' password hashes and keys are fake. The SSH keys in `/var/lab/keys`
are created fresh on every start and never leave the container. The container
needs `NET_ADMIN`, `NET_RAW` and `SYS_ADMIN` (namespaces) and has no network
connection to anything outside.
