#!/usr/bin/env python3
"""prioritise.py: turn scan findings into a short list of fixes, in order.

Inputs: out/HOST.json (scan.sh), network-findings.csv (banner matches a network scanner
would report), inventory.csv (owner, criticality, exposure), intel/kev.json and
intel/epss.csv (get-intel.sh). Findings are grouped by host and package, because one
upgrade closes every CVE in that package. Each group gets the tier of its worst CVE:

  P1  on the KEV list and the host is internet-facing        fix within 7 days
  P2  on the KEV list, or EPSS >= 0.10 and internet-facing     fix within 30 days
  P3  critical or high CVSS, a fix exists, asset high/critical within 90 days
  P4  everything else                                           next routine patch cycle

Findings listed in exceptions.csv (not affected, or risk accepted) are left out until
they expire, so every exception comes back for review.

Usage: prioritise.py [--top N] [--tier P1|P2|P3|P4]"""
import argparse, csv, json, sys
from collections import defaultdict
from pathlib import Path

here = Path(__file__).resolve().parent
ap = argparse.ArgumentParser()
ap.add_argument("--top", type=int, default=15)
ap.add_argument("--tier")
a = ap.parse_args()

inv = {r["host"]: r for r in csv.DictReader(open(here / "inventory.csv"))}
kev = {v["cveID"]: v for v in json.load(open(here / "intel/kev.json"))["vulnerabilities"]}
epss = {}
ep = here / "intel/epss.csv"
if ep.exists():
    for line in open(ep):
        p = line.strip().split(",")
        if p[0].startswith("CVE-"):
            epss[p[0]] = float(p[1])

import datetime
today = datetime.date.today().isoformat()
exc, expired = {}, []
for r in csv.DictReader(open(here / "exceptions.csv")):
    (exc if r["expires"] >= today else dict())[(r["host"], r["cve"])] = r
    if r["expires"] < today:
        expired.append(r)

findings = []  # host, package, installed, fixed, cve, severity, source
for h in inv:
    f = here / f"out/{h}.json"
    if not f.exists():
        continue
    for r in json.load(open(f)).get("Results", []):
        for v in r.get("Vulnerabilities") or []:
            findings.append((h, v["PkgName"], v.get("InstalledVersion", ""), v.get("FixedVersion", ""),
                             v["VulnerabilityID"], v.get("Severity", "UNKNOWN"), "agent"))
# banner versions from the latest discovery scan: a network finding counts only while
# the host still reports the vulnerable version
import xml.etree.ElementTree as ET
ip2host = {r["ip"]: h for h, r in inv.items()}
banner = defaultdict(set)
for hx in ET.parse(here / "out/discovery.xml").getroot().iter("host"):
    hh = ip2host.get(hx.find("address[@addrtype='ipv4']").get("addr"))
    for sv in hx.iter("service"):
        if hh and sv.get("version"):
            banner[hh].add(sv.get("version"))
for r in csv.DictReader(open(here / "network-findings.csv")):
    if r["version"] not in banner[r["host"]]:
        continue
    fixed = "" if r["fixed_version"] == "n/a" else r["fixed_version"]
    findings.append((r["host"], r["product"], r["version"], fixed, r["cve"], r["severity"], "network"))

def tier(host, cve, sev, fixed):
    i = inv[host]
    out = i["internet_facing"] == "yes"
    if cve in kev and out: return 1
    if cve in kev or (epss.get(cve, 0) >= 0.10 and out): return 2
    if sev in ("CRITICAL", "HIGH") and fixed and i["criticality"] in ("high", "critical"): return 3
    return 4

excluded = [f for f in findings if (f[0], f[4]) in exc]
findings = [f for f in findings if (f[0], f[4]) not in exc]
groups = defaultdict(list)
for f in findings:
    groups[(f[0], f[1])].append(f)
rows = []
for (h, pkg), fs in groups.items():
    t = min(tier(h, f[4], f[5], f[3]) for f in fs)
    best = max(fs, key=lambda f: (f[4] in kev, epss.get(f[4], 0)))
    cves = {f[4]: f for f in fs}
    fixes = sorted({f[3] for f in cves.values() if f[3]})
    rows.append((t, -max(epss.get(c, 0) for c in cves), h, pkg, fs[0][2],
                 f"{sum(bool(f[3]) for f in cves.values())}/{len(cves)} " + (fixes[-1] if fixes else "-"),
                 best[4], sum(c in kev for c in cves), max(epss.get(c, 0) for c in cves), fs[0][6]))
rows.sort()

n = len({(f[0], f[4]) for f in findings})
counts = defaultdict(int)
for r in rows: counts[r[0]] += 1
print(f"{n} host/CVE pairs in {len(rows)} host/package groups; KEV entries {len(kev)}; "
      f"EPSS {'scores ' + str(len(epss)) if epss else 'not loaded'}")
print(f"exceptions: {len({(f[0], f[4]) for f in excluded})} applied, {len(expired)} expired (expired ones count again)")
print("groups per tier: " + "  ".join(f"P{t}={counts[t]}" for t in (1, 2, 3, 4)) + "\n")
print(f"{'tier':<4} {'host':<8} {'package':<16} {'installed':<22} {'fixable / newest fix':<28} {'KEV':>3} {'EPSS':>5}  worst  (source)")
shown = [r for r in rows if not a.tier or f"P{r[0]}" == a.tier][: a.top]
for t, _, h, pkg, inst, fix, worst, nkev, e, src in shown:
    print(f"P{t:<3} {h:<8} {pkg[:16]:<16} {inst[:22]:<22} {fix[:28]:<28} {nkev:>3} {e:>5.3f}  {worst} ({src})")
