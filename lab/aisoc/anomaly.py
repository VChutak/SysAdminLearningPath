#!/usr/bin/env python3
"""anomaly.py: a small behaviour baseline, the idea behind "UEBA" and ML anomaly
detection, in a form you can read in five minutes.

For every account and day it compares the day with that account's own previous 14
days (the baseline window):
  volume   z-score of log(MB read): how many standard deviations from normal. A z above
           3 is flagged. Logs, because data volumes vary by multiples, not by amounts.
  hour     first access at an hour never seen in the window
  folder   a folder the account never read in the window
Accounts need 5 days of history before they are scored (no baseline, no verdict).

  anomaly.py              every flag raised in the 30 days
  anomaly.py --user bob   one account, every day, with its scores
"""
import csv, math, statistics, sys
from collections import defaultdict
from pathlib import Path
WINDOW, MIN_HISTORY, Z = 14, 5, 3.0
rows = list(csv.DictReader(open(Path(__file__).resolve().parent / "data/access.csv")))
hist = defaultdict(list)
results = []
for r in rows:
    h = hist[r["user"]][-WINDOW:]
    mb, hour, folders = float(r["mb"]), int(r["hour"]), set(r["folders"].split(";"))
    res = {**r, "z": None, "flags": []}
    if len(h) >= MIN_HISTORY:
        logs = [math.log(x["mb"]) for x in h]
        mu, sd = statistics.mean(logs), statistics.pstdev(logs) or 0.05
        res["z"] = (math.log(mb) - mu) / sd
        if res["z"] > Z: res["flags"].append(f"volume z={res['z']:.1f}")
        if hour not in {x["hour"] for x in h}: res["flags"].append(f"new hour {hour:02d}:00")
        seen = set().union(*(x["folders"] for x in h))
        new = folders - seen
        if new: res["flags"].append("new folder " + ",".join(sorted(new)))
    hist[r["user"]].append({"mb": mb, "hour": hour, "folders": folders})
    results.append(res)

if "--user" in sys.argv:
    u = sys.argv[sys.argv.index("--user") + 1]
    print(f"{'date':<11} {'hour':>4} {'MB':>6} {'z':>6}  folders          flags")
    for r in results:
        if r["user"] != u: continue
        z = f"{r['z']:.1f}" if r["z"] is not None else "-"
        print(f"{r['date']:<11} {r['hour']:>4} {r['mb']:>6} {z:>6}  {r['folders']:<16} {'; '.join(r['flags'])}")
else:
    print(f"{'date':<11} {'user':<11} {'hour':>4} {'MB':>6}  flags")
    for r in results:
        if r["flags"]:
            print(f"{r['date']:<11} {r['user']:<11} {r['hour']:>4} {r['mb']:>6}  {'; '.join(r['flags'])}")
