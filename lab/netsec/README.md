# Network device security lab (N03)

One container holds a small company network. Each device is a network namespace
inside it, so nothing touches your computer's network and no device runs real
attack tools: every "problem" in the lab is a mistake people really make.

```
  users LAN 10.20.10.0/24 on the switch (br0)         servers 10.20.20.0/24
  h1, h2 (DHCP), prn (printer), homertr (home router)   srv: web 80, ssh 22, db 5432
           |                                              |
         [br0] --- p-r1 --- r1: router, DHCP server, ACLs, SNMP, flow export
                                |
                           mgmt 10.20.99.0/24: RADIUS, syslog collector, SNMP manager, NetFlow collector
```

```bash
./up.sh                          # build (about a minute the first time)
./n.sh r1 nft list ruleset       # run any command on a device: sw, r1, h1, h2, prn, homertr, srv, mgmt
docker rm -f netsec              # stop and remove everything
```

| Script | What it does | Note |
| :--- | :--- | :--- |
| `acl.sh v1\|v2\|off\|show` | load r1's access lists, or show them with counters | Router ACLs |
| `reach.sh` | who can reach what, as a matrix | Router ACLs |
| `dhcp.sh HOST` | drop a host's address and ask for a new one | Layer 2 |
| `l2.sh snooping\|dai\|portsec on\|off`, `l2.sh show` | switch protections on br0 | Layer 2 |
| `dup-ip.sh` | the printer is given the gateway's address by mistake | Layer 2 |
| `swap-device.sh [back]` | someone plugs their own laptop into h1's socket | Layer 2 |
| `radius.sh user\|eap\|mab\|log` | RADIUS requests as a switch sends them | 802.1X |
| `audit-config.py configs/*.cfg` | audit Cisco-style switch configs | Management plane |
| `snmp.sh v2c\|v3\|sniff\|harden` | SNMP from the management station | Management plane |
| `flows.sh [talkers\|FILTER]` | NetFlow records at the collector | Management plane |
| `backup.sh [log\|diff]` | config backups of r1 in git | Management plane |

The home router's DHCP server is off until you start it:
`./n.sh homertr dnsmasq --conf-file=/lab/conf/dnsmasq-homertr.conf`

Logs at the collector: `./n.sh sw cat /var/log/netdev/10.20.99.1.log`; RADIUS decisions: `./radius.sh log`.

The container needs `NET_ADMIN`, `NET_RAW` and `SYS_ADMIN` to build namespaces,
and `systempaths=unconfined` so r1 can switch on IP forwarding. The passwords and
secrets in `conf/` and `configs/` exist only for this lab.
