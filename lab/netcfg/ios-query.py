#!/usr/bin/env python3
"""Answer questions about a Cisco IOS config without logging in to the device.

    ios-query.py FILE interfaces     every interface: state, role, VLAN or address, description
    ios-query.py FILE acls           every ACL: type, entries, and where it is used
    ios-query.py FILE section REGEX  the blocks whose first line matches (like "show run | section")
    ios-query.py FILE check          things worth a question when you inherit the config

Uses ciscoconfparse2, which understands the indentation of IOS configs: a
line indented under "interface ..." belongs to that interface.
"""
import re
import sys

from ciscoconfparse2 import CiscoConfParse


def ln(obj):
    """Line number as an editor shows it (ciscoconfparse2 counts from 0)."""
    return obj.linenum + 1


def child(obj, regex, default="", group=1):
    """The first match of regex among an object's children."""
    for c in obj.children:
        m = re.search(regex, c.text)
        if m:
            return m.group(group) if m.groups() else m.group(0)
    return default


def has(obj, regex):
    return any(re.search(regex, c.text) for c in obj.children)


def role(intf):
    if has(intf, r"switchport mode trunk"):
        return "trunk", "allowed " + child(intf, r"switchport trunk allowed vlan (\S+)", "ALL")
    if has(intf, r"switchport mode access") or has(intf, r"switchport access vlan"):
        return "access", "vlan " + child(intf, r"switchport access vlan (\d+)", "1")
    ip = re.search(r"ip address (\S+) (\S+)", "\n".join(c.text for c in intf.children))
    if ip:
        bits = sum(bin(int(o)).count("1") for o in ip.group(2).split("."))
        vrf = child(intf, r"vrf forwarding (\S+)")
        return "routed", f"{ip.group(1)}/{bits}" + (f" vrf {vrf}" if vrf else "")
    return "-", ""


def interfaces(p):
    print(f"{'INTERFACE':<24} {'STATE':<6} {'ROLE':<7} {'VLAN / ADDRESS':<26} DESCRIPTION")
    for i in p.find_objects(r"^interface "):
        name = i.text.split(None, 1)[1]
        state = "down" if has(i, r"^\s*shutdown") else "up"
        r, what = role(i)
        print(f"{name:<24} {state:<6} {r:<7} {what:<26} {child(i, r'description (.*)', '-')}")


def acls(p):
    uses = {}
    for o in p.find_objects(r"."):
        for regex, how in [(r"ip access-group (\S+) (in|out)", "{parent} {2}"),
                           (r"access-class (\S+) (in|out)", "{parent} {2}"),
                           (r"ip nat inside source list (\S+)", "NAT source list")]:
            m = re.search(regex, o.text)
            if m:
                parent = o.parent.text if o.parent is not o else ""
                uses.setdefault(m.group(1), []).append(
                    how.replace("{parent}", parent).replace("{2}", m.group(2) if m.re.groups > 1 else ""))
    print(f"{'ACL':<14} {'TYPE':<9} {'ENTRIES':<8} USED BY")
    for a in p.find_objects(r"^ip access-list (standard|extended) "):
        _, _, kind, name = a.text.split()
        used = "; ".join(uses.get(name, [])) or "NOT USED"
        print(f"{name:<14} {kind:<9} {len(a.children):<8} {used}")


def section(p, regex):
    for o in p.find_objects(regex):
        print(f"{ln(o):>4}  {o.text}")
        for c in o.all_children:
            print(f"{ln(c):>4}  {c.text}")


def check(p):
    found = []
    for i in p.find_objects(r"^interface "):
        name = i.text.split(None, 1)[1]
        if has(i, r"^\s*shutdown"):
            continue
        r, what = role(i)
        if not has(i, r"description"):
            found.append((ln(i), f"{name}: up, but no description"))
        if r == "access" and what == "vlan 1":
            found.append((ln(i), f"{name}: access port in VLAN 1 (the default VLAN)"))
        if r == "trunk" and what == "allowed ALL":
            found.append((ln(i), f"{name}: trunk carries every VLAN"))
    used = {m for o in p.find_objects(r"access-group|access-class|source list")
            for m in re.findall(r"(?:access-group|access-class|source list) (\S+)", o.text)}
    for a in p.find_objects(r"^ip access-list "):
        if a.text.split()[-1] not in used:
            found.append((ln(a), f"ACL {a.text.split()[-1]} is defined but not used"))
    for o in p.find_objects(r"^(username|enable) .*(password|secret [57] )"):
        found.append((ln(o), f"weak password storage: {o.text.split()[0]} ..."))
    if not p.find_objects(r"^logging host"):
        found.append((0, "no remote syslog (logging host)"))
    if not p.find_objects(r"^ntp server"):
        found.append((0, "no NTP server"))
    for n, text in sorted(found, key=lambda f: (f[0] == 0, f[0])):
        print(f"line {n:>3}: {text}" if n else f"missing : {text}")
    print(f"{len(found)} findings")


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    p = CiscoConfParse(sys.argv[1], syntax="ios")
    cmd = sys.argv[2]
    if cmd == "interfaces":
        interfaces(p)
    elif cmd == "acls":
        acls(p)
    elif cmd == "section" and len(sys.argv) > 3:
        section(p, sys.argv[3])
    elif cmd == "check":
        check(p)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
