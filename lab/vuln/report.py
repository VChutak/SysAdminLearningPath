#!/usr/bin/env python3
"""report.py: the monthly numbers for management, from the same files prioritise.py uses.

Coverage (how much of the estate is scanned at all), hosts on an end-of-life OS, open
work per tier against its deadline, and exceptions that expire within 60 days."""
import csv, datetime, json, subprocess, sys, xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
inv = {r["host"]: r for r in csv.DictReader(open(here / "inventory.csv"))}
up = [h.find("address[@addrtype='ipv4']").get("addr")
      for h in ET.parse(here / "out/discovery.xml").getroot().iter("host")]
scanned = {h for h in inv if (here / f"out/{h}.json").exists()}
known = {r["ip"] for r in inv.values()}
print("Coverage")
print(f"  hosts on the network        {len(up)}")
print(f"  in the inventory            {len(known & set(up))} of {len(up)}  ({100 * len(known & set(up)) // len(up)}%)")
print(f"  scanned with an agent       {len(scanned)} of {len(up)}  ({100 * len(scanned) // len(up)}%)")
eol = []
for h in sorted(scanned):
    os_ = json.load(open(here / f"out/{h}.json"))["Metadata"].get("OS", {})
    if os_.get("EOSL"):
        eol.append(f"{h} ({os_['Family']} {os_['Name']})")
print(f"  end-of-life OS              {len(eol)}: {', '.join(eol) or 'none'}")

out = subprocess.run([sys.executable, str(here / "prioritise.py"), "--top", "0"],
                     capture_output=True, text=True, check=True).stdout
tiers = next(l for l in out.splitlines() if l.startswith("groups per tier"))
print("\nOpen fixes (host/package groups)")
for part, days in zip(tiers.split(":")[1].split(), (7, 30, 90, None)):
    t, n = part.split("=")
    print(f"  {t}  {n:>4}   " + (f"deadline {days} days" if days else "next patch cycle"))

today = datetime.date.today()
print("\nExceptions expiring within 60 days")
soon = [r for r in csv.DictReader(open(here / "exceptions.csv"))
        if (datetime.date.fromisoformat(r["expires"]) - today).days <= 60]
for r in soon:
    print(f"  {r['host']} {r['cve']} {r['status']} expires {r['expires']} ({r['approved_by']})")
print("  none" if not soon else "")
