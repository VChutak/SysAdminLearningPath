#!/usr/bin/env python3
"""reconcile.py: compare the asset inventory with what the network scan found.

Reports hosts that answer on the network but are not in inventory.csv (unknown assets),
inventory hosts that did not answer (stale records or hosts that are down), and open
ports that the inventory does not expect. Reads out/discovery.xml from discover.sh."""
import csv
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
inv = {r["ip"]: r for r in csv.DictReader(open(here / "inventory.csv"))}
found = {}
for h in ET.parse(here / "out/discovery.xml").getroot().iter("host"):
    ip = h.find("address[@addrtype='ipv4']").get("addr")
    ports = []
    for p in h.iter("port"):
        if p.find("state").get("state") == "open":
            s = p.find("service")
            desc = " ".join(x for x in (s.get("product"), s.get("version")) if x) if s is not None else ""
            ports.append((p.get("portid"), desc))
    found[ip] = ports

problems = 0
print(f"inventory: {len(inv)} hosts   scan: {len(found)} hosts up\n")
for ip in sorted(found, key=lambda a: tuple(map(int, a.split(".")))):
    ports = found[ip]
    shown = ", ".join(f"{p}/tcp {d}".strip() for p, d in ports)
    if ip not in inv:
        problems += 1
        print(f"UNKNOWN   {ip:<12} not in inventory; open: {shown}")
        continue
    r = inv[ip]
    extra = [p for p, _ in ports if p not in r["expected_ports"].split()]
    tag = "UNEXPECTED" if extra else "ok"
    problems += bool(extra)
    print(f"{tag:<9} {ip:<12} {r['host']:<8} {r['owner']:<14} {shown}")
for ip, r in inv.items():
    if ip not in found:
        problems += 1
        print(f"MISSING   {ip:<12} {r['host']:<8} in inventory but did not answer")
print(f"\n{problems} problem(s)")
sys.exit(1 if problems else 0)
