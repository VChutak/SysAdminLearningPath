#!/usr/bin/env python3
"""audit-config.py FILE...: check Cisco IOS-style switch or router configs for
common management-plane and access-layer weaknesses. Read-only; prints findings
as [HIGH], [MEDIUM] or [LOW] with the line number, why it matters and the fix."""
import re
import sys

def audit(path):
    lines = open(path).read().splitlines()
    text = "\n".join(lines)
    found = []

    def add(level, line_no, what, why, fix):
        found.append((level, line_no, what, why, fix))

    def line_of(pattern):
        for i, line in enumerate(lines, 1):
            if re.search(pattern, line):
                return i
        return 0

    for i, line in enumerate(lines, 1):
        s = line.strip()
        if re.match(r"enable password ", s):
            add("HIGH", i, "enable password instead of enable secret",
                "stored in clear text or a reversible form", "enable algorithm-type scrypt secret ...")
        if re.match(r"username \S+ .*password 7 ", s):
            add("HIGH", i, "local user with a type 7 password",
                "type 7 is an encoding, reversible by anyone in seconds", "username NAME algorithm-type scrypt secret ...")
        if re.match(r"snmp-server community (public|private)\b", s):
            add("HIGH", i, "SNMP community '%s'" % s.split()[2],
                "a default community, sent in clear text, readable by any scanner", "SNMPv3 with auth and priv, limited by an ACL")
        if re.match(r"snmp-server community \S+ RW", s):
            add("HIGH", i, "SNMP write access (RW)", "a sniffed community can rewrite the configuration", "remove RW communities")
        if re.match(r"transport input .*telnet", s) or s == "transport input all":
            add("HIGH", i, "telnet allowed on the vty lines", "logins and passwords cross the network in clear text", "transport input ssh")
        if s == "ip http server":
            add("MEDIUM", i, "plain HTTP management server", "web logins in clear text, and a frequent source of device CVEs", "no ip http server (and no ip http secure-server unless needed)")
        if re.match(r"ip ssh version 1", s):
            add("HIGH", i, "SSH version 1", "broken protocol", "ip ssh version 2")

    # vty lines: an access-class should limit who can even try to log in
    for m in re.finditer(r"^line vty .*?(?=^line |^end|\Z)", text, re.M | re.S):
        start = text[:m.start()].count("\n") + 1
        block = m.group(0)
        if "access-class" not in block:
            add("MEDIUM", start, "vty lines without an access-class",
                "any address that reaches the switch can try to log in", "access-class MGMT-ONLY in")
        if re.search(r"^\s*password ", block, re.M) and "aaa new-model" not in text:
            add("MEDIUM", start, "shared line password, no AAA",
                "one password for everyone, no record of who logged in", "aaa new-model with TACACS+ or RADIUS, local fallback account")

    checks = [
        (r"^aaa new-model", "MEDIUM", "no AAA", "no central accounts or command accounting", "aaa new-model with TACACS+ or RADIUS"),
        (r"^logging host ", "MEDIUM", "no remote syslog", "logs stay on the device and are lost on reboot", "logging host 10.20.99.10"),
        (r"^ntp server ", "LOW", "no NTP", "log timestamps cannot be correlated with other systems", "ntp server 10.20.99.10"),
        (r"^ip dhcp snooping$", "MEDIUM", "no DHCP snooping", "any device can answer DHCP for the access VLANs", "ip dhcp snooping, ip dhcp snooping vlan 10, trust the uplink"),
        (r"^ip arp inspection vlan ", "LOW", "no dynamic ARP inspection", "duplicate or false ARP replies are not checked", "ip arp inspection vlan 10, trust the uplink"),
        (r"^banner (login|motd) ", "LOW", "no login banner", "no legal notice before login", "banner login ^C Authorised access only ^C"),
    ]
    for pattern, level, what, why, fix in checks:
        if not re.search(pattern, text, re.M):
            add(level, 0, what, why, fix)

    # access ports that are not shut down and have no protection
    for m in re.finditer(r"^interface (\S+)\n(.*?)(?=^interface |^!|\Z)", text, re.M | re.S):
        name, body = m.group(1), m.group(2)
        if "switchport mode access" in body and "shutdown" not in body:
            if "port-security" not in body and "authentication port-control" not in body:
                add("LOW", text[:m.start()].count("\n") + 1, "access port %s with no port security or 802.1X" % name,
                    "anything plugged into it joins the VLAN", "802.1X/MAB, or port security; shut unused ports")
        if "switchport mode trunk" in body and "allowed vlan" not in body:
            add("LOW", text[:m.start()].count("\n") + 1, "trunk %s carries all VLANs" % name,
                "VLANs reach places they are not needed", "switchport trunk allowed vlan 10,99")

    order = {"HIGH": 0, "MEDIUM": 1, "LOW": 2}
    print("== %s: %d findings" % (path.split("/")[-1], len(found)))
    for level, n, what, why, fix in sorted(found, key=lambda f: (order[f[0]], f[1] or 99999)):
        where = "line %d" % n if n else "missing"
        print("[%s] %s: %s" % (level, where, what))
        print("       why: %s" % why)
        print("       fix: %s" % fix)

for p in sys.argv[1:]:
    audit(p)
