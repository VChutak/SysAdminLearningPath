#!/usr/bin/env python3
"""pfsense-rules.py CONFIG.XML: the firewall rules of a pfSense or OPNsense
config.xml as a table, in the order they are evaluated on each interface."""
import sys
import xml.etree.ElementTree as ET


def endpoint(e, names):
    if e is None:
        return "?"
    if e.find("any") is not None:
        out = "any"
    elif e.find("network") is not None:
        n = e.findtext("network")       # "lan" is LAN net, "wanip" is the WAN address
        out = names[n[:-2]] + " addr" if n.endswith("ip") and n[:-2] in names else names.get(n, n) + " net"
    else:
        out = e.findtext("address", "?")
    if e.find("not") is not None:
        out = "NOT " + out
    port = e.findtext("port")
    return f"{out}:{port}" if port else out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    root = ET.parse(sys.argv[1]).getroot()
    names = {i.tag: (i.findtext("descr") or i.tag) for i in root.find("interfaces")}
    print(f"{'#':<3} {'IFACE':<8} {'ACTION':<6} {'PROTO':<8} {'SOURCE':<14} {'DESTINATION':<20} {'LOG':<4} DESCRIPTION")
    for n, r in enumerate(root.find("filter").findall("rule"), 1):
        iface = names.get(r.findtext("interface"), r.findtext("interface"))
        print(f"{n:<3} {iface:<8} {r.findtext('type'):<6} {r.findtext('protocol', 'any'):<8} "
              f"{endpoint(r.find('source'), names):<14} {endpoint(r.find('destination'), names):<20} "
              f"{'yes' if r.find('log') is not None else '-':<4} {r.findtext('descr', '')}"
              + ("  [DISABLED]" if r.find("disabled") is not None else ""))
    print("(no match on an interface: blocked by the default deny)")


if __name__ == "__main__":
    main()
