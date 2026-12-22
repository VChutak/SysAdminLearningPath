"""metrics.py CASES.csv: the numbers a SOC lead reports, and what they hide.

    python3 metrics.py context/cases-month.csv

MTTD (first malicious event -> alert), MTTA (alert -> an analyst picks it up),
MTTC (alert -> contained) and MTTR (alert -> closed), as medians and 90th
percentiles; the verdict mix; and false positives by rule, which is where tuning
time pays back most. context/cases-month.csv is a made-up month for practice."""
import csv, statistics, sys
from collections import Counter
from datetime import datetime

rows = list(csv.DictReader(open(sys.argv[1])))
t = lambda s: datetime.strptime(s, "%Y-%m-%d %H:%M") if s else None
def mins(a, b, only=None):
    return [(t(r[b]) - t(r[a])).total_seconds() / 60 for r in rows if r[a] and r[b] and (only is None or only(r))]
def show(name, xs, note=""):
    xs = sorted(xs)
    p90 = xs[min(len(xs) - 1, int(round(0.9 * (len(xs) - 1))))]
    fmt = lambda m: f"{m:.0f} min" if m < 120 else f"{m / 60:.1f} h"
    print(f"{name:<34} median {fmt(statistics.median(xs)):>8}   p90 {fmt(p90):>8}   n={len(xs)}  {note}")

tp = lambda r: r["verdict"] == "true positive"
print(f"{len(rows)} cases\n")
show("MTTD  first event -> alert (TP)", mins("first_event", "alerted", tp))
show("MTTA  alert -> acknowledged", mins("alerted", "acknowledged"))
show("MTTA  between 00:00 and 06:00", mins("alerted", "acknowledged", lambda r: t(r["alerted"]).hour < 6))
show("MTTA  between 06:00 and 24:00", mins("alerted", "acknowledged", lambda r: t(r["alerted"]).hour >= 6))
show("MTTC  alert -> contained (TP)", mins("alerted", "contained", tp))
show("MTTR  alert -> closed", mins("alerted", "closed"))

print("\nVerdicts:")
for v, n in Counter(r["verdict"] for r in rows).most_common():
    print(f"  {n:>3}  {v}")
print("\nFalse positives by rule (tune these first):")
fp = Counter(r["rule"] for r in rows if r["verdict"] == "false positive")
for rule, n in fp.most_common():
    total = sum(1 for r in rows if r["rule"] == rule)
    print(f"  {n:>3} of {total:<3} {rule}")
print("\nCases per analyst:", ", ".join(f"{a} {n}" for a, n in Counter(r["analyst"] for r in rows).most_common()))
print("Escalated to L2/IR:", sum(r["escalated"] == "yes" for r in rows))
